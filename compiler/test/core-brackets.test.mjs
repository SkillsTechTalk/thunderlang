// Printed Core loses only the brackets a reader does not need, and never changes what a line means (core/brackets.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fewerBrackets } from '../src/core/brackets.mjs';
import { pythonToCore, compileCore, runInProcess } from '../src/program.mjs';

const fn = (body) => `To f with a1, b1, xs:\n${body.map((l) => `  ${l}`).join('\n')}\n`;
const one = (line) => fewerBrackets(fn([line])).split('\n')[1].trim();

test('a whole value, or one thing, loses its brackets', () => {
  assert.equal(one('Give (a1 + b1)'), 'Give a1 + b1');
  assert.equal(one('Set n to (the count of xs)'), 'Set n to the count of xs');
  assert.equal(one('When (a1 mod 3) is 0:\n    Give 1'), 'When a1 mod 3 is 0:');
  assert.equal(one('Give [a1, (a1 + b1)]'), 'Give [a1, a1 + b1]');
  assert.equal(one('Give a1 is less than (the count of xs)'), 'Give a1 is less than the count of xs');
});

test('a bracket that changes the meaning stays', () => {
  assert.equal(one('Give a1 * (b1 + 2)'), 'Give a1 * (b1 + 2)');
  assert.equal(one('Give xs at (a1 + 1)'), 'Give xs at (a1 + 1)');
  assert.equal(one('Give not (a1 is in xs)'), 'Give not (a1 is in xs)');
  assert.equal(one('Give (a1 - b1) - 1'), 'Give a1 - b1 - 1'); // the same tree, read left to right as written
  assert.equal(one('Give a1 - (b1 - 1)'), 'Give a1 - (b1 - 1)');
});

test('an entry keeps its brackets next to arithmetic; a count does not, and neither does before a question', () => {
  assert.equal(one('Give (xs at 1) * (1 + a1)'), 'Give (xs at 1) * (1 + a1)');
  assert.equal(one('Give a1 - (xs at 1)'), 'Give a1 - (xs at 1)');
  // (More in fewer-brackets.test.mjs: a list has no "+ 1", so `the count of xs + 1` can only be the count, and 1.)
  assert.equal(one('Set e to (the count of xs) is 0'), 'Set e to the count of xs is 0');
  assert.equal(one('Give a1 / (the count of xs)'), 'Give a1 / the count of xs');
  assert.equal(one('Give (the count of xs) + 1'), 'Give the count of xs + 1');
});

test('text and comments are left alone', () => {
  assert.equal(one('Say "(a1 + b1)"'), 'Say "(a1 + b1)"');
  assert.equal(fewerBrackets(fn(['Give (a1 + b1)  # (keep this)'])).split('\n')[1], '  Give a1 + b1  # (keep this)');
});

test('translated programs give the same answers with fewer brackets', () => {
  const cases = [
    ['def f(a, b, c):\n    return (a + b) * c - (a - b) - (c // 2)\n', [[7, 3, 5], [-4, 9, 2]]],
    ['def f(xs, i, k):\n    return xs[i + 1] * len(xs) - xs[k] % 3\n', [[[4, 8, 15, 16], 0, 2], [[1, 2, 3], 1, 0]]],
    ['def f(a, b, c):\n    return not (a < b and b < c) or a == c\n', [[1, 2, 3], [3, 2, 1], [2, 2, 2]]],
  ];
  for (const [py, inputs] of cases) {
    const core = pythonToCore(py).core;
    assert.ok(compileCore(core).ok, core);
    for (const args of inputs) {
      const want = runPython(py, args);
      const got = runInProcess({ entry: compileCore(`${core}\nsay f with ${args.map((a) => JSON.stringify(a)).join(' and ')}\n`, { file: 'main.thunder' }), cwd: '.' }).stdout.trim();
      assert.equal(got, want, `${core}\n${JSON.stringify(args)}`);
    }
  }
});

// Python's own answer, printed the Thunder way (yes/no, lists as [a, b]).
import { spawnSync } from 'node:child_process';
function runPython(py, args) {
  const r = spawnSync('python3', ['-I', '-c', `${py}\nv = f(*${JSON.stringify(args)})\nprint('yes' if v is True else 'no' if v is False else v)`], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
}
