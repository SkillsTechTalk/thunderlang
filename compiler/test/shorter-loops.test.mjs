// Shorter loops that mean what the longer ones mean, so a program reads the way a person says it:
//   For each i below n:  (For each i from 0 to n - 1:)     For each i from 2 below n:  (… from 2 to n - 1:)
//   n separate lists     (a list of n new empty lists)     n separate ([0] * m)        (the value, made n times)
//   Swap xs at i with xs at j   (Set xs at i, xs at j to xs at j, xs at i)
//   Skip to the next one when …  and  Leave the loop when …  on one line, in a translation.
// The old spellings keep working. Every language Thunder writes gives the same output; a language whose tools are not
// installed is skipped and said, never counted as passing.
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
const run = (src) => { const c = compileCore(src, { file: 'main.thunder' }); assert.ok(c.ok, JSON.stringify(c.diagnostics)); return runInProcess({ entry: c, cwd: '.' }); };
const problem = (src) => compileCore(src, { file: 'main.thunder' }).diagnostics[0]?.message ?? null;

// Counting below a number, rows that are each their own list, and two entries trading places.
const PROGRAM = `To bubble sort with xs:
  Set n to count of xs
  For each pass below n - 1:
    For each i below n - 1 - pass:
      When (xs at index i) is above (xs at index (i + 1)):
        Swap xs at index i with xs at index (i + 1)
  Give xs

Set n to 4
For each i below n:
  Say i
For each i from 2 below n:
  Say i * 10
For each i from 1 below 10 by 4:
  Say i * 100
For each i below 0:
  Say "never said"
Say i * i for each i below n
Say (r * 3 + c for each c below 3) for each r below 2
Say [i, j] for each i below 3 for each j from i + 1 below 3
Say i for each i from 0 below 10 by 3 where i is not 3
Say (i is below n) for every i below n
Say (i is 3) for any i below n

Set rows to n separate lists
Add "first" to rows at 1
Add "third" to rows at 3
Add "more" to rows at 3
Say rows
Set grid to 2 separate ([0] * 3)
grid at 1 at 2 becomes 7
Say grid
Set seen to 2 separate sets
Add 5 to seen at 2
Say count of seen at 1
Say count of seen at 2
Set tallies to 2 separate maps
tallies at 1 at "a" becomes 1
Say count of tallies at 1
Say count of tallies at 2
Say 0 separate lists
Say count of ((n + 1) separate lists)
Say 2 separate (2 separate lists)

Set xs to [5, 2, 9, 1]
Swap xs at 1 with xs at 4
Say xs
Swap xs at index 0 with xs at index 0
Say xs
Set low, high to 1, 2
Swap low with high
Say "{low} {high}"
Say bubble sort with [4, 1, 3, 2]
`;
const WANT = '0\n1\n2\n3\n20\n30\n100\n500\n900\n[0, 1, 4, 9]\n[[0, 1, 2], [3, 4, 5]]\n[[0, 1], [0, 2], [1, 2]]\n[0, 6, 9]\nyes\nyes\n'
  + '[[first], [], [third, more], []]\n[[0, 7, 0], [0, 0, 0]]\n0\n1\n1\n0\n[]\n5\n[[[], []], [[], []]]\n'
  + '[1, 2, 9, 5]\n[1, 2, 9, 5]\n2 1\n[1, 2, 3, 4]\n';

// The same program in the spellings Thunder had before: it must say the same.
const OLD = PROGRAM
  .replace(/For each (\w+) below (.+):/g, 'For each $1 from 0 to $2 - 1:')
  .replace(/For each (\w+) from (\d+) below (\w+) by (\d+):/g, 'For each $1 from $2 to $3 - 1 by $4:')
  .replace(/For each (\w+) from (\d+) below (\w+):/g, 'For each $1 from $2 to $3 - 1:')
  .replace(/for (each|any|every) (\w+) from (.+?) below (\w+)/g, 'for $1 $2 from $3 to $4 - 1')
  .replace(/for (each|any|every) (\w+) below (\w+)/g, 'for $1 $2 from 0 to $3 - 1')
  .replace('n separate lists', '[] for each k from 1 to n').replace('2 separate ([0] * 3)', '([0] * 3) for each k from 1 to 2')
  .replace('2 separate sets', 'an empty set for each k from 1 to 2').replace('2 separate maps', 'an empty map for each k from 1 to 2')
  .replace('0 separate lists', '[] for each k from 1 to 0').replace('(n + 1) separate lists', '[] for each k from 1 to n + 1')
  .replace('2 separate (2 separate lists)', '([] for each k from 1 to 2) for each j from 1 to 2')
  .replace(/Swap (.+) with (.+)/g, 'Set $1, $2 to $2, $1');

test('below, separate, and Swap mean what the longer spellings mean', () => {
  assert.equal(run(PROGRAM).stdout, WANT);
  assert.doesNotMatch(OLD, /each \w+ below|\d below|separate|Swap/);
  assert.equal(run(OLD).stdout, WANT);
});

test('separate rows are each their own: adding to one leaves the others empty', () => {
  assert.equal(run('Set rows to 3 separate lists\nAdd 1 to rows at 1\nSay rows\nSay (rows at 2) is the same list as (rows at 3)\n').stdout, '[[1], [], []]\nno\n');
  // ([] * 3 would be one empty list; [[]] * 3 is the same row three times.)
  assert.equal(run('Set rows to [[]] * 3\nAdd 1 to rows at 1\nSay rows\n').stdout, '[[1], [1], [1]]\n');
  // The value after "separate" is worked out each time.
  assert.equal(run('Set calls to [0]\nTo next with calls:\n  calls at 1 becomes calls at 1 + 1\n  Give calls at 1\n\nSay 3 separate (next with calls)\n').stdout, '[1, 2, 3]\n');
  assert.match(problem('Say 2.5 separate lists\n'), /whole number/);
});

test('names of yours that hold the new words keep their meaning', () => {
  assert.equal(run('Set i below to 3\nFor each i below in [1, 2]:\n  Say i below\n').stdout, '1\n2\n');
  assert.equal(run('Set n separate lists to 4\nSay n separate lists\n').stdout, '4\n');
  assert.equal(run('Set separate to 5\nSay 2 separate (separate + 1)\nSet lists to 3\nSay 2 separate lists\nSay 2 separate (lists)\n').stdout, '[6, 6]\n[[], []]\n[3, 3]\n');
  assert.equal(run('To swap with a:\n  Say a\n\nswap with 3\nSet swap count to 2\nSay swap count\n').stdout, '3\n2\n');
  // (One name that holds "below" and "for each", from before the short form: it still goes through the list.)
  assert.equal(run('Say 1 for each i below n for each j in [1, 2]\n').stdout, '[1, 1]\n');
});

test('what is missing is said', () => {
  assert.match(problem('For each i below:\n  Say i\n'), /For each/);
  assert.match(problem('For each i below 2.5:\n  Say i\n'), /whole number/);
  assert.match(problem('Set x to 1\nSwap x\n'), /"Swap" needs "with"/);
  assert.match(problem('Swap 1 with 2\n'), /Only a name, a field/);
});

test('a translation prints the shorter loops', () => {
  const py = [
    'def f(xs, n, pairs):',
    '    rows = [[] for _ in range(n)]',
    '    grid = [[0] * 3 for _ in range(n)]',
    '    for i in range(n):',
    '        if i == 2:',
    '            continue',
    '        rows[i].append(i * 2)',
    '    for j in range(1, n):',
    '        if j == 3:',
    '            break',
    '        xs[j], xs[j - 1] = xs[j - 1], xs[j]',
    '    for k in range(n + 1):',
    '        grid[0][0] += k',
    '    total = 0',
    '    for _, w in pairs:',
    '        total += w',
    '    return rows, grid, xs, total',
    '',
  ].join('\n');
  const r = codeToCore(py, 'python');
  for (const want of ['Set rows to n separate lists', 'Set grid to n separate ([0] * 3)', 'For each i below n:', 'Skip to the next one when i is 2', 'For each j from 1 below n:', 'Leave the loop when j is 3',
    'Swap xs at index j with xs at j', 'For each k from 0 to n:', 'For each _ and w in pairs:']) assert.ok(r.core.includes(want), `${want}\n${r.core}`);
  assert.doesNotMatch(r.core, /unused/);
  const c = compileCore(`${r.core}\nSay f with [1, 2, 3, 4, 5] and 5 and [("a", 2), ("b", 3)]\n`, { file: 'main.thunder' });
  assert.ok(c.ok, JSON.stringify(c.diagnostics));
  assert.equal(runInProcess({ entry: c, cwd: '.' }).stdout, '[[[0], [2], [], [6], [8]], [[15, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], [2, 3, 1, 4, 5], 5]\n');
});

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the same output in ${target}`, { timeout: 600000 }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-loops-'));
    try {
      writeFileSync(join(dir, 'main.thunder'), PROGRAM);
      const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 300000 });
      if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
      assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, WANT);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}
