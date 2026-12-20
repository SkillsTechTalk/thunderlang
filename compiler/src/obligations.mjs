import { runTests } from './testing.mjs';
import { combineEvidence, evidenceWord } from './evidence-words.mjs';

/** The intent-proof-v1 claim status for an obligation status: one table for the CLI, MCP, and the website. */
export const CLAIM_STATUS = { __proto__: null, verified: 'verified', failed: 'failed', declared: 'planned', unverified: 'needs_verification' };
export const claimStatus = (status) => CLAIM_STATUS[status] ?? 'needs_verification';

/**
 * Fold resolved obligations into an intent-proof-v1 artifact (in place): each claim gets its real status, the names
 * of the tests that ran for it, and its evidence word. Only legacy claims without an id use position.
 */
export function foldObligations(proof, resolved) {
  const fold = (claims, kind) => {
    const ofKind = resolved.obligations.filter((o) => o.kind === kind);
    // Stable ids can be reused. Bind the statement and its declared checks within each kind.
    // A duplicate of the entire key is ambiguous, so never let the last verdict win.
    const key = (id, text, checks) => JSON.stringify([id, text, checks]);
    const byClaim = new Map();
    for (const o of ofKind) {
      const k = key(o.id, o.text, o.verify);
      byClaim.set(k, byClaim.has(k) ? null : o);
    }
    return claims.map((claim, i) => {
      const legacy = claim.id ? null : ofKind[i];
      const k = key(claim.id || legacy?.id, claim.text ?? legacy?.text, claim.evidence ?? legacy?.verify);
      const o = byClaim.get(k);
      if (!o || (!claim.id && o !== legacy)) {
        return { ...claim, status: 'needs_verification', provenBy: null, evidenceLevel: 'unverified', evidenceWord: evidenceWord('unverified') };
      }
      return { ...claim, status: claimStatus(o.status), provenBy: o.provenBy || null, evidenceLevel: o.evidenceLevel, evidenceWord: o.evidenceWord };
    });
  };
  proof.guarantees = fold(proof.guarantees, 'guarantee');
  proof.neverRules = fold(proof.neverRules, 'prohibition');
  return proof;
}

// One binding policy for CLI, MCP, website, and embedding products. A reference
// names a complete test target, not a substring, prose description, or similar name.
// "verified" is scoped to the declared cases; it says nothing about application code.
export function resolveObligations(ast) {
  const tests = runTests(ast);
  const byTarget = new Map();
  for (const result of tests.results) {
    const name = String(result.target).trim();
    const previous = byTarget.get(name);
    byTarget.set(name, { name, pass: (previous?.pass ?? true) && result.pass, cases: (previous?.cases ?? 0) + 1 });
  }
  const build = (kind, claim) => {
    const verify = claim.verify || [];
    const names = [...new Set(verify.map((v) => String(v).trim()))];
    const evidence = names.map((name) => byTarget.get(name) || (name.startsWith('test ') ? byTarget.get(name.slice(5).trim()) : null) || { name, pass: null, cases: 0 });
    const unresolved = evidence.filter((e) => e.pass === null).map((e) => e.name);
    const status = !names.length ? 'unverified'
      : evidence.some((e) => e.pass === false) ? 'failed'
      : unresolved.length ? 'declared' : 'verified';
    // The evidence word (src/evidence-words.mjs): passing named cases are Tested, never Proven; a failed one is
    // Violated; some named cases that ran and some that can't run here is Partially checked.
    const evidenceLevel = combineEvidence(evidence.map((e) => (e.pass === true ? 'tested' : e.pass === false ? 'violated' : 'unverified')));
    return {
      kind, id: claim.id, text: claim.statement, status, evidenceLevel, evidenceWord: evidenceWord(evidenceLevel), verify,
      kinds: [...new Set((claim.verifications || []).map((v) => v.kind).filter((k) => k && k !== 'unclassified'))],
      provenBy: status === 'verified' || status === 'failed' ? evidence.filter((e) => e.pass !== null).map((e) => e.name).join(', ') : null,
      evidence, unresolved,
    };
  };
  const obligations = [
    ...(ast.guarantees || []).map((g) => build('guarantee', g)),
    ...(ast.neverRules || []).map((n) => build('prohibition', n)),
  ];
  const count = (s) => obligations.filter((o) => o.status === s).length;
  const byLevel = (l) => obligations.filter((o) => o.evidenceLevel === l).length;
  return { obligations, tests, verified: count('verified'), declared: count('declared'), unverified: count('unverified'), failed: count('failed'),
    evidence: { tested: byLevel('tested'), partial: byLevel('partial'), unverified: byLevel('unverified'), violated: byLevel('violated') } };
}
