// A value that may be nothing: once the program asks, Thunder knows. Every accepted program also runs, on every engine
// in core-engines' list (see core-run), so what the checker promises is what happens.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { engineForCalls } from '../src/core/engine-core.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs');
const ORDER = 'A Order has:\n  Discount is optional money\n  Total is money\n\n';
const ok = (src) => { const k = compileCore(src); assert.deepEqual(k.diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.line}: ${d.message}`), [], src); return k; };
const no = (src, line, code = 'TC305') => { const k = compileCore(src); assert.deepEqual(k.diagnostics.filter((d) => d.severity === 'error').map((d) => [d.code, d.line]), [[code, line]], src); assert.match(k.diagnostics[0].hint, /say what to do then first/); };
const F = (body, head = 'Receive order as Order') => `${ORDER}To f:\n  ${head}\n${body}`;

test('after asking, the value is there: If, Otherwise, Give … when, and, or, not, when … otherwise, Set', () => {
  ok(F("  If order's discount is not nothing:\n    Give order's discount + $1\n  Give $0\n"));
  ok(F("  If order's discount is nothing:\n    Give $0\n  Otherwise:\n    Give order's discount + $1\n"));
  ok(F("  Give $0 when order's discount is nothing\n  Give order's discount + $1\n"));
  ok(F("  If order's discount is nothing:\n    Stop with \"no\"\n  Give order's discount + $1\n"));
  ok(F("  Give yes when order's discount is not nothing and order's discount + $1 is more than $2\n  Give no\n"));
  ok(F("  Give no when order's discount is nothing or order's discount + $1 is less than $2\n  Give yes\n"));
  ok(F("  If not (order's discount is nothing):\n    Give order's discount + $1\n  Give $0\n"));
  ok(F("  If order's discount is nothing or order's total is $0:\n    Give $0\n  Give order's discount + $1\n"));
  ok(F('  If d is nothing:\n    Set d to $0\n  Give d + $1\n', 'Receive d as optional money'));
  ok(F('  Give ($0 when d is nothing otherwise d + $1)\n', 'Receive d as optional money'));
  ok(F('  If d is $5:\n    Give d + $1\n  Give $0\n', 'Receive d as optional money'));
});

test('without asking, or when it may have changed since, it is refused', () => {
  no(F("  Give order's discount + $1\n"), 7);
  no(F("  If order's discount is nothing:\n    Set order's total to $0\n  Give order's discount + $1\n"), 9);
  no(F("  If order's discount is nothing or order's total is $0:\n    Give $0 when order's total is $0\n  Give order's discount + $1\n"), 9);
  no(F("  If order's discount is not nothing and order's total is $0:\n    Give $0\n  Give order's discount + $1\n"), 9);
  no(F("  Give $0 when order's discount is nothing\n  Set order's discount to nothing\n  Give order's discount + $1\n"), 9);
  // The same record under another name, and a function that may change it.
  no(F("  Give $0 when order's discount is nothing\n  Set other to order\n  Set other's discount to nothing\n  Give order's discount + $1\n"), 10);
  no(`${ORDER}To clear:\n  Receive order as Order\n  Set order's discount to nothing\n  Give yes\n\nTo f:\n  Receive order as Order\n  Give $0 when order's discount is nothing\n  Set done to clear with order\n  Give order's discount + $1\n`, 14);
  no(F('  Give $0 when d is nothing\n  Repeat 2 times:\n    Set total to d + $1\n    Set d to nothing\n  Give total\n', 'Receive d as optional money'), 9);
});

test('a chain of records is followed to its end', () => {
  const k = ok(`A Node has:\n  Value is whole number\n  Next is optional Node\n\nTo total with start as optional Node:\n  Set sum to 0\n  Set current to start\n  Repeat while current is not nothing:\n    Increase sum by current's value\n    Set current to current's next\n  Give sum\n\nTest "two nodes":\n  Set last to a Node with value 2\n  Expect total with (a Node with value 1 and next last) to be 3\n  Expect total with nothing to be 0\n`);
  const e = engineForCalls({ results: [k] }); e.test(e.mods[0], k.program.body.find((b) => b.k === 'test'));
});

test('the program runs as it was checked', () => {
  const k = ok(F("  Give $0 when order's discount is nothing\n  Give order's discount + $1\n\nTest \"both\":\n  Expect f with (a Order with total $9) to be $0\n  Expect f with (a Order with total $9 and discount $2) to be $3\n"));
  const e = engineForCalls({ results: [k] }); e.test(e.mods[0], k.program.body.find((b) => b.k === 'test'));
});

const strict = (src) => ok(src).looseEnds.map((d) => [d.code, d.line]);
test('strict: values that may be nothing, steps that can fail, and stops nobody handles', () => {
  assert.deepEqual(strict(F("  Give order's discount is more than $1\n")), [['TC601', 7]]);
  assert.deepEqual(strict(F("  Give no when order's discount is nothing\n  Give order's discount is more than $1\n")), []);
  assert.deepEqual(strict('To f with d as optional money:\n  Give g with d\n\nTo g with m as money:\n  Give m\n'), [['TC601', 2]]);
  assert.deepEqual(strict('To f with t as text:\n  Give t as whole number\n'), [['TC602', 2]]);
  assert.deepEqual(strict('To f with t as text:\n  Set n to 0\n  Set n to t as whole number\n  If this fails:\n    Give 0\n  Give n\n'), []);
  assert.deepEqual(strict('To f with n as whole number:\n  Give n as text\n'), [], 'a whole number is always text');
  assert.deepEqual(strict('To f with prices as map of text to money:\n  Give prices at "tea"\n'), [['TC602', 2]]);
  assert.deepEqual(strict('To f with prices as map of text to money:\n  Give prices at "tea" otherwise $0\n'), []);
  const stop = 'To pay with m as money:\n  If m is negative:\n    Stop with "no"\n  Give m\n\nTo twice with m as money:\n  Give (pay with m) * 2\n\n';
  assert.deepEqual(strict(`${stop}say twice with $1\n`), [['TC603', 9]], 'said where the program starts, not in each function between');
  assert.deepEqual(strict(`${stop}say twice with $1\nIf this fails:\n  say error\n`), []);
  assert.deepEqual(strict(`${stop}Test "refused":\n  Expect pay with -$1 to fail\n`), []);
});

test('thunder check --strict: exit code, words, and JSON; without it nothing changes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-strict-')), file = join(dir, 'a.thunder');
  try {
    writeFileSync(file, 'To f with t as text:\n  Give t as whole number\n');
    const run = (...a) => spawnSync(process.execPath, [CLI, 'check', file, ...a], { encoding: 'utf8' });
    assert.equal(run().status, 0);
    const r = run('--strict'); assert.equal(r.status, 1); assert.match(r.stderr, /line 2: Not every text is a whole number[\s\S]*If this fails:[\s\S]*\[TC602\][\s\S]*1 place/);
    const j = JSON.parse(run('--strict', '--json').stdout); assert.deepEqual([j.ok, j.files[0].diagnostics[0].code, j.files[0].diagnostics[0].severity], [false, 'TC602', 'warning']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('one function for every kind that fits: checked again with the kinds each call gives, and a mix is refused in strict mode', () => {
  const larger = 'To larger with one, two:\n  Give one when one is more than two\n  Give two\n\n', most = `${larger}To most with one, two, three:\n  Give larger with one and (larger with two and three)\n\n`;
  const check = (src) => { const k = compileCore(src, { strict: true }); assert.deepEqual(k.diagnostics, [], src); return k.looseEnds.map((d) => [d.code, d.line, d.related?.[0].line]); };
  assert.deepEqual(check(`${larger}say larger with 3 and 4\nsay larger with $3 and $4\nsay larger with "a" and "b"\n`), []);
  assert.deepEqual(check(`${larger}say larger with $3 and "tea"\n`), [['TC604', 5, 2]]);
  assert.deepEqual(check(`${most}say most with $1, $2, and $3\n`), []);
  assert.deepEqual(check(`${larger}To add tip with bill:\n  Give bill + $1\n\nsay add tip with 5\nsay add tip with $5\n`), [['TC604', 8, 6]]);
  assert.match(compileCore(`${larger}say larger with $3 and "tea"\n`, { strict: true }).looseEnds[0].message, /"larger" can't work with money and text\./);
  assert.deepEqual(compileCore(`${larger}say larger with $3 and "tea"\n`).looseEnds, [], 'only when asked');
});

test('values handed to a function may be listed as people list them: with $1, $2, and $3', () => {
  const k = compileCore('To total with a1, b1, and c1:\n  Give a1 + b1 + c1\n\nTest "lists":\n  Expect total with 1, 2, and 3 to be 6\n  Expect total with 1, 2, 3 to be 6\n  Expect total with 1 and 2 and 3 to be 6\n');
  assert.deepEqual(k.diagnostics, []);
});
