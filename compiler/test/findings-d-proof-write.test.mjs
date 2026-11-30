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
  // Across languages, each name stands for one name, and waiting is kept.
  assert.notEqual(same('def f(a, A):\n    x = A\n    return x\n', 'function f(a, A) {\n  const x = a;\n  return x;\n}\n', 'm.py', 'm.js').verdict, 'same');
  assert.notEqual(same('async def f(a):\n    x = await g(a)\n    return x\n', 'async function f(a) {\n  const x = g(a);\n  return x;\n}\n', 'm.py', 'm.js').verdict, 'same');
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

// ── thunder write: steps ─────────────────────────────────────────────────────────────────────────────────────

const write = (path, source, edits, candidate) => thunderWrite([{ path, source }], edits, candidate != null ? { candidate: { [path]: candidate } } : {});
const PY = 'import os\nLIMIT = 5\n\ndef f(a, b=1):\n    x = a + 1\n    save(x)\n    return x\n\n\ndef g(y=2):\n    return y\n';
const EDIT = { op: 'setValue', member: 'f', step: 'line:5', from: 1, to: 3 };

test('write: AI-written code for an edit Thunder cannot work out is never "written" (F137)', () => {
  const rs = 'fn f(a: i32) -> i32 {\n    if a > 2 {\n        return g(a);\n    }\n    a\n}\n';
  const ask = { op: 'setCondition', member: 'f', step: 'line:2', when: 'a > 3' };
  for (const c of [rs, rs.replace('a > 2', 'a > 2 '), `use x;\n${rs}`]) {
    const r = write('a.rs', rs, ask, c);
    assert.equal(r.status, 'refused');
    assert.match(r.says, /cannot check/);
  }
  assert.equal(write('a.py', PY, { op: 'setValue', member: 'nope', step: 'line:5', to: 3 }, PY).status, 'refused');
});

test('write: AI-written code that also changes a global, an import, or a default is refused (F138)', () => {
  const good = PY.replace('a + 1', 'a + 3');
  assert.equal(write('a.py', PY, EDIT, good).status, 'written');
  assert.equal(write('a.py', PY, EDIT, good.replace('save(x)\n', 'save(x)  # note\n')).status, 'written', 'a comment is allowed');
  for (const bad of [good.replace('LIMIT = 5', 'LIMIT = 6'), good.replace('import os', 'import sys'), good.replace('b=1', 'b=2'), good.replace('y=2', 'y=3'), good.replace('def g', '@cache\ndef g'), good.replace('def f', 'async def f'), `${good}\nwipe()\n`]) {
    const r = write('a.py', PY, EDIT, bad);
    assert.equal(r.status, 'refused', bad);
  }
});

test('write: renaming a function that is also reached as something.name is not claimed (F139)', () => {
  for (const [p, s, from] of [
    ['a.go', 'package m\n\ntype S struct{}\n\nfunc (s *S) Foo(x int) int {\n\ty := x + 1\n\treturn y\n}\n\nfunc Use(s *S) int {\n\treturn s.Foo(1)\n}\n', 'Foo'],
    ['a.py', 'class S:\n    def foo(self, x):\n        y = x + 1\n        return y\n\n    def use(self):\n        return self.foo(1)\n', 'foo'],
    ['a.ts', 'class S {\n  foo(x: number) {\n    const y = x + 1;\n    return y;\n  }\n}\nfunction h(s: S) {\n  return s.foo(2);\n}\n', 'foo'],
  ]) assert.equal(write(p, s, { op: 'rename', member: from, to: 'bar' }).status, 'needs-ai', p);
  assert.equal(write('a.py', 'def foo(x):\n    y = x + 1\n    return y\n\ndef h(s):\n    return foo(2)\n', { op: 'rename', member: 'foo', to: 'bar' }).status, 'written');
});

test('write: two edits to one function are proven together, also around a rename (F141)', () => {
  const r = write('a.py', PY, [{ op: 'removeStep', member: 'f', step: 'line:6' }, EDIT]);
  assert.equal(r.status, 'written');
  assert.match(r.files['a.py'], /a \+ 3\n    return x/);
  const after = write('a.py', PY, [{ op: 'rename', member: 'f', to: 'ff' }, { ...EDIT, member: 'ff' }]);
  assert.equal(after.status, 'written', after.reason);
  assert.match(after.files['a.py'], /def ff\(a, b=1\):\n    x = a \+ 3/);
});

test('write: removing the only step of a Python block leaves a block that runs (F142)', () => {
  for (const [s, line] of [['def f(a):\n    save(a)\n', 2], ['def f(a):\n    # note\n    save(a)\n', 3], ['def f(a):\n    if a:\n        save(a)\n    return 1\n', 3], ['def f(a):\n    try:\n        save(a)\n    except E:\n        x(a)\n    return 1\n', 5]]) {
    const r = write('a.py', s, { op: 'removeStep', member: 'f', step: `line:${line}` });
    assert.equal(r.status, 'written');
    assert.match(r.files['a.py'], /\bpass\b/);
  }
});

test('write: two steps of a kind on one line: the edited one is the one reworded (F162)', () => {
  const r = write('a.js', 'function f(a, b) {\n  if (a > 1) x(); if (b > 2) y();\n  return a;\n}\n', { op: 'setValue', member: 'f', step: '1', from: 2, to: 5 });
  assert.equal(r.status, 'written');
  assert.match(r.says, /it now reads "If b is more than 5"/);
});

// ── thunder write: rules, and step anchors ───────────────────────────────────────────────────────────────────

test('write rule: the answer of a rule with brackets can change (F026)', () => {
  const r = writeRule({ source: 'def f(a: float, b: float, c: float) -> str:\n    if (a > 1 or b > 2) and c > 3:\n        return "A"\n    return "B"\n', language: 'python', decision: 'f', rule: 1, answer: 'C' });
  assert.equal(r.ok, true, r.problems.join(' '));
  assert.match(r.source, /if \(a > 1 or b > 2\) and c > 3:\n        return "C"/);
});

test('write rule: an answer that belongs to another name is written whole (F027)', () => {
  const ts = (a, b) => `function f(a: number) {\n  if (a > 1) return ${a};\n  if (a > 0) return ${b};\n  return Status.Open;\n}\n`;
  const run = (b) => writeRule({ source: ts('Status.Open', b), language: 'typescript', decision: 'f', rule: 1, answer: 'Closed' });
  assert.equal(run('Other.Closed').source, ts('Other.Closed', 'Other.Closed'));
  assert.equal(run('Status.Closed').source, ts('Status.Closed', 'Status.Closed'));
  const two = writeRule({ source: 'function f(a: number) {\n  if (a > 2) return Status.Open;\n  if (a > 1) return One.Closed;\n  if (a > 0) return Two.Closed;\n  return Status.Open;\n}\n', language: 'typescript', decision: 'f', rule: 1, answer: 'Closed' });
  assert.equal(two.ok, false);
});

test('write rule: limits finer than a cent are compared, and a number is written as given or not at all (F028)', () => {
  const py = (n) => `def f(x: float) -> str:\n    if x > ${n}:\n        return "A"\n    return "B"\n`;
  const r = writeRule({ source: py('0.001'), language: 'python', decision: 'f', rule: 1, when: 'x > 0.002' });
  assert.equal(r.cases.changed.length, 1);
  assert.deepEqual(r.cases.changed[0].inputs, { x: 0.002 });
  const big = writeRule({ source: py('10000'), language: 'python', decision: 'f', rule: 1, when: 'x > 9007199254740993' });
  assert.equal(big.ok, false);
  assert.equal(big.source, py('10000'));
});

test('anchor: a # inside a text is not a comment, so the line keeps its own (F029)', () => {
  const py = editStep({ source: 'def f(a):\n    x = a + 1  # keep\n    return x\n', language: 'python', functionName: 'f', path: [0], replacement: 'x = "a#b"' });
  assert.equal(py.source, 'def f(a):\n    x = "a#b"  # keep\n    return x\n');
  const rb = editStep({ source: 'def f(a)\n  x = a + 1 # keep\n  x\nend\n', language: 'ruby', functionName: 'f', path: [0], replacement: 'x = "#{a}"' });
  assert.match(rb.source, /x = "#\{a\}" # keep/);
  const own = editStep({ source: 'def f(a):\n    x = a + 1  # keep\n    return x\n', language: 'python', functionName: 'f', path: [0], replacement: 'x = 1  # new' });
  assert.match(own.source, /x = 1  # new\n/);
});

// ── Meaning trees ────────────────────────────────────────────────────────────────────────────────────────────

const round = (code, lang) => renderStatement(parseStatement(code, lang), lang);

test('meaning: a loop that waits for each value stays one (F123)', () => {
  assert.match(round('for await (const x of xs) {', 'javascript'), /^for await \(const x of xs\)/);
  assert.match(round('async for x in xs:', 'python'), /^async for x in xs:/);
});

test('meaning: an empty argument is said in the details (F124)', () => {
  const full = (arg) => { const s = readCode(`function f(x) {\n  save(${arg});\n}\n`, { language: 'javascript' }).items[0].steps[0]; return `${s.says} ${detailOf(s) ?? ''}`; };
  const all = ['', 'null', '""', '[]', '{}'].map(full);
  assert.equal(new Set(all).size, all.length, JSON.stringify(all));
});

test('meaning: a Go range loop that sets an existing variable keeps = (F125)', () => {
  assert.match(round('for i = range xs {', 'go'), /^for i = range xs/);
  assert.match(round('for i, j = range xs {', 'go'), /^for i, j = range xs/);
  assert.match(round('for i := range xs {', 'go'), /^for i := range xs/);
});

test('meaning: brackets that end an optional chain are kept (F126)', () => {
  for (const e of ['(a?.b).c', '(a?.b)()', '(a?.b)[0]', '(a?.b.c).d', 'a?.b.c']) assert.equal(round(`return ${e};`, 'javascript'), `return ${e};`);
});

test('meaning: two long statements with the same ends are not one (F127)', () => {
  const long = (m) => `x = "${'a'.repeat(350)}${m}${'b'.repeat(350)}";`;
  assert.notDeepEqual(parseStatement(long('111'), 'javascript'), parseStatement(long('222'), 'javascript'));
});

// ── Plain contracts and generated code ───────────────────────────────────────────────────────────────────────

test('plain: an input whose name starts with a number is refused where it is written (F004)', () => {
  const src = (n) => `Refund approval\n\nWe need\n  ${n}, in dollars\n\nWhen do we approve?\n  Approve when ${n} is at most $100.\n  Otherwise, Review.\n\nExamples\n  $10 gives Approve\n`;
  for (const n of ['the 30 day amount', 'the $5 amount']) assert.throws(() => parsePlainContract(src(n)), /Line 4: Start the name with a letter/);
  assert.equal(previewPlainContract(src('the amount after 30 days')).tests.passed, 1);
});

const mission = (inputs, when) => parseIntent(`mission M\n\ngoal\n  g\n\ndecision D\n  inputs\n${inputs.map((i) => `    ${i}`).join('\n')}\n  rule r\n    when ${when}\n    return A\n  default\n    return B\n`);

test('codegen: a whole number in a Java equality is a double, as the input is (F031)', () => {
  const opts = { inputs: ['x'] };
  assert.equal(exprToJava('x == 100', opts), '(java.util.Objects.equals(x, 100.0))');
  assert.equal(exprToJava('x != 100', opts), '(!java.util.Objects.equals(x, 100.0))');
  assert.equal(exprToJava('x in [1, 2.5]', opts), 'java.util.List.of(1.0, 2.5).contains(x)');
  assert.equal(exprToJava('x * 2 == 10', opts), '(java.util.Objects.equals((x * 2.0), 10.0))');
  assert.equal(exprToJava('x >= 100', opts), '(x >= 100)');
});

test('codegen: an untyped input gets its type from how the rules use it (F032)', () => {
  const types = (inputs, when) => { const ast = mission(inputs, when); return inferInputTypes(ast, ast.decisions[0]); };
  assert.deepEqual(types(['flag'], 'flag == true'), { flag: 'bool' });
  assert.deepEqual(types(['flag'], 'true != flag'), { flag: 'bool' });
  assert.deepEqual(types(['a', 'b'], 'a + b > 10'), { a: 'number', b: 'number' });
  assert.deepEqual(types(['a', 'b'], 'a * 2 == b'), { a: 'number', b: 'number' });
  assert.deepEqual(types(['p'], 'p = 5'), { p: 'number' });
  assert.deepEqual(types(['p'], 'p in ["x", "y"]'), { p: 'string' });
  assert.deepEqual(types(['p'], 'p in [1, 2]'), { p: 'number' });
  assert.deepEqual(types(['p'], 'p in [GOLD, SILVER]'), { p: 'string' });
  assert.deepEqual(types(['a'], '(a) > 5'), { a: 'number' });
  assert.deepEqual(types(['p'], 'not p'), { p: 'bool' });
});

test('codegen: money in two currencies is never added or compared (F177)', () => {
  for (const t of ['typescript', 'java', 'csharp', 'python']) {
    const r = generateWithDiagnostics(mission(['price: Money(USD)', 'fee: Money(EUR)'], 'price + fee >= 10'), t);
    assert.equal(r.diagnostics.length, 1, t);
    assert.match(r.diagnostics[0].message, /different currencies \(USD, EUR\)/);
  }
  assert.equal(generateWithDiagnostics(mission(['price: Money(USD)', 'fee: Money(USD)'], 'price + fee >= 10'), 'java').diagnostics.length, 0);
});

test('codegen: an amount is read from its own digits (F178)', () => {
  const opts = { inputs: ['m'], money: { m: 2 }, dialect: 'js' };
  assert.equal(exprToCode('m >= 90071992547409.93', opts), '(m >= 9007199254740993n)');
  assert.throws(() => exprToCode('m >= 12.30000000000000000001', opts), /decimal places/);
  assert.equal(exprToCode('m >= 12.5', opts), '(m >= 1250n)');
  assert.equal(exprToCode('m >= -.5', opts), '(m >= -50n)');
});

// ── The command line ─────────────────────────────────────────────────────────────────────────────────────────

test('repo: --max-files is read (F010)', () => {
  const dir = folder({ 'a.py': 'def a(x):\n    return x\n', 'b.py': 'def b(x):\n    return x\n', 'c.py': 'def c(x):\n    return x\n' });
  const r = cli(dir, 'repo', '.', '--max-files', '1', '--json');
  assert.match(JSON.stringify(JSON.parse(r.stdout)), /More than 1 files|"files":1\b|skipped/);
  assert.match(cli(dir, 'repo', '.', '--max-files', '1').stdout, /^1 file/m);
  assert.equal(cli(dir, 'repo', '.', '--max-files', 'x').status, 2);
});

test('thunderize: unsupported files are listed, and nothing is written without --out (F050, F051)', () => {
  const dir = folder({ 'a.py': 'def a(x):\n    return x\n', 'm.scala': 'object M', '.intent/a.py.thunder-text': 'mine' });
  for (const a of [['--json'], []]) {
    const r = cli(dir, 'thunderize', '.', ...a);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /m\.scala/);
    assert.equal(readFileSync(join(dir, '.intent', 'a.py.thunder-text'), 'utf8'), 'mine');
    assert.ok(!existsSync(join(dir, '.intent', 'APP.thunder-text')));
  }
  assert.equal(cli(dir, 'thunderize', '.', '--out', 'out').status, 0);
  assert.ok(existsSync(join(dir, 'out', 'APP.thunder-text')));
});

test('same: a folder with unread code does not exit 0 (F052)', () => {
  const py = 'def a(x: int):\n    if x > 1:\n        return "A"\n    return "B"\n';
  const dir = folder({ 'old/a.py': py, 'old/m.scala': 'one', 'new/a.py': py, 'new/m.scala': 'two' });
  const r = cli(dir, 'same', 'old', 'new');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /not read +m\.scala/);
  assert.equal(cli(dir, 'same', 'old', 'old').status, 0);
});

test('review: from a subfolder, untracked files are read, and *.py means any folder (F113, F157)', () => {
  const dir = folder({ 'app/in.py': 'def a(x):\n    return x\n', 'top.py': 'def t(x):\n    return x\n' });
  const git = (...a) => { const r = spawnSync('git', a, { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  git('init', '-q'); git('config', 'user.email', 'test@example.com'); git('config', 'user.name', 'Test'); git('config', 'commit.gpgsign', 'false');
  git('add', '-A'); git('commit', '-qm', 'one');
  writeFileSync(join(dir, 'app', 'new.py'), 'def fresh(x):\n    wipe(x)\n    return x\n');
  writeFileSync(join(dir, 'above.py'), 'def above(x):\n    wipe(x)\n    return x\n');
  writeFileSync(join(dir, 'app', 'in.py'), 'def a(x):\n    return x + 2\n');
  const at = (cwd, ...a) => { const r = cli(cwd, 'review', 'HEAD', '--json', ...a); assert.equal(r.status, 0, r.stderr); return [...new Set(JSON.parse(r.stdout).items.map((i) => i.where.file))].sort(); };
  assert.deepEqual(at(join(dir, 'app')), ['above.py', 'app/in.py', 'app/new.py']);
  assert.deepEqual(at(dir, '--paths', '*.py'), ['above.py', 'app/in.py', 'app/new.py']);
  assert.deepEqual(at(dir, '--paths', 'app/**'), ['app/in.py', 'app/new.py']);
  assert.deepEqual(at(join(dir, 'app'), '--paths', '*.py'), ['app/in.py', 'app/new.py']);
});

test('write: a failing --test command fails the run with --json too, and the file is put back (F140, F148)', () => {
  const src = 'def f(a):\n    x = a + 1\n    return x\n';
  const dir = folder({ 'a.py': src });
  const edit = JSON.stringify({ op: 'setValue', member: 'f', step: 'line:2', from: 1, to: 3 });
  for (const a of [['--json'], ['--json', '--apply'], []]) {
    const r = cli(dir, 'write', 'a.py', '--edit', edit, '--test', 'exit 3', ...a);
    assert.equal(r.status, 1, a.join(' '));
    assert.equal(readFileSync(join(dir, 'a.py'), 'utf8'), src);
  }
  assert.equal(cli(dir, 'write', 'a.py', '--edit', edit, '--test', 'exit 0', '--json').status, 0);
  // A file that is not UTF-8 is refused, not rewritten with other characters damaged.
  const bytes = Buffer.concat([Buffer.from(src), Buffer.from([0x23, 0x20, 0xe9, 0x0a])]);
  writeFileSync(join(dir, 'l.py'), bytes);
  assert.equal(cli(dir, 'write', 'l.py', '--edit', edit, '--apply').status, 2);
  assert.ok(readFileSync(join(dir, 'l.py')).equals(bytes));
});

test('read --access --json exits 1 when a route is unguarded (F269)', () => {
  const dir = folder({ 'app/api/orders/[id]/route.ts': 'export async function GET(req, { params }) {\n  const o = await db.order.findUnique({ where: { id: params.id } });\n  return Response.json(o);\n}\n' });
  const r = cli(dir, 'read', '.', '--access', '--json');
  assert.equal(JSON.parse(r.stdout).summary.unguarded, 1);
  assert.equal(r.status, 1);
});

test('the 12factor alias is a command (F203)', () => {
  const dir = folder({ 'a.intent': 'mission X\n\ngoal\n  a\n' });
  const r = cli(dir, '12factor', 'a.intent', '--json');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(JSON.parse(r.stdout).factors.length > 5);
});

test('doctor: another thunder that comes first on PATH is said (F202)', { skip: process.platform === 'win32' }, () => {
  const dir = folder({ 'first/thunder': '#!/bin/sh\n', 'mine/real.mjs': '' });
  chmodSync(join(dir, 'first', 'thunder'), 0o755); chmodSync(join(dir, 'mine', 'real.mjs'), 0o755);
  symlinkSync(join(dir, 'mine', 'real.mjs'), join(dir, 'mine', 'thunder'));
  const old = process.env.PATH;
  const check = (...dirs) => {
    process.env.PATH = [...dirs.map((d) => join(dir, d)), old].join(delimiter);
    try { return doctor({ version: '0', cliPath: join(dir, 'mine', 'real.mjs'), cwd: dir }).checks.map((c) => c.what); } finally { process.env.PATH = old; }
  };
  assert.ok(check('first', 'mine').some((w) => /Another thunder comes first/.test(w)));
  assert.ok(check('mine', 'first').some((w) => /thunder is on your PATH/.test(w)));
});

test('write across folders: a write that fails part way leaves every file as it was (F277)', () => {
  const py = 'def fee(total: float) -> str:\n    if total >= 20:\n        return "Free"\n    return "Standard"\n';
  const dir = folder({ 'one/fee.py': py, 'two/fee.py': py });
  writeFileSync(join(dir, 'break.mjs'), `import fs from 'node:fs';\nimport { syncBuiltinESMExports } from 'node:module';\nconst real = fs.writeFileSync;\nlet broke = false;\nfs.writeFileSync = (p, d, ...r) => { if (!broke && /two.fee\\.py$/.test(String(p))) { broke = true; real(p, String(d).slice(0, 10)); throw new Error('disk full'); } return real(p, d, ...r); };\nsyncBuiltinESMExports();\n`);
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(join(dir, 'break.mjs')).href, CLI, 'write', 'one', 'two', '--decision', 'one/fee.py:fee', '--rule', '1', '--when', 'total >= 25', '--write'], { cwd: dir, encoding: 'utf8' });
  assert.match(r.stderr, /disk full/);
  assert.equal(r.status, 1);
  for (const p of ['one', 'two']) assert.equal(readFileSync(join(dir, p, 'fee.py'), 'utf8'), py, p);
});

test('write: -w on one file is the one-file command (F278)', () => {
  const py = 'def fee(total: float) -> str:\n    if total >= 20:\n        return "Free"\n    return "Standard"\n';
  const dir = folder({ 'fee.py': py });
  const r = cli(dir, 'write', 'fee.py', '--decision', 'fee', '--rule', '1', '--when', 'total >= 25', '-w');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(dir, 'fee.py'), 'utf8'), py.replace('20', '25'));
});
