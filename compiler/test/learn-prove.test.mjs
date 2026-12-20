// "Break a rule" (/learn/prove): everything the page promises happens when it is run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RULES, PAYMENT, changed } from '../../src/app/learn/prove/lesson.mjs';
import { checkRule, checkPayment } from '../../src/app/learn/prove/check.mjs';
import { answerFor, readClaims } from '../src/claims.mjs';

for (const rule of RULES) {
  test(`${rule.id}: the rule holds as it is, and the question's answer is the rule's answer`, () => {
    const r = checkRule(rule, rule.source); assert.ok(r.ok, r.problem); assert.ok(r.claims.every((c) => c.level === 'tested'), 'nothing is called Proven without a solver');
    const a = answerFor([{ path: rule.file, source: rule.source }], readClaims(JSON.stringify(rule.claims)).claims, rule.ask.values); assert.match(JSON.stringify(a), new RegExp(`"${rule.ask.right}"`)); assert.ok(rule.ask.choices.includes(rule.ask.right));
  });
  for (const change of rule.changes) test(`${rule.id}, ${change.id}: breaks exactly the promises the page says, each with a test that fails now and passes when put back`, () => {
    const source = changed(rule, change); assert.notEqual(source, rule.source);
    const r = checkRule(rule, source); assert.deepEqual(r.claims.filter((c) => c.level === 'violated').map((c) => c.id), change.breaks);
    for (const c of r.claims.filter((x) => x.level === 'violated')) { assert.ok(c.example?.says); assert.doesNotMatch(c.example.says, /is -/); assert.match(c.test, /^Test "/); assert.equal(c.testBites, true); }
  });
}

test('payment: a new outcome stops the program until it is answered', () => {
  assert.equal(checkPayment(PAYMENT.source).ok, true);
  const added = PAYMENT.source.replace(PAYMENT.outcome.find, PAYMENT.outcome.replace), r = checkPayment(added); assert.equal(r.ok, false); assert.equal(r.problem.code, 'TC215'); assert.match(r.problem.message, /pending/);
  assert.deepEqual(r.ways.map((w) => [w.name, !!w.gives]), [['Successful', true], ['Declined', true], ['Pending', false]], 'the picture shows the missing answer');
  const done = checkPayment(added.replace(PAYMENT.answer.find, PAYMENT.answer.replace)); assert.equal(done.ok, true); assert.match(done.code, /^def describe/); assert.match(done.code, /Waiting for the bank/); assert.equal(done.pending, true);
});
