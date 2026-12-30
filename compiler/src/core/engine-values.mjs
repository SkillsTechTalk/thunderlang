// The values of the Thunder engine (src/core/engine.mjs) and the rules they follow.
//
// The Thunder engine runs Thunder Core without Python. Its behavior is defined by the Python target: the code
// target-python.mjs writes and thunder_runtime.py (runtime-python.mjs). Every value here behaves the way the
// generated Python behaves, including what an error says, so the two engines give the same output for the same
// program (compiler/test/core-engine.test.mjs runs every Core test program on both and compares).
//
// Values:   whole number -> BigInt          decimal number -> Dec (exact, like Python's Decimal)
//           money -> Money                  text -> string      yes/no -> boolean      nothing -> null
//           list -> Array (a pair from a map is a Tuple)          map -> PyDict
//           record -> RecordVal             date -> PyDate

// ── Errors ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** An error the Python runtime raises as a ThunderError subclass (code TC5xx, message in words). */
export class ThunderErr extends Error {
  constructor(code, message, pyType = 'ThunderError') { super(message); this.code = code; this.pyType = pyType; this.thunder = true; }
}
export const Stop = (m) => new ThunderErr('TC507', m, 'Stop');
export const RuleBroken = (m) => new ThunderErr('TC504', m, 'RuleBroken');
export const ExpectationFailed = (m) => new ThunderErr('TC505', m, 'ExpectationFailed');
export const KindMismatch = (m) => new ThunderErr('TC506', m, 'TypeError'); // also a TypeError
export const ConversionFailed = (m) => new ThunderErr('TC509', m, 'ValueError');
export const MissingValue = (m) => new ThunderErr('TC503', m, 'LookupError');
/** A name read before any line has set it (a Set inside a When that did not run). */
export const UnsetName = (py) => MissingValue(`"${String(py).replace(/_/g, ' ').trim()}" has no value here: the line that sets it has not run.`);
export const DividedByZero = (m) => new ThunderErr('TC501', m, 'ZeroDivisionError');
export const CallFailed = (m) => new ThunderErr('TC510', m, 'CallFailed'); // a call to another service (HTTP)
export const SecretMissing = (m) => new ThunderErr('TC511', m, 'SecretMissing'); // the secret "NAME" is not set

/**
 * A secret (the secret "PAYMENT_KEY"): its value is kept out of reach of everything that shows or writes values.
 * The checker already refuses saying it, putting it in text, saving it, or sending it as data (TC307); this is the
 * second wall: shown, written as JSON, or turned into text by mistake, it reads [secret NAME], never its value.
 */
export class Secret {
  #value;
  constructor(name, value) { this.name = name; this.#value = value; Object.freeze(this); }
  reveal() { return this.#value; }
  toString() { return `[secret ${this.name}]`; }
  toJSON() { return this.toString(); }
}

/** the secret "NAME": read from the environment (env(name) -> text or undefined); missing or empty is a failure. */
export function secretFrom(name, env) {
  const value = env ? env(name) : undefined;
  if (typeof value !== 'string' || value === '') throw SecretMissing(`The secret "${name}" is not set. Set the environment variable ${name} where the program runs (never in the program itself).`);
  return new Secret(name, value);
}

/** key is "…": equal or not, in a time that depends only on the lengths, so timing tells nothing of how much matched. */
export function secretEquals(a, b) {
  const text = (v) => (v instanceof Secret ? v.reveal() : typeof v === 'string' ? v : null);
  const x = text(a), y = text(b);
  if (x === null || y === null) return false;
  const enc = new TextEncoder(), p = enc.encode(x), q = enc.encode(y);
  let diff = p.length ^ q.length;
  for (let i = 0; i < Math.max(p.length, q.length); i++) diff |= (p[i] ?? 0) ^ (q[i] ?? 0);
  return diff === 0;
}

/** The header a call sends a secret in: Authorization: Bearer <key>, or the header named (using key in header "X-Api-Key"). */
export function secretHeader(secret, header, method, url) {
  const value = secret.reveal();
  if (/[\r\n\0]/.test(value)) throw CallFailed(`${method} ${url} was not called: the secret "${secret.name}" has a line break in it, so it can't be sent in a header.`);
  return header ? { [header]: value } : { Authorization: `Bearer ${value}` };
}

/** A call that sent a secret and was answered with a redirect: not followed, so the secret only goes where the program says. */
export function secretRedirected(method, url, status) {
  return CallFailed(`${method} ${url} answered ${status}, a redirect. A call that sends a secret is not redirected, so the secret only goes to the address the program names: call the new address instead.`);
}

/** An answer's text with every copy of the secret taken out, for messages that quote what a service said. */
export function withoutSecret(text, secret) {
  return secret ? String(text).split(secret.reveal()).join(`[secret ${secret.name}]`) : text;
}

/** An error Python itself raises (TypeError, KeyError, ...), with Python's own message. */
export class PyErr extends Error {
  constructor(pyType, message, args) { super(message); this.pyType = pyType; this.args = args ?? [message]; }
}
export const TypeErr = (m) => new PyErr('TypeError', m);

/** explain(error) in thunder_runtime.py: the error as a sentence. */
export function explain(e) {
  if (e.thunder) return e.message;
  const t = e.pyType;
  if (t === 'ZeroDivisionError' || t === 'DivisionByZero') return 'You divided by zero.';
  if (t === 'InvalidOperation') return 'This calculation has no answer (for example, zero divided by zero).';
  if (t === 'KeyError') return `There is no entry for ${show(e.args[0] ?? null)}.`;
  if ((t === 'TypeError' || t === 'AttributeError') && e.message.includes('NoneType')) return 'A value was nothing where a value was needed.';
  if (t === 'TypeError') return `Values of different kinds were mixed (${e.message}).`;
  if (t === 'RecursionError') return 'A function called itself too deeply (more than 997 calls inside each other), so it was stopped. Check that it has a step that answers without calling itself and that each call comes closer to it, or use a loop (Repeat, For each) for a long count.';
  return `${t}: ${e.message}`;
}

/** _code(error) in thunder_runtime.py. */
export function codeOf(e) {
  if (e.thunder) return e.code;
  const t = e.pyType;
  if (t === 'ZeroDivisionError' || t === 'DivisionByZero') return 'TC501';
  if ((t === 'TypeError' || t === 'AttributeError') && e.message.includes('NoneType')) return 'TC502';
  if (t === 'KeyError') return 'TC503';
  if (t === 'TypeError') return 'TC506';
  if (t === 'RecursionError') return 'TC512';
  return 'TC508';
}

/** A JS error that is not a Thunder or Python error (a bug in the engine, or the JS stack running out). */
export function asPyErr(e) {
  if (e instanceof ThunderErr || e instanceof PyErr) return e;
  if (e instanceof RangeError && e.message.includes('call stack')) return new PyErr('RecursionError', 'maximum recursion depth exceeded');
  throw e;
}

// ── Exact decimals: Python's Decimal with its default context (28 digits, half-even when a result is too long) ──

const PREC = 28;
const TEN = 10n;
const pow10 = (n) => TEN ** BigInt(n);
const ndigits = (c) => (c === 0n ? 1 : c.toString().length);

export class Dec {
  constructor(s, c, e) { this.s = s; this.c = c; this.e = e; } // sign (0 or 1), coefficient >= 0, exponent
  static of(x) { return x instanceof Dec ? x : typeof x === 'bigint' ? Dec.int(x) : typeof x === 'boolean' ? Dec.int(x ? 1n : 0n) : x; }
  static int(n) { return new Dec(n < 0n ? 1 : 0, n < 0n ? -n : n, 0); }
  /** Decimal("text"): exact. Returns null when the text is not a number. */
  static parse(text) {
    const m = String(text).trim().replace(/_/g, '').match(/^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/);
    if (!m || (!m[2] && !m[3])) return null;
    const frac = m[3] ?? '';
    return new Dec(m[1] === '-' ? 1 : 0, BigInt((m[2] || '') + frac || '0'), (m[4] ? Number(m[4]) : 0) - frac.length);
  }
  isZero() { return this.c === 0n; }
  /** _fix: round to 28 significant digits, half to even. */
  fix() {
    const d = ndigits(this.c) - PREC;
    if (d <= 0) return this;
    const p = pow10(d);
    let q = this.c / p;
    const r = this.c % p, half = 5n * pow10(d - 1);
    if (r > half || (r === half && q % 2n === 1n)) q += 1n;
    let e = this.e + d;
    if (ndigits(q) > PREC) { q /= TEN; e += 1; }
    return new Dec(this.s, q, e);
  }
  signed() { return this.s ? -this.c : this.c; }
  static add(a, b) {
    if (a.inf || b.inf) { if (a.inf && b.inf && a.s !== b.s) throw new PyErr('InvalidOperation', 'infinity minus infinity has no answer'); return a.inf ? a : b; }
    const e = Math.min(a.e, b.e);
    const x = a.signed() * pow10(a.e - e), y = b.signed() * pow10(b.e - e);
    const sum = x + y;
    let s;
    if (sum === 0n) s = a.s === 1 && b.s === 1 && a.c === 0n && b.c === 0n ? 1 : (a.c === 0n && b.c === 0n ? Math.min(a.s, b.s) : 0);
    else s = sum < 0n ? 1 : 0;
    return new Dec(s, sum < 0n ? -sum : sum, e).fix();
  }
  negated() { if (this.inf) return new Infinite(this.s ? 0 : 1); return new Dec(this.s ? 0 : 1, this.c, this.e); }
  static sub(a, b) { return Dec.add(a, b.negated()); }
  static mul(a, b) { if (a.inf || b.inf) { if ((!a.inf && a.c === 0n) || (!b.inf && b.c === 0n)) throw new PyErr('InvalidOperation', 'zero times infinity has no answer'); return new Infinite(a.s ^ b.s); } return new Dec(a.s ^ b.s, a.c * b.c, a.e + b.e).fix(); }
  /** Python's Decimal division: exact when it can be, else 28 digits. */
  static div(a, b) {
    const s = a.s ^ b.s;
    if (a.inf) { if (b.inf) throw new PyErr('InvalidOperation', 'infinity divided by infinity has no answer'); return new Infinite(s); }
    if (b.inf) return new Dec(s, 0n, 0);
    if (a.c === 0n) return new Dec(s, 0n, a.e - b.e).fix();
    const shift = ndigits(b.c) - ndigits(a.c) + PREC + 1;
    let exp = a.e - b.e - shift;
    let coeff, rem;
    if (shift >= 0) { const n = a.c * pow10(shift); coeff = n / b.c; rem = n % b.c; }
    else { const d = b.c * pow10(-shift); coeff = a.c / d; rem = a.c % d; }
    if (rem !== 0n) { if (coeff % 5n === 0n) coeff += 1n; }
    else { const ideal = a.e - b.e; while (exp < ideal && coeff % TEN === 0n) { coeff /= TEN; exp += 1; } }
    return new Dec(s, coeff, exp).fix();
  }
  /** Decimal % Decimal: the remainder with the sign of the dividend. */
  static rem(a, b) {
    if (a.inf) throw new PyErr('InvalidOperation', 'infinity has no remainder');
    if (b.inf) return a;
    const e = Math.min(a.e, b.e);
    const x = a.c * pow10(a.e - e), y = b.c * pow10(b.e - e);
    return new Dec(a.s, x % y, e).fix();
  }
  neg() { if (this.inf) return this.negated(); return (this.c === 0n ? new Dec(0, 0n, this.e) : this.negated()).fix(); }
  abs() { if (this.inf) return new Infinite(0); return new Dec(0, this.c, this.e).fix(); }
  static cmp(a, b) {
    if (a.inf || b.inf) { const of = (x) => (x.inf ? (x.s ? -1 : 1) : 0); return Math.sign(of(a) - of(b)); }
    const e = Math.min(a.e, b.e);
    const x = a.signed() * pow10(a.e - e), y = b.signed() * pow10(b.e - e);
    return x < y ? -1 : x > y ? 1 : 0;
  }
  /** quantize to exponent `e` rounding half away from zero. */
  quantizeHalfUp(e) {
    if (this.inf) throw KindMismatch('Infinity can\'t be rounded.');
    if (e <= this.e) return new Dec(this.s, this.c * pow10(this.e - e), e);
    const p = pow10(e - this.e);
    let q = this.c / p;
    if ((this.c % p) * 2n >= p) q += 1n;
    return new Dec(this.s, q, e);
  }
  isIntegral() { if (this.inf) return false; if (this.e >= 0) return true; return this.c % pow10(-this.e) === 0n; }
  /** int(d): toward zero. */
  toBigInt() { const v = this.e >= 0 ? this.c * pow10(this.e) : this.c / pow10(-this.e); return this.s ? -v : v; }
  /** str(Decimal): Python's to-scientific-string. */
  toString() {
    if (this.inf) return this.s ? '-infinity' : 'infinity';
    const digits = this.c.toString();
    const left = this.e + digits.length;
    const dot = this.e <= 0 && left > -6 ? left : 1;
    let ip, fp;
    if (dot <= 0) { ip = '0'; fp = `.${'0'.repeat(-dot)}${digits}`; }
    else if (dot >= digits.length) { ip = digits + '0'.repeat(dot - digits.length); fp = ''; }
    else { ip = digits.slice(0, dot); fp = `.${digits.slice(dot)}`; }
    const ex = left === dot ? '' : `E${left - dot >= 0 ? '+' : ''}${left - dot}`;
    return `${this.s ? '-' : ''}${ip}${fp}${ex}`;
  }
  /** format(d, "f") or format(d, ",.Nf"). */
  toFixed(places = null, group = false) {
    if (this.inf) return this.toString();
    let d = this;
    if (places != null) d = d.roundHalfEven(-places);
    const digits = d.c.toString();
    const dot = (d.c === 0n && d.e > 0 ? 0 : d.e) + digits.length; // 0E+1 is 0
    let ip, fp;
    if (dot < 0) { ip = '0'; fp = '0'.repeat(-dot) + digits; }
    else if (dot > digits.length) { ip = digits + '0'.repeat(dot - digits.length); fp = ''; }
    else { ip = digits.slice(0, dot) || '0'; fp = digits.slice(dot); }
    if (group) ip = ip.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return `${d.s ? '-' : ''}${ip}${fp ? `.${fp}` : ''}`;
  }
  roundHalfEven(e) {
    if (e <= this.e) return new Dec(this.s, this.c * pow10(this.e - e), e);
    const p = pow10(e - this.e);
    let q = this.c / p;
    const r = this.c % p;
    if (r * 2n > p || (r * 2n === p && q % 2n === 1n)) q += 1n;
    return new Dec(this.s, q, e);
  }
  /** A key equal for equal numbers (1 and 1.0 and 1.00 are the same map key, as in Python). */
  key() {
    if (this.inf) return this.s ? '-inf' : 'inf';
    if (this.c === 0n) return '0';
    let c = this.c, e = this.e;
    while (c % TEN === 0n) { c /= TEN; e += 1; }
    return `${this.s ? '-' : ''}${c}e${e}`;
  }
}

/** Larger than every number (or, negative, smaller): "infinity". */
class Infinite extends Dec { constructor(s) { super(s, 1n, 0); this.inf = true; } fix() { return this; } }
export const infinity = () => new Infinite(0);

// ── Money ──────────────────────────────────────────────────────────────────────────────────────────────────────

export class Money {
  constructor(amount) { this.amount = amount; }
  static of(x) {
    if (x instanceof Money) return x;
    if (typeof x === 'string') {
      const d = Dec.parse(x.replace(/,/g, '').replace(/\$/g, '').trim());
      if (!d) throw new PyErr('InvalidOperation', "[<class 'decimal.ConversionSyntax'>]");
      return new Money(d);
    }
    return new Money(toDec(x));
  }
  toString() {
    const a = this.amount;
    const places = a.e < 0 ? Math.max(2, -a.e) : 2;
    return `${a.s && a.c !== 0n ? '-$' : '$'}${a.abs().toFixed(places, true)}`;
  }
}

/** Money._other: the amount of the other side, or a clear error. */
function moneyOther(other, verb) {
  if (other instanceof Money) return other.amount;
  if (isNumber(other) && numCmp(other, 0n) === 0) return Dec.int(0n);
  throw KindMismatch(`I can't ${verb} money and ${describe(other)}. Write the number as money, for example $5.`);
}

// ── Other kinds ────────────────────────────────────────────────────────────────────────────────────────────────

export class PyDate {
  constructor(y, m, d) { this.y = y; this.m = m; this.d = d; }
  iso() { return `${String(this.y).padStart(4, '0')}-${String(this.m).padStart(2, '0')}-${String(this.d).padStart(2, '0')}`; }
  num() { return this.y * 10000 + this.m * 100 + this.d; }
  static today() { const t = new Date(); return new PyDate(t.getFullYear(), t.getMonth() + 1, t.getDate()); }
  /** date.fromisoformat for YYYY-MM-DD (and YYYYMMDD); null when it is not a date. */
  static parse(text) {
    const m = String(text).match(/^(\d{4})-?(\d{2})-?(\d{2})$/);
    if (!m) return null;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const days = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (y < 1 || mo < 1 || mo > 12 || d < 1 || d > days[mo - 1]) return null;
    return new PyDate(y, mo, d);
  }
}

export class Tuple { constructor(items) { this.items = items; } }

/**
 * A queue: items in a row that is quick at both ends (Python's collections.deque). The items sit in a ring: a block
 * of slots (a power of two of them), with `head` the slot of the first item, so the item at index i is in slot
 * (head + i) mod slots. Adding or taking at either end moves no other item. The block is doubled when it is full and
 * halved when three quarters of it are empty: only then are the items moved (each once, counted in work.moves), which
 * is fewer than two moves for each add or take however many there are.
 */
export class Queue {
  constructor() { this.buf = new Array(8).fill(undefined); this.head = 0; this.size = 0; }
  static of(items) { const q = new Queue(); for (const x of items) q.addLast(x); return q; }
  at(i) { return this.buf[(this.head + i) & (this.buf.length - 1)]; }
  resize(slots) {
    const b = new Array(slots).fill(undefined);
    for (let i = 0; i < this.size; i++) b[i] = this.at(i);
    work.moves += this.size;
    this.buf = b; this.head = 0;
  }
  addLast(x) { if (this.size === this.buf.length) this.resize(this.size * 2); this.buf[(this.head + this.size) & (this.buf.length - 1)] = x; this.size++; }
  addFirst(x) { if (this.size === this.buf.length) this.resize(this.size * 2); this.head = (this.head - 1) & (this.buf.length - 1); this.buf[this.head] = x; this.size++; }
  takeFirst() { const x = this.buf[this.head]; this.buf[this.head] = undefined; this.head = (this.head + 1) & (this.buf.length - 1); this.size--; this.fit(); return x; }
  takeLast() { const at = (this.head + this.size - 1) & (this.buf.length - 1), x = this.buf[at]; this.buf[at] = undefined; this.size--; this.fit(); return x; }
  fit() { if (this.buf.length > 8 && this.size * 4 <= this.buf.length) this.resize(this.buf.length / 2); }
  items() { const out = new Array(this.size); for (let i = 0; i < this.size; i++) out[i] = this.at(i); return out; }
}

export const NOT_GIVEN = Object.freeze({ notGiven: true });
/** A name's value, or the error for a name no line has set yet (undefined in compiled TypeScript). */
export function wasSet(v, py) { if (v === undefined || v === NOT_GIVEN) throw UnsetName(py); return v; }

/** A list used as a key is kept as it was then: changing the list later does not change the key. */
const keyCopy = (k) => (Array.isArray(k) ? k.map(keyCopy) : k);

/**
 * Whether two keys Python counts as one are one key in Thunder too. Yes/no is not a number, so `true` is not the key
 * `1` and `false` is not the key `0` (in Python they are), also inside a list used as a key.
 */
function alike(a, b) {
  if (typeof a === 'boolean' || typeof b === 'boolean') return typeof a === typeof b;
  const xs = Array.isArray(a) ? a : a instanceof Tuple ? a.items : null;
  if (!xs) return true;
  const ys = Array.isArray(b) ? b : b.items;
  return xs.every((x, i) => alike(x, ys[i]));
}

/** Yes and 1 (or no and 0) can't both be keys of one map or set: not every language Thunder runs on can keep them apart there. */
const keyClash = (d, kept, k) => KindMismatch(d instanceof PySet
  ? `This set already holds ${show(kept)}, so ${show(k)} can't be in it too. Keep yes/no and numbers in separate sets.`
  : `This map already has the key ${show(kept)}, so ${show(k)} can't be a key in it too. Keep yes/no and numbers in separate maps.`);

/** A Python dict: insertion order kept; 1 and 1.0 are one key. Yes/no is never the key 1 or 0 (see alike). */
export class PyDict {
  constructor() { this.m = new Map(); }
  static keyOf(k) {
    if (k === null) return 'N';
    if (typeof k === 'string') return `s${k}`;
    if (typeof k === 'boolean' || typeof k === 'bigint' || k instanceof Dec) return `n${Dec.of(k).key()}`;
    if (k instanceof Money) return `m${k.amount.key()}`;
    if (k instanceof PyDate) return `d${k.iso()}`;
    // (Each part with its length in front: ["a,sb"] and ["a", "b"] are two keys.)
    if (k instanceof Tuple || Array.isArray(k)) return `t(${(Array.isArray(k) ? k : k.items).map((x) => { const p = PyDict.keyOf(x); return `${p.length}:${p}`; }).join('')})`;
    if (k === NOT_GIVEN) return 'G';
    if (k instanceof FuncVal) throw KindMismatch("A function can't be a key, or be in a set.");
    throw TypeErr(`unhashable type: '${typeName(k)}'`);
  }
  /** The entry for k: the one Python finds, unless one key is yes/no and the other a number (alike). */
  entry(k) { const e = this.m.get(PyDict.keyOf(k)); return e && alike(e[0], k) ? e : undefined; }
  has(k) { return this.entry(k) !== undefined; }
  get(k) { const e = this.entry(k); return e ? e[1] : undefined; }
  set(k, v) {
    const id = PyDict.keyOf(k), e = this.m.get(id);
    if (!e) this.m.set(id, [keyCopy(k), v]);
    else if (alike(e[0], k)) e[1] = v;
    else throw keyClash(this, e[0], k);
  }
  delete(k) { if (this.entry(k)) this.m.delete(PyDict.keyOf(k)); }
  get size() { return this.m.size; }
  keys() { return [...this.m.values()].map((e) => e[0]); }
  values() { return [...this.m.values()].map((e) => e[1]); }
  items() { return [...this.m.values()].map((e) => new Tuple([e[0], e[1]])); }
}

/** A set: a map whose keys are its items (each once, in the order they were added). */
export class PySet extends PyDict {}

/** A record (a Python dataclass): its kind, and its field values in declaration order. */
export class RecordVal {
  constructor(cls) { this.cls = cls; this.f = new Map(); }
}

/** A function kept as a value (the function double): what it uses of the functions around it, and how to run it. */
export class FuncVal {
  constructor(id, text, n, caps, run) { this.id = id; this.text = text; this.n = n; this.caps = caps; this.run = run; }
}
export const makeFunction = (id, text, n, caps, run) => new FuncVal(id, text, n, caps, run);
const sameFunc = (a, b) => a.id === b.id && a.caps.every((x, i) => sameOne(x, b.caps[i]));
/** Validate a function value and supply its captured arguments before dispatch. */
export function functionArgs(f, xs) {
  if (!(f instanceof FuncVal)) throw KindMismatch(`This needs a function to call, but it is ${describe(f)}.`);
  if (xs.length !== f.n) throw KindMismatch(`"${f.text}" receives ${f.n} value${f.n === 1 ? '' : 's'}, but ${xs.length} ${xs.length === 1 ? 'was' : 'were'} given.`);
  return [...f.caps, ...xs];
}
export function callFunction(f, xs) {
  const args = functionArgs(f, xs);
  return f.run(args) ?? null;
}

// ── Kinds ──────────────────────────────────────────────────────────────────────────────────────────────────────

export const isInt = (x) => typeof x === 'bigint';
export const isNumber = (x) => typeof x === 'bigint' || x instanceof Dec; // _is_number: never yes/no
const isIntLike = (x) => typeof x === 'bigint' || typeof x === 'boolean';
const isNumLike = (x) => isIntLike(x) || x instanceof Dec; // what Python arithmetic accepts as a number (bool is an int)
const asBig = (x) => (typeof x === 'boolean' ? (x ? 1n : 0n) : x);
const numCmp = (a, b) => (isIntLike(a) && isIntLike(b) ? (asBig(a) < asBig(b) ? -1 : asBig(a) > asBig(b) ? 1 : 0) : Dec.cmp(Dec.of(a), Dec.of(b)));

/** Python's type name, as its error messages print it. */
export function typeName(v) {
  if (v === null || v === undefined) return 'NoneType';
  if (typeof v === 'boolean') return 'bool';
  if (typeof v === 'bigint') return 'int';
  if (typeof v === 'string') return 'str';
  if (v instanceof Dec) return 'decimal.Decimal';
  if (v instanceof Money) return 'Money';
  if (Array.isArray(v)) return 'list';
  if (v instanceof Tuple) return 'tuple';
  if (v instanceof Queue) return 'collections.deque';
  if (v instanceof PySet) return 'set';
  if (v instanceof PyDict) return 'dict';
  if (v instanceof PyDate) return 'datetime.date';
  if (v instanceof RecordVal) return v.cls.py;
  if (v === NOT_GIVEN) return '_NotGiven';
  if (v instanceof FuncVal || v?.isFunc) return 'function';
  return 'object';
}
const shortName = (v) => (v instanceof Dec ? 'Decimal' : v instanceof PyDate ? 'date' : typeName(v));

/** _describe(v) in thunder_runtime.py. */
export function describe(v) {
  if (v === null) return 'nothing';
  if (typeof v === 'boolean') return 'a yes/no value';
  if (typeof v === 'string') return `the text "${v}"`;
  if (isNumber(v)) return `the number ${show(v)}`;
  if (v instanceof Money) return v.toString();
  if (v instanceof FuncVal) return `the function ${v.text}`;
  if (v instanceof Queue) return 'a queue';
  return `a value (${shortName(v)})`;
}

/** A record's or a field's name as it was written: without the "_" added to keep clear of a word of the target language (type_, Decimal_). */
const writtenName = (py) => py.replace(/_/g, ' ').trim();

/** show(v): a value the way Thunder says it. */
export function show(v) {
  if (v === null || v === undefined) return 'nothing';
  if (v instanceof Secret) return v.toString();
  if (v === true) return 'yes';
  if (v === false) return 'no';
  if (v instanceof Dec) { const t = v.toFixed(), s = t.includes('.') ? t.replace(/0+$/, '').replace(/\.$/, '') : t; return s === '-0' ? '0' : s; } // zero has no sign
  if (Array.isArray(v)) return `[${v.map(show).join(', ')}]`;
  if (v instanceof Tuple) return `[${v.items.map(show).join(', ')}]`;
  if (v instanceof Queue) return `[${v.items().map(show).join(', ')}]`; // front first, as a list of the same items
  if (v instanceof PySet) return `{${v.keys().map(show).join(', ')}}`;
  if (v instanceof PyDict) return `{${[...v.m.values()].map(([k, x]) => `${show(k)}: ${show(x)}`).join(', ')}}`;
  if (v instanceof RecordVal) return `${v.cls.py.replace(/_+$/, '')}(${v.cls.fields.map((f) => `${writtenName(f.py)}: ${show(v.f.get(f.py))}`).join(', ')})`;
  if (v instanceof PyDate) return v.iso();
  if (v instanceof FuncVal) return `the function ${v.text}`;
  return pyStr(v);
}

/** Python's repr(v). */
export function pyRepr(v) {
  if (typeof v === 'string') {
    const q = v.includes("'") && !v.includes('"') ? '"' : "'";
    let out = '';
    for (const ch of v) {
      const cp = ch.codePointAt(0);
      if (ch === '\\') out += '\\\\';
      else if (ch === q) out += `\\${q}`;
      else if (ch === '\n') out += '\\n';
      else if (ch === '\r') out += '\\r';
      else if (ch === '\t') out += '\\t';
      else if (cp < 0x20 || cp === 0x7f) out += `\\x${cp.toString(16).padStart(2, '0')}`;
      else out += ch;
    }
    return q + out + q;
  }
  if (v === null) return 'None';
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  if (typeof v === 'bigint') return v.toString();
  if (v instanceof Dec) return `Decimal('${v.toString()}')`;
  if (v instanceof Money) return `Money('${v.amount.toFixed()}')`;
  if (Array.isArray(v)) return `[${v.map(pyRepr).join(', ')}]`;
  if (v instanceof Tuple) return v.items.length === 1 ? `(${pyRepr(v.items[0])},)` : `(${v.items.map(pyRepr).join(', ')})`;
  if (v instanceof Queue) return `deque([${v.items().map(pyRepr).join(', ')}])`;
  if (v instanceof PySet) return `{${v.keys().map(pyRepr).join(', ')}}`;
  if (v instanceof PyDict) return `{${[...v.m.values()].map(([k, x]) => `${pyRepr(k)}: ${pyRepr(x)}`).join(', ')}}`;
  if (v instanceof PyDate) return `datetime.date(${v.y}, ${v.m}, ${v.d})`;
  if (v instanceof RecordVal) return `${v.cls.py}(${v.cls.fields.map((f) => `${f.py}=${pyRepr(v.f.get(f.py))}`).join(', ')})`;
  if (v === NOT_GIVEN) return 'not given';
  return String(v);
}

/** Python's str(v). */
export function pyStr(v) {
  if (typeof v === 'string') return v;
  if (v instanceof Money) return v.toString();
  if (v instanceof PyDate) return v.iso();
  if (v instanceof Dec) return v.toString();
  return pyRepr(v);
}

/** Python's truth value (used only where the generated Python uses it: "where" conditions and Never rules). */
export function truthy(v) {
  if (v === null || v === false) return false;
  if (v === true) return true;
  if (typeof v === 'bigint') return v !== 0n;
  if (v instanceof Dec) return !v.isZero();
  if (typeof v === 'string') return v.length > 0;
  if (Array.isArray(v)) return v.length > 0;
  if (v instanceof Tuple) return v.items.length > 0;
  if (v instanceof PyDict || v instanceof Queue) return v.size > 0;
  return true;
}

/** yes_no(v): a condition needs a real yes/no value. */
export function yesNo(v) {
  if (typeof v === 'boolean') return v;
  throw KindMismatch(`This needs a yes/no value, but it is ${describe(v)}. Compare it instead, for example: is 0, is empty, is nothing.`);
}

/** _decimal(x) in thunder_runtime.py. */
export function toDec(x) {
  if (x instanceof Dec) return x;
  if (typeof x === 'boolean') throw KindMismatch('A yes/no value was used where a number was needed.');
  if (typeof x === 'bigint') return Dec.int(x);
  if (x === null) throw KindMismatch('A value was nothing where a number was needed.');
  throw KindMismatch(`${describe(x)} was used where a number was needed.`);
}

// ── Python operators ───────────────────────────────────────────────────────────────────────────────────────────

const strLen = (s) => { let n = 0; for (const _ of s) n++; return n; };

export function pyLen(v) {
  if (typeof v === 'string') return BigInt(strLen(v));
  if (Array.isArray(v)) return BigInt(v.length);
  if (v instanceof Tuple) return BigInt(v.items.length);
  if (v instanceof PyDict || v instanceof Queue) return BigInt(v.size);
  throw TypeErr(`object of type '${typeName(v)}' has no len()`);
}

/** Iterate a value the way Python's for loop does. */
export function pyIter(v) {
  if (Array.isArray(v)) return v;
  if (v instanceof Tuple) return v.items;
  if (typeof v === 'string') return Array.from(v);
  if (v instanceof PyDict) return v.keys();
  if (v instanceof Queue) return v.items();
  throw TypeErr(`'${typeName(v)}' object is not iterable`);
}
export const pyList = (v) => [...pyIter(v)];
// For each walks a copy taken when the loop starts: adding to or removing from the list inside the loop never
// changes which items the loop visits (same on the engine and every target).
export const eachOf = (v) => [...pyIter(v)];

export function add(a, b) {
  if (a instanceof Money) return new Money(Dec.add(a.amount, moneyOther(b, 'add')));
  if (b instanceof Money) return new Money(Dec.add(b.amount, moneyOther(a, 'add')));
  if (isIntLike(a) && isIntLike(b)) return asBig(a) + asBig(b);
  if (isNumLike(a) && isNumLike(b)) return Dec.add(Dec.of(a), Dec.of(b));
  if (typeof a === 'string') { if (typeof b === 'string') return a + b; throw TypeErr(`can only concatenate str (not "${typeName(b)}") to str`); }
  if (Array.isArray(a)) { if (Array.isArray(b)) return [...a, ...b]; throw TypeErr(`can only concatenate list (not "${typeName(b)}") to list`); }
  if (a instanceof Tuple) { if (b instanceof Tuple) return new Tuple([...a.items, ...b.items]); throw TypeErr(`can only concatenate tuple (not "${typeName(b)}") to tuple`); }
  throw TypeErr(`unsupported operand type(s) for +: '${typeName(a)}' and '${typeName(b)}'`);
}

export function sub(a, b) {
  if (a instanceof Money) return new Money(Dec.sub(a.amount, moneyOther(b, 'subtract')));
  if (b instanceof Money) return new Money(Dec.sub(moneyOther(a, 'subtract'), b.amount));
  if (isIntLike(a) && isIntLike(b)) return asBig(a) - asBig(b);
  if (isNumLike(a) && isNumLike(b)) return Dec.sub(Dec.of(a), Dec.of(b));
  throw TypeErr(`unsupported operand type(s) for -: '${typeName(a)}' and '${typeName(b)}'`);
}

const repeat = (seq, n) => { const k = Number(asBig(n)); if (typeof seq === 'string') return k > 0 ? seq.repeat(k) : ''; const out = []; for (let i = 0; i < k; i++) for (const x of seq) out.push(x); return out; };

export function mul(a, b) {
  if (a instanceof Money) { if (b instanceof Money) throw KindMismatch("Money can't be multiplied by money."); return new Money(Dec.mul(a.amount, toDec(b))); }
  if (b instanceof Money) return new Money(Dec.mul(b.amount, toDec(a)));
  if (isIntLike(a) && isIntLike(b)) return asBig(a) * asBig(b);
  if (isNumLike(a) && isNumLike(b)) return Dec.mul(Dec.of(a), Dec.of(b));
  const seq = (x) => typeof x === 'string' || Array.isArray(x);
  if (seq(a)) { if (isIntLike(b)) return repeat(a, b); throw TypeErr(`can't multiply sequence by non-int of type '${typeName(b)}'`); }
  if (seq(b)) { if (isIntLike(a)) return repeat(b, a); throw TypeErr(`can't multiply sequence by non-int of type '${typeName(a)}'`); }
  throw TypeErr(`unsupported operand type(s) for *: '${typeName(a)}' and '${typeName(b)}'`);
}

export function neg(a) {
  if (a instanceof Money) return new Money(a.amount.neg());
  if (isIntLike(a)) return -asBig(a);
  if (a instanceof Dec) return a.neg();
  throw TypeErr(`bad operand type for unary -: '${typeName(a)}'`);
}

/** Python's % on two whole numbers: the sign of the divisor. */
export function intMod(a, b) {
  const x = asBig(a), y = asBig(b);
  if (!isIntLike(a) || !isIntLike(b)) return pyModGeneric(a, b);
  if (y === 0n) throw new PyErr('ZeroDivisionError', 'integer modulo by zero');
  let r = x % y;
  if (r !== 0n && (r < 0n) !== (y < 0n)) r += y;
  return r;
}
function pyModGeneric(a, b) {
  if (isNumLike(a) && isNumLike(b)) return modulo(a, b);
  throw TypeErr(`unsupported operand type(s) for %: '${typeName(a)}' and '${typeName(b)}'`);
}

/**
 * a / b without the remainder (toward zero: 7 / 2 is 3, -7 / 2 is -3, as Java's int division) and a / b rounded
 * down (Python's //: -7 / 2 is -4). Both divide whole numbers only; dividing by zero stops as / does.
 */
function wholeParts(a, b, words) {
  for (const v of [a, b]) if (typeof v !== 'bigint') throw KindMismatch(`"${words}" divides whole numbers, but this is ${describe(v)}.`);
  if (b === 0n) throw DividedByZero('You divided by zero.');
}
export function intDiv(a, b) { wholeParts(a, b, 'without the remainder'); return a / b; }
/** The remainder of a / b, with the sign of a: -7 / 2 leaves -1. */
export function remainder(a, b) { wholeParts(a, b, 'with its remainder'); return a % b; }
export function floorDiv(a, b) { wholeParts(a, b, 'rounded down'); const q = a / b; return a % b !== 0n && (a < 0n) !== (b < 0n) ? q - 1n : q; }

/** divide(a, b) in thunder_runtime.py: always exact. */
export function divide(a, b) {
  if (a instanceof Money) {
    if (b instanceof Money) { if (b.amount.isZero()) throw DividedByZero('You divided by zero.'); return Dec.div(a.amount, b.amount); }
    const d = toDec(b);
    if (d.isZero()) throw DividedByZero('You divided by zero.');
    return new Money(Dec.div(a.amount, d));
  }
  if (b instanceof Money) throw KindMismatch("A plain number can't be divided by money.");
  const x = toDec(a), y = toDec(b);
  if (y.isZero()) throw DividedByZero('You divided by zero.');
  return Dec.div(x, y);
}

/** modulo(a, b) in thunder_runtime.py. */
export function modulo(a, b) {
  const money = a instanceof Money;
  const x = money ? a.amount : toDec(a);
  const y = b instanceof Money ? b.amount : toDec(b);
  if (y.isZero()) throw DividedByZero('You divided by zero.');
  if (typeof a === 'bigint' && typeof b === 'bigint') { const n = a % b; return n !== 0n && (n < 0n) !== (b < 0n) ? n + b : n; }
  if (x.inf) throw KindMismatch('Infinity has no remainder.');
  if (y.inf) return x.isZero() || x.s === y.s ? a : b;
  let r = Dec.rem(x, y);
  if (!r.isZero() && (r.s === 1) !== (y.s === 1 && !y.isZero())) r = Dec.add(r, y);
  if (money) return new Money(r);
  return r;
}

/** A number of decimal places: a whole number a program can work with. */
function placesOf(places) {
  const n = places instanceof Dec && places.isIntegral() ? places.toBigInt() : typeof places === 'boolean' ? asBig(places) : places;
  if (typeof n !== 'bigint' || n > 999999n || n < -999999n) throw KindMismatch(`"round" needs a whole number of places (at most 999999), but it is ${describe(places)}.`);
  return Number(n);
}
/** round_to(x, places). */
export function roundTo(x, places = 0n) {
  const p = placesOf(places);
  if (x instanceof Money) return new Money(x.amount.quantizeHalfUp(-p));
  if (typeof x === 'bigint') return p >= 0 ? x : toDec(x).quantizeHalfUp(-p).toBigInt(); // to -2 places: to hundreds
  const d = toDec(x).quantizeHalfUp(-p);
  return p === 0 ? d.toBigInt() : d;
}

/** The whole number below x, or above it: -2.5 is -3 rounded down and -2 rounded up. */
export function roundDown(x) { const n = wholeNear(x, 'down'); return numCmp(n, x) > 0 ? n - 1n : n; }
export function roundUp(x) { const n = wholeNear(x, 'up'); return numCmp(n, x) < 0 ? n + 1n : n; }
function wholeNear(x, way) { if (!isNumber(x)) throw KindMismatch(`Only a number can be rounded ${way}, but this is ${describe(x)}.`); return roundTo(x); }

/** Python ==, except that yes/no equals only yes/no (in Python, True == 1). */
export function eq(a, b) {
  if (a instanceof Secret || b instanceof Secret) return secretEquals(a, b);
  if (a === b && !(a instanceof Dec)) return true;
  if (a instanceof Money || b instanceof Money) {
    const [m, o] = a instanceof Money ? [a, b] : [b, a];
    if (o === null || typeof o === 'string' || typeof o === 'boolean') return false;
    return Dec.cmp(m.amount, moneyOther(o, 'compare')) === 0;
  }
  if (a === null || b === null) return false;
  if (typeof a === 'boolean' || typeof b === 'boolean') return false; // yes/no is not a number: true is not 1 (in Python it is)
  if (isNumLike(a) && isNumLike(b)) return numCmp(a, b) === 0;
  if (typeof a === 'string' || typeof b === 'string') return a === b;
  if (a instanceof FuncVal && b instanceof FuncVal) return sameFunc(a, b);
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => x === b[i] || eq(x, b[i]));
  if (a instanceof Tuple && b instanceof Tuple) return a.items.length === b.items.length && a.items.every((x, i) => eq(x, b.items[i]));
  if (a instanceof Queue && b instanceof Queue) { if (a.size !== b.size) return false; for (let i = 0; i < a.size; i++) { const x = a.at(i), y = b.at(i); if (x !== y && !eq(x, y)) return false; } return true; }
  if (a instanceof PyDict && b instanceof PyDict) return a instanceof PySet === b instanceof PySet && a.size === b.size && [...a.m.entries()].every(([k, [key, v]]) => b.m.has(k) && alike(key, b.m.get(k)[0]) && eq(v, b.m.get(k)[1]));
  if (a instanceof RecordVal && b instanceof RecordVal) return a.cls === b.cls && a.cls.fields.every((f) => eq(a.f.get(f.py), b.f.get(f.py)));
  if (a instanceof PyDate && b instanceof PyDate) return a.num() === b.num();
  return false;
}

const FLIP = { __proto__: null, '<': '>', '>': '<', '<=': '>=', '>=': '<=' };
const holds = (op, c) => (op === '<' ? c < 0 : op === '>' ? c > 0 : op === '<=' ? c <= 0 : c >= 0);

/**
 * Work that can be counted, so a test can check what an operation costs and not only what it answers:
 *   asked     ordering comparisons a program's own lines ask for (x is below y, between, positive)
 *   compares  ordering comparisons made inside a list operation (heap order, the binary search, the smallest of,
 *             the smallest taken from); one for two values, however long the groups being compared are
 *   checks    items looked at by "the count of … in" and "the count of each item in"
 *   moves     items moved to another place to make or close a gap: taking or inserting in a list moves every item
 *             after that place; a queue moves its items only when its block of slots is doubled or halved
 * Nothing reads these numbers while a program runs.
 */
export const work = { asked: 0, compares: 0, checks: 0, moves: 0 };
/** One comparison of a list operation, counted. */
const ordered = (op, a, b) => { work.compares++; return cmp(op, a, b); };
const less = (a, b) => ordered('<', a, b);

/** Python <, >, <=, >= (and == / != through eq), as a line of the program asks it. */
export function compare(op, a, b) {
  if (op !== '==' && op !== '!=') work.asked++;
  return cmp(op, a, b);
}
function cmp(op, a, b) {
  if (op === '==') return eq(a, b);
  if (op === '!=') return !eq(a, b);
  if (a instanceof Money || b instanceof Money) {
    const [m, o, o2] = a instanceof Money ? [a, b, op] : [b, a, FLIP[op]];
    if (o === null) throw TypeErr(`'${o2}' not supported between instances of 'decimal.Decimal' and 'NoneType'`);
    return holds(o2, Dec.cmp(m.amount, moneyOther(o, 'compare')));
  }
  const c = order(a, b);
  if (c === null) throw TypeErr(`'${op}' not supported between instances of '${typeName(a)}' and '${typeName(b)}'`);
  return holds(op, c);
}

/** -1, 0, 1, or null when Python cannot order the two. */
function order(a, b) {
  if (isNumLike(a) && isNumLike(b)) return numCmp(a, b);
  if (typeof a === 'string' && typeof b === 'string') return cmpStr(a, b);
  if (a instanceof PyDate && b instanceof PyDate) return Math.sign(a.num() - b.num());
  const seqA = Array.isArray(a) ? a : a instanceof Tuple ? a.items : null;
  const seqB = Array.isArray(b) ? b : b instanceof Tuple ? b.items : null;
  if (seqA && seqB && Array.isArray(a) === Array.isArray(b)) {
    for (let i = 0; i < Math.min(seqA.length, seqB.length); i++) {
      if (eq(seqA[i], seqB[i])) continue;
      return cmp('<', seqA[i], seqB[i]) ? -1 : 1;
    }
    return Math.sign(seqA.length - seqB.length);
  }
  return null;
}
function cmpStr(a, b) {
  const x = Array.from(a), y = Array.from(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) { const d = x[i].codePointAt(0) - y[i].codePointAt(0); if (d) return Math.sign(d); }
  return Math.sign(x.length - y.length);
}

/** Python's `item in container`. */
export function contains(container, item) {
  if (typeof container === 'string') {
    if (typeof item !== 'string') throw TypeErr(`'in <string>' requires string as left operand, not ${typeName(item)}`);
    return container.includes(item);
  }
  if (container instanceof PyDict) return container.has(item);
  if (Array.isArray(container)) return container.some((x) => x === item || eq(x, item));
  if (container instanceof Tuple) return container.items.some((x) => eq(x, item));
  if (container instanceof Queue) { for (let i = 0; i < container.size; i++) { const x = container.at(i); if (x === item || eq(x, item)) return true; } return false; }
  throw TypeErr(`argument of type '${typeName(container)}' is not iterable`);
}

/** Python's list.sort / sorted: stable, using < only. */
export function pySort(items, key, reverse) {
  const keyed = items.map((v, i) => ({ v, k: key ? key(v) : v, i }));
  keyed.sort((x, y) => {
    if (cmp('<', reverse ? y.k : x.k, reverse ? x.k : y.k)) return -1;
    if (cmp('<', reverse ? x.k : y.k, reverse ? y.k : x.k)) return 1;
    return x.i - y.i;
  });
  return keyed.map((x) => x.v);
}

// ── Attribute-style Python calls the generated code makes on values ────────────────────────────────────────────

export function attrErr(v, name) { return new PyErr('AttributeError', `'${typeName(v)}' object has no attribute '${name}'`); }
export function strMethod(v, name) { if (typeof v !== 'string') throw attrErr(v, name); return v; }

const SPLITLINES = /\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/;
export function splitLines(s) {
  const out = [];
  let rest = s;
  while (rest.length) {
    const m = rest.match(SPLITLINES);
    if (!m) { out.push(rest); break; }
    out.push(rest.slice(0, m.index));
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}
// What Python's str.split and strip take as space: JavaScript's \s without the byte order mark, and a few more.
const PY_SPACE = '[^\\S\\ufeff]|[\\x1c-\\x1f\\x85]';
const PY_SPLIT = new RegExp(`(?:${PY_SPACE})+`, 'u'), PY_STRIP = new RegExp(`^(?:${PY_SPACE})+|(?:${PY_SPACE})+$`, 'gu');
export const pySplit = (s) => s.split(PY_SPLIT).filter((x) => x !== '');
export const pyStrip = (s) => s.replace(PY_STRIP, '');

// ── JSON, the way Python's json module reads and writes it ─────────────────────────────────────────────────────

class JsonError extends Error { constructor(msg, pos) { super(msg); this.pos = pos; } }

export function jsonParse(text) {
  const s = text, n = s.length;
  const ws = (i) => { while (i < n && ' \t\n\r'.includes(s[i])) i++; return i; };
  const NUM = /-?(?:0|[1-9]\d*)(\.\d+)?([eE][-+]?\d+)?/y;
  function str(begin) {
    let i = begin + 1, out = '';
    for (;;) {
      if (i >= n) throw new JsonError('Unterminated string starting at', begin);
      const ch = s[i];
      if (ch === '"') return [out, i + 1];
      if (ch.charCodeAt(0) < 0x20) throw new JsonError('Invalid control character at', i);
      if (ch !== '\\') { out += ch; i++; continue; }
      if (i + 1 >= n) throw new JsonError('Unterminated string starting at', begin);
      const esc = s[i + 1];
      const simple = { __proto__: null, '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }[esc];
      if (simple !== undefined) { out += simple; i += 2; continue; }
      if (esc !== 'u') throw new JsonError('Invalid \\escape', i);
      const hex = s.slice(i + 2, i + 6);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new JsonError('Invalid \\uXXXX escape', i + 1);
      let cp = parseInt(hex, 16);
      i += 6;
      if (cp >= 0xd800 && cp <= 0xdbff && s[i] === '\\' && s[i + 1] === 'u' && /^[0-9a-fA-F]{4}$/.test(s.slice(i + 2, i + 6))) {
        const lo = parseInt(s.slice(i + 2, i + 6), 16);
        if (lo >= 0xdc00 && lo <= 0xdfff) { cp = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00); i += 6; }
      }
      out += String.fromCodePoint(cp);
    }
  }
  function value(i) {
    if (i >= n) throw new JsonError('Expecting value', i);
    const ch = s[i];
    if (ch === '"') return str(i);
    if (ch === '{') return obj(i + 1);
    if (ch === '[') return arr(i + 1);
    if (s.startsWith('null', i)) return [null, i + 4];
    if (s.startsWith('true', i)) return [true, i + 4];
    if (s.startsWith('false', i)) return [false, i + 5];
    NUM.lastIndex = i;
    const m = NUM.exec(s);
    if (m) {
      if (m[1] || m[2]) {
        const d = Dec.parse(m[0]);
        // Past this, writing the number out could take all the memory there is.
        if (Math.abs(d.e) > 999999 || Math.abs(d.e + ndigits(d.c) - 1) > 999999) throw ConversionFailed('This is not JSON: a number is too large.');
        return [d, i + m[0].length];
      }
      return [BigInt(m[0]), i + m[0].length];
    }
    throw new JsonError('Expecting value', i);
  }
  function obj(i) {
    const d = new PyDict();
    i = ws(i);
    if (s[i] === '}') return [d, i + 1];
    for (;;) {
      if (i >= n || s[i] !== '"') throw new JsonError('Expecting property name enclosed in double quotes', i);
      let k; [k, i] = str(i);
      i = ws(i);
      if (i >= n || s[i] !== ':') throw new JsonError("Expecting ':' delimiter", i);
      i = ws(i + 1);
      let v; [v, i] = value(i);
      d.set(k, v);
      i = ws(i);
      if (i < n && s[i] === '}') return [d, i + 1];
      if (i >= n || s[i] !== ',') throw new JsonError("Expecting ',' delimiter", i);
      const comma = i;
      i = ws(i + 1);
      if (s[i] === '}') throw new JsonError('Illegal trailing comma before end of object', comma);
    }
  }
  function arr(i) {
    const out = [];
    i = ws(i);
    if (s[i] === ']') return [out, i + 1];
    for (;;) {
      let v; [v, i] = value(i);
      out.push(v);
      i = ws(i);
      if (i < n && s[i] === ']') return [out, i + 1];
      if (i >= n || s[i] !== ',') throw new JsonError("Expecting ',' delimiter", i);
      const comma = i;
      i = ws(i + 1);
      if (s[i] === ']') throw new JsonError('Illegal trailing comma before end of array', comma);
    }
  }
  try {
    let [v, end] = value(ws(0));
    end = ws(end);
    if (end !== n) throw new JsonError('Extra data', end);
    return v;
  } catch (e) {
    if (!(e instanceof JsonError)) throw e;
    const before = s.slice(0, e.pos);
    const line = (before.match(/\n/g) || []).length + 1;
    const col = e.pos - before.lastIndexOf('\n');
    throw ConversionFailed(`This is not JSON: ${e.message} (line ${line}, column ${col}).`);
  }
}

/** JSON data whose text any target can show: half of a surrogate pair (\ud83d alone) becomes \ufffd. */
function wholeText(v) {
  if (typeof v === 'string') return v.replace(/[\ud800-\udfff]/gu, '\ufffd');
  if (Array.isArray(v)) return v.map(wholeText);
  if (v instanceof PyDict) { const out = new PyDict(); for (const [k, x] of v.m.values()) out.set(wholeText(k), wholeText(x)); return out; }
  return v;
}

function jsonReady(v) {
  if (v === null || typeof v === 'boolean' || typeof v === 'string' || typeof v === 'bigint' || v instanceof Dec) return v;
  if (v instanceof Money) throw KindMismatch("Money has no JSON form of its own: use its amount, for example price's amount.");
  if (Array.isArray(v)) return v.map(jsonReady);
  if (v instanceof Tuple) return v.items.map(jsonReady);
  if (v instanceof PySet) return v.keys().map(jsonReady);
  if (v instanceof PyDict) {
    const out = new PyDict();
    for (const [k, x] of v.m.values()) { if (typeof k !== 'string') throw KindMismatch(`A JSON object's keys are text, but one is ${describe(k)}.`); out.set(k, jsonReady(x)); }
    return out;
  }
  if (v instanceof RecordVal) { const out = new PyDict(); for (const f of v.cls.fields) out.set(f.py, jsonReady(v.f.get(f.py))); return out; }
  throw KindMismatch(`${describe(v)} has no JSON form.`);
}

const jsonStr = (s) => `"${Array.from(s).map((ch) => {
  const cp = ch.codePointAt(0);
  if (ch === '"') return '\\"';
  if (ch === '\\') return '\\\\';
  if (ch === '\n') return '\\n';
  if (ch === '\r') return '\\r';
  if (ch === '\t') return '\\t';
  if (ch === '\b') return '\\b';
  if (ch === '\f') return '\\f';
  if (cp >= 0x20 && cp <= 0x7e) return ch;
  if (cp > 0xffff) { const v = cp - 0x10000; return `\\u${(0xd800 + (v >> 10)).toString(16)}\\u${(0xdc00 + (v & 0x3ff)).toString(16)}`; }
  return `\\u${cp.toString(16).padStart(4, '0')}`;
}).join('')}"`;

export function jsonText(v) {
  const w = (x) => {
    if (x === null) return 'null';
    if (x === true) return 'true';
    if (x === false) return 'false';
    if (typeof x === 'bigint') return x.toString();
    if (x instanceof Dec) { const t = x.toString(); return x.isIntegral() && t.includes('E') ? x.toFixed() : t; }
    if (typeof x === 'string') return jsonStr(x);
    if (Array.isArray(x)) return `[${x.map(w).join(', ')}]`;
    return `{${[...x.m.values()].map(([k, y]) => `${jsonStr(k)}: ${w(y)}`).join(', ')}}`;
  };
  return w(jsonReady(v));
}

// ── Helpers the generated code calls (moved from the engine so the engine and compiled TypeScript share them) ────

export const MAX_FRAMES = 997; // as deep as the generated Python goes (recursion limit 1000, less its own frames)

export function rangeInt(v) {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'boolean') return v ? 1n : 0n;
  throw TypeErr(`'${v instanceof Dec ? 'decimal.Decimal' : v === null ? 'NoneType' : v instanceof Money ? 'Money' : typeof v === 'string' ? 'str' : 'object'}' object cannot be interpreted as an integer`);
}

export function unpack2(el) {
  const items = Array.isArray(el) ? el : el instanceof Tuple ? el.items : typeof el === 'string' ? Array.from(el) : el instanceof PyDict ? el.keys() : null;
  if (!items) throw TypeErr(`cannot unpack non-iterable ${el === null ? 'NoneType' : isInt(el) ? 'int' : el instanceof Dec ? 'decimal.Decimal' : typeof el === 'boolean' ? 'bool' : 'object'} object`);
  if (items.length < 2) throw new PyErr('ValueError', `not enough values to unpack (expected 2, got ${items.length})`);
  if (items.length > 2) throw new PyErr('ValueError', `too many values to unpack (expected 2, got ${items.length})`);
  return items;
}

export function mapItems(m) { if (!(m instanceof PyDict) || m instanceof PySet) throw attrErr(m, 'items'); return m.items(); }
export function pairsOf(c) { return c instanceof PyDict && !(c instanceof PySet) ? c.items() : pyList(c); }

export function itemAt(items, position, dflt) {
  if (typeof position !== 'bigint') throw KindMismatch(`A position in a list is a whole number, not ${describe(position)}.`);
  if (items instanceof Queue) {
    if (position >= 1n && position <= BigInt(items.size)) return items.at(Number(position) - 1);
    if (dflt !== undefined) return dflt;
    throw MissingValue(`There is no item ${position}: the queue has ${items.size} item${items.size === 1 ? '' : 's'}.`);
  }
  const list = Array.isArray(items) ? items : items instanceof Tuple ? items.items : null;
  if (!list) throw TypeErr(`object of type '${items === null ? 'NoneType' : 'object'}' has no len()`);
  if (position >= 1n && position <= BigInt(list.length)) return list[Number(position) - 1];
  if (dflt !== undefined) return dflt;
  throw MissingValue(`There is no item ${position}: the list has ${list.length} item${list.length === 1 ? '' : 's'}.`);
}
/** xs at index i: i counted from 0, checked against xs, then the position (i + 1) the lookup takes. */
export function indexIn(c, i) {
  if (typeof i !== 'bigint') throw KindMismatch(`An index is a whole number, not ${describe(i)}.`);
  const n = Array.isArray(c) ? c.length : c instanceof Tuple ? c.items.length : c instanceof Queue ? c.size : typeof c === 'string' ? Array.from(c).length : null;
  if (n === null || (i >= 0n && i < BigInt(n))) return i + 1n;
  const what = typeof c === 'string' ? ['text', 'letter'] : [c instanceof Queue ? 'queue' : 'list', 'item'];
  throw MissingValue(n === 0 ? `There is no index ${i}: the ${what[0]} is empty.` : `There is no index ${i}: the ${what[0]} has ${n} ${what[1]}${n === 1 ? '' : 's'} (indexes 0 to ${n - 1}).`);
}
export function setItem(items, position, value) { itemAt(items, position); items[Number(position) - 1] = value; }
export function mapSet(m, k, v) {
  if (m instanceof PyDict) { m.set(k, v); return; }
  if (m === null) throw TypeErr("'NoneType' object does not support item assignment");
  if (Array.isArray(m)) { setItem(m, k, v); return; }
  throw TypeErr(`'${m instanceof Money ? 'Money' : 'object'}' object does not support item assignment`);
}
export function setEntry(c, k, v) {
  if (Array.isArray(c)) setItem(c, k, v);
  else if (c instanceof PyDict) c.set(k, v);
  else if (c === null) throw MissingValue(`This value is nothing, so it has no entry for ${show(k)}.`);
  else throw KindMismatch(`${describe(c)} has no entries that can be changed.`);
}
/** word at 1: its first letter. */
function letterAt(t, position, dflt) {
  if (typeof position !== 'bigint') throw KindMismatch(`A position in a list is a whole number, not ${describe(position)}.`);
  const plain = !/[\ud800-\udfff]/.test(t), all = plain ? t : Array.from(t);
  if (position >= 1n && position <= BigInt(all.length)) return all[Number(position) - 1];
  if (dflt !== undefined) return dflt;
  throw MissingValue(`There is no item ${position}: the text has ${all.length} letter${all.length === 1 ? '' : 's'}.`);
}
export function entry(c, k, dflt) {
  if (Array.isArray(c) || c instanceof Tuple || c instanceof Queue) return itemAt(c, k, dflt);
  if (typeof c === 'string') return letterAt(c, k, dflt);
  if (c instanceof PyDict) { if (c.has(k)) return c.get(k); if (dflt !== undefined) return dflt; throw MissingValue(`There is no entry for ${show(k)}.`); }
  if (c === null) throw MissingValue(`This value is nothing, so it has no entry for ${show(k)}.`);
  throw KindMismatch(`${describe(c)} has no entries.`);
}
export function mapGet(m, k, dflt) {
  if (m instanceof PyDict) { if (m.has(k)) return m.get(k); if (dflt !== undefined) return dflt; throw new PyErr('KeyError', pyStr(k), [k]); }
  if (m === null) throw dflt !== undefined ? attrErr(m, 'get') : TypeErr("'NoneType' object is not subscriptable");
  if (dflt !== undefined) throw attrErr(m, 'get');
  if (Array.isArray(m)) { const i = Number(k); if (typeof k === 'bigint' && i >= -m.length && i < m.length) return m.at(i); throw new PyErr('IndexError', 'list index out of range'); }
  throw TypeErr(`'${m instanceof Money ? 'Money' : 'object'}' object is not subscriptable`);
}

/** obj.name for a record field (a Python attribute), or Money's amount. */
export function getAttr(obj, name) {
  if (obj instanceof RecordVal && obj.f.has(name)) return obj.f.get(name);
  if (obj instanceof Money && name === 'amount') return obj.amount;
  throw attrErr(obj, name);
}

/** obj.name = value. `checkRules(obj, name, value)` runs the record's Never rules first, as its __setattr__ does. */
export function setAttrWith(checkRules, obj, name, value) {
  requireRecord(obj, name);
  checkRules(obj, name, value);
  obj.f.set(name, value);
}

export function requireRecord(obj, name) {
  if (obj instanceof RecordVal) return;
  if (obj instanceof Money) throw new PyErr('AttributeError', 'Money cannot be changed; make new money instead.');
  throw attrErr(obj, name);
}

/** The calendar: the same one before and after 1582, years 1 to 9999. Day 0 is 1970-01-01. */
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], FIRST_DAY = -719162, LAST_DAY = 2932896;
function dayNumber({ y, m, d }) { if (m <= 2) y--; const era = Math.floor(y / 400), yoe = y - era * 400, doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1; return era * 146097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - 719468; }
function dateOfDay(n) {
  const z = n + 719468, era = Math.floor(z / 146097), doe = z - era * 146097, yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365), doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100)), mp = Math.floor((5 * doy + 2) / 153), m = mp < 10 ? mp + 3 : mp - 9;
  return new PyDate(yoe + era * 400 + (m <= 2 ? 1 : 0), m, doy - Math.floor((153 * mp + 2) / 5) + 1);
}
function dateFor(v, what) { if (!(v instanceof PyDate)) throw KindMismatch(`${what}, but this is ${describe(v)}.`); return v; }
/** 3 days after due. A month or a year later is the same day of the month, or the month's last day when it is shorter. */
export function movedDate(n, step, way, date) {
  const what = `"${step}s ${way}"`; wholeFor(n, `${what} moves by`); const { y, m, d } = dateFor(date, `${what} needs a date`);
  const far = () => { throw ConversionFailed(`${pyStr(n)} ${n === 1n ? step : `${step}s`} ${way} ${date.iso()} is outside the calendar (the years 1 to 9999).`); };
  if (n > 4000000n || n < -4000000n) far();
  const by = Number(n) * (way === 'before' ? -1 : 1);
  if (step === 'day' || step === 'week') { const to = dayNumber(date) + by * (step === 'week' ? 7 : 1); if (to < FIRST_DAY || to > LAST_DAY) far(); return dateOfDay(to); }
  const months = y * 12 + m - 1 + by * (step === 'year' ? 12 : 1), year = Math.floor(months / 12), month = months - year * 12 + 1; if (year < 1 || year > 9999) far();
  const last = [31, (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return new PyDate(year, month, Math.min(d, last));
}
/** days from start to due: below 0 when due is earlier. */
export function daysFrom(a, b) { const what = '"days from … to …" needs two dates'; dateFor(a, what); dateFor(b, what); return BigInt(dayNumber(b) - dayNumber(a)); }
export function getField(obj, key) {
  if (obj instanceof PyDate) { const k = key.toLowerCase(); if (k === 'weekday') return WEEKDAYS[(dayNumber(obj) - FIRST_DAY) % 7]; if (k === 'day') return BigInt(obj.d); if (k === 'month') return BigInt(obj.m); if (k === 'year') return BigInt(obj.y); }
  if (obj === null) throw MissingValue(`This value is nothing, so it has no ${key}.`);
  const names = [key, key.replace(/ /g, '_'), key.toLowerCase(), key.toLowerCase().replace(/ /g, '_'), `${key.toLowerCase().replace(/ /g, '_')}_`];
  if (obj instanceof PyDict) {
    for (const k of names) if (obj.has(k)) return obj.get(k);
    for (const [k, v] of obj.m.values()) if (pyStrip(pyStr(k)).toLowerCase() === key.toLowerCase()) return v;
    throw MissingValue(`There is no field "${key}". Fields here: ${obj.keys().map(pyStr).join(', ')}.`);
  }
  for (const k of names) {
    if (obj instanceof RecordVal && obj.f.has(k)) return obj.f.get(k);
    if (obj instanceof Money && k === 'amount') return obj.amount;
  }
  throw MissingValue(`${describe(obj)} has no field "${key}".`);
}
export function setFieldWith(setAttr, obj, key, value) {
  if (obj instanceof PyDict) { obj.set(key, value); return; }
  setAttr(obj, fieldForWrite(obj, key), value);
}

export function fieldForWrite(obj, key) {
  const names = [key, key.replace(/ /g, '_'), key.toLowerCase(), key.toLowerCase().replace(/ /g, '_'), `${key.toLowerCase().replace(/ /g, '_')}_`];
  for (const k of names) if (obj instanceof RecordVal && obj.f.has(k)) {
    if (k === 'which' && obj.cls.alts) throw KindMismatch(`Which alternative a ${obj.cls.py} is can't be changed.`);
    return k;
  }
  throw MissingValue(`${describe(obj)} has no field "${key}".`);
}

export function addTo(target, value) { if (Array.isArray(target)) { target.push(value); return target; } if (target instanceof Queue) { target.addLast(value); return target; } if (target instanceof PySet) { target.set(value, true); return target; } return add(target, value); }
/** A new list with the same items (a watched list is changed on a copy, so a refused change leaves it as it was). */
export function copyList(target) { if (!Array.isArray(target)) throw attrErr(target, 'append'); return [...target]; }
export function appendTo(target, value) { if (!Array.isArray(target)) throw attrErr(target, 'append'); target.push(value); }
export function removeFrom(target, value) {
  if (target instanceof PyDict) { if (!target.has(value)) throw MissingValue(target instanceof PySet ? `${show(value)} is not in the set, so it can't be removed.` : `There is no entry for ${show(value)} to remove.`); target.delete(value); return; }
  if (!contains(target, value)) throw MissingValue(`${show(value)} is not in the list, so it can't be removed.`);
  if (!Array.isArray(target)) throw attrErr(target, 'remove');
  target.splice(target.findIndex((x) => x === value || eq(x, value)), 1);
}
export function sortInPlace(target, key, desc) {
  if (!Array.isArray(target)) throw attrErr(target, 'sort');
  const sorted = pySort(target, key, !!desc);
  target.splice(0, target.length, ...sorted);
}
export function reverseInPlace(target) { if (!Array.isArray(target)) throw attrErr(target, 'reverse'); target.reverse(); }

/** A record: the fields it is given (a Map), the others defaulted; each set through `setAttr` (its Never rules). */
export function newRecordWith(setAttr, cls, given) {
  const rec = new RecordVal(cls);
  for (const [key, value] of recordFields(cls, given)) setAttr(rec, key, value);
  return rec;
}

export function* recordFields(cls, given) {
  const missing = cls.fields.filter((f) => !given.has(f.py) && !['optional', 'list', 'map'].includes(f.type?.k));
  if (missing.length) throw TypeErr(`${cls.py}.__init__() missing ${missing.length} required keyword-only argument${missing.length === 1 ? '' : 's'}: ${missing.map((f) => `'${f.py}'`).join(missing.length === 2 ? ' and ' : ', ')}`);
  for (const f of cls.fields) {
    const v = given.has(f.py) ? given.get(f.py) : f.type.k === 'optional' ? null : f.type.k === 'list' ? [] : new PyDict();
    yield [f.py, v];
  }
}

/** never(cond, text, rule, value): a broken Never rule stops the program. */
export function never(cond, text, line, value) {
  if (truthy(cond)) throw RuleBroken(`${text} (the rule on line ${line}), but the value is ${show(value)}.`);
}

/** The operations written as words: the sum of, the first of, the words of, … */
export function applyOp(op, a) {
  switch (op) {
    case 'sum': return totalOf(pyList(a));
    case 'average': { const items = pyList(a); if (!items.length) throw MissingValue("I can't take the average of an empty list."); return divide(totalOf(items), BigInt(items.length)); }
    case 'count': case 'length': return pyLen(a);
    case 'min': { const items = pyList(a); if (!items.length) throw MissingValue('An empty list has no smallest item.'); return items.reduce((best, x) => (ordered('<', x, best) ? x : best)); }
    case 'max': { const items = pyList(a); if (!items.length) throw MissingValue('An empty list has no largest item.'); return items.reduce((best, x) => (ordered('>', x, best) ? x : best)); }
    case 'first': { if (a instanceof Queue) { if (!a.size) throw MissingValue('An empty queue has no first item.'); return a.at(0); } const items = pyIter(a); if (!items.length) throw MissingValue('An empty list has no first item.'); return items[0]; }
    case 'last': { if (a instanceof Queue) { if (!a.size) throw MissingValue('An empty queue has no last item.'); return a.at(a.size - 1); } const items = pyIter(a); if (!items.length) throw MissingValue('An empty list has no last item.'); return items[items.length - 1]; }
    case 'words': return pySplit(pyStr(a)).map((p) => stripPunct(p)).filter(Boolean);
    case 'lines': return splitLines(strMethod(a, 'splitlines'));
    case 'lowercase': return strMethod(a, 'lower').toLowerCase();
    case 'uppercase': return strMethod(a, 'upper').toUpperCase();
    case 'trimmed': return pyStrip(strMethod(a, 'strip'));
    case 'parts': return pySplit(textOf(a, '"the parts of"'));
    case 'abs': {
      if (a instanceof Money) return new Money(a.amount.abs());
      if (typeof a === 'boolean' || !(isNumber(a))) throw KindMismatch(`"the absolute value of" needs a number or money, but it is ${describe(a)}.`);
      return typeof a === 'bigint' ? (a < 0n ? -a : a) : a.abs();
    }
    case 'jsonText': return jsonText(a);
    case 'jsonData': return wholeText(jsonParse(textOf(a, '"the JSON data in"')));
    case 'keys': if (!(a instanceof PyDict)) throw attrErr(a, 'keys'); return a.keys();
    case 'values': if (!(a instanceof PyDict)) throw attrErr(a, 'values'); return a.values();
    case 'code': { const t = textOf(a, '"the code of"'), cs = Array.from(t); if (cs.length !== 1) throw KindMismatch(`"the code of" needs one letter, but it is ${describe(a)}.`); return BigInt(cs[0].codePointAt(0)); }
    case 'character': { if (typeof a !== 'bigint' || a < 0n || a > 1114111n || (a >= 55296n && a <= 57343n)) throw KindMismatch(`"the character of" needs a letter's number, but it is ${describe(a)}.`); return String.fromCodePoint(Number(a)); }
    case 'gcd': { let g = 0n; for (const x of pyList(a)) { if (typeof x !== 'bigint') throw KindMismatch(`"the greatest common divisor of" needs whole numbers, but one is ${describe(x)}.`); let y = x < 0n ? -x : x; while (y) [g, y] = [y, g % y]; } return g; }
    case 'binaryText': { if (typeof a !== 'bigint') throw KindMismatch(`"the binary text of" needs a whole number, but it is ${describe(a)}.`); return a.toString(2); }
    default: throw new PyErr('NameError', `name '${op}' is not defined`);
  }
}

/** "starts with" / "ends with": both sides must be text. */
export function affix(t, a, end) {
  const what = end ? '"ends with"' : '"starts with"';
  textOf(t, what); textOf(a, what);
  return end ? t.endsWith(a) : t.startsWith(a);
}

/** a <= v <= hi, the way Python chains it: hi is worked out only when the first part holds. */
export function between(lo, v, hi) { if (!compare('<=', lo, v)) return false; return compare('<=', v, hi()); }
/** `item in container`, with the item worked out first (as Python does). */
export function isIn(item, container) { return contains(container, item); }

/** Read a file the program names. `readText(path, cwd)` gives its text or throws with .code 'ENOENT' / 'EISDIR';
 *  without one (a browser) every file is missing. */
/** The words for read file given a folder (the same on every target). */
export const folderNotFile = (p) => `"${p}" is a folder, not a file. Read a file inside it, like "${p.replace(/[\\/]+$/, '')}/name.txt".`;

export function readTextVia(readText, cwd, path) {
  if (typeof path !== 'string') throw TypeErr(`expected str, bytes or os.PathLike object, not ${path === null ? 'NoneType' : 'object'}`);
  try {
    if (!readText) throw Object.assign(new Error('no files here'), { code: 'ENOENT' });
    return readText(path, cwd);
  }
  catch (err) {
    if (err.code === 'ENOENT') throw MissingValue(`There is no file "${path}" (looked in the folder the program runs in).`);
    if (err.code === 'EISDIR') throw MissingValue(folderNotFile(path));
    throw new PyErr('OSError', err.message);
  }
}

/**
 * A file opened in a block (Open file "log.txt" to write as log:). `files.open(path, cwd, mode)` gives the file itself,
 * { nextLine() -> text | null, writeLine(text), close() }, or throws as reading a file does. Closed once: by "Close", by
 * the function it was handed to, or when its block ends.
 */
export function openFileVia(files, cwd, path, mode) {
  if (typeof path !== 'string') throw TypeErr(`expected str, bytes or os.PathLike object, not ${path === null ? 'NoneType' : 'object'}`);
  if (!files) throw MissingValue(`"${path}" can't be opened here: there are no files where this program runs.`);
  try { return { isFile: true, path, io: files.open(path, cwd, mode), open: true }; } catch (err) {
    if (err.code === 'ENOENT') throw MissingValue(mode === 'read' ? `There is no file "${path}" (looked in the folder the program runs in).` : `"${path}" can't be written: there is no such folder.`);
    if (err.code === 'EISDIR') throw MissingValue(mode === 'read' ? folderNotFile(path) : `"${path}" is a folder, so it can't be written as a file.`);
    throw new PyErr('OSError', err.message);
  }
}
const using = (f, run) => {
  if (!f.open) throw KindMismatch(`The file "${f.path}" is already closed.`);
  try { return run(f.io); } catch (err) { if (err instanceof ThunderErr) throw err; throw new PyErr('OSError', err.message); }
};
export function nextLine(f) { return using(f, (io) => io.nextLine()); }
export function writeLine(f, v) { const text = show(v); using(f, (io) => io.writeLine(text)); return null; }
export function closeFile(f) { return using(f, (io) => { f.open = false; io.close(); return null; }); }
/** The end of the block: closed if it still is open. After a problem (failed), that problem is told, not one from closing. */
export function closeAfter(f, failed) { if (!f.open) return; try { closeFile(f); } catch (err) { if (!failed) throw err; } }
/** Open files on a computer, through Node's fs. */
export function nodeFiles(fs, resolve) {
  return {
    open(path, cwd, mode) {
      const full = resolve(cwd, path);
      let folder = false; try { folder = fs.statSync(full).isDirectory(); } catch { /* not there: opening it says so */ }
      if (folder) throw Object.assign(new Error(path), { code: 'EISDIR' });
      const fd = fs.openSync(full, mode === 'read' ? 'r' : 'w');
      const decoder = new TextDecoder('utf-8', { ignoreBOM: true }), chunk = new Uint8Array(65536);
      let text = '', ended = false;
      return {
        nextLine() {
          let at;
          while ((at = text.indexOf('\n')) < 0 && !ended) { const n = fs.readSync(fd, chunk, 0, chunk.length, null); ended = n === 0; text += decoder.decode(chunk.subarray(0, n), { stream: !ended }); }
          if (at < 0 && !text) return null;
          const line = at < 0 ? text : text.slice(0, at);
          text = at < 0 ? '' : text.slice(at + 1);
          return line.endsWith('\r') ? line.slice(0, -1) : line;
        },
        writeLine(t) { const bytes = new TextEncoder().encode(`${t}\n`); for (let at = 0; at < bytes.length;) at += fs.writeSync(fd, bytes, at); },
        close() { fs.closeSync(fd); },
      };
    },
  };
}

/** Expect: the checks, the way thunder_runtime.py's expect_* do them. */
export function expectTrue(v, text) { if (v !== true) throw ExpectationFailed(`${text}, but it was not true.`); }
export function expectFailure(run, text, msg) {
  try { run(); }
  catch (e) {
    const err = asPyErr(e);
    if (msg !== null) {
      if (typeof msg !== 'string') throw TypeErr(`'in <string>' requires string as left operand, not ${typeof msg === 'bigint' ? 'int' : 'object'}`);
      const why = explain(err); // in Thunder's words, as "If this fails" gives it
      if (!why.includes(msg)) throw ExpectationFailed(`${text}, but it failed with "${why}".`);
    }
    return;
  }
  throw ExpectationFailed(`${text}, but it did not fail.`);
}
export function expectValue(actual, full, op, want, text) {
  const known = CHECKS[full];
  const ok = known ? known(actual, want) : !CHECKS[op](actual, want);
  if (!ok) throw ExpectationFailed(`${text}, but it was ${show(actual)}.`);
}

/** "line 3, 998 times over, then line 5": callers from the nearest, a run of three or more of one line said once. */
export function callerChain(lines) {
  const parts = [];
  for (let i = 0; i < lines.length;) {
    let j = i;
    while (j < lines.length && lines[j] === lines[i]) j++;
    if (j - i >= 3) parts.push(`line ${lines[i]}, ${j - i} times over`);
    else for (let k = i; k < j; k++) parts.push(`line ${lines[k]}`);
    i = j;
  }
  return parts.join(', then ');
}

/** describe_error(error) in thunder_runtime.py: "main.thunder, line 3 (reached from line 7): … [TC501]". */
export function describeError(e) {
  const where = e.where ?? [];
  const inner = where[where.length - 1];
  let message = explain(e);
  let code = codeOf(e);
  if (code === 'TC508' && !e.thunder) { message = `Python code used by this line failed: ${message}`; code = 'TC508'; }
  let place = inner ? `${inner.file}, line ${inner.line}` : 'In the program';
  const callers = where.slice(0, -1).map((f) => f.line);
  if (callers.length && inner) place += ` (reached from ${callerChain(callers.reverse())})`;
  return `${place}: ${message}  [${code}]`;
}

/** Values the generated code writes literally. */
export const dec = (text) => Dec.parse(text);
export const money = (text) => Money.of(text);
export const today = () => PyDate.today();
export function date(text) { const d = PyDate.parse(text); if (!d) throw ConversionFailed(`${describe(text)} is not a date (write it as YYYY-MM-DD).`); return d; }
export const newMap = () => new PyDict();

// ── conversions and text helpers (thunder_runtime.py) ──────────────────────────────────────────────────────────

export const CHECKS = { __proto__: null,
  is: (a, b) => eq(a, b),
  'is not': (a, b) => !eq(a, b),
  'at least': (a, b) => compare('>=', a, b),
  'at most': (a, b) => compare('<=', a, b),
  'more than': (a, b) => compare('>', a, b),
  'less than': (a, b) => compare('<', a, b),
  nothing: (a) => a === null,
  'not nothing': (a) => a !== null,
  empty: (a) => eq(pyLen(a), 0n),
  positive: (a) => compare('>', a, 0n),
  negative: (a) => compare('<', a, 0n),
  zero: (a) => eq(a, 0n),
  between: (a, b) => compare('<=', b[0], a) && compare('<=', a, b[1]),
  in: (a, b) => contains(b, a),
  contains: (a, b) => contains(a, b),
};


// Digits (1234, 1_234), or groups of three with commas (1,234 and 12,345,678), then decimals after a point. A comma
// anywhere else ("1,23", "1.234,5") is not read: dropping it would give a different number than the one written.
const NUMBER = /^[+-]?(\d[\d_]*|[1-9]\d{0,2}(,\d{3})+)(\.\d+)?$/;
const COMMA_HINT = ' Write a comma only between groups of three digits (1,234), and a point before the decimals (12.5).';
const commaHint = (x) => (x.includes(',') ? COMMA_HINT : '');

export function toNumber(x) {
  if (isNumber(x)) return x;
  if (x instanceof Money) return x.amount;
  if (typeof x === 'string') {
    const s = pyStrip(x);
    if (NUMBER.test(s)) { const digits = s.replace(/[,_]/g, ''); return s.includes('.') ? Dec.parse(digits) : BigInt(digits); }
    throw ConversionFailed(`${describe(x)} is not a number.${commaHint(x)}`);
  }
  throw ConversionFailed(`${describe(x)} is not a number.`);
}
export function toWhole(x) {
  const n = toNumber(x);
  if (typeof n === 'bigint') return n;
  if (n.isIntegral()) return n.toBigInt();
  throw ConversionFailed(`${show(n)} is not a whole number.`);
}
export function toMoney(x) {
  if (x instanceof Money) return x;
  if (typeof x === 'string') {
    let s = pyStrip(x);
    const negative = s.startsWith('-');
    s = s.replace(/^-+/, '').replace(/^\$+/, '');
    if (NUMBER.test(s)) return Money.of((negative ? '-' : '') + s.replace(/,/g, ''));
    throw ConversionFailed(`${describe(x)} is not an amount of money.${commaHint(x)}`);
  }
  return new Money(toDec(toNumber(x)));
}
export function toYesNo(x) {
  if (typeof x === 'boolean') return x;
  if (typeof x === 'string' && ['yes', 'true'].includes(pyStrip(x).toLowerCase())) return true;
  if (typeof x === 'string' && ['no', 'false'].includes(pyStrip(x).toLowerCase())) return false;
  throw ConversionFailed(`${describe(x)} is not yes or no.`);
}
export function toDate(x) {
  if (x instanceof PyDate) return x;
  const d = PyDate.parse(pyStrip(pyStr(x)));
  if (d) return d;
  throw ConversionFailed(`${describe(x)} is not a date (write it as YYYY-MM-DD).`);
}

export function totalOf(items) {
  if (!items.length) return 0n;
  let result = items[0];
  for (const x of items.slice(1)) result = add(result, x);
  return result;
}
export function textOf(v, what) {
  if (typeof v !== 'string') throw KindMismatch(`${what} needs text, but it is ${describe(v)}.`);
  return v;
}
export function joined(items, sep) {
  sep = textOf(sep, '"joined with"');
  const out = [];
  pyIter(items).forEach((x, i) => {
    if (typeof x !== 'string') throw KindMismatch(`"joined with" joins text, but item ${i + 1} is ${describe(x)}. Turn it into text first.`);
    out.push(x);
  });
  return out.join(sep);
}
export function splitAt(text, sep) {
  sep = textOf(sep, '"split at"');
  if (sep === '') throw KindMismatch('"split at" needs something to split at, not empty text.');
  return textOf(text, '"split at"').split(sep);
}
export function replacing(text, old, nw) {
  old = textOf(old, '"replacing"');
  if (old === '') throw KindMismatch('"replacing" needs something to replace, not empty text.');
  const t = textOf(text, '"replacing"');
  return t.split(old).join(textOf(nw, '"replacing … with"'));
}
const PUNCT = new Set(Array.from(".,;:!?\"'()[]{}<>“”‘’…-"));
export function stripPunct(w) {
  const a = Array.from(w);
  let i = 0, j = a.length;
  while (i < j && PUNCT.has(a[i])) i++;
  while (j > i && PUNCT.has(a[j - 1])) j--;
  return a.slice(i, j).join('');
}


// ── parts of lists, taking and putting items, sets, and whole-number work (the {k: 'fn'} nodes) ─────────────────────
// Positions start at 1. Every runtime has these functions, with the same words when something is wrong.

const wholeFor = (v, what) => { if (typeof v !== 'bigint') throw KindMismatch(`${what} a whole number, not ${describe(v)}.`); return v; };
const changeable = (v, what) => { if (!Array.isArray(v)) throw KindMismatch(`${what} a list, but it is ${describe(v)}.`); return v; };
const sliced = (v, lo, hi, what) => {
  const items = typeof v === 'string' ? Array.from(v) : Array.isArray(v) ? v : v instanceof Tuple ? v.items : null;
  if (!items) throw KindMismatch(`${what} a list or text, but it is ${describe(v)}.`);
  const n = BigInt(items.length);
  const from = lo < 1n ? 1n : lo, to = hi === null || hi > n ? n : hi;
  const part = to < from ? [] : items.slice(Number(from) - 1, Number(to));
  return typeof v === 'string' ? part.join('') : part;
};
/** items lo to hi of xs: what is there (a start before 1 or an end past the last is fine; an end before the start gives none). */
export function slice(lo, hi, v) { return sliced(v, wholeFor(lo, '"items … to … of" starts at'), hi === null ? null : wholeFor(hi, '"items … to … of" ends at'), '"items … to … of" needs'); }
export function firstOf(n, v) { return sliced(v, 1n, wholeFor(n, '"the first … of" takes'), '"the first … of" needs'); }
export function lastOf(n, v) { wholeFor(n, '"the last … of" takes'); return sliced(v, n <= 0n ? 1n : pyLen(v) - n + 1n, n <= 0n ? 0n : null, '"the last … of" needs'); }
export function reversed(v) { if (typeof v === 'string') return Array.from(v).reverse().join(''); return pyList(v).reverse(); }
export function numbered(v, start) { wholeFor(start, '"numbered from" starts at'); return pyList(v).map((x, i) => [start + BigInt(i), x]); }
export function paired(a, b) { const x = pyList(a), y = pyList(b); return x.slice(0, y.length).map((v, i) => [v, y[i]]); }
export function counted(lo, hi, by, down) {
  for (const v of [lo, hi, by]) wholeFor(v, '"from … to … by" counts with');
  if (by < 1n) throw KindMismatch(`"by" needs a whole number of at least 1, not ${by}.`);
  const out = [];
  if (down) for (let i = lo; i >= hi; i -= by) out.push(i); else for (let i = lo; i <= hi; i += by) out.push(i);
  return out;
}
const taking = (v, which) => { if (v instanceof Queue) { if (!v.size) throw MissingValue(`The queue is empty, so there is no ${which} item to take.`); return v; } if (!(v instanceof PySet)) changeable(v, 'Items are taken from'); if (!(v instanceof PySet ? v.size : v.length)) throw MissingValue(`The list is empty, so there is no ${which} item to take.`); return v; };
const best = (items, op) => items.reduce((b, x, i) => (ordered(op, x, items[b]) ? i : b), 0);
// Taking an item out of a list moves every item after it one place forward (work.moves): the first of n items costs n - 1.
const takeFrom = (v, i) => { if (v instanceof PySet) { const k = i === 0 ? v.m.values().next().value[0] : v.keys()[i]; v.delete(k); return k; } work.moves += v.length - 1 - i; return i === 0 ? v.shift() : v.splice(i, 1)[0]; };
export function takeFirst(v) { taking(v, 'first'); return v instanceof Queue ? v.takeFirst() : takeFrom(v, 0); }
export function takeLast(v) { taking(v, 'last'); return v instanceof Queue ? v.takeLast() : v instanceof PySet ? takeFrom(v, v.size - 1) : v.pop(); }
const notInQueue = (v, which) => { if (v instanceof Queue) throw KindMismatch(`A queue gives its first or its last item, not its ${which}: take it from a list (… as a list).`); };
export function takeSmallest(v) { notInQueue(v, 'smallest'); taking(v, 'smallest'); return takeFrom(v, best(pyIter(v), '<')); }
export function takeLargest(v) { notInQueue(v, 'largest'); taking(v, 'largest'); return takeFrom(v, best(pyIter(v), '>')); }
export function takeAt(k, v) {
  if (v instanceof PyDict) { if (!v.has(k)) throw MissingValue(`There is no entry for ${show(k)} to take.`); const x = v.get(k); v.delete(k); return x; }
  itemAt(changeable(v, 'Items are taken from'), k);
  work.moves += v.length - Number(k);
  return v.splice(Number(k) - 1, 1)[0];
}
export function insertAt(v, position, x) {
  changeable(v, 'Items are inserted into');
  wholeFor(position, 'A position in a list is');
  if (position < 1n || position > BigInt(v.length) + 1n) throw MissingValue(`Nothing can be inserted at ${position}: the list has ${v.length} item${v.length === 1 ? '' : 's'}.`);
  work.moves += v.length - Number(position) + 1;
  v.splice(Number(position) - 1, 0, x);
  return null;
}
export function positionOf(x, v) {
  const i = typeof v === 'string' ? (typeof x === 'string' ? v.indexOf(x) : -1) : pyIter(v).findIndex((y) => y === x || eq(y, x));
  if (i < 0) throw MissingValue(`${show(x)} is not in ${typeof v === 'string' ? 'the text' : 'the list'}, so it has no position.`);
  return BigInt(typeof v === 'string' ? strLen(v.slice(0, i)) : i) + 1n;
}
export function countIn(x, v) {
  if (typeof v === 'string') { const t = textOf(x, '"the count of … in" a text'); return t === '' ? BigInt(strLen(v)) + 1n : BigInt(v.split(t).length - 1); }
  const items = pyIter(v);
  work.checks += items.length;
  return BigInt(items.filter((y) => y === x || eq(y, x)).length);
}

// ── a list in heap order, the binary search, and counting every item in one pass ─────────────────────────────────
// Heap order: no item is smaller than the one it hangs under (the item at index i hangs under the one at index
// (i - 1) / 2 rounded down), so the smallest is first. These are Python's heapq steps, move for move, so the list
// holds its items in the places Python's would. Adding or taking one item compares along one path from the first
// item to the end of the list: about log2(count) comparisons, never a walk through the whole list.

/** Move the item at pos up, changing places with the one above it while it is the smaller (never past start). */
function heapUp(v, start, pos) {
  while (pos > start) {
    const above = (pos - 1) >> 1;
    if (!less(v[pos], v[above])) break;
    [v[pos], v[above]] = [v[above], v[pos]];
    pos = above;
  }
}
/** Move the item at pos down to the end, changing places with the smaller of the two below it, then back up to its place. */
function heapDown(v, pos) {
  const end = v.length, start = pos;
  while (pos < end >> 1) {
    let below = 2 * pos + 1;
    if (below + 1 < end && !less(v[below], v[below + 1])) below++;
    [v[pos], v[below]] = [v[below], v[pos]];
    pos = below;
  }
  heapUp(v, start, pos);
}
const heapList = (v) => changeable(v, 'Heap order is kept in');
/** Add x to h in heap order. */
export function heapAdd(v, x) { heapList(v).push(x); heapUp(v, 0, v.length - 1); return null; }
/** the smallest taken from h in heap order. */
export function takeHeap(v) {
  if (!heapList(v).length) throw MissingValue('The list is empty, so there is no smallest item to take.');
  const last = v.pop();
  if (!v.length) return last;
  const first = v[0];
  v[0] = last;
  heapDown(v, 0);
  return first;
}
/** Put h in heap order. */
export function heapOrder(v) { heapList(v); for (let i = (v.length >> 1) - 1; i >= 0; i--) heapDown(v, i); return null; }
/** the smallest taken from h after adding x in heap order: x itself when nothing in h is smaller. */
export function takeHeapAfter(v, x) {
  if (!heapList(v).length || !less(v[0], x)) return x;
  const first = v[0];
  v[0] = x;
  heapDown(v, 0);
  return first;
}
/** the smallest taken from h before adding x in heap order. */
export function takeHeapBefore(v, x) {
  if (!heapList(v).length) throw MissingValue('The list is empty, so there is no smallest item to take.');
  const first = v[0];
  v[0] = x;
  heapDown(v, 0);
  return first;
}
const searched = (v) => { if (Array.isArray(v)) return v; if (v instanceof Tuple) return v.items; throw KindMismatch(`A sorted list is searched, but this is ${describe(v)}.`); };
/** count below x in sorted xs: how many items are below x, found by halving (the middle item, then the half x is in). */
export function countBelow(x, v) {
  const items = searched(v);
  let lo = 0, hi = items.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (less(items[mid], x)) lo = mid + 1; else hi = mid; }
  return BigInt(lo);
}
/** count at most x in sorted xs: how many items are x or below, found by halving. */
export function countAtMost(x, v) {
  const items = searched(v);
  let lo = 0, hi = items.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (less(x, items[mid])) hi = mid; else lo = mid + 1; }
  return BigInt(lo);
}
/** count of each item in xs: a map from each different item to how many times it is there, in the order first seen. */
export function countEach(v) {
  if (!Array.isArray(v) && !(v instanceof Tuple) && typeof v !== 'string') throw KindMismatch(`"the count of each item in" counts in a list or text, but this is ${describe(v)}.`);
  const out = new PyDict();
  for (const x of pyIter(v)) { work.checks++; out.set(x, (out.get(x) ?? 0n) + 1n); }
  return out;
}
// ── a queue ────────────────────────────────────────────────────────────────────────────────────────────────────────
const queueFor = (v, what) => { if (!(v instanceof Queue)) throw KindMismatch(`${what} a queue, but it is ${describe(v)}.`); return v; };
/** a queue of xs: the items of a list (or a set, the keys of a map, the letters of a text, another queue), first one at the front. */
export function queueOf(v) { return Queue.of(pyIter(v)); }
/** Add x to the front of q. */
export function addFront(v, x) { queueFor(v, 'Only a queue takes an item at its front (for a list: Insert x at 1 in the list): this needs').addFirst(x); return null; }
export function setOf(v) { const out = new PySet(); for (const x of pyIter(v)) out.set(x, true); return out; }
export function mapFrom(v) { const out = new PyDict(); for (const p of pairsOf(v)) { const [k, x] = unpack2(p); out.set(k, x); } return out; }
export function mapOf(...kv) { const out = new PyDict(); for (let i = 0; i < kv.length; i += 2) out.set(kv[i], kv[i + 1]); return out; }
export function unpack(v, n) {
  const items = Array.isArray(v) || v instanceof Tuple || typeof v === 'string' ? pyList(v) : null;
  if (!items) throw KindMismatch(`${n} names need a list of ${n} items, but this is ${describe(v)}.`);
  if (BigInt(items.length) !== n) throw MissingValue(`${n} names need a list of ${n} items, but this one has ${items.length}.`);
  return items;
}
export function sortedBy(v, keys, desc) { const items = pyList(v); return pySort(items.map((x, i) => [keys[i], x]), (p) => p[0], !!desc).map((p) => p[1]); }
export function sortKeyed(v, keys, desc) { changeable(v, 'Only a list can be sorted: this needs'); v.splice(0, v.length, ...sortedBy(v, keys, desc)); return null; }
export function power(a, b) {
  wholeFor(b, 'The power in "**" is');
  if (typeof a === 'bigint') return b >= 0n ? a ** b : divide(1n, a ** -b);
  let out = Dec.int(1n), x = toDec(a);
  for (let n = b < 0n ? -b : b; n; ) { if (n & 1n) out = Dec.mul(out, x); n >>= 1n; if (n) x = Dec.mul(x, x); }
  return b < 0n ? divide(1n, out) : out;
}
const BITS = 'Work on bits needs';
export function bitAnd(a, b) { return wholeFor(a, BITS) & wholeFor(b, BITS); }
export function bitOr(a, b) { return wholeFor(a, BITS) | wholeFor(b, BITS); }
export function bitXor(a, b) { return wholeFor(a, BITS) ^ wholeFor(b, BITS); }
const places = (n) => { if (wholeFor(n, BITS) < 0n) throw KindMismatch(`Bits are shifted by a whole number of at least 0, not ${n}.`); return n; };
export function shiftLeft(a, n) { return wholeFor(a, BITS) << places(n); }
export function shiftRight(a, n) { return wholeFor(a, BITS) >> places(n); }
export function isDigit(t) { return /^[0-9]+$/.test(textOf(t, '"is a digit"')); }
export function isLetter(t) { return /^\p{L}+$/u.test(textOf(t, '"is a letter"')); }
/** The whole part of 3.7 is 3, and of -3.7 is -3: what is after the point is dropped. */
export function wholePart(v) {
  if (typeof v === 'bigint') return v;
  if (!(v instanceof Dec)) throw KindMismatch(`"the whole part of" needs a number, but it is ${describe(v)}.`);
  if (v.inf) throw KindMismatch('Infinity has no whole part.');
  return v.toBigInt();
}
/** The very same record, list, or map; for other values (numbers, text), the same value. */
/**
 * a copy of x: a new list, map, set, or record holding the same items; a list inside it is still that list (shared).
 * Any other value (a number, text, a date) is the value itself: it can't be changed, so there is nothing to share.
 */
/**
 * e to the power of x, as Python's Decimal(x).exp() gives it: correctly rounded to 28 digits. Worked out with whole
 * numbers only, the same steps in every language Thunder writes: x = q·ln 10 + r, e^r from its series at 80 digits,
 * so e^x is that times 10^q, rounded once (half to even, as Decimal rounds). Below -1000000 the answer is 0 (Python's
 * math.exp gives 0.0 already below -745); above 1000000 it stops.
 */
const LN10_120 = 2302585092994045684017991454684364207601101488628772976033327900967572609677352480235997205089598298341967784042286248633n;
export function exp(v) {
  const x = toDec(v);
  if (x.inf) throw KindMismatch('Infinity has no power of e.');
  if (x.c === 0n) return Dec.int(1n);
  const X = (x.e >= -120 ? x.c * pow10(x.e + 120) : x.c / pow10(-x.e - 120)) * (x.s ? -1n : 1n); // x at 120 digits
  const limit = 1000000n * pow10(120);
  if (X < -limit) return Dec.int(0n);
  if (X > limit) throw KindMismatch('e to the power of a number above 1000000 is too large to work out.');
  const twice = 2n * X, q = (twice >= 0n ? twice + LN10_120 : twice - LN10_120) / (2n * LN10_120); // round(x / ln 10), half away from zero
  const S = pow10(80), R = (X - q * LN10_120) / pow10(40); // r at 80 digits
  let sum = S, term = S;
  for (let i = 1n; term !== 0n; i++) { term = (term * R) / (i * S); sum += term; }
  return new Dec(0, sum, Number(q) - 80).fix();
}
export function copyOf(v) { return copyShell(v, (x) => x); }
/**
 * a full copy of x: every list, map, set, and record inside is copied too. One table per copy remembers what each
 * original became, so a row that is in the grid twice is one new row twice (not two rows), a list that holds itself
 * becomes a new list that holds itself, and nothing in the copy is a part of the original. Worked through with a list
 * of what is left to fill (no deep calls): a deeply nested value can't run out of room.
 */
export function fullCopyOf(v) {
  if (!copyable(v)) return v;
  const made = new Map(), todo = [];
  const copied = (x) => {
    if (!copyable(x)) return x;
    let c = made.get(x);
    if (c === undefined) { c = copyShell(x, null); made.set(x, c); todo.push([x, c]); }
    return c;
  };
  const top = copied(v);
  while (todo.length) { const [from, to] = todo.pop(); fillCopy(from, to, copied); }
  return top;
}
const copyable = (v) => Array.isArray(v) || v instanceof PyDict || v instanceof RecordVal || v instanceof Queue;
/** A new container of v's kind: filled with each part as `part` gives it, or left empty (part null) to fill later. */
function copyShell(v, part) {
  if (Array.isArray(v)) return part ? v.map(part) : [];
  if (v instanceof Queue) return part ? Queue.of(v.items().map(part)) : new Queue();
  if (v instanceof PyDict) { const d = new v.constructor(); if (part) for (const [id, e] of v.m) d.m.set(id, [e[0], part(e[1])]); return d; }
  if (v instanceof RecordVal) { const r = new RecordVal(v.cls); if (part) for (const [k, x] of v.f) r.f.set(k, part(x)); return r; }
  return v;
}
function fillCopy(from, to, part) {
  if (Array.isArray(from)) { for (const x of from) to.push(part(x)); return; }
  if (from instanceof Queue) { for (const x of from.items()) to.addLast(part(x)); return; }
  if (from instanceof PyDict) { for (const [id, e] of from.m) to.m.set(id, [e[0], part(e[1])]); return; }
  for (const [k, x] of from.f) to.f.set(k, part(x));
}
export function sameOne(a, b) { return a === b || (!Array.isArray(a) && !(a instanceof PyDict) && !(a instanceof RecordVal) && !(a instanceof Queue) && eq(a, b)); }
