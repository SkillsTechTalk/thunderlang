// What "Break a rule" runs, in the browser: the same checks as `thunder prove` without a solver, and the compiler.
// Loaded only when the page needs it.
import { testClaims, readClaims, claimModel, exampleTest } from '../../../../compiler/src/claims.mjs';
import { compileCore, parseCore } from '../../../../compiler/src/core/index.mjs';
import { testInProcess } from '../../../../compiler/src/core/engine-core.mjs';

/** The first example a person would recognize: one without a number below zero, when there is one. */
const plainest = (examples) => examples.find((e) => !Object.values(e.values).some((v) => String(v).startsWith('-'))) ?? examples[0] ?? null;

const testPasses = (source, test) => testInProcess({ results: [{ ...compileCore(`${source}\n${test}`, { file: 'Rule.thunder' }), kind: 'source' }] }).status === 0;

/** Run the claims against a version of the rule, here and now. `original` is the rule as it should be. */
export function checkRule(rule, source, original = rule.source) {
  const files = [{ path: rule.file, source }], set = readClaims(JSON.stringify(rule.claims)).claims, r = testClaims(files, set);
  if (!r.ok) return { ok: false, problem: r.reason ?? 'The rule could not be checked.' };
  const model = claimModel(files, set);
  return {
    ok: true, tried: r.checked, all: r.all,
    claims: r.claims.map((c) => {
      const example = c.evidenceLevel === 'violated' ? plainest(c.examples) : null, test = example ? exampleTest(model, c.id, example)?.text ?? null : null;
      // The test is run on both versions before the page says anything about it.
      return { id: c.id, says: c.says, words: c.words, level: c.evidenceLevel, broken: c.broken ?? 0, example, test, testBites: test ? !testPasses(source, test) && testPasses(original, test) : null };
    }),
  };
}

/** The picture: each way a payment can end, and the line that answers it (null when nothing does yet). */
function waysIn(source) {
  const body = parseCore(source).body ?? [], thing = body.find((x) => x.alts?.length), choice = body.find((x) => x.k === 'func')?.body?.find((x) => x.k === 'depending');
  if (!thing || !choice) return [];
  const lines = source.split('\n'), said = (c) => { const give = c?.body.find((x) => x.k === 'give'); return give ? lines[give.line - 1].trim() : null; };
  return thing.alts.map((a) => ({ name: a.text, gives: said(choice.cases.find((c) => c.alt === a.name)) ?? said(choice.otherwise && { body: choice.otherwise }) }));
}

/** What the compiler says about the payment program as it is typed. */
export function checkPayment(source) {
  const r = compileCore(source, { file: 'Payment.thunder' }), problem = r.diagnostics.find((d) => d.severity === 'error') ?? null;
  return { ok: r.ok, problem, ways: waysIn(source), pending: /^\s+Pending\s*$/m.test(source), code: r.ok ? (r.python ?? '').split('\n').filter((l) => /^(def |    )/.test(l)).filter((l) => !/__thunder_/.test(l)).map((l) => l.replace(/\s+# thunder:\d+$/, '')).join('\n').replace(/^[\s\S]*?(?=def )/, '') : null };
}
