import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIntent } from '../src/parse.mjs';
import { semanticDiagnostics } from '../src/emit.mjs';
import { evaluateDecision } from '../src/runtime.mjs';
import { findDecisionCases, MAX_CASES, MAX_WORK } from '../src/decision-cases.mjs';

const decision = (lines) => parseIntent(['mission M', ...lines].join('\n')).decisions[0];
const codes = (r) => r.findings.map((f) => f.code).sort();

const REFUND = [
  'decision Refund',
  '  inputs', '    amount', '    days',
  '  rule late', '    when days > 30', '    return Deny',
  '  rule small', '    when amount <= 50', '    return Approve',
  '  rule large', '    when amount > 50', '    return Review',
];

test('a decision whose rules cover every case without overlap has no findings', () => {
  const r = findDecisionCases(decision([
    'decision Tier', '  inputs', '    total',
    '  rule gold', '    when total >= 100', '    return Gold',
    '  rule basic', '    when total < 100', '    return Basic',
  ]));
  assert.equal(r.complete, true);
  assert.deepEqual(r.findings, []);
});

test('a case no rule covers is shown with a real example when there is no default', () => {
  const r = findDecisionCases(decision([
    'decision Discount', '  inputs', '    total', '    member',
    '  rule members', '    when member == true and total >= 100', '    return Twenty',
    '  rule guests', '    when member == false', '    return None',
  ]));
  const gap = r.findings.find((f) => f.code === 'IL-DEC-007');
  assert.ok(gap, 'gap reported');
  assert.equal(gap.example.member, true);
  assert.ok(gap.example.total < 100);
  assert.equal(evaluateDecision(decision([
    'decision Discount', '  inputs', '    total', '    member',
    '  rule members', '    when member == true and total >= 100', '    return Twenty',
    '  rule guests', '    when member == false', '    return None',
  ]), gap.example).undecided, true, 'the runtime agrees: no answer for this case');
  assert.match(gap.message, /no rule covers the case member is true and total is \d+/);
});

test('a default means no gap', () => {
  const r = findDecisionCases(decision([...REFUND.slice(0, 7), '  default', '    return Review']));
  assert.ok(!codes(r).includes('IL-DEC-007'));
});

test('a rule hidden by earlier rules never applies (certain when every case was tried)', () => {
  const r = findDecisionCases(decision([
    'decision Shipping', '  inputs', '    weight',
    '  rule light', '    when weight < 10', '    return Cheap',
    '  rule heavy', '    when weight >= 10', '    return Costly',
    '  rule tiny', '    when weight < 1', '    return Free',
  ]));
  assert.equal(r.complete, true);
  const dead = r.findings.find((f) => f.code === 'IL-DEC-006');
  assert.equal(dead.rule, 'tiny');
  assert.match(dead.message, /caught first by an earlier rule/);
  assert.ok(!codes(r).includes('IL-DEC-009'), 'a dead rule is not also reported as an overlap');
});

test('a condition that can never be true is reported as such', () => {
  const r = findDecisionCases(decision([
    'decision D', '  inputs', '    age',
    '  rule odd', '    when age > 65 and age < 18', '    return Odd',
    '  default', '    return Normal',
  ]));
  assert.match(r.findings.find((f) => f.code === 'IL-DEC-006').message, /No input makes "age > 65 and age < 18" true/);
});

test('a rule that lets through a case a later refusal would stop is a warning, with an example', () => {
  const r = findDecisionCases(decision([
    'decision Access', '  inputs', '    member', '    banned',
    '  rule members', '    when member == true', '    return Allow',
    '  rule banned', '    when banned == true', '    return Deny',
    '  default', '    return Deny',
  ]));
  const f = r.findings.find((x) => x.code === 'IL-DEC-005');
  assert.deepEqual(f.rules, ['members', 'banned']);
  assert.deepEqual(f.example, { member: true, banned: true });
  assert.match(f.message, /the answer is Allow, not Deny/);
});

test('refusals listed first are rule order doing its job: one quiet note, not a warning', () => {
  const r = findDecisionCases(decision([...REFUND, '  default', '    return Review']));
  assert.deepEqual(codes(r), ['IL-DEC-009']);
  assert.match(r.findings[0].message, /rule order decides/);
});

test('names: a value no rule names is tried too', () => {
  const r = findDecisionCases(decision([
    'decision Route', '  inputs', '    region',
    '  rule eu', '    when region in [EU, UK]', '    return Frankfurt',
    '  rule us', '    when region == US', '    return Virginia',
  ]));
  const gap = r.findings.find((f) => f.code === 'IL-DEC-007');
  assert.equal(gap.example.region, null);
  assert.match(gap.message, /region is something no rule names/);
});

test('arithmetic or two inputs compared: real findings still shown, and the check says it may be incomplete', () => {
  const r = findDecisionCases(decision([
    'decision Spend', '  inputs', '    cost', '    budget', '    approved',
    '  rule affordable', '    when cost <= budget', '    return Allow',
    '  rule approved', '    when approved == true', '    return Allow',
    '  default', '    return Deny',
  ]));
  assert.equal(r.complete, false);
  assert.ok(codes(r).includes('IL-DEC-008'));
  assert.ok(!codes(r).includes('IL-DEC-006'), 'never claims a rule is dead when not every case was tried');
});

test('prose conditions are skipped, not guessed at', () => {
  const r = findDecisionCases(decision([
    'decision E', '  rule ok', '    when all prerequisites completed', '    return Eligible', '  default', '    return No',
  ]));
  assert.ok(r.skipped);
  assert.deepEqual(r.findings, []);
});

test('too many cases: says so instead of trying part of them', () => {
  const lines = ['decision Big', '  inputs', ...Array.from({ length: 8 }, (_, i) => `    v${i}`)];
  for (let i = 0; i < 8; i++) lines.push(`  rule r${i}`, `    when v${i} > ${i} and v${i} < ${i + 10}`, '    return Yes');
  const r = findDecisionCases(decision([...lines, '  default', '    return No']));
  assert.equal(r.skipped, 'too many cases');
  assert.equal(r.findings[0].code, 'IL-DEC-008');
  assert.match(r.findings[0].message, new RegExp(`the limit is ${MAX_CASES}`));
});

test('"100 < amount" reads the same as "amount > 100"', () => {
  const a = findDecisionCases(decision(['decision A', '  inputs', '    amount', '  rule big', '    when 100 < amount', '    return Big', '  rule all', '    when amount > 100', '    return Huge', '  default', '    return Small']));
  assert.equal(a.complete, true);
  assert.equal(a.findings.find((f) => f.code === 'IL-DEC-006').rule, 'all');
});

test('findings reach thunder check as warnings and notes, never errors', () => {
  const d = semanticDiagnostics(parseIntent(['mission M', 'decision Access', '  inputs', '    member', '    banned',
    '  rule members', '    when member == true', '    return Allow',
    '  rule banned', '    when banned == true', '    return Deny',
    '  default', '    return Deny'].join('\n')));
  const f = d.find((x) => x.code === 'IL-DEC-005');
  assert.equal(f.level, 'warning');
  assert.ok(f.why);
  assert.deepEqual(f.example, { member: true, banned: true });
  assert.equal(d.filter((x) => x.level === 'error').length, 0);
});

test('an overlap a test already pins is on purpose: a note naming the test, not a warning', () => {
  const dec = decision([
    'decision Access', '  inputs', '    member', '    banned',
    '  rule members', '    when member == true', '    return Allow',
    '  rule banned', '    when banned == true', '    return Deny',
    '  default', '    return Deny',
  ]);
  const r = findDecisionCases(dec, { tests: [{ name: 'members win', given: { member: 'true', banned: 'true' }, expect: 'Allow' }] });
  assert.deepEqual(codes(r), ['IL-DEC-009']);
  assert.match(r.findings[0].message, /Test "members win" says this is on purpose/);
  const wrong = findDecisionCases(dec, { tests: [{ name: 'banned lose', given: { member: 'true', banned: 'true' }, expect: 'Deny' }] });
  assert.ok(codes(wrong).includes('IL-DEC-005'), 'a test expecting the other answer does not pin it');
});

test('a mission written in sentences is quoted back in its own words, and its tests pin overlaps', () => {
  const ast = parseIntent([
    'Mission: Invoice once',
    '',
    'To invoice for key:',
    '  Receive key seen and order approved',
    '  Give ReturnExisting when key seen is true (replay)',
    '  Give Reject when order approved is false (unapproved)',
    '  Give CreateNew',
  ].join('\n'));
  const d = semanticDiagnostics(ast).find((x) => x.code === 'IL-DEC-005');
  assert.ok(d, 'unpinned: a warning');
  assert.match(d.message, /Decision "invoice for key": rule "replay" lets through a case that rule "unapproved" would refuse\. When key seen is true and order approved is false/);
});

test('many rules over many cases: stops at a work budget so the editor stays fast', () => {
  const lines = ['decision Wide', '  inputs', '    a', '    b', '    c'];
  for (let i = 0; i < 100; i++) lines.push(`  rule r${i}`, `    when a > ${i % 7} and b <= ${(i % 7) * 10} or c == ${i % 7}`, '    return Yes');
  const dec = decision([...lines, '  default', '    return No']);
  const t = performance.now();
  const r = findDecisionCases(dec);
  assert.ok(performance.now() - t < 200, 'returns quickly');
  assert.equal(r.skipped, 'too many cases');
  assert.match(r.findings[0].message, /more than Thunder tries at once/);
  assert.ok(MAX_WORK >= MAX_CASES);
});

test('a rule that compares two inputs is tried with real numbers, so an overlap with it is found and its example runs', () => {
  const dec = decision(['decision Pay', '  inputs', '    spend', '    budget', '    blocked', '  rule inBudget', '    when budget >= spend', '    return Allow',
    '  rule stopped', '    when blocked == true', '    return Deny', '  default', '    return Review']);
  const f = findDecisionCases(dec).findings.find((x) => x.code === 'IL-DEC-005');
  assert.ok(f, 'the rule that lets a blocked payment through is named');
  assert.equal(typeof f.example.spend, 'number'); assert.equal(typeof f.example.budget, 'number');
  assert.equal(evaluateDecision(dec, f.example).matched, 'inBudget');
});
