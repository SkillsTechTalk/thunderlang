// The receipts example in examples/receipts: scanner receipts merged so that the delivery order does not matter.
// The expected results here are worked out by hand from the three batches, not taken from another program:
//   batches A, B, C together hold ids 101 (7, 5), 102 (7, 3) and (7, 8), 103 (9, 4), 104 (9, 2), 105 (7, 1).
//   102 has two different receipts, so it is disputed and left out: product 7 = 5 + 1 = 6, product 9 = 4 + 2 = 6.
//   With the first receipt winning, A first keeps (7, 3) for 102 (7 = 9), and B first keeps (7, 8) (7 = 14).
// THUNDER_RECEIPTS_ORACLE=<path to a Python oracle> also checks that the oracle prints exactly the same result.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findZ3 } from '../src/solver-z3.mjs';
import { compileCore } from '../src/core/index.mjs';
import { checkEngine } from '../src/ir-check.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), CLI = join(HERE, '../src/cli.mjs');
const EXAMPLE = join(HERE, '../../examples/receipts');
const cli = (args, cwd, env = {}) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...env } });
// Each run gets its own copy of the example, so nothing is written into the repository.
const inCopy = (fn) => { const d = mkdtempSync(join(tmpdir(), 'thunder-receipts-')); try { cpSync(EXAMPLE, d, { recursive: true }); return fn(d); } finally { rmSync(d, { recursive: true, force: true }); } };

const RESULT = '([(7, 6), (9, 6)], [102])';
const ORDERS = ['ABC', 'ACB', 'BAC', 'BCA', 'CAB', 'CBA'];
const SAYS = [
  'Each delivery order, merged: ([(product, total), …], [disputed id, …])',
  ...ORDERS.map((o) => `  ${o}: ${RESULT}`),
  `Two scanners, synced: ${RESULT}`,
  `Synced the other way: ${RESULT}`,
  RESULT,
  '',
].join('\n');
const PROMISES = ['TWO-BYTE-VALUE-1', 'TWO-BYTE-VALUE-2', 'TWO-BYTE-VALUE-3', 'FOUR-BYTE-VALUE-1', 'FOUR-BYTE-VALUE-2', 'FOUR-BYTE-VALUE-3', 'FOUR-BYTE-VALUE-4', 'FOUR-BYTE-VALUE-5',
  'COMBINE-1', 'COMBINE-2', 'COMBINE-3', 'COMBINE-4', 'COMBINE-5', 'STATE-AFTER-1', 'STATE-AFTER-2'];
const levelsOf = (out) => [...out.matchAll(/^ {2}. (\w+)\s+([A-Z0-9-]+) /gm)].map((m) => [m[2], m[1]]);

test('every delivery order of the three batches gives the same totals and disputed ids, on the engine and in Python', { timeout: 120000 }, () => inCopy((d) => {
  const engine = cli(['run', 'receipts.thunder', '--engine', 'thunder'], d);
  assert.equal(engine.status, 0, engine.stdout + engine.stderr);
  assert.equal(engine.stdout, SAYS);
  const python = cli(['run', 'receipts.thunder'], d);
  assert.equal(python.status, 0, python.stdout + python.stderr);
  assert.equal(python.stdout, SAYS);
}));

test('the first-receipt-wins merge gives 9 or 14 for product 7, depending on the order', { timeout: 60000 }, () => inCopy((d) => {
  const r = cli(['run', 'first-wins.thunder', '--engine', 'thunder'], d);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /A then B then C: product 7 = 9\n/);
  assert.match(r.stdout, /B then A then C: product 7 = 14\n/);
}));

test('the example\'s own tests pass: decoding, refusals, duplicates, disputes, syncing, and the full device', { timeout: 120000 }, () => inCopy((d) => {
  const r = cli(['test', '.'], d);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /14 tests: 14 passed, 0 failed/);
  assert.match(r.stdout, /PASS {2}a full device refuses a new id and is left as it was/);
  assert.match(r.stdout, /PASS {2}with the first receipt winning, the total depends on the delivery order/);
  assert.match(r.stdout, /None was broken on these calls/);
}));

test('without Z3, every promise holds on the edge cases tried', { timeout: 120000 }, () => inCopy((d) => {
  const r = cli(['prove', 'receipts.thunder'], d);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(levelsOf(r.stdout), PROMISES.map((p) => [p, 'Tested']));
}));

const z3 = findZ3();
test('with Z3, every promise is proved: the bytes for every input, the merge of two states for every pair, and one id\'s receipts for up to 6 of them in any order', { skip: z3.missing ? 'Z3 is not installed' : false, timeout: 180000 }, () => inCopy((d) => {
  const r = cli(['prove', 'receipts.thunder', '--solver', 'z3'], d);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(levelsOf(r.stdout), PROMISES.map((p) => [p, 'Proven']));
  assert.match(r.stdout, /Only for lists of up to 5 items \(rest\)\. A longer list is not covered\./);
}));

const ORACLE = process.env.THUNDER_RECEIPTS_ORACLE;
test('the owner\'s oracle prints exactly the result written here, and the program\'s last line is the same', { skip: ORACLE ? false : 'set THUNDER_RECEIPTS_ORACLE to the oracle\'s path to compare', timeout: 60000 }, () => inCopy((d) => {
  const oracle = spawnSync('python3', ['-I', ORACLE], { encoding: 'utf8' });
  assert.equal(oracle.status, 0, oracle.stdout + oracle.stderr);
  assert.equal(oracle.stdout, `${RESULT}\n`);
  const engine = cli(['run', 'receipts.thunder', '--engine', 'thunder'], d);
  assert.equal(engine.stdout.trimEnd().split('\n').at(-1), oracle.stdout.trimEnd());
}));

// A field named "Id" is "id_" in Python (id is a Python name). The reference said it as "id :" and so disagreed with the engine.
test('the reference and the engine say a record with an "Id" field the same way', () => {
  const r = compileCore('A Receipt has:\n  Id is whole number\n\nTo make with n as whole number:\n  Give a Receipt with id n\n', { file: 'r.thunder' });
  assert.equal(r.ok, true);
  assert.deepEqual(checkEngine(r, { runs: 20 }).map((x) => [x.name, x.result]), [['make', 'same']]);
});
