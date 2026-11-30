// Findings from old automated reviews, about the parts that claim two pieces of code are the same, that a change is
// form-only, or that an edit is proven. Each test names the findings it keeps fixed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { comparePlainRules, sameMeaning } from '../src/same.mjs';
import { plainFromReading, parsePlainContract, previewPlainContract } from '../src/plain-contract.mjs';
import { readCode } from '../src/read.mjs';
import { thunderReview } from '../src/review.mjs';
import { thunderWrite } from '../src/write-steps.mjs';
import { writeRule } from '../src/write.mjs';
import { editStep } from '../src/anchor.mjs';
import { detailOf, parseStatement, renderStatement } from '../src/meaning.mjs';
import { exprToCode } from '../src/expr.mjs';
import { parseIntent } from '../src/parse.mjs';
import { generateWithDiagnostics } from '../src/codegen.mjs';
import { inferInputTypes } from '../src/target-types.mjs';
import { exprToJava } from '../src/expr.mjs';
import { doctor } from '../src/cli-home.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.mjs');
const cli = (cwd, ...a) => spawnSync(process.execPath, [CLI, ...a], { cwd, encoding: 'utf8' });
const folder = (files) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'tl-findings-d-')));
  for (const [p, s] of Object.entries(files)) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), s); }
  return dir;
};

// ── thunder same ─────────────────────────────────────────────────────────────────────────────────────────────

const same = (a, b, p = 'a.py', q = p) => sameMeaning([{ path: p, source: a }], [{ path: q, source: b }]);
const rule = (cond) => `def f(x: float) -> str:\n    if ${cond}:\n        return "A"\n    return "B"\n`;
const steps = (line) => `def f(a, b):\n    ${line}\n    return x\n`;

test('same: a limit that moved by a thousandth is a different answer (F045)', () => {
  for (const [a, b] of [['0.001', '0.002'], ['1.0001', '1.0002'], ['5', '5.00001']]) assert.equal(same(rule(`x >= ${a}`), rule(`x >= ${b}`)).verdict, 'different', `${a} and ${b}`);
  assert.equal(same(rule('x >= 5'), rule('x >= 5.0')).verdict, 'same');
  // A number JavaScript cannot hold exactly is not compared.
  assert.notEqual(same(rule('x >= 9007199254740992'), rule('x >= 9007199254740993')).verdict, 'same');
});

test('same: a rule that was only partly read is never called the same (F046, F005)', () => {
  const item = readCode(rule('x >= 5'), { language: 'python' }).items[0];
  const partial = { ...item, status: 'partial', unread: [{ line: 2, text: 'wipe(x)' }] };
  assert.equal(comparePlainRules(plainFromReading(partial), plainFromReading(item)).same, false);
  // A picture made from a reading with guards or unread lines says it is incomplete.
  assert.equal(plainFromReading({ ...item, guards: [{ says: 'Stops.' }] }).partial, true);
  assert.equal(plainFromReading({ ...item, unread: [{ line: 2 }] }).partial, true);
  // The reader itself draws no rule when a line does something else, or a check stops first.
  for (const line of ['log(x)', 'x = x * 2', 'if x < 0:\n        raise ValueError("no")']) {
    const it = readCode(`def f(x: float) -> str:\n    ${line}\n    if x >= 5:\n        return "A"\n    return "B"\n`, { language: 'python' }).items[0];
    assert.equal(it.kind, 'function', line);
    assert.equal(plainFromReading(it), null, line);
  }
});

test('same: a difference past the first cases is found, and untried cases are never called the same (F047)', () => {
  const many = (n, names) => `def f(${names.map((v) => `${v}: float`).join(', ')}) -> str:\n    if ${names.map((v, i) => `${v} >= ${i === names.length - 1 ? n : 5}`).join(' and ')}:\n        return "Z"\n    return "B"\n`;
  const six = [...'abcdeg'];
  assert.equal(same(many(5, six), many(6, six)).verdict, 'different');
  const lots = [...'abcdeghijklmnop'];
  const r = same(many(5, lots), many(5, lots).replace('a >= 5 and b >= 5', 'b >= 5 and a >= 5'));
  assert.equal(r.verdict, 'partly-checked');
  assert.match(r.items[0].reason, /the rest were not tried/);
});

test('same: code under the same words is compared with its brackets, operators, and numbers (F048)', () => {
  for (const [a, b] of [['x = (a + b) * 2', 'x = a + (b * 2)'], ['x = a & b', 'x = a | b'], ['x = -1', 'x = 1'], ['x = save(a, -1)', 'x = save(a, 1)'], ['x = a ^ b', 'x = a ** b'], ['x = 1e5', 'x = 1e6'], ['x = await_(a)', 'x = a']]) assert.notEqual(same(steps(a), steps(b)).verdict, 'same', `${a} and ${b}`);
  // Else branches, handlers, and what always runs are steps too.
  const fn = (e) => `def f(a):\n    if a:\n        go(a)\n    else:\n        ${e}(a)\n    return a\n`;
  assert.notEqual(same(fn('keep'), fn('wipe')).verdict, 'same');
  const tr = (e) => `def f(a):\n    try:\n        go(a)\n    except Bad:\n        ${e}(a)\n    finally:\n        done(a)\n    return a\n`;
  assert.notEqual(same(tr('keep'), tr('wipe')).verdict, 'same');
  // A default an input starts with is part of the function.
  assert.notEqual(same(rule('x >= 5'), rule('x >= 5').replace('x: float', 'x: float = 7')).verdict, 'same');
  assert.notEqual(same(steps('x = a'), steps('x = a').replace('a, b', 'b, a')).verdict, 'same');
  // Division gives different answers in Python and Go.
  assert.notEqual(same('def f(a, b):\n    x = a / b\n    return x\n', 'func f(a int, b int) int {\n\tx := a / b\n\treturn x\n}\n', 'm.py', 'm.go').verdict, 'same');
});

test('same: texts are tried, not only zero, and facts keep their whole path (F049)', () => {
  const t = (s) => `def f(s: str) -> str:\n    if s == "${s}":\n        return "A"\n    return "B"\n`;
  assert.equal(same(t('x'), t('y')).verdict, 'different');
  assert.equal(same(t('x'), t('x')).verdict, 'same');
  const r = (path) => ({ inputs: [{ id: path, kind: 'text', label: 'the status' }], rules: [{ join: 'all', outcome: 'A', conditions: [{ input: path, op: '==', value: 'x' }] }], otherwise: 'B' });
  assert.equal(comparePlainRules(r('order_status'), r('invoice_status')).same, false);
  assert.equal(comparePlainRules(r('order_status'), r('orderStatus')).same, true);
});

test('same: code that was not read, or is outside every function, keeps the verdict from being "same" (F052)', () => {
  const ok = { path: 'a.py', source: rule('x >= 1') };
  assert.equal(sameMeaning([ok], [ok]).verdict, 'same');
  assert.equal(sameMeaning([ok, { path: 'b.py', source: '', size: 900000 }], [ok]).verdict, 'partly-checked');
  assert.equal(sameMeaning([ok, { path: 'b.scala', source: 'old' }], [ok, { path: 'b.scala', source: 'new' }]).verdict, 'partly-checked');
  assert.equal(sameMeaning([ok, { path: 'b.scala', source: 'old' }], [ok, { path: 'b.scala', source: 'old' }]).verdict, 'same');
  assert.equal(sameMeaning([ok, { path: 'README.md', source: 'old' }], [ok, { path: 'README.md', source: 'new' }]).verdict, 'same');
  assert.notEqual(same('import os\nos.remove("x")\n', 'import os\nos.remove("y")\n').verdict, 'same');
  const r = sameMeaning([ok, { path: 'c.py', source: 'x', size: 1 }], [ok]);
  assert.notEqual(r.verdict, 'same');
});

test('same: spacing around a minus is spacing (F114)', () => {
  assert.equal(same(steps('x = a-1'), steps('x = a - 1')).verdict, 'same');
  assert.equal(same('def f(a):\n    x = a-1\n    return x\n', 'function f(a) {\n  const x = a - 1;\n  return x;\n}\n', 'm.py', 'm.js').verdict, 'same');
});

// ── thunder review ───────────────────────────────────────────────────────────────────────────────────────────

const review = (a, b, p = 'a.js') => thunderReview(a == null ? [] : [{ path: p, source: a }], b == null ? [] : [{ path: p, source: b }]);
const js = (body) => `function f(x, y) {\n${body}\n}\n`;
const formOnly = (r) => r.summary.meaning === 0 && r.summary.risk === 0;

test('review: a new or removed file with only top-level code is not "no change" (F110, F146)', () => {
  for (const [a, b, p, word] of [[null, 'deleteEverything();\n', 'a.js', 'New'], ['deleteEverything();\n', null, 'a.js', 'Removed'], [null, 'import os\nos.remove("x")\n', 'a.py', 'New']]) {
    const r = review(a, b, p);
    assert.equal(r.summary.meaning, 1);
    assert.match(r.items[0].says, new RegExp(`^${word} code outside any function`));
  }
  assert.equal(review(null, '# only a note\nimport os\n', 'a.py').items.length, 0);
  // A file that only moved is not new code.
  const moved = thunderReview([{ path: 'a.js', source: 'go();\n' }], [{ path: 'b/a.js', source: 'go();\n' }]);
  assert.ok(!moved.items.some((i) => i.kind === 'outside'));
});

test('review: renaming a value that is also an output key is not form-only (F111)', () => {
  for (const ret of [(n) => `{ ${n} }`, (n) => `{ ${n}: ${n} }`, (n) => `{ a: 1, ${n} }`]) {
    const body = (n) => js(`  const ${n} = calc(x);\n  return ${ret(n)};`);
    assert.ok(!formOnly(review(body('total'), body('sum'))), ret('total'));
  }
  const taken = (n) => `function f({ ${n} }) {\n  return go(${n}) + 1;\n}\n`;
  assert.ok(!formOnly(review(taken('a'), taken('b'))));
  // A name the code already uses for something else is not a free name.
  assert.ok(!formOnly(review(js('  b();\n  const a = calc(x);\n  return a + 1;'), js('  b();\n  const b = calc(x);\n  return b + 1;'))));
  const plain = (n) => js(`  const ${n} = calc(x);\n  return ${n} + 1;`);
  assert.ok(formOnly(review(plain('total'), plain('sum'))), 'a plain local rename is still form-only');
});

test('review: a line break after return changes what is given back (F112)', () => {
  assert.ok(!formOnly(review(js('  return x + 1;'), js('  return\n  x + 1;'))));
  assert.ok(!formOnly(review(js('  if (x) {\n    return go(x);\n  }'), js('  if (x) {\n    return\n    go(x);\n  }'))));
  assert.ok(!formOnly(review('func f() int {\n\treturn g()\n}\n', 'func f() int {\n\treturn\n\tg()\n}\n', 'a.go')));
  assert.ok(formOnly(review(js('  const a = go(x,1);\n  return a-1;'), js('  const a = go(x, 1);\n\n  return a - 1; // note'))));
});

test('review: spaces in a regex or JSX text, and where an operator ends, are not spacing (F147)', () => {
  for (const [a, b] of [['return /a b/.test(x);', 'return /a  b/.test(x);'], ['if (x) /a b/.test(x);', 'if (x) /a  b/.test(x);'], ['return x + +y;', 'return x ++y;'], ['return x - -y;', 'return x--y;'], ['x\n++\ny', 'x++\ny'], ['return `${`a  b`}`;', 'return `${`a b`}`;']]) assert.ok(!formOnly(review(js(a), js(b))), `${a} and ${b}`);
  assert.ok(!formOnly(review('function F() {\n  return <b>Don\'t {g("a  b")}</b>;\n}\n', 'function F() {\n  return <b>Don\'t {g("a b")}</b>;\n}\n', 'a.jsx')));
  const rs = (s) => `fn f<'a>(x: &'a str) -> &'a str {\n    g("${s}");\n    x\n}\n`;
  assert.ok(!formOnly(review(rs('a  b'), rs('a b'), 'a.rs')));
  assert.ok(!formOnly(review('def f(x)\n  foo -1\nend\n', 'def f(x)\n  foo - 1\nend\n', 'a.rb')));
});

test('review: an input added while the steps move into a new function is said (F267)', () => {
  const body = '  const a = load(x);\n  const b = price(a);\n  if (b > 100) { notify(a); }\n  save(b, a);\n  log(a, b);\n  return b;\n';
  const r = review(`function run(x) {\n${body}}\n`, `function run(x, force) {\n  return inner(x);\n}\nfunction inner(x) {\n${body}}\n`);
  assert.ok(r.items.some((i) => i.kind === 'moved-into'), 'the steps moved');
  assert.ok(r.items.some((i) => i.kind === 'input-added' && /force/i.test(i.says)), JSON.stringify(r.items.map((i) => i.says)));
});

test('review: a rule whose default changed, or with too many cases to try, is not form-only', () => {
  const py = (d) => `def f(x: float${d}) -> str:\n    if x >= 5:\n        return "A"\n    return "B"\n`;
  assert.ok(!formOnly(review(py(' = 5'), py(' = 6'), 'a.py')));
});
