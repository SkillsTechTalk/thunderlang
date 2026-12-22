// A Python generator works each value out only when it is asked for. Thunder writes one as a function that gathers
// its values in a list only where the file itself shows that is the same program (src/core/py-generators.mjs):
//   - every value is taken at once (list(g()), sum(g()), ", ".join(g())): Python works them all out there too; or
//   - the values are taken one at a time, and after its first value the generator cannot stop with an error, cannot
//     run forever and changes nothing, and the loop that takes them changes nothing the generator still reads.
// Any other generator stays refused, and the reason names what could not be shown. A function that calls one whose
// translation assumes something is conditional too, and says which function that comes from.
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
const run = (core) => { const c = compileCore(core, { file: 'main.thunder' }); assert.ok(c.ok, JSON.stringify(c.diagnostics)); return runInProcess({ entry: c, cwd: '.' }); };
const fn = (r, name) => r.functions.find((f) => f.name === name);
/** Why a function was not translated (every reason, joined). */
const why = (r, name) => { const f = fn(r, name); assert.equal(f.exact, false, `${name} should be refused\n${r.core}`); return f.notTranslated.map((m) => m.why).join(' | '); };
/** The whole file is in Core, and running it says this. */
const whole = (py, says) => { const r = pythonToCore(py); assert.equal(r.complete, true, r.core); assert.equal(run(r.core).stdout, says, r.core); return r; };

// ── the reported case: only the first value is asked for ──

const FIRST = `def values(n: int):
    yield n
    yield 10 // n

def first(n: int):
    for x in values(n):
        return x
    return -1

print(first(0))
`;

test('first(0) is 0 in Python: a generator whose later value can fail is not gathered early', () => {
  // python3 prints 0. Gathered in a list, 10 // 0 would be worked out before the loop could return.
  const r = pythonToCore(FIRST);
  assert.equal(r.complete, false);
  assert.match(why(r, 'values'), /values gives its values one at a time \(yield\), which Core does not have/);
  assert.match(why(r, 'values'), /the loop at line 6 takes its values one at a time, and after its first value, values divides by a value that may be 0/);
  assert.ok(!/Set out to \[\]/.test(r.core), r.core);
  // What is printed for it stops where the yield is, and never divides by zero.
  const c = compileCore(r.core, { file: 'main.thunder' });
  if (c.ok) { const o = runInProcess({ entry: c, cwd: '.' }); assert.notEqual(o.status, 0); assert.ok(!/divided by zero/.test(o.stderr), o.stderr); assert.match(o.stderr, /was not translated: yield n/); }
});

test('the same generator is gathered when every value is taken at once', () => {
  // list() asks for every value before anything else happens, in Python as in Core: first(0) fails in both.
  const src = FIRST.replace('for x in values(n):', 'for x in list(values(n)):');
  const r = pythonToCore(src);
  assert.equal(fn(r, 'values').exact, true, r.core);
  assert.equal(fn(r, 'values').conditional, false);
  assert.match(r.core, /To values with n:\n {2}Set out to \[\]\n {2}Add n to out\n {2}Add \(?10 \/ n rounded down\)? to out\n {2}Give out/);
  const o = run(r.core); // python3: ZeroDivisionError
  assert.notEqual(o.status, 0); assert.match(o.stderr, /divided by zero/);
  assert.equal(run(pythonToCore(src.replace('first(0)', 'first(5)')).core).stdout, '5\n'); // python3: 5
});

// ── one at a time, shown to be the same ──

const SAFE = `def squares(n: int):
    for i in range(n):
        yield i * i


def none_of_them():
    return
    yield 1


def spread(n: int):
    yield from squares(n)
    yield -1
    yield from none_of_them()


def first_above(n: int, limit: int):
    for x in squares(n):
        if x > limit:
            return x
    return -1


def until(n: int, stop: int):
    seen = []
    for x in squares(n):
        if x == stop:
            break
        seen.append(x)
    return seen


def pairs(n: int):
    out = []
    for a in squares(n):
        for b in squares(n):
            if a < b:
                out.append((a, b))
    return out


def twice(n: int):
    return [x for x in squares(n)] + [x + 1 for x in squares(n)]


print(first_above(5, 3), first_above(0, 3), first_above(3, 100))
print(until(5, 9), until(0, 9))
print(pairs(3))
print(twice(3))
print(list(spread(3)), sum(spread(4)), list(none_of_them()))
print(any(x > 5 for x in squares(4)), 4 in squares(3), 5 in squares(3))
`;
const SAFE_SAYS = '4 -1 -1\n[0, 1, 4] []\n[(0, 1), (0, 4), (1, 4)]\n[0, 1, 4, 1, 2, 5]\n[0, 1, 4, -1] 13 []\nTrue True False\n';

test('first value only, early return, break, an empty generator, repeated and nested iteration, yield from', () => {
  const r = pythonToCore(SAFE);
  assert.equal(r.complete, true, r.core);
  for (const g of ['squares', 'none_of_them', 'spread']) { assert.equal(fn(r, g).exact, true, g); assert.equal(fn(r, g).conditional, false, `${g}: ${JSON.stringify(fn(r, g).assumptions)}`); }
  // (The list's name is one the file does not have: "out" is taken by pairs.)
  assert.match(r.core, /To squares with n:\n {2}Set gathered to \[\]\n {2}For each i below n:\n {4}Add i \* i to gathered\n {2}Give gathered/);
  assert.match(r.core, /To spread with n:\n {2}Set gathered to \[\]\n {2}Add each of \(squares with n\) to gathered\n {2}Add -1 to gathered/);
  // Thunder's own display of yes/no and of a pair differs from Python's (True, (0, 1)); the values are the same.
  const said = run(r.core).stdout;
  assert.equal(said.replace(/\byes\b/g, 'True').replace(/\bno\b/g, 'False').replace(/\[(\d+), (\d+)\](?=[,\]])/g, '($1, $2)'), SAFE_SAYS, said);
});

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the gathered generators give the same output in ${target}`, { timeout: 900000 }, (t) => {
    const core = pythonToCore(SAFE).core, want = run(core).stdout;
    const dir = mkdtempSync(join(tmpdir(), 'thunder-gen-'));
    try {
      writeFileSync(join(dir, 'main.thunder'), core);
      const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 600000 });
      if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
      assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, want);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}

// ── one at a time, and not shown to be the same: refused, with the reason ──

test('a later value that can fail: a division, a position, a call that can stop', () => {
  const at = `def items(xs: list[int]):
    for i in range(3):
        yield xs[i]

def head(xs: list[int]):
    for x in items(xs):
        return x
`;
  assert.match(why(pythonToCore(at), 'items'), /after its first value, items reads a position of a list or an entry of a map, which stops with an error when there is none/);
  const conv = `def numbers(words: list[str]):
    for w in words:
        yield int(w)

def has_seven(words: list[str]):
    return 7 in numbers(words)
`;
  // ("in" stops asking at the first 7: Python never reads the words after it.)
  assert.match(why(pythonToCore(conv), 'numbers'), /"in" \(line 6\) stops asking as soon as it knows the answer, and after its first value, numbers calls int\(\), which stops with an error for some values|int\(\) stops with an error for some values/);
  const helper = `def half(n: int):
    return 10 // n

def halves(n: int):
    yield 0
    yield half(n)

def any_big(n: int):
    return any(h > 3 for h in halves(n))
`;
  assert.match(why(pythonToCore(helper), 'halves'), /halves calls half, and half divides by a value that may be 0/);
});

test('a deferred error keeps its moment: what runs before the first value may fail, what runs after may not', () => {
  // The division comes before the first value: Python runs it when the loop asks for that value, and so does Core.
  const before = `def scaled(n: int, d: int):
    step = n // d
    for i in range(3):
        yield i * step

def first_scaled(n: int, d: int):
    for x in scaled(n, d):
        return x
    return -1

print(first_scaled(10, 5))
`;
  const r = whole(before, '0\n'); // python3: 0
  assert.equal(fn(r, 'scaled').conditional, false);
  const o = run(pythonToCore(before.replace('first_scaled(10, 5)', 'first_scaled(10, 0)')).core); // python3: ZeroDivisionError
  assert.notEqual(o.status, 0); assert.match(o.stderr, /divided by zero/);
  // The same division after the first value is refused.
  const after = before.replace('    step = n // d\n    for i in range(3):\n        yield i * step', '    yield 0\n    yield n // d');
  assert.match(why(pythonToCore(after), 'scaled'), /after its first value, scaled divides by a value that may be 0/);
});

test('a generator that may run forever, or that changes something, is refused', () => {
  const loop = `def halving(n: int):
    while n > 0:
        yield n
        n = n - 1

def first_half(n: int):
    for x in halving(n):
        return x
`;
  assert.match(why(pythonToCore(loop), 'halving'), /it has a "while" loop, which may never end|halving has a "while" loop, which may never end/);
  const effect = `def draining(xs: list[int]):
    for i in range(2):
        xs.append(i)
        yield i

def first_drained(xs: list[int]):
    for x in draining(xs):
        return x
`;
  assert.match(why(pythonToCore(effect), 'draining'), /draining changes xs \(\.append\), which is not a value of its own/);
  const shown = `def noisy(n: int):
    for i in range(n):
        print("made", i)
        yield i

def first_noisy(n: int):
    for x in noisy(n):
        return x
`;
  assert.match(why(pythonToCore(shown), 'noisy'), /noisy calls print\(\), which can be seen from outside/);
});

test('mutation between values: a loop that changes what the generator still reads is refused', () => {
  // Python: each(xs) reads xs as it goes, so the loop sees the values it adds. [1, 2, 11, 12] … a list would not.
  const src = `def each(xs: list[int]):
    for x in xs:
        yield x

def grow(xs: list[int]):
    seen = []
    for x in each(xs):
        seen.append(x)
        if x < 10:
            xs.append(x + 10)
    return seen

print(grow([1, 2]))
`;
  assert.match(why(pythonToCore(src), 'each'), /the loop at line 7 takes its values one at a time, and the loop changes xs, which each may still read/);
  // A loop that only changes a list of its own is fine.
  const own = src.replace('        if x < 10:\n            xs.append(x + 10)\n', '');
  const r = whole(own, '[1, 2]\n'); // python3: [1, 2]
  assert.equal(fn(r, 'each').conditional, false);
  // So is one that changes something through another name: it may be the same list.
  const alias = src.replace('            xs.append(x + 10)', '            ys.append(x + 10)').replace('    seen = []\n', '    seen = []\n    ys = xs\n');
  assert.match(why(pythonToCore(alias), 'each'), /the loop changes ys, which may be a value each still reads/);
});

test('a generator that is kept, or asked with next(), stays refused; one that hands on a refused one is refused too', () => {
  const kept = `def count_up(n: int):
    for i in range(n):
        yield i

def first_two(n: int):
    g = count_up(n)
    return next(g) + next(g)
`;
  assert.match(why(pythonToCore(kept), 'count_up'), /yield/);
  const chain = `def values(n: int):
    yield n
    yield 10 // n

def more(n: int):
    yield from values(n)
    yield 0

def first(n: int):
    for x in more(n):
        return x
`;
  const r = pythonToCore(chain);
  assert.match(why(r, 'values'), /divides by a value that may be 0/);
  assert.match(why(r, 'more'), /yield/);
  assert.equal(r.complete, false);
});

test('a generator nothing in the file calls is gathered, and says what that assumes of its callers', () => {
  const r = pythonToCore('def evens(n: int):\n    for i in range(n):\n        if i % 2 == 0:\n            yield i\n');
  const f = fn(r, 'evens');
  assert.equal(f.exact, true, r.core); assert.equal(f.conditional, true);
  assert.match(f.assumptions.map((a) => a.says).join('\n'), /evens works out all its values before the first is used .*nothing in this file calls it/);
});

// ── what a function assumes reaches its callers ──

test('a function that calls a conditional one is conditional too, with the reason, all the way up', () => {
  const src = `def pick(xs: list[int], i: int):
    return xs[i]

def second(xs: list[int]):
    return pick(xs, 1)

def doubled(xs: list[int]):
    return second(xs) * 2

def size(xs: list[int]):
    return len(xs)

class Bag:
    def __init__(self):
        self.items = []

    def at(self, i: int):
        return self.items[i]

    def head(self):
        return self.at(0)

print(doubled([1, 2, 3]), size([1]))
`;
  const r = pythonToCore(src);
  assert.equal(r.complete, true, r.core);
  assert.deepEqual(['pick', 'second', 'doubled', 'size', 'at', 'head'].map((n) => fn(r, n).conditional), [true, true, true, false, true, true]);
  const inherited = (n) => fn(r, n).assumptions.filter((a) => a.inherited).map((a) => [a.inherited, a.says]);
  assert.deepEqual(inherited('pick'), []);
  assert.deepEqual(inherited('second'), [['pick', 'it calls pick, which is exact only while what pick assumes holds (list positions are 0 or more)']]);
  assert.deepEqual(inherited('doubled'), [['second', 'it calls second, which is exact only while what second assumes holds (through pick: list positions are 0 or more)']]);
  assert.deepEqual(inherited('head').map(([from]) => from), ['at']);
  // The file's own lines call doubled, so they are conditional as well.
  assert.deepEqual((r.module.assumptions ?? []).filter((a) => a.inherited).map((a) => a.inherited), ['doubled']);
  assert.match(r.module.assumptions.find((a) => a.inherited).says, /^the lines at the top of the file call doubled, which is exact only while what doubled assumes holds/);
  assert.equal(run(r.core).stdout, '4 1\n'); // python3: 4 1
});

test('a caller of the generator nothing proves is conditional as well', () => {
  // (evens has no caller here that can be read, apart from the one in the same function chain below.)
  const src = `def pick(xs: list[int], i: int):
    return xs[i]

def firsts(xs: list[int], n: int):
    for i in range(n):
        yield pick(xs, 0) + i

def total(xs: list[int], n: int):
    return sum(firsts(xs, n))

print(total([5], 3))
`;
  const r = whole(src, '18\n'); // python3: 18
  assert.equal(fn(r, 'firsts').conditional, true);
  assert.deepEqual(fn(r, 'total').assumptions.filter((a) => a.inherited).map((a) => a.inherited), ['firsts']);
  assert.equal(fn(r, 'total').conditional, true);
});
