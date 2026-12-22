// Fewer brackets, with the same meaning (core/brackets.mjs, and two lines a person may now write):
//   count of xs - 1      xs at mid is below target      2 * n + 1      grid at r at c      x is not in seen
//   Give low, high       For each x, y in (1, 2), (3, 4):                (several values are one group)
// A bracket goes only where a reader takes the line the same way without it, and never where it changes the meaning:
// `(prices at 1) * 2`, `xs at (i + 1)`, `not (a and b)` keep theirs. Every program that compiled before means the same.
// Every language Thunder writes gives the same output; a language whose tools are not installed is skipped and said.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore, parseCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';
import { fewerBrackets } from '../src/core/brackets.mjs';
import { pythonToCore } from '../src/program.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs');
const NOT_INSTALLED = /needs (?:a |the )?(?:JDK|Go|Rust|cargo|\.NET|dotnet|Python)|none was found|is not installed|was not found on the PATH/i;
const run = (src) => { const c = compileCore(src, { file: 'main.thunder' }); assert.ok(c.ok, `${JSON.stringify(c.diagnostics)}\n${src}`); return runInProcess({ entry: c, cwd: '.' }); };
const problem = (src) => compileCore(src, { file: 'main.thunder' }).diagnostics[0] ?? null;
// What a program means: the Python Thunder writes for it (after the checker has settled every part), and, where only
// brackets differ, its parsed steps with positions and brackets left out.
const written = (src) => { const c = compileCore(src, { file: 'main.thunder' }); assert.ok(c.ok, `${JSON.stringify(c.diagnostics)}\n${src}`); return c.python; };
const meaning = (src) => { const p = parseCore(src); assert.deepEqual(p.diagnostics, [], src); return JSON.stringify(p.body, (k, v) => { if (k === 'line' || k === 'col') return undefined; while (v && v.k === 'paren') v = v.e; return v; }); };

const fn = (body) => `To pick with u, v:\n  Give u\n\nTo f with a1, b1, xs, grid, seen:\n${body.map((l) => `  ${l}`).join('\n')}\n`;
const one = (line) => { const src = fn([line]), out = fewerBrackets(src); assert.equal(written(out), written(src), line); return out.split('\n')[4].trim(); };

test('a part that takes a value loses its brackets before a question, "and", or "or"', () => {
  assert.equal(one('When (xs at a1) is less than b1:\n    Give 1'), 'When xs at a1 is less than b1:');
  assert.equal(one('Give (xs at (a1 + 1)) is at most (xs at b1)'), 'Give xs at (a1 + 1) is at most xs at b1');
  assert.equal(one('Give (the count of xs) is 0 or (the last of xs) is a1'), 'Give the count of xs is 0 or the last of xs is a1');
  assert.equal(one('Give a1 is more than 0 and (xs at a1) is not nothing'), 'Give a1 is more than 0 and xs at a1 is not nothing');
});

test('count of, sum of, largest of and the like stand next to arithmetic without brackets', () => {
  assert.equal(one('Set last to (the count of xs) - 1'), 'Set last to the count of xs - 1');
  assert.equal(one('Give (the sum of xs) / (the count of xs)'), 'Give the sum of xs / the count of xs');
  assert.equal(one('Give 1 + (the largest of [a1, b1])'), 'Give 1 + the largest of [a1, b1]');
  assert.equal(one('Give [0] * (the count of xs)'), 'Give [0] * the count of xs');
});

test('times and divided inside plus and minus, sums before a question, and runs of one sign', () => {
  assert.equal(one('Give ((2 * a1) + 1) is less than (b1 - 1)'), 'Give 2 * a1 + 1 is less than b1 - 1');
  assert.equal(one('Give (a1 - b1) - 1'), 'Give a1 - b1 - 1');
  assert.equal(one('Give a1 - (b1 * 2) - (a1 / 4)'), 'Give a1 - b1 * 2 - a1 / 4');
  assert.equal(one('Give (a1 * b1) * 2'), 'Give a1 * b1 * 2');
  assert.equal(one('Give pick with (a1 + 1) and (b1 * 2)'), 'Give pick with a1 + 1 and b1 * 2');
  assert.equal(one('Give ((a1 is 1) and (b1 is 2)) and (a1 is less than b1)'), 'Give a1 is 1 and b1 is 2 and a1 is less than b1');
  assert.equal(one('Give (x * 2) for each x in xs where (x + 1) is more than a1'), 'Give x * 2 for each x in xs where x + 1 is more than a1');
  assert.equal(one('Give (pick with x and 1) for each x in xs'), 'Give pick with x and 1 for each x in xs');
});

test('the words of a step mark where a value ends: from, to, down to, at … in, item … from', () => {
  assert.equal(one('For each i from (a1 + 1) to (b1 - 1):\n    Give i'), 'For each i from a1 + 1 to b1 - 1:');
  assert.equal(one('For each i from (b1 - 1) down to 0:\n    Give i'), 'For each i from b1 - 1 down to 0:');
  assert.equal(one('Insert a1 at (b1 + 1) in xs'), 'Insert a1 at b1 + 1 in xs');
  assert.equal(one('Remove item (a1 + 1) from xs'), 'Remove item a1 + 1 from xs');
  assert.equal(one('Give [(a1, (b1 + 1)), ((a1 - 1), b1)]'), 'Give [(a1, b1 + 1), (a1 - 1, b1)]');
});

test('an entry of an entry reads left to right, as the checker reads it', () => {
  assert.equal(one('Give (grid at a1) at b1'), 'Give grid at a1 at b1');
  assert.equal(one('Give ((grid at a1) at 1) is at most (grid at b1) at 1'), 'Give grid at a1 at 1 is at most grid at b1 at 1');
  // (xs holds entries, so `grid at xs at 1` would be grid at (xs at 1): the bracket stays.)
  assert.equal(fewerBrackets('To g with grid and xs as list of whole number:\n  Give (grid at xs) at 1\n').split('\n')[1].trim(), 'Give (grid at xs) at 1');
});

test('brackets a reader needs stay, though the line would read back the same without them', () => {
  assert.equal(one('Give (xs at 1) * 2'), 'Give (xs at 1) * 2'); // never "the item at 1 * 2"
  assert.equal(one('Give (xs at a1) + 1'), 'Give (xs at a1) + 1');
  assert.equal(one('Give a1 + (xs at b1)'), 'Give a1 + (xs at b1)');
  assert.equal(one('Give (the absolute value of a1) - b1'), 'Give (the absolute value of a1) - b1'); // never |a1 - b1|
  assert.equal(one('Give (a1 * 2 mod 3) + 1'), 'Give (a1 * 2 mod 3) + 1');
  assert.equal(one('Give a1 + (b1 / 2 rounded down)'), 'Give a1 + (b1 / 2 rounded down)');
  assert.equal(one('Give (a1 / b1) * 2'), 'Give (a1 / b1) * 2');
  assert.equal(one('Give (a1 is 1 and b1 is 2) or a1 is 3'), 'Give (a1 is 1 and b1 is 2) or a1 is 3');
  assert.equal(one('Give (pick with a1 and b1) + (pick with b1 and a1)'), 'Give (pick with a1 and b1) + (pick with b1 and a1)');
  assert.equal(one('Give a1 is less than (xs at 1 otherwise 0)'), 'Give a1 is less than (xs at 1 otherwise 0)');
  assert.equal(one('Add (items (a1 + 1) to (b1 + 1) of xs) to seen'), 'Add (items (a1 + 1) to (b1 + 1) of xs) to seen');
});

test('brackets that change the meaning stay', () => {
  for (const line of ['Give a1 * (b1 + 2)', 'Give xs at (a1 + 1)', 'Give a1 - (b1 - 1)', 'Give not (a1 is 1 and b1 is 2)', 'Give (pick with a1 and b1) is 1', 'Give -(a1 + b1)',
    'Give (a1 + b1) / 2 rounded down', 'Add (a1, b1) to seen', 'Set pair to (a1, b1)', 'Give (a1 + b1) at 1', 'Give (xs sorted) at 1']) assert.equal(one(line), line);
});

// ── two lines a person may now write ──

test('Give a, b gives one group, the same as Give (a, b)', () => {
  const src = 'To bounds with xs:\n  Give 0, 0 when xs is empty\n  Give the first of xs, the last of xs\n\nSet low, high to bounds with [4, 8, 15]\nSay low + high\nSay bounds with []\nSay bounds with [7]\n';
  assert.equal(run(src).stdout, '19\n[0, 0]\n[7, 7]\n');
  assert.equal(meaning(src), meaning(src.replace('Give 0, 0 when', 'Give (0, 0) when').replace('Give the first of xs, the last of xs', 'Give (the first of xs, the last of xs)')));
});

test('For each … in a, b, c: goes through the values written there', () => {
  const src = 'Set total to 0\nFor each x, y in (1, 2), (3, 4):\n  Increase total by x * y\nFor each step in 10, 20, 30:\n  Increase total by step\nSay total\n';
  assert.equal(run(src).stdout, '74\n');
  assert.equal(meaning(src), meaning(src.replace('in (1, 2), (3, 4):', 'in ((1, 2), (3, 4)):').replace('in 10, 20, 30:', 'in (10, 20, 30):')));
});

test('a line that meant something before still means it; what is not a group is still refused', () => {
  // A call with two values, written with a comma, is that call (never a group of two).
  const call = 'To larger with a and b:\n  Give a when a is more than b otherwise b\n\nTo top with a and b:\n  Give larger with a, b\n\nSay top with 3 and 9\n';
  assert.equal(run(call).stdout, '9\n');
  assert.equal(meaning(call), meaning(call.replace('Give larger with a, b', 'Give larger with a and b')));
  // The lines under a For each are read as they always were.
  assert.equal(problem('For each x in 1, 2:\n  Set y to x, 3\n')?.code, 'TC112');
  assert.equal(problem('To f with a:\n  Give a,\n')?.code, 'TC112'); // nothing after the comma
  assert.equal(problem('To f with a:\n  Give a, (a\n')?.code != null, true);
  assert.equal(problem('Set pair to 1, 2\n')?.code, 'TC112'); // only Give and For each … in take several values
  assert.equal(problem('Set xs to []\nAdd 1, 2 to xs\n')?.code, 'TC112');
  assert.equal(problem('Say 1, 2\n')?.code, 'TC112');
});

// ── translations ──

test('translations print without the brackets a reader does not need', () => {
  const py = [
    'def search(nums, target):', '    lo, hi = 0, len(nums) - 1', '    while lo <= hi:', '        mid = (lo + hi) // 2', '        if nums[mid] < target:', '            lo = mid + 1',
    '        elif nums[mid] > target:', '            hi = mid - 1', '        else:', '            return mid', '    return -1', '',
    'def mean(xs: list[int]):', '    return sum(xs) / len(xs)', '',
    'def new_ones(xs: list[int], seen: list[int]):', '    out = []', '    for x in xs:', '        if x not in seen:', '            out.append(2 * x + 1)', '    return out', '',
    'def bounds(xs: list[int]):', '    return min(xs), max(xs)', '',
    'def bump(counts: list[int], i: int):', '    counts[i] += 1', '    return counts', '',
    'def steps():', '    total = 0', '    for dr, dc in ((-1, 0), (1, 0)):', '        total += dr * dc', '    return total', ''].join('\n');
  const core = pythonToCore(py).core.replace(/ {2}#@\d+$/gm, '');
  assert.ok(compileCore(core, { file: 'main.thunder' }).ok, core);
  for (const want of ['Set lo, hi to 0, count of nums - 1', 'When nums at index mid is below target:', 'Otherwise when nums at index mid is above target:', 'Give sum of xs / count of xs',
    'Add 2 * x + 1 to out when x is not in seen', 'Give smallest of xs, largest of xs', 'Increase counts at index i by 1', 'For each dr and dc in (-1, 0), (1, 0):']) assert.ok(core.includes(want), `${want}\n${core}`);
  assert.equal(run(`${core}\nSay search with [2, 3, 5, 7, 11] and 7\nSay mean with [2, 4, 9]\nSay new ones with [1, 2, 3] and [2]\nSay bounds with [4, 8, 15]\nSay bump with [5, 6] and 1\nSay steps\n`).stdout, '3\n5\n[3, 7]\n[4, 15]\n[5, 7]\n0\n');
});

// ── the same answers everywhere ──

// Each line is written without brackets; BRACKETED is the same program with every one of them written out.
const PROGRAM = `To find with nums and target:
  Set low, high to 1, count of nums
  While low is at most high:
    Set middle to (low + high) / 2 rounded down
    When nums at middle is target:
      Give middle, yes
    When nums at middle is below target:
      low becomes middle + 1
    Otherwise:
      high becomes middle - 1
  Give low, no

To spread with xs:
  Give sum of xs / count of xs, count of xs - 1, 2 * count of xs + 1

Set grid to [[1, 2], [3, 4]]
Set r to 2
Set seen to [1, 4]
Set total to 0
For each x, y in (1, 2), (3, 4):
  Increase total by x * y
For each step in 10, 20, 30:
  Increase total by step
Insert 9 at r + 1 in seen
Remove item r - 1 from seen
Increase grid at 1 at r by total
Say total
Say find with [2, 3, 5, 7, 11] and 7
Say find with [2, 3, 5, 7, 11] and 4
Say spread with [2, 4, 6]
Say grid at r at 1
Say grid at 1 at r is above 70 and 3 is not in grid at 1
Say seen
Say x * 2 + 1 for each x in seen where x + 1 is above r
`;
const BRACKETED = PROGRAM.replace('1, count of nums', '1, (count of nums)').replace('When nums at middle is target', 'When (nums at middle) is target').replace('Give middle, yes', 'Give (middle, yes)')
  .replace('When nums at middle is below', 'When (nums at middle) is below').replace('Give low, no', 'Give (low, no)')
  .replace('Give sum of xs / count of xs, count of xs - 1, 2 * count of xs + 1', 'Give ((sum of xs) / (count of xs), (count of xs) - 1, (2 * (count of xs)) + 1)')
  .replace('in (1, 2), (3, 4):', 'in ((1, 2), (3, 4)):').replace('in 10, 20, 30:', 'in (10, 20, 30):').replace('at r + 1 in', 'at (r + 1) in').replace('item r - 1 from', 'item (r - 1) from')
  .replace('Increase grid at 1 at r by', 'Increase (grid at 1) at r by').replace('Say grid at r at 1\n', 'Say (grid at r) at 1\n')
  .replace('Say grid at 1 at r is above 70 and 3 is not in grid at 1', 'Say (((grid at 1) at r) is above 70) and (not (3 is in (grid at 1)))')
  .replace('Say x * 2 + 1 for each x in seen where x + 1 is above r', 'Say ((x * 2) + 1) for each x in seen where (x + 1) is above r');
const WANT = '74\n[4, yes]\n[3, no]\n[4, 2, 7]\n3\nyes\n[4, 9]\n[9, 19]\n';

test('the lines without brackets mean what the bracketed lines mean', () => {
  assert.equal(run(PROGRAM).stdout, WANT);
  assert.equal(run(BRACKETED).stdout, WANT);
  assert.notEqual(BRACKETED, PROGRAM);
  assert.equal(BRACKETED.split('(').length - PROGRAM.split('(').length, 26);
});

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the same output in ${target}`, { timeout: 600000 }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-brackets-'));
    try {
      writeFileSync(join(dir, 'main.thunder'), PROGRAM);
      const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 300000 });
      if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
      assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, WANT);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}
