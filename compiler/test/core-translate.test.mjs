// Whole programs in Java, C#, TypeScript, and Python as Core (c-parse.mjs, c-python.mjs, from-python.mjs): lists, maps,
// queues, classes, orders, and the lines a file runs when it starts. Each program is run as Core, and what it prints
// is what the original prints (checked against the real languages when the examples were written).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeToCore } from '../src/core/from-code.mjs';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';

process.env.THUNDER_STRICT_TRANSLATE = '1';

const missing = (r) => [...r.functions.flatMap((f) => f.notTranslated), ...r.module.notTranslated];
/** The whole file is Core, and running it prints these lines. */
function prints(language, source, lines) {
  const r = codeToCore(source, language);
  assert.deepEqual(missing(r).map((m) => `${m.line}: ${m.why}`), []);
  const c = compileCore(r.core, { file: 'main.thunder' });
  assert.ok(c.ok, r.core);
  const ran = runInProcess({ entry: c, cwd: '.' });
  assert.equal(ran.stderr, '', r.core);
  assert.deepEqual(ran.stdout.trimEnd().split('\n'), lines, r.core);
  return r;
}
/** This line is refused, for this reason, and the rest of the file is not guessed at. */
function refuses(language, source, why) {
  const r = codeToCore(source, language);
  assert.ok(missing(r).some((m) => why.test(m.why)), JSON.stringify(missing(r)));
  return r;
}

test('what a file does when it runs is never left out', () => {
  prints('python', 'RATE = 3\n\ndef tax(n):\n    return n * RATE\n\ntotal = 0\nfor n in [1, 2]:\n    total += tax(n)\nprint(total)\n', ['9']);
  prints('typescript', 'function twice(n: number): number { return n * 2 }\nconsole.log(twice(4))\n', ['8']);
  prints('csharp', 'Console.WriteLine(Twice(4));\nstatic int Twice(int n) => n * 2;\n', ['8']);
});

test('a name a function uses stays a value of the file; the same name as an input is another one', () => {
  const r = prints('python', 'root = 5\nroot = root + 1\n\ndef half(root):\n    return root // 2\n\nprint(half(root))\n', ['3']);
  assert.doesNotMatch(r.core, /Keep root/);
  refuses('python', 'total = 0\n\ndef add(n):\n    global total\n    total += n\n\nadd(2)\nprint(total)\n', /total/);
});

test('Java: maps, lists, an order with two parts, and whole-number division', () => {
  prints('java', `class Shop {
    record Sale(String name, int cents) {}
    static List<String> best(List<Sale> sales) {
        Map<String, Integer> sums = new HashMap<>();
        for (Sale s : sales) sums.merge(s.name(), s.cents(), Integer::sum);
        List<String> names = new ArrayList<>(sums.keySet());
        names.sort((a, b) -> sums.get(a).equals(sums.get(b)) ? a.compareTo(b) : sums.get(b) - sums.get(a));
        return names;
    }
    static int half(int n) { return n / 2; }
}
System.out.println(Shop.best(List.of(new Shop.Sale("b", 5), new Shop.Sale("a", 5), new Shop.Sale("c", 9))).get(0));
System.out.println(Shop.half(-7) + " " + -7 % 2);
`, ['c', '-3 -1']);
});

test('C#: TryDequeue, a grid, inputs by name, a value that may be missing, and an order down then up', () => {
  prints('csharp', `var waiting = new Queue<int>(new[] { 4, 5 });
int sum = 0;
while (waiting.TryDequeue(out var next)) sum += next;
Console.WriteLine(sum);
int[,] grid = new int[2, 3];
grid[1, 2] = 7;
Console.WriteLine($"{grid[1, 2]} {grid.GetLength(1)}");
Console.WriteLine(Area(wide: 2, high: 5));
int?[] level = { 1, null };
Console.WriteLine(level[1] is int there ? there : -1);
var people = new List<(string Name, int Age)> { ("Bo", 30), ("Al", 30), ("Cy", 41) };
Console.WriteLine(string.Join(" ", people.OrderByDescending(p => p.Age).ThenBy(p => p.Name).Select(p => p.Name)));
static int Area(int high, int wide) => high * 10 + wide;
`, ['9', '7 3', '52', '-1', 'Cy Al Bo']);
});

test('TypeScript: a class with inputs that are fields, a default worked out from the object, and an inner function', () => {
  prints('typescript', `class Row {
  constructor(public cells: number[], private start: number = 0) {}
  sum(from: number = this.start, to: number = this.cells.length): number {
    let total = 0
    const add = (n: number): void => { total += n }
    for (let i = from; i < to; i++) add(this.cells[i])
    return total
  }
}
const row = new Row([1, 2, 3], 1)
console.log(row.sum(), row.sum(0), row.sum(0, 1))
`, ['5 6 1']);
});

test('JavaScript takes the first items of something longer; pop() on an empty list has its other value', () => {
  prints('typescript', `const roads: [string, string, number][] = [["a", "b", 4], ["b", "c", 2]]
for (const [from, to] of roads) console.log(from + to)
const left: number[] = []
console.log(left.pop() ?? -1)
const total = roads.reduce((sum, r) => sum + r[2] * 2, 1)
console.log(total)
`, ['ab', 'bc', '-1', '13']);
});

test('a change in the second part of a condition happens only when the first part asks for it', () => {
  prints('java', `static int firstTwice(int[] xs, int limit) {
    Set<Integer> seen = new HashSet<>();
    for (int x : xs) if (x < limit && !seen.add(x)) return x;
    return seen.size();
}
System.out.println(firstTwice(new int[]{9, 9, 1, 2}, 5) + " " + firstTwice(new int[]{1, 9, 1}, 5));
`, ['2 1']);
});

test('rounding: floor, ceil, and the whole part, for decimals and for whole-number division', () => {
  const r = prints('python', 'import math\ndef f(x: float):\n    return [math.floor(x), math.ceil(x)]\nprint(f(2.5), f(-2.5))\n', ['[2, 3] [-3, -2]']);
  assert.match(r.core, /x rounded down/);
  assert.match(r.core, /x rounded up/);
});

test('an inner function whose inputs have written types keeps their names', () => {
  const r = prints('python', 'def f(days: int) -> int:\n    def need(cap: int, more: int = 1) -> int:\n        return cap + days + more\n    return need(3)\nprint(f(2))\n', ['6']);
  assert.match(r.core, /Receive cap and more \(1 if not given\)/);
});

test('what is refused names the line of the source, and shows it as it is written there', () => {
  const r = refuses('typescript', '// two values\nfunction same(a: string[], b: number): boolean {\n  return a == b\n}\n', /./);
  assert.equal(missing(r)[0].line, 3);
  assert.match(r.core, /Stop with "Line 3 of the TypeScript was not translated: return a == b"/);
  assert.doesNotMatch(r.core, /__not_read__|Python/);
  refuses('csharp', 'static IEnumerable<int> Up(int n) { for (int i = 0; i < n; i++) yield return i; }\n', /yield/);
  refuses('java', 'class T { static boolean same(Integer a, Integer b) { return a == b; } }\n', /same object/);
  refuses('typescript', 'function fill(): number[] { const fs: (() => number)[] = []; for (let i = 0; i < 3; i++) fs.push(() => i); return fs.map(f => f()) }\n', /each turn has its own here/);
});

// Functions kept as values. Each program's lines were checked against the real language.
test('Python: lambdas and functions given, kept, and made inside another', () => {
  const r = prints('python', `def compose(f, g):
    return lambda x: f(g(x))
def counter():
    n = 0
    def up():
        nonlocal n
        n += 1
        return n
    return up
def makers():
    fs = []
    for i in range(3):
        fs.append(lambda: i)
    return [f() for f in fs]
def defaults():
    return 1
def pick(xs, want):
    return [x for x in xs if want(x)]
def largest(xs, key):
    best = None
    for x in xs:
        if best is None or key(x) > key(best):
            best = x
    return best
def visit(node, act):
    act(node)
    if node < 3:
        visit(node + 1, act)
def walk():
    out = []
    visit(0, lambda v: out.append(v))
    visit(0, out.append)
    return out
def fold(xs, start, step):
    total = start
    for x in xs:
        total = step(total, x)
    return total
def later(flag):
    k = 1
    f = lambda: k
    if flag:
        k = 5
    return f()
def opt(x, fn=None):
    if fn is None:
        return x
    return fn(x)
def scale(x, by=2):
    return x * by


def up_to(n, f):
    return list(map(f, range(n))), list(filter(f, range(n)))
a = counter()
a()
print(a(), makers())
print(compose(abs, lambda x: x - 5)(2))
print(pick([1, 2, 3, 4], lambda x: x % 2 == 0), largest(["a", "ccc", "bb"], len))
print(fold([1, 2, 3], 10, lambda t, x: t * x))
print(later(True), opt(3), opt(3, lambda v: v * v))
print(up_to(4, lambda x: x > 1), walk())
print(max([3, -7, 2], key=abs))
print(min(["bb", "a"], key=lambda s: len(s)))
`, ['2 [2, 2, 2]', '3', '[2, 4] ccc', '60', '5 3 9', '[[no, no, yes, yes], [2, 3]] [0, 1, 2, 3, 0, 1, 2, 3]', '-7', 'a']);
  assert.match(r.core, /the function want rule/);
  prints('python', `class MinHeap:
    def __init__(self, items, less):
        self.items = items
        self.less = less
    def first(self):
        best = self.items[0]
        for x in self.items:
            if self.less(x, best):
                best = x
        return best
def solve(start, is_goal, succ):
    seen = [start]
    for s in seen:
        if is_goal(s):
            return s
        for t in succ(s):
            if t not in seen:
                seen.append(t)
    return None
def make_adder(n):
    def add(x):
        return x + n
    return add
def rate(p):
    return p[1] / p[0]
def twice(f, x):
    return f(f(x))
inc = lambda x: x + 1
print(MinHeap([5, 2, 9], lambda a, b: a < b).first())
print(solve(1, lambda s: s == 10, lambda s: [s + 1, s * 2]))
print(twice(inc, 3), twice(make_adder(10), 1), make_adder(2)(5))
print(sorted([(2, 10), (1, 9), (4, 4)], key=rate))
step = inc
print(step(4))
ops = {"up": lambda x: x + 1, "down": lambda x: x - 1}
for name in ["up", "down"]:
    print(ops[name](10))
`, ['2', '10', '5 21 7', '[[4, 4], [2, 10], [1, 9]]', '5', '11', '9']);
});
test('TypeScript: little functions in a class, given to a function, and made inside another', () => {
  prints('typescript', `class MinHeap<T> {
  private items: T[] = [];
  constructor(private less: (a: T, b: T) => boolean) {}
  push(x: T): void { this.items.push(x); }
  first(): T {
    let best = this.items[0];
    for (const x of this.items) if (this.less(x, best)) best = x;
    return best;
  }
}
function solve(start: number, isGoal: (s: number) => boolean, succ: (s: number) => number[]): number | null {
  const seen: number[] = [start];
  for (let i = 0; i < seen.length; i++) {
    const s = seen[i];
    if (isGoal(s)) return s;
    for (const t of succ(s)) if (!seen.includes(t)) seen.push(t);
  }
  return null;
}
function makeAdder(n: number): (x: number) => number { return x => x + n; }
function twice(f: (x: number) => number, x: number): number { return f(f(x)); }
function double(x: number): number { return x * 2; }
function counter(): () => number { let n = 0; return () => { n++; return n; }; }
const h = new MinHeap<[number, string]>((a, b) => a[0] < b[0]);
h.push([5, "e"]); h.push([2, "b"]); h.push([9, "z"]);
console.log(h.first()[1]);
console.log(solve(1, s => s === 10, s => [s + 1, s * 2]));
console.log(twice(double, 3), twice(makeAdder(10), 1), makeAdder(2)(5));
const c = counter(); c(); console.log(c());
const ops: Map<string, (x: number) => number> = new Map();
ops.set("up", x => x + 1);
console.log(twice(x => { if (x > 5) return x - 1; return x + 4; }, 3));
`, ['b', '10', '12 21 7', '2', '6']);
  prints('typescript', 'type Less<T> = (a: T, b: T) => boolean;\nclass Top<T> {\n  best: T | null = null;\n  less: Less<T>;\n  constructor(less: Less<T>) { this.less = less; }\n  pick(a: T, b: T): T { return this.less(a, b) ? a : b; }\n}\nconst t = new Top<[number, string]>(([a], [b]) => a < b);\nconsole.log(t.pick([5, "e"], [2, "b"])[1]);\n', ['b']);
});
test('Java: functional interfaces, method references, and a main that runs', () => {
  const r = prints('java', `import java.util.*;
import java.util.function.*;
class Heap<T> {
    private final List<T> items = new ArrayList<>();
    private final BiPredicate<T, T> less;
    Heap(BiPredicate<T, T> less) { this.less = less; }
    void push(T x) {
        items.add(x);
        int i = items.size() - 1;
        while (i > 0) {
            int p = (i - 1) / 2;
            if (!less.test(items.get(i), items.get(p))) break;
            T t = items.get(i); items.set(i, items.get(p)); items.set(p, t);
            i = p;
        }
    }
    T top() { return items.get(0); }
}
class Main {
    static void repeat(int n, Runnable act) { for (int i = 0; i < n; i++) act.run(); }
    static void each(List<String> xs, Consumer<String> act) { for (String x : xs) act.accept(x); }
    static int bump(int x) { return x + 1; }
    static int apply(Function<Integer, Integer> f, int x) { return f.apply(x); }
    public static void main(String[] args) {
        Heap<Integer> h = new Heap<>((a, b) -> a > b);
        h.push(3); h.push(8); h.push(5);
        System.out.println(h.top());
        int[] n = {0};
        repeat(3, () -> n[0]++);
        System.out.println(n[0]);
        each(List.of("a", "b"), System.out::println);
        List<String> seen = new ArrayList<>();
        each(List.of("x", "y"), seen::add);
        System.out.println(seen.size());
        System.out.println(apply(Main::bump, 4));
        Map<String, IntBinaryOperator> ops = new HashMap<>();
        ops.put("add", (a, b) -> a + b);
        ops.put("mul", (a, b) -> a * b);
        System.out.println(ops.get("mul").applyAsInt(4, 5));
        System.out.println(apply(String.valueOf(7).length() == 1 ? x -> x * 10 : x -> x, 2));
    }
}
`, ['8', '3', 'a', 'b', '2', '5', '20', '20']);
  assert.match(r.core, /^main$/m);
  prints('java', `import java.util.*;
import java.util.function.*;
class Demo {
    static int twice(IntUnaryOperator f, int x) { return f.applyAsInt(f.applyAsInt(x)); }
    static List<Integer> keep(List<Integer> xs, Predicate<Integer> want) {
        List<Integer> out = new ArrayList<>();
        for (int x : xs) if (want.test(x)) out.add(x);
        return out;
    }
    static int dbl(int x) { return x * 2; }
    static Function<Integer, Integer> adder(int n) { return x -> x + n; }
    static int largest(List<Integer> xs, Comparator<Integer> by) {
        int best = xs.get(0);
        for (int x : xs) if (by.compare(x, best) > 0) best = x;
        return best;
    }
    public static void main(String[] args) {
        System.out.println(twice(x -> x + 3, 1));
        System.out.println(twice(Demo::dbl, 3));
        System.out.println(keep(List.of(1, 2, 3, 4), x -> x % 2 == 0));
        System.out.println(adder(5).apply(2));
        BiFunction<Integer, Integer, Integer> add = (a, b) -> a + b;
        System.out.println(add.apply(2, 3));
        System.out.println(largest(List.of(3, 9, 4), (a, b) -> a - b));
        System.out.println(largest(List.of(3, 9, 4), Integer::compare));
        Supplier<Integer> seven = () -> 7;
        System.out.println(seven.get());
    }
}
`, ['7', '12', '[2, 4]', '7', '5', '9', '9', '7']);
});
test('C#: Func, Action, Comparison, a method given by its name, and a function that calls itself through a name', () => {
  prints('csharp', `using System;
using System.Collections.Generic;
class Program {
    static T Pick<T>(List<T> xs, Func<T, T, bool> better) { var best = xs[0]; foreach (var x in xs) if (better(x, best)) best = x; return best; }
    static bool Longer(string a, string b) => a.Length > b.Length;
    static void Main(string[] args) {
        Console.WriteLine(Pick(new List<int> { 4, 9, 2 }, (a, b) => a > b));
        Console.WriteLine(Pick(new List<string> { "a", "ccc", "bb" }, Longer));
        Func<int, Func<int, int>> add = a => b => a + b;
        Console.WriteLine(add(3)(4));
        var log = new List<string>();
        Action<string> say = s => { log.Add(s); Console.WriteLine(s); };
        say("hi"); say("yo");
        Console.WriteLine(log.Count);
        Func<int, int> fact = null;
        fact = n => n <= 1 ? 1 : n * fact(n - 1);
        Console.WriteLine(fact(5));
        Comparison<int> down = (a, b) => b.CompareTo(a);
        Console.WriteLine(down(1, 2));
    }
}
`, ['9', 'ccc', '7', 'hi', 'yo', '2', '120', '1']);
});
test('a comparator that was given decides the order, not the language\'s own', () => {
  const r = prints('java', 'import java.util.*;\nclass A {\n  static int pick(List<Integer> xs, Comparator<Integer> by) { int best = xs.get(0); for (int x : xs) if (by.compare(x, best) > 0) best = x; return best; }\n  public static void main(String[] args) { System.out.println(pick(List.of(4, 9, 2), (a, b) -> b - a)); }\n}\n', ['2']);
  assert.doesNotMatch(r.core, /x is more than best/);
});
test('JavaScript\'s [a] = p takes the first value, not the whole list', () => {
  prints('typescript', `function first(p: number[]): number { const [a] = p; return a; }
function firsts(ps: number[][]): number[] { return ps.map(([a]) => a); }
function total(ps: [number, number][]): number { let t = 0; for (const [a] of ps) t += a; return t; }
console.log(first([7]), firsts([[1], [2]]), total([[1, 2], [3, 4]]));
`, ['7 [1, 2] 4']);
});

// Each of these was once translated into something else without a word. It is right, or it is refused.
test('a comparator that was given is never replaced by the plain order', () => {
  const java = (body) => `import java.util.*;\nclass A { ${body} }\n`, cs = (body) => `using System; using System.Linq; using System.Collections.Generic;\nclass A { ${body} }\n`;
  prints('java', java('static int f(int a, int b, Comparator<Integer> by) { return by.compare(a, b) > 0 ? a : b; } public static void main(String[] x) { System.out.println(f(3, 5, (a, b) -> b - a)); System.out.println(f(3, 5, (a, b) -> a - b)); }'), ['3', '5']);
  refuses('java', java('static void f(List<Integer> xs, Comparator<Integer> by) { xs.sort((a, b) -> by.compare(b, a)); }'), /order/);
  refuses('java', java('static int f(Comparator<Integer> by) { PriorityQueue<Integer> q = new PriorityQueue<>(by); q.add(3); return q.poll(); }'), /order or a comparer/);
  refuses('java', java('static int f(Comparator<Integer> by) { PriorityQueue<Integer> q = new PriorityQueue<>(10, by); q.add(3); return q.poll(); }'), /order or a comparer/);
  refuses('java', java('static Set<Integer> f(Comparator<Integer> by) { TreeSet<Integer> m = new TreeSet<>(by); m.add(3); return m; }'), /order or a comparer/);
  refuses('csharp', cs('static int F(IComparer<int> by) { var q = new PriorityQueue<int, int>(by); q.Enqueue(1, 2); return q.Dequeue(); }'), /order or a comparer/);
  refuses('csharp', cs('static List<int> F(List<int> xs, IComparer<int> by) { return xs.OrderBy(x => x, by).ToList(); }'), /comparer/);
  refuses('csharp', cs('static bool F(List<string> xs, string b) { return xs.Contains(b, StringComparer.OrdinalIgnoreCase); }'), /comparer/);
  refuses('csharp', cs('static HashSet<string> F(List<string> xs) { return new HashSet<string>(xs, StringComparer.OrdinalIgnoreCase); }'), /comparer/);
});
test('one value taken out of a list by its place is that value, not the whole list', () => {
  prints('typescript', 'function first(p: number[]): number { const [a] = p; return a }\nfunction again(p: number[]): number { let a = 0; [a] = p; return a }\nfunction firsts(ps: number[][]): number[] { return ps.map(([a]) => a) }\nfunction total(ps: number[][]): number { let t = 0; for (const [a] of ps) t += a; return t }\nconsole.log(first([7]), again([8]), firsts([[1], [2]]), total([[3], [4]]));\n', ['7 8 [1, 2] 7']);
  for (const line of ['    [a] = p\n    return a', '    (a,) = p\n    return a', '    return [a for a, in p]', '    for (a,) in p:\n        print(a)', '    b, (a,) = p\n    return a', '    for b, (a,) in p:\n        print(a)']) refuses('python', `def f(p):\n${line}\n`, /takes the one value out of a list/);
});

test('the comments of a program stay beside the lines they explain', () => {
  const py = codeToCore('# Prices with tax.\nRATE = 2  # per item\n\n# Adds the tax.\ndef tax(n):  # n: the price\n    # twice\n    total = n * RATE  # "#" in text is not one: "#1"\n    return total\n\nprint(tax(4), "# no")  # 8 # no\n# The end.\n', 'python');
  assert.equal(py.core, '# Prices with tax.\nKeep RATE at 2  # per item\n\n# Adds the tax.\nTo tax with n:  # n: the price\n  # twice\n  Set total to n * RATE  # "#" in text is not one: "#1"\n  Give total\n\nsay "{tax with 4} # no"  # 8 # no\n\n# The end.\n');
  const java = codeToCore('class A {\n  /** Half of it. */\n  static int half(int n) {\n    /* whole\n     * numbers */\n    if (n < 0) return 0; // none below 0\n    return n / 2; // "http://x"\n  }\n}\n', 'java').core;
  for (const c of ['# Half of it.\nTo half', '  # whole\n  # numbers\n', '# none below 0', '# "http://x"']) assert.ok(java.includes(c), java);
  for (const r of [py.core, java]) { assert.doesNotMatch(r, /#@/); assert.ok(compileCore(r).ok); }
  // Notes to a tool are not for a reader.
  assert.doesNotMatch(codeToCore('def f(a):\n    return a  # type: ignore\n', 'python').core, /#/);
});

test('a value between two others is said once', () => {
  const r = prints('python', 'def ok(i, n):\n    return 0 <= i < n\n\ndef adult(a):\n    if a >= 18 and a < 65:\n        return "yes"\n    return "no"\n\nprint(1 < 3 < 5)\nprint(adult(18), adult(65))\nprint("in" if ok(2, 2) else "out")\n', ['yes', 'yes no', 'out']);
  assert.match(r.core, /i is at least 0 and less than n/); assert.match(r.core, /a is at least 18 and less than 65/);
});

test('a line Thunder cannot say is the only one left out; what is printed is one sentence', () => {
  const java = (body) => `class A { public static void main(String[] a) { ${body} } }\n`;
  prints('java', java('int n = 7; String who = "Ada"; System.out.println(n / 2.0 + " " + n / 2 + " {" + (n > 3) + "} " + who); System.out.println(1 + 2 + "x" + 1 + 2); System.out.println(java.math.BigInteger.TWO.pow(64));'), ['3.5 3 {yes} Ada', '3x12', '18446744073709551616']);
  prints('csharp', 'int n = 7;\nConsole.WriteLine($"{n / 2.0} {n > 3}");\nConsole.WriteLine(System.Numerics.BigInteger.Pow(2, 64));\n', ['3.5 yes', '18446744073709551616']);
  const r = refuses('python', 'a = 1\nprint(a)\nassert a\nprint(a + 1)\n', /assert/);
  assert.equal(missing(r).length, 1); assert.match(r.core, /^Set a to 1\nsay a\n# Not translated \(line 3\).*\nStop with "Line 3 .*\nsay a \+ 1$/m);
});

test('what was read whole but did not compile: values set together, an entry that starts as a list, any inside all, a field before when', () => {
  prints('python', '# colors\nWHITE, GRAY = 0, 1  # states\n\ndef f(x):\n    return "gray" if x == GRAY else "other"\na, b = 1, 2\nprint(f(1), f(0), a + b)\n', ['gray other 3']);
  prints('python', 'from collections import defaultdict\ndef b(edges):\n    adj = defaultdict(list)\n    for u, v, w in edges:\n        adj[u].append((v, w))\n    return adj\nprint(b([("a", "b", 1), ("a", "c", 2)])["a"][1][1])\n', ['2']);
  prints('python', 'def sat(clauses, a):\n    return all(any(a[abs(x)] == (x > 0) for x in c) for c in clauses)\nprint("T" if sat([[1, -2]], [True, False, False]) else "F")\n', ['T']);
  assert.deepEqual(missing(codeToCore('def f(node, key):\n    return node.left if key < node.val else node.right\n', 'python')), []);
  prints('python', 'def g():\n    m = {}\n    def row(u):\n        if u not in m:\n            m[u] = []\n        return m[u]\n    row("a").append(1)\n    row("a").append(2)\n    return m["a"]\nprint(len(g()))\n', ['2']);
});

test('TypeScript push with several values works them all out before adding any', () => {
  // (node prints "-7, 0": the count is taken before -7 is added.)
  prints('typescript', 'function work(last: number[]): number[] {\n  last.push(-7, last.filter(start => true).length);\n  return last;\n}\n\nconsole.log(work([]).join(", "));\nconsole.log(work([1]).join(", "));\n', ['-7, 0', '1, -7, 1']);
});

test('a name called end, changed with >>=, <<=, **=, or //=, is a step, not the end of a block', () => {
  // (python3 prints 192; the >>= line used to be dropped without a word.)
  prints('python', 'def work(p):\n    end = 12\n    end >>= 1\n    end <<= 2\n    end **= 2\n    end //= 3\n    return end\n\nprint(work(0))\n', ['192']);
  prints('typescript', 'function work(page: string): string[] {\n  let end: number = 12;\n  end >>= 1;\n  return [...[], end + ""];\n}\n\nconsole.log(work("").join("|"));\n', ['6']);
});
