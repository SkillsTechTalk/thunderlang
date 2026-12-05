// A change that makes a rule ask about a new fact (if is_member:) is the commonest business-rule change. Both versions
// are run on cases over every fact either one uses; the version that doesn't use a fact ignores it, as its code does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { thunderReview } from '../src/review.mjs';

const review = (before, after, path = 'code.py') => thunderReview([{ path, source: before }], [{ path, source: after }]);
const B = 'def refund(amount, within_window, is_member):\n    if amount <= 100 and within_window:\n        return "Approve"\n    return "Review"\n';

test('a rule that now asks about a fact says so, with a case run on both versions', () => {
  const r = review(B, 'def refund(amount, within_window, is_member):\n    if is_member:\n        return "Approve"\n    if amount <= 100 and within_window:\n        return "Approve"\n    return "Review"\n');
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].severity, 'meaning');
  assert.match(r.items[0].says, /^Refund: now also depends on is member\. When .*is member, it now gives Approve \(was Review\)\.$/);
});

test('a new input, a dropped condition, and TypeScript', () => {
  const vip = review(B, 'def refund(amount, within_window, is_member, vip):\n    if vip:\n        return "Approve"\n    if amount <= 100 and within_window:\n        return "Approve"\n    return "Review"\n');
  assert.match(vip.items[0].says, /now also depends on vip\. When .*vip, it now gives Approve \(was Review\)/);
  const dropped = review(B, 'def refund(amount, within_window, is_member):\n    if amount <= 100:\n        return "Approve"\n    return "Review"\n');
  assert.match(dropped.items[0].says, /no longer depends on within window\. When .*not within window, it now gives Approve \(was Review\)/);
  const ts = review('export function fee(total: number, isMember: boolean): number {\n  if (total >= 50) {\n    return 0;\n  }\n  return 5;\n}\n',
    'export function fee(total: number, isMember: boolean): number {\n  if (isMember) {\n    return 0;\n  }\n  if (total >= 50) {\n    return 0;\n  }\n  return 5;\n}\n', 'code.ts');
  assert.match(ts.items[0].says, /^Fee: now also depends on is member\. When total is \d+ and is member, it now gives 0 \(was 5\)\.$/);
});

test('an input added but never asked about changes no answer: the same, tested', () => {
  const r = review(B, 'def refund(amount, within_window, is_member, note):\n    if amount <= 100 and within_window:\n        return "Approve"\n    return "Review"\n');
  assert.equal(r.summary.meaning, 0);
  assert.match(r.items[0].says, /the answers are the same: Tested on all \d+ edge cases/);
});

test('the same rule in another language: a limit on the other side of its number is found, across languages', () => {
  const py = 'def late_fee(days_late):\n    if days_late <= 0:\n        return 0\n    if days_late <= 7:\n        return 2\n    return 10\n';
  const go = 'package fees\n\nfunc LateFee(daysLate int) int {\n\tif daysLate <= 0 {\n\t\treturn 0\n\t}\n\tif daysLate < 7 {\n\t\treturn 2\n\t}\n\treturn 10\n}\n';
  const r = thunderReview([{ path: 'fees.py', source: py }], [{ path: 'fees.go', source: go }]);
  const it = r.items.find((x) => x.severity === 'meaning');
  assert.equal(it.says, 'Late fee: at 7 days late, the limit between 2 and 10 changed sides: 2 is now for less than 7 (was 7 or less).');
  assert.deepEqual({ ...it.evidence.counterexample, values: undefined }, { facts: 'days late is 7', before: '2', after: '10', values: undefined });
});
