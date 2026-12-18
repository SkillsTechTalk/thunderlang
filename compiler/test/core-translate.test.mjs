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
  refuses('typescript', 'function run(f: (n: number) => number, n: number): number { return f(n) }\n', /function/);
});

// Each of these was once translated into something else without a word. It is right, or it is refused.
test('a comparator that was given is never replaced by the plain order', () => {
  const java = (body) => `import java.util.*;\nclass A { ${body} }\n`, cs = (body) => `using System; using System.Linq; using System.Collections.Generic;\nclass A { ${body} }\n`;
  refuses('java', java('static int f(int a, int b, Comparator<Integer> by) { return by.compare(a, b) > 0 ? a : b; }'), /compare\(\)/);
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
