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
