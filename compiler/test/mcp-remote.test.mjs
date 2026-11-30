// The hosted MCP handler must never run the code it is sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMcpHandler, startMcpServer, REMOTE_SAFE_TOOLS, MCP_TOOLS } from '../src/mcp.mjs';

const call = (handle, marker) => handle({
  jsonrpc: '2.0', id: 1, method: 'tools/call',
  params: { name: 'intent_write', arguments: {
    files: [{ path: 'x.py', source: `open(${JSON.stringify(marker)}, "w").write("ran")\ndef f(a):\n    if a > 10:\n        return 1\n    return 0\n` }],
    edits: { op: 'setCondition', member: 'f', step: 'line:3', when: 'a > 20' },
    behaviour: true,
  } },
});

function withMarker(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-mcp-'));
  try { return fn(join(dir, 'marker')); } finally { rmSync(dir, { recursive: true, force: true }); }
}

for (const [what, options] of [['remote-safe tools', { tools: REMOTE_SAFE_TOOLS }], ['every tool, by default', { tools: MCP_TOOLS }]]) {
  test(`a handler with ${what} refuses behaviour: true and never runs the code`, () => withMarker((marker) => {
    const r = call(createMcpHandler(options), marker);
    assert.equal(r.result.isError, true);
    assert.match(r.result.content[0].text, /local MCP server/);
    assert.equal(existsSync(marker), false);
  }));
}

test('a remote handler does not offer behaviour; the local server does', () => {
  const schema = (handle) => handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' }).result.tools.find((t) => t.name === 'intent_write');
  const remote = schema(createMcpHandler({ tools: REMOTE_SAFE_TOOLS }));
  assert.equal('behaviour' in remote.inputSchema.properties, false);
  assert.doesNotMatch(remote.description, /behaviour/);
  assert.equal('behaviour' in schema(createMcpHandler({ allowRun: true })).inputSchema.properties, true);
});

test('the local stdio server still runs the behaviour check', async () => {
  const lines = [];
  const { handle } = startMcpServer({ readable: { on() {} }, writable: { write: (l) => lines.push(JSON.parse(l)) } });
  withMarker((marker) => {
    call(handle, marker);
    const out = JSON.parse(lines[0].result.content[0].text);
    assert.equal(out.status, 'written');
    const b = out.proof.behaviour[0];
    // Without Python 3.10+ the check says it was not run; with it, the local code did run.
    assert.equal(existsSync(marker), b.status !== 'not-run');
  });
});
