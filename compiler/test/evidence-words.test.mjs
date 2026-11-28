// The five evidence words (roadmap 4.5): one vocabulary, one combining rule, and the places that use it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EVIDENCE_LEVELS, EVIDENCE_WORDS, evidenceWord, evidenceMeaning, combineEvidence } from '../src/program.mjs';
import { resolveObligations, foldObligations, claimStatus } from '../src/obligations.mjs';
import { parseIntent } from '../src/parse.mjs';
import { buildProof } from '../src/emit.mjs';
import { toEvidenceEvents } from '../src/evidence.mjs';
import { sameMeaning, renderSame } from '../src/same.mjs';

test('five words, each with one meaning', () => {
  assert.deepEqual(EVIDENCE_LEVELS, ['proven', 'tested', 'partial', 'unverified', 'violated']);
  assert.deepEqual(EVIDENCE_LEVELS.map(evidenceWord), ['Proven', 'Tested', 'Partially checked', 'Unverified', 'Violated']);
  assert.match(evidenceMeaning('tested'), /^Tested: passed on the cases that ran, and only on those$/);
  assert.match(EVIDENCE_WORDS.proven.means, /every possible input/);
  assert.equal(evidenceWord('verified'), null);
});

test('combining: a failed part decides; all Proven stays Proven; Tested never becomes Proven', () => {
  assert.equal(combineEvidence([]), 'unverified');
  assert.equal(combineEvidence(['proven', 'proven']), 'proven');
  assert.equal(combineEvidence(['proven', 'tested', 'tested']), 'tested');
  assert.equal(combineEvidence(['tested', 'unverified']), 'partial');
  assert.equal(combineEvidence(['partial', 'tested']), 'partial');
  assert.equal(combineEvidence(['unverified', 'unverified']), 'unverified');
  assert.equal(combineEvidence(['tested', 'violated', 'proven']), 'violated');
});

const MISSION = `mission Gate

guarantee open when enabled
  verify test GateDecision

guarantee closed when off
  verify test GateDecision
  verify test external load test

guarantee wrong one
  verify test WrongDecision

guarantee nothing behind it

decision GateDecision
  inputs
    enabled
  rule on
    when enabled == true
    return Open
  default
    return Closed

decision WrongDecision
  inputs
    enabled
  rule on
    when enabled == true
    return Open
  default
    return Closed

verify
  load test

test GateDecision
  case on
    given enabled true
    expect Open

test WrongDecision
  case on
    given enabled true
    expect Closed
`;

test('obligations: Tested, Partially checked, Violated, Unverified, with counts', () => {
  const r = resolveObligations(parseIntent(MISSION));
  const level = (text) => r.obligations.find((o) => o.text === text);
  assert.equal(level('open when enabled').evidenceLevel, 'tested');
  assert.equal(level('open when enabled').evidenceWord, 'Tested');
  assert.equal(level('closed when off').evidenceLevel, 'partial');
  assert.equal(level('wrong one').evidenceLevel, 'violated');
  assert.equal(level('nothing behind it').evidenceLevel, 'unverified');
  assert.deepEqual(r.evidence, { tested: 1, partial: 1, unverified: 1, violated: 1 });
});

test('an evidence record: each claim carries its word; a mission-wide verify block does not make every guarantee "planned"', () => {
  const ast = parseIntent(MISSION);
  const fresh = buildProof(ast, { sourceFile: 'g.thunder', sourceHash: 'sha256:00', targetsRequested: [], targetsGenerated: [], diagnostics: [], generatedAt: 'now' });
  assert.equal(fresh.guarantees.find((g) => g.text === 'nothing behind it').status, 'needs_verification');
  const proof = foldObligations(fresh, resolveObligations(ast));
  assert.deepEqual(proof.guarantees.map((g) => [g.status, g.evidenceWord]), [
    ['verified', 'Tested'], ['planned', 'Partially checked'], ['failed', 'Violated'], ['needs_verification', 'Unverified'],
  ]);
  assert.equal(claimStatus('declared'), 'planned');
  const [event] = toEvidenceEvents(proof);
  assert.deepEqual(event.payload.claims.map((c) => c.evidence), ['tested', 'partial', 'violated', 'unverified']);
  assert.equal(event.payload.evidence, 'violated');
});

test('thunder same: running rules on edge cases is Tested and says so; reading steps alone is Partially checked', () => {
  const rule = (limit) => [{ path: 'fee.py', source: `def fee(total):\n    if total >= ${limit}:\n        return "free"\n    return "paid"\n` }];
  const same = sameMeaning(rule(50), rule(50));
  assert.equal(same.evidence, 'tested');
  assert.equal(same.items[0].evidence, 'tested');
  assert.match(renderSame(same), /^Same meaning\. Tested \(answers compared on edge cases, not every input\)\./);
  const diff = sameMeaning(rule(50), rule(60));
  assert.equal(diff.evidence, 'violated');
});
