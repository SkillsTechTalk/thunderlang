// A list in heap order, a binary search, and counting every item in one pass: operations whose cost is what their words
// say. A translation of Python's heapq, bisect, and Counter used to give the right answers by walking the whole list
// (the smallest of a "heap" was looked for; a search counted every item; a count was taken again for every item).
//   Add x to h in heap order      the smallest taken from h in heap order      Put h in heap order
//   the smallest taken from h after adding x in heap order      … before adding x in heap order
//   count below x in sorted xs      count at most x in sorted xs      count of each item in xs
// Three things are checked: the answers (the list is laid out as CPython's heapq lays it out, on the engine and in all
// six languages), the cost (comparisons are counted, not timed), and that every older spelling means what it meant.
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
const problem = (src) => compileCore(src, { file: 'main.thunder' }).diagnostics[0]?.message ?? null;
/** Run a program and give what it said with the work it did: comparisons inside list operations, comparisons its own lines asked for, items counted. */
const counted = (src) => { const c = compiled(src); Object.assign(V.work, { asked: 0, compares: 0, checks: 0 }); const r = runInProcess({ entry: c, cwd: '.' }); return { out: r.stdout, err: r.stderr, ...V.work }; };
const log2 = (n) => Math.ceil(Math.log2(n));

// Every form once, with numbers from a small generator so the lists are not hand-picked. WANT is what CPython 3 prints
// for the same steps written with heapq, bisect, and collections.Counter (heappush, heappop, heapify, heappushpop,
// heapreplace, bisect_left, bisect_right, insort, insort_left, Counter, most_common): the lists are item for item where
// Python has them.
const PROGRAM = `To next with seed:
  Give (seed * 1103515245 + 12345) mod 2147483648

Set seed to 7
Set h to []
Repeat 40 times:
  seed becomes next with seed
  Add seed mod 50 to h in heap order
Say h
Say first of h
Set out to []
Repeat 15 times:
  Add (the smallest taken from h in heap order) to out
Say out
Say h
Remove the smallest from h in heap order
Say h

Set pairs to []
Repeat 12 times:
  seed becomes next with seed
  Add (seed mod 4, "n{seed mod 5}") to pairs in heap order
Say pairs
Set rank, name to the smallest taken from pairs in heap order
Say "{rank} {name}"
Say pairs

Set g to []
Repeat 25 times:
  seed becomes next with seed
  Add seed mod 30 to g
Put g in heap order
Say g
Set seen to []
Repeat 10 times:
  seed becomes next with seed
  Add (the smallest taken from g after adding seed mod 30 in heap order) to seen
  Add (the smallest taken from g before adding seed mod 40 in heap order) to seen
Say seen
Say g
Remove the smallest from g after adding 100 in heap order
Remove the smallest from g before adding 0 in heap order
Add each of [3, 1, 2] to g in heap order
Say g
Set none to []
Say the smallest taken from none after adding 5 in heap order
Say none

Set a to [1, 3, 3, 3, 7, 9, 9, 12]
Say (count below x in sorted a) for each x from 0 to 13
Say (count at most x in sorted a) for each x from 0 to 13
Say (count at most 9 in sorted a) - (count below 3 in sorted a)
Say count below 5 in sorted []
Say count at most (2, "b") in sorted [(1, "z"), (2, "a"), (2, "b"), (3, "a")]
Set words to ["b", "a", "c", "a", "b", "a", "d"]
Set counts to count of each item in words
Say counts
Say counts at "a"
Say counts at "z" otherwise 0
Say counts sorted by value descending
Say the first 2 of (counts sorted by value descending)
Say count of each item in "mississippi"
Say count of each item in [3, 1, 3, 2, 1, 3]
Say count of each item in []
Say (counts sorted by value descending) at 1 at 1
Set line to [1, 3, 3, 8]
Insert 3 at (count at most 3 in sorted line) + 1 in line
Insert 0 at (count below 0 in sorted line) + 1 in line
Say line
Say the smallest taken from none in heap order
`;
const WANT = `[0, 0, 3, 3, 4, 6, 16, 5, 6, 17, 12, 17, 10, 17, 26, 27, 19, 9, 12, 21, 27, 31, 21, 38, 27, 30, 15, 21, 20, 46, 39, 37, 46, 33, 38, 46, 18, 19, 36, 40]
0
[0, 0, 3, 3, 4, 5, 6, 6, 9, 10, 12, 12, 15, 16, 17]
[17, 17, 20, 18, 19, 27, 21, 19, 39, 21, 21, 36, 30, 38, 26, 27, 33, 40, 46, 46, 27, 31, 46, 38, 37]
[17, 18, 20, 19, 19, 27, 21, 27, 39, 21, 21, 36, 30, 38, 26, 37, 33, 40, 46, 46, 27, 31, 46, 38]
[[0, n1], [0, n2], [1, n4], [0, n4], [1, n1], [2, n4], [2, n3], [3, n1], [3, n0], [1, n3], [2, n4], [3, n0]]
0 n1
[[0, n2], [0, n4], [1, n4], [3, n0], [1, n1], [2, n4], [2, n3], [3, n1], [3, n0], [1, n3], [2, n4]]
[2, 5, 11, 9, 15, 16, 18, 10, 21, 16, 21, 17, 28, 19, 22, 19, 14, 25, 28, 17, 22, 28, 22, 27, 18]
[2, 5, 9, 10, 9, 11, 10, 14, 15, 15, 5, 8, 15, 15, 16, 16, 9, 17, 9, 17]
[6, 18, 18, 19, 21, 18, 19, 20, 21, 22, 22, 27, 28, 24, 22, 28, 25, 25, 28, 39, 24, 28, 26, 35, 38]
[0, 18, 1, 19, 21, 3, 2, 20, 21, 22, 22, 35, 18, 19, 22, 28, 25, 25, 28, 39, 24, 28, 26, 100, 38, 28, 27, 24]
5
[]
[0, 0, 1, 1, 4, 4, 4, 4, 5, 5, 7, 7, 7, 8]
[0, 1, 1, 4, 4, 4, 4, 5, 5, 7, 7, 7, 8, 8]
6
0
3
{b: 2, a: 3, c: 1, d: 1}
3
0
[[a, 3], [b, 2], [c, 1], [d, 1]]
[[a, 3], [b, 2]]
{m: 1, i: 4, s: 4, p: 2}
{3: 3, 1: 2, 2: 1}
{}
a
[0, 1, 3, 3, 3, 8]
`;
const LAST = /line \d+: The list is empty, so there is no smallest item to take\.\s+\[TC503\]/;

test('heap order, the binary search, and one-pass counts give what CPython gives, item for item', () => {
  const r = run(PROGRAM);
  assert.equal(r.stdout, WANT);
  assert.match(r.stderr, LAST); // (the last line takes from an empty list: it stops, and says so)
});

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the same lists, counts, and last words in ${target}`, { timeout: 600000 }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-heap-'));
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

// ── cost: comparisons counted in the engine ──────────────────────────────────────────────────────────────────────
const SHAPES = {
  increasing: (n) => Array.from({ length: n }, (_, i) => BigInt(i)),
  decreasing: (n) => Array.from({ length: n }, (_, i) => BigInt(n - i)),
  equal: (n) => Array.from({ length: n }, () => 7n),
  'duplicate-heavy': (n) => Array.from({ length: n }, (_, i) => BigInt(i % 7)),
  mixed: (n) => { let s = 12345; return Array.from({ length: n }, () => { s = (s * 1103515245 + 12345) % 2147483648; return BigInt(s % 1000); }); },
};
const SIZES = [1, 2, 3, 16, 100, 1000, 4096, 65536];
const spent = (fn) => { const before = V.work.compares; fn(); return V.work.compares - before; };
const inHeapOrder = (h) => h.every((x, i) => i === 0 || !V.compare('<', x, h[(i - 1) >> 1]));

test('adding to a list in heap order compares one path: at most log2(count) comparisons, whatever the items are', () => {
  for (const [shape, make] of Object.entries(SHAPES)) for (const n of SIZES) {
    const h = []; let most = 0;
    for (const x of make(n)) { const c = spent(() => V.heapAdd(h, x)); most = Math.max(most, c); assert.ok(c <= Math.floor(Math.log2(h.length)), `${shape} ${n}: one add made ${c} comparisons in a list of ${h.length}`); }
    assert.ok(inHeapOrder(h), `${shape} ${n}`);
    assert.ok(most <= log2(n), `${shape} ${n}: ${most}`);
  }
});

test('taking the smallest compares one path down and back: at most 2 × log2(count) comparisons, and gives the items in order', () => {
  for (const [shape, make] of Object.entries(SHAPES)) for (const n of SIZES) {
    const items = make(n), h = [...items];
    const built = spent(() => V.heapOrder(h));
    assert.ok(built <= 2 * n, `${shape} ${n}: putting ${n} items in heap order made ${built} comparisons`); // (linear, not n log n)
    assert.ok(inHeapOrder(h), `${shape} ${n}`);
    const out = []; let most = 0;
    while (h.length) { const size = h.length; const c = spent(() => out.push(V.takeHeap(h))); most = Math.max(most, c); assert.ok(c <= 2 * Math.floor(Math.log2(size)), `${shape} ${n}: one take made ${c} comparisons in a list of ${size}`); }
    assert.deepEqual(out, [...items].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)), `${shape} ${n}`);
    // The older spelling still looks at every item: one comparison for each, every time (it means what it meant).
    if (n <= 1000) { const l = [...items]; assert.equal(spent(() => V.takeSmallest(l)), n); }
  }
});

test('cost grows with the logarithm: 16 times the items costs at most 8 more comparisons a step, not 16 times as many', () => {
  for (const [shape, make] of Object.entries(SHAPES)) {
    const worst = (n) => { const h = []; let a = 0, t = 0; for (const x of make(n)) a = Math.max(a, spent(() => V.heapAdd(h, x))); while (h.length) t = Math.max(t, spent(() => V.takeHeap(h))); return { a, t }; };
    const small = worst(4096), large = worst(65536);
    assert.ok(large.a <= small.a + 4, `${shape}: add ${small.a} -> ${large.a}`);
    assert.ok(large.t <= small.t + 8, `${shape}: take ${small.t} -> ${large.t}`);
  }
});

test('taking after adding, and before adding, each compare one path', () => {
  for (const [shape, make] of Object.entries(SHAPES)) for (const n of [16, 1000, 4096]) {
    const h = make(n); V.heapOrder(h);
    for (const x of make(64)) {
      const a = spent(() => V.takeHeapAfter(h, x)), b = spent(() => V.takeHeapBefore(h, x));
      assert.ok(a <= 2 * log2(n) + 1 && b <= 2 * log2(n), `${shape} ${n}: ${a} ${b}`);
      assert.equal(h.length, n);
    }
    assert.ok(inHeapOrder(h), `${shape} ${n}`);
  }
});

test('the binary search makes at most ceil(log2(count)) + 1 comparisons and counts what a walk through the list counts', () => {
  for (const [shape, make] of Object.entries(SHAPES)) for (const n of [0, ...SIZES]) {
    const xs = make(n).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const limit = n ? log2(n) + 1 : 0;
    const probes = n <= 1000 ? [-1n, ...xs, ...xs.map((x) => x + 1n)] : [-1n, xs[0], xs[n >> 1], xs[n - 1], xs[n - 1] + 1n, 3n, 500n];
    for (const x of probes) {
      let below, most;
      const c1 = spent(() => { below = V.countBelow(x, xs); }), c2 = spent(() => { most = V.countAtMost(x, xs); });
      assert.ok(c1 <= limit && c2 <= limit, `${shape} ${n}: ${c1} and ${c2} comparisons, more than ${limit}`);
      if (n <= 1000) { assert.equal(below, BigInt(xs.filter((y) => y < x).length), `${shape} ${n} below ${x}`); assert.equal(most, BigInt(xs.filter((y) => y <= x).length), `${shape} ${n} at most ${x}`); }
    }
  }
});

test('counting each item looks at every item once; counting item by item looks at every item for every item', () => {
  for (const n of [10, 1000]) {
    const one = counted(`Set words to ("w{i mod 2}") for each i from 1 to ${n}\nSet counts to count of each item in words\nSay counts\n`);
    assert.equal(one.out, `{w1: ${n / 2}, w0: ${n / 2}}\n`);
    assert.equal(one.checks, n);
    const old = counted(`Set words to ("w{i mod 2}") for each i from 1 to ${n}\nSet counts to a map of ((item, count of item in words) for each item in words)\nSay counts\n`);
    assert.equal(old.out, one.out);
    assert.equal(old.checks, n * n);
  }
});

// ── Python read as Thunder: the algorithm stays the algorithm ─────────────────────────────────────────────────────
// Each function below is counted on four shapes of 1,000 numbers. PYTHON holds what CPython 3 counts for the same
// function (calls of __lt__ on the items inside heapq and bisect), so the translation is held to Python's own work.
const KEEP = `import heapq

def smallest_kept(values: list[int], keep: int) -> int:
    kept = []
    for value in values:
        heapq.heappush(kept, value)
        if len(kept) > keep:
            heapq.heappop(kept)
    return kept[0]
`;
const RISING = `from bisect import bisect_left

def longest_rise(values: list[int]) -> int:
    tops = []
    for value in values:
        place = bisect_left(tops, value)
        if place == len(tops):
            tops.append(value)
        else:
            tops[place] = value
    return len(tops)
`;
const INSIDE = `import bisect

def how_many_inside(sorted_values: list[int], low: int, high: int) -> int:
    return bisect.bisect_right(sorted_values, high) - bisect.bisect_left(sorted_values, low)
`;
const COMMON = `from collections import Counter

def most_seen(words: list[str], how_many: int) -> list[str]:
    seen = Counter(words)
    return [word for word, times in seen.most_common(how_many)]
`;
const LISTS = { increasing: 'i for each i from 0 to 999', decreasing: '1000 - i for each i from 0 to 999', equal: '7 for each i from 0 to 999', 'duplicate-heavy': 'i mod 7 for each i from 0 to 999' };
const PYTHON = { keep: { increasing: 5487, decreasing: 11998, equal: 4999, 'duplicate-heavy': 7250 }, rising: { increasing: 7987, decreasing: 999, equal: 999, 'duplicate-heavy': 2989 } };
const translated = (python) => { const r = pythonToCore(python); const f = r.functions[0]; assert.ok(f.exact && !f.notTranslated.length, r.core); return { core: r.core, fn: f.coreName }; };

test('keeping the k largest in a heap: the comparisons CPython makes, not a search of the whole list each time', () => {
  const { core, fn } = translated(KEEP);
  for (const line of ['Add value to kept in heap order', 'Remove the smallest from kept in heap order when', 'Give first of kept']) assert.ok(core.includes(line), `${line}\n${core}`);
  for (const [shape, list] of Object.entries(LISTS)) {
    const r = counted(`${core}\nSet values to ${list}\nSay ${fn} with values and 500\n`);
    assert.equal(r.compares, PYTHON.keep[shape], shape);
  }
  assert.equal(counted(`${core}\nSay ${fn} with (i for each i from 0 to 999) and 500\n`).out, '500\n');
  // What the translation used to say still runs and still searches: 250,999 comparisons for the same answer.
  const before = core.replace(/ in heap order/g, '').replace('Give first of kept', 'Give smallest of kept');
  const old = counted(`${before}\nSay ${fn} with (i for each i from 0 to 999) and 500\n`);
  assert.equal(old.out, '500\n');
  assert.equal(old.compares, 250999);
});

test('a longest rising run found with bisect_left: the comparisons CPython makes, with no "assumes" line', () => {
  const { core, fn } = translated(RISING);
  assert.ok(core.includes('Set place to count below value in sorted tops'), core);
  assert.doesNotMatch(core, /assumes/); // (the search is Python's search step for step, so nothing is assumed about the list)
  for (const [shape, list] of Object.entries(LISTS)) {
    const r = counted(`${core}\nSet values to ${list}\nSay ${fn} with values\n`);
    assert.equal(r.compares, PYTHON.rising[shape], shape);
    assert.equal(r.asked, 0, shape);
  }
  assert.equal(counted(`${core}\nSay ${fn} with (i for each i from 0 to 999)\n`).out, '1000\n');
  // The older translation counted the items below, one by one: 499,500 comparisons on the same list.
  const before = core.replace('count below value in sorted tops', 'count of (item for each item in tops where item is below value)');
  const old = counted(`${before}\nSay ${fn} with (i for each i from 0 to 999)\n`);
  assert.equal(old.out, '1000\n');
  assert.equal(old.asked, 499500);
});

test('counting the items in a range: two searches of 1,000 items make 19 comparisons, as in CPython, not 2,000', () => {
  const { core, fn } = translated(INSIDE);
  assert.ok(core.includes('Give (count at most high in sorted sorted_values) - (count below low in sorted sorted_values)'), core);
  assert.doesNotMatch(core, /assumes/);
  const r = counted(`${core}\nSay ${fn} with (i for each i from 0 to 999) and 250 and 750\n`);
  assert.equal(r.out, '501\n');
  assert.equal(r.compares, 19);
  assert.equal(r.asked, 0);
});

test('Counter and most_common: one pass over the words, ties in the order first seen', () => {
  const { core, fn } = translated(COMMON);
  for (const line of ['Set seen to count of each item in words', 'the first how many of (seen sorted by value descending)']) assert.ok(core.includes(line), `${line}\n${core}`);
  const r = counted(`${core}\nSet words to ("w{i mod 2}") for each i from 1 to 1000\nSay ${fn} with words and 1\nSay ${fn} with ["b", "a", "c", "a", "b", "d"] and 3\n`);
  assert.equal(r.out, '[w1]\n[b, a, c]\n');
  assert.equal(r.checks, 1006); // (every word once; it was 1,000,000 for the first list alone)
});

test('the rest of heapq, bisect, and Counter read as Thunder and run as Python does', () => {
  const python = `import heapq
from bisect import insort, insort_left, bisect
from collections import Counter

def tour(values: list[int], word: str) -> int:
    heap = list(values)
    heapq.heapify(heap)
    print(heap)
    print(heapq.heappushpop(heap, 4))
    print(heapq.heapreplace(heap, 9))
    heapq.heappushpop(heap, 0)
    heapq.heapreplace(heap, 2)
    print(heap[0])
    print(heap[1:3])
    print([item for item in heap])
    print(heapq.nlargest(2, values))
    print(heapq.nsmallest(3, values))
    line = [1, 3, 3, 8]
    insort(line, 3)
    insort_left(line, 0)
    insort(line, 9)
    print(line)
    print(bisect(line, 3))
    letters = Counter(word)
    letters.update("aab")
    letters["z"] += 2
    print(letters["a"])
    print(letters["q"])
    print(letters.most_common(2))
    print(letters.most_common(1)[0][0])
    return len(letters)
`;
  const r = pythonToCore(python), f = r.functions[0];
  assert.ok(f.exact && !f.notTranslated.length, r.core);
  for (const line of ['Put heap in heap order', 'the smallest taken from heap after adding 4 in heap order', 'the smallest taken from heap before adding 9 in heap order', 'Remove the smallest from heap after adding 0 in heap order',
    'Remove the smallest from heap before adding 2 in heap order', 'say first of heap', 'the first 2 of (values sorted descending)', 'the first 3 of (values sorted)', 'Insert 3 at (count at most 3 in sorted line) + 1 in line',
    'Insert 0 at (count below 0 in sorted line) + 1 in line', 'count at most 3 in sorted line', 'Set letters to count of each item in word', 'letters sorted by value descending']) assert.ok(r.core.includes(line), `${line}\n${r.core}`);
  // What CPython 3 gives for tour([5, 1, 8, 3, 2, 7], "banana"), written as Thunder shows it.
  assert.equal(run(`${r.core}\nSay ${f.coreName} with [5, 1, 8, 3, 2, 7] and "banana"\n`).stdout,
    '[1, 2, 7, 3, 5, 8]\n1\n2\n2\n[4, 7]\n[2, 4, 7, 9, 5, 8]\n[8, 7]\n[1, 2, 3]\n[0, 1, 3, 3, 3, 8, 9]\n5\n5\n0\n[[a, 5], [b, 2]]\na\n4\n');
});

test('a search with a start or an end, and a Counter of something that is not a list or text, stay Python', () => {
  const lo = pythonToCore('import bisect\n\ndef f(xs: list[int], x: int) -> int:\n    return bisect.bisect_left(xs, x, 2, 5)\n');
  assert.match(lo.core, /Not translated .*bisect with more than a list and a value/);
  const of = pythonToCore('from collections import Counter\n\ndef f(m: dict[str, int]) -> int:\n    return len(Counter(m))\n');
  assert.match(of.core, /Not translated .*Counter\(\) of a value that is not a list or text/);
});

// ── every older spelling means what it meant ─────────────────────────────────────────────────────────────────────
test('the older spellings keep their meaning: a plain Add goes to the end, and the smallest is looked for', () => {
  assert.equal(run('Set h to [5, 3, 8]\nAdd 1 to h\nSay h\nSay the smallest taken from h\nSay h\nRemove the smallest from h\nSay h\nSay smallest of h\n').stdout, '[5, 3, 8, 1]\n1\n[5, 3, 8]\n[5, 8]\n5\n');
  assert.equal(run('Set a to [1, 2, 2, 3]\nSay count of 2 in a\nSay count of a\nSay count of (x for each x in a where x is below 3)\n').stdout, '2\n4\n3\n');
  assert.equal(run('Set seen to a set of [3, 1, 2]\nSay the smallest taken from seen\nSay seen\n').stdout, '1\n{3, 2}\n');
});

test('names of yours called count, each item, heap, or heap order keep their meaning', () => {
  assert.equal(run('Set count to [4, 5]\nSay count at 1\nSay count of count\nSet heap to [2, 1]\nAdd 0 to heap\nSay heap\nSet order to 3\nSay order\n').stdout, '4\n2\n[2, 1, 0]\n3\n');
  assert.equal(run('Set each item to 2\nSay count of each item in [1, 2, 2]\n').stdout, '2\n');
  assert.equal(run('Set heap order to [2]\nSay 2 is in heap order\nSet h to [3]\nAdd 1 to h in heap order\nSay h\n').stdout, 'yes\n[1, 3]\n');
  assert.equal(run('To put with x:\n  Give x + 1\n\nSay put with 1\n').stdout, '2\n');
  // (a list of yours called heap order, counted in or looked in as before)
  assert.equal(run('Set heap order to [1, 1, 5]\nSet h to [5, 1]\nSay count of the smallest taken from h in heap order\nSay h\nSay the position of the smallest taken from h in heap order\n').stdout, '2\n[5]\n3\n');
  // (words that never made a line before are still not a line without "in sorted")
  assert.match(problem('Set count to 5\nSay count below 2\n'), /I understood the line up to/);
});

test('what can go wrong is said in words, before running when the kind is known', () => {
  assert.match(problem('Set h to 5\nAdd 1 to h in heap order\n'), /Heap order is kept in a list, but this is a whole number/);
  assert.match(problem('Set h to [3]\nRemove the largest from h in heap order\n'), /A list in heap order gives its smallest item/);
  assert.match(problem('Say count below 1 in sorted "abc"\n'), /searches a list, but this is text/);
  assert.match(problem('Say count of each item in 5\n'), /counts in a list or text, but this is a whole number/);
  assert.match(problem('Set h to [1]\nSay the smallest taken from h after adding 2\n'), /"after adding" is for a list in heap order/);
  assert.match(run('Set h to []\nSay the smallest taken from h before adding 1 in heap order\n').stderr, /The list is empty, so there is no smallest item to take/);
});
