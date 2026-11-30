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

// ── Thunder Core: what a change does ───────────────────────────────────────────────────────────────────────────────

const { coreChanges, affectedBy } = await import('../src/core-changes.mjs');
const { coreServiceFacts } = await import('../src/core-services.mjs');
const { compileCore } = await import('../src/core/index.mjs');
const core = (a, b) => {
  const files = (x) => (Array.isArray(x) ? x : [{ path: 'm.thunder', source: x }]);
  for (const f of [...files(a), ...files(b)]) { const r = compileCore(f.source, { file: f.path }); assert.ok(r.ok, JSON.stringify(r.diagnostics)); }
  return coreChanges(files(a), files(b));
};
const change = (r, id) => r.changes.find((c) => c.id === id);

test('Core: a line moved into or out of a block is a change (02)', () => {
  const when = (pad) => `To charge:\n  Receive amount as money\n  Set fee to $0\n  When amount is more than $100:\n    Set fee to $5\n${pad}Set fee to fee + $1\n  Give fee\n`;
  const c = change(core(when('    '), when('  ')), 'function:charge');
  assert.equal(c.change, 'changed');
  assert.ok(c.behaviour.changed > 0);
  const loop = (pad) => `Set total to 0\nFor each n from 1 to 3:\n  Set total to total + n\n${pad}Say total\n`;
  assert.equal(change(core(loop('  '), loop('')), 'main:m.thunder').change, 'changed');
  const tests = (pad) => `To f:\n  Receive x as whole number\n  Give x + 1\n\nTest "it":\n  For each n from 1 to 3:\n    Expect f with n to be n + 1\n${pad}Expect f with 1 to be 2\n`;
  assert.equal(change(core(tests('    '), tests('  ')), 'test:it').change, 'changed');
  // The same steps with other line endings are the same.
  assert.deepEqual(core(when('    '), when('    ').replace(/\n/g, '\r\n')).changes, []);
});

test('Core: what is said, and what is left in the inputs, are part of the answer (10)', () => {
  const say = (w) => `To pay it:\n  Receive amount as money\n  When amount is more than $100:\n    Say "${w}"\n  Give yes\n`;
  const said = change(core(say('Sent for review'), say('Paid')), 'function:pay it');
  assert.ok(said.behaviour.changed > 0);
  assert.match(said.says, /says "Paid" instead of "Sent for review"/);
  const caller = (w) => `${say(w)}\nTo go:\n  Receive x as money\n  Set y to pay it with x\n  Give y\n`;
  assert.equal(change(core(caller('Sent'), caller('Paid')), 'function:go')?.change, 'affected');
  const settle = (n) => `A Pay has:\n  Total is money\n  Fee is money\n\nTo settle:\n  Receive p as Pay\n  Set p's fee to $${n}\n  Give p's total\n`;
  const left = change(core(settle(5), settle(500)), 'function:settle');
  assert.ok(left.behaviour.changed > 0);
  assert.match(left.says, /p's fee/);
  const add = (n) => `To fix:\n  Receive xs as a list of whole number\n  Add ${n} to xs\n  Give yes\n`;
  assert.ok(change(core(add(1), add(2)), 'function:fix').behaviour.changed > 0);
});

test('Core: both sides read the same inputs when a data type gains, loses, or reorders fields (11)', () => {
  const order = (fields) => `An Order has:\n${fields}\nTo price it:\n  Receive order as Order\n  When order's total is more than $100:\n    Give $5\n  Give $0\n`;
  const T = '  Total is money\n', P = '  Paid is money\n', N = '  Note is text\n';
  assert.equal(change(core(order(T + P), order(P + T)), 'function:price it'), undefined);
  assert.equal(change(core(order(T + P), order(N + T + P)), 'function:price it'), undefined);
  assert.equal(change(core(order(N + T + P), order(T + P)), 'function:price it'), undefined);
  const shape = (alts) => `A Shape is one of:\n${alts}\nTo f:\n  Receive s as Shape\n  When s is square:\n    Give 1\n  Give 2\n`;
  const S = '  Square with side as whole number\n', C = '  Circle with size as whole number\n', D = '  Dot with w as text\n';
  assert.equal(change(core(shape(S + C), shape(D + S + C)), 'function:f'), undefined);
  assert.equal(change(core(shape(S + C), shape(C + S)), 'function:f'), undefined);
});

test('Core: inputs match by place, as a call gives them, and a default is part of the answer', () => {
  const f = (inputs) => `To f:\n  Receive ${inputs}\n  Give left - right\n`;
  assert.ok(change(core(f('left as whole number and right as whole number'), f('right as whole number and left as whole number')), 'function:f').behaviour.changed > 0);
  const d = change(core(f('left as whole number and right as whole number (1 if not given)'), f('left as whole number and right as whole number (2 if not given)')), 'function:f');
  assert.ok(d.behaviour.changed > 0);
  assert.match(d.says, /right not given/);
});

test('Core: the limit that changed is always tried, on both sides of it (12)', () => {
  const words = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const keep = (n) => `${words.map((w, i) => `Keep limit ${w} at $${(i + 1) * 100}`).join('\n')}\nKeep big limit at $${n}\n\nTo f:\n  Receive amount as money\n  When amount is more than big limit:\n    Give 1\n  Give 0\n`;
  assert.ok(change(core(keep(5000), keep(7000)), 'function:f').behaviour.changed > 0);
  const tiers = (n) => `To f:\n  Receive amount as money\n${[10, 20, 30, 40, 50, 60, 70, 80, 90].map((x) => `  When amount is $${x}:\n    Give ${x}\n`).join('')}  When amount is more than $${n}:\n    Give 1\n  Give 0\n`;
  assert.ok(change(core(tiers(200), tiers(300)), 'function:f').behaviour.changed > 0);
  const text = (v) => `To f:\n  Receive s as text\n${[...'bcdefghij'].map((x) => `  When s is "${x}":\n    Give "${x}${x}"\n`).join('')}  When s is "${v}":\n    Give "yes"\n  Give "no"\n`;
  assert.ok(change(core(text('gold'), text('silver')), 'function:f').behaviour.changed > 0);
  assert.ok(change(core(text('g'.repeat(41)), text('h'.repeat(41))), 'function:f').behaviour.changed > 0);
  for (const [k, p] of [['money', '$'], ['whole number', '']]) {
    const neg = (n) => `To f:\n  Receive x as ${k}\n  When x is less than -${p}${n}:\n    Give 1\n  Give 0\n`;
    assert.ok(change(core(neg(50), neg(60)), 'function:f').behaviour.changed > 0, k);
  }
  // A list is tried at the sizes the code asks about.
  const size = (n) => `To f:\n  Receive xs as a list of text\n  When the count of xs is more than ${n}:\n    Give 1\n  Give 0\n`;
  assert.ok(change(core(size(5), size(10)), 'function:f').behaviour.changed > 0);
});

test('Core: a run where every input fails is not called the same answer', () => {
  const bad = (n) => `To f:\n  Receive x as whole number\n  Set y to x / 0\n  Give y + ${n}\n`;
  assert.match(change(core(bad(1), bad(2)), 'function:f').says, /Not run|Not compared/);
});

test('Core: a function is the same function however its name is capitalised, and the file\'s own comes first (13, 14)', () => {
  const fee = (n) => `To Compute Fee:\n  Receive x as whole number\n  Give x + ${n}\n\nTo the base:\n  Give ${n}\n\nTo use it:\n  Receive x as whole number\n  Give compute fee with x\n\nTo add it:\n  Receive x as whole number\n  Give x + base\n`;
  const r = core(fee(1), fee(2));
  assert.equal(change(r, 'function:use it')?.change, 'affected');
  assert.equal(change(r, 'function:add it')?.change, 'affected');
  assert.deepEqual(affectedBy([{ path: 'm.thunder', source: fee(1) }], 'compute fee').functions.map((x) => x.subject), ['use it']);
  const http = (n) => `To Live Rate:\n  Set r to the answer from GET "https://example.com/rate"\n  Give 1\n\nTo price it:\n  Receive x as whole number\n  Give x + live rate + ${n}\n\nWhen someone calls GET /price:\n  Give price it with 1\n`;
  assert.match(change(core(http(1), http(2)), 'function:price it').says, /Not run: it calls another service/);
  assert.ok(coreServiceFacts([{ path: 'm.thunder', source: http(1) }]).routes[0].reach.some((x) => x.subject === 'Live Rate'));
  const two = (n, m) => [['one', n], ['two', m]].map(([f, k]) => ({ path: `src/${f}.thunder`, source: `To fee:\n  Receive x as whole number\n  Give x + ${k}\n\nTo ${f} price:\n  Receive x as whole number\n  Give fee with x\n` }));
  const affected = (x) => x.changes.filter((c) => c.change === 'affected').map((c) => c.subject);
  assert.deepEqual([affected(core(two(1, 100), two(2, 100))), affected(core(two(1, 100), two(1, 200)))], [['one price'], ['two price']]);
});

test('Core: an endpoint answered at another address or method is a risk, not a rename (30)', () => {
  const c = change(core('When someone calls POST /a:\n  Give 1\n', 'When someone calls DELETE /a:\n  Give 1\n'), 'endpoint:DELETE /a');
  assert.equal(c.severity, 'risk');
  assert.match(c.says, /POST \/a is no longer answered/);
});
