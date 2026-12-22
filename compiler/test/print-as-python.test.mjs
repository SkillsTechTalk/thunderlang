// print(x) where Python and Thunder write the value differently: True and yes, 2.0 and 2, (1, 2) and [1, 2],
// ['a'] and [a], a set in its own order. The value is the same and the text is not, so the translation writes down
// what it assumes, on the function or on the file's own lines, and is never called exact with no condition. A print
// of text and whole numbers is the same in both and assumes nothing. The engine and the six languages Thunder writes
// all print the same text for the translation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';
import { codeToCore } from '../src/core/from-code.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs');
const NOT_INSTALLED = /needs (?:a |the )?(?:JDK|Go|Rust|cargo|\.NET|dotnet|Python)|none was found|is not installed|was not found on the PATH/i;
const run = (src) => { const c = compileCore(src, { file: 'main.thunder' }); assert.ok(c.ok, `${JSON.stringify(c.diagnostics)}\n${src}`); return runInProcess({ entry: c, cwd: '.' }).stdout; };
const says = (f) => f.assumptions.map((a) => a.says);
const one = (py, name) => { const r = codeToCore(py, 'python'); const f = r.functions.find((x) => x.name === name); assert.ok(f?.exact, r.core); return { r, f, says: says(f) }; };

const YES_NO = /^yes and no are printed where Python prints True and False$/;
const DECIMAL = /^a decimal number is printed as Core writes it \(2 where Python prints 2\.0, 0\.3 where Python prints 0\.30000000000000004\)$/;
const TUPLE = /^a tuple is printed in square brackets, like a list \(Python prints \(1, 2\)\)$/;
const QUOTES = /^text inside a list, set or map is printed without quotes \(Python prints \['a'\]\)$/;
const SET = /^a set is printed in the order its items were added, and an empty set as \{\} \(Python keeps its own order and prints set\(\)\)$/;
const NOTHING = /^a value that is nothing is printed as "nothing" \(Python prints None\)$/;
const OBJECT = /^an object is printed as Core writes it, with its fields \(Python prints its class and where it is kept\)$/;
const UNKNOWN = /^x is text or a whole number where it is printed \(Core writes other values in its own way: yes for True, 2 for 2\.0\)$/;

test('a printed True or False is said: Thunder says yes and no', () => {
  const { f, says: s, r } = one('def big(n: int):\n    print(n > 3)\n    print("more", n > 5, True)\n\nbig(4)\n', 'big');
  assert.ok(s.some((x) => YES_NO.test(x)) && f.conditional, JSON.stringify(f));
  assert.match(r.core, /To big with n:\n {2}# assumes: yes and no are printed where Python prints True and False/);
  assert.equal(run(r.core), 'yes\nmore no yes\n'); // python3 prints: True / more False True
});

test('a printed decimal is said: 2.0 is written 2', () => {
  const { f, says: s, r } = one('def half(n: int, w: float):\n    print(n / 2)\n    print(w, 1.0)\n\nhalf(4, 2.5)\n', 'half');
  assert.ok(s.some((x) => DECIMAL.test(x)) && f.conditional, JSON.stringify(f));
  assert.equal(run(r.core), '2\n2.5 1\n'); // python3 prints: 2.0 / 2.5 1.0
});

test('a printed tuple is said: it is written in square brackets', () => {
  const { f, says: s, r } = one('def pair(a: int, b: int):\n    t = (a, b)\n    print(t)\n    print((b, a))\n\npair(1, 2)\n', 'pair');
  assert.ok(s.some((x) => TUPLE.test(x)) && f.conditional, JSON.stringify(f));
  assert.equal(run(r.core), '[1, 2]\n[2, 1]\n'); // python3 prints: (1, 2) / (2, 1)
});

test('printed text inside a list or a map is said: it has no quotes', () => {
  const { f, says: s, r } = one('def names(xs: list[str], ages: dict[str, int]):\n    print(xs)\n    print(ages)\n\nnames(["a", "b"], {"k": 2})\n', 'names');
  assert.ok(s.some((x) => QUOTES.test(x)) && f.conditional, JSON.stringify(f));
  assert.equal(run(r.core), '[a, b]\n{k: 2}\n'); // python3 prints: ['a', 'b'] / {'k': 2}
});

test('what a printed list holds is said too: None, True, a decimal, a tuple', () => {
  const { says: s, r } = one('def held(n: int):\n    print([n, None])\n    print([n > 1], [n / 2], [(n, n)])\n\nheld(2)\n', 'held');
  for (const re of [NOTHING, YES_NO, DECIMAL, TUPLE]) assert.ok(s.some((x) => re.test(x)), `${re}\n${JSON.stringify(s)}`);
  assert.equal(run(r.core), '[2, nothing]\n[yes] [1] [[2, 2]]\n'); // python3 prints: [2, None] / [True] [1.0] [(2, 2)]
});

test('a printed set is said: its order, and the empty set', () => {
  const { f, says: s, r } = one('def seen(xs: list[int]):\n    s = set()\n    print(s)\n    for x in xs:\n        s.add(x)\n    print(s)\n\nseen([5, 1])\n', 'seen');
  assert.ok(s.some((x) => SET.test(x)) && f.conditional, JSON.stringify(f));
  assert.equal(run(r.core), '{}\n{5, 1}\n'); // python3 prints: set() / {1, 5}
});

test('a printed object of a plain class is said: Python prints where it is kept', () => {
  const { f, says: s } = one('class Box:\n    def __init__(self, w):\n        self.w = w\n\ndef show(b: Box):\n    print(b)\n\nshow(Box(2))\n', 'show');
  assert.ok(s.some((x) => OBJECT.test(x)) && f.conditional, JSON.stringify(f));
});

test('a printed value of a kind the file does not show is said by name', () => {
  const { f, says: s } = one('def show(x):\n    print("got", x)\n', 'show');
  assert.ok(s.some((x) => UNKNOWN.test(x)) && f.conditional, JSON.stringify(f));
});

test('the file\'s own prints say it too, and callers inherit it', () => {
  const r = codeToCore('def flag(n: int):\n    print(n > 0)\n\ndef twice(n: int):\n    flag(n)\n    flag(n + 1)\n\nok = 3 > 2\nprint(ok)\nprint(7 / 2, "x")\ntwice(0)\n', 'python');
  assert.ok(r.functions.every((f) => f.exact) && !r.module.notTranslated.length, r.core);
  const top = (r.module.assumptions ?? []).map((a) => a.says);
  assert.ok(top.some((x) => YES_NO.test(x)) && top.some((x) => DECIMAL.test(x)), JSON.stringify(top));
  const twice = r.functions.find((f) => f.name === 'twice');
  assert.ok(twice.conditional && twice.assumptions.some((a) => a.inherited === 'flag' && /yes and no are printed/.test(a.says)), JSON.stringify(twice));
  assert.equal(run(r.core), 'yes\n3.5 x\nno\nyes\n'); // python3 prints: True / 3.5 x / False / True
});

test('a print of text and whole numbers is the same in both, and assumes nothing', () => {
  const r = codeToCore('def area(w: int, h: int, name: str):\n    print("area", w * h, name)\n    print(w - h)\n    print(name + "!")\n\nn = 3\nprint(n, n + 1, "done")\narea(2, 3, "a")\n', 'python');
  assert.deepEqual(r.functions.flatMap((f) => f.assumptions), []);
  assert.deepEqual(r.module.assumptions ?? [], []);
  assert.doesNotMatch(r.core, /# assumes/);
  assert.equal(run(r.core), '3 4 done\narea 6 a\n-1\na!\n'); // python3 prints the same
});

const PY = [
  'def show(n: int, w: float, xs: list[str]):',
  '    print(n > 1, w, n / 2)',
  '    print((n, n + 1))',
  '    ages = {"k": n}',
  '    print(xs, ages)',
  '    print([n, None], [n > 1], [w])',
  '',
  'show(2, 2.0, ["a", "b"])',
  'print(True, 1.0)',
  '',
].join('\n');
// python3 prints: True 2.0 1.0 / (2, 3) / ['a', 'b'] {'k': 2} / [2, None] [True] [2.0] / True 1.0
const WANT = 'yes 2 1\n[2, 3]\n[a, b] {k: 2}\n[2, nothing] [yes] [2]\nyes 1\n';

test('the engine prints what the assumptions say', () => {
  const r = codeToCore(PY, 'python');
  assert.ok(r.functions.every((f) => f.exact && f.conditional) && !r.module.notTranslated.length, r.core);
  assert.equal(run(r.core), WANT);
});

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`${target} prints the same text as the engine`, { timeout: 900000 }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-print-as-python-'));
    try {
      writeFileSync(join(dir, 'main.thunder'), codeToCore(PY, 'python').core);
      const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 300000 });
      if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
      assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, WANT);
    } finally { rmSync(dir, { recursive: true, force: true }); }
    return undefined;
  });
}
