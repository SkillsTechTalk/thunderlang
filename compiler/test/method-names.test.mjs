// A method a class keeps to itself reads without its underscore: _grow is "DynArray grow", not DynArray_grow. Only
// where no other function has that name: the languages Thunder writes spell "Tally find" and Tally_find the same way,
// so two functions that differ only by "_" for a space never both keep the name.
// Every language Thunder writes gives the same output; one whose tools are not installed is skipped and said.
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
import { methodName } from '../src/core/core-printer.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs');
const NOT_INSTALLED = /needs (?:a |the )?(?:JDK|Go|Rust|cargo|\.NET|dotnet|Python)|none was found|is not installed|was not found on the PATH/i;
const run = (src) => { const c = compileCore(src, { file: 'main.thunder' }); assert.ok(c.ok, JSON.stringify(c.diagnostics)); return runInProcess({ entry: c, cwd: '.' }); };
const problem = (src) => compileCore(src, { file: 'main.thunder' }).diagnostics[0]?.message ?? null;
const core = (py) => { const r = codeToCore(py, 'python'); assert.ok(r.functions.every((f) => f.exact), JSON.stringify(r.functions.filter((f) => !f.exact))); return r.core; };

// A class written for this test: _find beside find, and _bump beside a function called tally_bump.
const TALLY = 'class Tally:\n    def __init__(self):\n        self.n = 0\n\n    def _bump(self, amount):\n        self.n += amount\n\n    def _find(self):\n        return self.n\n\n    def find(self):\n        return self._find() + 1\n\n    def add(self):\n        self._bump(2)\n        return self.find()\n\ndef tally_bump(t):\n    t._bump(5)\n    return t.n\n\nt = Tally()\nprint(t.add())\nprint(tally_bump(t))\n';
const TALLY_WANT = '3\n7\n';
// One with nothing in the way: both methods it keeps to itself read as words.
const PLAIN = 'class Ring:\n    def __init__(self, size):\n        self.size = size\n        self.at = 0\n\n    def _wrap(self, i):\n        return i % self.size\n\n    def _step(self):\n        self.at = self._wrap(self.at + 1)\n\n    def turn(self, times):\n        for _ in range(times):\n            self._step()\n        return self.at\n\nr = Ring(5)\nprint(r.turn(7))\nprint(r.turn(4))\n';
const PLAIN_WANT = '2\n1\n';

test('_grow reads as "DynArray grow"; a name that is taken, or holds a Thunder word, stays as it was', () => {
  const others = new Map([['_grow', 1], ['append', 1], ['_append', 1], ['__iter__', 1], ['_to_list', 1]]);
  assert.equal(methodName('DynArray', '_grow', others), 'DynArray grow');
  assert.equal(methodName('DynArray', '__iter__', others), 'DynArray iter');
  assert.equal(methodName('DynArray', '_append', others), 'DynArray_append'); // (append is another method)
  assert.equal(methodName('DynArray', '_to_list', others), 'DynArray_to_list'); // ("to" is a Thunder word)
  assert.equal(methodName('DynArray', '_grow'), 'DynArray_grow'); // (the other methods are not known: as before)
  assert.equal(methodName('A', '_m', new Map([['_m', 1]])), 'A_m'); // ("A m" would be the article and m)
  const c = core(TALLY);
  // _find stays apart from find, and _bump from the function tally_bump: the languages Thunder writes spell
  // "Tally bump" and "tally bump" the same way, so one of them gets a number.
  assert.match(c, /^To Tally find with self:/m);
  assert.match(c, /^To Tally_find_2 with self:/m);
  assert.match(c, /^To tally bump with t:/m);
  assert.match(c, /^To Tally_bump_2 with self and amount:/m);
  assert.equal(run(c).stdout, TALLY_WANT);
});

test('a translation calls the method by its words, and it runs the same', () => {
  const c = core(PLAIN);
  for (const want of ['To Ring wrap with self and i:', 'To Ring step with self:', 'Ring wrap with self and', 'Ring step with self']) assert.ok(c.includes(want), `${want}\n${c}`);
  assert.doesNotMatch(c, /Ring_/);
  assert.equal(run(c).stdout, PLAIN_WANT);
});



// ── every language ──

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the same output in ${target}`, { timeout: 900000 }, (t) => {
    const cases = [[core(TALLY), TALLY_WANT], [core(PLAIN), PLAIN_WANT]];
    for (const [src, want] of cases) {
      const dir = mkdtempSync(join(tmpdir(), 'thunder-names-'));
      try {
        writeFileSync(join(dir, 'main.thunder'), src);
        const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 300000 });
        if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
        assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, want);
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }
  });
}
