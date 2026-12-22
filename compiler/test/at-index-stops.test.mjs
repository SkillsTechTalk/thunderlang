// "xs at index i" that finds nothing names the index and the indexes there are, counted from 0 as the reader counted
// ("There is no index 3: the list has 3 items (indexes 0 to 2)."), on the engine, the IR, and every language Thunder writes.
// With "otherwise", the fallback is used as before. A language whose tools are missing is skipped and said.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';
import { toIr } from '../src/core/ir.mjs';
import { runIr, value } from '../src/core/ir-run.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs');
const NOT_INSTALLED = /needs (?:a |the )?(?:JDK|Go|Rust|cargo|\.NET|dotnet|Python)|none was found|is not installed|was not found on the PATH/i;
const FUNCTIONS = `A Box has:
  Items is list of whole numbers

To get with xs and i:
  Give xs at index i

To letter with word and i:
  Give word at index i

To cell with grid, r and c:
  Give grid at index r at index c

To safe with xs and i:
  Give xs at index i otherwise 0

To boxed with b and i:
  Give b's items at index i

To poke with xs and i:
  Set xs at index i to 9
  Give xs
`;
const CALLS = ['get with [10, 20, 30] and 3', 'get with [10, 20, 30] and -1', 'get with [] and 0', 'letter with "ab" and 2',
  'cell with [[1, 2], [3, 4]] and 1 and 2', 'poke with [1] and 1'];
const PROGRAM = `${FUNCTIONS}
say get with [10, 20, 30] and 0
say letter with "héllo" and 1
say cell with [[1, 2], [3, 4]] and 1 and 0
say safe with [1] and 5
say boxed with (a Box with items [7, 8]) and 1
say poke with [1, 2] and 1
${CALLS.map((c, n) => `Set r${n} to ${c}\nIf this fails:\n  say error\n`).join('')}`;
const WANT = `10\né\n3\n0\n8\n[1, 9]
There is no index 3: the list has 3 items (indexes 0 to 2).
There is no index -1: the list has 3 items (indexes 0 to 2).
There is no index 0: the list is empty.
There is no index 2: the text has 2 letters (indexes 0 to 1).
There is no index 2: the list has 2 items (indexes 0 to 1).
There is no index 1: the list has 1 item (indexes 0 to 0).
`;

test('the engine names the index and the indexes there are', () => {
  const c = compileCore(PROGRAM, { file: 'main.thunder' }); assert.ok(c.ok, JSON.stringify(c.diagnostics));
  assert.equal(runInProcess({ entry: c, cwd: '.' }).stdout, WANT);
});
test('the IR says the same, worked out on its own', () => {
  const ir = toIr(compileCore(FUNCTIONS, { file: 'main.thunder' }));
  const list = () => value({ list: [10n, 20n, 30n] }, ir);
  assert.equal(runIr(ir, 'get', [list(), 3n]).stops?.says, 'There is no index 3: the list has 3 items (indexes 0 to 2).');
  assert.equal(runIr(ir, 'get', [list(), -1n]).stops?.says, 'There is no index -1: the list has 3 items (indexes 0 to 2).');
  assert.equal(runIr(ir, 'get', [list(), 2n]).gives, 30n);
});
for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the same in ${target}`, { timeout: 600000 }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-index-'));
    try {
      writeFileSync(join(dir, 'main.thunder'), PROGRAM);
      const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 300000 });
      if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
      assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, WANT);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}
