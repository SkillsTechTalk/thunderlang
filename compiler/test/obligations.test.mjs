import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIntent } from '../src/parse.mjs';
import { runTests } from '../src/testing.mjs';
import { foldObligations, resolveObligations } from '../src/obligations.mjs';
import { buildProof } from '../src/emit.mjs';
import { toEvidenceEvents } from '../src/evidence.mjs';
const source = `mission Boundary
decision Authorization
  inputs
    age
  rule adult
    when age >= 18
    return Allow
  default
    return Deny
test Authorization
  case adult
    given age 20
    expect Allow
`;
const claim = (references) => resolveObligations(parseIntent(source + '\nguarantee policy holds\n' + references.map((r) => `  verify ${r}\n`).join(''))).obligations[0];
test('only complete target names bind; prose and substrings remain declared', () => {
  assert.equal(claim(['Authorization']).status, 'verified');
  assert.equal(claim(['test Authorization']).status, 'verified');
  for (const ref of ['Auth', 'authorization', 'AuthorizationExtra', 'Authorization security test']) assert.equal(claim([ref]).status, 'declared', ref);
});
test('every reference must resolve; a passing subset is insufficient', () => {
  const r = claim(['Authorization', 'Missing']);
  assert.equal(r.status, 'declared');
  assert.deepEqual(r.unresolved, ['Missing']);
  assert.equal(r.provenBy, null);
});
test('evaluation errors cannot be rescued by a matching fallback', () => {
  const ast = parseIntent(source.replace('age >= 18', 'age >= (').replace('expect Allow', 'expect Deny'));
  assert.equal(runTests(ast).failed, 1);
  assert.match(runTests(ast).results[0].error, /condition failed/);
});
test('no assertion or no cases cannot produce passing evidence', () => {
  assert.equal(runTests(parseIntent(source.replace('    expect Allow', ''))).failed, 1);
  assert.equal(runTests(parseIntent('mission M\ntest Empty\n')).failed, 1);
});
test('invalid lifecycle path fails even if final state matches; explicit invalid is supported', () => {
  const src = `mission M\nlifecycle Order\n  state Draft\n  state Done\n  transition finish\n    from Draft\n    to Done\ntest Order\n  scenario typo\n    events wrong\n    expect Draft\n`;
  assert.equal(runTests(parseIntent(src)).failed, 1);
  assert.equal(runTests(parseIntent(src + '    invalid\n')).passed, 1);
});
test('one failing referenced test dominates missing references', () => {
  const ast = parseIntent(source.replace('expect Allow', 'expect Deny') + '\nguarantee policy holds\n  verify Authorization\n  verify Missing\n');
  assert.equal(resolveObligations(ast).obligations[0].status, 'failed');
});

function record(claims) {
  const ast = parseIntent(source + '\n' + claims);
  return { proof: buildProof(ast, { diagnostics: [], targetsGenerated: [] }), resolved: resolveObligations(ast) };
}

test('a passing check cannot overwrite a failed claim sharing its id', () => {
  const { proof, resolved } = record(`guarantee deny children
  id shared
  verify test Refusal
guarantee allow adults
  id shared
  verify test Authorization
decision Refusal
  inputs
    age
  rule child
    when age < 18
    return Allow
  default
    return Deny
test Refusal
  case child
    given age 12
    expect Deny
`);
  assert.deepEqual(resolved.obligations.map((o) => o.status), ['failed', 'verified']);
  proof.guarantees.reverse();
  foldObligations(proof, resolved);
  assert.deepEqual(proof.guarantees.map((g) => [g.status, g.provenBy]), [['verified', 'Authorization'], ['failed', 'Refusal']]);
  assert.equal(toEvidenceEvents(proof)[0].payload.evidence, 'violated');
});

test('a missing or changed claim clears earlier evidence even when the position still matches', () => {
  const { proof, resolved } = record('guarantee adult\n  id A\n  verify test Authorization\n');
  foldObligations(proof, resolved);
  assert.equal(proof.guarantees[0].status, 'verified');
  const [original] = resolved.obligations;
  for (const obligations of [[], [{ ...original, id: 'B' }], [{ ...original, text: 'minor' }],
    [{ ...original, verify: ['another test'] }], [original, original]]) {
    const fresh = foldObligations(structuredClone(proof), { obligations });
    const [claim] = fresh.guarantees;
    assert.deepEqual([claim.status, claim.provenBy, claim.evidenceLevel, claim.evidenceWord],
      ['needs_verification', null, 'unverified', 'Unverified']);
  }
});

test('legacy idless claims still match by position within their kind when the details agree', () => {
  const { proof, resolved } = record('guarantee adult\n  id A\n  verify Authorization\nnever child\n  id A\n  verify Pending\n');
  delete proof.guarantees[0].id;
  foldObligations(proof, resolved);
  assert.equal(proof.guarantees[0].status, 'verified');
  assert.equal(proof.neverRules[0].status, 'planned');
  proof.guarantees[0].text = 'changed';
  foldObligations(proof, resolved);
  assert.equal(proof.guarantees[0].status, 'needs_verification');
});
