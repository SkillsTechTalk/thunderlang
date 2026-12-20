// Browser-safe helpers shared by the target adapters and the in-browser translator.
// No Node imports here, so the website can bundle this file.
import { moneyTypeMinorUnits } from './money.mjs';
import { parseExpr, asNum } from './expr.mjs';
import { translateRule } from './target-result.mjs';

export const inputNames = (dec) => (dec.inputs || []).map((i) => String(i).split(':')[0].trim()).filter(Boolean);

// An example value as it is written in a mission ("given amount 120, region US"): a plain decimal is a number,
// true/false a yes/no, anything else text. Quotes say text and are dropped: "high" is high.
const unquoted = (s) => (s.length >= 2 && (s[0] === '"' || s[0] === "'") && s.at(-1) === s[0] ? s.slice(1, -1) : null);
export function coerceVal(v) {
  if (v == null || typeof v !== 'string') return v;
  const s = v.trim();
  if (unquoted(s) != null) return unquoted(s);
  if (s === 'true') return true;
  if (s === 'false') return false;
  return asNum(s) ?? s;
}

// A value given for an input, read as the input's type. This is the one place a value changes kind, for the
// runtime and for the arguments every target is run with, so both decide on the same value: a number input reads
// plain decimal text as its number ("10.00" is 10), a text input keeps a number as its text.
export function readInput(type, v) {
  if (typeof v === 'string') {
    if (type === 'number' || type === 'money') return asNum(v) ?? v;
    if (type === 'bool') return v === 'true' ? true : v === 'false' ? false : v;
  }
  return type === 'string' && typeof v === 'number' ? String(v) : v;
}
/** An example value read as its input's type; a text input keeps what was written (02134 keeps its zero). */
export const readGiven = (type, raw) => (type === 'string' && typeof raw === 'string' ? unquoted(raw.trim()) ?? raw.trim() : readInput(type, coerceVal(raw)));

// Every case-call we will emit, in a stable order: { key, fn, given: {name: value read as the input's type} }.
export function buildCases(ast) {
  const cases = [];
  for (const t of ast.tests || []) {
    const dec = (ast.decisions || []).find((d) => d.name === t.name);
    if (!dec) continue;
    const names = inputNames(dec); const types = inferInputTypes(ast, dec);
    for (const c of t.cases || []) {
      const given = {}; const raw = {};
      for (const n of names) { raw[n] = (c.given || {})[n]; given[n] = readGiven(types[n], raw[n]); }
      cases.push({ key: `${t.name} / ${c.name || 'case'}`, fn: t.name, given, raw });
    }
  }
  return cases;
}

// A declared input type (`amount: number`, `Money`, `Flag`) as number, bool, string, or money; null
// when none. Money stays its own type so no target turns it into binary floating point.
const NUMBER_TYPES = /^(number|int|integer|long|short|float|double|decimal|Percentage|Count|Duration)$/i;
const BOOL_TYPES = /^(boolean|bool|Flag)$/i;
export function declaredInputType(raw) {
  const t = String(raw).includes(':') ? String(raw).slice(String(raw).indexOf(':') + 1).trim() : '';
  if (moneyTypeMinorUnits(t) != null) return 'money';
  const m = String(raw).match(/:\s*([A-Za-z][\w<>]*)\s*$/);
  if (!m) return null;
  if (NUMBER_TYPES.test(m[1])) return 'number';
  if (BOOL_TYPES.test(m[1])) return 'bool';
  return 'string';
}

// How each input is used in the decision's rules: in arithmetic or against a number, against text (or a bare name,
// which is an enum value), or as a yes/no. Two inputs compared with each other have one type.
function usageTypes(dec, names) {
  const out = {}, pairs = [];
  const RANK = { __proto__: null, number: 3, string: 2, bool: 1 };
  const use = (n, type) => { if (n?.k === 'ref' && names.includes(n.path) && !(RANK[out[n.path]] >= RANK[type])) out[n.path] = type; };
  // The type a part has by itself; null for an input, which is what is being worked out.
  const own = (n) => {
    if (n.k === 'lit') return typeof n.v === 'number' ? 'number' : typeof n.v === 'boolean' ? 'bool' : 'string';
    if (n.k === 'ref') return names.includes(n.path) || names.includes(n.path.split('.')[0]) ? null : 'string';
    if (n.k === 'arith' || n.k === 'neg') return 'number';
    return n.k === 'list' ? null : 'bool';
  };
  const walk = (n, yesNo) => {
    if (!n) return;
    if (n.k === 'or' || n.k === 'and') { walk(n.a, true); walk(n.b, true); }
    else if (n.k === 'not') walk(n.a, true);
    else if (n.k === 'arith') { use(n.a, 'number'); use(n.b, 'number'); walk(n.a); walk(n.b); }
    else if (n.k === 'neg') { use(n.a, 'number'); walk(n.a); }
    else if (n.k === 'cmp') {
      for (const [x, y] of [[n.a, n.b], [n.b, n.a]]) { const t = own(y); if (t) use(x, t); }
      if (own(n.a) == null && own(n.b) == null) pairs.push([n.a, n.b, /[<>]/.test(n.op)]);
      walk(n.a); walk(n.b);
    } else if (n.k === 'in') {
      for (const x of n.list) { const t = own(x); if (t) { use(n.a, t); } else pairs.push([n.a, x, false]); walk(x); }
      walk(n.a);
    } else if (n.k === 'ref' && yesNo) use(n, 'bool');
  };
  for (const r of dec.rules || []) { try { walk(parseExpr(r.when), true); } catch { /* reported as not translated */ } }
  for (let again = pairs.length; again >= 0; again--) for (const [x, y, ordered] of pairs) {
    const a = x.k === 'ref' && out[x.path], b = y.k === 'ref' && out[y.path];
    if (a) use(y, a);
    if (b) use(x, b);
    if (!again && !a && !b && ordered) { use(x, 'number'); use(y, 'number'); }
  }
  return out;
}

// Infer one type per input for a decision. A declared type wins; then the values the decision's examples give
// (numeric wins, so a relational comparison compiles, then boolean); then how the rules use the input.
// Falls back to 'string'. An input the rules only compare with text is text even when its examples look like
// numbers (a postal code 02134 matched against "02134").
export function inferInputTypes(ast, dec) {
  const names = inputNames(dec);
  const declared = Object.fromEntries((dec.inputs || []).map((raw) => [String(raw).split(':')[0].trim(), declaredInputType(raw)]));
  const usage = usageTypes(dec, names);
  const types = {};
  for (const n of names) {
    if (declared[n]) { types[n] = declared[n]; continue; }
    let t = null;
    for (const test of (ast.tests || []).filter((x) => x.name === dec.name)) {
      for (const c of test.cases || []) {
        const raw = (c.given || {})[n];
        if (raw == null) continue;
        const cv = coerceVal(raw);
        if (typeof cv === 'number') { t = 'number'; break; }
        if (typeof cv === 'boolean' && t !== 'number') t = 'bool';
        if (typeof cv === 'string' && t == null) t = 'string';
      }
      if (t === 'number') break;
    }
    types[n] = (t === 'number' && usage[n] === 'string' ? null : t) ?? usage[n] ?? 'string';
  }
  return types;
}

// A source literal for a value at an inferred type. JSON string escaping is valid in Java and C#
// string literals too, so we reuse JSON.stringify for the string case.
export const strLit = (s) => JSON.stringify(String(s));
export function litFor(type, v) {
  if (v == null) return type === 'string' ? '""' : type === 'bool' ? 'false' : '0';
  if (type === 'number') return String(v);
  if (type === 'bool') return v === true || v === 'true' ? 'true' : 'false';
  return strLit(v);
}


/** Money inputs of a decision: { name: minorUnits } (Money = 2, Money(JPY) = 0, Money(KWD) = 3). */
export function moneyInputs(dec) {
  const out = {};
  for (const raw of dec.inputs || []) {
    const s = String(raw);
    if (!s.includes(':')) continue;
    const units = moneyTypeMinorUnits(s.slice(s.indexOf(':') + 1).trim());
    if (units != null) out[s.split(':')[0].trim()] = units;
  }
  return out;
}

/** The currency each Money input names: { name: 'EUR' } (none for plain Money). */
export function moneyCurrencies(dec) {
  const out = {};
  for (const raw of dec.inputs || []) {
    const m = String(raw).match(/^\s*([^:]+?)\s*:\s*Money\s*\(\s*([A-Za-z]{3})\s*\)\s*$/);
    if (m) out[m[1]] = m[2].toUpperCase();
  }
  return out;
}

/**
 * Everything a generator needs for one decision: input names and types, Money minor units, each
 * rule's translated condition (or the IL-GEN-001 message when it cannot be translated), and
 * `refused`: the first untranslated message, set when this decision must not be run.
 */
export function planDecision(ast, d, { translate, target }) {
  const names = inputNames(d);
  const types = inferInputTypes(ast, d);
  const money = moneyInputs(d);
  const opts = { inputs: names, money, currencies: moneyCurrencies(d) };
  const rules = []; const diagnostics = []; let refused = null;
  for (const r of d.rules || []) {
    const t = translateRule(translate, r, opts, { target, decision: d.name });
    if (t.ok) rules.push({ rule: r, code: t.code });
    else { rules.push({ rule: r, code: null, message: t.message }); diagnostics.push(t.diagnostic); refused = refused ?? t.message; }
  }
  return { decision: d, names, types, money, rules, diagnostics, refused };
}
