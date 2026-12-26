// What a rule's promises leave open (thunder prove <file> --complete). Node only: Z3 is a program.
//
// A promise can say what an answer may be ("when the answer is approve, days is at most 30") and still not say what it
// must be. This asks the promises alone, without the rule's steps, for every input the Needs lines allow:
//
//   Needs + kinds ─┐                            no input at all?                       ─▶ impossible
//                  ├─▶ for each answer A:       an input where two answers keep them?  ─▶ more than one allowed answer
//   Promises ──────┘   "A keeps every promise"  an input where no answer keeps them?   ─▶ no allowed answer
//                                               none of these                          ─▶ one answer for every valid input
//
// The rule's steps are left out on purpose: they always give one answer, so they would hide the question. They are used
// only to list the answers (each answer the rule gives, written out, and each one a promise names; or yes and no) and to
// run the rule on an input that was found, to say which answer it chose. An answer worked out from the inputs is not a
// short list, so it is refused, with the reason. A gap is information, not a fault: a promise may leave room on purpose.
//
// Without Z3 the same questions are asked on edge cases. That can show an input, never that there is none.

import { claimModel, claimRunner, edgeCases, valuesText, valuesFor, baseKind } from './claims.mjs';
import { NotModeled, TRUE, and, not, partsOf, valueOf, decimalText, decimalOf, int, bool } from './verify-model.mjs';
import { askZ3 } from './solver-z3.mjs';
import { example, solver } from './ask-solver.mjs';

export const GAPS_SCHEMA = 'thunder-promise-gaps-v1';
export const GAP_VERDICTS = ['impossible', 'no-answer', 'several-answers', 'one-answer', 'not-checked'];
const VERDICT_WORDS = { __proto__: null, impossible: 'Impossible', 'no-answer': 'No allowed answer', 'several-answers': 'More than one allowed answer', 'one-answer': 'One answer for every valid input', 'not-checked': 'Not checked' };
export const gapWord = (v) => VERDICT_WORDS[v] ?? v;

// ── The answers to look at ──────────────────────────────────────────────────────────────────────────────────────

const fixed = (v) => ['text', 'whole', 'number', 'money', 'yesno'].includes(v?.k) && (v.t.op === 'int' || v.t.op === 'bool');
const valueKey = (v) => (v.k === 'yesno' ? `yesno:${v.t.v}` : v.k === 'text' ? `text:${v.t.v}` : `${v.k === 'money' ? 'money' : 'n'}:${decimalText(v.t.v, v.scale ?? 0)}`);
/** A value written in a promise ("approve", 30, $100, yes), as the model's value, or null. */
function literal(e, texts) {
  if (e?.k === 'paren') return literal(e.e, texts);
  if (e?.k === 'str' && e.parts.every((p) => typeof p === 'string')) return { k: 'text', t: int(texts.id(e.parts.join(''))) };
  if (e?.k === 'bool') return { k: 'yesno', t: bool(e.v) };
  const neg = e?.k === 'neg', n = neg ? e.e : e;
  if (n?.k === 'num' || n?.k === 'money') { const d = decimalOf(n.text); if (!d) return null; const v = neg ? -d.v : d.v; return { k: n.k === 'money' ? 'money' : n.whole ? 'whole' : 'number', t: int(v), scale: d.scale, max: v < 0n ? -v : v }; }
  return null;
}
/** Each value a condition compares `the answer` with: "the answer is X", "is not X", "is in [X, Y]". */
function namedAnswers(e, texts, out = []) {
  const seen = new Set();
  const isAnswer = (x) => x?.k === 'name' && x.name === 'answer';
  const go = (x) => {
    if (!x || typeof x !== 'object' || seen.has(x)) return; seen.add(x);
    if (Array.isArray(x)) { x.forEach(go); return; }
    if (x.k === 'cmp' && (x.op === '==' || x.op === '!=')) { const lit = isAnswer(x.l) ? literal(x.r, texts) : isAnswer(x.r) ? literal(x.l, texts) : null; if (lit) out.push(lit); }
    if (x.k === 'contains' && isAnswer(x.r) && x.l?.k === 'list') for (const i of x.l.items ?? []) { const lit = literal(i, texts); if (lit) out.push(lit); }
    for (const [k, v] of Object.entries(x)) if (!['type', 'ref', 'record'].includes(k)) go(v);
  };
  go(e);
  return out;
}

/** The answers to compare: { answers: [value], from } or { problem, line }. */
function answersOf(model) {
  const gives = model.paths.filter((p) => p.stops == null);
  if (!gives.length) return { problem: `${model.func.text} never gives an answer: every way through it stops.` };
  if (gives.every((p) => p.gives?.k === 'yesno')) return { answers: [{ k: 'yesno', t: TRUE }, { k: 'yesno', t: bool(false) }], from: 'yes-or-no' };
  const worked = gives.find((p) => !fixed(p.gives));
  if (worked) return { problem: `Line ${worked.line} gives ${worked.gives?.k === 'record' ? 'a record' : 'a value worked out from the inputs'}, not one of a few answers written out. This check compares answers like "approve" and "review", or yes and no.`, line: worked.line };
  const all = [...gives.map((p) => p.gives), ...model.claims.flatMap((c) => [c.when_, c.want].filter(Boolean).flatMap((x) => namedAnswers(x.func.body[0].e, model.texts)))];
  const kinds = new Set(all.map((v) => (v.k === 'money' ? 'money' : v.k === 'text' || v.k === 'yesno' ? v.k : 'n')));
  if (kinds.size > 1) return { problem: 'The rule and its promises name answers of different kinds, so there is no one list of answers to compare.' };
  const answers = [], keys = new Set();
  for (const v of all) { const k = valueKey(v); if (!keys.has(k)) { keys.add(k); answers.push(v); } }
  return { answers, from: answers.length > new Set(gives.map((p) => valueKey(p.gives))).size ? 'rule-and-promises' : 'rule' };
}
/** An answer as people read it ("approve" in quotes, yes, $100.00, 30), and as a report or a test writes it. */
const shown = (v, texts) => (v.k === 'yesno' ? (v.t.v ? 'yes' : 'no') : v.k === 'text' ? `"${texts.textOf(v.t.v)}"` : v.k === 'money' ? `$${decimalText(v.t.v, v.scale ?? 0, 2)}` : decimalText(v.t.v, v.scale ?? 0));
const said = (v, texts) => (v.k === 'text' ? texts.textOf(v.t.v) : shown(v, texts));

// ── The questions ───────────────────────────────────────────────────────────────────────────────────────────────

/** "Answer A keeps this promise", for every input at once. */
function keeps(model, c, a) {
  const p = { when: TRUE, gives: a, stops: null };
  const w = c.when_ ? model.truth(c.when_, p) : TRUE, t = model.truth(c.want, { ...p, when: w });
  return c.then != null ? not(and(w, not(t))) : not(t);
}

/** The input the report shows, of those that answer a question: on the edges of the rule where one does, else the solver's. */
function edgeInput(model, terms, cases, named) {
  let best = null, score = -1;
  for (const v of cases) {
    if (!terms.every((t) => valueOf(t, v))) continue;
    const s = [...v.values()].filter((x) => typeof x === 'bigint' && x !== 0n && named.has(x)).length;
    if (s >= score) { best = v; score = s; }
  }
  return score > 0 ? best : null;
}

/**
 * What the promises of one set leave open. files: [{ path, source }], set: a claims set (inline or a claims file).
 * opts: { useSolver: true for Z3, z3, seconds, signal, project, env }. Never throws for a problem in the rule or the solver.
 */
export async function promiseGaps(files, set, { useSolver = false, z3 = null, seconds = 10, signal = null, project = null, env } = {}) {
  const model = claimModel(files, set);
  const promises = set.claims.map((c) => ({ id: c.id, says: c.says, ...(c.line ? { line: c.line } : {}) }));
  const base = { schema: GAPS_SCHEMA, rule: { file: set.rule.file, name: set.rule.name, line: model.line ?? null, language: model.language ?? null }, needs: set.given, promises, answers: [], answersFrom: null, inputs: model.ok ? model.inputs.map((x) => x.says) : [], ...(model.lists ? { lists: model.lists } : {}), checkedBy: null, solver: null, several: [], noAnswer: null, notes: [], reason: null };
  const notChecked = (reason, more = {}) => ({ ...base, ...more, verdict: 'not-checked', reason });
  if (!model.ok) return notChecked(model.reason);
  const wrong = model.claims.find((c) => c.problem);
  if (wrong) return notChecked(`The promise "${wrong.says}" could not be read for this check: ${wrong.problem}`);
  if (model.loops?.length || set.loops?.length) return notChecked('A rule with a loop is not covered by this check.');
  const list = answersOf(model);
  if (list.problem) return notChecked(list.problem);
  const answers = list.answers;
  base.answers = answers.map((a) => shown(a, model.texts)); base.answersFrom = list.from;
  let allowed;
  try { allowed = answers.map((a) => and(...model.claims.map((c) => keeps(model, c, a)))); } catch (e) { if (!(e instanceof NotModeled)) throw e; return notChecked(e.message); }
  const can = [...model.domain, ...model.given.map((g) => g.term)];

  // How each question is answered: by Z3 for every input, or on edge cases.
  const edges = edgeCases(model), cases = edges.cases.filter((v) => can.every((t) => valueOf(t, v)));
  // (Numbers the rule, its Needs, and its promises name; not the limits of a kind, such as the largest amount.)
  const named = partsOf([...model.paths.map((p) => p.when), ...model.claims.flatMap((c) => [c.breaks, c.reached]), ...model.given.map((g) => g.term), ...allowed]).numbers;
  for (const l of model.inputs.flatMap((x) => x.leaves)) { named.delete(l.lo); named.delete(l.hi); }
  let z = null, missing = null;
  if (useSolver) { z = await solver({ path: z3, project, signal, ...(env ? { env } : {}) }); if (z.reason) { missing = z.reason; z = null; } }
  const opts = { seconds, signal };
  const unsettled = [], valuesOf = (vars) => valuesFor(model, vars);
  const ask = async (terms, what) => {
    const edge = edgeInput(model, terms, cases, named) ?? cases.find((v) => terms.every((t) => valueOf(t, v))) ?? null;
    if (!z) return edge ? { answer: 'yes', vars: edge } : edges.all ? { answer: 'no' } : { answer: 'unknown' };
    const hit = await example(z, [...can, ...terms], model, opts);
    if (hit.answer === 'yes') return { answer: 'yes', vars: edge ?? hit.vars };
    // (An input that was run shows Z3 wrong: then nothing is settled.)
    if (hit.answer === 'no' && edge) { unsettled.push(`${what}: Z3 says no input does, and ${valuesText(model, valuesOf(edge))} does.`); return { answer: 'unknown' }; }
    if (hit.answer !== 'no') unsettled.push(`${what}: ${hit.reason}`);
    return { answer: hit.answer };
  };
  const by = z ? 'z3' : edges.all ? 'every-input' : 'edge-cases';
  Object.assign(base, { checkedBy: by, solver: z ? { name: 'z3', version: z.version } : null, ...(z ? {} : { tried: cases.length }) });

  // 1. Can any input happen at all?
  if (z) {
    const any = await askZ3(z.path, can, opts);
    if (any.answer === 'no' && cases.length) return notChecked(`Z3 says no input meets every Needs line, and ${valuesText(model, valuesOf(cases[0]))} does. This is a problem in Z3 or Thunder.`);
    if (any.answer === 'no') return { ...base, verdict: 'impossible', reason: 'No input meets every Needs line, so the promises are about nothing.' };
    if (any.answer !== 'yes') return notChecked(`Whether any input meets the Needs lines was not settled: ${any.reason}`);
  } else if (!cases.length) {
    if (edges.all) return { ...base, verdict: 'impossible', reason: 'No input meets every Needs line, so the promises are about nothing.' };
    return notChecked(`No edge case meets every Needs line. Without Z3 that does not show that no input does.${missing ? ` ${missing}` : ' To check every input: add --solver z3.'}`);
  }

  const run = claimRunner(model);
  const ranAt = (vars) => {
    const r = run(vars);
    if (r.failed || !r.agrees) return null;
    const raw = r.stops != null ? null : r.raw(), gives = r.stops != null ? null : typeof raw === 'string' ? JSON.stringify(raw) : r.answer;
    const line = model.language === 'thunder' ? r.line ?? null : null; // (in another language, the line would be of Thunder's translation)
    return { values: r.values, says: valuesText(model, r.values), gives, ...(r.stops != null ? { stops: r.stops.split('\n')[0] } : {}), line, ...(line && model.language === 'thunder' ? { text: model.source.split('\n')[line - 1].trim() } : {}), r };
  };
  // An answer checked against every promise by Thunder's engine, apart from the model: the ids of the ones it breaks.
  const breaksWith = (x, a) => { const o = x.r.other(said(a, model.texts)); return o ? model.claims.filter((c) => o.breaks(c)).map((c) => c.id) : null; };
  const disagree = 'Thunder\'s model and its engine disagree on this input. This is a problem in Thunder, not in your promises. Please report it.';

  // 2. An input where two answers keep every promise.
  const several = [];
  for (let i = 0; i < answers.length; i++) for (let j = i + 1; j < answers.length; j++) {
    const hit = await ask([allowed[i], allowed[j]], `whether ${shown(answers[i], model.texts)} and ${shown(answers[j], model.texts)} can both be allowed`);
    if (hit.answer !== 'yes') continue;
    const x = ranAt(hit.vars); if (!x) return notChecked(disagree);
    const pair = [answers[i], answers[j]];
    if (x.r.stops == null && pair.some((a) => { const b = breaksWith(x, a); return b === null || b.length; })) return notChecked(disagree);
    const { r, ...example } = x;
    several.push({ answers: pair.map((a) => shown(a, model.texts)), example, test: boundaryTest(model, x) });
  }
  // 3. An input where no answer keeps every promise.
  let noAnswer = null;
  const none = await ask(allowed.map((t) => not(t)), 'whether some input has no allowed answer');
  if (none.answer === 'yes') {
    const x = ranAt(none.vars); if (!x) return notChecked(disagree);
    const refused = answers.map((a) => ({ answer: shown(a, model.texts), breaks: x.r.stops == null ? breaksWith(x, a) : model.claims.filter((c) => !valueOf(keeps(model, c, a), none.vars)).map((c) => c.id) }));
    if (refused.some((y) => !y.breaks?.length)) return notChecked(disagree);
    const { r, ...example } = x;
    noAnswer = { example, refused };
  }
  const verdict = noAnswer ? 'no-answer' : several.length ? 'several-answers' : unsettled.length || by === 'edge-cases' ? 'not-checked' : 'one-answer';
  const notes = [];
  if (by === 'edge-cases' && verdict !== 'not-checked') notes.push(`Only edge cases were tried (${cases.length} that meet the Needs lines). They can show an input; they cannot show that there is none.${missing ? ` ${missing}` : ' To check every input: add --solver z3.'}`);
  if (unsettled.length) notes.push(...unsettled.map((u) => `Not settled, ${u}`));
  const reason = verdict === 'not-checked' ? (unsettled.length ? 'Z3 did not settle every question.' : `Only edge cases were tried (${cases.length} that meet the Needs lines), and none had two allowed answers, or none. That does not show one answer for every input.${missing ? ` ${missing}` : ' To check every input: add --solver z3.'}`) : null;
  return { ...base, verdict, several, noAnswer, notes, reason };
}

/** A test that keeps what the rule gives at the input found, in the rule's language; null when it can't be written. */
function boundaryTest(model, x) {
  if (x.gives == null || model.inputs.length !== model.own.length) return null;
  const lang = model.language, name = model.func.text;
  const value = (inp) => {
    const v = x.values[inp.name]; if (Array.isArray(v) && inp.kind.k === 'list') return `[${v.join(', ')}]`; if (v === null || typeof v === 'object') return null;
    if (lang === 'thunder') return baseKind(inp) === 'money' ? `${String(v).startsWith('-') ? '-' : ''}$${String(v).replace('-', '')}` : typeof v === 'boolean' ? (v ? 'yes' : 'no') : baseKind(inp) === 'text' ? JSON.stringify(v) : String(v);
    if (typeof v === 'boolean') return lang === 'python' ? (v ? 'True' : 'False') : String(v);
    return baseKind(inp) === 'text' ? JSON.stringify(v) : String(v);
  };
  const args = model.inputs.map(value); if (args.includes(null)) return null;
  const want = x.r.raw(), title = `${name} when ${x.says}`.replace(/["\\\n]/g, ' ');
  const lit = typeof want === 'boolean' ? (lang === 'python' ? (want ? 'True' : 'False') : lang === 'thunder' ? (want ? 'yes' : 'no') : String(want)) : typeof want === 'string' ? JSON.stringify(want) : lang === 'thunder' ? x.gives : null;
  if (lit == null) return null;
  if (lang === 'thunder') return { language: lang, text: `Test "${title}":\n  Expect ${name}${args.length ? ` with ${args.join(' and ')}` : ''} to be ${lit}\n` };
  if (lang === 'python') return { language: lang, text: `def test_${model.calledAs}_at_the_edge():\n    # ${title}\n    assert ${model.calledAs}(${args.join(', ')}) == ${lit}\n` };
  if (lang === 'typescript' || lang === 'javascript') return { language: lang, text: `test(${JSON.stringify(title)}, () => {\n  assert.equal(${model.calledAs}(${args.join(', ')}), ${lit});\n});\n` };
  return null;
}

// ── In words ────────────────────────────────────────────────────────────────────────────────────────────────────

const STATUS_ORDER = ['no-answer', 'impossible', 'not-checked', 'several-answers', 'one-answer'];
/** The worst verdict of several. */
export const gapsStatus = (verdicts) => STATUS_ORDER.find((v) => verdicts.includes(v)) ?? 'one-answer';
/** Exit code: 0 the promises were checked (a choice left open is allowed), 1 they rule out every answer somewhere, 3 not settled. */
export const gapsExitCode = (status) => ({ impossible: 1, 'no-answer': 1, 'not-checked': 3 })[status] ?? 0;

const FROM_WORDS = { __proto__: null, rule: 'what the rule gives', 'rule-and-promises': 'what the rule gives, and what its promises name', 'yes-or-no': 'the rule gives yes or no' };
/** One result as plain text for a terminal. Everything it says is in the result. */
export function renderGaps(g) {
  const at = (line) => (line ? ` (line ${line})` : '');
  const promiseAt = (id) => { const p = g.promises.find((x) => x.id === id); return `${id}${p?.line ? ` (line ${p.line})` : ''}`; };
  const list = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs[0] ?? '');
  const ran = (e) => (e.stops != null ? `${g.rule.name} stops (${e.stops})` : `${g.rule.name} gives ${e.gives}`);
  const out = [`What the promises of ${g.rule.name} leave open, in ${g.rule.file}${at(g.rule.line)}`];
  if (g.answers.length) out.push(`  Answers looked at: ${list(g.answers)} (${FROM_WORDS[g.answersFrom]}).`);
  // A list is looked at only up to its most count, and the report says so.
  const scope = g.lists?.length ? `, only for lists of up to ${list(g.lists.map((l) => `${l.most} item${l.most === 1 ? '' : 's'} (${l.input})`))}` : '';
  if (g.checkedBy) out.push(`  Checked: ${g.checkedBy === 'z3' ? `every input the Needs lines allow${scope}, by Z3 ${g.solver.version}` : g.checkedBy === 'every-input' ? `every input there is (${g.tried})${scope}` : `${g.tried} edge cases${scope}`}. The rule's steps are not used, only its Needs and Promises.`);
  out.push('');
  const mark = { 'one-answer': '✔', 'several-answers': '!', 'no-answer': '✘', impossible: '✘', 'not-checked': '?' }[g.verdict];
  out.push(`  ${mark} ${gapWord(g.verdict)}`);
  if (g.verdict === 'one-answer') out.push(`      For each input the Needs lines allow${scope}, exactly one of ${list(g.answers)} keeps every promise.`, '      That says the promises decide the answer. It does not say they decide it the way you mean.');
  if (g.verdict === 'impossible' || (g.verdict === 'not-checked' && g.reason)) out.push(`      ${g.reason}`);
  for (const s of g.several) {
    const other = s.answers.filter((a) => a !== s.example.gives);
    out.push(`      When ${s.example.says}, ${ran(s.example)}.${other.length === 1 ? ` Your promises also allow ${other[0]}.` : ` Your promises allow both ${list(s.answers)}.`}`);
    if (s.example.line) out.push(`      Line ${s.example.line} chose it: ${s.example.text}`);
    if (g.promises.length) out.push(`      ${list(g.promises.map((p) => promiseAt(p.id)))} ${g.promises.length === 1 ? 'holds' : g.promises.length === 2 ? 'both hold' : 'all hold'} for ${list(s.answers)} there.`);
    if (s.test) out.push(`      If ${s.example.gives} is the answer you mean, keep it as a test:`, ...s.test.text.trimEnd().split('\n').map((l) => `        ${l}`));
    out.push('      Or say which answer it must be in a promise. If either is fine, nothing needs to change.');
  }
  if (g.noAnswer) {
    const n = g.noAnswer;
    out.push(`      When ${n.example.says}, no answer keeps every promise: ${list(n.refused.map((x) => `${x.answer} breaks ${list(x.breaks.map(promiseAt))}`))}. ${ran(n.example)} there.`);
    out.push('      Any rule breaks a promise here, unless it stops. Change a promise or a Needs line so that one answer is allowed.');
  }
  for (const n of g.notes) out.push(`      ${n}`);
  out.push('');
  return out.join('\n');
}
