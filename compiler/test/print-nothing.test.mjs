// print(a, b) where a value is None: Python prints "None" and Thunder says "nothing". The value is the same and the
// word is not, so the translation writes that down ("# assumes: a value that is nothing is printed as "nothing""),
// for the file's own lines as well as inside a function. Before, nothing was written down and the translation was
// called exact with no condition. The Thunder engine and the six languages Thunder writes all say "nothing".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';
import { codeToCore } from '../src/core/from-code.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs');
const NOT_INSTALLED = /needs (?:a |the )?(?:JDK|Go|Rust|cargo|\.NET|dotnet|Python)|none was found|is not installed|was not found on the PATH/i;
const run = (src) => { const c = compileCore(src, { file: 'main.thunder' }); assert.ok(c.ok, `${JSON.stringify(c.diagnostics)}\n${src}`); return runInProcess({ entry: c, cwd: '.' }).stdout; };
const SAID = /^a value that is nothing is printed as "nothing" \(Python prints None\)$/;

const PY = [
  'def find(xs, x):',
  '    for i, v in enumerate(xs):',
  '        if v == x:',
  '            return i',
  '    return None',
  '',
  'def report(xs, x):',
  '    print("at", find(xs, x))',
  '',
  'a = find([4, 5], 5)',
  'b = find([4, 5], 9)',
  'print(a, b)',
  'print(b)',
  'print(None, 1)',
  'report([4, 5], 9)',
  '',
].join('\n');
const WANT = '1 nothing\nnothing\nnothing 1\nat nothing\n'; // python3 prints: 1 None / None / None 1 / at None

test('the file\'s own print(a, b) with a value that may be None says what it assumes', () => {
  const r = codeToCore(PY, 'python');
  assert.ok(r.functions.every((f) => f.exact) && !r.module.notTranslated.length, r.core);
  // Written down for the file's own lines, and shown above them in the Core.
  assert.ok((r.module.assumptions ?? []).some((a) => SAID.test(a.says)), JSON.stringify(r.module));
  const top = r.core.split('\n'), at = top.indexOf('# assumes: a value that is nothing is printed as "nothing"');
  assert.ok(at >= 0, r.core);
  assert.ok(top.slice(at + 1).some((l) => /^say "\{a\} \{b\}"$/.test(l)), r.core);
  // And inside a function, on the function.
  const report = r.functions.find((f) => f.name === 'report');
  assert.ok(report.assumptions.some((a) => SAID.test(a.says)) && report.conditional, JSON.stringify(report));
  assert.match(r.core, /To report with xs and x:\n {2}# assumes: a value that is nothing is printed as "nothing"/);
  // find prints nothing, so it assumes nothing.
  assert.deepEqual(r.functions.find((f) => f.name === 'find').assumptions.filter((a) => SAID.test(a.says)), []);
  assert.equal(run(r.core), WANT);
});

test('a print of values that are never None assumes nothing about it', () => {
  const r = codeToCore('def area(w, h):\n    print("area", w * h)\n\nn = 3\nprint(n, n + 1)\narea(2, 3)\n', 'python');
  assert.doesNotMatch(r.core, /is printed as "nothing"/);
  assert.equal(run(r.core), '3 4\narea 6\n');
});

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the translation says "nothing" in ${target} too`, { timeout: 900000 }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-print-nothing-'));
    try {
      writeFileSync(join(dir, 'main.thunder'), codeToCore(PY, 'python').core);
      const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 300000 });
      if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
      assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, WANT);
    } finally { rmSync(dir, { recursive: true, force: true }); }
    return undefined;
  });
}
