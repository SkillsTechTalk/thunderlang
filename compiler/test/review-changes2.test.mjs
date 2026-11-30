// Bugs found reviewing the changes since #173 (behaviour check, Core comparison, evidence words, thunder write, Trace).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { behaviourCheck } from '../src/behaviour.mjs';
import { findPython } from '../src/core/project.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.mjs');
const PY = findPython();
const skip = PY.error ? `Python 3.10+ not found: ${PY.error}` : false;
const inDir = (fn) => { const dir = mkdtempSync(join(tmpdir(), 'review-changes2-')); try { return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); } };
const thunder = (dir, ...a) => spawnSync(process.execPath, [CLI, ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });

// ── The behaviour check ────────────────────────────────────────────────────────────────────────────────────────────

const check = (before, after, opts = {}) => behaviourCheck({ path: 'm.py', name: 'f', before, after, ...opts });

test('behaviour: a change no input could reach is not checked, never "the same answer" (03)', { skip }, () => {
  for (const [a, b] of [
    ['def f(order):\n    return order.price * 2\n', 'def f(order):\n    return order.price * 3\n'],
    ['def f(order):\n    return order["price"] * 2\n', 'def f(order):\n    return order["price"] * 3\n'],
    ['def f(order):\n    if not order:\n        return 0\n    return order.price * 2\n', 'def f(order):\n    if not order:\n        return 0\n    return order.price * 3\n'],
  ]) {
    const r = check(a, b);
    assert.equal(r.status, 'not-run', JSON.stringify(r.says));
    assert.match(r.says, /Behaviour not checked/);
  }
  // Text and lists are tried with something in them.
  assert.equal(check('def f(name):\n    return name.strip().title()\n', 'def f(name):\n    return name.strip().upper()\n').status, 'changed');
  assert.equal(check('def f(items):\n    return sum(items)\n', 'def f(items):\n    return sum(items) * 2\n').status, 'changed');
});

test('behaviour: a list changed in place is part of the answer, and one call never changes the next one\'s inputs', { skip }, () => {
  const r = check('def f(items):\n    items.append(1)\n', 'def f(items):\n    items.append(2)\n');
  assert.equal(r.status, 'changed');
  assert.match(r.example, /leaves/);
  assert.equal(check('def f(items):\n    items.append(1)\n    return len(items)\n', 'def f(items):\n    n = 1\n    items.append(n)\n    return len(items)\n').status, 'same');
});

test('behaviour: keyword-only inputs are given by name (04)', { skip }, () => {
  const src = (op) => `def f(a, *, b):\n    if a ${op} 100:\n        return b\n    return 1\n`;
  const r = check(src('>'), src('>='));
  assert.equal(r.status, 'changed');
  assert.ok(r.changes.some((c) => c.inputs.a === 100 && !/error/.test(c.before)));
  assert.equal(check('def f(a,  # one, two\n      b):\n    return a > 100 and b > 5\n', 'def f(a,  # one, two\n      b):\n    return a >= 100 and b > 5\n').status, 'changed');
});

test('behaviour: a method is never checked by running another function of the same name (05)', { skip }, () => inDir((dir) => {
  writeFileSync(join(dir, 'col.py'), 'class A:\n    def f(self, amount):\n        if amount > 100:\n            return 2\n        return 1\n\n\ndef f(amount):\n    return amount\n');
  const r = thunder(dir, 'write', 'col.py', '--edit', '{"op":"setValue","member":{"name":"f","line":2},"step":"line:3","to":50}', '--behaviour');
  assert.match(r.stdout, /behaviour {2}col\.py#f: not checked/);
  assert.doesNotMatch(r.stdout, /same answer/);
  // The same across services.
  mkdirSync(join(dir, 'web')); mkdirSync(join(dir, 'api'));
  writeFileSync(join(dir, 'web', 's.ts'), 'export function shippingFee(subtotal: number): string {\n  if (subtotal >= 50) return "Free";\n  return "Paid";\n}\n');
  writeFileSync(join(dir, 'api', 'a.py'), 'class Cart:\n    def shipping_fee(self, subtotal):\n        if subtotal >= 50:\n            return "Free"\n        return "Paid"\n\n\ndef shipping_fee(subtotal):\n    return subtotal\n');
  const across = JSON.parse(thunder(dir, 'write', 'web', 'api', '--decision', 'shippingFee', '--rule', '1', '--when', 'subtotal >= 40', '--behaviour', '--json').stdout);
  assert.equal(across.behaviour.find((b) => b.part === 'api')?.status, 'not-run');
}));

test('behaviour: the numbers and text that changed are always tried, however they are written (06)', { skip }, () => {
  const one = (n) => `def f(a):\n    if a > ${n}:\n        return 1\n    return 0\n`;
  for (const [x, y] of [['1_000', '2_000'], ['1e3', '2e3'], ['0xFF', '0x1FF'], ['-50', '-60']]) assert.equal(check(one(x), one(y)).status, 'changed', `${x} -> ${y}`);
  const tiers = (n) => `def f(a):\n${[10, 20, 30, 40, 50, 60, 70, 80].map((x) => `    if a == ${x}:\n        return ${x}\n`).join('')}    if a > ${n}:\n        return 1\n    return 0\n`;
  assert.equal(check(tiers(500), tiers(900)).status, 'changed');
  const words = (v) => `def f(s):\n${['a1', 'a2', 'a3', 'a4', 'a5', 'a6'].map((x) => `    if s == "${x}":\n        return "${x}"\n`).join('')}    if s == "${v}":\n        return "yes"\n    return "no"\n`;
  assert.equal(check(words('gold'), words('silver')).status, 'changed');
  const last = (v) => `def f(s):\n${['a1', 'a2', 'a3', 'a4'].map((x) => `    if s == "${x}":\n        return 1\n`).join('')}    if s == "a5":\n        return ${v}\n    return 0\n`;
  assert.equal(check(last(5), last(6)).status, 'changed');
  const kept = (op) => `LIMIT = 100\ndef f(a):\n    if a is None or isinstance(a, (str, list)):\n        return 0\n    if a ${op} LIMIT:\n        return 1\n    return 0\n`;
  assert.equal(check(kept('>'), kept('>=')).status, 'changed');
});

test('behaviour: a file that loads as a module loads here too, and "does not load" is said only when the original loads (07)', { skip }, () => {
  const src = (n) => `from __future__ import annotations\nfrom dataclasses import dataclass\n\n@dataclass\nclass P:\n    a: int\n\ndef f(a):\n    if a > ${n}:\n        return P(a)\n    return None\n`;
  const r = check(src(1), src(5));
  assert.equal(r.status, 'changed', r.says);
  const neither = check('import no_such_module_here\ndef f(a):\n    return a > 1\n', 'import no_such_module_here\ndef f(a):\n    return a > 2\n');
  assert.equal(neither.status, 'not-run');
  assert.equal(check('def f(a):\n    return a\n', 'def f(a):\n  return (\n').status, 'broken');
});

test('behaviour: output from a child process is part of the answer, and ending the process is not a crash (08)', { skip }, () => {
  const sub = (n) => `import os\ndef f(a):\n    if a > ${n}:\n        os.system("echo hi")\n    return 0\n`;
  assert.equal(check(sub(10), sub(20)).status, 'changed');
  const out = check('import os\ndef f(a):\n    return a\n', 'import os\ndef f(a):\n    os._exit(0)\n');
  assert.equal(out.status, 'not-run');
  assert.match(out.says, /Behaviour not checked/);
  assert.equal(check('def f(a):\n    while True:\n        try:\n            while True:\n                pass\n        except Exception:\n            return 1\n', 'def f(a):\n    return 1\n').status, 'changed');
});

test('behaviour: objects are compared by what they hold, and what cannot be compared is not called the same (09)', { skip }, () => {
  const obj = (body) => `class P:\n    def __init__(s, a):\n        s.a = a\n\ndef f(a):\n${body}`;
  assert.equal(check(obj('    return P(a)\n'), obj('    x = 1\n    return P(a)\n')).status, 'same');
  assert.equal(check(obj('    return [P(a), 1]\n'), obj('    return [P(1), 1]\n')).status, 'changed');
  assert.equal(check('def f(a):\n    yield a\n    yield 1\n', 'def f(a):\n    yield a\n    yield 2\n').status, 'changed');
  assert.equal(check('def f(a):\n    yield a\n', 'def f(a):\n    x = 1\n    yield a\n').status, 'same');
  assert.equal(check('def f(a):\n    return lambda: 1\n', 'def f(a):\n    return lambda: 2\n').status, 'not-run');
  assert.equal(check('def f(a):\n    return {"b", "a", "c"}\n', 'def f(a):\n    x = 1\n    return {"c", "a", "b"}\n').status, 'same');
});

test('thunder write --behaviour --json fails when the changed file does not load (29)', { skip }, () => inDir((dir) => {
  writeFileSync(join(dir, 'm.py'), 'def f(a):\n    if a > 10:\n        return 1\n    return 0\nassert f(15) == 1\n');
  const r = thunder(dir, 'write', 'm.py', '--edit', '{"op":"setValue","member":"f","step":"line:2","to":20}', '--behaviour', '--apply', '--json');
  assert.equal(JSON.parse(r.stdout).proof.behaviour[0].status, 'broken');
  assert.equal(r.status, 1);
}));
