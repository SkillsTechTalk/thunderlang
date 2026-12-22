// Shorter spellings that mean what the longer ones mean, so a program reads the way a person says it:
//   While c:  (Repeat while c:)   x exists  (x is not nothing)   x becomes y  (Set x to y)   a as a name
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
import { respellCore } from '../src/core/core-printer.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs');
const NOT_INSTALLED = /needs (?:a |the )?(?:JDK|Go|Rust|cargo|\.NET|dotnet|Python)|none was found|is not installed|was not found on the PATH/i;
const run = (src) => { const c = compileCore(src, { file: 'main.thunder' }); assert.ok(c.ok, JSON.stringify(c.diagnostics)); return runInProcess({ entry: c, cwd: '.' }); };
const problem = (src) => compileCore(src, { file: 'main.thunder' }).diagnostics[0]?.message ?? null;

// A binary search, a found-or-not check, and a list named a: the new spellings next to the old ones.
const PROGRAM = `To find with a and target:
  Set low, high to 1, count of a
  While low is at most high:
    Set middle to (low + high) / 2 rounded down
    When (a at middle) is target:
      Give middle
    When (a at middle) is below target:
      low becomes middle + 1
    Otherwise:
      high becomes middle - 1
  Give nothing

Set a to [2, 3, 5, 7, 11]
Set seven place to find with a and 7
Set four place to find with a and 4
Say seven place
Say seven place exists
Say four place exists
When four place is not nothing:
  Say "never said"
Set count to 0
Repeat while count is less than 3:
  count becomes count + 1
a at 1 becomes 1
Say a
Say count
`;
const WANT = '4\nyes\nno\n[1, 3, 5, 7, 11]\n3\n';

test('While, exists, and becomes mean what the longer spellings mean', () => {
  assert.equal(run(PROGRAM).stdout, WANT);
  const old = PROGRAM.replace(/^(\s*)While /m, '$1Repeat while ').replace(/(\w+) exists/g, '$1 is not nothing')
    .replace(/^(\s*)(.+?) becomes /gm, '$1Set $2 to ');
  assert.notEqual(old, PROGRAM);
  assert.equal(run(old).stdout, WANT);
});

test('becomes changes a name, a field, or an entry; Set … to still works for all three', () => {
  const src = 'A Box has:\n  size is whole number\n\nSet b to a Box with size 1\nb\'s size becomes 2\nSet xs to [1, 2]\nxs at 2 becomes 5\nSet n to 1\nn becomes n * 10\nSay "{b\'s size} {xs} {n}"\n';
  assert.equal(run(src).stdout, '2 [1, 5] 10\n');
  assert.equal(run(src.replace("b's size becomes 2", "Set b's size to 2")).stdout, '2 [1, 5] 10\n');
});

test('a name of yours called exists, or a line that only reads like one, keeps its meaning', () => {
  assert.equal(run('Set exists to 3\nSay exists + 1\n').stdout, '4\n');
  assert.equal(run('Say "the price becomes 3"\n').stdout, 'the price becomes 3\n'); // (text, not a step)
  assert.match(problem('total becomes\n'), /.+/); // (nothing after becomes: a problem, said)
});

test('a on its own is a name, also called as a function; before another word it is still "a"', () => {
  assert.equal(run('Set a to [3, 1]\nAdd 2 to a\nSay a sorted\nSay a copy of a\nSay count of a\n').stdout, '[1, 2, 3]\n[3, 1, 2]\n3\n');
  assert.equal(run('To make adder with n:\n  To add with x:\n    Give x + n\n  Give the function add\n\nSet a to make adder with 2\nSay a(5)\nSay a with 1\n').stdout, '7\n3\n');
  assert.equal(run('To f with a and b:\n  Give a * b\n\nSay f with 6 and 7\n').stdout, '42\n');
});

test('translations print the shorter spellings, and Set for a first value', () => {
  const r = codeToCore('def search(nums, target):\n    lo, hi = 0, len(nums) - 1\n    while lo <= hi:\n        mid = (lo + hi) // 2\n        if nums[mid] < target:\n            lo = mid + 1\n        elif nums[mid] > target:\n            hi = mid - 1\n        else:\n            return mid\n    return -1\n\ndef first(node):\n    if node is not None:\n        return 1\n    a = 0\n    a = a + 2\n    return a\n', 'python');
  for (const want of ['Set lo, hi to 0, count of nums - 1', 'While lo is at most hi:', 'Set mid to (lo + hi) / 2 rounded down', 'is below target:', 'is above target:', 'lo becomes mid + 1', 'hi becomes mid - 1', 'Give 1 when node exists', 'Set a to 0', 'a becomes a + 2']) assert.ok(r.core.includes(want), `${want}\n${r.core}`);
  assert.doesNotMatch(r.core, /\ba_\b|the count of|Repeat while|is not nothing|is less than|is more than/);
  assert.equal(compileCore(r.core, { file: 'main.thunder' }).ok, true);
});

test('respelling leaves text, comments, and a program that names something exists or becomes alone', () => {
  assert.equal(respellCore('Say "the count of xs is less than 3"\n# Repeat while x is not nothing\n'), 'Say "the count of xs is less than 3"\n# Repeat while x is not nothing\n');
  assert.equal(respellCore('Set exists to 1\nSay x is not nothing\n'), 'Set exists to 1\nSay x is not nothing\n');
  assert.equal(respellCore('To set up with self and owner:\n  Set self\'s owner to owner\n  Set self\'s owner to "x"\n'), 'To set up with self and owner:\n  Set self\'s owner to owner\n  self\'s owner becomes "x"\n');
});

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the same output in ${target}`, { timeout: 600000 }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-spell-'));
    try {
      writeFileSync(join(dir, 'main.thunder'), PROGRAM);
      const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 300000 });
      if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
      assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, WANT);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}
