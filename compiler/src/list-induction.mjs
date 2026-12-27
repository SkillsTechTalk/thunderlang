// Promises about a list of any length (thunder prove --solver z3). Node only: Z3 is a program.
//
// A proof that unrolls a For each loop covers lists up to a most count ("for lists of up to 4 items"). This one covers a
// list of any length, for the loop Thunder programs use:
//
//   Set total to 0                       a loop invariant: something true after any number of items k
//   For each score in scores:              starts   true before the first item (k = 0)
//     If score is above 0:                 keeps    one more item, any the Needs allow, leaves it true (k + 1)
//       Increase total by score            ends     at k = the count of the list, it gives the promise
//   Give total
//
// The invariant is never assumed. Candidates are made mechanically: each promise, as it would be if the list ended where
// the loop is now, and a few plain facts about each value the loop changes ("total is at least 0"). Z3 checks that each
// one starts true; then that every round keeps it, given the others still kept (a candidate that fails is dropped, and
// the rest are checked again). Only what survives is used at the end, where each promise is checked by Z3 as usual.
// A candidate Z3 does not settle is dropped, never kept. When a promise is not proven this way, the result is the one
// for lists up to a most count (prove.mjs), or "not checked", with the reason.
//
// No example comes from here: the model knows only a list's count and sum, so an example is found, and run again in
// Thunder, on lists up to a most count (prove.mjs).

import { claimModel } from './claims.mjs';
export { EXAMPLE_MOST, ANY_SCOPE, exampleSet, modelForExamples } from './claims.mjs';
import { not, and, or } from './verify-model.mjs';
import { askZ3 } from './solver-z3.mjs';

/** Is this a rule a loop invariant can cover: a For each loop over a list, with only steps that are followed? No solver. */
export function coversAnyLength(files, set) {
  const m = claimModel(files, set, { induction: { chosen: null } });
  return m.ok && m.induction.instances.length > 0;
}

/**
 * Try to prove each claim for lists of any length. z: { path } (Z3). Gives
 *   { ok: true, line, invariant: [text], dropped: [{ text, why }], claims: Map(id -> { proven, reason }), questions }
 * or { ok: false, reason, line, covered }: `covered` is false when the rule is not one this covers at all (no For each loop
 * over the list, or a step it does not follow), and true when it is, but the proof could not be made.
 */
export async function proveAnyLength(files, set, z, { seconds = 10, signal = null } = {}) {
  const opts = { seconds, signal };
  const first = claimModel(files, set, { induction: { chosen: null } });
  if (!first.ok) return { ok: false, reason: first.reason, line: first.line ?? null };
  const h = first.induction;
  const inputs = first.inputs.map((x) => x.says);
  if (!h.instances.length) return { ok: false, inputs, reason: 'There is no For each loop over the list.', line: null };
  const can = [...first.domain, ...first.given.map((g) => g.term)];
  let questions = 0;
  const ask = async (terms) => { questions++; return askZ3(z.path, terms, opts); };
  const any = await ask(can);
  if (any.answer !== 'yes') return { ok: false, covered: true, inputs, reason: any.answer === 'no' ? 'No input fits the Needs lines.' : any.reason, line: h.instances[0].line };

  // Every candidate, by its key; one that is missing anywhere (it could not be read there) is not one.
  const all = new Map(), places = h.instances.flatMap((i) => [i.init.c, i.now.c, ...i.after.map((a) => a.c)]);
  for (const c of places[0]) all.set(c.key, c);
  for (const p of places) for (const key of [...all.keys()]) if (!p.some((c) => c.key === key)) all.delete(key);
  const termOf = (list, key) => list.find((c) => c.key === key).term;
  const chosen = new Set(all.keys()), dropped = [];
  const drop = (key, why) => { chosen.delete(key); dropped.push({ text: all.get(key).text, why }); };

  // 1. starts: true before the first item.
  for (const key of [...chosen]) for (const i of h.instances) {
    if (!chosen.has(key)) break;
    const r = await ask([...can, i.init.pc, not(termOf(i.init.c, key))]);
    if (r.answer !== 'no') drop(key, r.answer === 'yes' ? 'not true before the first item' : `not settled: ${r.reason}`);
  }
  // 2. keeps: a round that starts with every chosen candidate true ends with each one true. Repeat until none is dropped.
  for (let changed = true, round = 0; changed && round < 50; round++) {
    changed = false;
    for (const key of [...chosen]) {
      for (const i of h.instances) {
        const kept = [...chosen].map((k) => termOf(i.now.c, k));
        const broken = or(...i.after.map((a) => and(a.p, not(termOf(a.c, key)))));
        const r = await ask([...can, i.now.head, ...kept, broken]);
        if (r.answer !== 'no') { drop(key, r.answer === 'yes' ? 'not kept by every round' : `not settled: ${r.reason}`); changed = true; break; }
      }
    }
  }
  // 3. ends: the rule's steps after the loop, knowing only what was kept, and each promise checked as usual.
  const last = claimModel(files, set, { induction: { chosen } });
  if (!last.ok) return { ok: false, covered: true, inputs, reason: last.reason, line: last.line ?? null };
  const end = [...last.domain, ...last.given.map((g) => g.term)], claims = new Map();
  for (const c of last.claims) {
    if (c.problem) { claims.set(c.id, { proven: false, reason: c.problem }); continue; }
    const r = await ask([...end, c.breaks]);
    claims.set(c.id, r.answer === 'no' ? { proven: true } : { proven: false, reason: r.answer === 'yes' ? 'what the loop is known to keep does not settle it' : r.reason });
  }
  return { ok: true, covered: true, inputs, line: h.instances[0].line, invariant: [...chosen].map((k) => all.get(k).text), dropped, claims, questions };
}
