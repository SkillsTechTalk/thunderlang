// Finding Z3, and getting an example from it that really answers the question. Shared by prove.mjs (the rule) and
// prove-built.mjs (the code made from it). Node only.

import { valueOf, variable } from './verify-model.mjs';
import { askZ3, findZ3, z3Version } from './solver-z3.mjs';

/** Z3 as { path, version }, or { reason } when it can't be used. */
export async function solver(opts) {
  const z = findZ3(opts); if (z.missing) return { reason: z.missing };
  const v = await z3Version(z.path, { signal: opts.signal }); if (v.reason) return { reason: `${v.reason} (${z.path})` };
  return { path: z.path, version: v.version };
}

/** An input that makes `terms` true, the smallest found in the time there is. The first one is kept if that takes too long. */
export async function example(z, terms, model, opts) {
  const want = model.inputs.flatMap((x) => x.leaves).map((l) => variable(l.id, l.k === 'yesno' ? 'Bool' : 'Int'));
  const first = await askZ3(z.path, terms, { ...opts, want });
  if (first.answer !== 'yes') return first;
  // Text is not made small (its numbers stand for texts), only numbers and yes/no.
  const small = model.inputs.flatMap((x) => x.leaves).filter((l) => l.k !== 'text').map((l) => variable(l.id, l.k === 'yesno' ? 'Bool' : 'Int'));
  const best = await askZ3(z.path, terms, { ...opts, seconds: Math.min(opts.seconds ?? 10, 5), want: small, smallest: true });
  const fill = (vars) => { const m = new Map(vars); for (const v of want) if (!m.has(v.id)) { const l = model.inputs.flatMap((x) => x.leaves).find((y) => y.id === v.id); m.set(v.id, v.sort === 'Bool' ? false : l.oneOf ? l.oneOf[0] : l.lo != null && l.lo > 0n ? l.lo : l.hi != null && l.hi < 0n ? l.hi : 0n); } return m; };
  for (const r of [best, first]) { if (r.answer !== 'yes') continue; const vars = fill(r.vars); if (terms.every((t) => valueOf(t, vars))) return { ...first, vars }; }
  return { ...first, answer: 'wrong', reason: 'Z3\'s example does not fit the question it was asked. This is a problem in Thunder or Z3, not in your rule.' };
}
