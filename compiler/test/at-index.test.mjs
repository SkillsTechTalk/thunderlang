// at index i: a position counted from 0, for numbers that come counted that way (scores at index 0 is the first). It
// reads and writes through the same checked step as "at" (scores at 1 is still the first); no mode, and a value of
// yours named index keeps its meaning. Run on the engine and on every language Thunder writes.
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
const CONTRACT = 'Set scores to [40, 75, 94]\nSet i to 0\nSay scores at 1\nSay scores at index i\nSet scores at index i to 88\nSay scores at 1\n';
const NESTED = 'Set board to [[1, 2, 3], [4, 5, 6]]\nSet r to 1\nSet c to 2\nSay board at index r at index c\nSet board at index r at index c to 60\nSay board\nSay board at r at c\nSay board at index 0 at index 0\nSay board at index (r - 1) at index (c - 2)\nSay board at r at index c\nSay board at index r at c\nSay "abc" at index 1\nSay board at index 9 otherwise [0]\n';
const NESTED_OUT = '6\n[[1, 2, 3], [4, 5, 60]]\n2\n1\n1\n3\n5\nb\n[0]\n';
const NOT_INSTALLED = /needs (?:a |the )?(?:JDK|Go|Rust|cargo|\.NET|dotnet|Python)|none was found|is not installed|was not found on the PATH/i;
const compiled = (src) => compileCore(src, { file: 'main.thunder' });
const engine = (src) => { const c = compiled(src); assert.ok(c.ok, JSON.stringify(c.diagnostics)); return runInProcess({ entry: c, cwd: '.' }); };
const problem = (src) => { const c = compiled(src); assert.equal(c.ok, false, src); return c.diagnostics.map((d) => `${d.line}: ${d.message}${d.hint ? ` ${d.hint}` : ''}`).join('\n'); };

test('the contract: 40, 40, 88 on the engine; nested reads and writes, mixed with positions from 1', () => {
  assert.equal(engine(CONTRACT).stdout, '40\n40\n88\n');
  assert.equal(engine(NESTED).stdout, NESTED_OUT);
});

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the same output in ${target}`, { timeout: 600000 }, (t) => {
    for (const [src, want] of [[CONTRACT, '40\n40\n88\n'], [NESTED, NESTED_OUT]]) {
      const dir = mkdtempSync(join(tmpdir(), 'thunder-index-'));
      try {
        writeFileSync(join(dir, 'main.thunder'), src);
        const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 300000 });
        if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) { t.skip(`${target} is not installed here`); return; }
        assert.equal(r.stdout, want, r.stderr);
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }
  });
}

test('a value named index keeps its meaning: alone, in a sum, as part of a longer name', () => {
  assert.equal(engine('Set scores to [40, 75, 94]\nSet index to 2\nSay scores at index\nSay scores at index + 1\n').stdout, '75\n76\n');
  assert.equal(engine('Set scores to [4, 5, 6]\nSet index best to 2\nSay scores at index best\n').stdout, '5\n');
  assert.equal(engine('For each index in [5, 6]:\n  Say index\n').stdout, '5\n6\n');
  // (index followed by another value was never a whole step, so there it is the position counted from 0.)
  assert.equal(engine('Set scores to [40, 75, 94]\nSet index to 2\nSet i to 0\nSay scores at index i\n').stdout, '40\n');
});

test('a map has keys, not positions: at index on a map is refused, with the lookup to write instead; map key 0 is untouched', () => {
  assert.match(problem('Set counts to {0: "zero", 1: "one"}\nSay counts at index 0\n'), /^2: "at index" counts positions from 0 in a list or a text, but a map has keys, not positions\. Look up the key itself: counts at 0\./);
  assert.equal(engine('Set counts to {0: "zero", 1: "one"}\nSay counts at 0\n').stdout, 'zero\n');
});

test('an index is a whole number, and says that index 0 is the first', () => {
  assert.match(problem('Set scores to [40, 75, 94]\nSay scores at index 0.5\n'), /An index is a whole number \(index 0 is the first item\), but this is a number/);
  assert.match(problem('Set w to "abc"\nSay w at index 0.5\n'), /index 0 is the first letter/);
});

test('an index past the end, or below 0, stops the program instead of giving a value', () => {
  for (const src of ['Set scores to [40, 75, 94]\nSay scores at index 3\n', 'Set scores to [40, 75, 94]\nSay scores at index -1\n', 'Set scores to []\nSay scores at index 0\n']) {
    const r = engine(src);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /There is no index (?:3|-1|0): the list (?:has 3 items \(indexes 0 to 2\)|is empty)\./);
  }
});

test('show frames with 2 calls a function of yours of that name; Show alone is still for a Screen', () => {
  assert.equal(engine('To show frames with n:\n  Say "frames {n}"\n  Give n * 2\n\nSay show frames with 2\nshow frames with 3\n').stdout, 'frames 2\n4\nframes 3\n');
  assert.match(problem('Set x to 1\nShow x\n'), /^2: "Show" is used inside a "Screen"/);
  assert.match(problem('show frames with 2\n'), /To call a function of yours, name it as its "To" line does/);
});

test('names next to the new words: copy, full copy, a function called copy, and A alone (a name, as in Python)', () => {
  assert.equal(engine('Set copy to [1, 2]\nSet other to a copy of copy\nAdd 3 to copy\nSay "{copy} {other}"\n').stdout, '[1, 2, 3] [1, 2]\n');
  assert.equal(engine('Set full copy to 3\nSay full copy + 1\n').stdout, '4\n');
  assert.equal(engine('To copy with x:\n  Give x\n\nSay copy with 3\nSay a copy of [1]\n').stdout, '3\n[1]\n');
  assert.equal(engine('Set A to 3\nSay A + 1\nSay a copy of [A]\n').stdout, '4\n[3]\n'); // (a name, and still the article before a word)
});
