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
import { loopCases, callersOf, brokenCall, claimModel, claimRunner, claimIdentity, claimHash, claimText, differenceModel, valuesText, encodingOf, listScope } from './claims.mjs';
import { ENCODING_VERSION, MOST_ITEMS, FALSE, decimalText, valueOf, not } from './verify-model.mjs';
import { proveAnyLength, coversAnyLength, exampleSet, modelForExamples, ANY_SCOPE, EXAMPLE_MOST } from './list-induction.mjs';
import { askZ3 } from './solver-z3.mjs';
import { example, solver } from './ask-solver.mjs';

export const CLAIMS_PROOF_SCHEMA = 'thunder-claims-proof-v1';
const TRUSTED = ['Thunder\'s reader and checker', `Thunder's model of a rule (${ENCODING_VERSION})`, 'Z3'];
const trustedFor = (model) => (encodingOf(model) === ENCODING_VERSION ? TRUSTED : TRUSTED.map((t) => t.replace(ENCODING_VERSION, encodingOf(model))));

const limitsOf = (model) => [...model.domain, ...model.given.map((g) => g.term)];
/** What a loop's names hold, for a person: "left is $5.00 and paid is $20.00". */
const heldText = (show, vars, texts) => show.map(({ name, value: v }) => {
  const x = valueOf(v.t, vars), size = x < 0n ? -x : x;
  return `${name} is ${v.k === 'yesno' ? (x ? 'yes' : 'no') : v.k === 'text' ? `"${texts.textOf(x)}"` : v.k === 'money' ? `${x < 0n ? '-' : ''}$${decimalText(size, v.scale ?? 0, 2)}` : decimalText(x, v.scale ?? 0)}`;
}).join(', ').replace(/, (?=[^,]*$)/, show.length > 2 ? ', and ' : ' and ');
const LOOP_SAYS = {
  starts: (a, held) => `"${a.text}" is not true before the first round, when ${held}.`,
  keeps: (a, held, then) => `"${a.text}" is not kept by every round. Before a round, ${held}. After it, ${then}.`,
  shrinks: (a, held, then) => (a.text ? `"${a.text}" does not get smaller in every round and stay at 0 or more. Before a round, ${held}. After it, ${then}.` : 'Nothing says why this loop ends. Add "shrinks": a number that gets smaller every round and is never below 0.'),
  fits: (a, held, then) => `"${a.text}" could need more digits than Thunder keeps, because nothing under "keeps" limits it${then ? ` (${held}, then ${then})` : ''}.`,
};
/** Each question about the loops (verify-model.mjs, "loops"), asked. The first one that is not settled is the problem. */
async function checkLoops(model, can, z, opts) {
  const checks = [];
  for (const a of model.loops) {
    if (!a.terms) { checks.push({ line: a.line, what: a.what, text: a.text, result: 'missing', says: LOOP_SAYS[a.what](a) }); continue; }
    const terms = [...can, ...a.terms], hit = await askZ3(z.path, terms, opts), base = { line: a.line, what: a.what, text: a.text, query: sha256(hit.query) };
    opts.keep?.push({ name: `line ${a.line}: ${a.what}${a.text ? ` "${a.text}"` : ''}`, answer: hit.answer, text: hit.query, terms });
    if (hit.answer === 'no') { checks.push({ ...base, result: 'proven' }); continue; }
    if (hit.answer !== 'yes') { checks.push({ ...base, result: 'not settled', says: hit.reason }); continue; }
    const shown = [...a.before, ...(a.after ?? [])], want = varsOf(shown.map((x) => x.value.t));
    const small = await askZ3(z.path, terms, { ...opts, want, smallest: true, seconds: Math.min(opts.seconds ?? 10, 5) }), vars = new Map(small.answer === 'yes' ? small.vars : hit.vars);
    for (const v of want) if (!vars.has(v.id)) vars.set(v.id, v.sort === 'Bool' ? false : 0n);
    checks.push({ ...base, result: 'broken', says: LOOP_SAYS[a.what](a, heldText(a.before, vars, model.texts), a.after ? heldText(a.after, vars, model.texts) : null) });
  }
  return checks;
}
const varsOf = (terms) => { const out = new Map(), seen = new Set(), todo = [...terms]; while (todo.length) { const t = todo.pop(); if (seen.has(t)) continue; seen.add(t); if (t.op === 'var') out.set(t.id, t); else if (t.a) todo.push(...t.a); } return [...out.values()]; };
const replayed = (r) => ({ values: r.values, answer: r.answer, ...(r.moves ? { moves: r.moves } : {}), ...(r.stops == null ? {} : { stops: r.stops }), line: r.line });

/**
 * Prove a claims file's claims. files: [{ path, source }], set: readClaims(…).claims.
 * opts: { z3: full path, seconds (per question), signal, project }. Never throws for a problem in the rule or the solver.
 *
 * A rule with a list is first proved for lists up to a most count, as before ("method": "bounded"). When it loops over the
 * list with For each, each promise is then tried for lists of any length, by a loop invariant Z3 checks (list-induction.mjs):
 * one proved that way says "method": "invariant", and what was kept. A list with no most count is proved only that way;
 * its examples come from lists of up to 4 items, which the Needs allow too, so they are real and run again in Thunder.
 */
export async function proveClaims(files, set, opts = {}) {
  if (opts.model) return proveBounded(files, set, opts);
  const model = claimModel(files, set);
  if (model.ok && !model.lists?.length) return proveBounded(files, set, { ...opts, model });
  if (model.ok) {
    const r = await proveBounded(files, set, { ...opts, model });
    for (const c of r.claims) if (c.scope && !c.caller) c.method = 'bounded';
    if (!r.solver || !r.claims.some((c) => c.method && c.evidenceLevel === 'proven') || !coversAnyLength(files, set)) return r;
    const z = await solver({ path: opts.z3 ?? null, project: opts.project ?? null, signal: opts.signal ?? null, ...(opts.env ? { env: opts.env } : {}) });
    if (z.reason) return r;
    const any = await proveAnyLength(files, set, z, opts);
    r.anyLength = anyLengthRecord(any, model);
    if (!any.ok) return r;
    for (const c of r.claims) if (c.method && c.evidenceLevel === 'proven' && any.claims.get(c.id)?.proven) Object.assign(c, { method: 'invariant', proof: proofOf(any, model) });
    return r;
  }
  // (A rule a loop invariant does not cover at all is refused as before: nothing about a list with no most count is said.)
  if (!model.listBound || !coversAnyLength(files, set)) return proveBounded(files, set, { ...opts, model });
  // A list with no most count (or more than a proof can unroll): only a loop invariant can prove a promise about it.
  const ex = claimModel(files, exampleSet(set, model.listBound));
  if (!ex.ok) return proveBounded(files, set, { ...opts, model });
  const z = await solver({ path: opts.z3 ?? null, project: opts.project ?? null, signal: opts.signal ?? null, ...(opts.env ? { env: opts.env } : {}) });
  if (z.reason) { const r = await proveBounded(files, set, { ...opts, model }); for (const c of r.claims) c.reason = `${z.reason} A list with no most count is proved only by Z3, with a loop invariant. Without Z3, say a most count to test it: Needs the count of ${model.listBound} is at most ${EXAMPLE_MOST}.`; if (r.problem) r.problem.reason = r.claims[0]?.reason ?? r.problem.reason; return r; }
  const any = await proveAnyLength(files, set, z, opts);
  const r = await proveBounded(files, exampleSet(set, model.listBound), { ...opts, model: ex }), wide = ANY_SCOPE(model.listBound), narrow = r.claims.find((c) => c.scope)?.scope ?? null;
  const own = new Map(set.claims.map((c) => [c.id, c]));
  r.claims = r.claims.map((c) => {
    if (c.caller) return { ...c, evidenceLevel: 'unverified', evidenceWord: evidenceWord('unverified'), reason: `Whether callers keep the Needs is not checked for a list with no most count. ${model.reason}`, example: null, why: 'any-length' };
    const mine = { ...c, hash: claimHash(set, own.get(c.id) ?? c), scope: wide, method: 'bounded' };
    if (c.evidenceLevel === 'violated') return mine; // (an example with at most 4 items is one the Needs allow too)
    if (c.evidenceLevel !== 'proven') return { ...mine, scope: narrow };
    if (any.ok && any.claims.get(c.id)?.proven) return { ...mine, method: 'invariant', proof: proofOf(any, model) };
    const why = (any.ok ? any.claims.get(c.id)?.reason ?? 'not checked' : any.reason).replace(/\.$/, '');
    return { ...mine, evidenceLevel: 'unverified', evidenceWord: evidenceWord('unverified'), why: 'longer-lists', provenUpTo: EXAMPLE_MOST,
      reason: `Proven for lists of up to ${EXAMPLE_MOST} items, and not settled for longer ones: ${why}.${any.ok && any.invariant.length ? ` The loop invariant Z3 checked keeps only: ${any.invariant.join('; ')}.` : ''} To prove it for lists up to a most count, say one: Needs the count of ${model.listBound} is at most ${EXAMPLE_MOST}.` };
  });
  // Not settled for longer lists: look for a real example in longer lists, up to the most a proof can unroll.
  const open = r.claims.filter((c) => c.why === 'longer-lists');
  if (open.length) {
    // (The longest list whose ways through the loop can all be followed: each If in the loop doubles them.)
    let deeper = null, dm = null, most = MOST_ITEMS;
    for (; most > EXAMPLE_MOST; most--) { deeper = { ...set, given: [...set.given, `the count of ${model.listBound} is at most ${most}`], claims: set.claims.filter((c) => open.some((o) => o.id === c.id)) }; dm = claimModel(files, deeper); if (dm.ok) break; }
    const d = dm?.ok ? await proveBounded(files, deeper, { ...opts, model: dm }) : null;
    r.claims = r.claims.map((c) => {
      const hit = d?.claims.find((x) => x.id === c.id && !x.caller && x.evidenceLevel === 'violated');
      if (hit) { const { why, provenUpTo, ...rest } = c; return { ...rest, evidenceLevel: 'violated', evidenceWord: evidenceWord('violated'), reason: null, example: hit.example, query: hit.query }; }
      return c.why === 'longer-lists' ? { ...c, reason: c.reason.replace(' To prove it', (d ? ` No example was found in lists of up to ${most} items.` : '') + ' To prove it') } : c;
    });
  }
  const count = (l) => r.claims.filter((c) => c.evidenceLevel === l).length;
  if (any.inputs) r.inputs = any.inputs;
  Object.assign(r, { status: count('violated') ? 'violated' : count('proven') === r.claims.length ? 'proven' : 'incomplete', given: set.given, lists: ex.lists.map((l) => ({ ...l, most: null })), identity: claimIdentity(files, set, ex), summary: { proven: count('proven'), violated: count('violated'), unverified: count('unverified') }, anyLength: anyLengthRecord(any, model) });
  r.notes = [...r.notes, `${model.listBound} can have any count of items. A promise is proven for every length only by a loop invariant Z3 checked; examples are looked for in lists of up to ${EXAMPLE_MOST} items.`];
  return r;
}
/** What the loop invariant proof did, for the record: the line of the loop, what was kept, and what was dropped and why. */
const anyLengthRecord = (any, model) => (any.ok ? { method: 'invariant', line: any.line, kept: any.invariant, dropped: any.dropped, questions: any.questions, proven: [...any.claims].filter(([, v]) => v.proven).map(([k]) => k) } : { method: 'invariant', line: any.line ?? null, reason: any.reason, proven: [] });
const proofOf = (any, model) => ({ method: 'invariant', scope: (model.lists ?? []).map((l) => ANY_SCOPE(l.input)).join(', ') || ANY_SCOPE(model.listBound), line: any.line, invariant: any.invariant, checked: ['starts', 'keeps', 'ends'] });

async function proveBounded(files, set, { z3 = null, seconds = 10, signal = null, project = null, env, keep = null, model: made = null } = {}) {
  // (`model`: one made by claimModel already, for a test that changes it to see a disagreement caught.)
  const model = made ?? claimModel(files, set), opts = { seconds, signal, keep }; let loops = [];
  const scope = model.ok ? listScope(model) : null;
  const base = (c) => ({ id: c.id, says: c.says, words: c.words ?? claimText(c), hash: c.hash ?? claimHash(set, c), enforce: c.enforce, ...(c.fix ? { fix: c.fix } : {}), ...(scope ? { scope } : {}) });
  const verdict = (c, level, reason, more = {}) => ({ ...base(c), evidenceLevel: level, evidenceWord: evidenceWord(level), reason, example: null, ...more });
  const record = (claims, z) => {
    const count = (l) => claims.filter((c) => c.evidenceLevel === l).length;
    return {
      schema: CLAIMS_PROOF_SCHEMA, compiler: COMPILER_VERSION, rule: { ...set.rule, language: model.language ?? null, line: model.line ?? null },
      status: count('violated') ? 'violated' : count('proven') === claims.length ? 'proven' : 'incomplete',
      solver: z?.version ? { name: 'z3', version: z.version } : null,
      inputs: model.ok ? model.inputs.map((x) => x.says) : [], ...(model.lists ? { lists: model.lists } : {}), given: set.given, notes: model.notes ?? [], trusted: trustedFor(model),
      ...(loops.length ? { loops } : {}), scope: model.language && model.language !== 'thunder' ? 'translation' : 'thunder-rule',
      identity: model.ok ? claimIdentity(files, set, model) : null,
      summary: { proven: count('proven'), violated: count('violated'), unverified: count('unverified') }, claims,
    };
  };
  if (!model.ok) return { ...record(set.claims.map((c) => verdict(c, 'unverified', model.reason)), null), problem: { reason: model.reason, file: model.file ?? null, line: model.line ?? null } };
  const z = await solver({ path: z3, project, signal, ...(env ? { env } : {}) });
  if (z.reason) return { ...record(model.claims.map((c) => verdict(c, 'unverified', z.reason)), null), problem: { reason: z.reason, file: null, line: null } };
  const can = limitsOf(model), any = await askZ3(z.path, can, opts), run = claimRunner(model);
  if (model.loops.length && any.answer === 'yes') loops = await checkLoops(model, can, z, opts);
  const weak = loops.find((l) => l.result !== 'proven'), about = weak && `Line ${weak.line}, the loop: ${weak.says}`;
  // A real run that breaks the claim, whatever the loop is said to keep.
  let runs = null; const ran = (c) => { runs ??= loopCases(model).cases.filter((v) => can.every((t) => valueOf(t, v))).map((v) => run(v)); const x = runs.find((y) => !y.failed && y.agrees && y.breaks(c)); return x ? { ...replayed(x), says: valuesText(model, x.values), replayed: 'thunder' } : null; };
  const out = [];
  for (const c of model.claims) {
    if (c.problem) { out.push(verdict(c, 'unverified', c.problem)); continue; }
    if (any.answer === 'no') { out.push(verdict(c, 'unverified', 'No input fits the limits and what is given, so there is nothing to check. Look at "inputs" and "given".', { why: 'empty' })); continue; }
    if (any.answer !== 'yes') { out.push(verdict(c, 'unverified', any.reason)); continue; }
    const hit = await example(z, [...can, c.breaks], model, opts);
    const query = { query: sha256(hit.query) }; keep?.push({ name: `claim ${c.id}`, answer: hit.answer, text: hit.query, terms: [...can, c.breaks] });
    if (hit.answer === 'yes') {
      const r = run(hit.vars);
      // With a loop, an example may only show that what the loop keeps says too little. Thunder ran every round, and decides.
      if (model.loops.length && (r.failed || !r.agrees || !r.breaks(c))) {
        const real = ran(c); if (real) { out.push(verdict(c, 'violated', null, { ...query, example: real })); continue; }
        out.push(verdict(c, 'unverified', about ?? `Line ${model.loops[0].line}, the loop: what it "keeps" is true, but says too little to settle this claim. Add what else stays true in every round.`, { ...query, why: 'loop' })); continue;
      }
      if (r.failed || !r.agrees || !r.breaks(c)) { out.push(verdict(c, 'unverified', 'Z3 found an example, but Thunder\'s engine does not agree with it. This is a problem in Thunder, not in your rule. Please report it.', { ...query, why: 'disagreement', disagreement: r.failed ?? r.values })); continue; }
      out.push(verdict(c, 'violated', null, { ...query, example: { ...replayed(r), says: valuesText(model, r.values), replayed: 'thunder' } }));
      continue;
    }
    if (hit.answer !== 'no') { out.push(verdict(c, 'unverified', hit.reason, query)); continue; }
    if (about) { const real = ran(c); if (real) { out.push(verdict(c, 'violated', null, { ...query, example: real })); continue; } out.push(verdict(c, 'unverified', about, { ...query, why: 'loop' })); continue; }
    // Nothing breaks it. Before that counts, it must be a claim that could have been broken.
    const there = await askZ3(z.path, [...can, c.reached], opts);
    if (there.answer === 'no') { out.push(verdict(c, 'unverified', `No input gets as far as "${c.when}", so this claim checks nothing.`, { ...query, why: 'never-reached' })); continue; }
    if (there.answer !== 'yes') { out.push(verdict(c, 'unverified', there.reason, query)); continue; }
    const loose = await askZ3(z.path, [...can, c.free], opts);
    if (loose.answer === 'no') { out.push(verdict(c, 'unverified', 'This would be true whatever the rule answered, so it checks nothing about the rule.', { ...query, why: 'always-true' })); continue; }
    if (loose.answer !== 'yes') { out.push(verdict(c, 'unverified', loose.reason, query)); continue; }
    out.push(verdict(c, 'proven', null, query));
  }
  // Promises that contradict each other: no answer keeps all of them, for any input the Needs allow. A rule can then keep
  // them only by never answering, so none of them counts as proven, and the report says which ones they are.
  let contract = any.answer === 'no' && model.claims.length ? { needs: 'impossible', says: 'No input meets every Needs line together, so every promise is about nothing. Look at the Needs lines.' } : null;
  const usable = any.answer === 'yes' && model.answerLimits ? model.claims.filter((c) => !c.problem && c.free) : [];
  if (usable.length) {
    const together = (cs) => askZ3(z.path, [...can, ...model.answerLimits, ...cs.map((c) => not(c.free))], opts);
    if ((await together(usable)).answer === 'no') {
      let core = [...usable];
      for (const c of usable) { const less = core.filter((x) => x !== c); if (less.length && (await together(less)).answer === 'no') core = less; }
      const ids = new Set(core.map((c) => c.id)), names = core.map((c) => `"${c.says}"`), list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
      const says = core.length > 1 ? `No answer keeps ${list} together, for any input the Needs allow: these promises contradict each other.` : `No answer keeps ${list}, for any input the Needs allow: the promise contradicts itself.`;
      contract = { promises: 'contradictory', claims: [...ids], says };
      for (const [i, v] of out.entries()) if (ids.has(v.id) && v.evidenceLevel === 'proven') out[i] = { ...v, evidenceLevel: 'unverified', evidenceWord: evidenceWord('unverified'), reason: `${says} Fix the promises first.`, why: 'contradictory' };
    }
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
  return { ...record(out, z), ...(contract ? { contract } : {}) };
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
    solver: null, inputs: m.ok ? m.inputs.map((x) => x.says) : [], given: oldSet.given, notes: m.notes ?? [], trusted: m.ok ? trustedFor(m.before) : TRUSTED,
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
  const out = [], model = modelForExamples(files, set);
  if (saved?.schema !== CLAIMS_PROOF_SCHEMA) return ['It is not a record of proved claims.'];
  if (!model.ok) return [model.reason];
  const now = claimIdentity(files, set, model), was = saved.identity ?? {};
  if (was.claims !== now.claims) out.push('The claims changed.');
  if (was.rule !== now.rule || was.file !== now.file) out.push('The program changed.');
  if (was.encoding !== now.encoding || saved.compiler !== COMPILER_VERSION) out.push('It was made by another version of Thunder.');
  return out;
}
