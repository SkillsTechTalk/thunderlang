import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIntent } from '../src/parse.mjs';
import { runTests } from '../src/testing.mjs';
import { buildConformance } from '../src/conformance.mjs';

test('conformance shows the actual typed inputs, with no new values in ordinary test reports', () => {
  const ast = parseIntent(`mission Refunds
input
  code: Secret
data customer.id
  classification pii
decision Refund
  inputs
    cents
    onTime
    code
  rule eligible
    when onTime and cents <= 10000 and code > 0
    return Approve
  default
    return Review
test Refund
  case at limit
    given cents 10000, onTime true, code 1234, id 98765, customer.id 12345, paymentToken 45678, note "hidden"
    expect Approve
  case late
    given cents 0, onTime false
    expect Review
`);
  assert.deepEqual(buildConformance(ast).cases[0].inputs, {});
  const report = buildConformance(ast, { showInputs: true });
  assert.equal(report.semanticFailures, 0);
  const masked = '[redacted]';
  assert.deepEqual(report.cases.map((c) => c.inputs), [
    { cents: 10000, onTime: true, code: masked, id: masked, 'customer.id': masked, paymentToken: masked, note: masked },
    { cents: 0, onTime: false },
  ]);
  assert.ok(runTests(ast).results.every((r) => !Object.hasOwn(r, 'inputs')));
});
