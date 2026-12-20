// Behaviour changes across services (roadmap 3.4 + D.5, part 2): Thunder Trace reads Thunder Core endpoints and
// calls, a Core endpoint is changed when a rule it uses changed, the finding says what changes in its answers, thunder
// review --services names the callers in other services, and the comparison is an evidence event.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, cpSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { coreServiceFacts } from '../src/core-services.mjs';
import { coreChanges, withCoreBehaviour } from '../src/core-changes.mjs';
import { buildTrace, traceImpact, renderImpact } from '../src/trace.mjs';
import { behaviourToEvidence } from '../src/evidence.mjs';
import { createMcpHandler } from '../src/mcp.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'src', 'cli.mjs');
const APP = join(HERE, '..', '..', 'examples', 'apps', 'refund-desk');
const desk = ['src/desk.thunder', 'tests/desk-tests.thunder'].map((p) => ({ path: p, source: readFileSync(join(APP, p), 'utf8') }));
const lowered = desk.map((f) => ({ ...f, source: f.source.replace('Keep review limit at $100', 'Keep review limit at $50') }));
const web = [{ path: 'src/refunds.ts', source: 'export async function askRefund(order: number, amount: string) {\n  const r = await fetch(`https://desk.example.com/orders/${order}/refunds`, { method: \'POST\', body: JSON.stringify({ amount }) });\n  return r.json();\n}\n' }];
const REFUNDS_LINE = desk[0].source.split('\n').findIndex((l) => l.startsWith('When someone calls POST /orders/{number}/refunds')) + 1;
const KEEP_LINE = desk[0].source.split('\n').findIndex((l) => l.startsWith('Keep review limit')) + 1;

test('a Thunder Core program offers its endpoints to Trace, each with the rules it reaches', () => {
  const f = coreServiceFacts(desk);
  assert.equal(f.files, 2);
  assert.deepEqual(f.routes.map((r) => `${r.method} ${r.path}`), ['GET /products', 'POST /products', 'POST /orders', 'GET /orders/{number}', 'POST /orders/{number}/refunds', 'GET /refunds']);
  const refunds = f.routes.find((r) => r.path === '/orders/{number}/refunds');
  assert.deepEqual(refunds.segs, ['orders', '*', 'refunds']);
  assert.equal(refunds.member, 'endpoint:POST /orders/{number}/refunds');
  assert.deepEqual(refunds.reach.map((x) => x.subject).sort(), ['Order', 'Refund', 'decide refund', 'find order', 'review limit', 'stored list orders', 'stored list refunds']);
  assert.deepEqual(refunds.reach.find((x) => x.subject === 'review limit').lines, [KEEP_LINE, KEEP_LINE + 2]);
  assert.deepEqual(f.requests, []);
});

test('a Thunder Core call to another service is a request; one whose address is worked out when it runs is listed as not linked', () => {
  const src = 'To rate:\n  Receive number as whole number\n  Give the answer from GET "https://desk.example.com/orders/{number}" as text\n\nTo anywhere:\n  Receive url as text\n  Give the answer from GET url as text\n';
  const f = coreServiceFacts([{ path: 'src/m.thunder', source: src }]);
  assert.deepEqual(f.requests.map((r) => [r.method, r.path, r.base, r.label, r.line]), [['GET', '/orders/:value', 'desk.example.com', 'rate', 3]]);
  assert.deepEqual(f.unknown.map((u) => [u.label, u.why]), [['anywhere', 'computed URL: the address is worked out when it runs']]);
});

test('Trace links another service to a Thunder Core endpoint, and between two Thunder services', () => {
  const t = buildTrace([{ name: 'desk', files: desk }, { name: 'web', files: web }], { core: coreServiceFacts });
  assert.deepEqual(t.links.map((l) => [l.from.repo, l.from.label, l.to.repo, l.to.label]), [['web', 'Ask refund', 'desk', 'POST /orders/{number}/refunds']]);
  assert.deepEqual(t.repos.find((r) => r.name === 'desk').languages, ['thunder']);
  const caller = [{ path: 'src/ops.thunder', source: 'To order details:\n  Receive number as whole number\n  Give the answer from GET "https://desk.example.com/orders/{number}" as text\n' }];
  const t2 = buildTrace([{ name: 'desk', files: desk }, { name: 'ops', files: caller }], { core: coreServiceFacts });
  assert.deepEqual(t2.links.map((l) => [l.from.label, l.to.label]), [['order details', 'GET /orders/{number}']]);
  // Without the Core reader (the small /core entry alone), .thunder files are not read, as before.
  assert.deepEqual(buildTrace([{ name: 'desk', files: desk }, { name: 'web', files: web }]).links, []);
});

test('a kept value changes: the Core endpoint that uses it is changed, through it, with its callers', () => {
  const t = buildTrace([{ name: 'desk', files: lowered }, { name: 'web', files: web }], { core: coreServiceFacts });
  const r = traceImpact(t, [{ repo: 'desk', file: 'src/desk.thunder', ranges: [[KEEP_LINE, KEEP_LINE]], status: 'changed' }]);
  assert.equal(r.findings.length, 1);
  const [f] = r.findings;
  assert.equal(f.risk, 'high');
  assert.equal(f.says, 'POST /orders/{number}/refunds changed (through review limit, which changed), and 1 caller in other repositories depends on it');
  assert.deepEqual(f.through, ['review limit']);
  assert.deepEqual(f.dependents.map((d) => [d.repo, d.label]), [['web', 'Ask refund']]);
});

test('the finding says what changes in the endpoint\'s answers, from running both versions', () => {
  const t = buildTrace([{ name: 'desk', files: lowered }, { name: 'web', files: web }], { core: coreServiceFacts });
  const impact = traceImpact(t, [{ repo: 'desk', file: 'src/desk.thunder', ranges: [[KEEP_LINE, KEEP_LINE]], status: 'changed' }]);
  const r = withCoreBehaviour(impact, new Map([['desk', coreChanges(desk, lowered)]]));
  const [f] = r.findings;
  assert.deepEqual(f.behaviour.map((x) => x.id), ['keep:review limit', 'function:decide refund']);
  assert.equal(f.behaviour[0].says, 'review limit: Now $50 (was $100).');
  assert.match(f.behaviour[1].says, /^decide refund: now a review Refund instead of an approved Refund when amount is from \$50\.00 to \$99\.99; still a review Refund, but its reason is now .* \(on \d+ inputs tried\)$/);
  assert.match(r.note, /Thunder Core programs were run before and after, on the Thunder engine/);
  assert.doesNotMatch(r.note, /no code was run/);
  assert.match(renderImpact(r), /\n {7}what changes: decide refund: now a review Refund instead of an approved Refund when amount is from \$50\.00 to \$99\.99/);
  // Without Core changes, an impact is given back untouched.
  assert.equal(withCoreBehaviour(impact, new Map()), impact);
});

test('a removed Thunder Core endpoint that another service still calls is a high risk', () => {
  const before = coreServiceFacts(desk);
  const gone = lowered.map((f) => (f.path === 'src/desk.thunder' ? { ...f, source: f.source.replace(/When someone calls POST \/orders\/\{number\}\/refunds:[\s\S]*?Give decision with status 201\n/, '') } : f));
  const t = buildTrace([{ name: 'desk', files: gone }, { name: 'web', files: web }], { core: coreServiceFacts });
  const r = traceImpact(t, [{ repo: 'desk', file: 'src/desk.thunder', ranges: [[REFUNDS_LINE, REFUNDS_LINE]], status: 'changed', before: { routes: before.routes, listeners: [], publishes: [], tables: [] } }]);
  const f = r.findings.find((x) => x.kind === 'route-removed');
  assert.equal(f.risk, 'high');
  assert.equal(f.says, 'POST /orders/{number}/refunds was removed, but 1 caller in other repositories still sends it');
});

test('evidence: behaviour.compared, safe-derived (ids and counts, no source or answers), with a stable id', () => {
  const cc = coreChanges(desk, lowered);
  const [e] = behaviourToEvidence(cc, { base: 'main', head: 'HEAD', compilerVersion: 'x' });
  assert.equal(e.schema, 'evidence-event-v1');
  assert.equal(e.eventType, 'behaviour.compared');
  assert.equal(e.payload.method, 'both versions run on the same inputs; tested on the inputs tried, not proven');
  assert.equal(e.payload.testsNowFailing, 1);
  assert.ok(e.payload.answersChanged > 0);
  assert.deepEqual(e.payload.rules.map((x) => x.id), ['test:the refund rule', 'keep:review limit', 'function:decide refund']);
  const text = JSON.stringify(e);
  for (const leak of ['Refunds of', '$50', 'Keep review limit', 'approved Refund']) assert.ok(!text.includes(leak), leak);
  assert.equal(behaviourToEvidence(coreChanges(desk, lowered), { base: 'main', head: 'HEAD' })[0].evidenceId, e.evidenceId);
  // A busy computer tries fewer inputs: the same change keeps its id, and another change gets another.
  const slow = { ...cc, changes: cc.changes.map((c) => (c.behaviour?.tried ? { ...c, behaviour: { ...c.behaviour, tried: 1, changed: 1 } } : c)) };
  assert.equal(behaviourToEvidence(slow, { base: 'main', head: 'HEAD' })[0].evidenceId, e.evidenceId);
  const more = desk.map((f) => ({ ...f, source: f.source.replace('Keep review limit at $100', 'Keep review limit at $40') }));
  assert.notEqual(behaviourToEvidence(coreChanges(desk, more), { base: 'main', head: 'HEAD' })[0].evidenceId, e.evidenceId);
  assert.notEqual(behaviourToEvidence(cc, { base: 'other', head: 'HEAD' })[0].evidenceId, e.evidenceId);
});

/** Two git repositories: desk (the reference app) and web (TypeScript that calls its refunds endpoint). */
function services(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'core-services-'));
  try {
    cpSync(APP, join(dir, 'desk'), { recursive: true, filter: (p) => !/[/\\](data|generated)([/\\]|$)/.test(p.slice(APP.length)) });
    mkdirSync(join(dir, 'web', 'src'), { recursive: true });
    writeFileSync(join(dir, 'web', 'src', 'refunds.ts'), web[0].source);
    for (const d of ['desk', 'web']) {
      const git = (...a) => execFileSync('git', a, { cwd: join(dir, d), encoding: 'utf8' });
      git('init', '-q'); git('add', '.'); git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'a');
    }
    const p = join(dir, 'desk', 'src', 'desk.thunder');
    writeFileSync(p, readFileSync(p, 'utf8').replace('Keep review limit at $100', 'Keep review limit at $50'));
    return fn(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const thunder = (args, cwd) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });

test('thunder trace impact --diff: the Core change, the caller in the other service, and what changes', () => {
  services((dir) => {
    const r = thunder(['trace', 'impact', '--diff', 'desk', 'web'], dir);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /HIGH {3}desk: POST \/orders\/\{number\}\/refunds changed \(through review limit, which changed\), and 1 caller in other repositories depends on it/);
    assert.match(r.stdout, /what changes: decide refund: now a review Refund instead of an approved Refund when amount is from \$50\.00 to \$99\.99/);
    assert.match(r.stdout, /← web: Ask refund \(through desk\.example\.com\)/);
  });
});

test('thunder review --services names the callers of a changed endpoint; --evidence gives the event', () => {
  services((dir) => {
    const r = thunder(['review', 'HEAD', '--services', '../web'], join(dir, 'desk'));
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /\*\*2 changes in meaning, 2 risks, 0 form-only\.\*\*/);
    assert.match(r.stdout, new RegExp(/- \*\*POST \/orders\/\{number\}\/refunds\*\* · `src\/desk\.thunder:LINE`: POST \/orders\/\{number\}\/refunds changed \(through review limit, which changed\), and 1 caller in other repositories depends on it\. Called from: web: Ask refund \(`web@[0-9a-f]{7}:src\/refunds\.ts:2`\)\. What changes: review limit: Now \$50 \(was \$100\)\. decide refund: now a review Refund instead of an approved Refund/.source.replace('LINE', REFUNDS_LINE)));
    const json = JSON.parse(thunder(['review', 'HEAD', '--services', '../web', '--json'], join(dir, 'desk')).stdout);
    assert.equal(json.root, undefined); // the folder on this computer stays out of the JSON
    assert.deepEqual(json.services, { repos: ['desk', 'web'], links: 1, findings: 1 });
    const ev = JSON.parse(thunder(['review', 'HEAD', '--evidence'], join(dir, 'desk')).stdout);
    assert.equal(ev[0].eventType, 'behaviour.compared');
    const self = thunder(['review', 'HEAD', '--services', '.'], join(dir, 'desk'));
    assert.equal(self.status, 2);
    assert.match(self.stderr, /--services lists other services; this repository is already the one reviewed\./);
  });
});

test('MCP intent_trace with diff carries what changes in a Core endpoint\'s answers', () => {
  services((dir) => {
    const res = createMcpHandler()({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'intent_trace', arguments: { paths: [join(dir, 'desk'), join(dir, 'web')], diff: true } } });
    const r = JSON.parse(res.result.content[0].text);
    assert.deepEqual(r.findings[0].behaviour.map((x) => x.subject), ['review limit', 'decide refund']);
  });
});
