// The two demos in examples/demos, in their quick form (Node only; Z3 when it is installed), and the longer journal
// run on a small journal. Each script checks its own results and exits 1 when one is not as expected.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { journalRun, money, oneWay, toCents } from '../../examples/demos/thunder.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..'), DEMOS = join(ROOT, 'examples/demos');
const demo = (file, ...args) => spawnSync(process.execPath, [join(DEMOS, file), ...args], { encoding: 'utf8', env: { ...process.env, THUNDER_CLI: join(ROOT, 'compiler/src/cli.mjs') } });

test('the one-way refund rule the demo makes is the copy kept in the compiler tests', () => {
  const strong = readFileSync(join(ROOT, 'examples/verification/RefundPromises.thunder'), 'utf8');
  assert.equal(oneWay(strong), readFileSync(join(ROOT, 'compiler/test/fixtures/promise-gaps/RefundOneWay.thunder'), 'utf8'));
});

test('the refund demo: the one change passes on three promises, is shown as open, and is caught by the fourth', { timeout: 120000 }, () => {
  const r = demo('refund-boundary.mjs', '--quick');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /3 tests: 3 passed, 0 failed/);
  assert.match(r.stdout, /When amount is \$100\.00 and days is 30, refund gives "review"\. Your promises also allow "approve"\./);
  assert.match(r.stdout, /FAIL {2}\$100\.00 is approved up to day 30/);
  assert.match(r.stdout, /✔ Every step gave the expected result/);
  assert.doesNotMatch(r.stdout, /✘ Not as expected/);
});

test('the journal demo: one language writes, the next reads it back after a restart and adds to it', { timeout: 120000 }, () => {
  const r = demo('expense-journal.mjs', '--quick');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /The program stops\. TypeScript starts, reads the file the last run saved/);
  assert.match(r.stdout, /6 expenses, 5 for food\n\s+Food: \$103\.02\n\s+All: \$144\.27/);
  assert.match(r.stdout, /took turns on one file/);
});

test('the longer journal run checks every run, restarts clean, and compares the copies', { timeout: 180000 }, () => {
  const r = demo('journal-workload.mjs', '--entries', '200', '--runs', '4', '--targets', 'engine,typescript');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /8 runs \(4 repeated, 2 after the clean restart, 2 on copies\) in [\d.]+ s; 0 failed\./);
  assert.match(r.stdout, /The journal ended with 206 expenses/);
});

test('the journal worked out without the compiler: cents, commas, and the first run', () => {
  assert.equal(money(toCents('1234567.8') + toCents('0.25')), '$1,234,568.05');
  const first = journalRun([]);
  assert.equal(first.says, '4 expenses, 3 for food\nFood: $78.32\nAll: $119.57\nLatest: Lunch 1 on 2026-12-04\nFirst note: paid in cash\n');
  assert.equal(journalRun(first.after).after.length, 5);
});
