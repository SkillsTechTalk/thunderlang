// A queue: items in a row that is quick at both ends. A translation of Python's collections.deque used to become a plain
// list, whose first item is taken by moving every other item one place forward: draining 32, 128, 512, or 1,024 items
// moved 496, 8,128, 130,816, and 523,776 of them.
//   an empty queue      a queue of xs      Add x to q      Add x to the front of q
//   the first taken from q      the last taken from q      (also Remove the first from q, Remove the last from q)
// Four things are checked: the answers (the same on the engine and in all six languages, and what CPython prints for the
// Python the program was read from), the cost (items moved are counted, not timed), that a plain list still costs what
// it did (the negative control: a list drained from its front is caught), and that every older spelling means what it meant.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';
import { pythonToCore } from '../src/program.mjs';
import * as V from '../src/core/engine-values.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs');
const NOT_INSTALLED = /needs (?:a |the )?(?:JDK|Go|Rust|cargo|\.NET|dotnet|Python)|none was found|is not installed|was not found on the PATH/i;
const compiled = (src) => { const c = compileCore(src, { file: 'main.thunder' }); assert.ok(c.ok, `${JSON.stringify(c.diagnostics)}\n${src}`); return c; };
const run = (src) => runInProcess({ entry: compiled(src), cwd: '.' });
const problems = (src) => compileCore(src, { file: 'main.thunder' }).diagnostics.map((d) => d.message);
/** Run a program and give what it said with the items it moved. */
const counted = (src) => { const c = compiled(src); V.work.moves = 0; const r = runInProcess({ entry: c, cwd: '.' }); return { out: r.stdout, err: r.stderr, moves: V.work.moves }; };
const moved = (fn) => { const before = V.work.moves; fn(); return V.work.moves - before; };

// Every form once. The middle part runs 5,000 steps picked by a small generator against a plain list doing the same
// (the list is the slow, certain way: Insert … at 1, the first taken from), and says so if they ever differ. The
// "ring" part takes 69,990 items from the front of 70,000, so the block of slots is halved many times and the items
// that are left have gone round its end.
const PROGRAM = `A Line has:
  waiting is queue of whole numbers
  name is text

To next with seed:
  Give (seed * 1103515245 + 12345) mod 2147483648

To drain with line:
  Set out to []
  While line is not empty:
    Add the first taken from line to out
  Give out

To push front with line and x:
  Add x to the front of line

To take smallest with line:
  Give the smallest taken from line

To squeeze with line:
  Insert 5 at 1 in line

To change with line:
  Set line at 1 to 5

Set q to an empty queue
Say q
Say "{q is empty} {count of q}"
Add 2 to q
Add 3 to q
Add 1 to the front of q
Add each of [4, 5] to q
Add each of [0, -1] to the front of q
Say q
Say "{count of q} {first of q} {last of q} {q at 1} {q at index 1} {q at 7} {q at 9 otherwise 0}"
Say the first taken from q
Say the last taken from q
Remove the first from q
Remove the last from q
Say q

Set r to q
Add 9 to r
Say "{q} {q is r} {q is a queue of [1, 2, 3, 9]} {q is a queue of [1, 2, 3]} {q is not an empty queue}"
Set c to a copy of q
Add 7 to c
Say "{q} {c}"
Set nested to a queue of [[1], [2]]
Set shallow to a copy of nested
Set deep to a full copy of nested
Add 5 to nested at 1
Say "{nested} {shallow} {deep}"

Say "{q contains 3} {8 is in q} {the sum of q} {the smallest of q} {the largest of q}"
For each x in q:
  Say x * 2
Say q as a list
Say q sorted descending
Say q reversed
Say (x + 1) for each x in q
Say x for each x in q where x > 1
Say q numbered from 1
Say a queue of "abc"
Say a queue of (a set of [3, 3, 4])
Say a queue of {"k": 1, "j": 2}
Say a queue of q
Say a set of (a queue of [2, 2, 1])
Say the count of 2 in a queue of [2, 1, 2]
Say the position of 9 in q
Say (a queue of ["b", "a"]) joined with "-"

Set dup to an empty queue
Add each of [7, 7] to dup
Add "seven" to dup
Add 7.5 to dup
Add yes to dup
Add nothing to dup
Add [7] to dup
Add (1, "a") to dup
Add 7 to dup
Add 7 to the front of dup
Say dup
Say "{the first taken from dup} {the last taken from dup} {count of dup}"

Set l to a Line with waiting a queue of [5, 6], name "till"
Add 7 to l's waiting
Add 4 to the front of l's waiting
Say l
Say drain with l's waiting
Say l
push front with l's waiting and 8
Say l's waiting

Set pairs to a queue of [(0, "a")]
Add (1, "b") to pairs
Set rank, name to the first taken from pairs
Say "{rank} {name} {pairs}"

Set seed to 7
Set big to an empty queue
Set mirror to []
Repeat 5000 times:
  seed becomes next with seed
  Set pick to seed mod 7
  When pick < 3:
    Add seed mod 100 to big
    Add seed mod 100 to mirror
  When pick is 3:
    Add seed mod 100 to the front of big
    Insert seed mod 100 at 1 in mirror
  When pick is 4 and big is not empty:
    When (the first taken from big) is not (the first taken from mirror):
      Say "first differs"
  When pick is 5 and big is not empty:
    When (the last taken from big) is not (the last taken from mirror):
      Say "last differs"
  When pick is 6 and big is not empty:
    When big at index (seed mod count of big) is not mirror at index (seed mod count of mirror):
      Say "index differs"
Say "{count of big} {count of mirror} {(big as a list) is mirror} {the sum of big}"
Say the first 12 of (big as a list)

Set ring to an empty queue
For each i below 70000:
  Add i to ring
Set total to 0
Repeat 69990 times:
  Increase total by the first taken from ring
Say "{total} {ring}"
For each i below 40:
  Add i to the front of ring
  Add (the last taken from ring) to the front of ring
Say "{count of ring} {first of ring} {last of ring}"

Set e to an empty queue
Set m to [1, 2]
Set s to a set of [1]
Remove the first from e
If this fails:
  Say error
Remove the last from e
If this fails:
  Say error
Say first of e
If this fails:
  Say error
Say last of e
If this fails:
  Say error
Say q at 5
If this fails:
  Say error
Say q at index 4
If this fails:
  Say error
Say e at index 0
If this fails:
  Say error
push front with m and 0
If this fails:
  Say error
push front with s and 0
If this fails:
  Say error
Say take smallest with q
If this fails:
  Say error
squeeze with q
If this fails:
  Say error
change with q
If this fails:
  Say error
Say q
Say the last taken from e
`;
const WANT = `[]
yes 0
[-1, 0, 1, 2, 3, 4, 5]
7 -1 5 -1 0 5 0
-1
5
[1, 2, 3]
[1, 2, 3, 9] yes yes no yes
[1, 2, 3, 9] [1, 2, 3, 9, 7]
[[1, 5], [2]] [[1, 5], [2]] [[1], [2]]
yes no 15 1 9
2
4
6
18
[1, 2, 3, 9]
[9, 3, 2, 1]
[9, 3, 2, 1]
[2, 3, 4, 10]
[2, 3, 9]
[[1, 1], [2, 2], [3, 3], [4, 9]]
[a, b, c]
[3, 4]
[k, j]
[1, 2, 3, 9]
{2, 1}
2
4
b-a
[7, 7, 7, seven, 7.5, yes, nothing, [7], [1, a], 7]
7 7 8
Line(waiting: [4, 5, 6, 7], name: till)
[4, 5, 6, 7]
Line(waiting: [], name: till)
[8]
0 a [[1, b]]
1408 1408 yes 68986
[10, 78, 77, 52, 83, 26, 97, 30, 35, 98, 12, 30]
2449265055 [69990, 69991, 69992, 69993, 69994, 69995, 69996, 69997, 69998, 69999]
50 2 15
The queue is empty, so there is no first item to take.
The queue is empty, so there is no last item to take.
An empty queue has no first item.
An empty queue has no last item.
There is no item 5: the queue has 4 items.
There is no index 4: the queue has 4 items (indexes 0 to 3).
There is no index 0: the queue is empty.
Only a queue takes an item at its front (for a list: Insert x at 1 in the list): this needs a queue, but it is a value (list).
Only a queue takes an item at its front (for a list: Insert x at 1 in the list): this needs a queue, but it is a value (set).
A queue gives its first or its last item, not its smallest: take it from a list (… as a list).
Items are inserted into a list, but it is a queue.
a queue has no entries that can be changed.
[1, 2, 3, 9]
`;
const LAST = /line \d+: The queue is empty, so there is no last item to take\.\s+\[TC503\]/;

test('a queue gives the same answers as a list doing the same, at both ends, and says why it stops', () => {
  const r = run(PROGRAM);
  assert.equal(r.stdout, WANT);
  assert.match(r.stderr, LAST); // (the last line takes from an empty queue: it stops, and says so)
  assert.doesNotMatch(r.stdout, /differs/);
});

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the same queues, stops, and last words in ${target}`, { timeout: 600000 }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-queue-'));
    try {
      writeFileSync(join(dir, 'main.thunder'), PROGRAM);
      const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 300000 });
      if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
      assert.equal(r.stdout, WANT, r.stderr);
      assert.notEqual(r.status, 0);
      assert.match(r.stderr, LAST);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}

// ── cost: items moved, counted in the engine ─────────────────────────────────────────────────────────────────────
const SHAPES = {
  'in order': (n) => Array.from({ length: n }, (_, i) => BigInt(i)),
  reversed: (n) => Array.from({ length: n }, (_, i) => BigInt(n - i)),
  repeated: (n) => Array.from({ length: n }, (_, i) => BigInt(i % 3)),
  mixed: (n) => { let s = 12345; return Array.from({ length: n }, () => { s = (s * 1103515245 + 12345) % 2147483648; return BigInt(s % 1000); }); },
};
const SIZES = [32, 128, 512, 1024, 4096, 65536];
const PER_STEP = 2; // a queue moves fewer than two items for each add or take, however many there are
const items = (q) => q.items();

test('a queue filled at the back and drained from the front moves at most 2 items a step, and gives the items in the order they came', () => {
  for (const [shape, make] of Object.entries(SHAPES)) for (const n of SIZES) {
    const xs = make(n), q = V.queueOf([]), out = [];
    const cost = moved(() => { for (const x of xs) V.addTo(q, x); while (q.size) out.push(V.takeFirst(q)); });
    assert.deepEqual(out, xs, `${shape} ${n}`); // first in, first out; equal items are all kept, each as it was
    assert.ok(cost <= PER_STEP * 2 * n, `${shape} ${n}: ${cost} items moved in ${2 * n} steps`);
  }
});

test('the same from the other end: filled at the front and drained from the back, or from the front (last in, first out)', () => {
  for (const [shape, make] of Object.entries(SHAPES)) for (const n of SIZES) {
    const xs = make(n), q = V.queueOf([]), fifo = [], lifo = [];
    const cost = moved(() => {
      for (const x of xs) V.addFront(q, x);
      while (q.size) fifo.push(V.takeLast(q));
      for (const x of xs) V.addFront(q, x);
      while (q.size) lifo.push(V.takeFirst(q));
      for (const x of xs) V.addTo(q, x);
      while (q.size) assert.equal(V.takeLast(q), xs[q.size]);
    });
    assert.deepEqual(fifo, xs, `${shape} ${n}`);
    assert.deepEqual(lifo, [...xs].reverse(), `${shape} ${n}`);
    assert.ok(cost <= PER_STEP * 6 * n, `${shape} ${n}: ${cost} items moved in ${6 * n} steps`);
  }
});

test('no step is dear because of where the queue stands: every run of steps from the start moves at most 2 items a step', () => {
  for (const [shape, make] of Object.entries(SHAPES)) for (const n of SIZES) {
    const xs = make(n), q = V.queueOf([]), mirror = n <= 4096 ? [] : null; // (the list beside it is the slow way: left out at the largest size)
    let steps = 0, cost = 0, s = 99;
    const step = (fn) => { const c = moved(fn); steps++; cost += c; if (cost > PER_STEP * steps) assert.fail(`${shape} ${n}: ${cost} items moved after ${steps} steps`); if (c > q.size + 1) assert.fail(`${shape} ${n}: one step moved ${c} items of ${q.size}`); };
    // Grow, then add and take at both ends in a made-up order (the items go round the end of the block), then drain.
    for (const x of xs) { s = (s * 1103515245 + 12345) % 2147483648; if (s % 4 === 0) { step(() => V.addFront(q, x)); mirror?.unshift(x); } else { step(() => V.addTo(q, x)); mirror?.push(x); } }
    for (let k = 0; k < 3 * n; k++) {
      s = (s * 1103515245 + 12345) % 2147483648;
      const pick = s % 4, x = xs[k % n];
      if (pick === 0) { step(() => V.addTo(q, x)); mirror?.push(x); }
      else if (pick === 1) { step(() => V.addFront(q, x)); mirror?.unshift(x); }
      else if (pick === 2 && q.size) { let got; step(() => { got = V.takeFirst(q); }); if (mirror) assert.equal(got, mirror.shift()); }
      else if (q.size) { let got; step(() => { got = V.takeLast(q); }); if (mirror) assert.equal(got, mirror.pop()); }
    }
    if (mirror) {
      assert.deepEqual(items(q), mirror, `${shape} ${n}`);
      assert.equal(V.pyLen(q), BigInt(mirror.length));
      if (mirror.length) { const i = BigInt(Math.floor(mirror.length / 2)); assert.equal(V.entry(q, i + 1n), mirror[Number(i)]); assert.equal(V.entry(q, V.indexIn(q, i)), mirror[Number(i)]); }
    }
    while (q.size) { let got; step(() => { got = V.takeFirst(q); }); if (mirror) assert.equal(got, mirror.shift()); }
  }
});

test('a queue that stays the same length moves nothing at all, however long it runs (the block of slots is used again)', () => {
  for (const n of SIZES) {
    const q = V.queueOf(SHAPES['in order'](n)), slots = q.buf.length;
    const cost = moved(() => { for (let k = 0; k < 4 * n; k++) V.addTo(q, V.takeFirst(q)); for (let k = 0; k < 4 * n; k++) V.addFront(q, V.takeLast(q)); });
    assert.equal(cost, 0, `${n}`);
    assert.equal(q.buf.length, slots, `${n}`);
    assert.deepEqual(items(q), SHAPES['in order'](n), `${n}`); // (4n turns one way and 4n back: as it was)
  }
});

test('a drained queue gives its room back, and keeps no item it gave away', () => {
  for (const n of SIZES) {
    const q = V.queueOf(SHAPES.mixed(n));
    assert.ok(q.buf.length >= n && q.buf.length < 2 * n + 8, `${n}: ${q.buf.length} slots for ${n} items`);
    while (q.size > 3) V.takeFirst(q);
    assert.ok(q.buf.length <= 16, `${n}: ${q.buf.length} slots for 3 items`);
    assert.equal(q.buf.filter((x) => x !== undefined).length, 3, `${n}`);
    while (q.size) V.takeLast(q);
    assert.ok(q.buf.every((x) => x === undefined), `${n}`);
  }
});

test('cost does not grow with the queue: 16 times the items, the same moves a step', () => {
  for (const [shape, make] of Object.entries(SHAPES)) {
    const perStep = (n) => { const q = V.queueOf([]); return moved(() => { for (const x of make(n)) V.addTo(q, x); while (q.size) V.takeFirst(q); }) / (2 * n); };
    const small = perStep(4096), large = perStep(65536);
    assert.ok(large <= small + 0.01 && large <= PER_STEP, `${shape}: ${small} -> ${large} items moved a step`);
  }
});

// The negative control: the same drain from a plain list. It is what the reviewer measured, and the bound above must catch it.
test('negative control: a list drained from its front moves every other item each time (496, 8,128, 130,816, 523,776), and is caught', () => {
  const want = { 32: 496, 128: 8128, 512: 130816, 1024: 523776 };
  for (const [shape, make] of Object.entries(SHAPES)) for (const n of [32, 128, 512, 1024, 4096]) {
    const l = [...make(n)], out = [];
    const cost = moved(() => { while (l.length) out.push(V.takeFirst(l)); });
    assert.deepEqual(out, make(n), `${shape} ${n}`); // (the answers were never wrong: only the cost)
    assert.equal(cost, (n * (n - 1)) / 2, `${shape} ${n}`);
    if (want[n]) assert.equal(cost, want[n], `${shape} ${n}`);
    assert.throws(() => assert.ok(cost <= PER_STEP * 2 * n), `${shape} ${n}: a list shift passed the queue's bound`);
  }
  // Putting an item in at the front of a list, or taking one out of the middle, moves the items after it too.
  const l = [1n, 2n, 3n, 4n];
  assert.equal(moved(() => V.insertAt(l, 1n, 0n)), 4);
  assert.equal(moved(() => V.takeAt(3n, l)), 2);
  assert.equal(moved(() => V.takeLast(l)), 0);
  assert.equal(moved(() => V.addTo(l, 9n)), 0);
});

// ── what it promises ─────────────────────────────────────────────────────────────────────────────────────────────
test('a queue keeps each item as it is, equal items too, and two names for one queue see the same items', () => {
  const r = run(`Set q to an empty queue
Add 7 to q
Add 7 to q
Add "7" to q
Add 7.0 to q
Add [7] to q
Add nothing to q
Say q
Set other to q
Add 1 to the front of other
Remove the last from other
Say "{q} {count of q} {q is other}"
Set mine to a copy of q
Remove the first from mine
Say "{count of q} {count of mine} {q is mine}"
Say (a queue of [1, 2]) is (a queue of [1, 2])
Say (a queue of [1, 2]) is (a queue of [2, 1])
`);
  assert.equal(r.stderr, '');
  assert.equal(r.stdout, '[7, 7, 7, 7, [7], nothing]\n[1, 7, 7, 7, 7, [7]] 6 yes\n6 5 no\nyes\nno\n');
});

test('what a queue is not asked: the checker says so before the program runs', () => {
  assert.deepEqual(problems('Set q to a queue of [1, 2]\nSay q is [1, 2]\n'), ["I can't compare a queue of whole number with a list of whole number."]);
  assert.deepEqual(problems('Set q to a queue of [1, 2]\nAdd "a" to q\n'), ["This queue holds a whole number, so text can't be added to it."]);
  assert.deepEqual(problems('Set q to a queue of [1, 2]\nAdd "a" to the front of q\n'), ["This queue holds a whole number, so text can't be added to it."]);
  assert.deepEqual(problems('Set xs to [1, 2]\nAdd 0 to the front of xs\n'), ['Only a queue takes an item at its front, but this is a list of whole number.']);
  assert.deepEqual(problems('Set q to a queue of [1, 2]\nInsert 0 at 1 in q\n'), ['An item can only be inserted into a list, but this is a queue of whole number.']);
  assert.deepEqual(problems('Set q to a queue of [1, 2]\nSay the smallest taken from q\n'), ['A queue gives its first or its last item (the first taken from …, the last taken from …), but this is a queue of whole number.']);
  assert.deepEqual(problems('Set q to a queue of [1, 2]\nRemove 1 from q\n'), ['A queue gives up its first or its last item: Remove the first from …, Remove the last from ….']);
});

// ── older spellings mean what they meant ─────────────────────────────────────────────────────────────────────────
test('a list is still a list: the same words, the same answers, the same cost', () => {
  const r = counted(`Set queue to [1, 2, 3]
Add 4 to queue
Say the first taken from queue
Remove the first from queue
Say the last taken from queue
Insert 0 at 1 in queue
Say queue
Say a queue
Set empty queue to [9]
Say an empty queue
Set front to [5]
Add 6 to front
Say the front
`);
  assert.equal(r.err, '');
  assert.equal(r.out, '1\n4\n[0, 3]\n[0, 3]\n[9]\n[5, 6]\n');
  assert.equal(r.moves, 3 + 2 + 1); // (taking the first of 4 and of 3, then putting one in front of 1)
});

test('a record called Queue keeps the word: "is Queue" is the record, and a queue can still be made', () => {
  const r = run(`A Queue has:
  items is anything
  name is text

A Desk has:
  line is Queue

Set d to a Desk with line (a Queue with items (a queue of [1, 2]), name "till")
Add 0 to the front of d's line's items
Say d
`);
  assert.equal(r.stderr, '');
  assert.equal(r.stdout, 'Desk(line: Queue(items: [0, 1, 2], name: till))\n');
});

test('"queue" and "front" are colored as Thunder words only inside their phrases', async () => {
  const { highlightToHtml } = await import('../src/thunder-tokens.mjs');
  const { paintThunderLine } = await import('../src/term.mjs');
  const { readFileSync } = await import('node:fs');
  const soft = (line, word) => highlightToHtml(line).includes(`<span class="tok-key-soft">${word}</span>`);
  const term = (line, word) => paintThunderLine(line, true).includes(`\x1b[35m${word}\x1b[0m`);
  for (const [line, word] of [['Set q to an empty queue', 'queue'], ['Set q to a queue of [1, 2]', 'queue'], ['Add 5 to the front of q', 'front']]) { assert.ok(soft(line, word), line); assert.ok(term(line, word), line); }
  for (const [line, word] of [['Set queue to [1]', 'queue'], ['Add 1 to queue', 'queue'], ['Say a queue', 'queue'], ['Set front to the front', 'front']]) { assert.ok(!soft(line, word), line); assert.ok(!term(line, word), line); }
  const here = dirname(fileURLToPath(import.meta.url));
  const a = readFileSync(join(here, '../syntaxes/thunder.tmLanguage.json'), 'utf8'), b = readFileSync(join(here, '../../editors/vscode/syntaxes/thunder.tmLanguage.json'), 'utf8');
  assert.equal(a, b);
  const soften = new RegExp(JSON.parse(a).repository['core-soft'].match);
  for (const phrase of ['to the front of', 'an empty queue', 'a queue of']) assert.equal(soften.exec(`x ${phrase} y`)?.[0], phrase);
});

// ── Python's deque ───────────────────────────────────────────────────────────────────────────────────────────────
const PYTHON = `from collections import deque


class Line:
    def __init__(self):
        self.items = deque()

    def push(self, x):
        self.items.append(x)

    def take(self):
        return self.items.popleft()


def bfs(graph, start):
    q = deque([start])
    seen = {start}
    order = []
    while q:
        node = q.popleft()
        order.append(node)
        for n in graph[node]:
            if n not in seen:
                seen.add(n)
                q.append(n)
    return order


def window_max(a, k):
    dq = deque()
    out = []
    for i, x in enumerate(a):
        if dq and dq[0] <= i - k:
            dq.popleft()
        while dq and a[dq[-1]] <= x:
            dq.pop()
        dq.append(i)
        if i >= k - 1:
            out.append(a[dq[0]])
    return out


def josephus(n, k):
    people = deque(range(1, n + 1))
    out = []
    while people:
        for _ in range(k - 1):
            people.append(people.popleft())
        out.append(people.popleft())
    return out


def demo():
    d = deque([1, 2])
    d.appendleft(0)
    d.append(3)
    print(list(d))
    print(d)
    x = d.pop()
    print(d[0], d[-1], len(d), x)
    for v in d:
        print(v)
    print(1 if 3 in d else 0, 1 if 1 in d else 0)
    e = deque()
    e.extend([1, 2, 3])
    e.extendleft([9, 8])
    e.rotate(2)
    print(e, len(e))
    e.rotate(-1)
    print(list(e))
    e.rotate()
    print(e)
    c = deque(i * 2 for i in range(4))
    print(c)
    same = e
    same.append(100)
    print(len(e), 1 if e == same else 0, 1 if e == deque([3, 8, 9, 1, 2, 100]) else 0, 1 if d == deque([0, 1]) else 0)
    line = Line()
    line.push(4)
    line.push(5)
    print(line.take(), len(line.items))
    print(bfs({1: [2, 3], 2: [4], 3: [4], 4: []}, 1))
    print(window_max([1, 3, -1, -3, 5, 3, 6, 7], 3))
    e.clear()
    print(e, len(e))


demo()
`;
// What CPython 3 prints for PYTHON.
const PYTHON_SAYS = `[0, 1, 2, 3]
deque([0, 1, 2, 3])
0 2 3 3
0
1
2
0 1
deque([2, 3, 8, 9, 1]) 5
[3, 8, 9, 1, 2]
deque([2, 3, 8, 9, 1])
deque([0, 2, 4, 6])
6 1 0 0
4 1
[1, 2, 3, 4]
[3, 3, 5, 5, 6, 7]
deque([]) 0
`;

test('collections.deque is read as a queue, and the translation prints what CPython prints', () => {
  const r = pythonToCore(PYTHON);
  assert.equal(r.complete, true, r.core);
  for (const line of ['items is queue of whole number', 'Give a Line with items an empty queue', 'Set q to a queue of [start]', 'Set node to the first taken from q', 'Add n to q',
    'Remove the first from dq when dq is not empty and dq at 1 is at most i - k', 'Remove the last from dq', 'Add (the first taken from people) to people',
    'Add 0 to the front of d', 'say d as list', 'say "deque({d})"', 'Set x to the last taken from d', 'Add each of [1, 2, 3] to e', 'Add each of [9, 8] to the front of e',
    'Add the last taken from e to the front of e', 'Add the first taken from e to e when e is not empty', 'Set c to a queue of (i * 2 for each i below 4)']) assert.ok(r.core.includes(line), `${line}\n${r.core}`);
  assert.doesNotMatch(r.core, /Insert|item 1\b/);
  const out = run(r.core);
  assert.equal(out.stderr, '');
  assert.equal(out.stdout, PYTHON_SAYS);
});

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the translated deque program prints the same in ${target}`, { timeout: 600000 }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-queue-'));
    try {
      writeFileSync(join(dir, 'main.thunder'), pythonToCore(PYTHON).core);
      const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 300000 });
      if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
      assert.equal(r.stdout, PYTHON_SAYS, r.stderr);
      assert.equal(r.status, 0, r.stderr);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}

const drainPython = (make, take) => `${make.includes('deque') ? 'from collections import deque\n\n' : ''}def drain(n):
    q = ${make}
    total = 0
    for i in range(n):
        q.append(i)
    while q:
        total += ${take}
        if total % 7 == 0 and total < n:
            q.append(total)
    return total
`;
test('a translated deque loop moves at most 2 items a step at every size; the same loop over a Python list keeps its list, and its cost', () => {
  const dq = pythonToCore(drainPython('deque()', 'q.popleft()')), ls = pythonToCore(drainPython('[]', 'q.pop(0)'));
  assert.ok(dq.functions[0].exact && ls.functions[0].exact);
  assert.match(dq.core, /Set q to an empty queue/);
  assert.match(dq.core, /the first taken from q/);
  // Python itself used a list: it stays one, in the same words as before, and nothing new is said about it.
  assert.match(ls.core, /Set q to \[\]/);
  assert.match(ls.core, /the first taken from q/);
  assert.doesNotMatch(ls.core, /queue|assumes|Not translated/);
  for (const n of [32, 128, 512, 1024, 4096, 65536]) {
    const a = counted(`${dq.core}\nSay drain with ${n}\n`);
    assert.equal(a.err, '');
    const steps = 2 * (n + 8); // every item is added once and taken once (and at most a few more, added on the way)
    assert.ok(a.moves <= PER_STEP * steps, `deque ${n}: ${a.moves} items moved`);
    if (n > 4096) continue;
    const b = counted(`${ls.core}\nSay drain with ${n}\n`);
    assert.equal(b.out, a.out, `${n}`); // the same answer either way
    assert.ok(b.moves >= (n * (n - 1)) / 2, `list ${n}: ${b.moves} items moved`);
    assert.ok(b.moves > PER_STEP * steps, `list ${n}: a list shift passed the queue's bound`);
  }
});

test('what a deque does that a queue has no words for is not translated, and says why', () => {
  const why = (py) => { const r = pythonToCore(`from collections import deque\n\ndef f(xs, n):\n${py.split('\n').map((l) => `    ${l}`).join('\n')}\n`); return r.functions[0].notTranslated.map((x) => x.why).join(' | '); };
  assert.match(why('q = deque(xs, maxlen=3)\nreturn len(q)'), /a deque with a longest length has no Core form/);
  assert.match(why('q = deque(xs)\nq.rotate(n)\nreturn len(q)'), /rotate\(\) by a number that is worked out has no Core form/);
  assert.match(why('q = deque(xs)\nq.insert(1, n)\nreturn len(q)'), /insert\(\) of a deque has no Core form/);
  assert.match(why('q = deque(xs)\nq.reverse()\nreturn len(q)'), /reverse\(\) of a deque has no Core form/);
  assert.match(why('q = deque(xs)\nq[0] = n\nreturn len(q)'), /sets an item inside a deque/);
  assert.match(why('q = deque(xs)\nreturn f"{q}"'), /Python writes a deque in text as deque/);
  assert.match(why('first = n\nq = deque(xs)\nq.popleft()\nreturn first'), /takes the first item of a deque where "first" is also a word of the file/);
  assert.equal(why('q = deque(xs)\nq.append(n)\nq.appendleft(n)\nreturn q.popleft() + q.pop() + q[0] + q[-1] + len(q)'), '');
});
