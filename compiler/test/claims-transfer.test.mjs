// The transfer between two accounts (examples/verification): money is kept, nobody goes below zero, a refusal changes
// nothing, and callers keep what the rule is given. Each way of getting it wrong is caught by the claim about it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readClaims, testClaims } from '../src/claims.mjs';
import { proveClaims } from '../src/prove.mjs';
import { reviewClaims } from '../src/review-claims.mjs';
import { findZ3 } from '../src/solver-z3.mjs';

const HERE = join(dirname(fileURLToPath(import.meta.url)), '../../examples/verification'), read = (f) => readFileSync(join(HERE, f), 'utf8');
const good = read('Transfer.thunder'), set = readClaims(read('Transfer.claims.json')).claims, noZ3 = findZ3().missing ?? false;
const as = (source) => [{ path: 'Transfer.thunder', source }];
const swap = (from, to) => { assert.ok(good.includes(from), from); return good.replace(from, to); };
const levels = (r) => Object.fromEntries(r.claims.map((c) => [c.id, c.evidenceLevel])), broken = (r) => Object.entries(levels(r)).filter(([, l]) => l === 'violated').map(([id]) => id);
const CALLER = 'given, in pay rent', IDS = ['TRANSFER-1', 'TRANSFER-2', 'TRANSFER-3', 'TRANSFER-4', 'TRANSFER-5', CALLER];
const ALL = 'sender - amount and recipient recipient + amount';
const WRONG = [
  ['a credit that is $1 short', swap('recipient recipient + amount', 'recipient recipient + amount - $1'), ['TRANSFER-1', 'TRANSFER-3']],
  ['no check that the sender can pay', swap(' or amount is more than sender', ''), ['TRANSFER-2', 'TRANSFER-4']],
  ['no check for a negative amount', swap('amount is at most $0 or ', ''), ['TRANSFER-4']],
  ['a rule that refuses everything', swap('amount is at most $0 or amount is more than sender', 'amount is at most $0 or amount is more than $0'), ['TRANSFER-3']],
  ['a refusal that keeps the money', swap('accepted no and sender sender and', 'accepted no and sender sender - sender and'), ['TRANSFER-1', 'TRANSFER-5']],
  ['a caller that lets an overdrawn account through', swap('balance is less than $0', 'balance is less than -$20'), [CALLER]],
];

test('the transfer holds on its edges, and each way of getting it wrong breaks the claim about it, with an example that was run', () => {
  assert.ok(good.includes(ALL)); const r = testClaims(as(good), set); assert.deepEqual(levels(r), Object.fromEntries(IDS.map((i) => [i, 'tested'])));
  for (const [what, source, ids] of WRONG) { const w = testClaims(as(source), set), got = broken(w); for (const id of ids) assert.ok(got.includes(id), `${what}: ${JSON.stringify(levels(w))}`); for (const c of w.claims) if (c.evidenceLevel === 'violated') assert.ok(c.examples[0].says && !c.examples.includes(null), what); }
  const caller = testClaims(as(WRONG.at(-1)[1]), set).claims.at(-1); assert.match(caller.examples[0].gave, /sender -\$\d/); assert.equal(caller.enforce, 'block');
});

test('with Z3: all of it proven for every input, and the same wrong versions broken', { skip: noZ3, timeout: 120000 }, async () => {
  const r = await proveClaims(as(good), set); assert.deepEqual(levels(r), Object.fromEntries(IDS.map((i) => [i, 'proven']))); assert.equal(r.status, 'proven');
  for (const [what, source, ids] of WRONG) { const w = await proveClaims(as(source), set); for (const id of ids) assert.ok(broken(w).includes(id), what); for (const c of w.claims) if (c.evidenceLevel === 'violated') assert.equal(c.example.replayed, 'thunder', what); }
});

test('limits in the claims file are promises too; a caller that can\'t be modeled is Unverified, never skipped', () => {
  const rule = 'To half with n1 as whole number:\n  Give n1 rounded down\n', set2 = (inputs, given = []) => readClaims({ schema: 'thunder-claims-v1', rule: { file: 'h.thunder', name: 'half' }, inputs, given, claims: [{ id: 'A', says: 'x', when: 'n1 is 4', then: 'answer is 4' }] }).claims;
  const run = (more, s) => testClaims([{ path: 'h.thunder', source: rule + more }], s).claims.slice(1).map((c) => [c.id, c.evidenceLevel]);
  const limits = set2({ n1: { kind: 'whole number', from: 0, to: 10 } });
  assert.deepEqual(run('\nTo outer with n2 as whole number:\n  Give half with n2\n', limits), [['given, in outer', 'violated']]);
  assert.deepEqual(run('\nTo outer with n2 as whole number:\n  Give 0 when n2 is not between 0 and 10\n  Give half with n2\n', limits), [['given, in outer', 'tested']]);
  assert.deepEqual(run('\nTo outer with n2 as whole number:\n  Give half with n2\n', set2({})), [], 'nothing promised, nothing to keep');
  assert.deepEqual(run('\nTo outer with ns as list of whole number:\n  Set total to 0\n  For each n2 in ns:\n    Increase total by half with n2\n  Give total\n\nSay half with 3\n', limits), [['given, in the main program', 'unverified'], ['given, in outer', 'unverified']]);
});

const LIB = 'Use "fraud-kit" from npm as fraud\n\nTo decide with amount as money:\n  Set score to fraud.score(amount)\n  Give "review" when score is at least 50 or amount is more than $100\n  Give "approve"\n';
const about = (assumes) => readClaims({ schema: 'thunder-claims-v1', rule: { file: 'd.thunder', name: 'decide' }, ...(assumes ? { assumes } : {}), claims: [{ id: 'A', says: 'Large amounts are reviewed', when: 'amount is more than $100', then: 'answer is "review"' }, { id: 'B', says: 'Small amounts are approved', when: 'amount is at most $100', then: 'answer is "approve"' }] });
test('a library is never proven: without an assumption nothing is checked, and with one it is listed, with who says so', { timeout: 60000 }, async () => {
  const files = [{ path: 'd.thunder', source: LIB }], says = (to, kind = 'whole number') => about([{ call: 'fraud.score', gives: { kind, from: 0, to }, source: 'the fraud-kit guide' }]).claims;
  const none = testClaims(files, about(null).claims); assert.deepEqual(none.claims.map((c) => c.evidenceLevel), ['unverified', 'unverified']); assert.match(none.claims[0].reason, /call to a library.*assumes/);
  const any = testClaims(files, says(100)); assert.deepEqual(any.claims.map((c) => c.evidenceLevel), ['tested', 'violated']); assert.match(any.claims[1].examples[0].says, /what fraud\.score answers is 50/);
  assert.ok(any.notes.some((n) => /^Assumed, not checked: fraud\.score always answers a whole number, from 0 to 100\. Says who: the fraud-kit guide\.$/.test(n)), any.notes.join('\n'));
  assert.deepEqual(testClaims(files, says(49)).claims.map((c) => c.evidenceLevel), ['tested', 'tested']);
  assert.notEqual(any.claims[0].hash, testClaims(files, says(49)).claims[0].hash, 'an assumption is part of what was reviewed');
  assert.equal(about([{ call: 'fraud.score', gives: 'whole number' }]).ok, false, 'an assumption without a source is refused');
  assert.match(testClaims(files, about([{ call: 'fraud.other', gives: 'whole number', source: 's' }, ...[{ call: 'fraud.score', gives: 'whole number', source: 's' }]]).claims).claims[0].reason, /does not call it/);
  if (!noZ3) { const p = await proveClaims(files, says(49)); assert.equal(p.status, 'proven'); assert.ok(p.notes.some((n) => /Assumed, not checked/.test(n))); }
});

test('in a review: a caller that stops keeping the promise, and an assumption that is widened, are both risks; the block stands', () => {
  const claims = read('Transfer.claims.json'), files = (source, c = claims) => [{ path: 'Transfer.thunder', source }, { path: 'Transfer.claims.json', source: c }];
  const review = (a, b) => reviewClaims(a, b, new Set(['Transfer.thunder']), (kind, severity, title, where, says, evidence) => ({ kind, severity, title, where, says, evidence }));
  assert.deepEqual(review(files(good), files(`${good}\n# a note\n`)).items, []);
  const r = review(files(good), files(WRONG.at(-1)[1])); assert.equal(r.blocked, true); assert.equal(r.items.length, 1); assert.match(r.items[0].says, /no longer holds: when .*line \d+ gives it .*sender -\$/); assert.ok(r.items[0].where.line > 10);
  const lib = (to) => JSON.stringify({ schema: 'thunder-claims-v1', rule: { file: 'd.thunder', name: 'decide' }, assumes: [{ call: 'fraud.score', gives: { kind: 'whole number', from: 0, to }, source: 's' }], claims: about(null).claims.claims.map(({ enforce, ...c }) => ({ id: c.id, says: c.says, when: c.when, then: c.then })) });
  const w = reviewClaims([{ path: 'd.thunder', source: LIB }, { path: 'd.claims.json', source: lib(100) }], [{ path: 'd.thunder', source: LIB }, { path: 'd.claims.json', source: lib(49) }], new Set(), (kind, severity, title, where, says) => ({ kind, severity, says }));
  assert.ok(w.items.some((i) => i.kind === 'claim-changed' && /what is assumed/.test(i.says)), JSON.stringify(w.items)); assert.ok(w.claims.some((c) => c.evidenceLevel === 'violated'), 'the assumption from before is the one checked');
});

test('a repair that changes the question instead of the rule is refused: the claim from before still decides, and stays broken', () => {
  const strict = read('RefundStrict.thunder'), was = read('RefundStrict.claims.json'), now = JSON.parse(was);
  const make = (kind, severity, title, where, says) => ({ kind, severity, says }), files = (source, claims) => [{ path: 'RefundStrict.thunder', source }, { path: 'RefundStrict.claims.json', source: claims }];
  const review = (source, claims) => reviewClaims(files(read('RefundStrict.thunder').replace('is less than $100', 'is at most $100'), was), files(source, claims), new Set(['RefundStrict.thunder']), make);
  const ways = {
    'leaves the failing input out': { ...now, given: ['amount is not $100'] },
    'asks for less': { ...now, claims: now.claims.map((c) => (c.id === 'REFUND-2' ? { ...c, when: 'amount is between $0 and $99 and days is between 0 and 30' } : c)) },
    'drops the claim': { ...now, claims: now.claims.filter((c) => c.id !== 'REFUND-2') },
    'stops it from blocking': { ...now, enforce: 'report', claims: now.claims.map((c) => ({ ...c, enforce: 'report' })) },
  };
  for (const [what, claims] of Object.entries(ways)) {
    const r = review(strict, JSON.stringify(claims)); assert.equal(r.blocked, true, what);
    assert.ok(r.items.some((i) => i.kind === 'claim-changed'), what); assert.equal(r.claims.find((c) => c.id === 'REFUND-2').evidenceLevel, 'violated', what);
  }
});

test('a broken transfer is told the way a person says it, with an amount people use', () => {
  const files = (source) => [{ path: 'Transfer.thunder', source }, { path: 'Transfer.claims.json', source: read('Transfer.claims.json') }];
  const r = reviewClaims(files(good), files(WRONG[0][1]), new Set(['Transfer.thunder']), (kind, severity, title, where, says, evidence) => ({ title, says, evidence }));
  const kept = r.items.find((i) => i.title === 'Claim TRANSFER-1');
  assert.match(kept.says, /"No money appears or disappears" no longer holds: when amount is \$10\.00 .*, this change takes \$10 from sender and adds \$9 to recipient \(before: takes \$10 from sender and adds \$10 to recipient\)\./);
  assert.deepEqual(kept.evidence.counterexample.moves, { before: 'takes $10 from sender and adds $10 to recipient', after: 'takes $10 from sender and adds $9 to recipient' });
  // An edge that only cents reach keeps its cents: nothing is rounded to look nicer.
  assert.match(r.items.find((i) => i.title === 'Claim TRANSFER-2').says, /amount is \$0\.01/);
});
