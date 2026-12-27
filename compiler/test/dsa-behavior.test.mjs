import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pythonToCore, compileCore, runInProcess } from '../src/program.mjs';
import { engineForCalls, recordedRun } from '../src/core/engine-core.mjs';
import { numericPlan } from '../src/core/numeric-loops.mjs';

function compile(core) {
  const entry = compileCore(core, { file: 'main.thunder' });
  assert.ok(entry.ok, JSON.stringify(entry.diagnostics));
  return entry;
}

function run(source, expected) {
  const result = pythonToCore(source);
  assert.ok(result.complete, result.core);
  const entry = compile(result.core);
  const out = runInProcess({ entry, cwd: '.', steps: 100000 });
  assert.equal(out.status, 0, out.stderr + result.core);
  assert.equal(out.stdout.trim(), expected, result.core);
  return result;
}

test('zero padding counts the sign and keeps wider integers', () => {
  run(`def label(x: int):
    return f"part-{x:04d}"

print(label(-7), label(0), label(12345))
`, 'part--007 part-0000 part-12345');
  assert.equal(pythonToCore('def show(x):\n    return f"{x:0.2f}"\n').complete, false);
});

test('round keeps even halves and rounds the binary value before converting to cents', () => {
  run(`def cents(x: float):
    return round(x, 2)

def nearest(x: float):
    return round(x)

print(cents(2.675), cents(-1.125), cents(1.375), cents(0.005))
print(nearest(-2.5), nearest(3.5), nearest(0.5))
`, '2.67 -1.12 1.38 0.01\n-2 4 0');
  assert.equal(pythonToCore('def f(x):\n    return round(x, 2)\n').complete, false);
});

test('logarithms reduce above and below one and reject the real domain boundary', () => {
  run(`import math
def scale(x: float):
    return round(math.log2(x))

print(scale(0.125), scale(32.0), round(math.log(2), 4))
`, '-3 5 0.6931');
  const r = pythonToCore('import math\nprint(math.log(0))\n');
  assert.ok(r.complete, r.core);
  const out = runInProcess({ entry: compile(r.core), cwd: '.', steps: 500 });
  assert.match(out.stderr, /math domain error/);
});

test('comparison sort is stable across runs, captures local inputs and leaves the input alone', () => {
  run(`from functools import cmp_to_key
def order(keys: list[int], values: list[int]):
    def rank(x, y):
        return values[x] - values[y]
    result = sorted(keys, key=cmp_to_key(rank))
    return result, keys

print(order([4, 3, 0, 2, 1], [2, 1, 1, 2, 1]))
print(order([], []))
`, '[[4, 2, 1, 3, 0], [4, 3, 0, 2, 1]]\n[[], []]');
});

test('a nested map can store a flag beside child maps, and setdefault keeps existing entries', () => {
  run(`def build(branches: list[str]):
    tree = {}
    for branch in branches:
        cursor = tree
        for key in branch:
            cursor = cursor.setdefault(key, {})
        cursor["end"] = True
    return tree

print(build(["a", "ab", "a"]))
`, '{a: {end: yes, b: {end: yes}}}');
});

test('an ordered map moves a key without losing its value, then removes the oldest entry', () => {
  run(`from collections import OrderedDict
def move(key: str):
    data = OrderedDict()
    data["p"] = 8
    data["q"] = 9
    data["r"] = 10
    data.move_to_end(key)
    data.popitem(last=False)
    return data

print(move("p"))
`, '{r: 10, p: 8}');
});

test('only the requested positions of a guarded generator are read', () => {
  run(`def samples(xs):
    for pos, enabled in ((0, True), (1, False), (5, True)):
        if enabled:
            yield xs[pos]

def first(xs: list[int]):
    for x in samples(xs):
        return x
    return -1

print(first([17]))
`, '17');
});

test('iterator and generator state persists across successive reads', () => {
  run(`class Ticket:
    def __init__(self, available: int):
        self.available = available

    def __iter__(self) -> "Ticket":
        return self

    def __next__(self):
        if self.available <= 0:
            raise StopIteration
        self.available -= 1
        return self.available

ticket = Ticket(2)
print(list(ticket), list(ticket))

def repeat(n):
    while n > 0:
        yield 7
        n -= 1

items = repeat(2)
print(list(items), list(items))
`, '[1, 0] []\n[7, 7] []');
});

test('grouping evaluates a calculated key once per item', () => {
  run(`from collections import defaultdict
def group(words: list[str]):
    groups = defaultdict(list)
    for word in words:
        groups[word.lower()].append(word)
    return dict(groups)

print(group(["A", "a", "B"]))
`, '{a: [A, a], b: [B]}');
});

test('literal standard input is consumed in order and real input is not simulated', () => {
  run(`import io, sys
sys.stdin = io.StringIO("7\\n8 9\\n")
total = int(input())
parts = list(map(int, input().split()))
print(*parts)
print(total + sum(parts))
`, '8 9\n24');
  assert.equal(pythonToCore('print(input())\n').complete, false);
});

test('counting iterators take exactly one step per request', () => {
  run(`import itertools
def numbers():
    serial = itertools.count()
    return [next(serial), next(serial), next(serial)]

print(numbers())
`, '[0, 1, 2]');
});

test('numeric loops preserve results, mutation, calls and early exits in the step recorder', () => {
  const entry = compile(`A Meter has:
  reading is whole number

To advance with gauge:
  Set gauge's reading to (gauge's reading + 5) mod 17
  Give gauge's reading

To fill with slots:
  Set meter1 to a Meter with reading 2
  For each i below 120:
    Skip to the next one when (i bits and 1) is 1
    Leave the loop when i is above 90
    Set slots at index i to advance with meter1
  Give slots

Say fill with ([0] * 96)
`);
  assert.ok(numericPlan(entry.info.funcs.find((f) => f.name === 'fill')));
  const fast = runInProcess({ entry, cwd: '.', steps: 1000 });
  const recorded = recordedRun({ entry, cwd: '.' });
  assert.equal(fast.status, 0, fast.stderr);
  assert.equal(fast.stdout, recorded.stdout);
  assert.match(fast.stdout, /^\[7, 0, 12, 0, 0, 0, 5,/);
  assert.ok(recorded.steps.length > 120);
});

test('the batch limit is shared across nested loops and cannot be caught inside Thunder', () => {
  const entry = compile(`To process with n:
  Set result to 0
  For each i below n:
    While true:
      Increase result by i bits and 1
  Give result

Say process with 5
If this fails:
  Say "caught"
`);
  assert.ok(numericPlan(entry.info.funcs[0]));
  const out = runInProcess({ entry, cwd: '.', steps: 50 });
  assert.equal(out.stop.kind, 'StepLimit');
  assert.equal(out.stdout, '');
});

test('bounds failures retain the source line on the optimized path and a new call starts clean', () => {
  const entry = compile(`To read slot with xs and n:
  Set total to 0
  For each i below n:
    Increase total by xs at index i
  Give total
`);
  const f = entry.info.funcs[0];
  assert.ok(numericPlan(f));
  const { mods, tryCall } = engineForCalls({ results: [entry], steps: 100 });
  const mod = [...mods.values()][0];
  const fail = tryCall(mod, f, [[8n], 2n]);
  assert.equal(fail.ok, false);
  assert.equal(fail.stop.line, 4);
  assert.equal(tryCall(mod, f, [[8n], 1n]).value, 8n);
});

test('an unused receiver can be omitted for a temporary object, never for a stateful method', () => {
  run(`class Calculator:
    def double(self, amount):
        return amount * 2

print(Calculator().double(4))
`, '8');
  assert.equal(pythonToCore(`class Tracker:
    def read(self):
        return self.count

print(Tracker().read())
`).complete, false);
});

test('an interface with no implementation requires the concrete class to provide its methods', () => {
  const source = `from abc import ABC, abstractmethod

class Source(ABC):
    @abstractmethod
    def read(self) -> int: ...

class Fixed(Source):
    def __init__(self, value: int):
        self.value = value

    def read(self) -> int:
        return self.value

print(Fixed(7).read())
`;
  run(source, '7');
  assert.equal(pythonToCore(source.replace('def read(self) -> int:\n', 'def write(self) -> int:\n')).complete, false);
});

test('callbacks keep their default inputs and boolean bitwise operators evaluate both sides', () => {
  run(`def adjust(x, factor=3):
    return x * factor

def use(fn, x):
    return fn(x)

def check(value: bool):
    print(4)
    return value

def combine(flag: bool):
    flag |= check(False)
    return flag

print(use(adjust, 5))
print(combine(True))
`, '15\n4\nyes');
});

test('runtime-specific queries keep a real Python dependency', () => {
  const src = 'import sys\nprint(sys.getrecursionlimit())\n';
  const r = pythonToCore(src);
  assert.ok(r.complete, r.core);
  assert.match(r.core, /Use sys as python_system/);
  assert.ok(runInProcess({ entry: compile(r.core), cwd: '.' }).refused);
  assert.equal(pythonToCore('import sys\nsys.setrecursionlimit(2000)\nprint(sys.getrecursionlimit())\n').complete, false);
});

test('untyped indexing accepts integer flags without weakening native yes/no checks', () => {
  run(`def enabled(flags):
    return [i for i in range(len(flags)) if flags[i]]

def inverted(flags):
    return [i for i in range(len(flags)) if not flags[i]]

print(enabled([0, 1, 0, -2]), inverted([0, 1, 0, -2]))
`, '[1, 3] [0, 2]');
  const r = runInProcess({ entry: compile('To check with x:\n  Give 1 when x is true\n  Give 0\nSay check with 1\n'), cwd: '.' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /yes.no/);
});

test('integer parsing constrains an otherwise unknown slice to text', () => {
  run(`def number(code):
    return int(code[1:3])

print(number("x47z"))
`, '47');
});
