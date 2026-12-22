// Translations a 12-year-old can read: each change here prints shorter, plainer Thunder and keeps Python's answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { pythonToCore, compileCore, runInProcess } from '../src/program.mjs';

const lit = (v) => (typeof v === 'boolean' ? (v ? 'yes' : 'no') : JSON.stringify(v));
function sameAnswers(py, inputs) {
  const core = pythonToCore(py).core;
  for (const args of inputs) {
    const r = spawnSync('python3', ['-I', '-c', `${py}\nv = f(*${JSON.stringify(args)})\nprint('yes' if v is True else 'no' if v is False else v)`], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const c = compileCore(`${core}\nsay f with ${args.map(lit).join(' and ')}\n`, { file: 'main.thunder' });
    assert.ok(c.ok, `${core}\n${JSON.stringify(c.diagnostics)}`);
    assert.equal(runInProcess({ entry: c, cwd: '.' }).stdout.trim(), r.stdout.trim(), `${core}\n${JSON.stringify(args)}`);
  }
  return core;
}

test('for _ in range(...) is "Repeat ... times", and runs no times for 0 or less, as in Python', () => {
  const core = sameAnswers('def f(n, k, xs):\n    c = 0\n    for _ in range(n):\n        c += 1\n    for _ in range(k, n):\n        c += 10\n    for _ in range(2, len(xs)):\n        c += 100\n    return c\n',
    [[3, 1, [1, 2, 3, 4]], [0, 5, []], [-2, -4, [1]], [7, 7, [1, 2]]]);
  assert.match(core, /^ {2}Repeat n times:$/m);
  assert.match(core, /^ {2}Repeat n - k times:$/m);
  assert.match(core, /^ {2}Repeat count of xs - 2 times:$/m);
  assert.doesNotMatch(core, /unused/);
});

test('a loop whose name is used, or that has a step, stays a For each', () => {
  const core = sameAnswers('def f(n):\n    c = 0\n    for i in range(n):\n        c += i\n    for _ in range(0, n, 2):\n        c += 100\n    return c\n', [[5], [0], [3]]);
  assert.match(core, /For each i below n:/);
  assert.match(core, /For each \w+ below n by 2:/);
});

test('a loop name that is only a place in a list counts from 1: xs at i, not xs at (i + 1)', () => {
  const py = 'def f(xs: list[int], ys: list[int]) -> int:\n    t = 0\n    for i in range(len(xs)):\n        t += xs[i] * ys[i]\n    for i in range(1, len(xs)):\n        if xs[i - 1] < xs[i]:\n            t += 1\n    for j in range(len(xs) - 1):\n        t += xs[j + 1] - xs[j]\n    for k in range(2, len(xs)):\n        t += xs[k - 2]\n    return t\n';
  const core = sameAnswers(py, [[[3, 1, 4, 1, 5], [2, 7, 1, 8, 2]], [[], []], [[9], [9]], [[1, 2], [3, 4]]]);
  assert.match(core, /For each i from 1 to count of xs:\n {4}Increase t by \(xs at i\) \* \(ys at i\)/);
  assert.match(core, /For each i from 2 to count of xs:/);
  assert.match(core, /For each j from 1 to count of xs - 1:/);
  assert.match(core, /For each k from 3 to count of xs:\n {4}Increase t by xs at \(k - 2\)/);
});

test('a loop name used as a number, or after the loop, keeps counting from 0', () => {
  const core = sameAnswers('def f(xs: list[int]) -> int:\n    t = 0\n    for i in range(len(xs)):\n        t += xs[i] + i\n    return t\n', [[[5, 6]], [[7]], [[1, 2, 3]]]);
  assert.match(core, /For each i below count of xs:/);
  // (Thunder refuses a loop's name after the loop, and says so; the loop is still printed counting from 0.)
  assert.match(pythonToCore('def f(xs: list[int]) -> int:\n    t = 0\n    for k in range(len(xs)):\n        t += xs[k]\n    return t + k\n').core, /For each k below the count of xs:/);
});

test('a loop name used as a map key keeps counting from 0', () => {
  const core = pythonToCore('def f(xs: list[int], m: dict[int, int]) -> int:\n    t = 0\n    for j in range(len(xs)):\n        t += m[j]\n    return t\n').core;
  assert.match(core, /For each j below count of xs:/);
  assert.match(core, /m at j/);
});

test('a while-loop counter that is only a list place counts from 1, and its comparisons move with it', () => {
  const py = [
    'def f(a: list[int], b: list[int], k: int) -> list[int]:',
    '    out = []',
    '    i = j = 0',
    '    while i < len(a) and j < len(b):',
    '        if a[i] <= b[j]:',
    '            out.append(a[i])',
    '            i += 1',
    '        else:',
    '            out.append(b[j])',
    '            j += 1',
    '    out.extend(a[i:])',
    '    out.extend(b[j:])',
    '    n = 0',
    '    while n < len(out) and out[n] <= k:',
    '        n += 1',
    '    if n >= len(out) or n == 0:',
    '        return out',
    '    if n > 2:',
    '        n -= 1',
    '    return [out[n - 1], out[n]]',
    '',
  ].join('\n');
  const core = sameAnswers(py, [[[1, 4, 9], [2, 3, 10], 3], [[], [5], 0], [[1, 2], [], 9], [[1, 2, 3, 4], [5], 3], [[7], [8], 7]]);
  assert.match(core, /Set i, j to 1, 1/);
  assert.match(core, /While i is at most count of a\w* and j is at most count of b:/);
  assert.match(core, /items i to the end of/);
  assert.match(core, /When \w+ at i is at most b at j:/);
  assert.match(core, /n is 1/);
  assert.match(core, /n is above 3/);
});

test('two counters compared with each other move together; a counter given out keeps counting from 0', () => {
  const core = sameAnswers('def f(a: list[int]) -> int:\n    i = 0\n    j = 1\n    t = 0\n    while i < j and j < len(a):\n        t += a[i] * a[j]\n        i += 1\n        j += 1\n    k = 0\n    while k < len(a) and a[k] < 5:\n        k += 1\n    return t + k\n', [[[1, 2, 3, 9]], [[]], [[6]]]);
  assert.match(core, /Set i to 1\n {2}Set j to 2/);
  assert.match(core, /Increase t by \(a\w* at i\) \* \(a\w* at j\)/);
  assert.match(core, /Set k to 0/);
});

test('two pointers from both ends: Set lo, hi to 1, the count of xs', () => {
  const py = 'def f(s: str, xs: list[int]) -> list[int]:\n    i, j = 0, len(s) - 1\n    same = True\n    while i < j:\n        if s[i] != s[j]:\n            same = False\n        i, j = i + 1, j - 1\n    lo, hi = 0, len(xs) - 1\n    while lo < hi:\n        xs[lo], xs[hi] = xs[hi], xs[lo]\n        lo += 1\n        hi -= 1\n    return xs + ([1] if same else [0])\n';
  const core = sameAnswers(py, [['abba', [1, 2, 3]], ['abc', []], ['', [5]], ['x', [1, 2, 3, 4]]]);
  assert.match(core, /Set i, j to 1, count of s/);
  assert.match(core, / when s at i is not s at j/);
  assert.match(core, /Set lo, hi to 1, count of xs/);
  assert.match(core, /Swap xs at lo with xs at hi/);
});

test('1e-9 and 2.5e3 are numbers, read as the exact decimal they stand for', async () => {
  const { withoutExponent } = await import('../src/core/lexer.mjs');
  assert.equal(withoutExponent('1e-9'), '0.000000001');
  assert.equal(withoutExponent('2.5e3'), '2500.0');
  assert.equal(withoutExponent('12.5E-1'), '1.25');
  assert.equal(withoutExponent('1e+3'), '1000.0');
  assert.equal(withoutExponent('0.001e2'), '0.1');
  assert.equal(withoutExponent('42'), '42');
  const c = compileCore('Set tiny to 1e-9\nsay tiny\nsay 2.5e3 + 1\nsay 0.5 + 1e-9 is more than 0.5\n', { file: 'main.thunder' });
  assert.ok(c.ok, JSON.stringify(c.diagnostics));
  assert.equal(runInProcess({ entry: c, cwd: '.' }).stdout.trim(), '0.000000001\n2501\nyes');
  // A word right after the digits is not an exponent.
  assert.ok(!compileCore('Set x to 3each\n', { file: 'main.thunder' }).ok);
});

test('`a` on its own is a name; before another word it is still the article', () => {
  const src = 'A Point has:\n  x is number\n  y is number\n\nTo f with a and b:\n  Set c to a at 1\n  Set p to a Point with x c, y b\n  Set e to an empty list\n  Set u to a set of a\n  Set t to 0\n  For each v in a:\n    Increase t by v\n  When a is empty:\n    Give 0\n  Give c + b + p\'s x + (the count of u) + t + (the count of e)\n\nTo g with xs:\n  Set a to the count of xs\n  Set a to a + 1\n  Give a when "7" is a digit otherwise -1\n\nTo h with n:\n  Set total to 0\n  For each a in [1, 2, 3]:\n    Increase total by a * n\n  Give total\n\nsay f with [5, 5, 2] and 2\nsay g with [1, 2]\nsay h with 10\n';
  const c = compileCore(src, { file: 'main.thunder' });
  assert.ok(c.ok, JSON.stringify(c.diagnostics));
  assert.equal(runInProcess({ entry: c, cwd: '.' }).stdout.trim(), '26\n3\n60');
  // "an" and "the" on their own are still not names.
  assert.ok(!compileCore('Set the to 3\n', { file: 'main.thunder' }).ok);
  assert.ok(!compileCore('To f with an:\n  Give 1\n', { file: 'main.thunder' }).ok);
});

test('Python `a` reads as `a`, not `a_`', () => {
  const core = sameAnswers('def f(a: list[int], b: list[int]) -> int:\n    t = 0\n    for x in a:\n        t += x\n    return t + len(a) - len(b)\n', [[[1, 2], [3]], [[], []]]);
  assert.match(core, /^To f with a and b:/m);
  assert.match(core, /For each x in a:/);
  assert.doesNotMatch(core, /a_/);
});
