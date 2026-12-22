// Python's "if x" asks something different of each kind of value: a list, a map, a set or a text counts as true when
// it is not empty, a number when it is not 0, a value that may be None when it is there. Core's "when" takes a yes/no
// only, so the translation says which question is asked, from what the file shows each value to be:
//   xs is not empty        n is not 0        node exists        flag
// A value whose kind the file does not show is read as a yes/no, and that is said as an assumption (the function is
// conditional): a list is never passed off as a yes/no in an exact translation. A presence test (x is not None)
// stays "exists": 0, false and an empty list are all there.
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
const lacks = (core, ...lines) => { for (const l of lines) assert.ok(!core.includes(l), `${l}\n--- should not be in ---\n${core}`); };

// ── the reported case: a tree whose children are a list, walked down from a root that starts as None ──

const TREE = `class Branch:
    def __init__(self, keys, kids):
        self.keys = keys
        self.kids = kids


def spot(b, key):
    i = 0
    while i < len(b.keys) and b.keys[i] < key:
        i += 1
    return i


def grow(top, key):
    if top is None:
        return Branch([key], [])
    b = top
    while b.kids:
        b = b.kids[spot(b, key)]
    b.keys.insert(spot(b, key), key)
    if len(b.keys) == 3 and not top.kids:
        return Branch([b.keys[1]], [Branch([b.keys[0]], []), Branch([b.keys[2]], [])])
    return top


class Shelf:
    def __init__(self):
        self.top = None

    def put(self, key):
        self.top = grow(self.top, key)

    def has(self, key):
        b = self.top
        while b is not None:
            i = spot(b, key)
            if i < len(b.keys) and b.keys[i] == key:
                return True
            b = b.kids[i] if b.kids else None
        return False

    def depth(self):
        b = self.top
        n = 0
        while b:
            n += 1
            if b.kids:
                b = b.kids[0]
            else:
                b = None
        return n


s = Shelf()
print(s.has(5), s.depth())
for k in [5, 2, 8, 1, 9]:
    s.put(k)
print(s.has(5), s.has(1), s.has(9), s.has(7), s.depth())
`;

test('a list used as a condition asks whether it is empty, in a statement and in a value', () => {
  const r = pythonToCore(TREE);
  assert.equal(r.complete, true, r.core);
  has(r.core,
    "b becomes b's kids at index i when b's kids is not empty otherwise nothing", // the conditional expression
    "While b's kids is not empty:",                                                // while b.kids
    "When b's kids is not empty:",                                                 // if b.kids
    'While b exists:',                                                             // while b (an object or None)
    "top's kids is empty");                                                        // not top.kids
  lacks(r.core, "when b's kids otherwise", "When b's kids:", "While b's kids:");
  // Empty children, children, a missing root, two levels after a split. python3: False 0 / True True True False 2
  assert.equal(run(r.core).stdout, 'no 0\nyes yes yes no 2\n');
  // Nothing is read as a yes/no here, so nothing of that kind is assumed.
  for (const f of r.functions) assert.ok(!f.assumptions.some((a) => /is read as yes\/no/.test(a.says)), `${f.name}: ${JSON.stringify(f.assumptions)}`);
});

test('a field of a value that starts as None is still known once the file shows what it is', () => {
  // top is None at first and only ever set from grow(): b = self.top is a Branch or nothing, and b.kids its list.
  // (Before, a value first seen as None kept "no kind", and its fields with it.)
  const r = pythonToCore(TREE), has0 = fn(r, 'has');
  assert.equal(has0.exact, true);
  assert.deepEqual(has0.assumptions.filter((a) => /is a Branch$|is read as/.test(a.says)), []);
  assert.match(r.core, /A Shelf has:\n {2}top is a Branch or nothing/);
  // a if c else None does not turn the field a is read from into "or nothing".
  const src = `class Leaf:
    def __init__(self, key: int):
        self.key = key
        self.next = None

def key_of(leaf):
    return None if leaf is None else leaf.key

def make():
    return key_of(Leaf(3))
`;
  assert.match(pythonToCore(src).core, /A Leaf has:\n {2}key is whole number\n/);
});

// ── every kind, in statements, in values, in fields and calls ──

const KINDS = `class Crate:
    def __init__(self, items, label, weight, tags, seen, inner):
        self.items = items
        self.label = label
        self.weight = weight
        self.tags = tags
        self.seen = seen
        self.inner = inner


def make(items: list[int], label: str, weight: int, tags: dict[str, int], seen: set[int]):
    return Crate(items, label, weight, tags, seen, None)


def nest(outer: Crate, inner: Crate):
    outer.inner = inner
    return outer


def describe(c: Crate):
    out = []
    if c.items:
        out.append("items")
    if c.label:
        out.append("label")
    if c.weight:
        out.append("weight")
    if c.tags:
        out.append("tags")
    if c.seen:
        out.append("seen")
    if c.inner:
        out.append("inner")
    if c.inner and c.inner.items:
        out.append("inner items")
    if not c.items:
        out.append("no items")
    return out


def pick(c: Crate):
    return c.items[0] if c.items else c.weight if c.weight else -1


def firsts(xs: list[int]):
    return xs[:1]


def lead(xs: list[int]):
    return "some" if firsts(xs) else "none"


def guard(flag: bool, n: int):
    return "go" if flag and n else "stop"


def find(xs: list[int], k: int):
    for x in xs:
        if x == k:
            return [x, x]
    return None


def found(xs: list[int], k: int):
    return "found" if find(xs, k) else "missing"


def safe_first(xs: list[int]):
    if xs and xs[0] > 1:
        return xs[0]
    return -1


def count_down(n: int, s: str, d: dict[str, int]):
    out = 0
    while n:
        n -= 1
        out += 1
    if not s:
        out += 100
    if not d:
        out += 1000
    return out


def size(kids=None):
    kids = kids or []
    return len(kids)


print(describe(make([], "", 0, {}, set())))
print(describe(nest(make([1], "a", 2, {"k": 1}, {3}), make([], "", 0, {}, set()))))
print(describe(nest(make([1], "a", 2, {"k": 1}, {3}), make([9], "", 0, {}, set()))))
print(pick(make([], "", 0, {}, set())), pick(make([], "", 7, {}, set())), pick(make([4], "", 7, {}, set())))
print(lead([]), lead([0]), guard(True, 0), guard(True, 5), guard(False, 5))
print(found([1, 2], 2), found([1, 2], 3), safe_first([]), safe_first([5]), safe_first([0]))
print(count_down(3, "", {}), count_down(0, "a", {"a": 1}), size(), size([1, 2]))
`;
// python3 prints these lists with quotes (['no items']); Core shows the texts in a list without them.
const KINDS_SAYS = `[no items]
[items, label, weight, tags, seen, inner]
[items, label, weight, tags, seen, inner, inner items]
-1 7 4
none some stop go stop
found missing -1 5 -1
1103 0 0 2
`;

test('lists, maps, sets and text ask "is not empty", numbers "is not 0", optional values "exists", yes/no as it is', () => {
  const r = pythonToCore(KINDS);
  assert.equal(r.complete, true, r.core);
  has(r.core,
    `Add "items" to out when c's items is not empty`,
    `Add "label" to out when c's label is not empty`,
    `Add "weight" to out when c's weight is not 0`,
    `Add "tags" to out when c's tags is not empty`,
    `Add "seen" to out when c's seen is not empty`,
    `Add "inner" to out when c's inner exists`,
    // and keeps its short circuit: the inner crate's items are only read when there is an inner crate
    `Add "inner items" to out when c's inner exists and c's inner's items is not empty`,
    `Add "no items" to out when c's items is empty`,
    // a conditional expression inside another
    `Give c's items at 1 when c's items is not empty otherwise c's weight when c's weight is not 0 otherwise -1`,
    // a call is asked once: its result is neither nothing nor empty
    `Give "some" when (firsts with xs) is not empty otherwise "none"`,
    `Give "found" when (find with xs and k) is not in [nothing, []] otherwise "missing"`,
    `Give "go" when flag and n is not 0 otherwise "stop"`,
    // xs[0] is only read when xs is not empty
    `Give xs at 1 when xs is not empty and xs at 1 is above 1`,
    `While n is not 0:`,
    `Increase out by 100 when s is empty`,
    `Increase out by 1000 when d is empty`);
  for (const f of r.functions) assert.equal(f.conditional, false, `${f.name}: ${JSON.stringify(f.assumptions)}`);
  assert.equal(run(r.core).stdout, KINDS_SAYS);
});

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the same answers in ${target}`, { timeout: 900000 }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-truth-'));
    try {
      for (const [py, want] of [[KINDS, KINDS_SAYS], [TREE, 'no 0\nyes yes yes no 2\n']]) {
        writeFileSync(join(dir, 'main.thunder'), pythonToCore(py).core);
        const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 600000 });
        if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
        assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, want);
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}

// ── a call or a position is worked out once ──

test('a call used as a condition is worked out once, and "and" still stops at the first no', () => {
  const src = `def take(log: list[int], xs: list[int]):
    log.append(len(xs))
    return xs[1:]


def rest_or_none(log: list[int], xs: list[int]):
    if take(log, xs):
        return "more"
    return "done"


def both(log: list[int], xs: list[int]):
    if xs and take(log, xs):
        return "more"
    return "done"


log = []
print(rest_or_none(log, [1, 2]), rest_or_none(log, [1]), both(log, []), both(log, [1, 2]))
print(log)
`;
  const r = pythonToCore(src);
  assert.equal(r.complete, true, r.core);
  has(r.core, 'Give "more" when (take with log and xs) is not empty', 'Give "more" when xs is not empty and (take with log and xs) is not empty');
  // python3: more done done more / [2, 1, 2]: take ran three times, and not at all for both(log, []).
  assert.equal(run(r.core).stdout, 'more done done more\n[2, 1, 2]\n');
});

// ── a kind the file does not show ──

test('a value of no known kind is read as a yes/no, and that is said: never an exact list-as-condition', () => {
  const r = pythonToCore('def chosen(x):\n    if x:\n        return 1\n    return 0\n\ndef twice(x):\n    return chosen(x) * 2\n');
  const f = fn(r, 'chosen');
  assert.equal(f.exact, true); assert.equal(f.conditional, true);
  assert.match(f.assumptions.map((a) => a.says).join('\n'), /^x is read as yes\/no \(Python would also accept other values here\); Core stops with an error if it is not yes\/no$/m);
  // …and whoever calls it is conditional as well.
  assert.equal(fn(r, 'twice').conditional, true);
  // Given a list after all, Core stops and says so; it does not carry on as if the list were "yes".
  const o = run(`${r.core}\nSay chosen with [1]\n`);
  assert.notEqual(o.status, 0);
  assert.match(o.stderr, /needs a yes\/no value/);
  assert.equal(run(`${r.core}\nSay chosen with true\nSay chosen with false\n`).stdout, '1\n0\n');
});

test('a kind that is only a careful guess is said as what the condition assumes', () => {
  // items is only known to be a list because a position of it is read.
  const r = pythonToCore('def head(items):\n    if items:\n        return items[0]\n    return None\n');
  const f = fn(r, 'head');
  has(r.core, 'Give items at 1 when items is not empty');
  assert.equal(f.conditional, true);
  assert.ok(f.assumptions.some((a) => /^items is a list \("if" asks whether it is empty; Python asks something else of another kind of value\)$/.test(a.says)), JSON.stringify(f.assumptions));
});

// ── presence stays presence ──

test('"is not None" stays "exists": 0, false, an empty list and an empty text are all there', () => {
  const src = `def present(x):
    return x is not None


def missing(x):
    return x is None


def label(x):
    return "there" if x is not None else "missing"


print(present(0), present(False), present([]), present(""), present(None))
print(missing(0), missing([]), missing(None), label(0), label([]), label(None))
`;
  const r = pythonToCore(src);
  assert.equal(r.complete, true, r.core);
  has(r.core, 'Give x exists', 'Give x is nothing', 'Give "there" when x exists otherwise "missing"');
  lacks(r.core, 'is not empty', 'is not 0');
  for (const f of r.functions) assert.equal(f.conditional, false, f.name);
  // python3: True True True True False / False False True there there missing
  assert.equal(run(r.core).stdout, 'yes yes yes yes no\nno no yes there there missing\n');
  // In Core itself: a value that is 0, no, empty or "" exists.
  const there = (v) => run(`Set value to ${v}\nSay "there" when value exists otherwise "missing"\n`).stdout;
  assert.deepEqual(['0', 'false', '[]', '""', 'an empty map', 'nothing'].map(there), ['there\n', 'there\n', 'there\n', 'there\n', 'there\n', 'missing\n']);
});
