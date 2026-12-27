// Claims: what a team says must always be true of a rule, kept beside the code in a small file people can read and
// review. The same claims are checked three ways: on edge cases here (no solver), on every input by a solver
// (prove.mjs), and on both sides of a change (review.mjs).
//
//   {
//     "schema": "thunder-claims-v1",
//     "rule": { "file": "Refund.thunder", "name": "refund", "version": "1" },
//     "inputs": { "amount": "money", "days": "whole number" },
//     "claims": [
//       { "id": "REFUND-1", "says": "Only eligible requests are approved",
//         "when": "answer is \"approve\"", "then": "amount is between $0 and $100 and days is between 0 and 30" },
//       …
//     ]
//   }
//
// "when" and "then" are conditions in Thunder words about the inputs and `answer`, read by Thunder's own checker. They can
// not name the program's kept values or functions: a claim that moved with the code would always agree with it. Pure.

import { compileCore } from './core/index.mjs';
import { formatDiagnostic } from './core/diagnostics.mjs';
import { inlineClaimSets, mayHaveClaims } from './core/inline-claims.mjs';
import { engineForCalls, OutOfSteps } from './core/engine-core.mjs';
import { codeToCore, coreLanguageForFile } from './core/from-code.mjs';
import { isCoreProgram } from './core/kind.mjs';
import { Dec, Money, PyErr, RecordVal, eq, show } from './core/engine-values.mjs';
import { sha256 } from './emit.mjs';
import { NotModeled, ENCODING_VERSION, LIST_ENCODING_VERSION, MOST_ITEMS, TRUE, FALSE, Texts, bool, same, and, or, not, partsOf, pathsOf, inputOf, int, times, decimalOf, decimalText, valueOf } from './verify-model.mjs';

export const CLAIMS_SCHEMA = 'thunder-claims-v1';
export const CLAIMS_FILE = /\.claims\.json$/i;
const KINDS = { __proto__: null, 'whole number': { k: 'whole' }, whole: { k: 'whole' }, number: { k: 'number' }, money: { k: 'money' }, text: { k: 'text' }, 'yes/no': { k: 'bool' }, 'yes or no': { k: 'bool' } };
// (An input, not an assumed answer, can be a list: "inputs": { "scores": "list of whole number" }.)
const LIST_KINDS = { __proto__: null, 'list of whole number': { k: 'list', of: { k: 'whole' } }, 'list of whole numbers': { k: 'list', of: { k: 'whole' } } };
const KIND_WORDS = { __proto__: null, whole: 'whole number', number: 'number', money: 'money', text: 'text', bool: 'yes/no' };
const key = (s) => String(s).replace(/[_\s-]/g, '').toLowerCase();
const plain = (o) => o != null && typeof o === 'object' && !Array.isArray(o);
const MOST_CLAIMS = 100;

// ── 1. Reading a claims file ────────────────────────────────────────────────────────────────────────────────────

/** Read and check a claims file. Gives { ok, problems: [text], claims } with `claims` in one shape, defaults filled in. */
export function readClaims(source) {
  const problems = [], bad = (t) => { problems.push(t); };
  let d;
  try { d = typeof source === 'string' ? JSON.parse(source) : source; } catch (e) { return { ok: false, problems: [`It is not valid JSON: ${e.message}`], claims: null }; }
  if (!plain(d)) return { ok: false, problems: ['A claims file is one JSON object.'], claims: null };
  const known = (o, names, where) => { for (const k of Object.keys(o)) if (!names.includes(k)) bad(`${where} has "${k}", which Thunder does not know. It knows: ${names.join(', ')}.`); };
  const line = (v, where, { empty = false } = {}) => { if (typeof v !== 'string' || (!empty && !v.trim())) { bad(`${where} must be text.`); return null; } if (/[\n\r\u2028\u2029]/.test(v) || v.length > 2000) { bad(`${where} must be one line of at most 2,000 characters.`); return null; } return v.trim(); };
  known(d, ['schema', 'rule', 'inputs', 'given', 'assumes', 'loops', 'claims', 'enforce', 'owner', '$schema'], 'The file');
  if (d.schema !== CLAIMS_SCHEMA) bad(`"schema" must be "${CLAIMS_SCHEMA}".`);
  const rule = plain(d.rule) ? d.rule : (bad('"rule" names the file and the rule: { "file": "Refund.thunder", "name": "refund" }.'), {});
  known(rule, ['file', 'name', 'version'], '"rule"');
  const file = line(rule.file, '"rule.file"'), name = line(rule.name, '"rule.name"');
  if (file && (/^([/\\]|[a-z]:)/i.test(file) || file.split(/[/\\]/).includes('..'))) bad('"rule.file" is a path inside this project, without "..".');
  const inputs = {};
  if (d.inputs != null && !plain(d.inputs)) bad('"inputs" gives each input\'s kind: { "amount": "money" }.');
  for (const [k, v] of Object.entries(plain(d.inputs) ? d.inputs : {})) {
    const o = typeof v === 'string' ? { kind: v } : plain(v) ? v : (bad(`The kind of "${k}" must be text, such as "money".`), {});
    known(o, ['kind', 'from', 'to', 'decimals', 'oneOf', 'fields'], `"${k}"`);
    if (o.kind != null) line(o.kind, `The kind of "${k}"`);
    for (const e of ['from', 'to']) if (o[e] != null && typeof o[e] !== 'number' && typeof o[e] !== 'string') bad(`"${e}" of "${k}" must be a number.`);
    if (typeof o.from === 'number' && !Number.isSafeInteger(o.from) && Number.isInteger(o.from)) bad(`"from" of "${k}" is too large for a JSON number. Write it as text.`);
    if (typeof o.to === 'number' && !Number.isSafeInteger(o.to) && Number.isInteger(o.to)) bad(`"to" of "${k}" is too large for a JSON number. Write it as text.`);
    if (o.oneOf != null && (!Array.isArray(o.oneOf) || !o.oneOf.length || o.oneOf.some((x) => typeof x !== 'string'))) bad(`"oneOf" of "${k}" must be a list of texts.`);
    inputs[k] = { ...o };
  }
  const given = [];
  if (d.given != null && !Array.isArray(d.given)) bad('"given" is a list of conditions.');
  for (const [i, g] of (Array.isArray(d.given) ? d.given : []).entries()) { const t = line(g, `"given" ${i + 1}`); if (t) given.push(t); }
  const assumes = [];
  if (d.assumes != null && !Array.isArray(d.assumes)) bad('"assumes" is a list: [{ "call": "fraud.score", "gives": "whole number", "source": "who says so" }].');
  for (const [i, a] of (Array.isArray(d.assumes) ? d.assumes : []).entries()) {
    if (!plain(a)) { bad(`"assumes" ${i + 1} must be an object.`); continue; }
    known(a, ['call', 'gives', 'source'], `"assumes" ${i + 1}`);
    const call = line(a.call, `"call" of "assumes" ${i + 1}`), from = line(a.source, `"source" of "assumes" ${i + 1} (who says it answers this way)`), g = typeof a.gives === 'string' ? { kind: a.gives } : plain(a.gives) ? a.gives : (bad(`"gives" of "assumes" ${i + 1} is a kind, such as "whole number".`), {});
    known(g, ['kind', 'from', 'to', 'decimals', 'oneOf'], `"gives" of "assumes" ${i + 1}`);
    if (call && assumes.some((x) => key(x.call) === key(call))) bad(`"${call}" is assumed twice.`);
    if (call) assumes.push({ call, gives: { ...g }, source: from });
  }
  // How a loop is understood, for a proof: what is true before the first round and after every one, and what gets smaller.
  const loops = [];
  if (d.loops != null && !Array.isArray(d.loops)) bad('"loops" is a list, one for each loop in the rule, in order: [{ "keeps": ["paid + left is debt"], "shrinks": "left" }].');
  for (const [i, l] of (Array.isArray(d.loops) ? d.loops : []).entries()) {
    if (!plain(l)) { bad(`"loops" ${i + 1} must be an object.`); continue; }
    known(l, ['keeps', 'shrinks'], `"loops" ${i + 1}`);
    if (l.keeps != null && !Array.isArray(l.keeps)) bad(`"keeps" of loop ${i + 1} is a list of conditions.`);
    loops.push({ keeps: (Array.isArray(l.keeps) ? l.keeps : []).map((k) => line(k, `"keeps" of loop ${i + 1}`)).filter(Boolean), shrinks: l.shrinks == null ? null : line(l.shrinks, `"shrinks" of loop ${i + 1}`) });
  }
  const enforce = d.enforce ?? 'report';
  if (!['block', 'report'].includes(enforce)) bad('"enforce" is "block" or "report".');
  const claims = [], ids = new Set();
  if (!Array.isArray(d.claims) || !d.claims.length) bad('"claims" is a list with at least one claim.');
  else if (d.claims.length > MOST_CLAIMS) bad(`At most ${MOST_CLAIMS} claims in one file.`);
  else for (const [i, c] of d.claims.entries()) {
    if (!plain(c)) { bad(`Claim ${i + 1} must be an object.`); continue; }
    known(c, ['id', 'says', 'when', 'then', 'never', 'enforce', 'fix'], `Claim ${c.id ?? i + 1}`);
    const id = line(c.id, `The id of claim ${i + 1}`), says = line(c.says, `"says" of claim ${c.id ?? i + 1}`);
    if (id && ids.has(id)) bad(`Two claims have the id "${id}".`);
    ids.add(id);
    if ((c.then == null) === (c.never == null)) bad(`Claim ${id ?? i + 1} needs either "then" (what must be true) or "never" (what must not happen).`);
    const own = c.enforce ?? enforce;
    if (!['block', 'report'].includes(own)) bad(`"enforce" of claim ${id ?? i + 1} is "block" or "report".`);
    claims.push({ id, says, when: c.when == null ? null : line(c.when, `"when" of claim ${id}`), ...(c.then != null ? { then: line(c.then, `"then" of claim ${id}`) } : { never: line(c.never ?? '', `"never" of claim ${id}`) }), enforce: own, ...(c.fix == null ? {} : { fix: line(c.fix, `"fix" of claim ${id}`) }) });
  }
  return { ok: !problems.length, problems, claims: { schema: CLAIMS_SCHEMA, rule: { file, name, version: rule.version == null ? null : String(rule.version) }, inputs, given, ...(assumes.length ? { assumes } : {}), ...(loops.length ? { loops } : {}), claims } };
}

/**
 * The Needs and Promise lines of a Thunder program, as claims sets (one for each function that has them), each the
 * shape readClaims gives. `rule` is how the sets name the file (by default its own name). Gives { ok, sets, problems }:
 * a program that does not compile has no sets, and its problems are said.
 */
export function inlineClaims(path, source, { rule = path.split(/[/\\]/).pop() } = {}) {
  if (!/\.thunder$/i.test(path) || !mayHaveClaims(source) || !isCoreProgram(path, source)) return { ok: true, sets: [], problems: [] };
  const r = compileCore(source, { file: path });
  if (!r.ok) return { ok: false, sets: [], problems: r.diagnostics.filter((d) => d.severity !== 'warning').map((d) => formatDiagnostic(d, path)) };
  return { ok: true, sets: inlineClaimSets(r.program, rule), problems: [] };
}

/** A claim in words: "When answer is "approve": amount is between $0 and $100." */
export const claimText = (c) => `${c.when ? `when ${c.when}, ` : c.then != null ? 'always, ' : ''}${c.then != null ? c.then : `never ${c.never}`}`;

const stable = (v) => (Array.isArray(v) ? `[${v.map(stable).join(',')}]` : plain(v) ? `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}` : JSON.stringify(v));
/** What a claim says, as one hash: its conditions, the inputs' kinds and limits, and what is given. Not its wording or the code. */
export const claimHash = (set, c) => sha256(stable({ rule: { name: key(set.rule.name), version: set.rule.version }, inputs: set.inputs, given: set.given, ...(set.assumes?.length ? { assumes: set.assumes } : {}), when: c.when, then: c.then, never: c.never }));

// ── 2. Joining claims to a rule ─────────────────────────────────────────────────────────────────────────────────

// What each language keeps exactly. Whole numbers past `whole` are not modeled; without `decimals`, sums of decimals are not.
const LIMITS = { __proto__: null, thunder: {}, python: { decimals: false }, typescript: { whole: 2n ** 53n - 1n, decimals: false }, javascript: { whole: 2n ** 53n - 1n, decimals: false },
  // (Rattle: the translation itself stops, or says what it assumes, where a fixed-size number would overflow.)
  rattle: { decimals: false } };
const LANGUAGE_NAME = { __proto__: null, python: 'Python', typescript: 'TypeScript', javascript: 'JavaScript', java: 'Java', csharp: 'C#', go: 'Go', rust: 'Rust', rattle: 'Rattle' };
const OTHER = { whole: 2n ** 31n - 1n, decimals: false };
const NOTE = { python: 'Amounts are whole numbers or exact decimals, not binary floats.', typescript: 'Whole numbers are within 9,007,199,254,740,991 either way, where JavaScript keeps them exactly.', javascript: 'Whole numbers are within 9,007,199,254,740,991 either way, where JavaScript keeps them exactly.',
  rattle: 'A whole number has the size Rattle gives it (u64, i32) only where the claims file says so with "from" and "to".' };

/**
 * The rule a claims file is about, in Thunder Core: its own text, or (for code in another language) Thunder's exact
 * translation of it. Gives { ok, source, language, results, func, notes } or { ok: false, reason }.
 */
export function ruleFor(files, rule, compile = {}) {
  const own = files.filter((f) => f.path === rule.file || f.path.endsWith(`/${rule.file}`));
  if (!own.length) return { ok: false, reason: `${rule.file} was not found.` };
  if (own.length > 1) return { ok: false, reason: `More than one file ends with ${rule.file}: ${own.map((f) => f.path).join(', ')}. Name one of them fully.` };
  const f = own[0], notes = [];
  let source = f.source, language = 'thunder', name = rule.name, line = null, calledAs = rule.name;
  if (/\.thunder$/i.test(f.path)) { if (!isCoreProgram(f.path, f.source)) return { ok: false, reason: `${f.path} is a mission, not a Thunder program. Claims are about a function: "To ${rule.name} …".`, file: f.path }; }
  else {
    language = coreLanguageForFile(f.path);
    if (!language) return { ok: false, reason: `Thunder does not translate ${f.path}.`, file: f.path };
    const c = codeToCore(f.source, language);
    const hits = (c.functions ?? []).filter((x) => key(x.name) === key(rule.name) || key(x.coreName) === key(rule.name));
    if (hits.length !== 1) return { ok: false, reason: hits.length ? `${f.path} has ${hits.length} functions called ${rule.name}.` : `${rule.name} was not found in ${f.path}.`, file: f.path };
    const h = hits[0];
    if (!h.exact) return { ok: false, reason: `Thunder could not translate all of ${rule.name}: ${h.notTranslated?.[0]?.reason ?? h.notTranslated?.[0]?.message ?? 'a step has no exact meaning in Thunder'}.`, file: f.path, line: h.line };
    if (c.module?.notTranslated?.length) notes.push(`${c.module.notTranslated.length} line${c.module.notTranslated.length === 1 ? '' : 's'} of ${f.path} outside its functions ${c.module.notTranslated.length === 1 ? 'was' : 'were'} not translated.`);
    for (const a of h.assumptions ?? []) notes.push(typeof a === 'string' ? a : a.says ?? a.text ?? a.message ?? JSON.stringify(a));
    notes.unshift(`This is about Thunder's translation of ${rule.name}, not about the ${LANGUAGE_NAME[language] ?? language} program itself.`);
    source = c.core; name = h.coreName; calledAs = h.name; line = h.line;
  }
  const r = compileCore(source, { file: f.path, ...compile });
  if (!r.ok) return { ok: false, reason: `${f.path} does not check: ${r.diagnostics.find((x) => x.severity === 'error')?.message ?? 'it has a problem'}`, file: f.path };
  const funcs = r.program.body.filter((b) => b.k === 'func' && !b.endpoint && key(b.name) === key(name));
  if (funcs.length !== 1) return { ok: false, reason: funcs.length ? `${f.path} has ${funcs.length} functions called ${rule.name}.` : `${f.path} has no function called ${rule.name}.`, file: f.path };
  return { ok: true, file: f.path, source, language, result: r, func: funcs[0], line: line ?? funcs[0].line, notes, calledAs, limits: language in LIMITS ? LIMITS[language] : OTHER };
}

/**
 * An answer from outside the program (a library) becomes one more input: nobody here can check how it is made, so the claims
 * say what it can be, and who says so. Changes `at.result`. Gives the added inputs' specs, or throws NotModeled.
 */
function assumeOutside(at, assumes) {
  const { result, func: f } = at, found = [], said = new Map(assumes.map((a) => [key(a.call), a]));
  const simple = (e) => ['name', 'num', 'money', 'bool', 'str', 'nothing', 'field', 'paren'].includes(e.k);
  const go = (x, owner) => {
    if (!x || typeof x !== 'object') return;
    for (const [k, v] of Object.entries(x)) {
      if (['type', 'ref', 'record'].includes(k) || !v || typeof v !== 'object') continue;
      const a = v.k === 'dot' && v.args && v.obj?.k === 'name' ? said.get(key(`${v.obj.text ?? v.obj.name}.${v.attr}`)) : null;
      if (!a) { go(v, owner); continue; }
      if (owner !== f) throw new NotModeled(`${a.call} is called inside "${owner.text}". Call it in "${f.text}" itself, so the claims can say what it answers.`, v.line);
      if (!v.args.every(simple)) throw new NotModeled(`What ${a.call} is given is worked out in the same step. Set it to a name first.`, v.line);
      const kind = KINDS[String(a.gives.kind ?? '').toLowerCase()]; if (!kind) throw new NotModeled(`"${a.gives.kind}" is not a kind an assumed answer can be. Use whole number, number, money, text, or yes/no.`);
      const n = found.filter((y) => y.a === a).length, name = ` outside ${found.length}`, py = `outside_${found.length}`, text = `what ${a.call} answers${n ? ` (call ${n + 1})` : ''}`;
      const p = { name, py, text, type: kind, outside: true }; found.push({ a, p });
      x[k] = { k: 'name', name, text, line: v.line, ref: { kind: 'param', py, line: f.line }, type: kind };
    }
  };
  for (const b of result.program.body) if (b.k === 'func') go(b.body, b);
  for (const a of assumes) if (!found.some((x) => x.a === a)) throw new NotModeled(`The claims say what ${a.call} answers, and "${f.text}" does not call it.`);
  f.params.push(...found.map((x) => x.p)); noLibraries(result);
  return found.map(({ a, p }) => ({ name: p.name, spec: a.gives, says: a }));
}
/** A program with its libraries taken out, for the engine: every call to one was replaced by an assumed answer. */
const noLibraries = (result) => { result.program.body = result.program.body.filter((b) => b.k !== 'use'); result.info.modules = []; return result; };

const kindText = (t) => (t?.k === 'record' ? t.text ?? t.name : t?.k === 'optional' ? `optional ${kindText(t.of)}` : t?.k === 'list' ? (kindText(t.of) ? `list of ${kindText(t.of)}` : null) : KIND_WORDS[t?.k] ?? null);
/** What an input holds when it is not nothing: money, for an optional money input. */
export const baseKind = (x) => (x.kind.k === 'optional' ? x.kind.of.k : x.kind.k);
const usesProgram = (e) => { let hit = null; const seen = new Set(), go = (x) => { if (hit || !x || typeof x !== 'object' || seen.has(x)) return; seen.add(x); if (Array.isArray(x)) { x.forEach(go); return; } if (x.k === 'name' && x.ref && !OWN_NAMES.has(x.ref.kind)) { hit = x.text ?? x.name; return; } if (x.k === 'call') { hit = x.name; return; } for (const [k, v] of Object.entries(x)) if (!['type', 'ref', 'record'].includes(k)) go(v); }; go(e); return hit; };
// A condition's own names: its inputs, a data type's own field, each item of a list ("it"), and the name in "x for each x in …".
// (A condition is one line, so it sets no names of its own: a "var" there can only be the name of each item.)
const OWN_NAMES = new Set(['param', 'subject', 'elem', 'var']);

/**
 * What Needs lines (read, as conditions) say about each list input: the most items it can have, and the limits of each
 * item. Only a part that must be true (one side of "and") counts:
 *   the count of scores is at most 4      (also "is below 5", "is 4", "is between 0 and 4")       -> most 4
 *   scores where it is not between -2 and 2 is empty   (or "where it is below -2 or it is above 2")  -> each from -2 to 2
 * Gives Map(input name -> { most, from, to }), with a BigInt or null in each.
 */
export function listBounds(conditions, { items = false } = {}) {
  const out = new Map(), at = (name) => out.get(name) ?? out.set(name, { most: null, from: null, to: null }).get(name);
  const bare = (x) => (x?.k === 'paren' ? bare(x.e) : x);
  const parts = (x) => { const y = bare(x); return y?.k === 'bin' && y.op === 'and' ? [...parts(y.l), ...parts(y.r)] : [y]; };
  const num = (x) => { const y = bare(x); if (y?.k === 'num' && y.whole) return BigInt(y.text.replace(/_/g, '')); if (y?.k === 'neg') { const n = num(y.e); return n == null ? null : -n; } return null; };
  const input = (x) => { const y = bare(x); return y?.k === 'name' && y.ref?.kind === 'param' ? y.name : null; };
  const countOf = (x) => { const y = bare(x); return y?.k === 'op' && (y.op === 'count' || y.op === 'length') ? input(y.arg) : null; };
  const isItem = (x) => bare(x)?.k === 'name' && bare(x).ref?.kind === 'elem';
  const most = (name, n) => { if (n == null) return; const b = at(name); if (b.most == null || n < b.most) b.most = n < 0n ? -1n : n; };
  const from = (name, n) => { const b = at(name); if (n != null && (b.from == null || n > b.from)) b.from = n; };
  const to = (name, n) => { const b = at(name); if (n != null && (b.to == null || n < b.to)) b.to = n; };
  // The items "where" leaves out are none of them: each says which items are not allowed.
  const leftOut = (name, c) => {
    const y = bare(c);
    if (y?.k === 'bin' && y.op === 'or') { leftOut(name, y.l); leftOut(name, y.r); return; }
    if (y?.k === 'not' && bare(y.e)?.k === 'between' && isItem(bare(y.e).e)) { from(name, num(bare(y.e).lo)); to(name, num(bare(y.e).hi)); return; }
    if (y?.k === 'cmp' && isItem(y.l)) { const n = num(y.r); if (n == null) return; if (y.op === '<') from(name, n); if (y.op === '<=') from(name, n + 1n); if (y.op === '>') to(name, n); if (y.op === '>=') to(name, n - 1n); }
  };
  for (const e of conditions) for (const c of parts(e)) {
    if (c?.k === 'cmp' && countOf(c.l)) { const n = num(c.r); most(countOf(c.l), c.op === '<=' || c.op === '==' ? n : c.op === '<' && n != null ? n - 1n : null); }
    if (c?.k === 'between' && countOf(c.e)) most(countOf(c.e), num(c.hi));
    if (c?.k === 'adj' && c.adj === 'empty' && bare(c.e)?.k === 'where' && input(bare(c.e).list)) leftOut(input(bare(c.e).list), bare(c.e).cond);
  }
  // (`items`: the limits of each item are wanted even with no most count, for a list of any length.)
  if (!items) for (const [name, b] of out) if (b.most == null) out.delete(name);
  return out;
}

/**
 * Put a rule and its claims into one model. Gives
 *   { ok: true, inputs, domain: [term], given, paths, claims: [{ …claim, hash, holds, breaks, reached, problem }], texts, … }
 * or { ok: false, reason, line }. `breaks` is true exactly for the inputs that break the claim.
 */
export function claimModel(files, set, { texts = new Texts(), ids = null, compile, induction = null } = {}) {
  const at = ruleFor(files, set.rule, compile);
  if (!at.ok) return at;
  const { func: f, result } = at;
  let outside = [];
  if (set.assumes?.length) try { outside = assumeOutside(at, set.assumes); } catch (e) { if (!(e instanceof NotModeled)) throw e; return { ok: false, reason: e.message, line: e.line ?? at.line, file: at.file, language: at.language, notes: at.notes }; }
  const lowered = new Map(Object.entries(set.inputs).map(([k, v]) => [key(k), { name: k, ...v }]));
  const records = new Map(result.program.body.filter((b) => b.k === 'record').map((b) => [b.name, b]));
  const fail = (reason, line = null) => ({ ok: false, reason, line, file: at.file, language: at.language, notes: at.notes });
  for (const [k, v] of lowered) if (!f.params.some((p) => key(p.name) === k)) return fail(`The claims name the input "${v.name}", and ${f.text} does not take it. It takes: ${f.params.map((p) => p.text).join(', ') || 'nothing'}. If it was renamed, review the claims.`, at.line);
  if (f.params.some((p) => key(p.name) === 'answer')) return fail('An input is called "answer", which claims use for what the rule gives.', at.line);
  const inputs = [], kinds = [], specs = [], notes = [...at.notes];
  try {
    for (const p of f.params) {
      const spec = p.outside ? outside.find((x) => x.name === p.name).spec : lowered.get(key(p.name)), said = spec?.kind == null ? null : KINDS[spec.kind.toLowerCase()] ?? (p.outside ? undefined : LIST_KINDS[spec.kind.toLowerCase()]) ?? (records.has(spec.kind.toLowerCase()) ? { k: 'record', name: spec.kind.toLowerCase(), text: spec.kind } : undefined);
      if (said === undefined) return fail(`"${spec.kind}" is not a kind Thunder knows. Use whole number, number, money, text, yes/no, or a data type of the file.`);
      const own = p.type && p.type.k !== 'unknown' ? p.type : null;
      if (own && said && kindText(own) !== kindText(said)) return fail(`The claims say "${p.text}" is ${kindText(said)}, and ${f.text} receives it as ${kindText(own) ?? own.k}.`, at.line);
      const kind = own ?? said;
      if (!kind) return fail(set.inline ? `Say what kind "${p.text}" is on the "To" line, so its Needs and Promises can be checked: To ${f.text} with ${p.text} as whole number` : `Say what kind "${p.text}" is in the claims file: "inputs": { "${p.text}": "whole number" }.`, at.line);
      kinds.push(kind); specs.push(spec);
    }
    // Conditions are read by Thunder's own checker, as a small function after the program.
    const ret = result.program.body.includes(f) && f.ret && kindText(f.ret) ? kindText(f.ret) : null;
    // An input may be written as the code writes it (amount_cents) or as Thunder does (amount cents).
    const inThunder = (text) => text.replace(/"(?:[^"\\]|\\.)*"|[A-Za-z_$][\w$]*/g, (w) => (w.includes('_') && f.params.find((p) => key(p.name) === key(w))?.text) || w);
    const read = (said, withAnswer, more = []) => {
      const text = inThunder(said);
      const head = [...f.params.filter((p) => !p.outside).map((p, i) => `${p.text} as ${kindText(kinds[i])}`), ...(withAnswer ? [`answer${ret ? ` as ${ret}` : ''}`] : []), ...more.map((m) => `${m.text}${kindText(m.type) ? ` as ${kindText(m.type)}` : ''}`)];
      const src = `${at.source.replace(/\s+$/, '')}\n\nTo claim condition:\n${head.length ? `  Receive ${head.join(', ')}\n` : ''}  Give ${text}\n`;
      const r = compileCore(src, { file: at.file, claims: false });
      const g = r.program?.body.filter((b) => b.k === 'func' && b.name === 'claim condition') ?? [];
      const err = r.diagnostics.find((x) => x.severity === 'error');
      if (!r.ok || g.length !== 1 || g[0].body.length !== 1 || g[0].body[0].k !== 'give') throw new NotModeled(`Thunder could not read the condition "${text}"${err ? `: ${err.message}` : '.'}`);
      if (outside.length) noLibraries(r);
      const used = usesProgram(g[0].body[0].e);
      if (used) throw new NotModeled(`The condition "${text}" uses "${used}" from the program. A claim says its own values, so that changing the program cannot change the claim.`);
      return { text, func: g[0], result: r, answers: usesAnswer(g[0].body[0].e) };
    };
    const usesAnswer = (e) => JSON.stringify(e, (k, v) => (['type', 'ref', 'record'].includes(k) ? undefined : v)).includes('"name":"answer"');
    // A list is modeled only up to the most count a Needs line (a "given") says, and within the limits it says each item has.
    const bounds = kinds.some((k) => k.k === 'list') ? listBounds(set.given.map((text) => read(text, false).func.body[0].e)) : new Map();
    for (const [i, p] of f.params.entries()) {
      const kind = kinds[i], b = kind.k === 'list' ? bounds.get(p.name) ?? (induction ? listBounds(set.given.map((text) => read(text, false).func.body[0].e), { items: true }).get(p.name) : null) : null;
      // (`listBound`: a list a proof could still cover for any length, by a loop invariant: list-induction.mjs.)
      if (!induction && kind.k === 'list' && b?.most > BigInt(MOST_ITEMS)) return { ...fail(`A proof covers lists of at most ${MOST_ITEMS} items, and the Needs lines let "${p.text}" have ${b.most}. Say a smaller most count.`, at.line), ...(kind.of?.k === 'whole' ? { listBound: p.text } : {}) };
      const spec = induction && kind.k === 'list' ? { ...specs[i], anyLength: true, from: b?.from ?? null, to: b?.to ?? null } : b ? { ...specs[i], most: b.most, from: b.from, to: b.to } : specs[i];
      let one = null;
      // (A list that is refused is refused at the function's own line.)
      if (induction || !(kind.k === 'list' && !b && kind.of?.k === 'whole')) try { one = inputOf(p.text, ids?.get(key(p.name)) ?? `i${i}`, kind, spec, { texts, records, wholeMost: at.limits.whole ?? null }); } catch (e) { if (e instanceof NotModeled && kind.k === 'list' && e.line == null) e.line = at.line; throw e; }
      if (!one) return { ...fail(`A list with no most count is not modeled. Say how many items "${p.text}" can have, ${set.inline ? 'with a Needs line' : 'in "given"'}: ${set.inline ? 'Needs ' : ''}the count of ${p.text} is at most 4. A proof then covers lists up to that count, and never longer ones.`, at.line), listBound: p.text };
      if (one.record?.rules?.length) notes.push(`Every ${one.record.text} given keeps its own Never rules.`);
      inputs.push({ id: ids?.get(key(p.name)) ?? `i${i}`, key: key(p.name), name: p.text, py: p.py, kind, ...(p.outside ? { outside: true } : {}), ...one });
    }
    const lists = inputs.filter((x) => x.kind.k === 'list').map((x) => ({ input: x.name, most: x.most == null ? null : Number(x.most), ...(x.value.abstract ? { from: x.value.from == null ? null : String(x.value.from), to: x.value.to == null ? null : String(x.value.to) } : { from: x.leaves[1]?.lo == null ? null : String(x.leaves[1].lo), to: x.leaves[1]?.hi == null ? null : String(x.leaves[1].hi) }) }));
    if (at.language !== 'thunder' && inputs.some((x) => x.leaves.some((l) => !['yesno', 'text'].includes(l.k)))) notes.push(NOTE[at.language] ?? 'Whole numbers are within 2,147,483,647 either way.');
    const domain = inputs.flatMap((x) => x.limits), own = inputs.filter((x) => !x.outside);
    for (const o of outside) notes.push(`Assumed, not checked: ${inputs.find((x) => x.py === f.params.find((p) => p.name === o.name).py).says.replace(/^what (\S+) answers( \(call \d+\))?: /, '$1$2 always answers ')}. Says who: ${o.says.source}.`);
    const opts = { texts, wholeMost: at.limits.whole ?? null, decimals: at.limits.decimals !== false };
    // A given record keeps its Never rules, so inputs that break them cannot happen.
    for (const x of inputs) if (x.record?.rules?.length) for (const n of x.record.rules) {
      const fieldsIn = { k: 'func', name: ' given', text: 'given', line: n.line, params: [{ name: ' r' }], body: [{ k: 'give', line: n.line, e: { k: 'new', record: x.record.name, line: n.line, fields: x.record.fields.map((y) => ({ name: y.name, py: y.py, e: { k: 'field', obj: { k: 'name', name: ' r' }, name: y.name, py: y.py } })) } }] };
      domain.push(or(...pathsOf([result], fieldsIn, [x.value], opts).filter((o) => o.stops == null).map((o) => o.when)));
      break; // (building it once checks every rule)
    }
    // Whether a condition is true at the end of one path. One about `answer` is false where there is no answer.
    const truth = (c, path, more = {}) => {
      if (c.answers && (path.stops != null)) return FALSE;
      const ways = pathsOf([c.result], c.func, [...(path.inputs ?? own.map((x) => x.value)), ...(c.answers ? [path.gives] : c.func.params.length > own.length ? [{ k: 'nothing' }] : [])], { ...opts, ...more, start: path.when });
      if (ways.some((w) => w.stops != null)) throw new NotModeled(`The condition "${c.text}" can stop (a value may be nothing). Check for that first.`);
      return or(...ways.map((w) => { if (w.gives?.k !== 'yesno') throw new NotModeled(`"${c.text}" is not a yes or no condition.`); return and(w.when, w.gives.t); }));
    };
    // What the claims file says about the rule's loops, in order.
    const loops = [], asks = [], every = []; let ways = 0;
    if (set.loops?.length) {
      const locals = new Map(), go = (x) => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) { x.forEach(go); return; } if (['while', 'times', 'range', 'each'].includes(x.k)) every.push(x); for (const t of [x.target, x.v]) if (['set', 'increase', 'decrease', 'range'].includes(x.k) && (t?.k === 'name' || (x.k === 'range' && t?.name)) && !f.params.some((p) => p.name === t.name)) locals.set(t.name, { text: t.text, type: x.k === 'range' ? { k: 'whole' } : t.type }); for (const k of ['body', 'branches', 'otherwise']) go(x[k]); };
      go(f.body); if (!locals.has('rounds') && !f.params.some((p) => p.name === 'rounds')) locals.set('rounds', { text: 'rounds', type: { k: 'whole' } });
      if (set.loops.length > every.length) return fail(`The claims describe ${set.loops.length} loop${set.loops.length === 1 ? '' : 's'}, and ${f.text} has ${every.length}.`, at.line);
      const more = [...locals.values()], args = (g, vals) => g.params.map((p) => vals.get(p.name) ?? { k: 'nothing' });
      for (const l of set.loops) loops.push({
        keeps: l.keeps.map((text) => { const c = read(text, false, more); return { text, term: (vals, when) => truth({ ...c, answers: false }, { when, stops: null, inputs: args(c.func, vals) }, { onPaper: true, decimals: true }) }; }),
        shrinks: l.shrinks == null ? null : (() => { const c = read(l.shrinks, false, more); return { text: l.shrinks, value: (vals, when) => { const w = pathsOf([c.result], c.func, args(c.func, vals), { ...opts, start: when, onPaper: true, decimals: true }); if (w.length !== 1 || !['whole', 'number', 'money'].includes(w[0].gives?.k)) throw new NotModeled(`"shrinks" is a number that gets smaller every round, and "${l.shrinks}" is not one.`); return w[0].gives; } }; })(),
      });
    }
    // A list of any length (list-induction.mjs): what the promises would say if the list ended where a loop is now. Each
    // is only a candidate for what stays true in every round; Z3 checks it before it is used.
    const hook = induction ? { chosen: induction.chosen ?? null, instances: [], count: 0, loop: null, candidates: null } : null;
    if (hook) {
      const pre = set.claims.flatMap((c, i) => { try { return [{ i, c, when: c.when ? read(c.when, true) : null, want: read(c.then ?? c.never, true) }]; } catch (e) { if (e instanceof NotModeled) return []; throw e; } });
      hook.candidates = ({ outcomes, list, prefix }) => pre.flatMap(({ i, c, when, want }) => {
        try {
          const vals = own.map((x) => (x.value === list ? prefix : x.value));
          const breaks = outcomes.map((o) => { const p = { ...o, inputs: vals }, w = when ? truth(when, p) : p.when; if (w.op === 'bool' && !w.v) return FALSE; const t = truth(want, { ...p, when: w }); return c.then != null ? and(w, not(t)) : t; });
          return [{ key: `promise ${i + 1}`, text: `"${c.says}" holds for the items so far`, term: not(or(...breaks)), claim: c.id }];
        } catch (e) { if (e instanceof NotModeled) return []; throw e; }
      });
    }
    const paths = pathsOf([result], f, inputs.map((x) => x.value), { ...opts, ...(hook ? { induction: hook } : {}), ...(loops.length ? { loops: { of: (s) => loops[every.indexOf(s)] ?? null, next: () => ++ways, ask: (a) => asks.push(a) } } : {}) });
    // (For a list of any length, a Needs line about the list is left out, except the limits of each item: a proof that
    // does not lean on it holds for every list, so it holds for the lists the Needs allow too.)
    const aboutList = (c) => { const names = new Set(inputs.filter((x) => x.value?.abstract).map((x) => x.key)); let hit = false; const go = (y) => { if (hit || !y || typeof y !== 'object') return; if (Array.isArray(y)) { y.forEach(go); return; } if (y.k === 'name' && y.ref?.kind === 'param' && names.has(key(y.name))) { hit = true; return; } for (const [kk, vv] of Object.entries(y)) if (!['type', 'ref', 'record'].includes(kk)) go(vv); }; go(c.func.body[0].e); return hit; };
    const given = set.given.flatMap((text) => { const c = read(text, false); if (hook && aboutList(c)) return []; return [{ text, term: truth(c, { when: TRUE, stops: null }), check: c }]; });
    // What callers promise: what is given, and the limits the claims file puts on an input. (Read only when asked for.)
    const promised = () => [...given, ...inputs.filter((x) => !x.outside).flatMap((x) => {
      const spec = lowered.get(x.key), lit = (v) => (x.kind.k === 'money' ? `${String(v).startsWith('-') ? '-' : ''}$${String(v).replace('-', '')}` : String(v));
      if (!spec || !['whole', 'number', 'money', 'text'].includes(x.kind.k)) return [];
      return [...(spec.from == null ? [] : [`${x.name} is at least ${lit(spec.from)}`]), ...(spec.to == null ? [] : [`${x.name} is at most ${lit(spec.to)}`]), ...(spec.oneOf ? [spec.oneOf.map((t) => `${x.name} is ${JSON.stringify(t)}`).join(' or ')] : [])];
    }).map((text) => ({ text, check: read(text, false) }))];
    const claims = set.claims.map((c) => {
      const base = { ...c, hash: claimHash(set, c), words: claimText(c) };
      try {
        const when = c.when ? read(c.when, true) : null, want = read(c.then ?? c.never, true);
        const breaks = [], reached = [];
        for (const p of paths) {
          const w = when ? truth(when, p) : p.when; if (w.op === 'bool' && !w.v) continue;
          reached.push(w);
          const t = truth(want, { ...p, when: w });
          breaks.push(c.then != null ? and(w, not(t)) : t);
        }
        // Would it hold for any answer at all? Then what is given already says it, and the rule is not checked by it.
        return { ...base, breaks: or(...breaks), reached: or(...reached), when_: when, want, problem: null, free: free(when, want, c) };
      } catch (e) { if (!(e instanceof NotModeled)) throw e; return { ...base, problem: e.message }; }
    });
    function free(when, want, c) {
      const a = inputOf('answer', 'any', f.ret, null, { texts, records, wholeMost: null }, 0), p = { when: and(...a.limits), gives: a.value, stops: null };
      const w = when ? truth(when, p) : p.when, t = truth(want, { ...p, when: w });
      return c.then != null ? and(w, not(t)) : t;
    }
    const answerLimits = (() => { try { return inputOf('answer', 'any', f.ret, null, { texts, records, wholeMost: null }, 0).limits; } catch (e) { if (e instanceof NotModeled) return null; throw e; } })();
    return { ok: true, ...(lists.length ? { lists } : {}), ...(hook ? { induction: hook } : {}), answerLimits, loops: asks, promised, truth, opts, own, records, file: at.file, language: at.language, line: at.line, source: at.source, func: f, result, inputs, domain, given, paths, claims, texts, notes, limits: at.limits, calledAs: at.calledAs };
  } catch (e) {
    if (e instanceof NotModeled) return fail(e.message, at.language === 'thunder' ? e.line : at.line);
    throw e;
  }
}

const sameTerm = (a, b) => a === b || (a.op === b.op && (a.op === 'int' || a.op === 'bool' ? a.v === b.v : a.op === 'var' ? a.id === b.id : a.a?.length === b.a?.length && a.a.every((x, i) => sameTerm(x, b.a[i]))));
/**
 * The inputs for which two sets of ways through a rule end differently. `messages`: what is said when both stop counts too.
 * Gives { differ: term } or { problem }.
 */
export function answersDiffer(before, after, { messages = false } = {}) {
  const eq = (a, b) => {
    if (a.k === 'maybe' || b.k === 'maybe') { const na = a.k === 'maybe' ? a.none : bool(a.k === 'nothing'), nb = b.k === 'maybe' ? b.none : bool(b.k === 'nothing'); const va = a.k === 'maybe' ? a.v : a, vb = b.k === 'maybe' ? b.v : b; return or(and(na, nb), and(not(na), not(nb), va.k === 'nothing' || vb.k === 'nothing' ? FALSE : eq(va, vb))); }
    if (a.k === 'record' && b.k === 'record') return a.name === b.name && a.fields.size === b.fields.size && [...a.fields.keys()].every((k) => b.fields.has(k)) ? and(...[...a.fields].map(([k, v]) => eq(v, b.fields.get(k)))) : FALSE;
    if (a.k === 'nothing' || b.k === 'nothing') return bool(a.k === b.k);
    const num = (v) => v.k === 'whole' || v.k === 'number';
    if (a.k !== b.k && !(num(a) && num(b))) return FALSE;
    if ((a.scale ?? 0) === (b.scale ?? 0) && sameTerm(a.t, b.t)) return TRUE;
    const s = Math.max(a.scale ?? 0, b.scale ?? 0), up = (v) => times(10n ** BigInt(s - (v.scale ?? 0)), v.t);
    return same(up(a), up(b));
  };
  if (before.length * after.length > 30000) return { problem: 'There are too many ways through these two rules to compare them all.' };
  const ends = (p, q) => (p.stops != null && q.stops != null ? bool(!messages || p.stops === q.stops) : p.stops != null || q.stops != null ? FALSE : eq(p.gives, q.gives));
  return { differ: or(...before.flatMap((p) => after.map((q) => and(p.when, q.when, not(ends(p, q)))))) };
}

/**
 * Two versions of a rule in one model. Gives { ok, before, after, differ: term, inputs, domain } where `differ` is true
 * exactly for the inputs where one answers and the other stops, or their answers are not the same.
 */
export function differenceModel(oldFiles, newFiles, oldSet, newSet = oldSet, { compileNew } = {}) {
  const texts = new Texts();
  const before = claimModel(oldFiles, { ...oldSet, claims: [] }, { texts }); if (!before.ok) return { ok: false, side: 'before', ...before };
  const ids = new Map(before.inputs.map((x) => [x.key, x.id]));
  const after = claimModel(newFiles, { ...newSet, claims: [] }, { texts, ids, compile: compileNew }); if (!after.ok) return { ok: false, side: 'after', ...after };
  const names = (m) => m.inputs.map((x) => x.key).sort().join();
  if (names(before) !== names(after)) return { ok: false, side: 'after', reason: `They do not take the same inputs: ${before.inputs.map((x) => x.name).join(', ')}, and ${after.inputs.map((x) => x.name).join(', ')}.`, file: after.file, line: after.line };
  for (const x of before.inputs) { const y = after.inputs.find((z) => z.key === x.key); if (kindText(x.kind) !== kindText(y.kind)) return { ok: false, side: 'after', reason: `"${x.name}" is ${kindText(x.kind)} in one and ${kindText(y.kind)} in the other.`, file: after.file, line: after.line }; }
  const { differ, problem } = answersDiffer(before.paths, after.paths);
  if (problem) return { ok: false, side: 'after', reason: problem, file: after.file, line: after.line };
  return { ok: true, before, after, differ, inputs: before.inputs, domain: [...before.domain, ...after.domain], given: before.given, texts, notes: [...new Set([...before.notes, ...after.notes])] };
}

/**
 * What a rule is given is a promise its callers keep. Every other function of the file that calls it is checked: can it get
 * to the call with inputs that break the promise? Gives [{ id, says, words, hash, model, problem | breaks, reached, line }],
 * one for each caller, where `breaks` and `reached` are about the caller's own inputs.
 */
export function callersOf(files, set, model) {
  if (!model.ok) return [];
  const calls = (b) => { const out = [], seen = new Set(), go = (x) => { if (!x || typeof x !== 'object' || seen.has(x)) return; seen.add(x); if (Array.isArray(x)) { x.forEach(go); return; } if (x.k === 'call' && x.name === model.func.name && x.ref?.kind !== 'param') out.push(x.line); for (const [k, v] of Object.entries(x)) if (!['type', 'ref', 'record'].includes(k)) go(v); }; go(b.body ?? b); return out; };
  const tops = model.result.program.body, out = [];
  if (!tops.some((b) => b !== model.func && !['test', 'tests', 'record'].includes(b.k) && calls(b).length)) return [];
  const promised = model.promised(); if (!promised.length) return [];
  const words = `it calls ${model.func.text} only when ${promised.map((g) => g.text).join(' and ')}`;
  const entry = (who, lines, more) => ({ id: `given, in ${who}`, says: `${who} keeps what ${model.func.text} is given`, words, hash: sha256(stable({ caller: who, rule: set.rule, promised: promised.map((g) => g.text) })), enforce: set.claims.some((c) => c.enforce === 'block') ? 'block' : 'report', caller: who, line: lines[0], lines, ...more });
  const outside = tops.filter((b) => b.k !== 'func' && b.k !== 'test' && b.k !== 'tests' && b.k !== 'record').flatMap(calls);
  if (outside.length) out.push(entry('the main program', outside, { problem: `Line ${outside.join(', ')}: a call from the main program is not modeled. Put it in a function, or check the inputs first.` }));
  for (const h of tops.filter((b) => b.k === 'func' && b !== model.func)) {
    const lines = calls(h); if (!lines.length) continue;
    const m = claimModel(files, { schema: CLAIMS_SCHEMA, rule: { file: set.rule.file, name: h.text }, inputs: {}, given: [], claims: [] }, { texts: model.texts });
    if (!m.ok) { out.push(entry(h.text, lines, { problem: `${h.text} could not be checked: ${m.reason}` })); continue; }
    try {
      const breaks = [], reached = [], sites = [];
      pathsOf([m.result], m.func, m.inputs.map((x) => x.value), { ...m.opts, onCall: (g, vals, pc, line) => {
        if (g.name !== model.func.name) return;
        const kept = and(...promised.map((c) => model.truth(c.check, { when: pc, stops: null, inputs: vals })));
        reached.push(pc); breaks.push(and(pc, not(kept))); sites.push({ line, vals, pc });
      } });
      out.push(entry(h.text, lines, { model: { ...m, texts: model.texts, claims: [{ breaks: or(...breaks), reached: or(...reached) }] }, breaks: or(...breaks), reached: or(...reached), sites, promised, problem: null }));
    } catch (e) { if (!(e instanceof NotModeled)) throw e; out.push(entry(h.text, lines, { problem: `${h.text} could not be checked: ${e.message}` })); }
  }
  return out;
}

/**
 * One example of a caller breaking the promise, run again: the caller in Thunder's engine, and each thing given read by it
 * with the values handed over. Gives { values, says, gave, line } or null when the engine does not agree.
 */
export function brokenCall(model, c, vars) {
  const r = claimRunner(c.model)(vars); if (r.failed || !r.agrees) return null;
  const site = c.sites.find((s) => valueOf(s.pc, vars) && c.promised.some((g) => !givenHolds(model, g, s.vals, vars))); if (!site) return null;
  return { values: r.values, says: valuesText(c.model, r.values), gave: model.own.map((x, i) => `${x.name} ${plainText(site.vals[i], vars, model.texts)}`).join(' and '), line: site.line };
}

/** What the evidence is bound to: change any of these and it must be checked again. */
export function claimIdentity(files, set, model) {
  return { claims: sha256(stable(set)), rule: sha256(model.source ?? ''), file: sha256(files.find((f) => f.path === model.file)?.source ?? ''), encoding: encodingOf(model) };
}
/** Which model a result rests on: a rule with a list in it is thunder-encoding-3; every other rule is as before. */
export const encodingOf = (model) => (model?.lists?.length ? LIST_ENCODING_VERSION : ENCODING_VERSION);
/** The most count used to look for an example when the Needs give a list none. */
export const EXAMPLE_MOST = 4;
export const ANY_SCOPE = (input) => `for lists of any length (${input})`;

/** The claims set with one more Needs line: at most EXAMPLE_MOST items in `input`. For examples, never for a proof of any length. */
export const exampleSet = (set, input) => ({ ...set, given: [...set.given, `the count of ${input} is at most ${EXAMPLE_MOST}`] });

/**
 * A model to run examples and write tests with: the rule's own, or (for a list with no most count) the one with at most
 * EXAMPLE_MOST items. Gives claimModel's result.
 */
export function modelForExamples(files, set) {
  const m = claimModel(files, set);
  if (m.ok || !m.listBound) return m;
  const e = claimModel(files, exampleSet(set, m.listBound));
  return e.ok ? e : m;
}

/** Each list's scope in words: "for lists of up to 4 items (scores)", or "for lists of any length (scores)". null without a list. */
export const listsWords = (lists) => (lists?.length ? lists.map((l) => (l.most == null ? `for lists of any length (${l.input})` : `for lists of up to ${l.most} item${l.most === 1 ? '' : 's'} (${l.input})`)).join(', ') : null);
/** The most count of each list, the way every result says it: "for lists of up to 4 items (scores)". null without a list. */
export function listScope(model) {
  if (!model?.lists?.length) return null;
  return model.lists.map((l) => `for lists of up to ${l.most} item${l.most === 1 ? '' : 's'} (${l.input})`).join(', ');
}

// ── 3. One set of inputs, in Thunder ────────────────────────────────────────────────────────────────────────────

const textFor = (leaf, v, texts) => (leaf.k === 'yesno' ? v : leaf.k === 'text' ? texts.textOf(v) : leaf.k === 'whole' ? (v >= -(2n ** 53n) && v <= 2n ** 53n ? Number(v) : v.toString()) : decimalText(v, leaf.scale, leaf.k === 'money' ? 2 : 0));
const engineValue = (value, vars, texts, eng, records) => {
  const at = (t) => valueOf(t, vars);
  switch (value.k) {
    case 'yesno': return at(value.t);
    case 'text': return texts.textOf(at(value.t));
    case 'whole': return at(value.t);
    case 'number': return Dec.parse(decimalText(at(value.t), value.scale));
    case 'money': return Money.of(decimalText(at(value.t), value.scale));
    case 'nothing': return null;
    case 'list': return value.items.filter((x) => at(x.on)).map((x) => engineValue(x.v, vars, texts, eng, records));
    case 'maybe': return at(value.none) ? null : engineValue(value.v, vars, texts, eng, records);
    case 'record': {
      const which = value.alts ? texts.textOf(at(value.fields.get('which').t)) : null, has = which ? new Set(['which', ...value.alts.find((a) => a.name === which).fields.map((x) => x.name)]) : null;
      const given = new Map(), r = records.get(value.name);
      for (const x of r.fields) if (!has || has.has(x.name)) given.set(x.py, engineValue(value.fields.get(x.py), vars, texts, eng, records));
      return eng.newRecord(eng.recordClass(r.py), given);
    }
    default: throw new Error(`no value of kind ${value.k}`);
  }
};
const sameValue = (a, b) => (a instanceof RecordVal && b instanceof RecordVal ? a.cls.py === b.cls.py && [...a.f].every(([k, v]) => sameValue(v ?? null, b.f.get(k) ?? null)) : (a ?? null) === null || (b ?? null) === null ? (a ?? null) === (b ?? null) : typeof a === typeof b || (typeof a !== 'boolean' && typeof b !== 'boolean') ? eq(a, b) : false);

/** One thing given, read by the engine with the values a caller hands over. */
function givenHolds(model, g, vals, vars) {
  const run = engineForCalls({ results: [g.check.result] }); if (run.failed) return false;
  const mod = run.mods[0], records = new Map(g.check.result.program.body.filter((b) => b.k === 'record').map((b) => [b.name, b])), eng = { newRecord: (c, x) => run.eng.newRecord(c, x), recordClass: (py) => mod.globals.get(py) };
  return run.call(mod, g.check.func, vals.map((v) => engineValue(v, vars, model.texts, eng, records))) === true;
}
const plainText = (v, vars, texts) => { const x = engineValue(v, vars, texts, { newRecord: () => null, recordClass: () => null }, new Map([[v.name, { fields: [] }]])); return typeof x === 'string' ? `"${x}"` : x == null ? (v.k === 'record' ? `a ${v.name}` : 'nothing') : show(x); };

/** A runner for one model: each input set through Thunder's own engine, with the claims' conditions checked there too. */
export function claimRunner(model) {
  const load = (result) => {
    const run = engineForCalls({ results: [result] });
    if (run.failed) return run;
    const mod = run.mods[0], records = new Map(result.program.body.filter((b) => b.k === 'record').map((b) => [b.name, b]));
    const eng = { newRecord: (c, g) => run.eng.newRecord(c, g), recordClass: (py) => mod.globals.get(py) };
    return { args: (vars, inputs) => inputs.map((x) => engineValue(x.value, vars, model.texts, eng, records)), call: (f, args) => run.call(mod, f, args), one: (v, vars) => engineValue(v, vars, model.texts, eng, records) };
  };
  const main = load(model.result), conditions = new Map();
  const holds = (c, vars, answer) => {
    if (c.answers && !answer.ok) return false;
    const run = conditions.get(c) ?? conditions.set(c, load(c.result)).get(c);
    const args = run.args(vars, model.own);
    return run.call(c.func, c.func.params.length > model.own.length ? [...args, c.answers ? answer.value : null] : args) === true;
  };
  /** Gives { values, answer, stops, breaks: (claim) => boolean, agrees }: `agrees` is false when the model and Thunder differ. `own`: the rule itself says what it stops with. */
  return (vars) => {
    if (main.failed) return { failed: main.failed };
    const answer = { ok: true, value: null };
    try { answer.value = main.call(model.func, main.args(vars, model.inputs)); } catch (e) { answer.long = e instanceof OutOfSteps; if (e instanceof OutOfSteps || !(e instanceof PyErr || e?.name === 'ThunderErr' || e?.kind || e?.type)) { if (!(e instanceof Error) && !e?.message) throw e; } answer.ok = false; answer.stops = String(e.message ?? e); }
    // (With a loop, the model knows only what the loop keeps. Thunder's engine, which ran every round, is what counts.)
    const path = model.loops?.length ? [] : model.paths.filter((p) => valueOf(p.when, vars));
    const agrees = model.loops?.length ? !answer.long : path.length === 1 && (path[0].stops != null) === !answer.ok && (!answer.ok || sameValue(answer.value, main.one(path[0].gives, vars)));
    const breaks = (c, a) => (!c.when_ || holds(c.when_, vars, a)) && (c.then != null ? !holds(c.want, vars, a) : holds(c.want, vars, a));
    return {
      // What some other run of the rule answered for these inputs, said as text (a record: each field's text). Gives the
      // same things about it, or null when the text is not a value of the kind the rule gives.
      other: (said) => { const gives = path.length === 1 && path[0].gives ? readValue(path[0].gives, said, model.texts) : null; if (!gives) return null; const a = { ok: true, value: main.one(gives, vars) }; return { answer: a.value === null ? 'nothing' : show(a.value), moves: movesOf(model, gives, vars), breaks: (c) => breaks(c, a) }; },
      values: valuesFor(model, vars), answer: answer.ok ? (answer.value === null ? 'nothing' : show(answer.value)) : null, ...(answer.ok ? {} : { stops: answer.stops, own: path.length === 1 && path[0].stops === answer.stops }), raw: () => answer.value, moves: answer.ok && agrees && path.length ? movesOf(model, path[0].gives, vars) : null, line: path[0]?.line ?? null, agrees,
      breaks: (c) => breaks(c, answer), reached: (c) => !c.when_ || holds(c.when_, vars, answer),
    };
  };
}

/** A value written the way Thunder says it ("$14.00", "yes"), as the model's value of the same kind as `like`, or null. */
function readValue(like, said, texts) {
  if (like.k === 'maybe') return said === 'nothing' ? { k: 'nothing' } : readValue(like.v, said, texts);
  if (like.k === 'record') {
    if (!said || typeof said !== 'object') return null;
    const fields = new Map([...like.fields].map(([k, v]) => [k, k in said ? readValue(v, said[k], texts) : null]));
    return [...fields.values()].includes(null) ? null : { ...like, fields };
  }
  if (typeof said !== 'string') return null;
  if (like.k === 'yesno') return said === 'yes' || said === 'no' ? { k: 'yesno', t: bool(said === 'yes') } : null;
  if (like.k === 'nothing') return said === 'nothing' ? like : null;
  if (like.k === 'text') return { ...like, t: int(texts.id(said)) };
  if (!/^-?\$?[\d,]+(\.\d+)?$/.test(said) || (like.k === 'money') !== said.includes('$')) return null;
  const d = decimalOf(said.replace(/[$,]/g, '')); if (!d || (like.k === 'whole' && d.scale)) return null;
  return like.k === 'whole' ? { ...like, t: int(d.v) } : { ...like, t: int(d.v), scale: d.scale };
}

/**
 * What an answer does to the amounts it was given, the way a person says it: "takes $10 from sender and adds $9 to
 * recipient". Said when the answer is a thing with the same amounts in it as the inputs, by name. null when it is not.
 */
export function movesOf(model, gives, vars) {
  if (gives?.k !== 'record') return null;
  const said = [];
  for (const x of model.inputs) {
    const to = gives.fields.get(x.py) ?? gives.fields.get(x.name), from = x.value;
    if (!to || to.k !== from.k || !['money', 'whole', 'number'].includes(to.k)) continue;
    const scale = Math.max(to.scale ?? 0, from.scale ?? 0), up = (v) => valueOf(v.t, vars) * 10n ** BigInt(scale - (v.scale ?? 0)), d = up(to) - up(from);
    const size = decimalText(d < 0n ? -d : d, scale, 0), cash = to.k === 'money' ? `$${/\.\d$/.test(size) ? `${size}0` : size}` : size;
    said.push(d === 0n ? `leaves ${x.name} as it was` : d < 0n ? `takes ${cash} from ${x.name}` : `adds ${cash} to ${x.name}`);
  }
  if (!said.length) return null;
  return said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said.at(-1)}` : said[0];
}

/** What a rule answers for input values given as plain data (as valuesFor writes them), or null when it cannot be run. */
export function answerFor(files, set, values) { return ranFor(files, set, values)?.answer ?? null; }
/** The same, with what it does to the amounts it was given: { answer, moves }. */
export function ranFor(files, set, values) {
  const m = claimModel(files, { ...set, claims: [] }); if (!m.ok) return null;
  const vars = varsFor(m, values); if (!vars) return null;
  const r = claimRunner(m)(vars);
  return r.failed || !r.agrees ? null : r.stops != null ? { answer: 'Stops', moves: null } : { answer: r.answer, moves: r.moves };
}

/** Input values as plain data, as the model's own: valuesFor the other way. null when one is a record or does not fit. */
export function varsFor(m, values) {
  const vars = new Map();
  for (const x of m.inputs) {
    const maybe = x.kind.k === 'optional', own = maybe ? x.leaves.slice(1) : x.leaves;
    if (x.kind.k === 'list') {
      // A list: its count, and each item that is there. (The places after the count hold the smallest value allowed.)
      const v = values[x.name]; if (!Array.isArray(v) || v.length > x.most) return null;
      vars.set(own[0].id, BigInt(v.length));
      for (const l of own.slice(1)) { const d = l.item <= v.length ? decimalOf(String(v[Number(l.item) - 1])) : { v: l.lo ?? 0n, scale: 0 }; if (!d || d.scale) return null; vars.set(l.id, d.v); }
      continue;
    }
    if (own.length !== 1 || !(x.name in values)) return null;
    const [l] = own, v = values[x.name];
    if (maybe) vars.set(x.leaves[0].id, v === null);
    if (v === null) { if (!maybe) return null; vars.set(l.id, l.k === 'yesno' ? false : l.oneOf ? l.oneOf[0] : l.lo != null && l.lo > 0n ? l.lo : l.hi != null && l.hi < 0n ? l.hi : 0n); continue; }
    if (l.k === 'yesno') { if (typeof v !== 'boolean') return null; vars.set(l.id, v); continue; }
    if (l.k === 'text') { vars.set(l.id, m.texts.id(String(v))); continue; }
    const d = decimalOf(String(v)); if (!d || d.scale > (l.scale ?? 0)) return null;
    vars.set(l.id, d.v * 10n ** BigInt((l.scale ?? 0) - d.scale));
  }
  return vars;
}

/** Input values as plain data: whole numbers as numbers (text when large), money and decimals as exact text. */
export function valuesFor(model, vars) {
  const out = {};
  for (const x of model.inputs) {
    const one = (value, leaves, id) => {
      if (value.k === 'maybe') return vars.get(`${id}.nothing`) ? null : one(value.v, leaves, `${id}.value`);
      if (value.k === 'list') return value.items.filter((x) => valueOf(x.on, vars)).map((x) => textFor(leaves.find((l) => l.id === x.v.t.id), vars.get(x.v.t.id), model.texts));
      if (value.k !== 'record') return textFor(leaves.find((l) => l.id === id), vars.get(id), model.texts);
      const which = value.alts ? model.texts.textOf(vars.get(`${id}.which`)) : null, has = which ? new Set(['which', ...value.alts.find((a) => a.name === which).fields.map((f) => f.py ?? f.name.replace(/ /g, '_'))]) : null;
      return Object.fromEntries([...value.fields].filter(([k]) => !has || has.has(k)).map(([k, v]) => [k, one(v, leaves, `${id}.${k}`)]));
    };
    out[x.name] = one(x.value, x.leaves, x.id);
  }
  return out;
}
/** The same as words: "amount is $100.00 and days is 0". */
export const valuesText = (model, values) => model.inputs.map((x) => { const v = values[x.name]; const t = v === null ? 'nothing' : v === true ? 'yes' : v === false ? 'no' : baseKind(x) === 'money' ? `${String(v).startsWith('-') ? '-' : ''}$${String(v).replace('-', '')}` : Array.isArray(v) ? `[${v.join(', ')}]` : typeof v === 'object' ? JSON.stringify(v) : baseKind(x) === 'text' ? `"${v}"` : String(v); return `${x.name} is ${t}`; }).join(' and ');

// ── 4. Checking without a solver: edge cases ────────────────────────────────────────────────────────────────────

/** Sets of inputs to try: each number the rule or its claims name, one step either side, and the limits. { cases, all } */
export function edgeCases(model, { most = 20000 } = {}) {
  const { numbers } = partsOf([...model.paths.map((p) => p.when), ...model.claims.flatMap((c) => [c.breaks, c.reached]), ...model.domain, ...model.given.map((g) => g.term)]);
  const leaves = model.inputs.flatMap((x) => x.leaves);
  const isLimit = new Set(leaves.flatMap((l) => [l.lo, l.hi]));
  const near = [...new Set([...numbers].filter((n) => !isLimit.has(n)).flatMap((n) => [n, n - 1n, n + 1n]).concat([0n, 1n, -1n]))];
  let all = true;
  const options = leaves.map((l) => {
    if (l.k === 'yesno') return [false, true];
    if (l.k === 'text') { if (l.oneOf) return l.oneOf; all = false; return [...model.texts.ids.values(), BigInt(model.texts.ids.size) + 1n]; }
    if (l.lo != null && l.hi != null && l.hi - l.lo < 64n) { const o = []; for (let n = l.lo; n <= l.hi; n++) o.push(n); return o; }
    all = false;
    const want = [...near, ...(l.lo == null ? [] : [l.lo, l.lo + 1n]), ...(l.hi == null ? [] : [l.hi, l.hi - 1n])].filter((n) => (l.lo == null || n >= l.lo) && (l.hi == null || n <= l.hi));
    return [...new Set(want)].sort((a, b) => { const x = a < 0n ? -a : a, y = b < 0n ? -b : b; return x < y ? -1 : x > y ? 1 : a > b ? -1 : 1; });
  });
  // Too many together: fewer values for each, always keeping the first (smallest) ones, and say it is not all.
  while (options.reduce((n, o) => n * o.length, 1) > most) { const i = options.reduce((b, o, j) => (o.length > options[b].length ? j : b), 0); if (options[i].length <= 2) break; options[i] = options[i].slice(0, Math.ceil(options[i].length * 0.8)); all = false; }
  const cases = [];
  // A place after a list's count is not in the list: it takes one value, so that each list is tried once.
  const go = (i, vars) => { if (cases.length >= most) { all = false; return; } if (i === leaves.length) { cases.push(new Map(vars)); return; } const l = leaves[i], out = l.of && vars.get(l.of) < l.item; for (const o of out ? options[i].slice(0, 1) : options[i]) { vars.set(l.id, o); go(i + 1, vars); } };
  go(0, new Map());
  return { cases, all };
}

/**
 * Check claims on edge cases, with no solver. Gives { ok, checked, all, claims: [{ id, says, words, hash, enforce,
 * evidenceLevel, reason, examples }] }. "tested" is never a proof unless every input there is was tried (`all`), and
 * then it says so.
 */
export function testClaims(files, set, { most = 20000, examples = 4 } = {}) {
  const model = claimModel(files, set);
  let base = (c) => ({ id: c.id, says: c.says, words: c.words ?? claimText(c), hash: c.hash ?? claimHash(set, c), enforce: c.enforce, ...(c.fix ? { fix: c.fix } : {}) });
  if (!model.ok) return { ok: false, reason: model.reason, line: model.line, file: model.file, claims: set.claims.map((c) => ({ ...base(c), evidenceLevel: 'unverified', reason: model.reason, examples: [] })) };
  const { cases, all } = model.loops.length ? loopCases(model, most) : edgeCases(model, { most }), run = claimRunner(model), scope = listScope(model);
  if (scope) { const was = base; base = (c) => ({ ...was(c), scope }); }
  const inside = cases.filter((v) => model.domain.every((t) => valueOf(t, v)) && model.given.every((g) => valueOf(g.term, v)));
  const claims = model.claims.map((c) => {
    if (c.problem) return { ...base(c), evidenceLevel: 'unverified', reason: c.problem, examples: [] };
    const found = []; let reached = 0, broken = 0;
    const ranAs = model.loops.length ? new Map(inside.map((v) => [v, run(v)])) : null, gets = (v) => (ranAs ? ranAs.get(v).agrees && ranAs.get(v).reached(c) : valueOf(c.reached, v)), fails = (v) => (ranAs ? ranAs.get(v).breaks(c) : valueOf(c.breaks, v));
    for (const v of inside) {
      if (!gets(v)) continue;
      reached++;
      if (!fails(v)) continue;
      broken++;
      if (found.length >= examples) continue;
      const r = run(v);
      if (r.failed || !r.agrees || !r.breaks(c)) return { ...base(c), evidenceLevel: 'unverified', reason: 'Thunder\'s model and its engine disagree here. This is a problem in Thunder, not in your rule.', examples: [], disagreement: r.values };
      found.push(shownExample(model, r));
    }
    // Cents say less than dollars: when an amount people use breaks the same claim, that case is the one told first.
    if (found.length && !ranAs && hasCents(model, found[0].values)) {
      const v = everyday(model).find((x) => model.domain.every((t) => valueOf(t, x)) && model.given.every((g) => valueOf(g.term, x)) && valueOf(c.reached, x) && valueOf(c.breaks, x)), r = v && run(v);
      if (r && !r.failed && r.agrees && r.breaks(c)) { found.unshift(shownExample(model, r)); found.length = Math.min(found.length, examples); }
    }
    if (broken) return { ...base(c), evidenceLevel: 'violated', reason: null, examples: found, broken, tried: inside.length };
    if (!reached) return { ...base(c), evidenceLevel: 'unverified', reason: `No case tried got as far as "${c.when ?? 'this claim'}", so nothing was checked.`, examples: [], tried: inside.length };
    return { ...base(c), evidenceLevel: 'tested', reason: null, examples: [], tried: inside.length, all };
  });
  // The promises callers keep, on the edges of each caller.
  for (const c of callersOf(files, set, model)) {
    const b = { id: c.id, says: c.says, words: c.words, hash: c.hash, enforce: c.enforce, caller: c.caller, line: c.line };
    if (c.problem) { claims.push({ ...b, evidenceLevel: 'unverified', reason: c.problem, examples: [] }); continue; }
    const tried = edgeCases(c.model, { most }), fit = tried.cases.filter((v) => c.model.domain.every((t) => valueOf(t, v))), hits = fit.filter((v) => valueOf(c.breaks, v));
    const shown = hits.slice(0, examples).map((v) => brokenCall(model, c, v));
    if (shown.includes(null)) claims.push({ ...b, evidenceLevel: 'unverified', reason: 'Thunder\'s model and its engine disagree here. This is a problem in Thunder, not in your rule.', examples: [] });
    else if (hits.length) claims.push({ ...b, evidenceLevel: 'violated', reason: null, examples: shown, broken: hits.length, tried: fit.length });
    else if (!fit.some((v) => valueOf(c.reached, v))) claims.push({ ...b, evidenceLevel: 'unverified', reason: `No case tried got as far as the call on line ${c.line}.`, examples: [], tried: fit.length });
    else claims.push({ ...b, evidenceLevel: 'tested', reason: null, examples: [], tried: fit.length, all: tried.all });
  }
  return { ok: true, file: model.file, line: model.line, language: model.language, notes: model.notes, inputs: model.inputs.map((x) => x.says), ...(model.lists ? { lists: model.lists } : {}), checked: inside.length, all, identity: claimIdentity(files, set, model), claims };
}

/** For a rule with a loop: the edges, and everyday amounts and small counts, because what goes wrong may need a few rounds. */
export function loopCases(model, most = 2000) {
  const edges = edgeCases(model, { most }), leaves = model.inputs.flatMap((x) => x.leaves), one = leaves.length === 1 && leaves[0].k === 'whole' ? Array.from({ length: 40 }, (_, n) => new Map([[leaves[0].id, BigInt(n)]])) : [];
  return { cases: [...everyday(model), ...one, ...edges.cases], all: false };
}
export const shownExample = (model, r) => ({ ...(model.language === 'thunder' && r.line ? { line: r.line } : {}), values: r.values, says: valuesText(model, r.values), answer: r.answer, ...(r.moves ? { moves: r.moves } : {}), ...(r.stops == null ? {} : { stops: r.stops }) });
/** Does an example have an amount in it that is not whole dollars? */
const hasCents = (model, values) => model.inputs.some((x) => baseKind(x) === 'money' && /\.\d*[1-9]/.test(String(values[x.name])));
/** An input written the way a report says it ("amount is $10 and sender is $25"), as values. null when it is not one. */
export function valuesFrom(model, text) {
  const at = model.inputs.map((x) => { const m = new RegExp(`(?:^|,? and |, )${x.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} is `, 'i').exec(text); return m && { x, from: m.index, to: m.index + m[0].length }; });
  if (at.includes(null)) return null;
  const out = {}, order = [...at].sort((a, b) => a.from - b.from); if (order[0]?.from) return null;
  for (const [i, { x, to }] of order.entries()) {
    const said = text.slice(to, order[i + 1]?.from).trim();
    out[x.name] = said === 'nothing' ? null : baseKind(x) === 'bool' ? (said === 'yes' ? true : said === 'no' ? false : undefined) : baseKind(x) === 'text' ? said.replace(/^"(.*)"$/s, '$1') : said.replace(/[$,]/g, '');
    if (out[x.name] === undefined) return null;
  }
  return varsFor(model, out) ? out : null;
}
/** Amounts people use ($10, $50, $5, $100, $20), tried together when every input is an amount, or yes or no. At most 625. */
export function everyday(model) {
  const leaves = model.inputs.flatMap((x) => x.leaves);
  if (leaves.length > 4 || leaves.some((l) => !['money', 'yesno'].includes(l.k))) return [];
  let cases = [new Map()];
  for (const [i, l] of leaves.entries()) {
    const all = [10n, 50n, 5n, 100n, 20n].map((n) => n * 10n ** BigInt(l.scale ?? 0)), of = l.k === 'yesno' ? [true, false] : [...all.slice(i), ...all.slice(0, i)];
    cases = cases.flatMap((c) => of.map((v) => new Map(c).set(l.id, v)));
  }
  return cases;
}

// ── 5. An example as a test to keep ─────────────────────────────────────────────────────────────────────────────

/** What a claim asks of `answer` for one input: { is: literal } or { isNot: literal }, or null when it is not that simple. */
function askedAnswer(c) {
  const parts = (e, op) => (e.k === 'paren' ? parts(e.e, op) : e.k === 'bin' && e.op === op ? [...parts(e.l, op), ...parts(e.r, op)] : [e]);
  const one = (e) => { if (e.k !== 'cmp' || !['==', '!='].includes(e.op) || e.l.k !== 'name' || e.l.name !== 'answer') return null; const lit = e.r.k === 'paren' ? e.r.e : e.r; return ['str', 'num', 'money', 'bool'].includes(lit.k) && (lit.k !== 'str' || lit.parts.every((p) => typeof p === 'string')) ? { [e.op === '==' ? 'is' : 'isNot']: lit } : null; };
  const turn = (a) => (a.is ? { isNot: a.is } : { is: a.isNot });
  const want = c.want && parts(c.want.func.body[0].e, 'and').map(one);
  if (want?.length === 1 && want[0]) return c.then != null ? want[0] : turn(want[0]);
  // "Never: the answer is allow, and not the same organization" was broken: the rest is true for this input, so it is the answer that must change.
  if (c.then == null && want?.filter(Boolean).length === 1) { const about = (e) => !!e && typeof e === 'object' && (e.k === 'name' && e.name === 'answer' || Object.values(e).some(about)); if (parts(c.want.func.body[0].e, 'and').filter(about).length === 1) return turn(want.find(Boolean)); }
  // "When the answer is approve, …" was broken: for this input the answer must not be approve.
  const when = c.when_ ? parts(c.when_.func.body[0].e, 'and').map(one).filter(Boolean) : [];
  return when.length === 1 && c.when_.answers && !c.want.answers ? turn(when[0]) : null;
}

/**
 * A broken claim's example as a test in the rule's own language: { language, text } or null when the claim does not say
 * one answer. The expected answer comes from the claim, never from what the rule gives now.
 */
export function exampleTest(model, claimId, example) {
  const c = model.claims.find((x) => x.id === claimId); if (!c || c.problem || !example) return null;
  if (model.inputs.length !== model.own.length) return null; // a test can't choose what a library answers
  const want = askedAnswer(c); if (!want) return null;
  const lang = model.language, lit = want.is ?? want.isNot, says = `${c.id}: ${c.says}`.replace(/["\\\n]/g, ' ');
  const value = (x) => {
    const v = example.values[x.name];
    if (Array.isArray(v) && x.kind.k === 'list') return `[${v.join(', ')}]`; // whole numbers, written the same in each language
    if (v === null || typeof v === 'object') return null;
    if (lang === 'thunder') return baseKind(x) === 'money' ? `${String(v).startsWith('-') ? '-' : ''}$${String(v).replace('-', '')}` : typeof v === 'boolean' ? (v ? 'yes' : 'no') : typeof v === 'string' && baseKind(x) === 'text' ? JSON.stringify(v) : String(v);
    if (typeof v === 'boolean') return lang === 'python' ? (v ? 'True' : 'False') : String(v);
    return x.kind.k === 'text' ? JSON.stringify(v) : String(v);
  };
  const args = model.inputs.map(value); if (args.includes(null)) return null;
  const text = lit.k === 'str' ? JSON.stringify(lit.parts.join('')) : lit.k === 'bool' ? (lang === 'python' ? (lit.v ? 'True' : 'False') : lang === 'thunder' ? (lit.v ? 'yes' : 'no') : String(!!lit.v)) : lit.k === 'money' && lang === 'thunder' ? `$${lit.text}` : lit.text;
  const name = model.func.text, word = `${c.id}`.replace(/\W+/g, '_').toLowerCase();
  if (lang === 'thunder') return { language: lang, text: `Test "${says}":\n  ${want.is ? `Expect ${name}${args.length ? ` with ${args.join(' and ')}` : ''} to be ${text}` : `Expect (${name}${args.length ? ` with ${args.join(' and ')}` : ''}) is not ${text}`}\n` };
  if (lang === 'python') return { language: lang, text: `def test_${word}():\n    # ${says}\n    assert ${model.calledAs}(${args.join(', ')}) ${want.is ? '==' : '!='} ${text}\n` };
  if (lang === 'typescript' || lang === 'javascript') return { language: lang, text: `test(${JSON.stringify(says)}, () => {\n  assert.${want.is ? 'equal' : 'notEqual'}(${model.calledAs}(${args.join(', ')}), ${text});\n});\n` };
  return null;
}

/** What happened when an example was run in the real function (replay.mjs). */
const sourceWords = (s, rule) => (!s.ran ? `Not run in ${rule.file}: ${s.reason}` : s.same ? `Run in ${rule.file} itself: the same.`
  : `Run in ${rule.file} itself: it ${s.stops != null ? `stops (${s.stops})` : `gives ${s.answer}`}. Thunder's translation of ${rule.name} is wrong here, so do not rely on it. Please report it.`);

/** A report of claims (testClaims or proveClaims) as plain text for a terminal. `words`: (level) => its evidence word. */
export function renderClaims(r, set, words, { tests = {} } = {}) {
  // Needs and Promise lines say where each one is written (file:line); a claims file is one place already.
  const inline = set.inline, at = (line) => (inline && line ? `  (${set.rule.file}:${line})` : '');
  const out = [inline ? `Needs and promises of ${set.rule.name}, written in ${set.rule.file} (line ${inline.line})` : `Claims about ${set.rule.name} in ${set.rule.file}${set.rule.version ? ` (version ${set.rule.version})` : ''}`];
  if (r.inputs?.length) out.push('', '  For these inputs:', ...r.inputs.map((x) => `    ${x}`));
  // A list is checked only up to its most count: every result says so, and a longer list is not covered, unless a loop
  // invariant Z3 checked proves a promise for lists of any length, and then that result says so.
  const scope = listsWords(r.lists), anyLength = r.lists?.some((l) => l.most == null), byInvariant = r.claims.some((c) => c.proof);
  if (scope && anyLength) out.push(`  ${scope[0].toUpperCase()}${scope.slice(1)}: a promise is proven only by a loop invariant Z3 checked. Examples are looked for in lists of up to 4 items.`);
  else if (scope && byInvariant) out.push(`  Only ${scope}, as the Needs say. A promise also proven for lists of any length says so below.`);
  else if (scope) out.push(`  Only ${scope}. A longer list is not covered.`);
  if (r.contract) out.push(`  ! ${r.contract.says}`);
  if (set.given.length) out.push(inline ? '  Needs (what callers make true):' : '  Given:', ...set.given.map((x, i) => `    ${x}${at(inline?.given?.[i])}`));
  out.push('');
  const mark = { proven: '✔', tested: '✔', violated: '✘' };
  for (const c of r.claims) {
    out.push(`  ${mark[c.evidenceLevel] ?? '?'} ${words(c.evidenceLevel).padEnd(10)}  ${c.id}  ${c.says}${at(set.claims.find((x) => x.id === c.id)?.line)}`, `      ${c.words}`, ...(scope && c.evidenceLevel !== 'violated' ? [`      ${words(c.evidenceLevel)} ${c.scope ?? scope}.`] : []));
    if (c.proof) out.push(`      ${c.proof.scope === c.scope ? 'By' : `Also proven ${c.proof.scope}, by`} a loop invariant Z3 checked, below.`);
    const ex = c.example ? [c.example] : c.examples ?? [];
    for (const e of ex) out.push(e.gave ? `      Broken when ${e.says}: line ${e.line} gives it ${e.gave}.${e.replayed === 'thunder' ? ' Run again in Thunder: the same.' : ''}` : `      Broken when ${e.says}: it ${e.stops != null ? `stops (${e.stops.split('\n')[0]})` : e.moves ?? `gives ${e.answer}`}.${e.replayed === 'thunder' ? ' Run again in Thunder: the same.' : ''}`, ...(e.source ? [`      ${sourceWords(e.source, set.rule)}`] : []));
    if (c.evidenceLevel === 'tested') out.push(`      ${r.all ? `Every possible input was tried: ${r.checked}.` : `Held for ${c.tried} edge cases. Other inputs were not tried.`}`);
    if (c.reason) out.push(`      ${c.reason}`);
    if (c.fix && c.evidenceLevel === 'violated') out.push(`      What to do: ${c.fix}`);
    if (tests[c.id]) out.push('      Keep it as a test:', ...tests[c.id].text.trimEnd().split('\n').map((l) => `        ${l}`));
  }
  // The loop invariant, once: what stays true after any number of items, each part checked by Z3.
  const proof = r.claims.find((c) => c.proof)?.proof;
  if (proof) out.push('', `  The loop on line ${proof.line}, for lists of any length. Z3 checked that each of these is true before the first item and`, '  stays true after every item; at the end of the list, the promises above follow from them:', ...proof.invariant.map((t) => `    ${t}`));
  out.push('');
  return out.join('\n');
}
