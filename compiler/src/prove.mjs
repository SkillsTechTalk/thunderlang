// Claims checked for every input (thunder prove --solver z3). Node only, and asynchronous: the solver is a program.
//
//   claims file ─┐                        1. can any input happen at all?          no  ─▶ Unverified (nothing to check)
//                ├─▶ one model ─▶ Z3 ──▶  2. does the rule ever get there?          no  ─▶ Unverified (says nothing)
//   the rule ────┘   (claims.mjs)         3. is it true whatever the rule gives?    yes ─▶ Unverified (checks nothing)
//                                         4. can an input break the claim?          no  ─▶ Proven
//                                                                                   yes ─▶ run it in Thunder ─▶ Violated
//
// "Proven" is about the rule as Thunder reads it, for the inputs listed, and no more. An example from Z3 counts only when
// Thunder's own engine, running the rule, breaks the claim too. Anything unclear is Unverified, with the reason.

import { sha256, COMPILER_VERSION } from './emit.mjs';
import { evidenceWord } from './evidence-words.mjs';
import { callersOf, brokenCall, claimModel, claimRunner, claimIdentity, claimHash, claimText, differenceModel, valuesText } from './claims.mjs';
import { ENCODING_VERSION, FALSE } from './verify-model.mjs';
import { askZ3 } from './solver-z3.mjs';
import { example, solver } from './ask-solver.mjs';

export const CLAIMS_PROOF_SCHEMA = 'thunder-claims-proof-v1';
const TRUSTED = ['Thunder\'s reader and checker', `Thunder's model of a rule (${ENCODING_VERSION})`, 'Z3'];

const limitsOf = (model) => [...model.domain, ...model.given.map((g) => g.term)];
const replayed = (r) => ({ values: r.values, answer: r.answer, ...(r.moves ? { moves: r.moves } : {}), ...(r.stops == null ? {} : { stops: r.stops }), line: r.line });

/**
 * Prove a claims file's claims. files: [{ path, source }], set: readClaims(…).claims.
 * opts: { z3: full path, seconds (per question), signal, project }. Never throws for a problem in the rule or the solver.
 */
export async function proveClaims(files, set, { z3 = null, seconds = 10, signal = null, project = null, env } = {}) {
  const model = claimModel(files, set), opts = { seconds, signal };
  const base = (c) => ({ id: c.id, says: c.says, words: c.words ?? claimText(c), hash: c.hash ?? claimHash(set, c), enforce: c.enforce, ...(c.fix ? { fix: c.fix } : {}) });
  const verdict = (c, level, reason, more = {}) => ({ ...base(c), evidenceLevel: level, evidenceWord: evidenceWord(level), reason, example: null, ...more });
  const record = (claims, z) => {
    const count = (l) => claims.filter((c) => c.evidenceLevel === l).length;
    return {
      schema: CLAIMS_PROOF_SCHEMA, compiler: COMPILER_VERSION, rule: { ...set.rule, language: model.language ?? null, line: model.line ?? null },
      status: count('violated') ? 'violated' : count('proven') === claims.length ? 'proven' : 'incomplete',
      solver: z?.version ? { name: 'z3', version: z.version } : null,
      inputs: model.ok ? model.inputs.map((x) => x.says) : [], given: set.given, notes: model.notes ?? [], trusted: TRUSTED,
      scope: model.language && model.language !== 'thunder' ? 'translation' : 'thunder-rule',
      identity: model.ok ? claimIdentity(files, set, model) : null,
      summary: { proven: count('proven'), violated: count('violated'), unverified: count('unverified') }, claims,
    };
  };
  if (!model.ok) return { ...record(set.claims.map((c) => verdict(c, 'unverified', model.reason)), null), problem: { reason: model.reason, file: model.file ?? null, line: model.line ?? null } };
  const z = await solver({ path: z3, project, signal, ...(env ? { env } : {}) });
  if (z.reason) return { ...record(model.claims.map((c) => verdict(c, 'unverified', z.reason)), null), problem: { reason: z.reason, file: null, line: null } };
  const can = limitsOf(model), any = await askZ3(z.path, can, opts), run = claimRunner(model);
  const out = [];
  for (const c of model.claims) {
    if (c.problem) { out.push(verdict(c, 'unverified', c.problem)); continue; }
    if (any.answer === 'no') { out.push(verdict(c, 'unverified', 'No input fits the limits and what is given, so there is nothing to check. Look at "inputs" and "given".', { why: 'empty' })); continue; }
    if (any.answer !== 'yes') { out.push(verdict(c, 'unverified', any.reason)); continue; }
    const hit = await example(z, [...can, c.breaks], model, opts);
    const query = { query: sha256(hit.query) };
    if (hit.answer === 'yes') {
      const r = run(hit.vars);
      if (r.failed || !r.agrees || !r.breaks(c)) { out.push(verdict(c, 'unverified', 'Z3 found an example, but Thunder\'s engine does not agree with it. This is a problem in Thunder, not in your rule. Please report it.', { ...query, why: 'disagreement', disagreement: r.failed ?? r.values })); continue; }
      out.push(verdict(c, 'violated', null, { ...query, example: { ...replayed(r), says: valuesText(model, r.values), replayed: 'thunder' } }));
      continue;
    }
    if (hit.answer !== 'no') { out.push(verdict(c, 'unverified', hit.reason, query)); continue; }
    // Nothing breaks it. Before that counts, it must be a claim that could have been broken.
    const there = await askZ3(z.path, [...can, c.reached], opts);
    if (there.answer === 'no') { out.push(verdict(c, 'unverified', `No input gets as far as "${c.when}", so this claim checks nothing.`, { ...query, why: 'never-reached' })); continue; }
    if (there.answer !== 'yes') { out.push(verdict(c, 'unverified', there.reason, query)); continue; }
    const loose = await askZ3(z.path, [...can, c.free], opts);
    if (loose.answer === 'no') { out.push(verdict(c, 'unverified', 'This would be true whatever the rule answered, so it checks nothing about the rule.', { ...query, why: 'always-true' })); continue; }
    if (loose.answer !== 'yes') { out.push(verdict(c, 'unverified', loose.reason, query)); continue; }
    out.push(verdict(c, 'proven', null, query));
  }
  for (const c of callersOf(files, set, model)) {
    const b = { id: c.id, says: c.says, words: c.words, hash: c.hash, enforce: c.enforce, caller: c.caller, line: c.line }, say = (level, reason, more = {}) => out.push({ ...b, evidenceLevel: level, evidenceWord: evidenceWord(level), reason, example: null, ...more });
    if (c.problem) { say('unverified', c.problem); continue; }
    const hit = await example(z, [...c.model.domain, c.breaks], c.model, opts), query = { query: sha256(hit.query) };
    if (hit.answer === 'yes') { const e = brokenCall(model, c, hit.vars); if (e) say('violated', null, { ...query, example: { ...e, replayed: 'thunder' } }); else say('unverified', 'Z3 found an example, but Thunder\'s engine does not agree with it. This is a problem in Thunder, not in your rule. Please report it.', { ...query, why: 'disagreement' }); continue; }
    if (hit.answer !== 'no') { say('unverified', hit.reason, query); continue; }
    const there = await askZ3(z.path, [...c.model.domain, c.reached], opts);
    if (there.answer === 'yes') say('proven', null, query); else say('unverified', there.answer === 'no' ? `No input gets as far as the call on line ${c.line}, so nothing was checked.` : there.reason, query);
  }
  return record(out, z);
}

/**
 * Do two versions of a rule always answer the same? Gives { status: 'proven' | 'violated' | 'incomplete', example, … }.
 * Both stopping counts as the same; what they say when they stop is not compared.
 */
export async function proveSame(oldFiles, newFiles, oldSet, newSet = oldSet, { z3 = null, seconds = 10, signal = null, project = null, env, compileNew } = {}) {
  const m = differenceModel(oldFiles, newFiles, oldSet, newSet, { compileNew }), opts = { seconds, signal };
  const done = (status, more = {}) => ({
    schema: CLAIMS_PROOF_SCHEMA, compare: true, compiler: COMPILER_VERSION, before: oldSet.rule, after: newSet.rule, status,
    evidenceLevel: { proven: 'proven', violated: 'violated', incomplete: 'unverified' }[status], evidenceWord: evidenceWord({ proven: 'proven', violated: 'violated', incomplete: 'unverified' }[status]),
    solver: null, inputs: m.ok ? m.inputs.map((x) => x.says) : [], given: oldSet.given, notes: m.notes ?? [], trusted: TRUSTED,
    identity: m.ok ? { before: claimIdentity(oldFiles, oldSet, m.before), after: claimIdentity(newFiles, newSet, m.after) } : null, reason: null, example: null, ...more,
  });
  if (!m.ok) return done('incomplete', { reason: m.reason, problem: { reason: m.reason, file: m.file ?? null, line: m.line ?? null, side: m.side } });
  const z = await solver({ path: z3, project, signal, ...(env ? { env } : {}) });
  if (z.reason) return done('incomplete', { reason: z.reason });
  const by = { solver: { name: 'z3', version: z.version } };
  const can = [...m.domain, ...m.given.map((g) => g.term)], any = await askZ3(z.path, can, opts);
  if (any.answer !== 'yes') return done('incomplete', { ...by, reason: any.answer === 'no' ? 'No input fits the limits and what is given, so there is nothing to compare.' : any.reason });
  if (m.differ === FALSE) return done('proven', { ...by, query: null });
  const hit = await example(z, [...can, m.differ], m, opts);
  const query = { ...by, query: sha256(hit.query) };
  if (hit.answer === 'no') return done('proven', query);
  if (hit.answer !== 'yes') return done('incomplete', { ...query, reason: hit.reason });
  const a = claimRunner(m.before)(hit.vars), b = claimRunner(m.after)(hit.vars);
  if (a.failed || b.failed || !a.agrees || !b.agrees || (a.answer === b.answer && (a.stops == null) === (b.stops == null))) return done('incomplete', { ...query, reason: 'Z3 found an example, but Thunder\'s engine does not agree with it. This is a problem in Thunder, not in your rule. Please report it.', why: 'disagreement' });
  return done('violated', { ...query, example: { values: a.values, says: valuesText(m, a.values), before: a.answer ?? `stops: ${a.stops}`, after: b.answer ?? `stops: ${b.stops}`, replayed: 'thunder' } });
}

/** Does a saved record still describe these files? Gives the reasons it does not (an empty list when it does). */
export function staleReasons(saved, files, set) {
  const out = [], model = claimModel(files, set);
  if (saved?.schema !== CLAIMS_PROOF_SCHEMA) return ['It is not a record of proved claims.'];
  if (!model.ok) return [model.reason];
  const now = claimIdentity(files, set, model), was = saved.identity ?? {};
  if (was.claims !== now.claims) out.push('The claims changed.');
  if (was.rule !== now.rule || was.file !== now.file) out.push('The program changed.');
  if (was.encoding !== now.encoding || saved.compiler !== COMPILER_VERSION) out.push('It was made by another version of Thunder.');
  return out;
}
