// thunder same: does new code mean the same as old code? Reads both (in any languages Thunder reads), pairs their
// functions by name, and compares their Thunder. Rules are compared by RUNNING both on the same inputs (every edge
// value either rule mentions), not by comparing text, so a rewritten condition that gives the same answers counts as
// the same, and a changed limit is caught with a counterexample. Browser-safe: takes [{ path, source }].
import { codeTokens, sameTokens, headValues, bodyEnd, IMPORT_LINE, FRAME_LINE } from './code-tokens.mjs';
import { combineEvidence, evidenceWord } from './evidence-words.mjs';
import { readCode } from './read.mjs';
import { jsNumber } from './js-number.mjs';
import { readableLanguage, readingOf } from './read-repo.mjs';
import { plainFromReading } from './plain-contract.mjs';
import { visualFor } from './visual.mjs';

export const SAME_SCHEMA = 'thunder-same-v1';
const MAX_CASES = 50000;

/** Names written in any convention compare equal: delivery_fee, deliveryFee, DeliveryFee. */
export const nameKey = (name) => String(name).replace(/[_\s-]/g, '').toLowerCase();
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// A function is identified by its file's stem and its name (and which occurrence, for repeated names such as
// __init__), written in any convention: app/delivery.py#delivery_fee pairs with app/delivery.ts#deliveryFee.
const stemKey = (path) => nameKey(String(path).replace(/\.[^./]+$/, '').replace(/\\/g, '/'));

// Files that are not code: they are not compared and do not count as unread code.
const NOT_CODE = /\.(md|mdx|markdown|txt|rst|adoc|png|jpe?g|gif|svg|ico|webp|avif|pdf|woff2?|ttf|otf|eot|mp[34]|mov|lock|map|csv|tsv)$|(^|\/)(LICENSE|LICENCE|NOTICE|README|CHANGELOG|AUTHORS|CODEOWNERS|package-lock\.json|pnpm-lock\.yaml|go\.sum)[^/]*$/i;

// Only what compareItems needs is kept, so comparing a whole app does not hold every reading in memory: rules keep
// their item (their answers are run), lists of steps keep only their flattened signatures and text.
function compact(it, key, file, language, tokens, code) {
  const base = { key, file, language, name: it.name, kind: it.kind, line: it.line, route: it.route, element: visualFor(it).element, tokens,
    inputNames: (it.inputs || []).filter((p) => !p.plumbing && !/^(self|this|cls)$/.test(p.name)).map((p) => p.name) };
  if (it.kind === 'decision') return { ...it, ...base, answers: answerForms(it, code, language) };
  return { ...base, flat: flatSteps(it.steps, language), covered: !it.anchor || it.anchor.coverage >= 1 };
}

// How a rule's answers are written: the text "Active", Status.Active, and Other.Active are different values that
// read as one answer.
export function answerForms(it, code, language = it.language) {
  const forms = new Set();
  for (const r of [...(it.rules || []), it.otherwise]) {
    const name = String(r?.result ?? '').replace(/^"|"$/g, '');
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const m of code.matchAll(new RegExp(`["'\`]${esc}["'\`]|(?<![\\w"'\`.:])(?:[A-Za-z_]\\w*(?:\\.|::))*${esc}(?![\\w"'\`])`, 'g'))) forms.add(m[0].replace(/["'`]/g, '"'));
    // A number read as JavaScript gives it (1.50 is the answer 1.5): the literals in the code that are that number.
    if (language === 'javascript' || language === 'typescript') for (const m of code.matchAll(/(?<![\w."'`])-?(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?(?![\w"'`])/g)) if (/[.eE_]/.test(m[0]) && jsNumber(m[0]) === name) forms.add(name);
  }
  return [...forms].sort().join(' ');
}

function readAll(files) {
  const items = new Map(), byName = new Map(), unreadable = [], outside = new Map();
  const sources = new Map(files.map((f) => [f.path, f.source]));
  for (const f of files) {
    const language = readableLanguage(f.path, f.source);
    if (!language) { if (!NOT_CODE.test(f.path)) unreadable.push({ path: f.path, reason: 'not a language Thunder reads yet' }); continue; }
    if (!f.source) { if (f.size || f.source == null) unreadable.push({ path: f.path, reason: f.size ? 'too large to read' : 'no code was given' }); continue; }
    let reading;
    try { reading = readingOf(f, language); } catch (e) { unreadable.push({ path: f.path, reason: e.message }); continue; }
    if (reading.skipped) { unreadable.push({ path: f.path, reason: reading.skipped }); continue; }
    const seen = new Map(), lines = f.source.split('\n'), inside = new Set();
    for (const it of reading.items) {
      if (it.kind !== 'decision' && it.kind !== 'function') continue;
      const n = nameKey(it.name);
      const nth = (seen.get(n) || 0) + 1; seen.set(n, nth);
      const key = `${stemKey(f.path)}#${n}${nth > 1 ? `#${nth}` : ''}`;
      const end = Math.max(it.line, bodyEnd(lines, it.line, language) ?? 0, it.anchor?.bodyLines?.[1] ?? 0);
      for (let l = it.line; l <= end; l++) inside.add(l);
      const code = lines.slice(it.line - 1, end).join('\n');
      items.set(key, compact(it, key, f.path, language, codeTokens(code, language), code));
      byName.set(n, byName.has(n) ? null : key); // null marks a name used more than once
    }
    outside.set(f.path, outsideOf(lines, inside, language));
  }
  return { items, byName, unreadable, outside, sources };
}

/** What a file holds outside its functions and rules: all of it as tokens, and whether any of it is code that runs. */
function outsideOf(lines, inside, language) {
  const rest = lines.filter((_, i) => !inside.has(i + 1));
  const kept = rest.filter((l) => !IMPORT_LINE.test(l) && !FRAME_LINE.test(l) && !/^[\s{}()[\],;]*$/.test(l));
  return { language, tokens: codeTokens(rest.join('\n'), language), code: codeTokens(kept.join('\n'), language).some((t) => /^(id|str|num)$/.test(t.k)) };
}

/**
 * Every value worth trying for each input. A rule only compares a number with limits, so its answer can change only
 * at a limit or between two: each limit, a value between each two, and one beyond each end are all the cases there
 * are. A text is compared with fixed texts: each of them, the empty text, and one that is none of them.
 */
function caseValues(models) {
  const byInput = new Map();
  for (const m of models) for (const input of m.inputs) {
    if (!byInput.has(input.id)) byInput.set(input.id, { kind: input.kind, values: new Set() });
    const slot = byInput.get(input.id);
    if (input.kind === 'yesno') { slot.values.add(true); slot.values.add(false); }
  }
  for (const m of models) for (const r of m.rules) for (const c of r.conditions) {
    const slot = byInput.get(c.input);
    if (slot && slot.kind !== 'yesno') slot.values.add(c.value);
  }
  return [...byInput.entries()].map(([id, s]) => {
    if (s.kind === 'yesno') return [id, [...s.values]];
    if (s.kind === 'text') {
      let other = 'another value';
      while (s.values.has(other)) other += ' ';
      return [id, [...s.values, ...(s.values.has('') ? [] : ['']), other]];
    }
    const at = [...s.values].sort((a, b) => a - b);
    if (!at.length) return [id, [0]];
    const values = [at[0] - 1];
    at.forEach((v, i) => {
      values.push(v);
      const next = at[i + 1];
      if (next == null) values.push(v + 1);
      else values.push(Number.isInteger(v) && v + 1 < next ? v + 1 : v + (next - v) / 2);
    });
    if (!values.includes(0)) values.push(0);
    return [id, values.sort((a, b) => a - b)];
  });
}

const holds = (c, v) => {
  if (c.op === 'is') return !!v === !!c.value;
  if (c.op === '==') return v === c.value;
  if (c.op === '!=') return v !== c.value;
  if (c.op === '<') return v < c.value;
  if (c.op === '<=') return v <= c.value;
  if (c.op === '>') return v > c.value;
  if (c.op === '>=') return v >= c.value;
  throw new Error(`no such comparison: ${c.op}`);
};
/** What a rule answers: the first of its rules whose conditions hold, or its otherwise. */
const answerOf = (m, values) => m.rules.find((r) => (r.join === 'any' ? r.conditions.some((c) => holds(c, values[c.input])) : r.conditions.every((c) => holds(c, values[c.input]))))?.outcome ?? m.otherwise;

/** Compare two rules by running both on every edge case. Returns { same, tried, counterexample? }. */
export function compareRules(oldItem, newItem) {
  let a, b;
  try { a = plainFromReading(oldItem); b = plainFromReading(newItem); } catch { a = b = null; }
  if (!a || !b) return null;
  return comparePlainRules(a, b);
}

/** compareRules for two rules already drawn as cards (plainFromReading), such as a model member's `rule`. */
export function comparePlainRules(a, b, { all = 0 } = {}) {
  // Inputs are matched by name in any convention, not by spelling: distance_km and distanceKm are one fact. A fact
  // from the code's own state keeps its whole path: the order's status is not the invoice's.
  const key = (i) => `${nameKey(String(i.id ?? i.label).replace(/^(?:self|this)_(?=.)/, ''))}:${i.kind}`;
  const unsure = (why) => ({ same: false, tried: 0, unsure: true, reason: why });
  if (a.partial || b.partial) return unsure('Part of one rule was not read, so its answers could not be compared.');
  // Facts are matched by name. One that only one version uses is still a case to try: the other version ignores it,
  // exactly as its code does (a new `if is_member:` is compared, not refused). A fact one version never asks about
  // takes the kind the other gives it. Two versions that both use a fact as different kinds can't be compared.
  const nameOf = (i) => nameKey(String(i.id ?? i.label).replace(/^(?:self|this)_(?=.)/, ''));
  const used = (m) => new Set(m.rules.flatMap((r) => r.conditions.map((c) => c.input)));
  const usedA = used(a), usedB = used(b);
  const aByName = new Map(a.inputs.map((i) => [nameOf(i), i]));
  if (aByName.size !== a.inputs.length || new Set(b.inputs.map(nameOf)).size !== b.inputs.length) return unsure('Two facts have the same name, so the two rules could not be compared.');
  const inputs = a.inputs.map((i) => ({ ...i }));
  const idOf = new Map(); // b's id -> the id it has in the comparison
  for (const i of b.inputs) {
    const twin = aByName.get(nameOf(i));
    if (!twin) { const id = `${i.id}\u0000new`; inputs.push({ ...i, id }); idOf.set(i.id, id); continue; }
    idOf.set(i.id, twin.id);
    if (twin.kind === i.kind) continue;
    const inA = usedA.has(twin.id), inB = usedB.has(i.id);
    if (inA && inB) return { same: false, tried: 0, reason: `They need different facts: ${a.inputs.map((x) => x.label).join(', ')} versus ${b.inputs.map((x) => x.label).join(', ')}.` };
    if (inB || !inA) Object.assign(inputs.find((x) => x.id === twin.id), { ...i, id: twin.id });
  }
  const aU = { ...a, inputs };
  const usedNow = new Set([...usedA, ...[...usedB].map((id) => idOf.get(id))]);
  // A fact by its own name (is member, within window), not its yes/no wording ("it is is member").
  const labelOf = (id) => String(inputs.find((x) => x.id === id)?.id ?? '').replace(/\u0000new$/, '').replace(/^(?:self|this)[._]/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_.-]+/g, ' ').toLowerCase().trim();
  const uses = {
    added: [...usedB].map((id) => idOf.get(id)).filter((id) => !usedA.has(id)).map(labelOf),
    dropped: [...usedA].filter((id) => ![...usedB].some((b2) => idOf.get(b2) === id)).map(labelOf),
  };
  // A number is compared as a JavaScript number: one it cannot hold exactly is not compared.
  const inexact = (v) => typeof v === 'number' && (!Number.isFinite(v) || Math.abs(v) > Number.MAX_SAFE_INTEGER / 4 || String(v).replace(/e.*$/, '').replace(/\D/g, '').replace(/^0+/, '').length > 15);
  if ([a, b].some((m) => m.rules.some((r) => r.conditions.some((c) => inexact(c.value))))) return unsure('A limit has more digits than can be compared exactly.');
  const bAsA = { ...b, inputs: b.inputs.map((i) => ({ ...i, id: idOf.get(i.id) })), rules: b.rules.map((r) => ({ ...r, conditions: r.conditions.map((c) => ({ ...c, input: idOf.get(c.input) })) })) };
  const axes = caseValues([aU, bAsA]).filter(([id]) => usedNow.has(id));
  const total = axes.reduce((n, [, vs]) => n * Math.max(1, vs.length), 1);
  // Too many to try all of: those tried are spread over the whole range, and "same" is not said.
  const capped = total > MAX_CASES;
  const tries = capped ? MAX_CASES : total;
  let first = null; const differences = []; // (`all`: every case that differs, up to that many)
  for (let k = 0; k < tries; k++) {
    let at = capped ? Math.floor((k * total) / tries) + (k % 7) : k;
    const values = {};
    for (let i = axes.length - 1; i >= 0; i--) { const [id, vs] = axes[i]; values[id] = vs[at % vs.length]; at = Math.floor(at / vs.length); }
    const x = answerOf(a, values), y = answerOf(bAsA, values);
    const found = () => ({ same: false, tried: k + 1, inputs: inputs.filter((i) => usedNow.has(i.id)), uses, counterexample: { values: { ...values }, facts: inputs.filter((i) => usedNow.has(i.id)).map((i) => `${i.label} ${i.kind === 'yesno' ? (values[i.id] ? i.yes ?? 'yes' : i.no ?? 'no') : i.kind === 'text' ? JSON.stringify(values[i.id]) : values[i.id]}`).join(', '), old: x, new: y }  });
    // An example in whole numbers is shown when there is one: 100, not 99.5.
    if (x !== y && !all) { if (Object.values(values).every((v) => typeof v !== 'number' || Number.isInteger(v))) return found(); first ??= found(); continue; }
    if (x !== y) { first ??= found(); differences.push({ values: { ...values }, old: x, new: y }); if (differences.length >= all) break; }
  }
  if (first && !all) return first;
  if (first) return { ...first, tried: tries, differences, ...(capped ? { capped: true } : {}) };
  if (capped) return { same: false, tried: tries, total, capped: true, unsure: true, uses, reason: `The same answer on the ${tries} cases tried, of ${total}; the rest were not tried, so they may differ.` };
  return { same: true, tried: tries, total, uses };
}

// Each step flattened in reading order: `sig` is what is compared (kind and wording, case- and punctuation-blind),
// `text` is what a person is shown. Code that is not explained compares as code, never by its wording.
// A step's code as a language-neutral signature: its names (any convention: delivery_fee = deliveryFee), operators,
// and values, without syntax (const, let, def, semicolons, braces). Two steps whose words match but whose signatures
// differ are not proven the same: a + b and a - b read alike in short words, and must never be called "same".
// Control words are syntax here: the step's kind (a question, a repeat) already carries their meaning.
const SYNTAX = new Set('const let var val final auto def fn func function return async new public private protected static self this my local export mut ref out in of for foreach if elif elsif while do then end each as range'.split(' '));
const OPS = { __proto__: null, '&&': 'and', '||': 'or', '!': 'not', '===': '==', '!==': '!=', '<>': '!=', '**': '^', and: 'and', or: 'or', not: 'not', is: '==', None: 'null', nil: 'null', undefined: 'null', NULL: 'null', nullptr: 'null', True: 'true', False: 'false' };
const signature = (code, language) => {
  let t = codeTokens(String(code || ''), language ?? 'typescript').filter((x) => !['nl', 'indent', 'dedent'].includes(x.k)).map((x) => (x.k === 'str' ? { ...x, t: `"${x.t.replace(/^(["'`]{3}|["'`])([\s\S]*)\1$/, '$2')}"` } : x));
  const asked = /^(if|elif|while|for|foreach|switch|return|\})$/.test(t[0]?.t ?? '');
  if (t[0]?.t === '}') t = t.slice(1);
  while (t.length && [';', '{', ':'].includes(t.at(-1).t)) t = t.slice(0, -1);
  t = t.filter((x) => !(x.k === 'id' && SYNTAX.has(x.t)));
  // if (a) { … } and if a: … ask the same: parentheses around the whole question are spelling.
  const wraps = () => { let d = 0; for (let i = 0; i < t.length; i++) { if (t[i].t === '(') d++; else if (t[i].t === ')' && --d === 0) return i === t.length - 1; } return false; };
  while (asked && t[0]?.t === '(' && wraps()) t = t.slice(1, -1);
  return t.map((x) => ({ raw: x.t, id: x.k === 'id', t: (x.k !== 'str' && OPS[x.t]) || (x.k === 'id' ? (/^(self|this)$/.test(x.t) ? 'this' : x.t.replace(/[_$]/g, '').toLowerCase()) : x.t) }));
};
export function stepSignature(code, language) { return signature(code, language).map((x) => x.t).join(' '); }
const flatSteps = (steps, language, depth = 0, branch = '') => (steps || []).flatMap((s) => [
  { sig: `${depth}${branch}:${s.restates ? 'code' : s.kind}:${s.restates || s.kind === 'other' ? '' : norm(s.says)}`, code: stepSignature(s.code, language), names: signature(s.code, language).filter((x) => x.id && !OPS[x.raw]).map((x) => (x.t === 'this' ? 'this' : x.raw)), raw: String(s.code ?? ''), text: s.restates || s.kind === 'other' ? `\`${s.code ?? s.says}\`` : s.says },
  ...flatSteps(s.children, language, depth + 1),
  ...flatSteps(s.otherwise, language, depth + 1, 'else'),
  ...(s.handlers || []).flatMap((h) => [{ sig: `${depth}:handler:${norm(h.says)}`, code: '', names: [], raw: String(h.says ?? ''), text: h.says }, ...flatSteps(h.steps, language, depth + 1, 'handler')]),
  ...flatSteps(s.always?.steps, language, depth + 1, 'always'),
]);

// Two operators give different answers in different languages: / drops the fraction of whole numbers in some, and %
// of a negative number differs.
const DIVIDES = { __proto__: null, python: 'fraction', typescript: 'fraction', javascript: 'fraction', php: 'fraction', r: 'fraction' };
const REMAINDER = { __proto__: null, python: 'floor', ruby: 'floor', r: 'floor' };
const operatorDiffers = (o, n, codes) => codes.some((c) => (/(^| )\/=?( |$)/.test(c) && (DIVIDES[o.language] ?? 'whole') !== (DIVIDES[n.language] ?? 'whole')) || (/(^| )%=?( |$)/.test(c) && (REMAINDER[o.language] ?? 'trunc') !== (REMAINDER[n.language] ?? 'trunc')));

/** Each name on one side stands for one name on the other, all through the function (order and Order stay apart). */
function namesMatch(so, sn, inputsO, inputsN) {
  const fwd = new Map(), back = new Map();
  inputsO.forEach((a, i) => { fwd.set(a, inputsN[i]); back.set(inputsN[i], a); });
  for (let i = 0; i < so.length; i++) {
    if (so[i].names.length !== sn[i].names.length) return false;
    for (let j = 0; j < so[i].names.length; j++) {
      const a = so[i].names[j], b = sn[i].names[j];
      if ((fwd.has(a) && fwd.get(a) !== b) || (back.has(b) && back.get(b) !== a)) return false;
      fwd.set(a, b); back.set(b, a);
    }
  }
  return true;
}

/** The same code apart from spacing and comments (and, for a function renamed by convention, its own name). */
function identical(o, n) {
  if (o.language !== n.language) return false;
  if (o.name === n.name) return sameTokens(o.tokens, n.tokens);
  const own = (x) => x.tokens.map((t) => (t.t === x.name ? { ...t, t: '(this function)' } : t));
  return o.tokens.exact == null && n.tokens.exact == null && sameTokens(own(o), own(n));
}

function compareItems(o, n) {

  const where = { old: { file: o.file, line: o.line, language: o.language }, new: { file: n.file, line: n.line, language: n.language } };
  if (o.element === 'not-read' || n.element === 'not-read') return { status: 'cannot-check', reason: 'Thunder cannot read one side yet, so it cannot confirm they mean the same.', ...where };
  if (o.kind !== n.kind) return { status: 'different', reason: `One is a ${o.kind === 'decision' ? 'rule' : 'list of steps'}, the other is a ${n.kind === 'decision' ? 'rule' : 'list of steps'}.`, ...where };
  if ((o.route?.method || '') !== (n.route?.method || '') || (o.route?.path || '') !== (n.route?.path || '')) {
    return { status: 'different', reason: `The address changed: ${o.route ? `${o.route.method} ${o.route.path}` : 'none'} became ${n.route ? `${n.route.method} ${n.route.path}` : 'none'}.`, ...where };
  }
  const sameCode = identical(o, n);
  if (sameCode && o.kind !== 'decision') return { status: 'same', reason: `Same ${o.flat.length} steps.`, ...where };
  const namesOf = (x) => x.inputNames.map(nameKey).join(', ');
  const takes = namesOf(o) === namesOf(n) ? (o.language === n.language && headValues(o.tokens) !== headValues(n.tokens) ? 'The values an input starts with changed. Check what calls it.' : null) : `The inputs changed: ${o.inputNames.join(', ') || 'none'} became ${n.inputNames.join(', ') || 'none'}. Check what calls it.`;
  if (o.kind === 'decision') {
    if (!sameCode && [o, n].some((x) => x.status === 'partial' || x.unread?.length || x.guards?.length)) return { status: 'cannot-check', reason: 'Part of one rule was not read, so its answers could not be compared.', ...where };
    const r = compareRules(o, n);
    if (sameCode && (!r || r.unsure)) return { status: 'same', reason: 'The same code.', ...where };
    if (!r) return { status: 'cannot-check', reason: 'One rule could not be drawn as a card, so its answers could not be compared.', ...where };
    if (r.unsure) return { status: 'cannot-check', reason: r.reason, ...where };
    if (r.same && takes) return { status: 'cannot-check', reason: takes, ...where };
    if (r.same && o.language === n.language && o.answers !== n.answers) return { status: 'cannot-check', reason: `The answers read the same but are written differently: ${o.answers} became ${n.answers}.`, ...where };
    if (r.same) return { status: 'same', reason: `Same answer on all ${r.tried} edge cases.`, ...where };
    if (r.counterexample) {
      const facts = r.counterexample.facts;
      return { status: 'different', reason: `Different answer for ${facts}: ${r.counterexample.old} before, ${r.counterexample.new} after.`, counterexample: r.counterexample, ...where };
    }
    return { status: 'different', reason: r.reason, ...where };
  }
  const so = o.flat, sn = n.flat;
  const at = so.findIndex((s, i) => s.sig !== sn[i]?.sig);
  if (at === -1 && so.length === sn.length) {
    // Same words is not proof: the code under them must say the same too (names, operators, values).
    const differs = so.findIndex((s, i) => s.code && sn[i].code && s.code !== sn[i].code);
    if (differs >= 0) return { status: 'cannot-check', reason: `Thunder reads these the same, but the code differs at step ${differs + 1}: \`${so[differs].raw.trim()}\` before, \`${sn[differs].raw.trim()}\` after. Check this step.`, ...where };
    const unsure = o.language === n.language ? 'Thunder reads these the same, but the code differs in details its words leave out. Check it.'
      : takes ?? (!o.covered || !n.covered || !so.length ? 'Some of the code is not tied to a step, so it could not be compared.'
        : !namesMatch(so, sn, o.inputNames, n.inputNames) ? 'Two names on one side are one name on the other, so they could not be compared.'
          : operatorDiffers(o, n, so.map((s) => s.code)) ? `Division or remainder can give different answers in ${o.language} and ${n.language}. Check it.` : null);
    if (unsure) return { status: 'cannot-check', reason: unsure, ...where };
    return { status: 'same', reason: `Same ${so.length} steps.`, ...where };
  }
  const i = at === -1 ? Math.min(so.length, sn.length) : at;
  return { status: 'different', reason: `Steps differ from step ${i + 1}: "${so[i]?.text ?? '(nothing)'}" became "${sn[i]?.text ?? '(nothing)'}".`, ...where };
}

/**
 * Compare old and new code. Returns { verdict, counts, items } where each item is same, different, only-old,
 * only-new, or cannot-check. The verdict is 'same' only when nothing differs and nothing went unchecked.
 */
const samePaths = (a, b) => a.length > 0 && a.length === b.length && a.every((f) => f.source && b.some((g) => g.path === f.path && g.source === f.source));
export function sameMeaning(oldFiles, newFiles) {
  const A = readAll(oldFiles), B = readAll(newFiles);
  const items = [], used = new Set(), pairedFile = new Map();
  // Pair by file and name first; if the file was renamed, fall back to a name that is unique on both sides.
  const partner = (key, o) => {
    if (B.items.has(key) && !used.has(key)) return key;
    const n = nameKey(o.name), a = A.byName.get(n), b = B.byName.get(n);
    return a && b && !used.has(b) ? b : null;
  };
  for (const [key, o] of A.items) {
    const k = partner(key, o);
    if (k) used.add(k);
    const n = k && B.items.get(k);
    if (n && !pairedFile.has(o.file)) pairedFile.set(o.file, n.file);
    items.push({ name: o.name, ...(n ? compareItems(o, n) : { status: 'only-old', reason: 'Not found in the new code.', old: { file: o.file, line: o.line, language: o.language } }) });
  }
  for (const [key, n] of B.items) if (!used.has(key)) items.push({ name: n.name, status: 'only-new', reason: 'New: not in the old code.', new: { file: n.file, line: n.line, language: n.language } });
  // Code outside every function and rule, and files Thunder does not read: nothing there was compared by meaning, so
  // it is the same only when it is the same text (apart from spacing and comments, for code Thunder reads).
  const stems = new Map([...B.outside.keys()].map((p) => [stemKey(p), p]));
  const seen = new Set();
  const outsideItem = (a, b, reason) => items.push({ name: '(outside functions)', status: 'cannot-check', reason, ...(a ? { old: { file: a, line: 1, language: A.outside.get(a).language } } : {}), ...(b ? { new: { file: b, line: 1, language: B.outside.get(b).language } } : {}) });
  for (const [p, o] of A.outside) {
    const q = B.outside.has(p) ? p : stems.get(stemKey(p)) ?? pairedFile.get(p);
    const n = q && !seen.has(q) ? B.outside.get(q) : null;
    if (n) seen.add(q);
    if (!n) { if (o.code) outsideItem(p, null, 'This file has code outside its functions, and no file to compare it with.'); continue; }
    if (o.language === n.language ? !sameTokens(o.tokens, n.tokens) : o.code || n.code) outsideItem(p, q, o.language === n.language ? 'The code outside the functions changed. Check it.' : 'This file has code outside its functions, which is not compared. Check it.');
  }
  for (const [q, n] of B.outside) if (!seen.has(q) && n.code) outsideItem(null, q, 'This file has code outside its functions, and no file to compare it with.');
  const alike = (f) => A.sources.get(f.path) && A.sources.get(f.path) === B.sources.get(f.path);
  const unreadable = [...A.unreadable, ...B.unreadable].filter((f) => !alike(f));
  const counts = { same: 0, different: 0, 'only-old': 0, 'only-new': 0, 'cannot-check': 0 };
  for (const it of items) {
    counts[it.status]++;
    // The evidence word (docs/evidence-words.md): a rule compared by running both on edge cases is Tested; steps whose
    // wording and code match were not run, so only part of the claim is checked; a difference is Violated.
    it.evidence = it.status === 'same' ? (/edge cases/.test(it.reason) ? 'tested' : 'partial') : it.status === 'cannot-check' ? 'unverified' : 'violated';
  }
  const verdict = counts.different || counts['only-old'] || counts['only-new'] ? 'different' : counts['cannot-check'] || unreadable.length || !items.length && !samePaths(oldFiles, newFiles) ? 'partly-checked' : 'same';
  const evidence = combineEvidence([...items.map((it) => it.evidence), ...unreadable.map(() => 'unverified')]);
  return { schema: SAME_SCHEMA, verdict, evidence, counts, items, unreadable };
}

export function renderSame(r) {
  const head = r.verdict === 'same' ? 'Same meaning.' : r.verdict === 'partly-checked' ? 'No differences found, but some parts could not be checked.' : 'Different meaning.';
  const how = r.evidence ? ` ${evidenceWord(r.evidence)}${r.evidence === 'tested' ? ' (answers compared on edge cases, not every input)' : r.evidence === 'partial' ? ' (some parts compared by running, others only by reading)' : ''}.` : '';
  const lines = [`${head}${how} ${r.counts.same} same, ${r.counts.different} different, ${r.counts['only-old']} only in the old code, ${r.counts['only-new']} only in the new code, ${r.counts['cannot-check']} not checked.`];
  const order = ['different', 'only-old', 'only-new', 'cannot-check', 'same'];
  const label = { __proto__: null, different: 'different', 'only-old': 'only old', 'only-new': 'only new', 'cannot-check': 'not checked', same: 'same' };
  for (const st of order) for (const it of r.items.filter((x) => x.status === st)) {
    const loc = [it.old && `${it.old.file}:${it.old.line}`, it.new && `${it.new.file}:${it.new.line}`].filter(Boolean).join(' → ');
    lines.push(`  ${label[st].padEnd(11)} ${it.name}  (${loc})  ${it.reason}`);
  }
  for (const f of r.unreadable ?? []) lines.push(`  not read    ${f.path}  ${f.reason}`);
  return `${lines.join('\n')}\n`;
}
