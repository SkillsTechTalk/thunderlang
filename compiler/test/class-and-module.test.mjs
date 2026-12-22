// A Python class with its own lines at the bottom of the file: the object is made, its methods are called, what they
// change stays changed, and both printed lines come out. And the two ways such a file can be less than whole are
// said: a class nothing in the Core can make, and a line at the top level that was left out. Either makes
// `complete` false, so a harness never takes a class for verified when it could not build one.
// The expected outputs were taken from python3 for the same files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';
import { pythonToCore } from '../src/core/from-python.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs');
const NOT_INSTALLED = /needs (?:a |the )?(?:JDK|Go|Rust|cargo|\.NET|dotnet|Python)|none was found|is not installed|was not found on the PATH/i;
const run = (core) => { const c = compileCore(core, { file: 'main.thunder' }); assert.ok(c.ok, `${JSON.stringify(c.diagnostics)}\n${core}`); return runInProcess({ entry: c, cwd: '.' }); };
const fn = (r, name) => r.functions.find((f) => f.name === name);
const has = (core, ...lines) => { for (const l of lines) assert.ok(core.includes(l), `${l}\n--- in ---\n${core}`); };

// ── a heap kept in a field called _a, read through a local called a ──

const PILE = `class Pile:
    """The smallest value is always on top."""

    def __init__(self):
        self._a = []

    def size(self):
        return len(self._a)

    def push(self, x):
        a = self._a
        a.append(x)
        i = len(a) - 1
        while i > 0 and a[i] < a[(i - 1) // 2]:
            a[i], a[(i - 1) // 2] = a[(i - 1) // 2], a[i]
            i = (i - 1) // 2

    def pop(self):
        a = self._a
        if not a:
            raise IndexError("pop from an empty pile")
        top = a[0]
        last = a.pop()
        if a:
            a[0] = last
            self._sink(0)
        return top

    def _sink(self, i):
        a = self._a
        while 2 * i + 1 < len(a):
            child = 2 * i + 1
            if child + 1 < len(a) and a[child + 1] < a[child]:
                child += 1
            if a[child] >= a[i]:
                return
            a[i], a[child] = a[child], a[i]
            i = child


p = Pile()
for x in [9, 4, 7, 1, 8, 2]:
    p.push(x)
print(p._a)
print(p.pop(), p.pop(), p.size())
`;
const PILE_SAYS = '[1, 4, 2, 9, 8, 7]\n1 2 4\n'; // python3

test('the object is made, filled in a loop, and both lines are printed', () => {
  const r = pythonToCore(PILE);
  assert.equal(r.complete, true, r.core);
  assert.deepEqual(r.module.notTranslated, []);
  assert.equal(r.module.steps, true);
  // The field keeps the author's name as far as Core can write it (_a is a_), beside the local a.
  has(r.core, 'A Pile has:\n  a_ is list', "Set a to self's a_", 'Set p to a Pile with a_ []', 'For each x in [9, 4, 7, 1, 8, 2]:\n  Pile push with p and x', "say p's a_", 'say "{Pile pop with p} {Pile pop with p} {Pile size with p}"');
  assert.deepEqual(r.functions.map((f) => [f.name, f.exact]), [['__init__', true], ['size', true], ['push', true], ['pop', true], ['_sink', true]]);
  assert.equal(fn(r, 'push').coreName, 'Pile push');
  assert.equal(fn(r, '_sink').coreName, 'Pile sink');
  assert.equal(run(r.core).stdout, PILE_SAYS);
});

// ── never used, deleted, and live slots; a constructor with an input; what a call changes is still there ──

const LOCKERS = `GONE = object()


class Lockers:
    def __init__(self, size):
        self.slots = [None] * size
        self.used = 0

    def _find(self, key):
        i = key % len(self.slots)
        for _ in range(len(self.slots)):
            slot = self.slots[i]
            if slot is None:
                return -1
            if slot is not GONE and slot == key:
                return i
            i = (i + 1) % len(self.slots)
        return -1

    def put(self, key):
        if self._find(key) >= 0:
            return False
        i = key % len(self.slots)
        for _ in range(len(self.slots)):
            slot = self.slots[i]
            if slot is None or slot is GONE:
                self.slots[i] = key
                self.used += 1
                return True
            i = (i + 1) % len(self.slots)
        return False

    def has(self, key):
        return self._find(key) >= 0

    def drop(self, key):
        i = self._find(key)
        if i < 0:
            return False
        self.slots[i] = GONE
        self.used -= 1
        return True

    def shape(self):
        return ["." if s is None else "x" if s is GONE else str(s) for s in self.slots]


box = Lockers(4)
print(box.put(1), box.put(5), box.put(9), box.put(1))
print(box.shape(), box.used)
print(box.drop(5), box.drop(5), box.has(9), box.has(5))
print(box.shape(), box.used)
print(box.put(0), box.put(13), box.shape(), box.has(0))
`;
// python3 prints True/False and ['.', '1', '5', '9']; Core says yes/no and shows the texts without quotes.
const LOCKERS_SAYS = 'yes yes yes no\n[., 1, 5, 9] 3\nyes no yes no\n[., 1, x, 9] 2\nyes yes [0, 1, 13, 9] yes\n';

test('a slot never used, a deleted slot and a live one stay three different things across calls', () => {
  const r = pythonToCore(LOCKERS);
  assert.equal(r.complete, true, r.core);
  has(r.core,
    'Keep GONE at a Marker with name "GONE"',
    'To make Lockers with size:\n  Give a Lockers with slots ([nothing] * size), used 0',
    'Give -1 when slot is nothing',                                         // never used: the search ends
    'Give i when slot is not the same one as GONE and slot is key',         // deleted: the search goes on
    'When slot is nothing or slot is the same one as GONE:',                // both can be filled again
    "self's slots at index i becomes GONE",
    'Set box to make Lockers with 4');
  assert.equal(run(r.core).stdout, LOCKERS_SAYS);
});

test('a constructor with no input and one with several; each object keeps its own state', () => {
  const src = `class Tally:
    def __init__(self, start=0, step=1):
        self._a = [start]
        self.step = step

    def bump(self):
        a = self._a
        a.append(a[-1] + self.step)
        return a[-1]


t = Tally()
u = Tally(10, 5)
print(t.bump(), t.bump(), u.bump(), t.bump())
print(t._a, u._a)
`;
  const r = pythonToCore(src);
  assert.equal(r.complete, true, r.core);
  has(r.core, 'To make Tally with start (0 if not given) and step (1 if not given):', 'Set t to make Tally with 0 and 1', 'Set u to make Tally with 10 and 5');
  assert.equal(run(r.core).stdout, '1 2 15 3\n[0, 1, 2, 3] [10, 15]\n'); // python3: the same
});

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the same output in ${target}`, { timeout: 900000 }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-class-'));
    try {
      for (const [py, want] of [[PILE, PILE_SAYS], [LOCKERS, LOCKERS_SAYS]]) {
        writeFileSync(join(dir, 'main.thunder'), pythonToCore(py).core);
        const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 600000 });
        if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
        assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, want);
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}

// ── what makes a file less than whole ──

test('a class nothing in the Core can make is said, and the file is not complete', () => {
  const said = (py) => { const r = pythonToCore(py); assert.equal(r.complete, false, r.core); return r.module.notTranslated.map((m) => `${m.line}: ${m.why}`).join('\n'); };
  // No __init__: its methods are functions that receive a Tally, and nothing gives them one.
  assert.match(said('class Tally:\n    count = 0\n\n    def bump(self):\n        self.count += 1\n        return self.count\n'),
    /^1: the class Tally is not a record in Core \(it has no __init__ that sets its fields\), so nothing here can make one: its methods are translated, the class is not$/m);
  assert.match(said('class Adder:\n    def add(self, n):\n        return n + 1\n'), /^1: the class Adder is not a record in Core \(it has no __init__/m);
  // Its constructor is another class's.
  assert.match(said('class Base:\n    def __init__(self):\n        self.n = 0\n\n\nclass Tally(Base):\n    def bump(self):\n        self.n += 1\n        return self.n\n'),
    /^6: the class Tally is not a record in Core \(it builds on Base\)/m);
  // A constructor with a line Core cannot say: the function is not exact, so the file is not complete either.
  const r = pythonToCore('class Tally:\n    def __init__(self, path):\n        self.n = 0\n        with open(path) as f:\n            self.text = f.read()\n\n    def bump(self):\n        self.n += 1\n        return self.n\n');
  assert.equal(r.complete, false);
  assert.equal(fn(r, '__init__').exact, false);
  assert.match(fn(r, '__init__').notTranslated.map((m) => m.why).join('\n'), /Core has no step for a Python with yet/);
  // A class that is only a place for functions (no object is needed) is whole.
  assert.equal(pythonToCore('class Sums:\n    @staticmethod\n    def add(a: int, b: int):\n        return a + b\n').complete, true);
  // The same class with its __init__ is whole.
  assert.equal(pythonToCore('class Tally:\n    def __init__(self):\n        self.count = 0\n\n    def bump(self):\n        self.count += 1\n        return self.count\n').complete, true);
});

test('a line at the top level that is left out is said, and the file is not complete', () => {
  const src = PILE.replace('print(p._a)\n', 'print(p._a)\nimport sys\nsys.stdout.write("done")\n');
  const r = pythonToCore(src);
  assert.equal(r.complete, false, r.core);
  assert.ok(r.functions.every((f) => f.exact));
  assert.deepEqual(r.module.notTranslated.map((m) => m.code), ['sys.stdout.write("done")']);
  assert.match(r.core, /# Not translated \(line \d+\): calls sys\.stdout\.write, which Core does not know/);
  // The part that was translated does not carry on past the missing line as if nothing were missing.
  const o = run(r.core);
  assert.notEqual(o.status, 0);
  assert.equal(o.stdout, '[1, 4, 2, 9, 8, 7]\n');
  // With only the functions translated and the file's own lines missing, it is not complete either.
  const lines = pythonToCore('def double(n: int):\n    return n * 2\n\nwith open("x") as f:\n    print(double(len(f.read())))\n');
  assert.equal(lines.complete, false);
  assert.ok(lines.module.notTranslated.length > 0);
});
