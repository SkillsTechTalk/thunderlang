// More of Python that reads as Thunder, and the two built-ins it needed:
//   the binary text of 5  ("101")      the greatest common divisor of [12, 18]  (6)
// Each translation is checked three ways: the words it prints, that it compiles and is reported exact (with what it
// assumes), and that running it says what Python says for the same file (the expected output was taken from python3).
// What still cannot be said with the same meaning must stay refused, with its reason. Every language Thunder writes
// gives the same output for the built-ins; a language whose tools are not installed is skipped and said.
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
import { codeToCore } from '../src/core/from-code.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs');
const NOT_INSTALLED = /needs (?:a |the )?(?:JDK|Go|Rust|cargo|\.NET|dotnet|Python)|none was found|is not installed|was not found on the PATH/i;
const run = (src) => { const c = compileCore(src, { file: 'main.thunder' }); assert.ok(c.ok, JSON.stringify(c.diagnostics)); return runInProcess({ entry: c, cwd: '.' }); };
const problem = (src) => compileCore(src, { file: 'main.thunder' }).diagnostics[0]?.message ?? null;
/** A Python file as Core: every function exact, nothing at the top level left out, and the Core compiles. */
const exact = (py) => {
  const r = pythonToCore(py), missed = [...r.functions.flatMap((f) => f.notTranslated), ...(r.module?.notTranslated ?? [])];
  assert.deepEqual(missed, [], r.core);
  assert.ok(r.functions.every((f) => f.exact), r.core);
  return { ...r, assumed: r.functions.flatMap((f) => f.assumptions.map((a) => a.says)), says: run(r.core).stdout };
};
/** Why a function of a Python file was not translated. */
const refused = (py, name) => { const r = pythonToCore(py), f = r.functions.find((x) => x.name === name); assert.equal(f.exact, false, `${name}\n${r.core}`); return [...f.notTranslated, ...(r.module?.notTranslated ?? [])].map((m) => m.why).join(' | '); };
const has = (core, ...lines) => { for (const l of lines) assert.ok(core.includes(l), `${l}\n--- in ---\n${core}`); };

// ── the built-ins ──

const PROGRAM = `A Marker has:
  name is text

Keep TOMB at a Marker with name "TOMB"

To ones with mask:
  Give count of "1" in the binary text of mask

To winner with board:
  Give "X" when board is "xxx"
  Give "" when board is "..."
  Give nothing

To state with board:
  Give "over" when (winner with board) is not in [nothing, ""]
  Give "open"

Say binary text of 5
Say the binary text of 0
Say binary text of -6
Say binary text of (2 ** 70 + 1)
Say ones with 255
Say "{binary text of 10}!"
Say greatest common divisor of [12, 18]
Say the greatest common divisor of [0, 0]
Say greatest common divisor of []
Say greatest common divisor of [-12, 18, 8]
Say greatest common divisor of [2 ** 80, 2 ** 70 * 3]
Say greatest common divisor of [7] + 1
Set slots to [nothing] * 3
slots at 1 becomes TOMB
slots at 2 becomes 4
Say (slots at 1) is the same one as TOMB
Say (slots at 2) is the same one as TOMB
Say (slots at 2) is 4
Say state with "xxx"
Say state with "..."
Say state with "x.x"
`;
const WANT = '101\n0\n-110\n10000000000000000000000000000000000000000000000000000000000000000000001\n8\n1010!\n6\n0\n0\n2\n1180591620717411303424\n8\nyes\nno\nyes\nover\nopen\nopen\n';
// Not a whole number: the same message everywhere, on the line that asked.
const STOPS = [
  ['To f with x:\n  Give binary text of x\n\nSay f with 3\nSay f with "a"\n', '11\n', '"the binary text of" needs a whole number, but it is the text "a".'],
  ['To g with xs:\n  Give greatest common divisor of xs\n\nSay g with [4, 6]\nSay g with ["a"]\n', '2\n', '"the greatest common divisor of" needs whole numbers, but one is the text "a".'],
];

test('the binary text of a whole number, and the greatest common divisor of a list', () => {
  assert.equal(run(PROGRAM).stdout, WANT);
  for (const [src, out, why] of STOPS) { const r = run(src); assert.equal(r.stdout, out); assert.ok(`${r.stderr ?? ''}${r.error ?? ''}`.includes(why), JSON.stringify(r)); }
});

test('a kind that is known to be wrong is a problem before running', () => {
  assert.match(problem('Say binary text of 2.5\n'), /"the binary text of" needs a whole number, but this is a number\./);
  assert.match(problem('Say binary text of "5"\n'), /"the binary text of" needs a whole number/);
  assert.match(problem('Say greatest common divisor of [1.5, 3]\n'), /"the greatest common divisor of" needs whole numbers, but this list holds a number\./);
  assert.match(problem('Say greatest common divisor of 12\n'), /needs a list of whole numbers/);
});

test('names of yours called binary, binary text, or greatest keep their meaning', () => {
  assert.equal(run('Set binary to 5\nSet greatest to 2\nSay binary + greatest\nSet binary text to "x"\nSay binary text\nSet greatest common divisor to 4\nSay greatest common divisor + 1\n').stdout, '7\nx\n5\n');
});

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the same output in ${target}`, { timeout: 900000 }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-pycov-'));
    try {
      const go = (src) => { writeFileSync(join(dir, 'main.thunder'), src); return spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 300000 }); };
      const r = go(PROGRAM);
      if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
      assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, WANT);
      for (const [src, out, why] of STOPS) { const e = go(src); assert.notEqual(e.status, 0); assert.equal(e.stdout, out); assert.ok(e.stderr.includes(why), e.stderr); }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}

// ── Python read as Thunder ──

test('a generator gathers its values in a list where the file shows that is the same', () => {
  const r = exact(`def neighbors(i, n):
    """The places next to i."""
    if n <= 0:
        return
    for j in (i - 1, i + 1):
        if 0 <= j < n:
            yield j            # one at a time

def walk(n):
    yield from neighbors(0, n)
    yield n

def reach(n):
    seen = []
    for j in neighbors(1, n):
        seen.append(j)
    return seen + list(walk(n))

print(reach(3), reach(0), sum(neighbors(2, 9)))
`);
  has(r.core, 'To neighbors with i and n:\n  Set out to []\n  Give out when n is at most 0', 'Add j to out when j is at least 0 and less than n', 'Add each of (neighbors with 0 and n) to out\n  Add n to out\n  Give out', 'For each j in neighbors with 1 and n:');
  assert.equal(r.says, '[0, 2, 1, 3] [0] 4\n'); // python3: [0, 2, 1, 3] [0] 4
  // (Shown to be the same from the file: after its first value neighbors cannot fail or change anything, and the loop
  // that takes its values one at a time changes only a list of its own. So nothing is assumed. generators.test.mjs
  // has the cases where that cannot be shown.)
  assert.deepEqual(r.assumed.filter((a) => /works out all its values/.test(a)), []);
  assert.equal(r.functions.find((f) => f.name === 'neighbors').conditional, false);
  assert.equal(r.functions.find((f) => f.name === 'neighbors').line, 1);
});

test('a generator that is kept, never ends, is sent values, or gives one back at its end stays refused', () => {
  const src = `def count_up(n):
    for i in range(n):
        yield i

def first_two(n):
    g = count_up(n)
    return next(g) + next(g)

def forever():
    while True:
        yield 1

def echo():
    x = yield 1
    yield x

def ends(n):
    yield n
    return n + 1

def out_taken(xs):
    out = 0
    for x in xs:
        yield x + out
`;
  for (const name of ['count_up', 'forever', 'echo', 'ends']) assert.match(refused(src, name), /yield/, name);
  // (The list's name is one the file does not have.)
  const r = pythonToCore(src), f = r.functions.find((x) => x.name === 'out_taken');
  assert.equal(f.exact, true, r.core);
  has(r.core, 'Set gathered to []', 'Add x + out to gathered', 'Give gathered');
});

test('a marker made with object() is the one record of its kind, and "is" asks for that very one', () => {
  const r = exact(`TOMB = object()          # a unique marker

class ProbeSet:
    _GONE = object()

    def __init__(self, m):
        self.slots = [None] * m
        self.size = 0

    def find(self, key):
        m = len(self.slots)
        i = key % m
        for _ in range(m):
            s = self.slots[i]
            if s is None:
                return -1
            if s is not TOMB and s is not ProbeSet._GONE and s == key:
                return i
            i = (i + 1) % m
        return -1

    def add(self, key):
        i = key % len(self.slots)
        while self.slots[i] is not None and self.slots[i] is not TOMB and self.slots[i] is not self._GONE:
            i = (i + 1) % len(self.slots)
        self.slots[i] = key
        self.size += 1

    def remove(self, key, soft):
        at = self.find(key)
        if at == -1:
            return -1
        self.slots[at] = TOMB if soft else self._GONE
        self.size -= 1
        return at

p = ProbeSet(5)
p.add(3)
p.add(8)
p.add(13)
print(p.find(8), p.remove(3, True), p.find(8), p.find(3), p.remove(8, False), p.find(13), p.size)
p.add(18)
print(p.find(18), p.find(13))
`);
  has(r.core, 'Keep TOMB at a Marker with name "TOMB"  # a unique marker', 'Keep _GONE at a Marker with name "_GONE"', 'A Marker has:\n  name is text',
    'Give i when s is not the same one as TOMB and s is not the same one as _GONE and s is key', 'becomes TOMB when soft otherwise _GONE');
  assert.equal(r.says, '4 3 4 -1 4 0 1\n3 0\n'); // python3: the same two lines
  assert.ok(r.assumed.some((a) => /^self\._GONE is ProbeSet's own _GONE/.test(a)));
  // A file that already has a Marker gets another name; a name set twice is not a marker.
  has(pythonToCore('Marker = 3\nEND = object()\n\ndef f(x):\n    return x is END\n').core, 'Keep END at a Marker2 with name "END"', 'Give x is the same one as END');
  assert.match(refused('END = object()\nEND = object()\n\ndef f(x):\n    return x is END\n', 'f'), /"is" asks whether two names hold the very same object|module value/);
});

test('@dataclass is a record; two of them are equal when their fields are', () => {
  const r = exact(`from dataclasses import dataclass

@dataclass
class Point:
    """A place."""
    x: int                 # across
    y: int = 0

    def moved(self, dx):
        return Point(self.x + dx, self.y)

def same(a: Point, b: Point):
    return a == b

p = Point(1, 2)
q = p.moved(0)
print(same(p, q), same(p, Point(1)), p != q, q.x + q.y)
`);
  has(r.core, 'A Point has:\n  x is whole number\n  y is whole number', 'Give a Point with x (self\'s x + dx) and y self\'s y', 'Give a is b', 'a Point with x 1 and y 0');
  assert.equal(r.says, 'yes no no 3\n'); // python3: True False False 3
  // A plain class is still compared as the very same object, and a dataclass Python builds another way is not read.
  has(pythonToCore('class P:\n    def __init__(self, x):\n        self.x = x\n\ndef same(a: P, b: P):\n    return a == b\n').core, 'Give a is the same one as b');
  const other = pythonToCore('from dataclasses import dataclass, field\n\n@dataclass\nclass Bag:\n    items: list = field(default_factory=list)\n\n@dataclass(frozen=True)\nclass Pin:\n    x: int\n\ndef f():\n    return Bag(), Pin(1)\n');
  assert.equal(other.functions.find((f) => f.name === 'f').exact, false, other.core);
  // Python writes a dataclass as Point(x=1, y=2) and Core as Point(x: 1, y: 2): it is not printed.
  assert.match(refused('from dataclasses import dataclass\n\n@dataclass\nclass Point:\n    x: int\n\ndef show(p: Point):\n    print(p)\n    print([p])\n', 'show'), /prints an object of a @dataclass/);
});

test('a fixed value in a class body is a value of the file', () => {
  const r = exact(`class Ring:
    SIZE = 4            # how many
    NAME = "ring"

    def __init__(self, seed):
        self.state = seed
        self.items = [0] * self.SIZE

    def step(self):
        self.state = (self.state + 1) % Ring.SIZE
        return self.state

    def label(self):
        return self.NAME + str(self.state)

r = Ring(2)
print(r.step(), r.step(), r.label())
`);
  has(r.core, 'Keep SIZE at 4  # how many', 'Keep NAME at "ring"', 'items ([0] * SIZE)', 'mod SIZE', 'Give NAME + (self\'s state as text)');
  assert.equal(r.says, '3 0 ring0\n'); // python3: 3 0 ring0
  assert.ok(r.assumed.some((a) => /^self\.NAME is Ring's own NAME \(a subclass, or a line that sets NAME on one object, would give its own\)/.test(a)));
  // Set again, read from another object, also a name of the file, or in a class with a parent: left as it was.
  for (const src of [
    'class L:\n    TOP = 8\n\n    def __init__(self):\n        self.n = self.TOP\n\n    def up(self):\n        L.TOP = 9\n',
    'class L:\n    TOP = 8\n\n    def __init__(self):\n        self.n = self.TOP\n\ndef f(x):\n    return x.TOP\n',
    'TOP = 1\n\nclass L:\n    TOP = 8\n\n    def __init__(self):\n        self.n = self.TOP\n',
    'class B:\n    def __init__(self):\n        self.n = 0\n\nclass L(B):\n    TOP = 8\n\n    def top(self):\n        return self.TOP\n',
    'class L:\n    TOP = 8\n\n    def __init__(self):\n        self.n = self.TOP\n\n    def label(self):\n        return f"{self.TOP}"\n',
  ]) assert.doesNotMatch(pythonToCore(src).core, /^Keep TOP at 8$/m, src);
});

test('__len__ is a function: len(stack) and "if stack:" call it', () => {
  const r = exact(`class Stack:
    def __init__(self):
        self._items = []

    def push(self, x):
        self._items.append(x)

    def __len__(self):
        return len(self._items)

    def half(self):
        return len(self) // 2

def drain(s: Stack):
    n = 0
    if s:
        n = len(s) * 10
    if not s:
        n = -1
    return n

s = Stack()
print(drain(s), len(s))
s.push(4)
s.push(5)
print(drain(s), len(s), s.half())
`);
  has(r.core, 'To Stack len with self:\n  Give count of self\'s items', 'Give (Stack len with self) / 2 rounded down', 'n becomes (Stack len with s) * 10 when (Stack len with s) is not 0', 'n becomes -1 when (Stack len with s) is 0');
  assert.equal(r.says, '-1 0\n20 2 1\n'); // python3: the same two lines
  // An object that says itself when it counts as true is not read as "is not nothing".
  assert.match(refused('class Flag:\n    def __init__(self):\n        self.on = False\n\n    def __bool__(self):\n        return self.on\n\ndef check(f: Flag):\n    if f:\n        return 1\n    return 0\n', 'check'), /__bool__/);
});

test('objects of a class from another file: the very same one, and "if node:"', () => {
  const r = pythonToCore(`def meet(head):
    slow = fast = head
    while fast is not None and fast.next is not None:
        slow = slow.next
        fast = fast.next.next
        if slow is fast:
            return True
    return False

def last_key(root):
    pred = None
    node = root
    while node is not None:
        pred = node
        node = node.left
    return pred.key if pred else None
`);
  assert.ok(r.functions.every((f) => f.exact), r.core);
  has(r.core, 'Give true when slow is the same one as fast', 'Give pred\'s key when pred exists otherwise nothing');
  assert.equal(compileCore(r.core, { file: 'main.thunder' }).ok, true);
  assert.ok(r.functions.find((f) => f.name === 'last_key').assumptions.some((a) => /^pred is nothing or an object that counts as true/.test(a.says)));
  // Two names nothing is known of (they may be numbers, where "is" is Python's own business) stay refused.
  assert.match(refused('def same_number(a: int, b: int):\n    return a is b\n', 'same_number'), /"is" asks whether two names hold the very same object/);
  assert.match(refused('def same(a, b):\n    return a is b\n', 'same'), /"is" asks whether two names hold the very same object/);
});

test('a value from a call that may be nothing or empty is asked once', () => {
  const r = exact(`def winner(bd):
    if bd == "xxx":
        return "X"
    if bd == "...":
        return ""
    return None

def state(board):
    if winner(board) or "." not in board:
        return "over"
    return "open"

def look(table, key):
    hit = table.get(key)
    if hit and hit[0] >= 2:
        _, value = hit
        return value
    return -1

print(state("xxx"), state("..."), state("x.x"), state("xox"), look({1: (2, 7), 3: (1, 9)}, 1), look({1: (2, 7), 3: (1, 9)}, 3), look({}, 5))
`);
  has(r.core, 'Give "over" when (winner with board) is not in [nothing, ""] or "." is not in board', 'When hit exists and hit at 1 is at least 2:');
  assert.equal(r.says, 'over open open over 7 -1 -1\n'); // python3: over open open over 7 -1 -1
  assert.ok(r.assumed.some((a) => /^hit is nothing or a group of 2 values/.test(a)));
});

test('bin(x).count("1"), bit_length(), gcd(), and max(default=) over one list', () => {
  const r = exact(`from math import gcd

def ones(mask: int):
    return bin(mask).count("1")

def bits(n: int):
    return n.bit_length()

def shared(a: int, b: int):
    return gcd(a, b)

def widest(rows: list[list[int]]):
    parts = [list(r) for r in rows]
    return max((len(p) for p in parts), default=0)

print(ones(37), ones(-37), ones(0), bits(37), bits(1), shared(12, 18), shared(0, 5), shared(-4, 6), widest([[1], [2, 3]]), widest([]))
`);
  has(r.core, 'Give count of "1" in the binary text of mask', 'Give count of the binary text of n', 'Give the greatest common divisor of [a, b]', 'when parts is not empty otherwise 0');
  assert.equal(r.says, '3 3 0 6 1 6 5 2 2 0\n'); // python3: 3 3 0 6 1 6 5 2 2 0
  assert.ok(r.assumed.some((a) => /^n is above 0 \(bit_length\(\) gives 0 for 0/.test(a)));
  // bin() on its own starts with "0b", and a list that is only read as one may be something that is used up.
  assert.match(refused('def f(x: int):\n    return bin(x)\n', 'f'), /bin\(\)/);
  assert.match(refused('def f(xs):\n    return max((x + 1 for x in xs), default=0)\n', 'f'), /default= of a computed list/);
});

test('a name for what is not used tells nothing about the others, and s = int(s) makes s a whole number', () => {
  const r = exact(`def first_of(dom, pairs: list[list[int]]):
    arcs = []
    for i, j, t in pairs:
        arcs.append((i, j, t, True))
    x, y, t, fwd = arcs[0]
    for m, (src, dst, _, _) in enumerate(arcs):
        if dst == y:
            return dom[x]
    return 0

def learn(n: int, samples: list[list[float]], alpha: float):
    q = [0.0] * n
    for s, a, r in samples:
        s, a = int(s), int(a)
        q[s] += alpha * (r - q[a])
    return q

print(first_of([[7], [8]], [[1, 0, 5]]), learn(2, [[0, 1, 4], [1, 0, 2]], 0.5))
`);
  has(r.core, 'Set src, dst, _, _ to pair', 'Set s, a to the whole part of s, the whole part of a');
  assert.doesNotMatch(r.core, /not translated/i);
  assert.equal(r.says.replace(/\b(\d+)\.0\b/g, '$1'), '[8] [2, 0]\n'); // python3: [8] [2.0, 0.0]
  // Without int() the place is a decimal, which no list has.
  assert.match(refused('def f(n: int, samples: list[list[float]]):\n    q = [0.0] * n\n    for s, a in samples:\n        q[s] += a\n    return q\n', 'f'), /this position is not a whole number/);
  // ... and a later value that is not one ends it.
  assert.match(refused('def f(n: int, samples: list[list[float]]):\n    q = [0.0] * n\n    for s, a in samples:\n        s = int(s)\n        s = s / 2\n        q[s] += a\n    return q\n', 'f'), /this position is not a whole number/);
});

test('a name that a function inside a loop reads starts as a number, so the translation compiles', () => {
  const r = exact(`def plan(max_depth: int, target: int):
    for limit in range(max_depth + 1):
        best = {0: 0}

        def go(x, depth):
            if x == target:
                return True
            if depth == limit:
                return False
            if best.get(x + 1, limit + 1) <= depth + 1:
                return False
            best[x + 1] = depth + 1
            return go(x + 1, depth + 1)

        if go(0, 0):
            return limit
    return -1

print(plan(5, 3), plan(2, 3), plan(0, 0))
`);
  has(r.core, 'Set limit to 0\n', 'For each limit from 0 to max depth:');
  assert.equal(r.says, '3 -1 0\n'); // python3: 3 -1 0
});

// ── a field called a, and what a file does when it runs ──
// (A lesson's heap kept its list in self._a: every function was exact, but the lines that use the heap were left out,
// because "a MinHeap with a []" reads "a" as the word. A text that says "a" must not hold the top level back either.)
const HEAP = `class MinHeap:
    """A heap kept in a list."""

    def __init__(self):
        self._a = []          # a list, smallest first

    def push(self, x):
        a = self._a
        a.append(x)
        i = len(a) - 1
        while i > 0 and a[(i - 1) // 2] > a[i]:
            a[i], a[(i - 1) // 2] = a[(i - 1) // 2], a[i]
            i = (i - 1) // 2

    def pop(self):
        a = self._a
        if not a:
            return -1
        top = a[0]
        last = a.pop()
        if a:
            a[0] = last
            i = 0
            while True:
                small = i
                for c in (2 * i + 1, 2 * i + 2):
                    if c < len(a) and a[c] < a[small]:
                        small = c
                if small == i:
                    break
                a[i], a[small] = a[small], a[i]
                i = small
        return top

    def size(self):
        return len(self._a)

    def peek(self):
        return self._a[0] if self._a else -1


class Pair:
    def __init__(self, a, b):
        self.a = a
        self.b = b

    def larger(self):
        a = self.b
        return self.a if self.a > a else a


def a_or_b(a, b):
    """Give a when a is larger: a tie gives b."""
    return a if a > b else b


h = MinHeap()
print(h.size(), h.peek(), h.pop())
for x in [5, 3, 3, 8, 1, 1]:
    h.push(x)
a = h.peek()
print(a, h.size(), h._a, a_or_b(a, 2))
out = []
while h.size() > 0:
    out.append(h.pop())
print(out, h.size(), h.pop())
p = Pair(4, 9)
print(p.a, p.larger(), Pair(7, 2).larger(), "a heap is a tree")
`;

test('a heap that keeps its list in self._a: nothing the file does when it runs is left out, and it says what Python says', () => {
  const r = exact(HEAP);
  assert.equal(r.complete, true);
  assert.deepEqual(r.module.notTranslated, []);
  assert.equal(r.module.steps, true);
  has(r.core, 'a_ is list', 'Set h to a MinHeap with a_ []', 'Set a to self\'s a_', 'Set a to MinHeap peek with h', 'Set p to a Pair with a_ 4 and b 9',
    'Give self\'s a_ when self\'s a_ is above a otherwise a', 'To a_or_b with a and b:\n  Give a when a is above b otherwise b', 'For each x in [5, 3, 3, 8, 1, 1]:\n  MinHeap push with h and x', 'a heap is a tree');
  assert.doesNotMatch(r.core, /Not translated|Stop with "Line/);
  // Every line of the file's own is a step of the Core, in the same order: 4 that print, 2 loops, 4 that set a name.
  const steps = r.core.slice(r.core.indexOf('Set h to')).trimEnd().split('\n').filter((l) => /^\S/.test(l));
  assert.deepEqual(steps.map((l) => l.split(' ')[0]), ['Set', 'say', 'For', 'Set', 'say', 'Set', 'While', 'say', 'Set', 'say']);
  // python3: an empty heap, then duplicates in and out in order, then a field and a local both called a.
  assert.equal(r.says, '0 -1 -1\n1 6 [1, 3, 1, 8, 5, 3] 2\n[1, 1, 3, 3, 5, 8] 0 -1\n4 9 7 a heap is a tree\n');
});

test('a field called a keeps its meaning beside a local, an input and a value of the file called a', () => {
  const r = exact(`class Box:
    def __init__(self, a, b):
        self.a = a
        self.b = b

    def total(self):
        a = self.a + 1
        return a + self.b

a = Box(1, 2)
b = Box(a.a, a.total())
print(a.a, a.b, a.total(), b.total(), Box(0, 0).total())
`);
  assert.equal(r.complete, true);
  assert.equal(r.says, '1 2 4 6 1\n'); // python3: 1 2 4 6 1
  has(r.core, 'a_ is whole number', 'Set a to a Box with a_ 1 and b 2');
});

test('words inside a text or a comment are not names the functions read', () => {
  // ("total" and "n" stand in a docstring, a text and a comment: the lines that set them are still steps.)
  const r = exact(`def double(x: int):
    """Twice x: the total of n and n."""
    return x * 2   # n + n

def label(x: int):
    return "total " + str(x)

n = 4
total = double(n)
print(total, label(total))
`);
  assert.equal(r.complete, true);
  assert.equal(r.says, '8 total 8\n'); // python3: 8 total 8
  // A name a function does read (in its code, or in a text that fills itself in) stays a value of the file.
  const kept = exact('LIMIT = 3\nUNIT = "cm"\n\ndef over(x: int):\n    return x > LIMIT\n\ndef show(x: int):\n    return f"{x} {UNIT}"\n\nprint(over(4), show(2))\n');
  has(kept.core, 'Keep LIMIT at 3', 'Keep UNIT at "cm"');
  assert.equal(kept.says, 'yes 2 cm\n'); // python3: True 2 cm
});

test('a file is complete only when what it does at its top level is there too, even if every function is exact', () => {
  const src = 'import sys\n\ndef double(x: int):\n    return x * 2\n\nprint(double(len(sys.argv)))\n';
  const r = pythonToCore(src);
  assert.ok(r.functions.every((f) => f.exact));
  assert.equal(r.complete, false);
  assert.deepEqual(r.module.notTranslated.map((m) => m.line), [6]);
  assert.match(r.core, /# Not translated \(line 6\)/);
  // The same word from every way in, and the command says it in a sentence.
  assert.equal(codeToCore(src, 'python').complete, false);
  assert.equal(codeToCore('def double(x: int):\n    return x * 2\n\nprint(double(4))\n', 'python').complete, true);
  assert.equal(pythonToCore('def double(x: int):\n    return x * 2\n').complete, true);
  assert.equal(pythonToCore('def f(x):\n    return bin(x)\n').complete, false);
  const dir = mkdtempSync(join(tmpdir(), 'thunder-pycov-'));
  try {
    writeFileSync(join(dir, 'inc.py'), src);
    const said = spawnSync(process.execPath, [CLI, 'read', 'inc.py', '--as-core'], { cwd: dir, encoding: 'utf8' });
    assert.match(said.stderr, /1 of 1 function printed exactly/);
    assert.match(said.stderr, /The file is not complete: 1 line outside the functions was not translated/);
    assert.equal(JSON.parse(spawnSync(process.execPath, [CLI, 'read', 'inc.py', '--as-core', '--json'], { cwd: dir, encoding: 'utf8' }).stdout).complete, false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
