// Findings from automated reviews of Thunder Core, each checked by running (group c-core). Each test names its findings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { pythonToCore } from '../src/core/from-python.mjs';
import { verifyRoundTrip } from '../src/core/round-trip.mjs';
import { compileCore } from '../src/core/index.mjs';
import { formatCore } from '../src/core/format.mjs';
import { runBoth, csharpAgrees, runPython, PY, JDK, GO, RS, CS } from './core-engines.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'src', 'cli.mjs');
const skip = PY.error ? `no Python here: ${PY.error}` : false;
const tmp = mkdtempSync(join(tmpdir(), 'thunder-findings-c-'));
process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const folder = () => { const d = join(tmp, `f${n++}`); mkdirSync(d, { recursive: true }); return d; };
const thunder = (args, cwd, env = process.env) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env });
const fnOf = (src, name) => pythonToCore(src).functions.find((f) => f.name === name);
const roundTrip = (src, name, inputs) => {
  const r = pythonToCore(src);
  return verifyRoundTrip({ python: src, core: r.core, name, inputs, coreFunction: r.functions.find((f) => f.name === name).coreName });
};

// ── Python read as Core ──

test('F179: two Python names that differ only in case are never one Core name', () => {
  for (const src of ['def f(x, X):\n    return x + X\n', 'def f(a):\n    item = a\n    Item = 2\n    return item\n', 'Rate = 1\nRATE = 2\ndef f(a):\n    return RATE\n', 'def f(tax_rate):\n    tax__rate = 1\n    return tax_rate\n']) {
    assert.equal(fnOf(src, 'f').exact, false, src);
  }
  assert.equal(fnOf('def f(a, b):\n    item = a\n    item = b\n    return item\n', 'f').exact, true);
});

test('F180: the else of a loop is never dropped', () => {
  const r = pythonToCore('def f(xs):\n    for x in xs:\n        print(x)\n    else:\n        print("done")\n    return 1\ndef g(n):\n    while n > 0:\n        n -= 1\n    else:\n        print("done")\n    return n\n');
  for (const f of r.functions) { assert.equal(f.exact, false); assert.match(f.notTranslated[0].why, /the else of this loop/); }
});

test('F184: [x for x in xs] is a new list, not another name for xs', { skip }, () => {
  const src = 'def f(xs):\n    ys = [x for x in xs]\n    ys.append(9)\n    return xs\n';
  assert.equal(fnOf(src, 'f').exact, true);
  assert.ok(roundTrip(src, 'f', ['[1, 2]']).cases[0].same);
});

test('F185: a function that reads a module value Thunder could not read stops, and is not exact', () => {
  for (const src of ['CONFIG = load()\ndef f(y):\n    return CONFIG\n', 'X = 1\nX = 2\ndef f(y):\n    return X\n', 'X = 1\nX += 1\ndef f(y):\n    return X\n', 'X = 1\nif cond:\n    X = 2\ndef f(y):\n    return X\n',
    'X = 1\ndef g():\n    global X\n    X = 5\ndef f(y):\n    return X\n', 'XS = []\nXS.append(4)\ndef f(y):\n    return XS\n', 'CONFIG = load()\ndef f(y=CONFIG):\n    return y\n']) {
    const r = pythonToCore(src);
    assert.equal(r.functions.find((f) => f.name === 'f').exact, false, src);
    assert.doesNotMatch(r.core, /Keep \w+ at nothing/);
  }
  assert.equal(fnOf('"""\nX = 9\n"""\nX = 1\nNAMES = ["a", "b"]\ndef f(y):\n    return X + y\n', 'f').exact, true);
  assert.equal(fnOf('NAMES = ["a", "b"]\ndef f(y):\n    return y in NAMES\nif __name__ == "__main__":\n    print(f(NAMES))\n', 'f').exact, true);
});

test('F186: a method receives its object once, annotated or not', () => {
  const r = pythonToCore('class A:\n    def m(self: "A", x):\n        return x\n    def n(this, x):\n        return x\n');
  assert.match(r.core, /Receive self and x\n/);
  assert.doesNotMatch(r.core, /self, self/);
  assert.deepEqual(r.functions.map((f) => f.exact), [true, true]);
});

test('F188, F189: self.method() calls the class\'s own method, and a static method does not get the object', () => {
  const r = pythonToCore('class A:\n    def append(self, x):\n        self.y = x\n    def m(self, x):\n        self.append(x)\n    @staticmethod\n    def fee(x):\n        return x + 1\n    @staticmethod\n    def one():\n        return 1\n    def k(self, x):\n        return self.fee(x) + self.one()\n    @classmethod\n    def c(cls, x):\n        return x\n    def q(self, x):\n        return self.c(x)\n');
  assert.match(r.core, /To A_m:\n {2}Receive self and x\n {2}A_append with self and x\n/);
  assert.match(r.core, /Give \(?A_fee with x\)? \+ /);
  const exact = Object.fromEntries(r.functions.map((f) => [f.name, f.exact]));
  assert.deepEqual([exact.m, exact.fee, exact.k, exact.q], [true, true, true, false]);
});

test('F191: replace() of empty text is not called exact', () => {
  assert.equal(fnOf('def f(s):\n    return s.replace("", "-")\n', 'f').exact, false);
  assert.match(fnOf('def f(s, t):\n    return s.replace(t, "-")\n', 'f').assumptions[0].says, /not empty/);
  assert.deepEqual(fnOf('def f(s):\n    return s.replace("a", "-")\n', 'f').assumptions, []);
});

test('F192, F194: a name the file gives its own meaning is not read as Python\'s own', { skip }, () => {
  assert.equal(fnOf('import json\ndef f(json):\n    return json.loads("1")\n', 'f').exact, false);
  assert.equal(fnOf('import json\ndef f(x):\n    json = x\n    return json.dumps(1)\n', 'f').exact, false);
  assert.equal(fnOf('import json\njson = other\ndef f(x):\n    return json.dumps(x)\n', 'f').exact, false);
  assert.equal(fnOf('import json\ndef f(x):\n    return json.loads(x)\n', 'f').exact, true);
  const own = 'def abs(x):\n    return 99\ndef max(a, b):\n    return 77\ndef list(x):\n    return 66\ndef dict():\n    return 55\ndef f(x):\n    return [abs(x), max(x, x), list(x), dict()]\n';
  const rt = roundTrip(own, 'f', ['-2']);
  assert.ok(rt.cases[0].same, JSON.stringify(rt));
  for (const src of ['from mymod import sum\ndef f(x):\n    return sum(x)\n', 'from mymod import (\n    sum,\n    len as size,\n)\ndef f(x):\n    return sum(x)\n', 'sum = other\ndef f(x):\n    return sum(x)\n', 'def f(x, sum):\n    return sum(x)\n', 'def f(xs):\n    for sum in xs:\n        print(sum)\n    return sum(xs)\n']) assert.equal(fnOf(src, 'f').exact, false, src);
  // The last def of a name is the one a call means.
  const twice = 'def g(x):\n    return 1\ndef g(x):\n    return 2\ndef f(x):\n    return g(x)\n';
  assert.ok(roundTrip(twice, 'f', ['0']).cases[0].same);
});

test('F195: a control character in an f-string or a print is refused, never replaced', () => {
  for (const src of ['def f(x):\n    return f"a\\x01{x}"\n', 'def f(x):\n    print("a\\x02", x)\n', 'def f(x):\n    return "\\x7f"\n']) assert.equal(fnOf(src, 'f').exact, false, src);
});

test('F182, F183: the round trip calls the function that was asked for, and calls it with no inputs when there are none', { skip }, () => {
  const python = 'def first(x):\n    return 1\ndef second_one(x):\n    return 2\n';
  const core = 'To first:\n  Receive x\n  Give 1\n\nTo second one:\n  Receive x\n  Give 2\n';
  assert.equal(verifyRoundTrip({ python, core, name: 'second_one', inputs: ['0'] }).cases[0].same, true);
  const other = verifyRoundTrip({ python: `${python}def third(x):\n    return 1\n`, core, name: 'third', inputs: ['0'] });
  assert.equal(other.ran, false);
  assert.match(other.error, /none is called third/);
  const none = verifyRoundTrip({ python: 'def f():\n    return 7\n', core: 'To f:\n  Give 7\n', name: 'f', inputs: [''] });
  assert.equal(none.ran, true, none.error);
  assert.equal(none.cases[0].same, true);
});

// ── Tests, projects, and the command line ──

test('F169: Expect … to fail with "…" passes only when the failure says that, whatever kind of failure it is', { skip }, () => {
  const r = runBoth('To f:\n  Receive x\n  Give 1 mod x\nTo g:\n  Receive x\n  Give x + 1\nTest "a":\n  Expect f with 0 to fail with "zebra"\nTest "b":\n  Expect g with nothing to fail with "zebra"\nTest "c":\n  Set m to an empty map\n  Expect m at "q" to fail with "zebra"\nTest "d":\n  Set m to an empty map\n  Expect m at "q" to fail with "There is no entry for q."\nTest "e":\n  Expect g with nothing to fail\n', { tests: true });
  assert.match(r.out, /5 tests: 2 passed, 3 failed/);
  assert.match(r.out, /to fail with "zebra", but it failed with "A value was nothing where a value was needed\."/);
  const py = compileCore('Use json as json\nTo f:\n  Receive x\n  Give json.loads(x)\nTest "a":\n  Expect f with "[" to fail with "zebra"\nTest "b":\n  Expect f with "[" to fail with "Expecting value"\n');
  const p = runPython([{ ...py, module: 'main' }], { tests: true });
  assert.match(p.stdout, /2 tests: 1 passed, 1 failed/);
});

test('F171: thunder new never replaces files that are there without --force', () => {
  const d = folder();
  mkdirSync(join(d, 'src'));
  writeFileSync(join(d, 'src', 'main.thunder'), 'mine\n');
  writeFileSync(join(d, '.gitignore'), 'node_modules');
  const r = thunder(['new', '.'], d);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /main\.thunder already exists, so nothing was written \(use --force to overwrite\)/);
  assert.equal(readFileSync(join(d, 'src', 'main.thunder'), 'utf8'), 'mine\n');
  assert.equal(existsSync(join(d, 'thunder.toml')), false);
  assert.equal(thunder(['new', '.', '--force'], d).status, 0);
  assert.equal(readFileSync(join(d, '.gitignore'), 'utf8'), 'node_modules\ngenerated/\n');
});

test('F218: check --json is plain JSON even when color is on', () => {
  const d = folder();
  writeFileSync(join(d, 'a.thunder'), 'Repeat thunder run foo:\nsay 1\n');
  const r = thunder(['check', 'a.thunder', '--core', '--json'], d, { ...process.env, FORCE_COLOR: '1', NO_COLOR: '' });
  assert.equal(JSON.parse(r.stdout).ok, false);
});

test('F251: thunder run . works from a project\'s src folder', { skip }, () => {
  const d = folder();
  assert.equal(thunder(['new', 'p'], d).status, 0);
  const r = thunder(['run', '.'], join(d, 'p', 'src'));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'Hello, world!\n');
});

// ── Compiled Python ──

test('F181: a Python float added to a total is the exact number it is written as', { skip }, () => {
  for (const start of ['0.0', '0']) assert.ok(roundTrip(`def f(xs):\n    total = ${start}\n    for x in xs:\n        total += x\n    return total\n`, 'f', ['[1.5, 2.25]']).cases[0].same);
  const r = compileCore('To f:\n  Receive x and b\n  Increase x by b\n  Add b to x\n  Give x\n\nTo within:\n  Receive x\n  Give x is between 19.99 and 20\n');
  const d = folder();
  writeFileSync(join(d, 'use.py'), 'import main\nprint(main.f(0.1, 0.2), main.within(19.99))\n');
  runPython([{ ...r, module: 'main' }], { dir: d });
  const out = spawnSync(PY.cmd, ['use.py'], { cwd: d, encoding: 'utf8' });
  assert.equal(out.stdout.trim(), '0.5 True', out.stderr);
});

test('F193: JSON text never mistakes text for a number', { skip }, () => {
  assert.equal(runBoth('Set d to the JSON data in "[1.5, \\"\\\\u00000\\\\u0000\\", {{\\"k\\": 2.50}]"\nsay the JSON text of d\n').out, '[1.5, "\\u00000\\u0000", {"k": 2.50}]');
});

test('F196: a default made from a kept value works wherever the kept value is written', { skip }, () => {
  assert.equal(runBoth('To f:\n  Receive x (-rate if not given)\n  Give x\nKeep rate at 5\nsay f\nsay f with 2\n').out, '-5\n2');
});
