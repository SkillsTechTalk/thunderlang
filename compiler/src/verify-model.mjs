// A rule as exact formulas: the one typed model behind claims (claims.mjs), Z3 proofs (solver-z3.mjs, prove.mjs),
// and comparing two rules. Pure and browser-safe: no solver, files, or clock here.
//
//   Thunder Core function ──ruleModel──▶ outcomes, in order of the paths through it
//     "Give approve when amount is between $0 and $100"     { when: 0 <= a and a <= 10000, gives: "approve", line: 3 }
//     "Give review"                                         { when: not (…),               gives: "review",  line: 4 }
//
// Every number is a whole number at a known scale ($1.50 is 150 at scale 2), so nothing is rounded by the model.
// Thunder keeps 28 digits in decimals; a sum that could need more is refused, and so is anything else not modeled:
// loops that nobody described ("loops" in a claims file), dates, saved data, calls to other services. A refusal names the line. It is never an approximation.
//
// Lists (thunder-encoding-3): a list of whole numbers that the rule only reads, with a most count its Needs lines say
// ("Needs the count of scores is at most 4"). It is one count and one whole number for each place up to that most:
//   scores, up to 4 items  ──▶  count c (0 to 4), items x1 x2 x3 x4; item i is in the list when i <= c
// Counting, adding up, "where", "is empty", "is in", the smallest and largest, reading one item (stopping when there is
// none there), and For each (one round for each place, each happening only when the item is there) follow from that.
// Changing a list, and any other list step, is refused. A longer list is never cut short: it is not modeled at all.

export const ENCODING_VERSION = 'thunder-encoding-2';
/** The model of a rule with a list in it: the same terms, with lists as above. Older rules keep thunder-encoding-2. */
export const LIST_ENCODING_VERSION = 'thunder-encoding-3';
/** The most items a list can have in a proof: each one is a place the solver looks at. */
export const MOST_ITEMS = 10;

/** Something the model does not cover: `message` says what, `line` where. */
export class NotModeled extends Error { constructor(message, line = null) { super(message); this.line = line; } }
const no = (message, line) => { throw new NotModeled(message, line); };

// ── 1. Terms: yes/no and whole numbers only ─────────────────────────────────────────────────────────────────────

export const int = (v) => ({ op: 'int', v: BigInt(v) });
export const bool = (v) => ({ op: 'bool', v: !!v });
export const variable = (id, sort) => ({ op: 'var', id, sort });
const T = bool(true), F = bool(false);
const app = (op, ...a) => ({ op, a });
export const not = (x) => (x.op === 'bool' ? bool(!x.v) : x.op === 'not' ? x.a[0] : app('not', x));
export const and = (...xs) => { const a = xs.filter((x) => !(x.op === 'bool' && x.v)); return a.some((x) => x.op === 'bool') ? F : !a.length ? T : a.length === 1 ? a[0] : ({ op: 'and', a }); };
export const or = (...xs) => { const a = xs.filter((x) => !(x.op === 'bool' && !x.v)); return a.some((x) => x.op === 'bool') ? T : !a.length ? F : a.length === 1 ? a[0] : ({ op: 'or', a }); };
const both = (f, op) => (x, y) => (x.op === 'int' && y.op === 'int' ? f(x.v, y.v) : app(op, x, y));
export const plus = both((x, y) => int(x + y), '+'), minus = both((x, y) => int(x - y), '-');
export const lt = both((x, y) => bool(x < y), '<'), le = both((x, y) => bool(x <= y), '<='), same = (x, y) => (x.op === 'int' && y.op === 'int' ? bool(x.v === y.v) : x.op === 'bool' ? (x.v ? y : not(y)) : y.op === 'bool' ? (y.v ? x : not(x)) : app('=', x, y));
export const times = (n, x) => (n === 1n ? x : x.op === 'int' ? int(n * x.v) : app('*', int(n), x)); // by a fixed number only
const floorBy = (x, n) => app('div', x, int(n)); // n > 0: rounds down, in SMT-LIB and below
export const choose = (c, x, y) => (c.op === 'bool' ? (c.v ? x : y) : app('ite', c, x, y));

/** The value of a term for given variables (Map id -> BigInt or boolean). The same meaning the solver is given, written separately. */
export function valueOf(t, vars) {
  const seen = new Map();
  const go = (x) => {
    if (x.op === 'int' || x.op === 'bool') return x.v;
    if (x.op === 'var') { if (!vars.has(x.id)) throw new Error(`no value for ${x.id}`); return vars.get(x.id); }
    if (seen.has(x)) return seen.get(x);
    const a = x.a;
    let v;
    switch (x.op) {
      case 'not': v = !go(a[0]); break;
      case 'and': v = a.every(go); break;
      case 'or': v = a.some(go); break;
      case '=': v = go(a[0]) === go(a[1]); break;
      case '<': v = go(a[0]) < go(a[1]); break;
      case '<=': v = go(a[0]) <= go(a[1]); break;
      case '+': v = go(a[0]) + go(a[1]); break;
      case '-': v = go(a[0]) - go(a[1]); break;
      case '*': v = go(a[0]) * go(a[1]); break;
      case 'div': { const n = go(a[0]), d = go(a[1]), q = n / d; v = n % d !== 0n && n < 0n ? q - 1n : q; break; }
      case 'ite': v = go(a[0]) ? go(a[1]) : go(a[2]); break;
      default: throw new Error(`unknown operation ${x.op}`);
    }
    seen.set(x, v);
    return v;
  };
  return go(t);
}

/** Every fixed number and variable in some terms. */
export function partsOf(terms) {
  const numbers = new Set(), vars = new Map(), seen = new Set(), todo = [...terms];
  while (todo.length) {
    const x = todo.pop(); if (!x || seen.has(x)) continue; seen.add(x);
    if (x.op === 'int') numbers.add(x.v); else if (x.op === 'var') vars.set(x.id, x); else if (x.a) todo.push(...x.a);
  }
  return { numbers, vars };
}

// ── 2. Values: what a Thunder value is in the model ─────────────────────────────────────────────────────────────
// { k: 'whole', t, max }  { k: 'number' | 'money', t, scale, max }  { k: 'yesno', t }  { k: 'text', t: the text's number }
// { k: 'nothing' }  { k: 'maybe', none, v }  { k: 'record', name, fields: Map(py -> value), alts }
// `max` is the largest size the scaled whole number can have, or null when it has no limit.

const MOST_DIGITS = 10n ** 28n; // Thunder rounds a decimal to 28 digits: past this the model would be wrong, so it stops
const ten = (n) => 10n ** BigInt(n);
const abs = (n) => (n < 0n ? -n : n);
const numeric = (v) => v.k === 'whole' || v.k === 'number' || v.k === 'money';
const scaleOf = (v) => v.scale ?? 0;
const KIND = { whole: 'a whole number', number: 'a number', money: 'money', yesno: 'a yes or no', text: 'text', nothing: 'nothing', maybe: 'a value that may be nothing', record: 'a record', list: 'a list' };

/** A decimal written in a program, as a whole number and how many digits are after its point. */
export function decimalOf(text) {
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(String(text).replace(/[_,$\s]/g, ''));
  if (!m || (!m[2] && !m[3])) return null;
  const after = (m[3] ?? '').replace(/0+$/, '');
  return { v: BigInt((m[2] || '0') + after) * (m[1] === '-' ? -1n : 1n), scale: after.length };
}
export function decimalText(v, scale, atLeast = 0) {
  const s = abs(v).toString().padStart(scale + 1, '0');
  let after = scale ? s.slice(-scale) : '';
  while (after.length > atLeast && after.endsWith('0')) after = after.slice(0, -1);
  return `${v < 0n ? '-' : ''}${scale ? s.slice(0, -scale) : s}${after ? `.${after.padEnd(atLeast, '0')}` : ''}`;
}
const align = (v, scale) => times(ten(scale - scaleOf(v)), v.t);

/** Text is compared only for being the same, so each text is a number of its own. */
export class Texts {
  constructor() { this.ids = new Map(); }
  id(text) { if (!this.ids.has(text)) this.ids.set(text, BigInt(this.ids.size)); return this.ids.get(text); }
  textOf(id) { for (const [t, n] of this.ids) if (n === id) return t; let i = 1, t; do t = `other text${i++ > 1 ? ` ${i - 1}` : ''}`; while (this.ids.has(t)); return id >= BigInt(this.ids.size) && id > BigInt(this.ids.size) ? `${t} (${id})` : t; }
}

// ── 3. Inputs: each with its kind and its limits ────────────────────────────────────────────────────────────────

const MONEY_MOST = 10n ** 14n; // $1,000,000,000,000.00, in cents

/**
 * One input of a rule. `kind`: { k: 'whole' | 'number' | 'money' | 'bool' | 'text' | 'record', name }. `spec` (from a claims
 * file): { from, to, decimals, oneOf }. Gives { value, limits: [term], inputs: [{ id, … }], says }.
 */
export function inputOf(name, id, kind, spec, { texts, records, wholeMost = null }, depth = 0) {
  const k = kind?.k;
  if (k === 'bool') { const t = variable(id, 'Bool'); return { value: { k: 'yesno', t }, limits: [], leaves: [{ id, k: 'yesno' }], says: `${name}: yes or no` }; }
  if (k === 'text') {
    const t = variable(id, 'Int'), ids = spec?.oneOf?.map((x) => texts.id(x));
    return { value: { k: 'text', t }, limits: [ids ? or(...ids.map((n) => same(t, int(n)))) : le(int(0), t)], leaves: [{ id, k: 'text', oneOf: ids }], says: `${name}: ${ids ? spec.oneOf.map((x) => `"${x}"`).join(' or ') : 'any text'}` };
  }
  if (k === 'whole' || k === 'number' || k === 'money') {
    if (k === 'number' && spec?.decimals == null) no(`Say how many digits after the point "${name}" can have: "decimals": 2.`);
    const scale = k === 'whole' ? 0 : spec?.decimals ?? 2, cash = k === 'money' ? '$' : '';
    if (!Number.isInteger(scale) || scale < 0 || scale > 12) no(`"decimals" for "${name}" is a whole number from 0 to 12.`);
    const edge = (x) => { if (x == null) return null; const d = decimalOf(x); if (!d || d.scale > scale) no(`The limit ${x} of "${name}" is not ${k === 'whole' ? 'a whole number' : `a number with at most ${scale} digits after the point`}.`); return d.v * ten(scale - d.scale); };
    const usual = k === 'whole' ? wholeMost : scale >= 2 ? MONEY_MOST * ten(scale - 2) : MONEY_MOST / ten(2 - scale);
    const lo = edge(spec?.from) ?? (usual == null ? null : -usual), hi = edge(spec?.to) ?? usual;
    const t = variable(id, 'Int');
    const word = (v) => { const s = decimalText(v, scale, k === 'money' && decimalOf(decimalText(v, scale)).scale ? 2 : 0), [a, b] = s.replace('-', '').split('.'); return `${v < 0n ? '-' : ''}${cash}${a.replace(/\B(?=(\d{3})+$)/g, ',')}${b ? `.${b}` : ''}`; };
    const steps = k === 'whole' ? 'a whole number' : k === 'money' ? (scale === 2 ? 'money in whole cents' : `money with at most ${scale} digits after the point`) : `a number with at most ${scale} digits after the point`;
    return {
      value: { k, t, ...(k === 'whole' ? {} : { scale }), max: lo == null || hi == null ? null : abs(lo) > abs(hi) ? abs(lo) : abs(hi) },
      limits: [...(lo == null ? [] : [le(int(lo), t)]), ...(hi == null ? [] : [le(t, int(hi))])],
      leaves: [{ id, k, scale, lo, hi }],
      says: `${name}: ${steps}${lo == null && hi == null ? ', of any size' : lo == null ? `, at most ${word(hi)}` : hi == null ? `, at least ${word(lo)}` : `, from ${word(lo)} to ${word(hi)}`}`,
    };
  }
  if (k === 'list') {
    // { k: 'list', items: [{ on, v }], dense, count, most }: `on` says the item is there; a dense list has no gaps.
    if (kind.of?.k !== 'whole') no(`"${name}" is a list of ${KIND[kind.of?.k === 'bool' ? 'yesno' : kind.of?.k] ?? 'values of no known kind'}. Only a list of whole numbers is modeled.`);
    // A list of any length (list-induction.mjs): only its count and its sum, each a whole number with no limit. Nothing
    // else about it is modeled, and a For each over it is followed by a loop invariant that Z3 checks.
    if (spec?.anyLength) {
      const lo0 = spec.from ?? (wholeMost == null ? null : -wholeMost), hi0 = spec.to ?? wholeMost;
      const count = variable(`${id}.count`, 'Int'), total = variable(`${id}.sum`, 'Int');
      const limits = [le(int(0), count), ...(lo0 == null ? [] : [le(times(lo0, count), total)]), ...(hi0 == null ? [] : [le(total, times(hi0, count))])];
      const each = lo0 != null && hi0 != null ? `, each from ${lo0} to ${hi0}` : lo0 != null ? `, each at least ${lo0}` : hi0 != null ? `, each at most ${hi0}` : '';
      return { value: { k: 'list', abstract: true, items: null, dense: true, count: { k: 'whole', t: count, max: null }, sum: { k: 'whole', t: total, max: null }, from: lo0, to: hi0, most: null }, limits,
        leaves: [{ id: `${id}.count`, k: 'whole', lo: 0n, hi: null, list: id }, { id: `${id}.sum`, k: 'whole', lo: null, hi: null, list: id }], says: `${name}: a list of whole numbers of any length${each}`, most: null };
    }
    const most = spec?.most;
    if (most == null) no(`A list with no most count is not modeled. Say how many items "${name}" can have, with a Needs line such as: Needs the count of ${name} is at most 4. A proof then covers lists up to that count.`);
    if (most < 0n || most > BigInt(MOST_ITEMS)) no(`A proof covers lists of at most ${MOST_ITEMS} items, and "${name}" can have ${most}. Say a smaller most count.`);
    const lo = spec.from ?? (wholeMost == null ? null : -wholeMost), hi = spec.to ?? wholeMost;
    const count = variable(`${id}.count`, 'Int'), items = [], limits = [le(int(0), count), le(count, int(most))];
    const leaves = [{ id: `${id}.count`, k: 'whole', lo: 0n, hi: most, list: id }];
    for (let i = 1n; i <= most; i++) {
      const t = variable(`${id}.${i}`, 'Int');
      items.push({ on: le(int(i), count), v: { k: 'whole', t, max: lo == null || hi == null ? null : abs(lo) > abs(hi) ? abs(lo) : abs(hi) } });
      leaves.push({ id: `${id}.${i}`, k: 'whole', lo, hi, item: i, of: `${id}.count` });
      if (lo != null) limits.push(le(int(lo), t)); if (hi != null) limits.push(le(t, int(hi)));
    }
    const each = lo != null && hi != null ? `, each from ${lo} to ${hi}` : lo != null ? `, each at least ${lo}` : hi != null ? `, each at most ${hi}` : '';
    return { value: { k: 'list', items, dense: true, count: { k: 'whole', t: count, max: most }, most }, limits, leaves, says: `${name}: a list of up to ${most} whole number${most === 1n ? '' : 's'}${each}`, most };
  }
  if (k === 'optional') {
    const inner = inputOf(name, `${id}.value`, kind.of, spec, { texts, records, wholeMost }, depth), none = variable(`${id}.nothing`, 'Bool');
    return { ...inner, value: { k: 'maybe', none, v: inner.value }, leaves: [{ id: `${id}.nothing`, k: 'yesno' }, ...inner.leaves], says: `${inner.says}, or nothing` };
  }
  if (k === 'record') {
    const r = records.get(kind.name); if (!r) no(`"${name}" is a ${kind.name}, which this file does not describe.`);
    if (depth > 2) no(`"${name}" holds data inside data, deeper than is modeled.`);
    const fields = new Map(), limits = [], leaves = [], says = [];
    for (const f of r.fields) {
      if (f.name === 'which' && r.alts) {
        const w = inputOf('which', `${id}.which`, { k: 'text' }, { oneOf: r.alts.map((a) => a.name) }, { texts }, depth);
        fields.set('which', w.value); limits.push(...w.limits); leaves.push(...w.leaves); says.push(r.alts.map((a) => a.name).join(' or '));
        continue;
      }
      const kindOf = r.alts && f.type.k === 'optional' && r.alts.every((a) => a.fields.every((x) => x.name !== f.name || x.type.k !== 'optional')) ? f.type.of : f.type;
      const one = inputOf(f.text ?? f.name, `${id}.${f.py ?? f.name}`, kindOf, spec?.fields?.[f.name], { texts, records, wholeMost }, depth + 1);
      fields.set(f.py ?? f.name, one.value); limits.push(...one.limits); leaves.push(...one.leaves); says.push(one.says);
    }
    return { value: { k: 'record', name: kind.name, fields, alts: r.alts }, limits, leaves, says: `${name}: a ${r.text ?? kind.name} (${says.join('; ')})`, record: r };
  }
  return no(k && k !== 'unknown' ? `"${name}" is a ${k}, which is not modeled.` : `"${name}" has no kind Thunder can model. Say what it is in the claims file: "${name}": "whole number".`);
}

// ── 4. A function's paths ───────────────────────────────────────────────────────────────────────────────────────

const MOST_PATHS = 400, MOST_CALLS = 8;

/**
 * Every way through a Thunder Core function. `results`: compileCore results (the function's own first), `f`: its tree,
 * `args`: one value for each input. Gives [{ when, gives: value | null, stops: text | null, line }]: exactly one `when` is
 * true for any inputs. Throws NotModeled.
 */
export function pathsOf(results, f, args, { texts, decimals = true, wholeMost = null, start = T, onCall = null, zeroMoney = false, loops = null, onPaper = false, induction = null } = {}) {
  const out = [];
  let calls = 0;
  const records = new Map(results.flatMap((r) => r.program.body.filter((b) => b.k === 'record').map((b) => [b.name, b])));
  const find = (kind, name, line) => {
    for (const r of results) { const hit = r.program.body.filter((b) => b.k === kind && b.name === name); if (hit.length) return hit[0]; }
    return no(`"${name}" is not in the files Thunder was given.`, line);
  };
  const inUse = [];

  // onPaper: what a loop keeps is never worked out by a program, only reasoned about, so no digits can run out.
  const cap = (v, line) => {
    if (onPaper) return v;
    if (v.k === 'whole') { if (wholeMost != null && (v.max == null || v.max > wholeMost)) no('This sum can be larger than the language keeps exactly. Give its inputs limits ("from" and "to") in the claims file.', line); return v; }
    if (v.max == null || v.max >= MOST_DIGITS) no('This sum could need more than the 28 digits Thunder keeps. Give its inputs limits ("from" and "to") in the claims file.', line);
    return v;
  };
  const sum = (op, x, y, line) => {
    if (!numeric(x) || !numeric(y)) no(`${KIND[x.k]} and ${KIND[y.k]} are not added or taken away in the model.`, line);
    if ((x.k === 'money') !== (y.k === 'money')) no('Money and a plain number are not added.', line);
    const k = x.k === 'money' ? 'money' : x.k === 'whole' && y.k === 'whole' ? 'whole' : 'number';
    if (k === 'number' && !decimals) no('This language rounds decimals as it adds them, so an exact answer would not be its answer.', line);
    const scale = Math.max(scaleOf(x), scaleOf(y)), a = align(x, scale), b = align(y, scale);
    const max = x.max == null || y.max == null ? null : x.max * ten(scale - scaleOf(x)) + y.max * ten(scale - scaleOf(y));
    return cap({ k, t: op === '+' ? plus(a, b) : minus(a, b), ...(k === 'whole' ? {} : { scale }), max }, line);
  };
  const product = (x, y, line) => {
    if (!numeric(x) || !numeric(y) || (x.k === 'money' && y.k === 'money')) no(`${KIND[x.k]} and ${KIND[y.k]} are not multiplied in the model.`, line);
    const [n, v] = x.t.op === 'int' ? [x, y] : y.t.op === 'int' ? [y, x] : no('Two values that can both change are multiplied. Only multiplying by a fixed number is modeled.', line);
    const k = x.k === 'money' || y.k === 'money' ? 'money' : x.k === 'whole' && y.k === 'whole' ? 'whole' : 'number';
    if (k === 'number' && !decimals) no('This language rounds decimals as it multiplies them, so an exact answer would not be its answer.', line);
    const scale = scaleOf(x) + scaleOf(y);
    return cap({ k, t: times(n.t.v, v.t), ...(k === 'whole' ? {} : { scale }), max: v.max == null ? null : v.max * abs(n.t.v) }, line);
  };
  const divided = (x, y, line) => {
    if (!numeric(x) || !numeric(y) || y.t.op !== 'int' || y.k === 'money') no('Dividing is modeled only by a fixed number.', line);
    if (y.t.v === 0n) no('This divides by zero.', line);
    if (!decimals) no('This language rounds as it divides, so an exact answer would not be its answer.', line);
    // x / (d / 10^s) = x * 10^s * (10^j / d) / 10^j, exact when d is made of 2s and 5s.
    let d = abs(y.t.v), j = 0; const up = () => { j++; };
    while (ten(j) % d !== 0n) { if (j > 12) no(`Dividing by ${decimalText(y.t.v, scaleOf(y))} does not come out even, so it is not modeled.`, line); up(); }
    const by = (ten(j) / d) * ten(scaleOf(y)) * (y.t.v < 0n ? -1n : 1n);
    return cap({ k: x.k === 'money' ? 'money' : 'number', t: times(by, x.t), scale: scaleOf(x) + j, max: x.max == null ? null : x.max * abs(by) }, line);
  };
  const rounded = (x, places, mode, line) => {
    if (!numeric(x)) no(`Rounding ${KIND[x.k]} is not modeled.`, line);
    const from = scaleOf(x), to = places;
    const kind = (t, scale, max) => ({ k: x.k === 'money' ? 'money' : scale === 0 && (mode || places === 0) ? 'whole' : 'number', t, ...(x.k !== 'money' && scale === 0 ? {} : { scale }), max });
    if (from <= to) return x.k === 'number' && to === 0 ? { k: 'whole', t: x.t, max: x.max } : x;
    const d = ten(from - to), max = x.max == null ? null : x.max / d + 1n;
    if (mode === 'down') return kind(floorBy(x.t, d), to, max);
    if (mode === 'up') return kind(minus(int(0), floorBy(minus(int(0), x.t), d)), to, max);
    const up = (t) => floorBy(plus(times(2n, t), int(d)), 2n * d); // half away from zero, as everywhere in Thunder
    return kind(choose(le(int(0), x.t), up(x.t), minus(int(0), up(minus(int(0), x.t)))), to, max);
  };
  const compared = (op, x, y, line) => {
    // (The code Thunder writes says "is positive" as a comparison with 0, also for money.)
    if (zeroMoney && x.k === 'money' && y.k === 'whole' && y.t.op === 'int' && y.t.v === 0n) return compared(op, x, { k: 'money', t: y.t, scale: 0, max: 0n }, line);
    if (op === '==' || op === '!=') {
      const is = () => {
        if (x.k === 'nothing' || y.k === 'nothing') return bool(x.k === y.k);
        if (x.k === 'yesno' && y.k === 'yesno') return same(x.t, y.t);
        if (x.k === 'text' && y.k === 'text') return same(x.t, y.t);
        if (numeric(x) && numeric(y) && (x.k === 'money') === (y.k === 'money')) { const s = Math.max(scaleOf(x), scaleOf(y)); return same(align(x, s), align(y, s)); }
        return no(`Comparing ${KIND[x.k]} with ${KIND[y.k]} is not modeled.`, line);
      };
      const t = is(); return op === '==' ? t : not(t);
    }
    if (!numeric(x) || !numeric(y) || (x.k === 'money') !== (y.k === 'money')) no(`Comparing ${KIND[x.k]} with ${KIND[y.k]} is not modeled.`, line);
    const s = Math.max(scaleOf(x), scaleOf(y)), a = align(x, s), b = align(y, s);
    return op === '<' ? lt(a, b) : op === '<=' ? le(a, b) : op === '>' ? lt(b, a) : le(b, a);
  };
  const yes = (v, line) => (v.k === 'yesno' ? v.t : no(`${KIND[v.k]} is used as a yes or no here.`, line));
  const literal = (text, k, line) => { const d = decimalOf(text) ?? no(`The number ${text} is not modeled.`, line); return { k, t: int(d.v), ...(k === 'whole' ? {} : { scale: d.scale }), max: abs(d.v) }; };
  const leave = (o) => { if (o.when.op === 'bool' && !o.when.v) return; if (out.length >= MOST_PATHS) no(`There are more than ${MOST_PATHS} ways through this.`, o.line); out.push(o); };
  const fork = (cond, pc, yesWay, noWay) => {
    if (cond.op === 'bool') return cond.v ? yesWay(pc) : noWay(pc);
    yesWay(and(pc, cond)); noWay(and(pc, not(cond)));
    return undefined;
  };
  const canFork = (e, env) => { let hit = [...env.locals.values(), env.subject].some((v) => v?.k === 'maybe'); const seen = new Set(), go = (x) => { if (hit || !x || typeof x !== 'object' || seen.has(x)) return; seen.add(x); if (Array.isArray(x)) { x.forEach(go); return; } if (['call', 'new', 'when', 'field'].includes(x.k)) { hit = true; return; } for (const [k, v] of Object.entries(x)) if (!['type', 'ref', 'record'].includes(k)) go(v); }; go(e); return hit; };

  // Expressions hand their value on to `k`, because a call inside one can go several ways.
  const ev = (e, env, pc, k) => {
    const L = e.line ?? env.line;
    const one = (x, go) => ev(x, env, pc, go);
    // A value that may be nothing: using it as a number or text stops the program when it is.
    const real = (v, p, go) => (v.k === 'maybe' ? fork(v.none, p, (q) => leave({ when: q, stops: 'a value was nothing', line: L }), (q) => go(v.v, q)) : go(v, p));
    const two = (go) => ev(e.l, env, pc, (x0, p0) => ev(e.r, env, p0, (y0, p1) => real(x0, p1, (x, p2) => real(y0, p2, (y, p3) => go(x, y, p3)))));
    switch (e.k) {
      case 'num': return k(literal(e.text, e.whole ? 'whole' : 'number', L), pc);
      case 'money': return k(literal(e.text, 'money', L), pc);
      case 'percent': { const v = literal(e.text, 'number', L); return k({ ...v, scale: v.scale + 2 }, pc); }
      case 'bool': return k({ k: 'yesno', t: bool(e.v) }, pc);
      case 'nothing': return k({ k: 'nothing' }, pc);
      case 'paren': return one(e.e, k);
      case 'str': if (e.parts.some((p) => typeof p !== 'string')) no('Text with a value inside it is not modeled.', L); return k({ k: 'text', t: int(texts.id(e.parts.join(''))) }, pc);
      case 'name': {
        if (e.ref?.kind === 'subject') return k(env.subject ?? no('This name is not modeled.', L), pc);
        if (e.ref?.kind === 'elem') return k(env.item ?? no(`"${e.text ?? e.name}" is not modeled here.`, L), pc);
        if (env.locals.has(e.name)) return k(env.locals.get(e.name), pc);
        if (e.ref?.kind === 'const') return ev(find('keep', e.name, L).e, { locals: new Map(), line: L }, pc, k);
        return no(`"${e.text ?? e.name}" is not an input or a value set in this function.`, L);
      }
      case 'not': return one(e.e, (v, p) => k({ k: 'yesno', t: not(yes(v, L)) }, p));
      case 'neg': return one(e.e, (v0, p0) => real(v0, p0, (v, p) => { if (!numeric(v)) no(`Minus ${KIND[v.k]} is not modeled.`, L); k({ ...v, t: minus(int(0), v.t) }, p); }));
      case 'adj': {
        if (e.adj === 'empty') return one(e.e, (v, p) => { if (v.k !== 'list') no('"is empty" is modeled only for a list of whole numbers.', L); k({ k: 'yesno', t: v.abstract ? same(v.count.t, int(0)) : and(...v.items.map((x) => not(x.on))) }, p); });
        return one(e.e, (v0, p0) => real(v0, p0, (v, p) => { if (!numeric(v)) no(`Comparing ${KIND[v.k]} with 0 is not modeled.`, L); k({ k: 'yesno', t: e.adj === 'positive' ? lt(int(0), v.t) : e.adj === 'negative' ? lt(v.t, int(0)) : same(v.t, int(0)) }, p); }));
      }
      case 'isNothing': return one(e.e, (v, p) => { const t = v.k === 'maybe' ? v.none : bool(v.k === 'nothing'); k({ k: 'yesno', t: e.neg ? not(t) : t }, p); });
      case 'cmp': {
        if (e.op === '==' || e.op === '!=') return ev(e.l, env, pc, (x, p0) => ev(e.r, env, p0, (y, p) => {
          const flip = (t) => k({ k: 'yesno', t: e.op === '==' ? t : not(t) }, p);
          if (x.k === 'maybe' || y.k === 'maybe') {
            const [m, o] = x.k === 'maybe' ? [x, y] : [y, x];
            if (o.k === 'maybe') no('Comparing two values that may both be nothing is not modeled.', L);
            return flip(o.k === 'nothing' ? m.none : and(not(m.none), compared('==', m.v, o, L)));
          }
          return flip(compared('==', x, y, L));
        }));
        return two((x, y, p) => k({ k: 'yesno', t: compared(e.op, x, y, L) }, p));
      }
      case 'between': return ev(e.lo, env, pc, (lo0, p0) => ev(e.e, env, p0, (v0, p1) => ev(e.hi, env, p1, (hi0, p2) => real(lo0, p2, (lo, p3) => real(v0, p3, (v, p4) => real(hi0, p4, (hi, p) => k({ k: 'yesno', t: and(compared('<=', lo, v, L), compared('<=', v, hi, L)) }, p)))))));
      case 'bin': {
        if (e.op === 'and' || e.op === 'or') {
          // The second half is looked at only when the first does not settle it, as Thunder does: it matters when it can stop.
          return one(e.l, (x, p) => {
            const a = yes(x, L);
            if (!canFork(e.r, env)) return ev(e.r, env, p, (y, q) => k({ k: 'yesno', t: e.op === 'and' ? and(a, yes(y, L)) : or(a, yes(y, L)) }, q));
            return fork(a, p, (q) => (e.op === 'or' ? k({ k: 'yesno', t: T }, q) : ev(e.r, env, q, k)), (q) => (e.op === 'and' ? k({ k: 'yesno', t: F }, q) : ev(e.r, env, q, k)));
          });
        }
        return two((x, y, p) => {
          if (e.op === '+' || e.op === '-') return k(sum(e.op, x, y, L), p);
          if (e.op === '*') return k(product(x, y, L), p);
          if (e.op === '/') return k(divided(x, y, L), p);
          if (e.op === 'floordiv' && x.k === 'whole' && y.k === 'whole' && y.t.op === 'int' && y.t.v > 0n) return k({ k: 'whole', t: floorBy(x.t, y.t.v), max: x.max == null ? null : x.max + 1n }, p);
          if (e.op === 'mod' && x.k === 'whole' && y.k === 'whole' && y.t.op === 'int' && y.t.v > 0n) return k({ k: 'whole', t: minus(x.t, times(y.t.v, floorBy(x.t, y.t.v))), max: y.t.v }, p);
          return no('This way of dividing is not modeled.', L);
        });
      }
      case 'round': {
        const places = e.places ? (e.places.k === 'num' && e.places.whole ? Number(e.places.text) : no('Rounding to a number of places that can change is not modeled.', L)) : null;
        return one(e.e, (v0, p0) => real(v0, p0, (v, p) => k(rounded(v, places ?? 0, e.mode ?? null, L), p)));
      }
      case 'when': return one(e.cond, (c, p) => fork(yes(c, L), p, (q) => ev(e.a, env, q, k), (q) => ev(e.b, env, q, k)));
      case 'field': return one(e.obj, (o0, p0) => real(o0, p0, (o, p) => { if (o.k !== 'record') no('Reading part of this is not modeled.', L); k(o.fields.get(e.py ?? e.name) ?? no(`It has no "${e.name}".`, L), p); }));
      case 'new': {
        const r = records.get(e.record) ?? [...records.values()].find((x) => x.py === e.py) ?? no('This data type is not in the files Thunder was given.', L);
        const given = new Map(), fieldsLeft = [...e.fields];
        const build = (p) => {
          const f = fieldsLeft.shift();
          if (f) { const rest = [...fieldsLeft]; return ev(f.e, env, p, (v, q) => { fieldsLeft.splice(0, fieldsLeft.length, ...rest); given.set(f.py ?? f.name, v); return build(q); }); }
          const fields = new Map(r.fields.map((x) => [x.py ?? x.name, given.get(x.py ?? x.name) ?? { k: 'nothing' }]));
          // A Never rule is checked as each field is set: a broken one stops the program.
          const rules = (r.rules ?? []).map((n) => ({ n, f: r.fields.find((x) => { let hit = false; const go = (y) => { if (!y || typeof y !== 'object' || hit) return; if (Array.isArray(y)) { y.forEach(go); return; } if (y.k === 'name' && y.ref?.kind === 'subject' && y.name === x.name) { hit = true; return; } for (const [kk, vv] of Object.entries(y)) if (!['type', 'ref', 'record'].includes(kk)) go(vv); }; go(n.cond); return hit; }) }));
          const check = (i, q) => {
            if (i === rules.length) return k({ k: 'record', name: r.name, fields, alts: r.alts }, q);
            const { n, f: at } = rules[i]; if (!at) no(`The rule "${n.text}" is not modeled.`, n.line);
            return ev(n.cond, { locals: new Map(), subject: fields.get(at.py ?? at.name), line: n.line }, q, (c, q1) => fork(yes(c, n.line), q1, (q2) => leave({ when: q2, stops: `${n.text} (line ${n.line})`, line: L }), (q2) => check(i + 1, q2)));
          };
          return check(0, p);
        };
        return build(pc);
      }
      case 'call': {
        if (e.method || e.ref?.kind === 'param') no('This call is not modeled.', L);
        const g = find('func', e.name, L);
        if (inUse.includes(g)) no(`"${g.text}" calls itself, which is not modeled.`, L);
        if (inUse.length >= MOST_CALLS || ++calls > 200) no('Calls inside calls go deeper than is modeled.', L);
        if (e.args.length !== g.params.length) no(`"${g.text}" is called without all its inputs, which is not modeled.`, L);
        const go = (i, vals, p) => (i < e.args.length ? ev(e.args[i], env, p, (v, q) => go(i + 1, [...vals, v], q)) : (onCall?.(g, vals, p, L), run(g, vals, p, (o) => (o.stops != null ? leave(o) : k(o.gives, o.when)), env)));
        return go(0, [], pc);
      }
      case 'contains': {
        // `x is in ["approve", "review"]`: a fixed list of plain values (text, numbers, money, yes/no) is the same as
        // "x is one, or x is the other". A list that is worked out, or holds anything else, stays not modeled.
        const plain = (x) => ['num', 'money', 'percent', 'bool'].includes(x.k) || (x.k === 'str' && x.parts.every((q) => typeof q === 'string')) || (x.k === 'neg' && ['num', 'money', 'percent'].includes(x.e.k));
        // `x is in scores`, for a list input: x is one of the items that are there.
        if (e.l.k !== 'list') return ev(e.l, env, pc, (l, p0) => { if (l.k !== 'list') no(`${WORDS.contains} is modeled only for a list of plain values written out, such as is in ["approve", "review"], or a list of whole numbers.`, L); if (l.abstract) no(ANY_LENGTH, L); return one(e.r, (v0, p1) => real(v0, p1, (v, p) => k({ k: 'yesno', t: or(...l.items.map((x) => and(x.on, compared('==', v, x.v, L)))) }, p))); });
        if (e.l.k !== 'list' || !Array.isArray(e.l.items) || !e.l.items.every(plain)) return no(`${WORDS.contains} is modeled only for a list of plain values written out, such as is in ["approve", "review"].`, L);
        return one(e.r, (v0, p0) => real(v0, p0, (v, p) => {
          const each = [];
          for (const item of e.l.items) ev(item, env, p, (w) => { each.push(compared('==', v, w, L)); });
          return k({ k: 'yesno', t: or(...each) }, p);
        }));
      }
      case 'op': if (!LIST_OPS.has(e.op)) no(`${WORDS.op} is not modeled.`, L); return one(e.arg, (l, p) => listOp(e, l, p, L, k));
      case 'where': return one(e.list, (l0, p) => {
        const l = listOf(l0, L);
        return k({ k: 'list', items: l.items.map((x) => ({ on: and(x.on, yes(pure(e.cond, { ...env, item: x.v }, L), L)), v: x.v })), dense: false, count: null, most: l.most }, p);
      });
      case 'comp': {
        const c = e.clauses?.[0];
        if (e.mode !== 'each' || e.clauses.length !== 1 || c.vars.length !== 1 || env.locals.has(c.vars[0].name)) no(`${WORDS.comp} is modeled only as "x for each x in a list", with one name.`, L);
        return one(c.iter, (l0, p) => {
          const l = listOf(l0, L), name = c.vars[0].name;
          const items = l.items.map((x) => { const en = { ...env, locals: new Map(env.locals).set(name, x.v) }, v = pure(e.item, en, L); if (v.k !== 'whole') no('Only a list of whole numbers is modeled.', L); return { on: c.cond ? and(x.on, yes(pure(c.cond, en, L), L)) : x.on, v }; });
          return k({ k: 'list', items, dense: l.dense && !c.cond, count: l.dense && !c.cond ? l.count : null, most: l.most }, p);
        });
      }
      case 'at': {
        if (e.objKind !== 'list') no(`${WORDS.at} is modeled only in a list of whole numbers.`, L);
        // `xs at index i` counts from 0: the key is then indexIn(xs, i), which stops for an index that is not there.
        const index = e.key?.k === 'fn' && e.key.fn === 'indexIn' && e.key.index;
        return one(e.obj, (l0, p0) => ev(index ? e.key.l : e.key, env, p0, (i0, p1) => real(i0, p1, (i, p2) => {
          const l = listOf(l0, L);
          if (!l.dense) no(`${WORDS.at} of a list made with "where" is not modeled.`, L);
          if (i.k !== 'whole') no('A position in a list is a whole number.', L);
          const at = index ? plus(i.t, int(1)) : i.t, there = and(le(int(1), at), le(at, l.count.t));
          const gone = (q) => (e.dflt && !index ? ev(e.dflt, env, q, k) : leave({ when: q, stops: `there is no item there`, line: L }));
          return fork(there, p2, (q) => { let t = l.items.at(-1)?.v.t ?? int(0); for (let n = l.items.length - 2; n >= 0; n--) t = choose(same(at, int(n + 1)), l.items[n].v.t, t); return k({ k: 'whole', t, max: maxOf(l) }, q); }, gone);
        })));
      }
      default: return no(`${WORDS[e.k] ?? 'This'} is not modeled.`, L);
    }
  };
  // ── lists ──
  const listOf = (v, L) => (v.k === 'list' ? (v.abstract ? no(ANY_LENGTH, L) : v) : no(`${KIND[v.k]} is used as a list here.`, L));
  const maxOf = (l) => (l.items.every((x) => x.v.max != null) ? l.items.reduce((m, x) => (x.v.max > m ? x.v.max : m), 0n) : null);
  // A part worked out for each item (in "where", or "x * 2 for each x in xs") must be one value, with no way to stop.
  const pure = (x, en, L) => {
    if (canFork(x, en)) no('A condition about each item that can stop, or calls a function, is not modeled.', L);
    const mark = out.length, got = [];
    ev(x, en, T, (v, p) => { got.push({ v, p }); });
    if (got.length !== 1 || out.length !== mark || !(got[0].p.op === 'bool' && got[0].p.v)) no('A part worked out for each item that can go more than one way is not modeled.', L);
    return got[0].v;
  };
  const listOp = (e, l0, p, L, k) => {
    const word = `"the ${e.word ?? e.op} of"`;
    if (l0.k !== 'list') no(`${word} is modeled only for a list of whole numbers.`, L);
    const l = l0, on = (x) => choose(x.on, int(1), int(0));
    if (l.abstract) { if (e.op === 'count' || e.op === 'length') return k(l.count, p); if (e.op === 'sum') return k(cap(l.sum, L), p); no(ANY_LENGTH, L); }
    if (e.op === 'count' || e.op === 'length') return k(l.count ?? { k: 'whole', t: l.items.reduce((s, x) => plus(s, on(x)), int(0)), max: BigInt(l.items.length) }, p);
    if (e.op === 'sum') { const m = maxOf(l); return k(cap({ k: 'whole', t: l.items.reduce((s, x) => plus(s, choose(x.on, x.v.t, int(0))), int(0)), max: m == null ? null : m * BigInt(l.items.length) }, L), p); }
    // The smallest, largest, first, or last item: a list with no item stops, as Thunder does.
    let best = null, found = F;
    const order = e.op === 'first' ? [...l.items].reverse() : l.items;
    for (const x of order) {
      if (best == null) best = x.v.t;
      else if (e.op === 'min' || e.op === 'max') best = choose(and(x.on, or(not(found), e.op === 'min' ? lt(x.v.t, best) : lt(best, x.v.t))), x.v.t, best);
      else best = choose(x.on, x.v.t, best);
      found = or(found, x.on);
    }
    const none = { min: 'An empty list has no smallest item.', max: 'An empty list has no largest item.', first: 'An empty list has no first item.', last: 'An empty list has no last item.' }[e.op];
    return fork(found, p, (q) => k({ k: 'whole', t: best, max: maxOf(l) }, q), (q) => leave({ when: q, stops: none, line: L }));
  };

  const steps = (body, i, env, pc, done, finish) => {
    if (pc.op === 'bool' && !pc.v) return undefined;
    if (i >= body.length) return finish(env, pc);
    const s = body[i], L = s.line, next = (en, p) => steps(body, i + 1, en, p, done, finish);
    const here = { ...env, line: L };
    const keep = (name, v, p) => { const m = new Map(env.locals); m.set(name, v); return next({ ...env, locals: m }, p); };
    if (s.rules?.length) no('A name watched by a Never rule is not modeled.', L);
    switch (s.k) {
      case 'give': return ev(s.e, here, pc, (v, p) => (v.k === 'list' ? no('Giving back a list is not modeled. Give a number made from it, such as its count or its sum.', L) : done({ when: p, gives: v, line: L })));
      case 'stop': return done({ when: pc, stops: s.e.k === 'str' && s.e.parts.every((x) => typeof x === 'string') ? s.e.parts.join('') : 'a message', line: L });
      case 'set': if (s.target.k !== 'name') no('Changing part of a value is not modeled.', L); return ev(s.e, here, pc, (v, p) => keep(s.target.name, v, p));
      case 'increase': case 'decrease':
        if (s.target.k !== 'name') no('Changing part of a value is not modeled.', L);
        return ev({ k: 'bin', op: s.k === 'increase' ? '+' : '-', l: s.target, r: s.e, line: L }, here, pc, (v, p) => keep(s.target.name, v, p));
      case 'if': {
        const way = (j, p) => {
          if (j >= s.branches.length) return s.otherwise ? steps(s.otherwise, 0, env, p, done, next) : next(env, p);
          const b = s.branches[j];
          return ev(b.cond, { ...env, line: b.line ?? L }, p, (c, q) => fork(yes(c, b.line ?? L), q, (r) => steps(b.body, 0, env, r, done, next), (r) => way(j + 1, r)));
        };
        return way(0, pc);
      }
      case 'while': case 'times': case 'range': return loop(s, here, pc, done, next);
      case 'each': return eachItem(s, here, pc, done, next);
      case 'leave': return (env.loop ?? no('Leaving this loop is not modeled.', L)).leave(env, pc);
      case 'skip': return (env.loop ?? no('Going on to the next round of this loop is not modeled.', L)).skip(env, pc);
      default: return no(`${WORDS[s.k] ?? `"${s.k}"`} is not modeled.`, L);
    }
  };
  // ── loops ──
  // A loop is followed once, for every round at the same time: start a round with *any* values that fit what the loop keeps,
  // do the steps, and it must still be so. With that, and with something that gets smaller, what it keeps is true at the end.
  //   1. starts   true before the first round        3. shrinks   a number that is never below 0 gets smaller every round
  //   2. keeps    one round leaves it true           4. fits      numbers stay within the digits Thunder keeps
  // Each is a question for the solver (loops.ask); the steps after the loop know only what it keeps, and that it ended.
  const loop = (s, env, pc, done, next) => {
    const L = s.line, said = inUse.length === 1 ? loops?.of(s) : null; if (!said) no(`A loop is not modeled${loops ? ' here' : ''}. Say what stays true in every round, with "loops" in the claims file.`, L);
    const sets = new Set(), look = (x) => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) { x.forEach(look); return; } if (['set', 'increase', 'decrease'].includes(x.k) && x.target?.k === 'name') sets.add(x.target.name); if (x.k === 'setMany') x.sets.forEach((y) => sets.add(y.target?.name)); for (const k of ['body', 'branches', 'otherwise']) look(x[k]); };
    look(s.body);
    const count = s.k === 'while' ? null : s.k === 'times' ? 'rounds' : s.v.name; if (s.v?.rules?.length) no('A name watched by a Never rule is not modeled.', L); if (count && sets.has(count)) no(`"${count}" is changed inside its own loop, which is not modeled.`, L);
    const whole = (v) => (v.k === 'whole' ? v : no('A loop counts with whole numbers.', L)), one = { k: 'whole', t: int(1), max: 1n };
    const begin = (lo, hi, p0) => {
      const was = new Map(env.locals); if (count) was.set(count, lo);
      const most = 10n ** 24n, scales = new Map(), n = loops.next();
      const changing = [...was.keys()].filter((x) => sets.has(x) || x === count);
      for (const x of changing) { const v = was.get(x); if (!numeric(v) && v.k !== 'yesno' && v.k !== 'text') no(`"${x}" is ${KIND[v.k]} that the loop changes, which is not modeled.`, L); if (numeric(v)) scales.set(x, v.k === 'whole' ? 0 : Math.max(scaleOf(v), v.k === 'money' ? 2 : 0)); }
      const top = (v) => (v.k === 'whole' ? wholeMost : most), within = (v, at) => { const m = top(v); if (m == null || (v.max != null && v.max <= m)) return null; return and(le(int(-m), at), le(at, int(m))); };
      const any = (x, i) => { const v = was.get(x), id = `loop${n}.${x}`; return v.k === 'yesno' ? { k: 'yesno', t: variable(id, 'Bool') } : v.k === 'text' ? { k: 'text', t: variable(id, 'Int') } : { k: v.k, t: variable(id, 'Int'), ...(v.k === 'whole' ? {} : { scale: scales.get(x) }), max: top(v) }; };
      const holds = (locals, p) => said.keeps.map((c) => ({ c, t: c.term(locals, p) }));
      const show = (locals) => changing.map((x) => ({ name: x, value: locals.get(x) }));
      for (let turn = 0; turn < 6; turn++) {
        const now = new Map(was); for (const x of changing) now.set(x, any(x)); for (const x of sets) if (!was.has(x)) now.delete(x);
        const limits = changing.flatMap((x) => { const v = now.get(x); return [...(v.k === 'text' ? [le(int(0), v.t)] : []), ...(numeric(v) && top(v) != null ? [and(le(int(-top(v)), v.t), le(v.t, int(top(v))))] : [])]; });
        if (count) limits.push(le(lo.t, now.get(count).t), or(le(now.get(count).t, hi.t), same(now.get(count).t, lo.t), ...(s.k === 'range' ? [same(now.get(count).t, plus(hi.t, int(1)))] : []))); // (after the last round, rounds is the count itself, and a For each's own number is one past the end)
        const head = and(p0, ...limits), kept = holds(now, head), inRound = and(head, ...kept.map((k) => k.t)), asks = [], mark = out.length; let wider = false;
        const size = said.shrinks?.value(now, inRound) ?? null;
        const round = (en, p) => { // the end of one round
          const after = new Map(en.locals); if (count) after.set(count, sum('+', now.get(count), one, L));
          for (const x of changing) { const v = after.get(x), w = now.get(x); if (v.k !== w.k) no(`"${x}" starts this loop as ${KIND[w.k]} and is ${KIND[v.k]} after a round, which is not modeled.`, L); if (numeric(v) && scaleOf(v) > scales.get(x)) { if (scaleOf(v) > 12) no(`"${x}" gets more digits after the point in every round, which is not modeled.`, L); scales.set(x, scaleOf(v)); wider = true; } }
          if (wider) return;
          for (const { c, t } of holds(after, p)) asks.push({ what: 'keeps', text: c.text, terms: [p, not(t)], before: show(now), after: show(after) });
          for (const x of changing) { const v = after.get(x); if (x === count || !numeric(v)) continue; const ok = within(v, align(v, scales.get(x))); if (ok) asks.push({ what: 'fits', text: x, terms: [p, not(ok)], before: show(now), after: show(after) }); }
          if (size) { const then = said.shrinks.value(after, p), at = Math.max(scaleOf(size), scaleOf(then)); asks.push({ what: 'shrinks', text: said.shrinks.text, terms: [p, not(and(le(int(0), align(size, at)), lt(align(then, at), align(size, at))))], before: show(now), after: show(after) }); }
        };
        const past = (en) => { const m = new Map(); for (const k of was.keys()) if (k !== count || env.locals.has(k)) m.set(k, en.locals.get(k)); if (count && !env.locals.has(count)) m.delete(count); return { ...env, locals: m, loop: env.loop }; };
        const inside = { ...env, locals: now }; inside.loop = { leave: (en, p) => ends.push([en, p]), skip: round };
        const ends = [], go = (c, p) => fork(c, p, (q) => steps(s.body, 0, inside, q, (o) => gives.push(o), round), (q) => ends.push([inside, q])), gives = [];
        if (count) go(le(now.get(count).t, s.k === 'times' ? minus(hi.t, int(1)) : hi.t), inRound);
        else ev(s.cond, inside, inRound, (v, p) => go(s.until ? not(yes(v, L)) : yes(v, L), p));
        if (wider) { out.length = mark; continue; }
        for (const { c, t } of holds(was, p0)) loops.ask({ what: 'starts', text: c.text, line: L, terms: [p0, not(t)], before: show(was), after: null });
        for (const x of changing) { const v = was.get(x); if (x === count || !numeric(v)) continue; const ok = within(v, v.t); if (ok) loops.ask({ what: 'fits', text: x, line: L, terms: [p0, not(ok)], before: show(was), after: null }); }
        if (!count && !size) loops.ask({ what: 'shrinks', text: null, line: L, terms: null });
        asks.forEach((a) => loops.ask({ ...a, line: L }));
        gives.forEach(done); for (const [en, p] of ends) next(past(en), p);
        return undefined;
      }
      return no('The numbers in this loop get more digits in every round, which is not modeled.', L);
    };
    const nothing = { k: 'whole', t: int(0), max: 0n };
    if (s.k === 'while') return begin(null, null, pc);
    if (s.k === 'times') return ev(s.count, env, pc, (n, p) => begin(nothing, whole(n), p));
    return ev(s.from, env, pc, (lo, p0) => ev(s.to, env, p0, (hi, p) => begin(whole(lo), whole(hi), p)));
  };
  // For each item of a list: one round for each place, which happens only when the item is there. Nothing is reasoned
  // about "every round" here: each round is followed, because a list in a proof has a most count.
  const eachItem = (s, env, pc, done, next) => {
    const L = s.line, v = s.vars?.[0];
    if (s.vars?.length !== 1 || !v) no('A loop over the pairs of a list or map is not modeled.', L);
    if (v.rules?.length) no('A name watched by a Never rule is not modeled.', L);
    if (env.locals.has(v.name)) no(`"${v.text ?? v.name}" already has a value before this loop, which is not modeled.`, L);
    const after = (en, p) => { const m = new Map(); for (const key of env.locals.keys()) m.set(key, en.locals.get(key)); return next({ ...env, locals: m }, p); };
    return ev(s.iter, env, pc, (l0, p0) => {
      if (l0.k !== 'list') no(`${WORDS.each} is modeled only for a list of whole numbers.`, L);
      if (l0.abstract) return eachAny(s, env, p0, done, next, l0);
      const l = l0;
      const round = (i, en, p) => {
        if (p.op === 'bool' && !p.v) return undefined;
        if (i >= l.items.length) return after(en, p);
        const x = l.items[i], then = (e2, q) => round(i + 1, e2, q);
        return fork(x.on, p, (q) => {
          const inside = { ...en, locals: new Map(en.locals).set(v.name, x.v), loop: { leave: (e2, q2) => after(e2, q2), skip: then } };
          return steps(s.body, 0, inside, q, done, then);
        }, (q) => (l.dense ? after(en, q) : round(i + 1, en, q)));
      };
      return round(0, { ...env, loop: env.loop }, p0);
    });
  };
  // For each item of a list of any length (list-induction.mjs). The loop is followed once, for any round: the round starts
  // from any values the loop invariant allows, after any count of items k with any sum s so far, and one more item x:
  //   starts   the invariant is true before the first round (k = 0, s = 0)
  //   keeps    a round from any values that keep it, with any item the Needs allow, keeps it (k + 1, s + x)
  //   ends     after the last round k is the count of the list and s its sum: the steps after the loop know the invariant
  // What the invariant is comes from `induction`: candidates (from the promises, and a few plain facts) at each of those
  // places, as terms. Z3 checks each one (list-induction.mjs), and only the ones it proves are used at the end. A list has
  // a last item, so the loop ends: the items left get fewer every round.
  const eachAny = (s, env, pc, done, next, l) => {
    const L = s.line, v = s.vars[0];
    if (!induction) no(ANY_LENGTH, L);
    if (inUse.length !== 1) no('A loop over a list of any length is followed only in the function the promises are about.', L);
    if (s.iter?.k !== 'name' || env.locals.get(s.iter.name) !== l) no('A loop over a list of any length is followed only over the list the function is given.', L);
    if (induction.loop && induction.loop !== s) no('Only one loop over a list of any length is followed.', L);
    induction.loop = s;
    const list = s.iter.name, sets = new Set();
    const uses = (x) => { let hit = false; const seen = new Set(), go = (y) => { if (hit || !y || typeof y !== 'object' || seen.has(y)) return; seen.add(y); if (Array.isArray(y)) { y.forEach(go); return; } if (y.k === 'name' && y.name === list) { hit = true; return; } for (const [kk, vv] of Object.entries(y)) if (!['type', 'ref', 'record'].includes(kk)) go(vv); }; go(x); return hit; };
    const look = (body) => { for (const x of body) {
      if (['set', 'increase', 'decrease'].includes(x.k)) { if (x.target?.k !== 'name' || x.target.name === list || x.target.name === v.name) no('Changing part of a value, the list, or its item is not followed in a loop over a list of any length.', x.line ?? L); sets.add(x.target.name); if (uses(x.e)) no('A round that uses the whole list is not followed for a list of any length.', x.line ?? L); continue; }
      if (x.k === 'if') { for (const b of x.branches) { if (uses(b.cond)) no('A round that uses the whole list is not followed for a list of any length.', b.line ?? L); look(b.body); } if (x.otherwise) look(x.otherwise); continue; }
      if (x.k === 'skip') continue;
      no(`${x.k === 'give' || x.k === 'stop' ? 'Giving an answer or stopping' : x.k === 'leave' ? 'Leaving the loop' : WORDS[x.k] ?? `"${x.k}"`} inside a loop over a list of any length is not followed. Only Set, Increase, Decrease, If, and Skip are.`, x.line ?? L);
    } };
    look(s.body);
    const changing = [...env.locals.keys()].filter((x) => sets.has(x));
    for (const x of changing) { const w = env.locals.get(x); if (!['whole', 'yesno', 'text'].includes(w.k)) no(`"${x}" is ${KIND[w.k]} that the loop changes. For a list of any length, only whole numbers, yes or no, and text are followed.`, L); }
    const n = ++induction.count, tag = `each${n}`;
    const state = (at) => new Map(changing.map((x) => { const w = env.locals.get(x), id = `${tag}.${at}.${x}`; return [x, w.k === 'yesno' ? { k: 'yesno', t: variable(id, 'Bool') } : w.k === 'text' ? { k: 'text', t: variable(id, 'Int') } : { k: 'whole', t: variable(id, 'Int'), max: null }]; }));
    const fits = (vals) => [...vals.values()].filter((w) => w.k === 'text').map((w) => le(int(0), w.t));
    const prefix = (kt, st) => ({ ...l, count: { k: 'whole', t: kt, max: null }, sum: { k: 'whole', t: st, max: null } });
    const localsAt = (vals, list0) => { const m = new Map(env.locals); for (const [x, w] of vals) m.set(x, w); m.set(list, list0); return m; };
    // The ways the rest of the function goes from one loop state, as if the list ended there (taken back out of `out`).
    const outcomesAt = (vals, list0, p) => { const mark = out.length; next({ ...env, locals: localsAt(vals, list0) }, p); return out.splice(mark); };
    const facts = (vals, kt, st) => changing.flatMap((x) => {
      const w = vals.get(x); if (w.k !== 'whole') return [];
      return [
        { key: `${x} >= 0`, text: `${x} is at least 0`, term: le(int(0), w.t) },
        { key: `${x} <= 0`, text: `${x} is at most 0`, term: le(w.t, int(0)) },
        { key: `${x} <= k`, text: `${x} is at most the count of items so far`, term: le(w.t, kt) },
        ...(l.to == null ? [] : [{ key: `${x} <= to * k`, text: `${x} is at most ${l.to} * the count of items so far`, term: le(w.t, times(l.to, kt)) }]),
        ...(l.from == null ? [] : [{ key: `${x} >= from * k`, text: `${x} is at least ${l.from} * the count of items so far`, term: le(times(l.from, kt), w.t) }]),
        { key: `${x} <= s`, text: `${x} is at most the sum of the items so far`, term: le(w.t, st) },
        { key: `${x} >= s`, text: `${x} is at least the sum of the items so far`, term: le(st, w.t) },
      ];
    });
    const candidates = (vals, kt, st, p) => { const pre = prefix(kt, st); return [...induction.candidates({ outcomes: outcomesAt(vals, pre, p), list: l, prefix: pre }), ...facts(vals, kt, st)]; };
    // starts
    const start = new Map(changing.map((x) => [x, env.locals.get(x)]));
    const init = { pc, c: candidates(start, int(0), int(0), pc) };
    // keeps: any round
    const now = state('now'), k = variable(`${tag}.count`, 'Int'), sm = variable(`${tag}.sum`, 'Int'), item = variable(`${tag}.item`, 'Int');
    const head = and(pc, le(int(0), k), ...(l.from == null ? [] : [le(times(l.from, k), sm)]), ...(l.to == null ? [] : [le(sm, times(l.to, k))]), ...fits(now));
    const itemFits = [...(l.from == null ? [] : [le(int(l.from), item)]), ...(l.to == null ? [] : [le(item, int(l.to))])];
    const itemValue = { k: 'whole', t: item, max: l.from == null || l.to == null ? null : abs(l.from) > abs(l.to) ? abs(l.from) : abs(l.to) };
    const afters = [], inside = { ...env, locals: new Map(localsAt(now, prefix(k, sm))).set(v.name, itemValue) };
    inside.loop = { leave: () => no('Leaving a loop over a list of any length is not followed.', L), skip: (en, p) => { afters.push([en, p]); } };
    steps(s.body, 0, inside, and(head, ...itemFits), () => no('Giving an answer or stopping inside a loop over a list of any length is not followed.', L), (en, p) => { afters.push([en, p]); });
    const after = afters.map(([en, p]) => {
      const vals = new Map(changing.map((x) => { const w = en.locals.get(x), was = now.get(x); if (w?.k !== was.k) no(`"${x}" starts this loop as ${KIND[was.k]} and is ${KIND[w?.k] ?? 'nothing'} after a round, which is not followed.`, L); return [x, w]; }));
      return { p, c: candidates(vals, plus(k, int(1)), plus(sm, item), p) };
    });
    const nowC = candidates(now, k, sm, head);
    induction.instances.push({ line: L, init, now: { head, c: nowC }, after, names: changing });
    // ends: the rest of the function, from any values the chosen invariant allows when every item has been seen
    const end = state('end'), chosen = induction.chosen;
    const kept = chosen ? candidates(end, l.count.t, l.sum.t, pc).filter((c) => chosen.has(c.key)).map((c) => c.term) : [];
    return next({ ...env, locals: localsAt(end, l) }, and(pc, ...fits(end), ...kept));
  };
  const run = (g, vals, pc, done) => {
    for (const p of g.params) if (p.rules?.length) no('An input watched by a Never rule is not modeled.', g.line);
    if (g.endpoint) no('An endpoint is not modeled: put its rule in a function and prove that.', g.line);
    inUse.push(g);
    const locals = new Map(g.params.map((p, i) => [p.name, vals[i]]));
    // (While `done` goes on with the caller, this function is no longer running.)
    const outside = (o) => { inUse.pop(); try { return done(o); } finally { inUse.push(g); } };
    steps(g.body, 0, { locals }, pc, outside, (env, p) => outside({ when: p, gives: { k: 'nothing' }, line: g.line, ends: true }));
    inUse.pop();
  };
  run(f, args, start, leave);
  return out;
}
const WORDS = { __proto__: null, each: 'A loop over a list', say: 'Printing', today: 'Today\'s date', date: 'A date', list: 'A list', map: 'A map', httpCall: 'A call to another service', dot: 'A call to a library (say what it answers with "assumes" in the claims file)', readFile: 'Reading a file', secret: 'A secret', tryFail: '"If that fails"', fn: 'This built-in', op: 'This built-in', contains: '"contains"', callValue: 'Calling a value', do: 'A step that runs code', add: 'Changing a list', remove: 'Changing a list', sort: 'Sorting', hole: 'A hole (?)', at: 'Reading one item', comp: 'A list made from another', conv: 'Changing a value\'s kind', funcValue: 'A function used as a value', affix: '"starts with"', splitAt: 'Splitting text', joined: 'Joining text' };
const ANY_LENGTH = 'For a list of any length, only its count, its sum, "is empty", and one For each loop over it are followed.';
const LIST_OPS = new Set(['count', 'length', 'sum', 'min', 'max', 'first', 'last']);
export { T as TRUE, F as FALSE };
