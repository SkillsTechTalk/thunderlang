// Runs Thunder IR (ir.mjs), as docs/ir.md says. This is the reference: short, slow, and written on its own. It shares no code
// with the Thunder engine, so when the two give the same answer, two separate readings of the language agree.
//
// A run gives { gives } or { stops: { code, says, line } }, and what could be seen from outside: { said: [...], inputs: [...] as
// they are afterwards }. Browser-safe. It never reads a file, a clock, or a network: IR has no step for them.

class Stopped extends Error { constructor(code, says) { super(says); this.code = code; this.says = says; } }
class Given extends Error { constructor(v) { super(); this.v = v; } }
class Leave extends Error { constructor(loops) { super(); this.loops = loops; } }
class Skip extends Error {}
/** The run took more steps than it was allowed: no answer, not a wrong one. */
export class TooLong extends Error {}
const stop = (code, says) => { throw new Stopped(code, says); };

// ── Numbers: n / 10^s, exact. A result longer than 28 digits is rounded to 28, a tie to the even digit. ──
const ten = (k) => 10n ** BigInt(k), abs = (n) => (n < 0n ? -n : n), digits = (n) => abs(n).toString().length;
class Num { constructor(n, s = 0) { this.n = n; this.s = s; } }
class Cash { constructor(v) { this.v = v; } }
export class List { constructor(items) { this.items = items; } }
/** A map: its entries in the order they were first set. Keys that are equal are one key (1 and 1.0). */
export class Table {
  constructor(of = []) { this.m = new Map(); for (const [k, v] of of) this.set(k, v); }
  static id(k) { if (k === null) return 'nothing'; if (typeof k === 'string') return `t${k}`; if (typeof k === 'boolean') return Table.id(k ? 1n : 0n); if (isNum(k) || k instanceof Cash) { let { n, s } = k instanceof Cash ? k.v : num(k); if (n === 0n) s = 0; else while (n % 10n === 0n) { n /= 10n; s--; } return `${k instanceof Cash ? '$' : 'n'}${n}e${-s}`; } return k instanceof List ? `l${JSON.stringify(k.items.map(Table.id))}` : mixed(k); }
  has(k) { return this.m.has(Table.id(k)); } get(k) { return this.m.get(Table.id(k))?.[1]; } keys() { return [...this.m.values()].map((e) => e[0]); } all() { return [...this.m.values()]; }
  set(k, v) { const id = Table.id(k), e = this.m.get(id); if (e) e[1] = v; else this.m.set(id, [kept(k), v]); }
}
const kept = (k) => (k instanceof List ? new List(k.items.map(kept)) : k); // (a list used as a key is copied: changing it later does not change the key)
export class Rec { constructor(kind, f) { this.kind = kind; this.f = f; } }
const holds = (v) => v instanceof List || v instanceof Table || v instanceof Rec;
/** A new list, map, or record like v, each part as part gives it (or empty, to be filled later, when part is null). */
function copyShell(v, part) {
  if (v instanceof List) return new List(part ? v.items.map(part) : []);
  if (v instanceof Table) { const t = new Table(); if (part) for (const e of v.all()) t.m.set(Table.id(e[0]), [e[0], part(e[1])]); return t; }
  if (v instanceof Rec) return new Rec(v.kind, new Map(part ? [...v.f].map(([k, x]) => [k, part(x)]) : []));
  return v;
}
function fullCopy(v) {
  if (!holds(v)) return v;
  const made = new Map(), todo = [];
  const copied = (x) => { if (!holds(x)) return x; let c = made.get(x); if (!c) { c = copyShell(x, null); made.set(x, c); todo.push([x, c]); } return c; };
  const top = copied(v);
  while (todo.length) {
    const [a, b] = todo.pop();
    if (a instanceof List) for (const x of a.items) b.items.push(copied(x));
    else if (a instanceof Table) for (const e of a.all()) b.m.set(Table.id(e[0]), [e[0], copied(e[1])]);
    else for (const [k, x] of a.f) b.f.set(k, copied(x));
  }
  return top;
}
const fit = (n, s, more = false) => { // more: something was left over below n
  const over = digits(n) - 28; if (over <= 0) return new Num(n, s);
  const p = ten(over), m = abs(n); let q = m / p; const r = (m % p) * 2n; if (r > p || (r === p && (more || q % 2n))) q += 1n;
  if (digits(q) > 28) return new Num((n < 0n ? -q : q) / 10n, s - over - 1);
  return new Num(n < 0n ? -q : q, s - over);
};
export const decimal = (text) => { const [a, b = ''] = text.replace('-', '').split('.'); return new Num(BigInt((a || '0') + b) * (text.startsWith('-') ? -1n : 1n), b.length); };
const num = (v) => (typeof v === 'bigint' ? new Num(v) : v);
/** e to the power of x, worked out here on its own: e^x = 10^q · e^r with r = x − q·ln 10, the series of e^r kept to 80
 *  digits after the point, then rounded once to 28 digits (half to even), which is what Python's Decimal(x).exp() gives.
 *  Below -1000000 it is 0; above 1000000 it stops. */
const LN10 = 2302585092994045684017991454684364207601101488628772976033327900967572609677352480235997205089598298341967784042286248633n; // ln 10 · 10^120
function powerOfE(x) {
  if (x.n === 0n) return new Num(1n);
  const at = x.s <= 120 ? x.n * ten(120 - x.s) : x.n / ten(x.s - 120), limit = 1000000n * ten(120);
  if (at < -limit) return new Num(0n);
  if (at > limit) stop('TC506', 'e to the power of a number above 1000000 is too large to work out.');
  const q = (2n * at + (at < 0n ? -LN10 : LN10)) / (2n * LN10), r = (at - q * LN10) / ten(40), one = ten(80);
  let sum = one;
  for (let i = 1n, term = one; term !== 0n; i++) { term = (term * r) / (i * one); sum += term; }
  return fit(sum, 80 - Number(q));
}
const same = (a, b) => { const s = Math.max(a.s, b.s); return [a.n * ten(s - a.s), b.n * ten(s - b.s), s]; };
const plus = (a, b) => { const [x, y, s] = same(a, b); return fit(x + y, s); };
const minus = (a) => new Num(-a.n, a.s);
const order = (a, b) => { const [x, y] = same(a, b); return x < y ? -1 : x > y ? 1 : 0; };
const over = (a, b) => {
  if (a.n === 0n) return new Num(0n, Math.max(0, a.s - b.s));
  const k = Math.max(0, digits(b.n) - digits(a.n) + 30), top = a.n * ten(k), bottom = b.n, neg = (top < 0n) !== (bottom < 0n);
  let q = abs(top) / abs(bottom), s = a.s - b.s + k; const left = abs(top) % abs(bottom) !== 0n;
  if (!left) while (s > a.s - b.s && q % 10n === 0n) { q /= 10n; s--; }
  return fit(neg ? -q : q, s, left);
};
const halfUp = (a, places) => { if (a.s <= places) return new Num(a.n * ten(places - a.s), places); const p = ten(a.s - places), q = (abs(a.n) * 2n + p) / (p * 2n); return new Num(a.n < 0n ? -q : q, places); };
const whole = (a) => a.n / ten(Math.max(0, a.s)) * ten(Math.max(0, -a.s));

// ── Saying a value ──
const fixed = (a, places) => { const x = a.s < places ? new Num(a.n * ten(places - a.s), places) : a, t = abs(x.n).toString().padStart(x.s + 1, '0'); return [x.s ? t.slice(0, -x.s) : t, x.s ? t.slice(-x.s) : '', x.n < 0n ? '-' : '']; };
export function say(v) {
  if (v === null) return 'nothing'; if (v === true) return 'yes'; if (v === false) return 'no';
  if (typeof v === 'bigint' || typeof v === 'string') return String(v);
  if (v instanceof Num) { const [a, b, neg] = fixed(v, 0), end = b.replace(/0+$/, ''); return `${neg}${a}${end ? `.${end}` : ''}`; }
  if (v instanceof Cash) { const [a, b, neg] = fixed(v.v, 2); return `${neg}$${a.replace(/\B(?=(\d{3})+$)/g, ',')}.${b}`; }
  if (v instanceof List) return `[${v.items.map(say).join(', ')}]`;
  if (v instanceof Table) return `{${v.all().map(([k, x]) => `${say(k)}: ${say(x)}`).join(', ')}}`;
  return `${v.kind.name}(${v.kind.fields.map((f) => `${f.name.replace(/_$/, '').replace(/_/g, ' ')}: ${say(v.f.get(f.name))}`).join(', ')})`;
}
const told = (v) => (v === null ? 'nothing' : typeof v === 'boolean' ? 'a yes/no value' : typeof v === 'string' ? `the text "${v}"` : isNum(v) ? `the number ${say(v)}` : v instanceof Cash ? say(v) : `a value (${v instanceof List ? 'list' : v instanceof Table ? 'dict' : v.kind.name})`);
const isNum = (v) => typeof v === 'bigint' || v instanceof Num;
/** Kinds that do not go together: TC502 when one of them is nothing, else TC506. */
const mixed = (...vs) => (vs.includes(null) ? stop('TC502', 'A value was nothing where a value was needed.') : stop('TC506', 'Values of different kinds were mixed.'));
const number = (v) => (isNum(v) ? num(v) : stop('TC506', typeof v === 'boolean' ? 'A yes/no value was used where a number was needed.' : v === null ? 'A value was nothing where a number was needed.' : `${told(v)} was used where a number was needed.`));
/** The amount beside money: money, or a zero. */
const amount = (v, verb) => (v instanceof Cash ? v.v : isNum(v) && num(v).n === 0n ? new Num(0n) : stop('TC506', `I can't ${verb} money and ${told(v)}. Write the number as money, for example $5.`));
const zero = () => stop('TC501', 'You divided by zero.');

// ── Comparing ──
function equal(a, b) {
  if (a === b) return true;
  if (a instanceof Cash || b instanceof Cash) { const [m, o] = a instanceof Cash ? [a, b] : [b, a]; return o === null || typeof o === 'string' || typeof o === 'boolean' ? false : order(m.v, amount(o, 'compare')) === 0; }
  if (a === null || b === null) return false;
  if (isNum(a) && isNum(b)) return order(num(a), num(b)) === 0;
  if (a instanceof List && b instanceof List) return a.items.length === b.items.length && a.items.every((x, i) => equal(x, b.items[i]));
  if (a instanceof Table && b instanceof Table) return a.m.size === b.m.size && a.all().every(([k, v]) => b.has(k) && equal(v, b.get(k)));
  return a instanceof Rec && b instanceof Rec && a.kind === b.kind && a.kind.fields.every((f) => equal(a.f.get(f.name), b.f.get(f.name)));
}
/** Less than 0, 0, or more than 0: text by its letters' numbers, lists by their first different items. */
function rank(a, b) {
  if (a instanceof Cash) return order(a.v, b === null ? mixed(b) : amount(b, 'compare')); if (b instanceof Cash) return -rank(b, a);
  if (isNum(a) && isNum(b)) return order(num(a), num(b));
  if (typeof a === 'string' && typeof b === 'string') { const x = [...a], y = [...b]; for (let i = 0; i < x.length && i < y.length; i++) if (x[i] !== y[i]) return x[i].codePointAt(0) - y[i].codePointAt(0); return x.length - y.length; }
  if (a instanceof List && b instanceof List) { for (let i = 0; i < a.items.length && i < b.items.length; i++) if (!equal(a.items[i], b.items[i])) return rank(a.items[i], b.items[i]); return a.items.length - b.items.length; }
  return mixed(a, b);
}
const items = (v) => (v instanceof List ? v.items : typeof v === 'string' ? [...v] : v instanceof Table ? v.keys() : mixed(v));
/** Stable: items that rank the same stay in the order they were in, also when the largest comes first. */
/** What "For each a, b in …" takes apart: exactly two. (TC508 is what every target has said since 1.0; "Set a, b to …" says TC503.) */
const pair = (v) => { const xs = items(v); return xs.length === 2 ? new List([...xs]) : stop('TC508', `Two names need two items, but this one has ${xs.length}.`); };
const sorted = (keys, list, down) => list.map((v, i) => ({ v, k: keys[i], i })).sort((x, y) => { const c = rank(x.k, y.k); return (down ? -c : c) || x.i - y.i; }).map((x) => x.v);

// ── What each step that makes a value does ──
const wholes = (a, b, words) => { for (const v of [a, b]) if (typeof v !== 'bigint') stop('TC506', `"${words}" divides whole numbers, but this is ${told(v)}.`); if (b === 0n) zero(); };
const MAKE = {
  __proto__: null,
  add(a, b) { if (a instanceof Cash) return new Cash(plus(a.v, amount(b, 'add'))); if (b instanceof Cash) return new Cash(plus(b.v, amount(a, 'add'))); if (typeof a === 'bigint' && typeof b === 'bigint') return a + b; if (isNum(a) && isNum(b)) return plus(num(a), num(b)); if (typeof a === 'string' && typeof b === 'string') return a + b; return a instanceof List && b instanceof List ? new List([...a.items, ...b.items]) : mixed(a, b); },
  subtract(a, b) { if (a instanceof Cash) return new Cash(plus(a.v, minus(amount(b, 'subtract')))); if (b instanceof Cash) return new Cash(plus(amount(a, 'subtract'), minus(b.v))); if (typeof a === 'bigint' && typeof b === 'bigint') return a - b; return isNum(a) && isNum(b) ? plus(num(a), minus(num(b))) : mixed(a, b); },
  multiply(a, b) {
    if (a instanceof Cash && b instanceof Cash) stop('TC506', "Money can't be multiplied by money."); if (b instanceof Cash) return MAKE.multiply(b, a);
    if (a instanceof Cash) { const x = number(b); return new Cash(fit(a.v.n * x.n, a.v.s + x.s)); }
    if (typeof a === 'bigint' && typeof b === 'bigint') { if (a && b && digits(a) + digits(b) > 1e5) throw new TooLong(); return a * b; } if (isNum(a) && isNum(b)) { const x = num(a), y = num(b); return fit(x.n * y.n, x.s + y.s); }
    if (typeof a === 'bigint') return typeof b === 'bigint' ? mixed(a, b) : MAKE.multiply(b, a); if (typeof b !== 'bigint') return mixed(a, b);
    const n = b > 0n ? Number(b) : 0; if ((a?.length ?? a?.items?.length ?? 0) * n > 1e6) throw new TooLong(); return typeof a === 'string' ? a.repeat(n) : a instanceof List ? new List(Array.from({ length: n }, () => a.items).flat()) : mixed(a, b);
  },
  divide(a, b) { if (a instanceof Cash) { if (b instanceof Cash) return b.v.n === 0n ? zero() : over(a.v, b.v); const d = number(b); return d.n === 0n ? zero() : new Cash(over(a.v, d)); } if (b instanceof Cash) stop('TC506', "A plain number can't be divided by money."); const x = number(a), y = number(b); return y.n === 0n ? zero() : over(x, y); },
  'divide without the remainder'(a, b) { wholes(a, b, 'without the remainder'); return a / b; },
  'divide rounded down'(a, b) { wholes(a, b, 'rounded down'); return a % b !== 0n && (a < 0n) !== (b < 0n) ? a / b - 1n : a / b; },
  remainder(a, b) { wholes(a, b, 'with its remainder'); return a % b; },
  mod(a, b) { // the sign of the right side
    const x = a instanceof Cash ? a.v : number(a), y = b instanceof Cash ? b.v : number(b); if (y.n === 0n) zero();
    const [p, q, s] = same(x, y); let r = p % q; if (r !== 0n && (r < 0n) !== (q < 0n)) r += q;
    return a instanceof Cash ? new Cash(fit(r, s)) : typeof a === 'bigint' && typeof b === 'bigint' ? r : fit(r, s);
  },
  is: equal, 'is not': (a, b) => !equal(a, b), less: (a, b) => rank(a, b) < 0, 'at most': (a, b) => rank(a, b) <= 0, more: (a, b) => rank(a, b) > 0, 'at least': (a, b) => rank(a, b) >= 0,
  holds(c, x) { if (typeof c === 'string') return typeof x === 'string' ? c.includes(x) : mixed(x); if (c instanceof Table) return c.has(x); return c instanceof List ? c.items.some((y) => equal(y, x)) : mixed(c); },
  parts(v, n) { if (!(v instanceof List) && typeof v !== 'string') stop('TC506', `${n} names need a list of ${n} items, but this is ${told(v)}.`); const xs = items(v); return BigInt(xs.length) === n ? new List([...xs]) : stop('TC503', `${n} names need a list of ${n} items, but this one has ${xs.length}.`); },
  'sorted by keys': (list, keys, down) => new List(sorted(keys.items, items(list), down)),
};
const PLAIN_NUMBER = /^[+-]?(\d[\d_]*(\.\d*)?|\.\d+)$/;
const toNumber = (v) => { if (isNum(v)) return v; if (v instanceof Cash) return v.v; const s = typeof v === 'string' ? v.trim().replace(/,/g, '') : ''; return PLAIN_NUMBER.test(s) ? (s.includes('.') ? decimal(s.replace('+', '').replace(/_/g, '')) : BigInt(s.replace('+', '').replace(/_/g, ''))) : stop('TC509', `${told(v)} is not a number.`); };
const one = {
  __proto__: null,
  negate: (v) => (v instanceof Cash ? new Cash(minus(v.v)) : typeof v === 'bigint' ? -v : v instanceof Num ? minus(v) : mixed(v)),
  not: (v) => !v, 'is nothing': (v) => v === null,
  'must be yes or no': (v) => (typeof v === 'boolean' ? v : stop('TC506', `This needs a yes/no value, but it is ${told(v)}. Compare it instead, for example: is 0, is empty, is nothing.`)),
  'the length': (v) => BigInt(items(v).length),
  'the keys': (v) => (v instanceof Table ? new List(v.keys()) : mixed(v)), 'the values': (v) => (v instanceof Table ? new List(v.all().map((e) => e[1])) : mixed(v)),
  'as text': say, 'as number': toNumber, 'as whole number': (v) => { const n = toNumber(v); return typeof n === 'bigint' ? n : order(new Num(whole(n)), n) === 0 ? whole(n) : stop('TC509', `${say(n)} is not a whole number.`); },
  'the sum': (v) => items(v).reduce((a, x, i) => (i ? MAKE.add(a, x) : x), 0n),
  'the first': (v) => items(v)[0] ?? (items(v).length ? null : stop('TC503', 'An empty list has no first item.')),
  'the last': (v) => items(v).at(-1) ?? (items(v).length ? null : stop('TC503', 'An empty list has no last item.')),
  'the min': (v) => (items(v).length ? items(v).reduce((a, x) => (rank(x, a) < 0 ? x : a)) : stop('TC503', 'An empty list has no smallest item.')),
  'the max': (v) => (items(v).length ? items(v).reduce((a, x) => (rank(x, a) > 0 ? x : a)) : stop('TC503', 'An empty list has no largest item.')),
  'the abs': (v) => (v instanceof Cash ? new Cash(new Num(abs(v.v.n), v.v.s)) : typeof v === 'bigint' ? abs(v) : v instanceof Num ? new Num(abs(v.n), v.s) : stop('TC506', `"the absolute value of" needs a number or money, but it is ${told(v)}.`)),
  'the uppercase': (v) => (typeof v === 'string' ? v.toUpperCase() : mixed(v)), 'the lowercase': (v) => (typeof v === 'string' ? v.toLowerCase() : mixed(v)),
};
const toWhole = (v, way) => { if (!isNum(v)) stop('TC506', `Only a number can be rounded ${way}, but this is ${told(v)}.`); if (typeof v === 'bigint') return v; const n = whole(v), c = order(new Num(n), v); return way === 'down' ? (c > 0 ? n - 1n : n) : c < 0 ? n + 1n : n; };
const rounded = (v, places) => { const p = places === undefined ? 0 : typeof places === 'bigint' && places >= -999999n && places <= 999999n ? Number(places) : stop('TC506', `"round" needs a whole number of places (at most 999999), but it is ${told(places)}.`); if (v instanceof Cash) return new Cash(halfUp(v.v, p)); if (typeof v === 'bigint') return p >= 0 ? v : whole(halfUp(num(v), p)); const r = halfUp(number(v), p); return p === 0 ? r.n : r; };

/** Run one function of some IR with values from `value(…)`. `steps`: how many steps it may take. */
export function runIr(ir, name, args, { steps = 100000 } = {}) {
  const fns = new Map(ir.functions.map((f) => [f.name, f])), kinds = new Map(ir.records.map((r) => [r.name, r])), kept = new Map(), said = [];
  let left = steps, line = null, deep = 0;
  const check = (rec, field, v) => { for (const r of rec.kind.rules) if (r.field === field) { const env = { t: new Map([['%value', v]]), names: new Map() }; block(r.steps, env); if (env.t.get(r.cond)) broken(r, v); } };
  const broken = (r, v) => stop('TC504', `${r.text} (the rule on line ${r.line}), but the value is ${say(v)}.`);
  const call = (f, given, at) => {
    if (++deep > 997) { deep = 0; stop('TC512', 'A function called itself too deeply.'); }
    const env = { t: new Map(), names: new Map(f.inputs.map((p, i) => [p.name, given[i]])) };
    try { block(f.steps, env); line = at ?? line; return null; } catch (e) { if (e instanceof Given) { line = at ?? line; return e.v; } throw e; } finally { deep = Math.max(0, deep - 1); } // (after a stop, the line stays where it stopped)
  };
  const make = (s, env) => {
    const get = (id) => env.t.get(id), two = () => MAKE[s.op](...s.of.map(get));
    switch (s.op) {
      case 'whole': return BigInt(s.text); case 'number': return decimal(s.text); case 'money': return new Cash(decimal(s.text)); case 'text': return s.text; case 'yes or no': return s.v; case 'nothing': return null;
      case 'text of': return s.of.map((p) => (p.text != null ? p.text : say(get(p.v)))).join('');
      case 'list': return new List(s.of.map(get));
      case 'load': return env.names.has(s.name) ? env.names.get(s.name) : stop('TC503', `"${s.name.replace(/~\d+$/, '').replace(/_/g, ' ').trim()}" has no value here: the line that sets it has not run.`);
      case 'load kept': return kept.has(s.name) ? kept.get(s.name) : stop('TC503', `"${s.name}" has no value here.`);
      case 'rounded': return rounded(get(s.of), s.places === undefined ? undefined : get(s.places)); case 'rounded down': return toWhole(get(s.of), 'down'); case 'rounded up': return toWhole(get(s.of), 'up');
      case 'item': return item(get(s.of), get(s.key), s.other === undefined ? undefined : { v: get(s.other) });
      case 'map': { const m = new Table(); for (let i = 0; i < s.of.length; i += 2) m.set(get(s.of[i]), get(s.of[i + 1])); return m; }
      case 'map entry': case 'entry': return entry(get(s.of), get(s.key), s.other === undefined ? undefined : { v: get(s.other) }, s.op === 'entry');
      case 'named field': return field(get(s.of), s.name);
      case 'add to': { const [t, v] = s.of.map(get); if (!(t instanceof List)) return MAKE.add(t, v); t.items.push(v); return t; }
      case 'counted': return counted(...s.of.map(get));
      case 'take first': case 'take last': { const l = get(s.of[0]), first = s.op === 'take first'; if (!(l instanceof List)) stop('TC506', 'Items are taken from a list.'); return l.items.length ? (first ? l.items.shift() : l.items.pop()) : stop('TC503', `The list is empty, so there is no ${first ? 'first' : 'last'} item to take.`); }
      case 'numbered': { const [v, from] = s.of.map(get); if (typeof from !== 'bigint') stop('TC506', '"numbered from" starts at a whole number.'); return new List(items(v).map((x, i) => new List([from + BigInt(i), x]))); }
      // x is the same one as y: the very same list, map, or record; any other value, the same value.
      case 'same one': { const [a, b] = s.of.map(get); return a === b || (!holds(a) && !holds(b) && equal(a, b)); }
      // a copy of x: a new list, map, or record with the same items. a full copy of x: nothing shared with x, one table
      // per copy (a row used twice is one new row twice; a record that points to itself copies as one that does).
      case 'e to the power of': return powerOfE(number(get(s.of[0])));
      case 'index in': { // xs at index i, checked against xs
        const c = get(s.of[0]), i = get(s.of[1]);
        if (typeof i !== 'bigint') stop('TC506', `An index is a whole number, not ${told(i)}.`);
        const n = c instanceof List ? c.items.length : typeof c === 'string' ? [...c].length : null;
        if (n === null || (i >= 0n && i < BigInt(n))) return i + 1n;
        const [what, one] = typeof c === 'string' ? ['text', 'letter'] : ['list', 'item'];
        return stop('TC503', n === 0 ? `There is no index ${i}: the ${what} is empty.` : `There is no index ${i}: the ${what} has ${n} ${one}${n === 1 ? '' : 's'} (indexes 0 to ${n - 1}).`);
      }
      case 'copy': return copyShell(get(s.of[0]), (x) => x);
      case 'full copy': return fullCopy(get(s.of[0]));
      case 'reversed': { const v = get(s.of[0]); return typeof v === 'string' ? [...v].reverse().join('') : new List([...items(v)].reverse()); }
      case 'field': { const r = get(s.of); return r instanceof Rec ? r.f.get(s.name) : mixed(r); }
      case 'new record': {
        const kind = kinds.get(s.record), given = new Map(s.fields.map((f) => [f.name, get(f.v)])), r = new Rec(kind, new Map());
        if (kind.fields.some((f) => !given.has(f.name) && !['optional', 'list'].includes(f.kind?.k))) mixed(1n);
        for (const f of kind.fields) { const v = given.has(f.name) ? given.get(f.name) : f.kind.k === 'list' ? new List([]) : null; check(r, f.name, v); r.f.set(f.name, v); }
        return r;
      }
      case 'sorted': return new List(sorted(items(get(s.of)), items(get(s.of)), get(s.down)));
      case 'call': return call(fns.get(s.name) ?? (() => { throw new Error(`"${s.name}" is not in this IR`); })(), s.of.map(get), s.at);
      default: if (MAKE[s.op]) return two(); if (one[s.op]) return one[s.op](get(s.of)); throw new Error(`thunder-ir: no step called "${s.op}"`);
    }
  };
  const place = (list, key) => { if (typeof key !== 'bigint') stop('TC506', `A position in a list is a whole number, not ${told(key)}.`); if (!(list instanceof List)) mixed(list); return key >= 1n && key <= BigInt(list.items.length) ? Number(key) - 1 : -1; };
  const none = (list, key) => stop('TC503', `There is no item ${key}: the list has ${list.items.length} item${list.items.length === 1 ? '' : 's'}.`);
  const item = (list, key, other) => { const at = place(list, key); return at >= 0 ? list.items[at] : other ? other.v : none(list, key); };
  /** An entry of a list, a text, or a map. `any`: the kind was not known before running, so nothing is a missing entry. */
  const entry = (c, k, other, any) => {
    if (c instanceof Table) return c.has(k) ? c.get(k) : other ? other.v : stop('TC503', `There is no entry for ${say(k)}.`);
    if (!any) mixed(c); if (c === null) stop('TC503', `This value is nothing, so it has no entry for ${say(k)}.`);
    if (c instanceof List) return item(c, k, other); if (typeof c !== 'string') stop('TC506', `${told(c)} has no entries.`);
    const all = new List([...c]), at = place(all, k); return at >= 0 ? all.items[at] : other ? other.v : stop('TC503', `There is no item ${k}: the text has ${all.items.length} letter${all.items.length === 1 ? '' : 's'}.`);
  };
  const spelled = (name) => { const low = name.toLowerCase(); return [name, name.replace(/ /g, '_'), low, low.replace(/ /g, '_'), `${low.replace(/ /g, '_')}_`]; };
  const field = (o, name) => {
    if (o === null) stop('TC503', `This value is nothing, so it has no ${name}.`);
    if (o instanceof Rec) for (const n of spelled(name)) if (o.f.has(n)) return o.f.get(n);
    if (o instanceof Table) { for (const n of spelled(name)) if (o.has(n)) return o.get(n); for (const [k, v] of o.all()) if (say(k).trim().toLowerCase() === name.toLowerCase()) return v; stop('TC503', `There is no field "${name}". Fields here: ${o.keys().map(say).join(', ')}.`); }
    if (o instanceof Cash && name === 'amount') return o.v;
    return stop('TC503', `${told(o)} has no field "${name}".`);
  };
  const counted = (from, to, by, down) => {
    for (const v of [from, to, by]) if (typeof v !== 'bigint') stop('TC506', 'Counting needs whole numbers.'); if (by < 1n) stop('TC506', 'Counting goes by 1 or more.');
    const out = []; for (let i = from; down ? i >= to : i <= to; i += down ? -by : by) { if (--left < 0) throw new TooLong(); out.push(i); } return new List(out);
  };
  /** One time round. True when the loop ends here; a "leave" for more loops than this one goes on up. */
  const round = (body, env) => { try { block(body, env); return false; } catch (e) { if (e instanceof Skip) return false; if (e instanceof Leave) { if (e.loops > 1) throw new Leave(e.loops - 1); return true; } throw e; } };
  const block = (body, env) => { for (const s of body) step(s, env); };
  const step = (s, env) => {
    if (--left < 0) throw new TooLong(); line = s.at;
    const get = (id) => env.t.get(id);
    switch (s.op) {
      case 'keep': env.t.set(s.to, get(s.of)); return;
      case 'set': env.names.set(s.name, get(s.of)); return;
      case 'set field': { const r = get(s.of); if (!(r instanceof Rec)) mixed(r); check(r, s.name, get(s.v)); r.f.set(s.name, get(s.v)); return; }
      case 'set item': { const l = get(s.of), k = get(s.key), at = place(l, k); if (at < 0) none(l, k); l.items[at] = get(s.v); return; }
      case 'set entry': case 'set map entry': { const c = get(s.of), k = get(s.key); if (c instanceof List) { const at = place(c, k); if (at < 0) none(c, k); c.items[at] = get(s.v); } else if (c instanceof Table) c.set(k, get(s.v)); else if (s.op === 'set map entry') mixed(c); else if (c === null) stop('TC503', `This value is nothing, so it has no entry for ${say(k)}.`); else stop('TC506', `${told(c)} has no entries that can be changed.`); return; }
      case 'set named field': { const o = get(s.of); if (o instanceof Table) { o.set(s.name, get(s.v)); return; } if (o instanceof Rec) for (const n of spelled(s.name)) if (o.f.has(n)) { check(o, n, get(s.v)); o.f.set(n, get(s.v)); return; } stop('TC503', `${told(o)} has no field "${s.name}".`); return; }
      case 'append': { const l = get(s.to); if (!(l instanceof List)) mixed(l); l.items.push(get(s.of)); return; }
      case 'take out': { const l = get(s.from), v = get(s.of); if (l instanceof Table) { if (!l.has(v)) stop('TC503', `There is no entry for ${say(v)} to remove.`); l.m.delete(Table.id(v)); return; } if (!(l instanceof List)) mixed(l); const at = l.items.findIndex((x) => equal(x, v)); if (at < 0) stop('TC503', `${say(v)} is not in the list, so it can't be removed.`); l.items.splice(at, 1); return; }
      case 'if': block(get(s.cond) ? s.then : s.otherwise, env); return;
      case 'for each': {
        let seq; if (s.from) { const a = get(s.from), b = get(s.through); if (typeof a !== 'bigint' || typeof b !== 'bigint') mixed(a, b); seq = (function* () { for (let i = a; i <= b; i++) yield i; })(); } else { const v = get(s.of); seq = s.two && v instanceof Table ? v.all().map(([a, b]) => new List([a, b])) : s.two === 'entries' ? mixed(v) : [...items(v)]; }
        for (const v of seq) { if (--left < 0) throw new TooLong(); env.t.set(s.to, s.two ? pair(v) : v); if (round(s.body, env)) return; line = s.at; } return;
      }
      case 'repeat': while (!round(s.body, env)) if (--left < 0) throw new TooLong(); return;
      case 'leave': throw new Leave(s.loops); case 'skip': throw new Skip();
      case 'say': said.push(say(get(s.of))); return;
      case 'give': throw new Given(get(s.of));
      case 'stop': stop('TC507', say(get(s.of))); return;
      case 'break rule': broken(s, get(s.value) ?? null); return;
      case 'try': { const was = deep; try { block(s.body, env); } catch (e) { if (!(e instanceof Stopped)) throw e; deep = was; line = s.at; env.names.set(s.name, e.says); block(s.otherwise, env); } return; }
      default: env.t.set(s.to, make(s, env));
    }
  };
  const seen = (out) => ({ ...out, said, inputs: args.map(say) });
  try {
    for (const k of ir.kept) { const env = { t: new Map(), names: new Map() }; try { block(k.steps, env); } catch (e) { if (!(e instanceof Given)) throw e; kept.set(k.name, e.v); } }
    const f = fns.get(name); if (!f) throw new Error(`"${name}" is not in this IR`);
    return seen({ gives: call(f, args) });
  } catch (e) { if (e instanceof Stopped) return seen({ stops: { code: e.code, says: e.says, line } }); if (e instanceof RangeError) throw new TooLong(); throw e; } // (JavaScript's own stack, not Thunder's limit)
}
/** A value for an input: a bigint, text, true, false, null, { number: "1.5" }, { money: "2.50" }, { list: [...] }, { record, fields }. */
export function value(v, ir) {
  if (v === null || ['bigint', 'string', 'boolean'].includes(typeof v)) return v;
  if (v.number != null) return decimal(v.number); if (v.money != null) return new Cash(decimal(v.money)); if (v.map) return new Table(v.map.map(([k, x]) => [value(k, ir), value(x, ir)])); if (v.list) return new List(v.list.map((x) => value(x, ir)));
  return new Rec(ir.records.find((r) => r.name === v.record), new Map(Object.entries(v.fields).map(([k, x]) => [k, value(x, ir)])));
}
