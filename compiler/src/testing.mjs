// Execute declared cases against the intent runtime. Passing cases are evidence for
// those inputs, not a proof of every input or of the application's implementation.

import { slug } from './parse.mjs';
import { evaluateDecision, simulateLifecycle } from './runtime.mjs';
import { inferInputTypes, readGiven } from './target-types.mjs';

export const TEST_SCHEMA = 'intent-test-v1';

// Read declared `given` values the way every target is given them (target-types.mjs): each input as its type,
// any other name as written (a plain decimal is a number, true/false a yes/no, else text; quotes are dropped,
// so `given severity "high"` and `given severity high` behave identically).
function coerce(given, types) {
  const out = {};
  for (const [k, raw] of Object.entries(given || {})) out[k] = readGiven(types[k], raw);
  return out;
}

/**
 * Run every `test` block in an AST against its target decision or lifecycle.
 * @returns {{schema, total, passed, failed, results, ok}}
 */
export function runTests(ast, { projectInputs } = {}) {
  const decisions = ast.decisions || [];
  const lifecycles = ast.lifecycles || [];
  const results = [];

  for (const t of ast.tests || []) {
    const dec = decisions.find((d) => slug(d.name) === slug(t.name || ''));
    const lc = lifecycles.find((l) => slug(l.name) === slug(t.name || ''));
    const types = dec ? inferInputTypes(ast, dec) : {};
    if (!t.cases?.length) {
      results.push({ target: t.name, case: '(empty test)', kind: 'unknown', pass: false, error: 'test block has no cases' });
    }
    for (const c of t.cases || []) {
      const label = { target: t.name, case: c.name || `case ${results.length + 1}` };
      if (dec) {
        const inputs = coerce(c.given, types);
        const run = evaluateDecision(dec, inputs, { ast });
        // Only a consumer requesting an explicit projection sees inputs. Keep test and proof JSON unchanged.
        if (projectInputs) label.inputs = projectInputs(inputs);
        const error = !run.ok ? 'a condition failed to evaluate' : c.expect == null ? 'decision case needs an expect assertion' : null;
        const pass = !error && String(run.result) === String(c.expect);
        results.push({ ...label, kind: 'decision', expected: c.expect, actual: run.result, matched: run.matched, pass, ...(error ? { error, note: error } : {}) });
      } else if (lc) {
        const sim = simulateLifecycle(lc, c.events || []);
        const passState = c.expect == null || sim.finalState === c.expect;
        const hasAssertion = c.expect != null || c.expectValid != null;
        const passValid = sim.valid === (c.expectValid ?? true);
        results.push({ ...label, kind: 'lifecycle', expected: c.expect, actual: sim.finalState, valid: sim.valid, expectValid: c.expectValid, pass: hasAssertion && passState && passValid, ...(!hasAssertion ? { error: 'scenario needs an expect, valid, or invalid assertion' } : {}) });
      } else {
        results.push({ ...label, kind: 'unknown', pass: false, error: `no decision or lifecycle named "${t.name}"` });
      }
    }
  }

  const passed = results.filter((r) => r.pass).length;
  return { schema: TEST_SCHEMA, total: results.length, passed, failed: results.length - passed, results, ok: passed === results.length };
}
