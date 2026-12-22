// `counts at (s at i)`: the entry of counts for one letter of s. The bracket carries meaning when s has no known kind
// (an input of a function): without it the line reads as `(counts at s) at i`, the entry of an entry. Translations
// used to drop that bracket, so a Java or Python `counts.get(s.charAt(i))` / `counts[s[i]]` stopped with "There is no
// entry for …" when it ran. Found by running one corpus of Java and Python solutions on the engine and in every
// language Thunder writes. Every language gives the same output; a language whose tools are not installed is skipped
// and said, never counted as passing.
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
import { pythonToCore } from '../src/core/from-python.mjs';
import { fewerBrackets } from '../src/core/brackets.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs');
const NOT_INSTALLED = /needs (?:a |the )?(?:JDK|Go|Rust|cargo|\.NET|dotnet|Python)|none was found|is not installed|was not found on the PATH/i;
const run = (src) => { const c = compileCore(src, { file: 'main.thunder' }); assert.ok(c.ok, JSON.stringify(c.diagnostics)); return runInProcess({ entry: c, cwd: '.' }); };

const JAVA = `class Solution {
    public int firstAlone(String s) {
        Map<Character, Integer> counts = new HashMap<>();
        for (char ch : s.toCharArray()) counts.merge(ch, 1, Integer::sum);
        for (int i = 0; i < s.length(); i++) if (counts.get(s.charAt(i)) == 1) return i;
        return -1;
    }
    public int firstAgain(int[] nums) {
        Map<Integer, Integer> seen = new HashMap<>();
        for (int i = 0; i < nums.length; i++) {
            if (seen.containsKey(nums[i])) return seen.get(nums[i]);
            seen.put(nums[i], i);
        }
        return -1;
    }
}
`;
const PYTHON = `def first_alone(s: str) -> int:
    counts: dict[str, int] = {}
    for ch in s:
        counts[ch] = counts.get(ch, 0) + 1
    for i in range(len(s)):
        if counts[s[i]] == 1:
            return i
    return -1

def first_again(nums: list[int]) -> int:
    seen: dict[int, int] = {}
    for i in range(len(nums)):
        if nums[i] in seen:
            return seen[nums[i]]
        seen[nums[i]] = i
    return -1
`;
const CALLS = '\nSay first alone with "stress"\nSay first alone with "aabb"\nSay first again with [5, 7, 9, 7, 5]\nSay first again with [1, 2]\n';
const WANT = '1\n-1\n1\n-1\n';
const fromJava = () => codeToCore(JAVA, 'java'), fromPython = () => pythonToCore(PYTHON);

test('an entry looked up by an entry keeps its bracket, from Java and from Python', () => {
  for (const r of [fromJava(), fromPython()]) {
    assert.ok(r.functions.length === 2 && r.functions.every((f) => f.exact), r.core);
    assert.match(r.core, /counts at \(s at index i\)/);
    assert.match(r.core, /seen at \(nums at index i\)/);
    assert.doesNotMatch(r.core, /counts at s at|seen at nums at/);
    assert.equal(run(r.core + CALLS).stdout, WANT);
  }
});

test('the bracket is what decides it: without one, an input of no known kind is read as the entry of an entry', () => {
  const grid = 'To cell with grid, r and c:\n  Give grid at r at c\n\nSay cell with [[1, 2], [3, 4]] and 2 and 1\n';
  assert.equal(run(grid).stdout, '3\n'); // (grid at r) at c, as before
  const letters = 'To tally with counts and s:\n  Give counts at (s at 1)\n\nSet m to an empty map\nSet m at "a" to 7\nSay tally with m and "ab"\n';
  assert.equal(run(letters).stdout, '7\n');
});

test('other brackets are still taken out, and these two stay', () => {
  assert.equal(fewerBrackets('Set n to (the count of xs)\n'), 'Set n to the count of xs\n');
  assert.equal(fewerBrackets('To f with grid, r and c:\n  Give (grid at (r + 1)) at (c + 1)\n'), 'To f with grid, r and c:\n  Give grid at (r + 1) at (c + 1)\n');
  assert.equal(fewerBrackets('To f with counts and s:\n  Give (counts at (s at 1))\n'), 'To f with counts and s:\n  Give counts at (s at 1)\n');
  assert.equal(fewerBrackets('To f with counts and s:\n  Set counts at (s at 1) to 2\n'), 'To f with counts and s:\n  Set counts at (s at 1) to 2\n');
});

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the Java translation gives the same output in ${target}`, { timeout: 600000 }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-entry-'));
    try {
      writeFileSync(join(dir, 'main.thunder'), fromJava().core + CALLS);
      const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 300000 });
      if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
      assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, WANT);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}
