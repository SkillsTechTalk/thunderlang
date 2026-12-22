// Lines a course on data structures writes, as the people who write it first tried them: two "at"s in a row on an input
// given no kind, calls inside a list, the keys of a map in the order of its values, and "for any". Each runs the same
// on the Thunder engine and on every language Thunder writes; a language whose tools are not installed is skipped and
// said, never counted as passing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs');
const NOT_INSTALLED = /needs (?:a |the )?(?:JDK|Go|Rust|cargo|\.NET|dotnet|Python)|none was found|is not installed|was not found on the PATH/i;
const PROGRAM = [
  'To cell with vals and r and c:', '  Give vals at r at c', '',
  'To h with n:', '  Give n * 10', '',
  'To g with x and y:', '  Give x + y', '',
  'say cell with [[1, 2], [3, 4]] and 2 and 1',
  'Set m to {"x": 5}', 'Set ks to ["x"]', 'say m at ks at 1',
  'Set p to 1', 'Set q to 2', 'say [h with p, h with q]', 'say [h with 1, g with 2, 3, h with 4]', 'say [(g with 1, 2)]',
  'Set scores to {"b": 1, "a": 2, "c": 0}', 'say the keys of scores sorted by value', 'say the keys of scores sorted by value descending',
  'say the values of scores sorted by key', 'say the keys of scores',
  'Set xs to [1, 5, 3]', 'say x > 4 for any x in xs', 'say x > 4 for every x in xs', '',
].join('\n');
const OUT = '3\n5\n[10, 20]\n[10, 5, 40]\n[3]\n[c, b, a]\n[a, b, c]\n[2, 1, 0]\n[b, a, c]\nyes\nno\n';
const compile = (src) => compileCore(src, { file: 'main.thunder' });

test('vals at r at c reads left to right when r is given no kind; a key that is a known list keeps its reading', () => {
  const c = compile(PROGRAM); assert.ok(c.ok, JSON.stringify(c.diagnostics));
  assert.equal(runInProcess({ entry: c, cwd: '.' }).stdout, OUT);
});
test('outside a list, one value too many is still said plainly', () => {
  const c = compile('To h with n:\n  Give n * 10\n\nsay h with 1, 2\n');
  assert.match(c.diagnostics[0].message, /"h" receives 1 value \(n\), but 2 were given/);
});
test('"any x > 4 for each x in xs" and "any (…)" say how to ask it', () => {
  for (const line of ['say any x > 4 for each x in xs', 'say any (x > 4 for each x in xs)']) {
    const d = compile(`Set xs to [1, 5, 3]\n${line}\n`).diagnostics[0];
    assert.match(d.hint, /x > 4 for any x in xs/, line);
  }
});
for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the same lines, the same output, in ${target}`, { timeout: 600000 }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-dsa-gaps-'));
    try {
      writeFileSync(join(dir, 'main.thunder'), PROGRAM);
      const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 300000 });
      if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
      assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, OUT);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}
