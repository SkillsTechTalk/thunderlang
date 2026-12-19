// Any language → Thunder Core (core/from-code.mjs): what is printed, what is refused, and the measured round trip
// (the original run in its own language next to its Core run as Python) over test/fixtures/to-core/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { codeToCore, coreLanguageForFile } from '../src/core/from-code.mjs';
import { pythonToCore } from '../src/core/from-python.mjs';
import { compileCore } from '../src/core/index.mjs';
import { checkLanguage, summarize } from '../scripts/core-any-language.mjs';

const fn = (r, name) => r.functions.find((f) => f.name === name);
const java = (body) => `public class T {\n${body}\n}\n`;

test('Python goes through pythonToCore unchanged', () => {
  const src = 'def total(a, b):\n    return a + b\n';
  const r = codeToCore(src, 'python');
  assert.equal(r.core, pythonToCore(src).core);
  assert.equal(r.language, 'python');
});

test('languages by file extension', () => {
  assert.equal(coreLanguageForFile('A.java'), 'java');
  assert.equal(coreLanguageForFile('a.ts'), 'typescript');
  assert.equal(coreLanguageForFile('a.mjs'), 'javascript');
  assert.equal(coreLanguageForFile('A.cs'), 'csharp');
  assert.equal(coreLanguageForFile('a.go'), 'go');
  assert.equal(coreLanguageForFile('a.rb'), 'ruby');
  assert.equal(coreLanguageForFile('a.kt'), null);
  assert.throws(() => codeToCore('x', 'cobol'), /not cobol/);
});

test('Java: whole-number division is said in Core words, never as exact division, for every sign', () => {
  const r = codeToCore(java('  public static int half(int n) {\n    return n / 2;\n  }\n  public static int per(int a, int b) {\n    return a / b;\n  }'), 'java');
  assert.match(r.core, /To half with n as whole number:\n  Give n \/ 2 without the remainder\n/);
  // Only the smallest int divided by -1 does not fit, so a divisor that may be -1 keeps the overflow check.
  assert.match(r.core, /Stop with "Line 6 \(Java\): too big for an int" when a_ \/ b without the remainder is not between smallest int and largest int\n  Give a_ \/ b without the remainder/);
  assert.equal(fn(r, 'half').exact, true);
  assert.ok(compileCore(r.core).ok);
});

test('JavaScript Math.trunc(a / b) and Math.floor(a / b), and Rust whole-number /, are Core\'s whole-number divisions', () => {
  const js = codeToCore('function per(a, b) {\n  return Math.trunc(a / b);\n}\nfunction down(a, b) {\n  return Math.floor(a / b);\n}\n', 'javascript');
  assert.match(js.core, /Give a_ \/ b without the remainder/);
  assert.match(js.core, /Give a_ \/ b rounded down/);
  assert.match(fn(js, 'per').assumptions.map((a) => a.says).join(' | '), /whole numbers/);
  assert.ok(compileCore(js.core).ok);
  const rs = codeToCore('fn half(a: i64) -> i64 {\n    a / 2\n}\n', 'rust');
  assert.match(rs.core, /To half with a_ as whole number:\n  Give a_ \/ 2 without the remainder\n/);
});

test('Java: decimals divide exactly; == on Strings is refused (it compares objects)', () => {
  const r = codeToCore(java('  public static double avg(double a, double b) {\n    return (a + b) / 2;\n  }\n  public static boolean same(String a, String b) {\n    return a == b;\n  }\n  public static boolean eq(String a, String b) {\n    return a.equals(b);\n  }'), 'java');
  assert.match(r.core, /Give \(a_ \+ b\) \/ 2/);
  assert.equal(fn(r, 'same').exact, false);
  assert.match(fn(r, 'same').notTranslated[0].why, /same object/);
  assert.match(r.core, /Give a_ is b/);
});

test('Java: a method that is not static, positions from 0, text joined with +, overflow checked', () => {
  const r = codeToCore(java('  int balance;\n  public int get() {\n    return balance;\n  }\n  public static int first(int[] xs, int i) {\n    return xs[i];\n  }\n  public static String label(int n) {\n    return "n=" + n;\n  }\n  public static int times(int a, int b) {\n    return a * b;\n  }'), 'java');
  // A method reads the object's field: the object is its first input, the field is the object's.
  assert.equal(fn(r, 'T.get').exact, true);
  assert.match(r.core, /A T has:\n  balance is whole number/);
  assert.match(r.core, /To T get with t as T:\n  Give t's balance/);
  assert.match(r.core, /Give xs at \(i \+ 1\)/);
  assert.match(r.core, /Give "n=\{n\}"/);
  // a * b on ints: a check in front stops where Java would wrap around.
  assert.match(r.core, /To times_ with a_ as whole number and b as whole number:\n  Stop with "Line 13 \(Java\): too big for an int" when a_ \* b is not between smallest int and largest int/);
  assert.equal(fn(r, 'times').exact, true);
});

test('Java: printing a double or a boolean is written as an assumption (Java prints 2.0 and true; Core prints 2 and yes)', () => {
  const r = codeToCore(java('  public static void show(double d, boolean b, int n) {\n    System.out.println(n);\n    System.out.println(d);\n    System.out.println(b);\n  }'), 'java');
  assert.equal(fn(r, 'show').exact, true);
  assert.match(fn(r, 'show').assumptions.map((a) => a.says).join(' | '), /printed is written Thunder's way/);
  assert.match(r.core, /say n\n  say d\n  say b/);
});

test('JavaScript: == is refused; === null and % say what they take for granted; % keeps the sign of what is divided', () => {
  const r = codeToCore('function a(x, y) { return x == y; }\nfunction b(x) {\n  if (x === null) {\n    return 1;\n  }\n  return 2;\n}\nfunction c(x, y) {\n  return x % y;\n}\nfunction d(x, y) {\n  if (y !== 0 && x % y === 1) {\n    return true;\n  }\n  return false;\n}\n', 'javascript');
  assert.equal(fn(r, 'a').exact, false);
  // JavaScript has null and undefined; Core has one empty value, and the reading says so.
  assert.equal(fn(r, 'b').exact, true);
  assert.match(fn(r, 'b').assumptions[0].says, /never undefined/);
  // -7 % 2 is -1 in JavaScript, and so is "the remainder of -7 / 2" (mod would give 1).
  assert.match(r.core, /Give the remainder of x \/ y\n/);
  assert.match(fn(r, 'c').assumptions.map((a) => a.says).join(' | '), /x is a whole number/);
  assert.match(r.core, /Give true when y is not 0 and \(the remainder of x \/ y\) is 1/);
});

test('Go: a value receiver that only reads is a function of the struct; several results and range with a position are refused', () => {
  const r = codeToCore('package p\n\ntype Box struct{ n int }\n\nfunc (b Box) Get() int {\n\treturn b.n\n}\n\nfunc Div(a int, b int) (int, error) {\n\treturn a / b, nil\n}\n\nfunc Sum(xs []int) int {\n\tt := 0\n\tfor i, x := range xs {\n\t\tt += x * i\n\t}\n\treturn t\n}\n', 'go');
  assert.equal(fn(r, 'Box.Get').exact, true);
  assert.match(r.core, /To Box Get with box as Box:\n  Give box's n/);
  assert.match(fn(r, 'Div').notTranslated[0].why, /several values/);
  assert.match(fn(r, 'Sum').notTranslated[0].why, /position/);
  assert.ok(compileCore(r.core).ok);
});

test('C#: interpolated text is joined text; == on strings is value equality', () => {
  const r = codeToCore('public static class P {\n  public static bool Same(string a, string b) {\n    return a == b;\n  }\n  public static void Show(string n) {\n    Console.WriteLine($"hi {n}");\n  }\n}\n', 'csharp');
  assert.equal(fn(r, 'Same').exact, true);
  assert.equal(fn(r, 'Show').exact, true);
  assert.match(r.core, /say "hi \{n\}"/);
});

test('Rust: tail expressions give the value; println! with {} becomes text with holes; {:.2} is refused', () => {
  const r = codeToCore('pub fn g(score: i32) -> &\'static str {\n    if score >= 90 {\n        "A"\n    } else {\n        "B"\n    }\n}\n\npub fn show(n: i64, x: f64) {\n    println!("n = {}", n);\n    println!("{:.2}", x);\n}\n\npub fn get(v: Option<i64>) -> Option<i64> {\n    v\n}\n', 'rust');
  assert.match(r.core, /Give "A" when score is at least 90\n\s+Give "B"/);
  assert.match(r.core, /say "n = \{n\}"/);
  assert.match(fn(r, 'show').notTranslated[0].why, /\{:\.2\}/);
  assert.match(fn(r, 'get').notTranslated[0].why, /Option/);
});

test('a name made inside a block that hides an outer one gets a name of its own in JavaScript and is refused in Go; loops may reuse i', () => {
  const js = codeToCore('function a(xs) {\n  let total = 0;\n  for (const x of xs) {\n    let total = x;\n  }\n  return total;\n}\nfunction b(xs) {\n  let n = 0;\n  for (let i = 0; i < xs.length; i++) {\n    n += 1;\n  }\n  for (let i = 0; i < xs.length; i++) {\n    n += 1;\n  }\n  return n;\n}\n', 'javascript');
  assert.equal(fn(js, 'a').exact, true);
  assert.match(js.core, /Set total2 to x\n  Give total\n/);
  assert.equal(fn(js, 'b').exact, true);
  const go = codeToCore('package p\n\nfunc F(x int) int {\n\tif x > 0 {\n\t\tx := 5\n\t\t_ = x\n\t}\n\treturn x\n}\n', 'go');
  assert.match(fn(go, 'F').notTranslated[0].why, /hiding the x outside it/);
});

test('Java == on two boxed Integers is refused; on a boxed and a plain int it compares numbers', () => {
  const r = codeToCore('import java.util.List;\npublic class B {\n  public static boolean f(List<Integer> xs) {\n    return xs.get(0) == xs.get(1);\n  }\n  public static boolean g(List<Integer> xs, int n) {\n    return xs.get(0) == n;\n  }\n}\n', 'java');
  assert.match(fn(r, 'f').notTranslated[0].why, /boxed/);
  assert.equal(fn(r, 'g').exact, true);
});

test('JavaScript === on a list is refused; on values of unknown kind it is written down as an assumption', () => {
  const r = codeToCore('function f(p) {\n  const xs = [1];\n  return xs === p;\n}\nfunction g(p, q) {\n  return p === q;\n}\n', 'javascript');
  assert.match(fn(r, 'f').notTranslated[0].why, /same one/);
  assert.match(fn(r, 'g').assumptions[0].says, /numbers, text, or yes\/no/);
});

test('overflow that cannot be checked in front of the line (a call in it) is written down as an assumption', () => {
  const r = codeToCore(java('  public static int one() {\n    return 1;\n  }\n  public static int f(int a) {\n    return a + one();\n  }'), 'java');
  assert.equal(fn(r, 'f').exact, true);
  assert.match(fn(r, 'f').assumptions[0].says, /stays within -2147483648 to 2147483647/);
  assert.match(r.core, /# assumes: whole-number arithmetic stays within/);
});

test('Ruby: the last line is what a method gives back; / is refused unless both sides are whole numbers; % is mod', () => {
  const r = codeToCore('def a(x)\n  y = x + 1\nend\n\ndef b(n)\n  n / 2\nend\n\ndef c(n)\n  n % 3\nend\n\ndef d\n  x = 7\n  x / 2\nend\n\nclass K\n  def e\n    1\n  end\nend\n', 'ruby');
  assert.match(r.core, /To a_ with x:\n(?:  #.*\n)*  Set y to x \+ 1\n  Give y/);
  assert.match(fn(r, 'b').notTranslated[0].why, /rounds down for whole numbers/);
  assert.match(r.core, /Give n mod 3/);
  assert.match(r.core, /Give x \/ 2 rounded down/);
  assert.match(fn(r, 'e').notTranslated[0].why, /inside a class/);
});

test('Swift: \\(…) in text is read as holes, also when joined with +; for-in loops over ranges and lists', () => {
  const r = codeToCore('func label(name: String, count: Int) -> String {\n    return name + " x\\(count)"\n}\n\nfunc total(_ xs: [Int]) -> Int {\n    var t = 0\n    for i in 0..<xs.count {\n        t += xs[i]\n    }\n    return t\n}\n', 'swift');
  assert.match(r.core, /Give "\{name\} x\{count\}"/);
  assert.match(r.core, /For each i from 0 to \(the count of xs\) - 1:/);
  assert.equal(fn(r, 'total').exact, true);
});

test('C#: a method written with => is read when its body was read whole; a switch body is refused', () => {
  const r = codeToCore('public static class A\n{\n    public static bool Big(int x) => x > 10;\n\n    public static int Sign(int x) => x switch\n    {\n        > 0 => 1,\n        _ => 0,\n    };\n}\n', 'csharp');
  assert.equal(fn(r, 'Big').exact, true);
  assert.match(r.core, /Give x is more than 10/);
  assert.equal(fn(r, 'Sign').exact, false);
});

test('a callback written inside a function is not printed as a function of its own, so the file still compiles', () => {
  const r = codeToCore('export function twice(n) {\n  return n * 2;\n}\n\nexport function later(xs) {\n  return xs.map((x) => {\n    return x + 1;\n  });\n}\n', 'javascript');
  assert.ok(!r.functions.some((f) => /›|callback/.test(f.name)));
  assert.equal(fn(r, 'twice').exact, true);
  assert.doesNotMatch(r.core, /could not print this file/);
});

test('switch: Go, Java, and C# cases become When / Otherwise when; a case that could run on into the next is refused', () => {
  const go = codeToCore('package main\n\nfunc Label(n int) string {\n\tswitch n {\n\tcase 1:\n\t\treturn "one"\n\tcase 2, 3:\n\t\treturn "few"\n\tdefault:\n\t\treturn "many"\n\t}\n}\n', 'go');
  assert.match(go.core, /Give "one" when n is 1\n  Give "few" when n is 2 or n is 3\n  Give "many"/);
  const java = codeToCore('public class S {\n    public static int f(int n) {\n        int r = 0;\n        switch (n) {\n            case 1:\n                r = 10;\n            case 2:\n                r = r + 1;\n                break;\n        }\n        return r;\n    }\n}\n', 'java');
  assert.equal(fn(java, 'f').exact, false);
  assert.match(fn(java, 'f').notTranslated[0].why, /goes on into the next/);
  const text = codeToCore('public class S {\n    public static int t(String s) {\n        switch (s) {\n            case "a":\n                return 1;\n            default:\n                return 0;\n        }\n    }\n}\n', 'java');
  assert.equal(fn(text, 't').exact, true);
  assert.ok(fn(text, 't').assumptions.some((a) => /not null/.test(a.says)));
});

test('methods: the class becomes a record and each method a function that receives it; a set the caller would not see is refused', () => {
  const j = codeToCore('public class Account {\n    private int balance;\n\n    public boolean ok(int n) {\n        return n <= balance;\n    }\n\n    public int take(int n) {\n        if (!ok(n)) {\n            throw new IllegalStateException("no");\n        }\n        balance -= n;\n        return balance;\n    }\n}\n', 'java');
  assert.match(j.core, /An Account has:\n  balance is whole number/);
  assert.match(j.core, /To Account take with account as Account and n as whole number:/);
  assert.match(j.core, /Set account's balance to account's balance - n/);
  // Account is not final, so this.ok() could be replaced by a subclass: written as an assumption.
  assert.ok(fn(j, 'Account.take').assumptions.some((a) => /subclass/.test(a.says)));
  const g = codeToCore('package p\n\ntype Box struct {\n\tN int\n}\n\nfunc (b Box) Grow() {\n\tb.N = b.N + 1\n}\n\nfunc (b *Box) Bump() {\n\tb.N = b.N + 1\n}\n', 'go');
  assert.match(fn(g, 'Box.Grow').notTranslated[0].why, /copy of the Box/);
  assert.equal(fn(g, 'Box.Bump').exact, true);
  const r = codeToCore('pub struct Box {\n    pub n: i64,\n}\n\nimpl Box {\n    pub fn peek(&self) -> i64 {\n        self.n\n    }\n}\n', 'rust');
  assert.equal(fn(r, 'Box.peek').exact, true);
  const js = codeToCore('export class Cart {\n  constructor() {\n    this.items = [];\n  }\n  size() {\n    return this.items.length;\n  }\n  peek() {\n    return this.other;\n  }\n}\n', 'javascript');
  assert.equal(fn(js, 'Cart.size').exact, true);
  assert.match(fn(js, 'Cart.peek').notTranslated[0].why, /not a field written in Cart/);
});

test('lists with a small function: where, from, count, any, all, and first, only when the reading is exact', () => {
  const js = codeToCore('export function f(items, limit) {\n  return items.filter((x) => x.price > limit).map((x) => x.name);\n}\nexport function g(items, price) {\n  return items.filter((x) => x.price > price);\n}\nexport function h(xs) {\n  return xs.filter((x) => x > 0);\n}\nexport function k(items, wanted) {\n  const found = items.find((x) => x.name === wanted);\n  return found;\n}\n', 'javascript');
  assert.match(js.core, /Give name from \(items where price is more than limit\)/);
  assert.equal(fn(js, 'f').exact, true);
  // A field with the name of an input would be read as the input inside where: the input is renamed in Core.
  assert.match(js.core, /To g with items and wanted price:\n(?:  #.*\n)*  Give items where price is more than wanted price/);
  assert.equal(fn(js, 'g').exact, true);
  // The item itself, where Core does not know what the items are.
  assert.equal(fn(js, 'h').exact, false);
  // find gives undefined when nothing matches: a check stops there.
  assert.match(js.core, /Stop with .+ when \(items where name is wanted\) is empty\n/);
  const cs = codeToCore('using System.Linq;\npublic class Order\n{\n    public decimal Price { get; set; }\n    public decimal Total => Price * 2;\n}\npublic static class P\n{\n    public static int A(List<Order> orders, decimal least)\n    {\n        return orders.Count(o => o.Price > least);\n    }\n    public static IEnumerable<Order> B(List<Order> orders)\n    {\n        return orders.Where(o => o.Price > 1);\n    }\n    public static int C(List<Order> orders)\n    {\n        return orders.Count(o => o.Total > 1);\n    }\n    public static List<int> D(List<int> xs)\n    {\n        return xs.Where(x => x > 0).ToList();\n    }\n}\n', 'csharp');
  assert.match(cs.core, /Give the count of \(orders where price is more than least\)/);
  // A query given back unworked would see later changes to the list: the reading says so.
  assert.match(fn(cs, 'B').assumptions.map((a) => a.says).join(' | '), /worked out once/);
  // A property worked out when read is a call, not a stored field.
  assert.match(cs.core, /where \(Order total with o\) is more than 1/);
  assert.match(cs.core, /Give xs where it is more than 0/);
  const sum = codeToCore('export function t(items) {\n  return items.reduce((s, x) => s + x.price, 0);\n}\nexport function u(items) {\n  return items.reduce((s, x) => s * x.price, 1);\n}\n', 'javascript');
  assert.match(sum.core, /Give the sum of \(price from items\)/);
  assert.equal(fn(sum, 'u').exact, true);
  assert.match(sum.core, /For each x in items:\n    Set s to s \* x's price/);
  // A name that is not a value of the file would be read as each item's field inside where.
  const imp = codeToCore('import { limit } from "./c.js";\nexport function f(items) {\n  return items.filter((x) => x.price > limit);\n}\n', 'javascript');
  assert.match(fn(imp, 'f').notTranslated[0].why, /limit, which is not a name Thunder knows here/);
  const java = codeToCore('class Item {\n  int qty;\n}\npublic class S {\n  static long a(List<Item> items) {\n    return items.stream().filter(i -> i.qty > 0).count();\n  }\n  static boolean b(List<Integer> xs, Integer n) {\n    return xs.stream().anyMatch(x -> x == n);\n  }\n}\n', 'java');
  assert.match(java.core, /Give the count of \(items where qty is more than 0\)/);
  // == on two Integers compares objects in Java.
  assert.equal(fn(java, 'b').exact, false);
});

test('Rust: match on fixed values becomes When / Otherwise when; methods in impl Trait for Type are read', () => {
  const r = codeToCore('pub fn g(n: i32) -> i32 {\n    match n {\n        1 | 2 => 10,\n        3..=5 => 20,\n        _ => 0,\n    }\n}\npub fn h(n: i32) -> i32 {\n    match n {\n        x if x > 1 => 1,\n        _ => 0,\n    }\n}\npub fn k(n: i32) -> i32 {\n    match n {\n        _ => 1,\n        2 => 0,\n    }\n}\npub struct Sq {\n    pub s: i64,\n}\nimpl Shape for Sq {\n    fn side(&self) -> i64 {\n        self.s\n    }\n}\n', 'rust');
  assert.match(r.core, /Give 10 when n is 1 or n is 2\n  Give 20 when n is at least 3 and n is at most 5\n  Give 0\n/);
  assert.match(fn(r, 'h').notTranslated[0].why, /guard/);
  assert.match(fn(r, 'k').notTranslated[0].why, /not the last arm/);
  assert.equal(fn(r, 'Sq.side').exact, true);
});

test('null and empty checks: C# IsNullOrEmpty, Rust is_none and is_some', () => {
  const cs = codeToCore('public static class C\n{\n    public static bool M(string s)\n    {\n        return string.IsNullOrEmpty(s);\n    }\n    public static bool N(int x)\n    {\n        return string.IsNullOrEmpty(x);\n    }\n}\n', 'csharp');
  assert.match(cs.core, /Give \(s is nothing or s is empty\)/);
  assert.equal(fn(cs, 'N').exact, false);
  const r = codeToCore('pub fn f(n: Option<i32>) -> bool {\n    n.is_none()\n}\npub fn g(n: i32) -> bool {\n    n.is_none()\n}\n', 'rust');
  assert.match(r.core, /Give n is nothing/);
  assert.match(fn(r, 'g').notTranslated[0].why, /cannot tell is an Option/);
});

test('Go: append to a slice made in the function is Add; the caller slice or a shared one is refused', () => {
  const g = codeToCore('package p\n\nfunc A(n int) []int {\n\tvar out []int\n\tout = append(out, n)\n\treturn out\n}\n\nfunc B(xs []int) []int {\n\txs = append(xs, 1)\n\treturn xs\n}\n\nfunc C() []int {\n\tout := []int{}\n\tkeep := out\n\tout = append(out, 1)\n\treturn keep\n}\n', 'go');
  assert.match(g.core, /Set out to an empty list\n  Add n to out/);
  assert.match(fn(g, 'B').notTranslated[0].why, /not made in this function/);
  assert.match(fn(g, 'C').notTranslated[0].why, /also held by another name/);
});

test('C#: properties written with => are functions; one read by name inside the class is a call', () => {
  const cs = codeToCore('public static class N\n{\n    public static string Home => "Home";\n}\npublic class L\n{\n    public decimal Price { get; set; }\n    public decimal Twice => Price * 2;\n    public bool Big => Twice > 50;\n}\n', 'csharp');
  assert.match(cs.core, /To Home:\n  Give "Home"/);
  assert.match(cs.core, /Give \(L Twice with l\) is more than 50/);
  assert.equal(fn(cs, 'L.Big').exact, true);
});

test('Swift: a change to a copied array is refused (arrays are values there, shared in Core)', () => {
  const r = codeToCore('func g(_ xs: [Int]) -> Int {\n    var ys = xs\n    ys[0] = 9\n    return xs[0]\n}\n\nfunc h(_ n: Int) -> Int {\n    var ys = [0]\n    ys[0] = n\n    return ys[0]\n}\n', 'swift');
  assert.match(fn(r, 'g').notTranslated[0].why, /a copy/);
  assert.equal(fn(r, 'h').exact, true);
});

test('Swift: methods of a struct or class; a struct method changes its object only when mutating', () => {
  const r = codeToCore('struct Box {\n    var n: Int\n\n    func peek() -> Int {\n        return n\n    }\n\n    mutating func bump() {\n        n += 1\n    }\n\n    mutating func keep() -> Int {\n        let old = self\n        n = 0\n        return old.n\n    }\n}\n', 'swift');
  assert.match(r.core, /A Box has:\n  n is whole number/);
  assert.equal(fn(r, 'Box.peek').exact, true);
  assert.equal(fn(r, 'Box.bump').exact, true);
  assert.match(fn(r, 'Box.keep').notTranslated[0].why, /copy/);
});

test('found in review: overloads, hand-written record accessors, Go range and reassign, Swift copies before a call', () => {
  // A field named like an overloaded function: the functions get other names, so where still means the field.
  const ov = codeToCore('public class P\n{\n    public int Price;\n}\npublic static class T\n{\n    public static int Price() => 100;\n    public static int Price(int a) => a;\n    public static int Over(List<P> ps, int limit) => ps.Count(p => p.Price > limit);\n}\n', 'csharp');
  assert.equal(fn(ov, 'Over').exact, true);
  assert.match(ov.core, /To price function:/);
  assert.match(ov.core, /Give the count of \(ps where price is more than limit\)/);
  // A Java record whose accessor is written again is called, not read as its stored field.
  const rec = codeToCore('record P(int price) { public int price() { return price * 2; } }\nclass T {\n  static int total(List<P> ps) {\n    return ps.stream().mapToInt(p -> p.price()).sum();\n  }\n}\n', 'java');
  assert.match(rec.core, /Give self's price \* 2/);
  assert.match(rec.core, /Give the sum of \(\(P_price_2 with p2\) for each p2 in ps\)/);
  // Go: append inside a range over the same slice, and a slice given another slice, are refused.
  const go = codeToCore('package p\n\nfunc Dup(in []int) []int {\n\txs := []int{}\n\tfor _, v := range in {\n\t\txs = append(xs, v)\n\t}\n\tfor _, v := range xs {\n\t\txs = append(xs, v)\n\t}\n\treturn xs\n}\n\nfunc F(in []int) []int {\n\txs := []int{}\n\txs = in\n\txs = append(xs, 9)\n\treturn in\n}\n', 'go');
  assert.match(fn(go, 'Dup').notTranslated[0].why, /range reads it once/);
  assert.equal(fn(go, 'F').exact, false);
  // Swift: a copy of self, then a call to a method that changes self.
  const sw = codeToCore('struct Wallet {\n    var cash: Int\n\n    mutating func spend(_ n: Int) -> Int {\n        cash -= n\n        return cash\n    }\n\n    mutating func check() -> Int {\n        let before = self\n        let _ = spend(3)\n        return before.cash\n    }\n}\n', 'swift');
  assert.equal(fn(sw, 'Wallet.check').exact, false);
  // C# decimal: its limit is written as an assumption.
  const dec = codeToCore('public static class T\n{\n    public static decimal Add(decimal a, decimal b) => a + b;\n}\n', 'csharp');
  assert.match(dec.core, /assumes: decimal answers stay within/);
});

// ── the measured round trip ──
const has = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8' }).status === 0;
if (!process.env.THUNDER_JAVA_HOME && !has('javac', ['-version']) && existsSync('/opt/homebrew/opt/openjdk@17/bin/javac')) process.env.THUNDER_JAVA_HOME = '/opt/homebrew/opt/openjdk@17';
const TOOLS = { swift: () => has('swiftc', ['--version']), ruby: () => has('ruby', ['--version']), rust: () => has('rustc', ['--version']), java: () => has(process.env.THUNDER_JAVA_HOME ? `${process.env.THUNDER_JAVA_HOME}/bin/javac` : 'javac', ['-version']), javascript: () => true, typescript: () => true, go: () => has('go', ['version']), csharp: () => has('dotnet', ['--version']) };
// Known differences, each under an assumption Thunder writes down in the Core and does not check: Swift compares
// and counts text as people see letters, so é written as e + ´ equals é and is one letter there; Core counts characters.
const KNOWN = new Set([
  `adversarial.swift same(${JSON.stringify(['e\u0301', '\u00e9'])})`,
  `adversarial.swift letters(${JSON.stringify(['e\u0301'])})`,
]);

for (const lang of Object.keys(TOOLS)) {
  test(`round trip, ${lang}: the original and its Core give the same value, printing, and errors`, { skip: !TOOLS[lang]() && `${lang} toolchain not found`, timeout: 600000 }, () => {
    const results = checkLanguage(lang);
    const s = summarize(results);
    assert.deepEqual(s.notRun, []);
    assert.ok(s.cases >= 10, `${lang}: only ${s.cases} cases ran`);
    const unexpected = s.differ.filter((d) => !KNOWN.has(d.split(':')[0]));
    assert.deepEqual(unexpected, [], `${lang}: different results`);
    // The second target: the same Core compiled to TypeScript gives the same answers too.
    assert.deepEqual(s.ts.errors, []);
    assert.deepEqual(s.ts.differ.filter((d) => !KNOWN.has(d.split(':')[0])), [], `${lang}: different results from the Core as TypeScript`);
    // Every function printed is valid Core.
    for (const r of results) assert.ok(compileCore(r.printed.core).ok, `${r.file} does not compile as Core`);
  });
}
