// One Thunder language: missions written in Thunder's sentences (src/mission-sentences.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseIntent } from '../src/parse.mjs';
import { evaluateDecision } from '../src/runtime.mjs';
import { fileKind } from '../src/core/kind.mjs';
import { upgradeMission, isSentenceMission, conditionToExpr, exprToCondition, nameWords, wordsName } from '../src/mission-sentences.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const CLI = path.join(HERE, '..', 'src', 'cli.mjs');
const model = (src) => JSON.parse(JSON.stringify(parseIntent(src), (k, v) => (k === 'line' || k === 'sourceSpan' ? undefined : v)));

const SAMPLE = `# Invoices
Mission: Duplicate invoice prevention
Goal: one purchase makes exactly one invoice,
  however many times the request arrives
Why: duplicates mean double charges and lost trust
Receive customer as a Customer, order as an Order, and key as an IdempotencyKey
Give an Invoice

Guarantee a repeated request with the same key returns the first invoice
  because retries arrive more than once
  Checked by test InvoiceForKey
Never bill a customer twice for one order

To invoice for key:
  Receive key seen and order approved
  Give ReturnExisting when key seen
  Give Reject when not order approved (unapproved)
  Give CreateNew

Test "retry returns the existing invoice":
  Expect invoice for key with key seen true and order approved true to be ReturnExisting

Test "an unapproved order is rejected":
  Expect invoice for key with key seen false and order approved false to be Reject
`;

test('a mission written in sentences is a mission, and reads as the same model as the older form', () => {
  assert.equal(isSentenceMission(SAMPLE), true);
  assert.equal(fileKind(SAMPLE).kind, 'mission');
  const ast = parseIntent(SAMPLE);
  assert.equal(ast.mission, 'DuplicateInvoicePrevention');
  assert.equal(ast.goal, 'one purchase makes exactly one invoice, however many times the request arrives');
  assert.deepEqual(ast.inputs.map((f) => [f.name, f.type]), [['customer', 'Customer'], ['order', 'Order'], ['key', 'IdempotencyKey']]);
  assert.deepEqual(ast.outputs.map((f) => [f.name, f.type]), [['invoice', 'Invoice']]);
  assert.equal(ast.guarantees[0].because, 'retries arrive more than once');
  assert.deepEqual(ast.guarantees[0].verify, ['test InvoiceForKey']);
  assert.equal(ast.neverRules[0].statement, 'bill a customer twice for one order');
  const dec = ast.decisions[0];
  assert.equal(dec.name, 'InvoiceForKey');
  assert.deepEqual(dec.inputs, ['keySeen', 'orderApproved']);
  assert.deepEqual(dec.rules.map((r) => [r.name, r.when, r.result]), [[null, 'keySeen', 'ReturnExisting'], ['unapproved', 'not orderApproved', 'Reject']]);
  assert.equal(dec.default, 'CreateNew');
  assert.equal(ast.tests.length, 1, 'tests of one decision, one after another, are one test block');
  assert.deepEqual(ast.tests[0].cases.map((c) => [c.name, c.given, c.expect]), [
    ['retry returns the existing invoice', { keySeen: 'true', orderApproved: 'true' }, 'ReturnExisting'],
    ['an unapproved order is rejected', { keySeen: 'false', orderApproved: 'false' }, 'Reject'],
  ]);
  assert.deepEqual(ast.diagnostics.filter((d) => d.level === 'error'), []);
  // Line numbers are the lines the sentences are on.
  assert.equal(ast.guarantees[0].line, 9);
  assert.equal(dec.line, 14);
});

test('the sentence form and the older form of the same mission are the same model', () => {
  const older = `mission DuplicateInvoicePrevention
goal
  one purchase makes exactly one invoice,
  however many times the request arrives
why
  duplicates mean double charges and lost trust
input
  customer: Customer
  order: Order
  key: IdempotencyKey
output
  invoice: Invoice
guarantee a repeated request with the same key returns the first invoice
  because retries arrive more than once
  verify test InvoiceForKey
never bill a customer twice for one order
decision InvoiceForKey
  inputs
    keySeen
    orderApproved
  rule
    when keySeen
    return ReturnExisting
  rule unapproved
    when not orderApproved
    return Reject
  default
    return CreateNew
test InvoiceForKey
  case retry returns the existing invoice
    given keySeen true, orderApproved true
    expect ReturnExisting
  case an unapproved order is rejected
    given keySeen false, orderApproved false
    expect Reject
`;
  assert.deepEqual(model(SAMPLE), model(older));
});

test('a decision written as "To" runs, and a rule without a name still matches', () => {
  const dec = parseIntent(SAMPLE).decisions[0];
  assert.equal(evaluateDecision(dec, { keySeen: true, orderApproved: true }).result, 'ReturnExisting');
  assert.equal(evaluateDecision(dec, { keySeen: true, orderApproved: true }).matched, 'rule 1');
  assert.equal(evaluateDecision(dec, { keySeen: false, orderApproved: false }).result, 'Reject');
  assert.equal(evaluateDecision(dec, { keySeen: false, orderApproved: true }).result, 'CreateNew');
});

test('conditions in words become the expressions decisions run, and back', () => {
  const inputs = ['totalCents', 'isMember', 'tier'];
  assert.equal(conditionToExpr('total cents is at least 5000 and is member is true', inputs), 'totalCents >= 5000 and isMember == true');
  assert.equal(conditionToExpr('tier is not "gold" or total cents is less than 10', inputs), 'tier != "gold" or totalCents < 10');
  assert.equal(conditionToExpr('tier is "is at least"', inputs), 'tier == "is at least"', 'text in quotes is never changed');
  for (const e of ['totalCents >= 5000 and isMember == true', 'tier != "gold" or totalCents < 10', 'totalCents <= 1 and totalCents > 0']) {
    assert.equal(conditionToExpr(exprToCondition(e, inputs), inputs), e);
  }
  assert.equal(nameWords('idempotencyKey'), 'idempotency key');
  assert.equal(wordsName('idempotency key'), 'idempotencyKey');
  assert.equal(nameWords('orderID'), 'orderID', 'a name that would not come back exactly stays as it is');
});

test('older missions upgrade to sentences with exactly the same meaning, and the examples are in sentences', () => {
  const older = path.join(HERE, 'fixtures', 'older-missions');
  const examples = path.join(ROOT, 'examples');
  for (const f of fs.readdirSync(examples).filter((x) => x.endsWith('.thunder'))) {
    const src = fs.readFileSync(path.join(examples, f), 'utf8');
    // A file of architecture blocks alone (service, event) has no mission line, so it has no sentence form yet.
    if (fileKind(src).kind === 'mission' && !upgradeMission(src).notMission) assert.equal(isSentenceMission(src), true, `examples/${f} is written in sentences (thunder upgrade)`);
  }
  let upgraded = 0;
  for (const f of fs.readdirSync(older).filter((x) => x.endsWith('.thunder'))) {
    const src = fs.readFileSync(path.join(older, f), 'utf8');
    if (fileKind(src).kind !== 'mission') continue;
    const up = upgradeMission(src);
    if (up.notMission || !up.changed) continue;
    upgraded++;
    assert.equal(fileKind(up.source).kind, 'mission', f);
    assert.deepEqual(model(up.source), model(src), f);
    assert.equal(upgradeMission(up.source).changed, false, `${f}: upgrading twice changes nothing`);
  }
  assert.equal(upgraded, 4);
});

const OLD = `# Refunds: one per order.
mission RefundOnce   # v2

goal
  Refund an order at most once.

input
  orderId: OrderId
  amountCents: Int

guarantee a refund is paid at most once per order
  because a second refund is lost money   # finance asked for this
  verify by static
    refund table has a unique order id

decision CanRefund
  inputs
    alreadyRefunded
    amountCents
  rule tooMuch
    when amountCents > 50000
    return NeedsApproval
  rule seen
    when alreadyRefunded == true
    return Refuse
  default
    return Refund

test CanRefund
  case a second refund is refused
    given alreadyRefunded true, amountCents 100
    expect Refuse

lifecycle Refund
  state Requested
  state Paid
  transition pay
    from Requested
    to Paid
`;

test('thunder upgrade keeps comments, blank lines, and meaning, and writes the usual blocks in sentences', () => {
  const up = upgradeMission(OLD);
  assert.deepEqual(model(up.source), model(OLD));
  assert.deepEqual(up.kept, []);
  const s = up.source;
  assert.match(s, /^# Refunds: one per order\.$/m);
  assert.match(s, /^Mission: Refund once {3}# v2$/m);
  assert.match(s, /^Goal: Refund an order at most once\.$/m);
  assert.match(s, /^Receive an OrderId and amount cents as a whole number$/m);
  assert.match(s, /^ {2}because a second refund is lost money {3}# finance asked for this$/m);
  assert.match(s, /^ {2}Checked by static$/m);
  assert.match(s, /^To can refund:$/m);
  assert.match(s, /^ {2}Give NeedsApproval when amount cents is more than 50000 \(tooMuch\)$/m);
  assert.match(s, /^Test "a second refund is refused":\n {2}Expect can refund with already refunded true and amount cents 100 to be Refuse$/m);
  assert.match(s, /^Lifecycle Refund:\n {2}State Requested\n {2}State Paid\n {2}Transition pay:\n {4}From Requested\n {4}To Paid$/m);
  assert.doesNotMatch(s, /^(?:mission|goal|input|decision|test|lifecycle)\b/m, 'no block is left in the older form');
});

test('a sentence the compiler cannot read is named, with its line', () => {
  const ast = parseIntent('Mission: Grade\nTo grade:\n  Receive score\n  Set x to 1\n  Give "F"\nTest "top":\n  Expect nothing to be 1\n');
  const errors = ast.diagnostics.filter((d) => d.level === 'error').map((d) => d.message);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /^line 4: .*"Set x to 1"/);
  assert.match(errors[1], /^line 6: .*where the decision is "grade"/);
});

test('the older form still works inside a sentence mission, block by block', () => {
  const mixed = 'Mission: Mixed\nGoal: keep both\ninput\n  orderId: OrderId\nguarantee nothing breaks\n  verify test X\n';
  const ast = parseIntent(mixed);
  assert.equal(ast.mission, 'Mixed');
  assert.deepEqual(ast.inputs.map((f) => f.name), ['orderId']);
  assert.deepEqual(ast.guarantees[0].verify, ['test X']);
});

test('thunder upgrade on the command line: prints, --check, --write', () => {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || '/tmp'), 'tl-upgrade-'));
  const file = path.join(dir, 'Refund.thunder');
  fs.writeFileSync(file, OLD);
  const run = (...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8', cwd: dir });
  assert.match(run('upgrade', file).stdout, /^Mission: Refund once/m);
  assert.equal(run('upgrade', file, '--check').status, 1);
  assert.equal(run('upgrade', file, '--write').status, 0);
  assert.equal(run('upgrade', file, '--check').status, 0);
  const check = run('check', file);
  assert.equal(check.status, 0, check.stdout + check.stderr);
  const t = run('test', file);
  assert.match(t.stdout, /1\/1 passed/);
  assert.equal(run('upgrade', path.join(dir, 'nope.thunder')).status, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});
