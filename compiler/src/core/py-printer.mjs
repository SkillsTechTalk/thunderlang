// Python → Thunder Core, one function at a time. py-kinds.mjs says what each value is (a list, a map, text, …); this
// prints each step with its meaning, in Core. Browser-safe. Never a guess: what Core cannot say the same way is
// refused with nt("why"), and what holds only for some inputs is written down as an assumption.

import { padDigits, stableSort, nextCount, naturalLog, nearestEven, halfEven } from './py-library.mjs';
import { parseExpr } from '../meaning.mjs';
import { RESERVED } from './parser.mjs';
import { FunctionPrinter, NotTranslated, nt, paren, lit, isName, isBoolish, calleePath, coreName, noteEntry } from './core-printer.mjs';
import { isInner, signature } from './py-kinds.mjs';

const FLOATS = 'decimal numbers are exact here (28 digits), so a long decimal can differ from Python\'s in its last digits, and a test like 0.1 + 0.2 == 0.3 can come out the other way';
/** xs[-n], xs[-n:]: what is counted from the end (n), or null. */
const back = (e) => (e?.kind === 'unary' && e.op === '-' && intOf(e) === null ? e.value ?? e.operand : null);
const FROM_END = 'what is counted from the end is 1 or more (Python reads -0 as the start)';
const FROM_ZERO = 'list positions are 0 or more (Python counts a negative one from the end; Core stops)';
const intOf = (e) => { const l = lit(e); return l?.type === 'number' && /^-?\d[\d_]*$/.test(String(l.raw ?? l.value)) ? Number(String(l.raw ?? l.value).replace(/_/g, '')) : e?.kind === 'unary' && e.op === '-' && intOf(e.value ?? e.operand) !== null ? -intOf(e.value ?? e.operand) : null; };
const FLIP = { __proto__: null, '<': '>', '<=': '>=', '>': '<', '>=': '<=' };
const sameExpr = (a, b) => JSON.stringify(a, (k, v) => (k === 'scope' || k === 'line' ? undefined : v)) === JSON.stringify(b, (k, v) => (k === 'scope' || k === 'line' ? undefined : v));
/** Reading this changes nothing and can be done twice. */
/** A value with a division somewhere in it, so it can have something after the point. */
const divides = (e) => !!e && typeof e === 'object' && ((e.kind === 'binary' && e.op === '/') || Object.values(e).some((x) => (Array.isArray(x) ? x.some(divides) : divides(x))));
const pure = (e) => !e || typeof e !== 'object' || (Array.isArray(e) ? e.every(pure) : !(e.kind === 'call' && !(e.callee?.kind === 'name' && PLAIN.has(e.callee.name))) && ![ 'assign', 'comprehension', 'await', 'yield'].includes(e.kind) && Object.values(e).every(pure));
/** Python's own functions that only work something out. */
const PLAIN = new Set(['len', 'ord', 'chr', 'abs', 'min', 'max', 'int', 'str', 'float', 'sum', 'bool', 'round']);
const namesUsed = (ss, out = new Set()) => { for (const s of ss ?? []) { someNode(s.expr, (n) => { if (n.kind === 'name') out.add(n.name); return false; }); namesUsed(s.children, out); namesUsed(s.otherwise, out); } return out; };
const someNode = (n, fn) => !!n && typeof n === 'object' && (Array.isArray(n) ? n.some((x) => someNode(x, fn)) : (n.kind && fn(n)) || Object.entries(n).some(([k, v]) => k !== 'scope' && v && typeof v === 'object' && someNode(v, fn)));
const inSteps = (steps, fn) => (steps ?? []).some((s) => someNode(s.expr, fn) || inSteps(s.children, fn) || inSteps(s.otherwise, fn));
// Every node under a value or under steps, each once.
const eachNode = (n, out = []) => { if (!n || typeof n !== 'object') return out; if (Array.isArray(n)) { for (const x of n) eachNode(x, out); return out; } if (n.kind) out.push(n); for (const [k, v] of Object.entries(n)) if (k !== 'scope' && v && typeof v === 'object') eachNode(v, out); return out; };
const stepNodes = (steps, out = []) => { for (const s of steps ?? []) { eachNode(s.expr, out); stepNodes(s.children, out); stepNodes(s.otherwise, out); } return out; };
/** As inSteps, but not where the loop is left right after (a change made then is never gone through). */
const leaves = (s) => s?.expr?.jump === 'break' || ['return', 'throw'].includes(s?.expr?.kind) || s?.kind === 'return' || /^(?:break|return\b|raise\b)/.test(String(s?.code ?? '').trim());
const goingOn = (steps, fn) => (steps ?? []).some((s, i) => (someNode(s.expr, fn) && !steps.slice(i + 1).some(leaves)) || goingOn(s.children, fn) || goingOn(s.otherwise, fn));

/** What a translation assumes when it prints a value that may be None. */
export const NOTHING_SAID = 'a value that is nothing is printed as "nothing" (Python prints None)';
/** What a translation assumes when it prints a value that Python and Core write differently. */
export const YES_NO_SAID = 'yes and no are printed where Python prints True and False';
export const DECIMAL_SAID = 'a decimal number is printed as Core writes it (2 where Python prints 2.0, 0.3 where Python prints 0.30000000000000004)';
export const TUPLE_SAID = 'a tuple is printed in square brackets, like a list (Python prints (1, 2))';
export const QUOTES_SAID = 'text inside a list, set or map is printed without quotes (Python prints [\'a\'])';
export const SET_SAID = 'a set is printed in the order its items were added, and an empty set as {} (Python keeps its own order and prints set())';
export const OBJECT_SAID = 'an object is printed as Core writes it, with its fields (Python prints its class and where it is kept)';
export const INSIDE_SAID = 'what a printed list, set or map holds is whole numbers (Core writes other values in its own way: a for \'a\', yes for True, 2 for 2.0)';
export class PyPrinter extends FunctionPrinter {
  constructor(fn, own, src, o = {}) {
    super(fn, own, src, o);
    this.helpers = o.helpers ?? new Map();
    this.k = o.kinds ?? null;
    this.classes = o.classes ?? new Map(); // class name -> { core, fields: Map(python -> core), init, methods }
    this.imports = o.imports ?? new Map();
    this.globalNames = o.globalNames ?? new Set();
    this.recordNames = o.recordNames ?? null; // record names a value may share (lower case -> as written), or null
    this.beside = o.beside ?? new Set(); // the ones a value does share
    this.from = o.from ?? null; // Java, C#, or TypeScript written as Python first (c-python.mjs)
    this.scope = this.k?.scopes.get(fn) ?? null;
    this.inner = [];
    if (this.scope) this.nameScope(this.scope, true);
  }

  // ── names ──

  /** The Core name of each Python name in a function and the functions inside it: no two that Core would read as one. */
  nameScope(sc, root = false) {
    sc.names = new Map();
    const taken = new Set(this.globalNames);
    const outer = new Set();
    for (let p = sc.parent; p; p = p.parent) for (const n of p.names?.values() ?? []) { taken.add(n.toLowerCase()); outer.add(n.toLowerCase()); }
    const params = new Set(sc.params.map((p) => p.name));
    const used = new Set();
    for (const id of sc.vars.keys()) {
      let n = id === '_' ? '_' : coreName(id, root ? this.locals : new Set(sc.vars.keys())); // (a part nobody reads keeps the author's blank)
      const base = n;
      // (An input of an inner function may have the name of an outer value: it hides it, as in Python.)
      // (A value may have the name of a record, node beside Node: see besideRecord.)
      const free = (x) => !used.has(x.toLowerCase()) && ((this.besideRecord(x) && (params.has(id) || !outer.has(x.toLowerCase()))) || (params.has(id) ? !this.globalNames.has(x.toLowerCase()) : !taken.has(x.toLowerCase())));
      for (let k = 2; !free(n); k++) n = `${base === '_' ? '_' : base.replace(/_$/, '')}${/\d$/.test(base) ? '_' : ''}${k}`;
      used.add(n.toLowerCase());
      if (this.besideRecord(n)) this.beside.add(n.toLowerCase());
      sc.names.set(id, n);
    }
    for (const [id, f] of sc.funcs) {
      let n = coreName(id); const base = n;
      for (let k = 2; used.has(n.toLowerCase()) || taken.has(n.toLowerCase()) || this.clashes(f, n); k++) n = k === 2 && /^[A-Za-z]+( [A-Za-z]+)*$/.test(base) ? `${base} step` : `${base.replace(/_$/, '')}${k}`;
      used.add(n.toLowerCase());
      sc.names.set(`def ${id}`, n);
      f.core = n;
    }
    for (const f of sc.funcs.values()) this.nameScope(f);
  }
  /**
   * May a value have this name although a record has it too? Core tells them apart by where they stand: a record is
   * named after "a", "an" or "new", in a kind, or right before "with"; a value's name is everywhere else. So `node`
   * stays `node` beside the record Node. Not when both are written the same way (the check after printing, in
   * from-python.mjs, could not tell which one a line means), and not when the name is also a function's or a module
   * value's.
   */
  besideRecord(n) { const r = this.recordNames?.get(n.toLowerCase()); return r !== undefined && r !== n; }
  /** Does this function, or one inside it, have a value of this name? */
  clashes(sc, n) { return [...sc.vars.keys()].some((id) => coreName(id).toLowerCase() === n.toLowerCase()) || [...sc.funcs.values()].some((f) => this.clashes(f, n)); }

  lookupName(id) { for (let s = this.scope; s; s = s.parent) { if (s.names?.has(id) && s.vars.has(id)) return s.names.get(id); } return null; }
  innerFunc(id) { for (let s = this.scope; s; s = s.parent) { if (s.funcs.has(id)) return s.funcs.get(id); if (s.vars.has(id)) return null; } return null; }
  named(id) {
    const n = this.lookupName(id);
    if (n !== null) return n;
    return super.named(id);
  }
  isLocal(id) { return this.lookupName(id) !== null || !!this.innerFunc(id); }
  builtin(id) { return !this.isLocal(id) && super.builtin(this.imports.has(id) ? `\u0000${id}` : id); }
  /** What a called name is: Python's own function, or one from the standard library that this file imports. */
  library(e) {
    const c = e.callee;
    if (c?.kind === 'name') { if (this.isLocal(c.name) || this.own.has(c.name) || this.classes.has(c.name)) return null; if (this.imports.has(c.name)) return this.imports.get(c.name); return this.builtin(c.name) ? c.name : null; }
    if (c?.kind === 'member' && c.object.kind === 'name' && this.imports.has(c.object.name) && !this.isLocal(c.object.name)) return `${this.imports.get(c.object.name)}.${c.property}`.replace(/^(?:heapq|collections)\./, '');
    return null;
  }

  // Keep library operations visible in the translated file. They use only
  // existing Core operations, so every backend can run the same implementation.
  helper(base, body) {
    const name = this.freshItem(base);
    this.helpers.set(name, `To ${name} with ${body}`);
    return name;
  }

  formatted(p, item) {
    const width = /^0([1-9][0-9]{0,2})d$/.exec(p.format ?? '');
    if (!width || p.conversion || p.spec || !this.sure(p.expr)) return null;
    const fn = this.helper('pad digits', padDigits);
    return `${fn} with ${this.item(p.expr, item)} and ${width[1]}`;
  }

  // ── kinds ──

  kindOf(e) { return this.k ? this.k.of(e) : { k: null }; }
  kind(e) { return this.kindOf(e).k; }
  isWhole(e) { const k = this.kindOf(e); return k.k === 'num' && !k.dec; }
  fieldOf(cls, f) { return this.classes.get(cls)?.fields.get(f) ?? null; }

  // ── the function ──

  inputName(p) { return this.lookupName(p) ?? super.inputName(p); }
  /**
   * __len__ of a class that is a record here: len(stack) calls it, and "if stack:" asks whether it gives 0, and both
   * are printed as that call. Iterator operations can also be called directly. Other special methods stay refused.
   */
  saysSpecial(f) { return ['__len__', '__iter__', '__next__'].includes(f.name) && !!this.classes.get(f.method?.cls) && (f.inputs ?? []).length === 1 && !f.method.decorated; }
  /** print(point) of a @dataclass: Python writes Point(x=1, y=2) and Core writes Point(x: 1, y: 2), so it is not printed. */
  printable(args) {
    const data = (k, deep = 0) => !!k && ((k.k === 'record' && !!this.classes.get(k.cls)?.byContent) || (deep < 3 && ((['list', 'set', 'map'].includes(k.k) && data(k.of?.at, deep + 1)) || (k.k === 'tuple' && (k.items ?? []).some((i) => data(i.at, deep + 1))))));
    for (const a of args) if (data(this.kindOf(a))) nt('prints an object of a @dataclass, which Python writes as Point(x=1, y=2) and Core as Point(x: 1, y: 2)');
    // print(a, b) where a value is, or may be, None: Python prints None and Core says nothing. The value is the same and
    // the word is not, so it is written down.
    for (const a of args) { const k = this.kindOf(a); if (lit(a)?.type === 'null' || k.k === 'nothing' || k.opt) { this.assume(NOTHING_SAID); break; } }
    // The other values Python and Core write differently (True and yes, 2.0 and 2, (1, 2) and [1, 2], ['a'] and [a]):
    // the value is the same and the text is not, so each difference is written down, for what a list holds too.
    for (const a of args) if (lit(a)?.type !== 'text') this.saidAs(this.kindOf(a), a);
  }
  /** Writes down how a printed value of this kind differs from what Python prints. */
  saidAs(k, e = null, inside = false, deep = 0) {
    if (!k || deep > 4) return;
    if (inside && (k.k === 'nothing' || k.opt)) this.assume(NOTHING_SAID);
    switch (k.k) {
      case 'text': if (inside) this.assume(QUOTES_SAID); return;
      case 'num': if (k.dec) this.assume(DECIMAL_SAID); return;
      case 'bool': this.assume(YES_NO_SAID); return;
      case 'nothing': return;
      case 'tuple': this.assume(TUPLE_SAID); for (const i of k.items ?? []) this.saidAs(i.at ?? i, null, true, deep + 1); if (!k.items && k.of) this.saidAs(k.of.at ?? k.of, null, true, deep + 1); return;
      case 'set': this.assume(SET_SAID); this.saidAs(k.of?.at ?? k.of, null, true, deep + 1); return;
      case 'list': this.saidAs(k.of?.at ?? k.of, null, true, deep + 1); return;
      case 'map': this.saidAs(k.key?.at ?? k.key, null, true, deep + 1); this.saidAs(k.of?.at ?? k.of, null, true, deep + 1); return;
      case 'record': this.assume(OBJECT_SAID); return;
      default:
        // A kind the file does not show: what is inside a list is said in general, and a value on its own by its name.
        if (inside) { this.assume(INSIDE_SAID); return; }
        if (e && lit(e)?.type === 'number') { if (!Number.isInteger(Number(lit(e).value)) || /[.eE]/.test(String(lit(e).raw ?? lit(e).value))) this.assume(DECIMAL_SAID); return; }
        this.assume(`${e?.kind === 'name' ? e.name : 'a value here'} is text or a whole number where it is printed (Core writes other values in its own way: yes for True, 2 for 2.0)`);
    }
  }
  /** The call that len(x) makes for an object of one of the file's classes, or null when the class has no __len__ Core can call. */
  lenOf(e, item = null) {
    const k = this.kindOf(e), m = k.k === 'record' ? this.classes.get(k.cls)?.methods.get('__len__') : null;
    if (!m?.coreName || !this.saysSpecial(m)) return null;
    if (this.fn.method?.self && isName(e, this.fn.method.self)) this.assume(`len(${this.fn.method.self}) is read as ${k.cls}'s own __len__; a subclass that replaces it would run its own version`);
    return `${m.coreName} with ${this.item(e, item)}`;
  }
  print() {
    this.bodyDepth = 1;
    const undo = this.countFromOne();
    try {
      const p = this.fn.ctor ? this.printMaker() : super.print();
      p.info.inner = this.inner;
      return p;
    } finally { for (const [o, k, v] of undo.reverse()) o[k] = v; this.shifted?.clear(); this.oneMore?.clear(); }
  }

  /**
   * A whole-number counter that is only a place in a lists or text (`i = 0` … `while i < len(a)` … `a[i]` … `i += 1`)
   * counts from 1 instead, so `a[i]` reads `a at i`: its start goes up by one, `i < X` becomes `i <= X`, `i >= X`
   * becomes `i > X`, and a number it is compared with goes up by one. Only when every use is one of these. The changes
   * to the parsed function are undone after printing.
   */
  countFromOne() {
    const undo = [], set = (o, k, v) => { undo.push([o, k, o[k]]); o[k] = v; };
    const visits = [];
    const visit = (n, up) => { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) { for (const x of n) visit(x, up); return; } if (n.kind) visits.push({ n, up }); for (const [k, v] of Object.entries(n)) if (k !== 'scope' && v && typeof v === 'object') visit(v, n.kind ? [{ n, k }, ...up] : up); };
    const walk = (steps) => { for (const st of steps ?? []) { visit(st.expr, []); walk(st.children); walk(st.otherwise); } };
    walk(this.fn.steps);
    const inputs = new Set((this.fn.inputs ?? []).map((p) => p.name));
    const finalValue = (a) => { let v = a; while (v?.kind === 'assign' && v.op === '=') v = v.value; return v; };
    const chainNames = (a) => { const out = []; let v = a; while (v?.kind === 'assign' && v.op === '=') { out.push(v.target); v = v.value; } return out; };
    // Where names get a value: i = j = 0 (one value for both), and i, j = 0, len(s) - 1 (one each).
    const sites = [], siteOf = new Map();
    for (const { n, up } of visits) {
      if (n.kind !== 'assign' || n.op !== '=' || up[0]?.n?.kind === 'assign') continue;
      const ts = chainNames(n), v = finalValue(n);
      if (ts.every((t) => t.kind === 'name')) { const site = { names: ts.map((t) => t.name), value: v }; sites.push(site); for (const t of ts) siteOf.set(t, site); continue; }
      if (ts.length === 1 && ts[0].kind === 'array' && v?.kind === 'array' && v.items?.length === ts[0].items?.length && !v.items.some((x) => x.kind === 'spread')) {
        ts[0].items.forEach((t, k) => { if (t.kind === 'name') { const site = { names: [t.name], value: v.items[k], pair: true }; sites.push(site); siteOf.set(t, site); } });
      }
    }
    const candidates = new Set(sites.filter((x) => intOf(x.value) !== null || this.kindOf(x.value).k === 'num').flatMap((x) => x.names));
    // A start that can move up by one: a whole number 0 or more, or a whole-number value that reads no other counter.
    const goodStart = (v) => { const i = intOf(v); if (i !== null) return i >= 0; const k = this.kindOf(v); return k.k === 'num' && !k.dec && pure(v) && !someNode(v, (x) => x.kind === 'name' && candidates.has(x.name)); };
    // i, j = i + 1, j - 1: a step, not a new start.
    const isStep = (x) => x.names.length === 1 && x.value?.kind === 'binary' && ['+', '-'].includes(x.value.op) && isName(x.value.left, x.names[0]) && intOf(x.value.right) !== null;
    const ok = new Set(), tied = [];
    const LEFT = { '<': '<=', '>=': '>' }, RIGHT = { '>': '>=', '<=': '<' };
    for (const name of candidates) {
      if (inputs.has(name) || this.globalNames?.has?.(name)) continue;
      let good = true, places = 0;
      for (const { n, up } of visits) {
        if (!good) break;
        if (n.kind === 'comprehension' || n.kind === 'lambda' || n.kind === 'function') { if (someNode(n, (x) => isName(x, name))) good = false; continue; }
        if (n.kind === 'loop' && n.form !== 'while' && someNode(n.targets, (x) => isName(x, name))) { good = false; continue; }
        if (!isName(n, name)) continue;
        const [p, g] = up;
        if (siteOf.has(n)) { const st = siteOf.get(n); if (!isStep(st) && !goodStart(st.value)) good = false; continue; }
        if (p?.n.kind === 'assign' && p.k === 'target') {
          if (['+=', '-='].includes(p.n.op) && intOf(p.n.value) !== null) continue;
          good = false; continue;
        }
        if (p?.n.kind === 'array' && g?.n.kind === 'assign' && g.k === 'target') { good = false; continue; }
        if (p?.n.kind === 'binary' && sites.some((x) => x.value === p.n && isStep(x) && x.names[0] === name)) continue;
        const placeIn = (u) => u?.n.kind === 'index' && u.k === 'index' && u.n.index?.kind !== 'slice' && this.listLike(u.n.object);
        if (placeIn(p)) { places++; continue; }
        // a[i:] and a[i:j]'s start (the slice adds its own 1); not its end.
        if (p?.n.kind === 'slice' && p.k === 'start' && !p.n.step && g?.n.kind === 'index' && this.listLike(g.n.object)) { places++; continue; }
        if (p?.n.kind === 'binary' && ['+', '-'].includes(p.n.op) && p.k === 'left' && intOf(p.n.right) !== null && placeIn(g)) { places++; continue; }
        if (p?.n.kind === 'compare' && !p.n.chain && !p.n.comparators && (p.k === 'left' || p.k === 'right')) {
          const other = p.k === 'left' ? p.n.right : p.n.left;
          // i < j between two counters keeps its meaning when both move, so they move together or not at all.
          if (other?.kind === 'name' && candidates.has(other.name) && other.name !== name) { tied.push([name, other.name]); continue; }
          if (someNode(other, (x) => x.kind === 'name' && candidates.has(x.name))) { good = false; continue; }
          if (intOf(other) !== null && ['<', '<=', '>', '>=', '==', '!='].includes(p.n.op)) continue;
          if ((p.k === 'left' ? LEFT : RIGHT)[p.n.op]) continue;
          good = false; continue;
        }
        good = false;
      }
      if (good && places > 0) ok.add(name);
    }
    // A start shared by several names (i = j = 0) moves only when every one of them counts from 1.
    for (let changed = true; changed;) { changed = false; for (const [a, b] of tied) if (ok.has(a) !== ok.has(b)) { changed = ok.delete(a) || changed; changed = ok.delete(b) || changed; } for (const x of sites) if (x.names.some((m) => ok.has(m)) && !x.names.every((m) => ok.has(m))) { for (const m of x.names) changed = ok.delete(m) || changed; } }
    if (!ok.size) return undo;
    for (const x of sites) {
      if (!x.names.every((m) => ok.has(m)) || isStep(x)) continue;
      const v = x.value, k = intOf(v);
      if (lit(v) && k !== null) { set(v, 'value', k + 1); set(v, 'raw', String(k + 1)); } else (this.oneMore ??= new Set()).add(v);
    }
    for (const { n } of visits) {
      if (n.kind !== 'compare') continue;
      const side = isName(n.left) && ok.has(n.left.name) ? 'left' : isName(n.right) && ok.has(n.right.name) ? 'right' : null;
      if (!side || (isName(n.left) && ok.has(n.left.name) && isName(n.right) && ok.has(n.right.name))) continue;
      const other = side === 'left' ? n.right : n.left;
      if (intOf(other) !== null) { const l = lit(other) ? other : null; if (l) { set(l, 'value', intOf(other) + 1); set(l, 'raw', String(intOf(other) + 1)); } else set(n, side === 'left' ? 'right' : 'left', { kind: 'literal', type: 'number', value: intOf(other) + 1, raw: String(intOf(other) + 1) }); }
      else set(n, 'op', (side === 'left' ? LEFT : RIGHT)[n.op]);
    }
    this.shifted = new Set(ok);
    return undo;
  }

  /** A class's __init__ that does more than fill in fields: a function that gives the new object back. */
  printMaker() {
    const { cls } = this.fn.method, c = this.classes.get(cls), self = this.fn.method.self;
    const sig = signature(this.src, this.fn.line).inputs.slice(1);
    const name = c.make, ps = [];
    for (const p of sig) { try { ps.push(`${this.named(p.name)}${p.dflt ? ` (${this.fixedDefault(p)} if not given)` : ''}`); } catch (e) { if (!(e instanceof NotTranslated)) throw e; this.notTranslated.push({ line: this.fn.line, code: (this.src[this.fn.line - 1] ?? '').trim(), why: e.message }); return this.refuseWhole([`To ${name}:`], name); } }
    const head = [`To ${name}:`, ...(ps.length ? [`  Receive ${ps.length === 1 ? ps[0] : `${ps.slice(0, -1).join(', ')} and ${ps.at(-1)}`}`] : [])];
    const given = new Map(); // field -> its first value, as Core
    this.selfFields = given;
    let made = false;
    const usesSelf = (x) => someNode(x, (n) => isName(n, self));
    const record = () => `${/^[AEIOU]/i.test(c.core) ? 'an' : 'a'} ${c.core}${c.fields.size ? ` with ${[...c.fields].map(([f, core]) => `${core} ${given.get(f) ?? 'nothing'}`).join(', ')}` : ''}`;
    const make = () => { if (made) return; made = true; this.selfFields = null; this.emit(1, `Set ${this.named(self)} to ${record()}`); };
    for (const st of this.fn.steps) {
      const e = st.expr;
      if (!made && e?.kind === 'assign' && e.op === '=' && e.target.kind === 'member' && isName(e.target.object, self) && !given.has(e.target.property) && e.value.kind !== 'assign') {
        const reads = someNode(e.value, (n) => isName(n, self) && !n.inField);
        // (self.data = [0] * self.size reads a field that was just given: its value is written there.)
        let ok = true;
        const look = (n) => { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) { n.forEach(look); return; } if (n.kind === 'member' && isName(n.object, self)) { if (!given.has(n.property) || !/^[\w .'-]+$/.test(given.get(n.property))) ok = false; return; } if (isName(n, self)) ok = false; for (const [k, v] of Object.entries(n)) if (k !== 'scope') look(v); };
        if (reads) look(e.value);
        if (ok) { try { this.line = st.line; given.set(e.target.property, this.item(e.value)); continue; } catch (x) { if (!(x instanceof NotTranslated)) throw x; make(); this.block([st], 1); continue; } }
      }
      const names = [...given.values()].join(' ');
      if (usesSelf(st.expr) || inSteps(st.children, (n) => isName(n, self)) || inSteps(st.otherwise, (n) => isName(n, self)) || (given.size && someNode(st, (n) => n.kind === 'assign' && n.target?.kind === 'name' && names.includes(this.named(n.target.name)))) || isInner(st)) make();
      this.block([st], 1);
    }
    if (made) this.emit(1, `Give ${this.named(self)}`); else this.emit(1, `Give ${record()}`);
    return { lines: [...head, ...this.lines], info: { name: this.fn.name, coreName: name, line: this.fn.line, exact: !this.notTranslated.length, notTranslated: this.notTranslated, assumptions: this.assumptions } };
  }

  block(steps, depth) {
    // s = int(s): from here to the end of this block, and until s is set again, s is a whole number whatever else it
    // was before. (A name an inner function changes is never counted on.)
    const mine = [];
    (this.wholeScopes ??= []).push(mine);
    try { super.block(steps, depth); } finally { for (const n of mine) this.wholeNow.delete(n); this.wholeScopes.pop(); }
  }
  /** The names a step gives a value, anywhere inside it. */
  setsOf(s) {
    const out = new Set();
    const target = (t) => { if (!t) return; if (t.kind === 'name') out.add(t.name); else if (t.kind === 'array' || t.kind === 'list') (t.items ?? []).forEach(target); else if (t.kind === 'spread') target(t.value); };
    const expr = (e) => { if (!e || typeof e !== 'object') return; if (Array.isArray(e)) { e.forEach(expr); return; } if (e.kind === 'assign') target(e.target); if (e.kind === 'declare') for (const n of e.names ?? []) out.add(n); for (const [k, v] of Object.entries(e)) if (k !== 'scope' && v && typeof v === 'object') expr(v); };
    const walk = (ss) => { for (const x of ss ?? []) { if (x.expr?.kind === 'loop') for (const t of x.expr.targets ?? []) target(t); expr(x.expr); walk(x.children); walk(x.otherwise); } };
    walk([s]);
    return out;
  }
  step(s, d) {
    this.wholeNow ??= new Map();
    if (this.wholeNow.size) for (const n of this.setsOf(s)) this.wholeNow.delete(n);
    const r = this.step1(s, d), e = s.expr;
    if (e?.kind === 'assign' && e.op === '=' && !isInner(s)) {
      this.changedInside ??= (() => { const names = new Set(); const walk = (ss) => { for (const x of ss ?? []) { if (isInner(x)) for (const n of this.setsOf(x)) names.add(n); else { walk(x.children); walk(x.otherwise); } } }; walk(this.fn.steps); return names; })();
      const pairs = e.target.kind === 'name' ? [[e.target, e.value]] : e.target.kind === 'array' && e.value?.kind === 'array' && e.target.items.length === e.value.items?.length ? e.target.items.map((t, i) => [t, e.value.items[i]]) : [];
      for (const [t, v] of pairs) if (t.kind === 'name' && v?.kind === 'call' && this.library(v) === 'int' && (v.args ?? []).length === 1 && v.args[0].kind !== 'named' && v.args[0].kind !== 'spread' && !this.changedInside.has(t.name)) { this.wholeNow.set(t.name, true); this.wholeScopes?.at(-1)?.push(t.name); }
    }
    return r;
  }
  step1(s, d) {
    if (d === this.bodyDepth) this.stepStart = this.lines.length;
    if (isInner(s)) return this.innerFunction(s, d);
    const e = s.expr;
    // (a, = pair takes the one value out; written without the comma it would be the whole pair.)
    const alone = (t) => t?.kind === 'array' && (t.items.length === 1 || t.items.some(alone));
    if ((e?.kind === 'assign' && alone(e.target)) || (e?.kind === 'loop' && (e.targets ?? []).some(alone)) || this.takesOne(s.line)) nt('takes the one value out of a list by its place (a, = xs)');
    if (e?.kind === 'declare') { if (e.scope === 'nonlocal') return undefined; nt(`${e.scope} lets the function change a value of the file, which Core cannot do`); }
    if (e?.kind === 'jump' || s.kind === 'jump') {
      if (e.jump === 'break') return this.emit(d, 'Leave the loop');
      if (e.jump === 'continue') return this.emit(d, 'Skip to the next one');
    }
    if (e?.kind === 'delete') return this.remove(e.target, d);
    if (e?.kind === 'literal' && e.type === 'text') return undefined; // a docstring
    if (/^(?:from\s+(?:heapq|math|collections|bisect|typing)\s+)?import\s/.test(String(s.code ?? ''))) return undefined;
    if (e?.kind === 'return' && e.value) {
      if (this.fn.ctor) nt('a value given back while an object is set up');
      return this.emit(d, `Give ${this.value(e.value)}`);
    }
    if (e?.kind === 'return' && this.fn.ctor) return this.emit(d, `Give ${this.named(this.fn.method.self)}`);
    if (e?.kind === 'throw' && e.value) {
      const v = e.value;
      if (v.kind === 'name') return this.emit(d, `Stop with "${v.name}"`);
      if (v.kind === 'call' && v.args?.length === 1 && v.args[0].kind !== 'named') { const x = this.value(v.args[0]); return this.emit(d, `Stop with ${this.kind(v.args[0]) === 'text' ? x : `"{${x}}"`}`); }
    }
    return super.step(s, d);
  }

  /** for a, in xs (also inside [… for a, in xs]): each item is taken apart into one value. */
  takesOne(line) {
    let t = '', n = 0;
    for (let i = line - 1; i >= 0 && i < this.src.length && i < line + 60; i++) {
      const l = this.src[i].replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""').replace(/#.*$/, ''); t += `${l} `;
      for (const c of l) { if ('([{'.includes(c)) n++; else if (')]}'.includes(c)) n--; }
      if (n <= 0) break;
    }
    return /\bfor\s+(?:\w+\s*,|\(\s*\w+\s*,\s*\)|\[\s*\w+\s*,?\s*\])\s*in\b/.test(t);
  }
  innerFunction(s, d) {
    const f = this.scope.funcs.get(s.expr.name);
    const sig = signature(this.src, s.line);
    if (sig.inputs.some((p) => p.name.startsWith('*'))) nt(`${s.expr.name} takes *args or **kwargs, which Core does not have`);
    for (let i = s.line - 2; i >= 0 && /^\s*@/.test(this.src[i]); i--) nt(`${s.expr.name} has a decorator (${this.src[i].trim()}), which changes what it does`);
    const missed = this.notTranslated.length;
    f.uses ??= new Set([...namesUsed(s.children)].filter((n) => !f.names.has(n)));
    if (d !== this.bodyDepth) {
      // Written inside a loop or a condition: Core keeps it just before that loop. It means the same there: it
      // uses the names as they are when it is called, and nothing can call it earlier.
      const before0 = this.lines.length;
      const was0 = this.bodyDepth, to = this.stepStart ?? 0, at = was0;
      this.bodyDepth = d;
      try { this.innerFunction(s, d); } finally { this.bodyDepth = was0; }
      const moved = this.lines.splice(before0).map((l) => l.slice(2 * (d - at)));
      // A name it uses that the loop itself sets first is made before it, with nothing in it yet.
      const first = [];
      for (const n of f.uses ?? []) {
        const core = this.scope.names.get(n);
        if (!core || !this.lines.slice(to).some((l) => l.trim().startsWith(`Set ${core} to `) || (/^For each /.test(l.trim()) && new RegExp(`^For each (?:[\\w ]+, )*(?:[\\w ]+ and )?${core}(?:,| and | in | from | below )`).test(l.trim()))) || this.lines.slice(0, to).some((l) => l.trim().startsWith(`Set ${core} to `))) continue;
        // (Nothing reads it before the loop sets it. A number or a text starts as one, so "limit + 1" inside the function
        // is still a sum of numbers to the checker.)
        const kn = this.k?.lookup(this.scope, n)?.at ?? {};
        first.push(`${'  '.repeat(at)}Set ${core} to ${kn.opt ? 'nothing' : kn.k === 'num' ? (kn.dec ? '0.0' : '0') : kn.k === 'text' ? '""' : 'nothing'}`);
      }
      this.lines.splice(to, 0, ...first, ...moved);
      return undefined;
    }
    this.emit(d, `To ${f.core}:`);
    const ps = sig.inputs.map((p) => `${f.names.get(p.name)}${p.dflt ? ` (${this.fixedDefault(p)} if not given)` : ''}`);
    if (ps.length) this.emit(d + 1, `Receive ${ps.length === 1 ? ps[0] : `${ps.slice(0, -1).join(', ')} and ${ps.at(-1)}`}`);
    const was = [this.scope, this.bodyDepth];
    this.scope = f; this.bodyDepth = d + 1;
    const before = this.lines.length;
    try { this.block(s.children, d + 1); } finally { [this.scope, this.bodyDepth] = was; }
    if (this.lines.length === before) this.emit(d + 1, 'Give nothing');
    this.inner.push({ name: s.expr.name, coreName: f.core, line: s.line, inside: this.fn.name, exact: this.notTranslated.length === missed, notTranslated: [], assumptions: [] });
    return undefined;
  }
  fixedDefault(p) {
    const v = parseExpr(p.dflt, 'python');
    if (!v || !(v.kind === 'literal' || intOf(v) !== null)) nt(`the default for ${p.name} is not a fixed value`);
    return super.value.call(this, v);
  }

  blockOrNothing(steps, d) {
    const before = this.lines.length;
    this.block(steps, d);
    if (this.lines.length === before) nt('an empty block (pass) inside a condition or loop, which Core does not have');
  }

  branch(s, d, isElse) {
    // if …: pass / else: … means the second part, when the condition is not so.
    if (!isElse && (s.children ?? []).every((c) => c.expr?.kind === 'pass') && s.otherwise?.length && !s.otherwise[0].elseIf && !s.negate) return super.branch({ ...s, negate: true, children: s.otherwise, otherwise: [] }, d, isElse);
    return super.branch(s, d, isElse);
  }

  // ── setting values ──

  assign(e, d) {
    let v = e.value;
    const targets = [e.target];
    while (v?.kind === 'assign' && v.op === '=') { targets.push(v.target); v = v.value; } // a = b = 0
    if (e.op !== '=') return this.augmented(e, d);
    if (targets.length > 1) {
      if (targets.some((t) => t.kind !== 'name')) {
        if ((v.kind === 'literal' || (v.kind === 'name' && ['num', 'text', 'bool'].includes(this.kind(v)) && !targets.some((t) => isName(t, v.name)))) && targets.every(pure)) { for (const t of targets) this.emit(d, `Set ${this.place(t)} to ${this.value(v)}`); return undefined; }
        if (!targets.every((t) => ['name', 'member'].includes(t.kind) && pure(t))) nt('several values set at once that are not all plain names or fields');
        const places = targets.map((t) => this.place(t));
        this.emit(d, `Set ${places[0]} to ${this.value(v)}`);
        for (const p of places.slice(1)) this.emit(d, `Set ${p} to ${places[0]}`);
        return undefined;
      }
      const simple = v.kind === 'literal' || (pure(v) && ['num', 'text', 'bool'].includes(this.kind(v)));
      const names = targets.map((t) => this.named(t.name));
      if (simple) return this.emit(d, `Set ${names.join(', ')} to ${names.map(() => this.item(v)).join(', ')}`);
      this.emit(d, `Set ${names[0]} to ${this.value(v)}`);
      for (const n of names.slice(1)) this.emit(d, `Set ${n} to ${names[0]}`); // the same list, not a copy
      return undefined;
    }
    const t = e.target;
    if (v.kind === 'call' && v.callee?.kind === 'member' && v.callee.property === 'setdefault' && v.args.length === 2 && this.kind(v.callee.object) === 'map' && pure(v.args[0]) && pure(v.callee.object)) {
      const M = this.owner(v.callee.object), k0 = paren(this.value(v.args[0]));
      this.emit(d, `When ${k0} is not in ${M}:`);
      this.emit(d + 1, `Set ${noteEntry(this.entry(M, k0), false)} to ${this.value(v.args[1])}`);
      return this.emit(d, `Set ${this.place(t)} to ${this.entry(M, k0)}`);
    }
    if (v.kind === 'object' && t.kind === 'name' && this.kindOf(v).of?.at.k === 'mixed' &&
        v.entries.every((x) => lit(x.key) && lit(x.value))) {
      const map = this.named(t.name);
      this.emit(d, `Set ${map} to an empty map`);
      for (const entry of v.entries) this.emit(d, `Set ${this.entry(map, this.value(entry.key))} to ${this.value(entry.value)}`);
      return;
    }
    if (t.kind === 'array' || t.kind === 'list') return this.unpack(t, v, d);
    if (t.kind === 'index' && t.index?.kind === 'slice') return this.setPart(t, v, d);
    if (t.kind === 'name' && v.kind === 'call' && this.library(v) === 'itertools.count' && !v.args.length) {
      const nodes = stepNodes(this.fn.steps), reads = new Set(nodes.filter((x) => x.kind === 'call' &&
        this.library(x) === 'next' && x.args.length === 1).map((x) => x.args[0]));
      if (nodes.some((x) => x !== t && isName(x, t.name) && !reads.has(x))) nt('a counting iterator used outside next()');
      (this.counters ??= new Set()).add(t.name);
      return this.emit(d, `Set ${this.named(t.name)} to [0]`);
    }
    if (t.kind === 'name' && v.kind === 'call' && this.library(v) === 'heappop') return this.emit(d, `Set ${this.named(t.name)} to ${this.value(v)}`);
    return this.emit(d, `Set ${this.place(t)} to ${this.value(v)}`);
  }
  /** xs[:] = ys, xs[k:] = ys, and xs[j:j + 1] = [a, b]: the same list, with other items. */
  setPart(t, v, d) {
    const { start, end, step } = t.index, o = this.owner(t.object);
    if (step || this.kind(t.object) !== 'list' || !pure(t.object) || !pure(start) || !pure(end)) nt('setting this part of a list has no Core form yet');
    if (!end) {
      const n = this.freshName('new items');
      this.emit(d, `Set ${n} to ${paren(this.value(v))} as list`);
      this.emit(d, `Repeat while (the count of ${o}) is more than ${start ? paren(this.value(start)) : '0'}:`);
      this.emit(d + 1, `Remove the last from ${o}`);
      return this.emit(d, `Add each of ${n} to ${o}`);
    }
    const from = start ?? { kind: 'literal', type: 'number', value: 0, raw: '0' };
    const width = sameExpr(from, end) ? 0 : intOf(from) !== null && intOf(end) !== null && intOf(from) >= 0 && intOf(end) >= 0 ? Math.max(0, intOf(end) - intOf(from)) : end.kind === 'binary' && end.op === '+' && sameExpr(end.left, from) && intOf(end.right) > 0 ? intOf(end.right) : null;
    if (width === 0 && v.kind !== 'array' && this.kind(v) === 'list') { const n = this.freshName('item'); this.emit(d, `For each ${n} in ${paren(this.value(v))} reversed:`); return this.emit(d + 1, `Insert ${n} at ${paren(this.plus(from, 1))} in ${o}`); }
    const base = t.object.kind === 'name' ? t.object.name : null;
    if ((width === null || v.kind !== 'array') && base && this.kind(v) === 'list' && !someNode([from, end], (n) => isName(n, base))) {
      // Any other part: the old items go, and the new ones come in at the same place.
      const n = this.freshName('new items'), x = this.freshName('item'), A = paren(this.plus(from, 1));
      this.assume('the part of the list that is set is there, its start not after its end (Core stops if it is not)');
      this.emit(d, `Set ${n} to ${paren(this.value(v))} as list`);
      this.emit(d, `Repeat ${paren(`${paren(this.value(end))} - ${paren(this.value(from))}`)} times:`);
      this.emit(d + 1, `Remove item ${A} from ${o}`);
      this.emit(d, `For each ${x} in ${n} reversed:`);
      return this.emit(d + 1, `Insert ${x} at ${A} in ${o}`);
    }
    if (width === null || v.kind !== 'array' || v.items.some((x) => x.kind === 'spread' || !pure(x))) nt('setting this part of a list has no Core form yet');
    this.assume('the part of the list that is set is there (Core stops if it is not)');
    const at = (i) => paren(this.plus(from, i + 1));
    v.items.forEach((x, i) => this.emit(d, i < width ? `Set ${this.entry(o, at(i))} to ${this.value(x)}` : `Insert ${this.item(x)} at ${at(i)} in ${o}`));
    for (let i = v.items.length; i < width; i++) this.emit(d, `Remove item ${at(v.items.length)} from ${o}`);
    return undefined;
  }
  unpack(t, v, d) {
    const items = t.items ?? [];
    if (items.some((x) => x.kind === 'spread')) nt('a name that takes all the rest (*rest) has no Core form yet');
    let values = (v.kind === 'array' && v.form === 'tuple') || (v.kind === 'array' && v.items.length === items.length) ? v.items : null;
    if (v.kind === 'call' && this.library(v) === 'divmod' && v.args.length === 2) values = [{ kind: 'binary', op: '//', left: v.args[0], right: v.args[1], of: 1 }, { kind: 'binary', op: '%', left: v.args[0], right: v.args[1], of: 1 }];
    // A nested group, (a, b), c = …: it gets a name of its own first.
    const later = [];
    const places = items.map((x) => {
      if (x.kind !== 'array') return this.place(x);
      const n = this.freshName('pair');
      later.push(() => this.emit(d, `Set ${x.items.map((y) => (y.kind === 'array' ? nt('a name list inside a name list inside another') : this.place(y))).join(', ')} to ${n}`));
      return n;
    });
    if (values && values.length !== items.length) nt('a different number of names and values');
    // a[i], a[j] = a[j], a[i]: the two trade values, which is what "Swap … with …" means.
    const said = values ? values.map((x) => this.item(x)) : null, bare = (x) => x.replace(/^\((.*)\)$/, '$1');
    if (said && places.length === 2 && !later.length && bare(said[0]) === places[1] && bare(said[1]) === places[0] && places[0] !== places[1] && !places.some((x) => /\b(?:with|otherwise)\b|"/.test(x))) return this.emit(d, `Swap ${places[0]} with ${places[1]}`);
    this.emit(d, `Set ${places.join(', ')} to ${said ? said.join(', ') : (() => { const x = this.value(v); return /,/.test(x) ? paren(x) : x; })()}`);
    later.forEach((f) => f());
    return undefined;
  }
  /**
   * A name Thunder makes for the items of a list it builds in one value ("item for each item in xs where …"). The name
   * lives only inside that value, so two such values may both say item (never item2): it only stays clear of the
   * author's names and of the names Thunder made for whole steps.
   */
  freshItem(base) { const all = new Set(this.globalNames); for (let s = this.scope; s; s = s.parent) for (const n of s.names.values()) all.add(n.toLowerCase()); let n = base; for (let k = 2; all.has(n) || this.made?.has(n); k++) n = `${base}${k}`; return n; }
  freshName(base) { const all = new Set(this.globalNames); for (let s = this.scope; s; s = s.parent) for (const n of s.names.values()) all.add(n.toLowerCase()); this.made ??= new Set(); let n = base; for (let k = 2; all.has(n) || this.made.has(n); k++) n = `${base}${k}`; this.made.add(n); return n; }

  augmented(e, d) {
    const t = e.target, op = e.op.slice(0, -1), k = this.kind(t);
    const target = t.kind === 'index' && !pure(t.index) ? '' : this.place(t);
    const v = this.value(e.value);
    if (op === '+' && k === 'list') return this.emit(d, `Add each of ${paren(v)} to ${target}`);
    if ((op === '+' || op === '-') && k === 'num' && t.kind !== 'index') { this.floats(e.value, t); return this.emit(d, `${op === '+' ? 'Increase' : 'Decrease'} ${target} by ${v}`); }
    if (k === 'set') nt(`${e.op} changes a set in place, which has no Core form yet`);
    if (t.kind === 'index' && !pure(t.index)) {
      if (!pure(t.object)) nt('a position worked out by a call, used twice');
      const n = this.freshName('place');
      this.emit(d, `Set ${n} to ${this.value(t.index)}`);
      this.scope.names.set(n, n); this.scope.vars.set(n, this.kindOf(t.index));
      const t2 = this.k.adopt({ ...t, index: this.k.adopt({ kind: 'name', name: n }, this.kindOf(t.index)) }, this.kindOf(t));
      return this.augmented({ ...e, target: t2 }, d);
    }
    if (op === '+' && !k) { this.assume(`${target} is a number or text here; for a list, Python adds to the same list`); }
    const sum = this.value({ kind: 'binary', op, left: t, right: e.value });
    // counts[i] += 1, a number kept in a list or a map: "Increase counts at i by 1", when the sum reads the same entry
    // that is changed (an entry read with a value for when it is missing stays written out).
    if ((op === '+' || op === '-') && k === 'num' && t.kind === 'index' && [`(${target}) ${op} ${v}`, `(${target}) ${op} (${v})`].includes(sum)) return this.emit(d, `${op === '+' ? 'Increase' : 'Decrease'} ${target} by ${v}`);
    return this.emit(d, `Set ${target} to ${sum}`);
  }

  place(t) {
    if (t.kind === 'name') return this.named(t.name);
    if (t.kind === 'member') return this.member(t);
    if (t.kind === 'index') return this.indexed(t, null, true);
    return super.place(t);
  }

  remove(t, d) {
    if (t?.kind === 'index' && t.index.kind === 'slice' && !t.index.end && !t.index.step && t.index.start && pure(t) && this.kind(t.object) === 'list') {
      const n = this.freshName('kept'), o = this.owner(t.object);
      this.assume('slice positions are 0 or more (Python counts a negative one from the end)');
      this.emit(d, `Set ${n} to ${this.value(t.index.start)}`);
      this.emit(d, `Repeat while (the count of ${o}) is more than ${n}:`);
      return this.emit(d + 1, `Remove the last from ${o}`);
    }
    if (t?.kind !== 'index' || t.index.kind === 'slice') nt('del of this has no Core form');
    const o = this.owner(t.object);
    if (this.kind(t.object) === 'map') return this.emit(d, `Remove ${paren(this.value(t.index))} from ${o}`);
    if (this.kind(t.object) === 'list') return this.emit(d, `Remove ${this.itemWords(t.object, t.index)} from ${o}`);
    nt('Thunder cannot tell whether this removes a list item or a map entry');
    return undefined;
  }
  /** "the first", "the last", or "item 3": which item is taken from a list. */
  itemWords(obj, idx) { const n = intOf(idx); if (n === 0) return 'the first'; if (n === -1) return 'the last'; return `item ${paren(this.position(obj, idx))}`; }

  callStatement(e, d) {
    const args = e.args ?? [], c = e.callee, lib = this.library(e);
    const pos = args.filter((a) => a.kind !== 'named');
    if (this.from && c?.kind === 'name' && c.name === '__not_read__') nt(String(pos[0]?.value ?? 'this step'));
    if (isName(c, 'print') && this.builtin('print') && args.length === 1 && args[0].kind === 'spread' && this.kind(args[0].value) === 'list') {
      const it = this.freshItem('part');
      this.saidAs(this.kindOf(args[0].value).of?.at);
      return this.emit(d, `say (${it} as text for each ${it} in ${this.value(args[0].value)}) joined with " "`);
    }
    // print(q) of a deque: Python writes deque([1, 2, 3]) and Core says a queue as [1, 2, 3], so the word is written out.
    if (c?.kind === 'name' && c.name === 'print' && this.builtin('print') && pos.length === args.length && !args.some((a) => a.kind === 'spread') && args.some((a) => this.kindOf(a).queue)) {
      if (args.some((a) => this.mixedEnds(this.kindOf(a)))) nt('prints a value that is a list in one place and a deque in another');
      this.printable(args);
      return this.emit(d, `say "${args.map((a) => (lit(a)?.type === 'text' && !a.bytes ? this.textOf(a.value).slice(1, -1) : this.kindOf(a).queue ? `deque({${this.value(a)}})` : `{${this.value(a)}}`)).join(' ')}"`);
    }
    // heapq keeps a list in heap order, and so do these steps, move for move: each compares one path of the list.
    if (lib === 'heappush' && pos.length === 2 && pos.length === args.length) return this.emit(d, `Add ${this.item(pos[1])} to ${this.owner(pos[0])} in heap order`);
    if (['heapreplace', 'heappushpop'].includes(lib) && pos.length === 2 && pos.length === args.length) return this.emit(d, `Remove the smallest from ${this.owner(pos[0])} ${lib === 'heappushpop' ? 'after' : 'before'} adding ${this.item(pos[1])} in heap order`);
    if (lib === 'heapify' && pos.length === 1 && pos.length === args.length) return this.emit(d, `Put ${this.owner(pos[0])} in heap order`);
    if (lib === 'heappop' && pos.length === 1 && pos.length === args.length) return this.emit(d, `Remove the smallest from ${this.owner(pos[0])} in heap order`);
    // insort(xs, x): the place found by halving, then the item put there (after any that equal it; insort_left: before them).
    if (['bisect.insort', 'bisect.insort_right', 'bisect.insort_left'].includes(lib)) {
      if (pos.length !== 2 || pos.length !== args.length) nt('insort with more than a list and a value');
      if (!pure(pos[0]) || !pure(pos[1])) nt('insort() of a computed value');
      const xs = this.owner(pos[0]);
      return this.emit(d, `Insert ${this.item(pos[1])} at (count ${lib.endsWith('left') ? 'below' : 'at most'} ${this.item(pos[1])} in sorted ${xs}) + 1 in ${xs}`);
    }
    // counts.update(words): one more for each item, in one pass.
    if (c?.kind === 'member' && !lib && c.property === 'update' && this.kindOf(c.object).k === 'map' && this.kindOf(c.object).zero === 'num' && pos.length === 1 && pos.length === args.length && ['list', 'text', 'tuple'].includes(this.kind(pos[0]))) {
      if (!pure(c.object)) nt('update() of a computed counter');
      const x = this.freshName('item'), M = this.owner(c.object), at = this.entry(M, x);
      this.emit(d, `For each ${x} in ${this.value(pos[0])}:`);
      return this.emit(d + 1, `Set ${at} to (${at} otherwise 0) + 1`);
    }
    if (c?.kind === 'member' && !lib && ['append', 'add', 'extend', 'appendleft', 'update'].includes(c.property)) {
      // m.setdefault(key, []).append(x), or m[key].append(x) on a defaultdict: the entry first, when it is missing.
      const o = c.object, sd = o.kind === 'call' && o.callee?.kind === 'member' && o.callee.property === 'setdefault' && o.args.length === 2;
      const mp = sd ? o.callee.object : o.kind === 'index' && !o.sure && ['list', 'set'].includes(this.kindOf(o.object).zero) ? o.object : null;
      if (mp) {
        const key = sd ? o.args[0] : o.index;
        if (!pure(mp)) nt('an entry worked out by a call, used twice');
        const M = this.owner(mp);
        let k0 = paren(this.value(key));
        if (!pure(key)) { const n = this.freshName('key'); this.emit(d, `Set ${n} to ${this.value(key)}`); this.scope.names.set(n, n); this.scope.vars.set(n, this.kindOf(key)); k0 = n; return this.withKey(e, mp, k0, M, o, d, n); }
        this.emit(d, `When ${k0} is not in ${M}:`);
        this.emit(d + 1, `Set ${noteEntry(this.entry(M, k0), false)} to ${sd ? this.value(o.args[1]) : this.kindOf(mp).zero === 'set' ? 'an empty set' : '[]'}`);
        return this.callStatement({ ...e, callee: { ...c, object: this.k.adopt({ kind: 'index', object: mp, index: key, sure: true }, this.kindOf(o)) } }, d);
      }
    }
    // row_for(u).append(x): the list a function of the file gives back, by a name of its own.
    if (c?.kind === 'member' && !lib && c.object.kind === 'call' && c.object.callee?.kind === 'name' && (this.own.has(c.object.callee.name) || this.innerFunc(c.object.callee.name)) && (this.kind(c.object) === 'list' || (!this.kind(c.object) && c.property === 'append')) && ['append', 'extend', 'insert', 'pop', 'sort', 'reverse', 'clear'].includes(c.property)) {
      const n = this.freshName('row'); this.emit(d, `Set ${n} to ${this.value(c.object)}`); this.scope.names.set(n, n); const k = this.kindOf(c.object).k ? this.kindOf(c.object) : { k: 'list' }; this.scope.vars.set(n, k);
      return this.callStatement({ ...e, callee: { ...c, object: this.k.adopt({ kind: 'name', name: n }, k) } }, d);
    }
    // self.append(x) is the class's own append, when it has one.
    const ownMethod = c?.kind === 'member' && isName(c.object, this.fn.method?.self) && this.classMethods?.has(c.property);
    if (c?.kind === 'member' && !ownMethod && !this.methodOf(e) && !lib) {
      const o = c.object, k = this.kind(o), m = c.property, own = () => this.owner(o);
      if (args.some((a) => a.kind === 'spread')) nt('*args in a call has no Core form');
      if (m === 'append' && pos.length === 1) {
        return this.emit(d, `Add ${this.item(pos[0])} to ${own()}`);
      }
      // A deque is a queue: quick at both ends. appendleft puts one item in front; extendleft puts each in front in
      // turn, so the last one given ends up first, as in Python.
      // A list that is not a deque (a Java ArrayDeque or LinkedList arrives as one) keeps the list's front insert.
      if (m === 'appendleft' && pos.length === 1 && (k === 'list' || !k)) return this.emit(d, this.kindOf(o).queue ? `Add ${this.item(pos[0])} to the front of ${own()}` : `Insert ${this.item(pos[0])} at 1 in ${own()}`);
      if (m === 'extendleft' && pos.length === 1 && (k === 'list' || !k) && this.kindOf(o).queue) return this.emit(d, `Add each of ${paren(this.value(pos[0]))} to the front of ${own()}`);
      if (k === 'list' && this.kindOf(o).queue) {
        // q.rotate(n): n times the last item goes to the front (n below 0: the first to the back). Nothing happens to an empty deque.
        if (m === 'rotate') {
          const n = pos.length ? intOf(pos[0]) : 1;
          if (n === null || pos.length > 1) nt('rotate() by a number that is worked out has no Core form');
          if (n === 0) nt('rotate(0) changes nothing');
          const turn = n > 0 ? `Add the last taken from ${own()} to the front of ${own()}` : `Add the first taken from ${own()} to ${own()}`;
          this.emit(d, `When ${own()} is not empty:`);
          if (Math.abs(n) === 1) return this.emit(d + 1, turn);
          this.emit(d + 1, `Repeat ${Math.abs(n)} times:`);
          return this.emit(d + 2, turn);
        }
        if (['insert', 'reverse', 'remove', 'sort'].includes(m)) nt(`${m}() of a deque has no Core form (a queue is changed at its two ends)`);
        // q.popleft(), q.pop(), q.clear(): a queue gives up its first or its last item, and has no "item 1" to remove. Where
        // the file has a name called first (or last), "the first" would be that value, so the step is not written.
        if ((m === 'popleft' || m === 'pop' || m === 'clear') && !pos.length) {
          const w = m === 'popleft' ? 'first' : 'last';
          if ((this.src ?? []).some((l) => new RegExp(`\\b${w}\\b`, 'i').test(String(typeof l === 'string' ? l : l?.text ?? '').replace(/#.*$/, '')))) nt(`takes the ${w} item of a deque where "${w}" is also a word of the file`);
          this.endsKept = true;
          try { if (m === 'clear') { if (o.kind !== 'name') nt('clear() of a deque that is not a plain name'); return this.clear(o, d); } return this.emit(d, `Remove the ${w} from ${own()}`); } finally { this.endsKept = false; }
        }
      }
      if (k === 'list') {
        if (m === 'extend') return this.emit(d, `Add each of ${paren(this.value(pos[0]))} to ${own()}`);
        if (m === 'popleft') return this.emit(d, `Remove the first from ${own()}`);
        if (m === 'pop') return this.emit(d, `Remove ${pos.length ? this.itemWords(o, pos[0]) : 'the last'} from ${own()}`);
        if (m === 'insert') { const n = intOf(pos[0]); if (n !== 0) this.assume('insert() is given a position that is in the list, or just after it (Core stops for any other; Python moves it into range)'); return this.emit(d, `Insert ${this.item(pos[1])} at ${paren(this.position(o, pos[0], true))} in ${own()}`); }
        if (m === 'reverse') return this.emit(d, `Reverse ${own()}`);
        if (m === 'remove') return this.emit(d, `Remove ${this.item(pos[0])} from ${own()}`);
        if (m === 'sort') return this.sortStatement(e, d);
        if (m === 'clear' && o.kind === 'name') return this.clear(o, d);
      }
      if (k === 'set') {
        if (m === 'add') return this.emit(d, `Add ${this.item(pos[0])} to ${own()}`);
        if (m === 'remove') return this.emit(d, `Remove ${this.item(pos[0])} from ${own()}`);
        if (m === 'discard') { if (!pure(pos[0])) nt('discard() of a computed value'); const v = this.item(pos[0]); this.emit(d, `When ${own()} contains ${v}:`); return this.emit(d + 1, `Remove ${v} from ${own()}`); }
        if (m === 'update') return this.emit(d, `Add each of ${paren(this.value(pos[0]))} to ${own()}`);
        if (m === 'clear' && o.kind === 'name') return this.clearSet(o, d);
      }
      if (k === 'map') {
        if (this.kindOf(o).ordered && o.kind === 'name') {
          if (m === 'move_to_end' && args.length === 1 && pos[0]?.kind === 'name') {
            const key = this.value(pos[0]), tmp = this.freshName('moved value');
            this.emit(d, `Set ${tmp} to ${this.entry(own(), key)}`);
            this.emit(d, `Remove ${key} from ${own()}`);
            return this.emit(d, `Set ${this.entry(own(), key)} to ${tmp}`);
          }
          if (m === 'popitem' && args.length === 1 && args[0].kind === 'named' && args[0].name === 'last' && lit(args[0].value)?.value === false) {
            return this.emit(d, `Remove (the first of (the keys of ${own()})) from ${own()}`);
          }
        }
        if (m === 'pop' && pos.length === 1) return this.emit(d, `Remove ${paren(this.value(pos[0]))} from ${own()}`);
        if (m === 'pop' && pos.length === 2 && pure(pos[0])) { const v = paren(this.value(pos[0])); this.emit(d, `When ${own()} contains ${v}:`); return this.emit(d + 1, `Remove ${v} from ${own()}`); }
        if (m === 'setdefault' && pos.length === 2 && pure(pos[0])) { const key = paren(this.value(pos[0])); this.emit(d, `When ${key} is not in ${own()}:`); return this.emit(d + 1, `Set ${noteEntry(`${own()} at ${key}`, false)} to ${this.value(pos[1])}`); }
      }
    }
    const called = this.callOwnFunction(e);
    if (called) return this.emit(d, called);
    { const h = this.callHeld(e); if (h) return this.emit(d, h); }
    return super.callStatement(e, d);
  }
  withKey(e, mp, k0, M, o, d, n) {
    this.emit(d, `When ${k0} is not in ${M}:`);
    const sd = o.kind === 'call';
    this.emit(d + 1, `Set ${noteEntry(this.entry(M, k0), false)} to ${sd ? this.value(o.args[1]) : this.kindOf(mp).zero === 'set' ? 'an empty set' : '[]'}`);
    const key = this.k.adopt({ kind: 'name', name: n }, this.kindOf(sd ? o.args[0] : o.index));
    return this.callStatement({ ...e, callee: { ...e.callee, object: this.k.adopt({ kind: 'index', object: mp, index: key, sure: true }, this.kindOf(o)) } }, d);
  }
  // A set has no last item to take off: each item is removed, going over a list of them (the set itself changes).
  clearSet(o, d) { const it = this.freshName('item'); this.emit(d, `For each ${it} in ${this.named(o.name)} as a list:`); return this.emit(d + 1, `Remove ${it} from ${this.named(o.name)}`); }
  clear(o, d) { this.emit(d, `Repeat while ${this.named(o.name)} is not empty:`); return this.emit(d + 1, `Remove the last from ${this.named(o.name)}`); }
  sortStatement(e, d) {
    const o = this.owner(e.callee.object);
    const rev = (e.args ?? []).find((a) => a.kind === 'named' && a.name === 'reverse');
    if (rev && lit(rev.value)?.type !== 'bool' && this.kind(rev.value) === 'bool') {
      const { key } = this.sortParts(e.args.filter((a) => a !== rev), this.kindOf(e.callee.object).of), by = key ? ` by ${key}` : '';
      this.emit(d, `When ${this.condition(rev.value)}:`); this.emit(d + 1, `Sort ${o}${by} descending`);
      this.emit(d, 'Otherwise:'); return this.emit(d + 1, `Sort ${o}${by}`);
    }
    const { key, down } = this.sortParts(e.args ?? [], this.kindOf(e.callee.object).of);
    return this.emit(d, `Sort ${o}${key ? ` by ${key}` : ''}${down ? ' descending' : ''}`);
  }

  // ── loops ──

  loop(s, e, d) {
    if (s.otherwise?.length) nt('the else of this loop runs only when the loop ends without break, which Core cannot say');
    if (e.form === 'while') {
      const t = e.test ?? e.condition;
      this.emit(d, lit(t)?.type === 'bool' && t.value ? 'Repeat while true:' : `Repeat while ${this.condition(t, s.line)}:`);
      return this.loopBody(s, d, []);
    }
    const targets = e.targets ?? [], it = e.iterable;
    if (this.kind(it) === 'record' && this.classes.get(this.kindOf(it).cls)?.methods.has('__iter__')) {
      nt('a loop over an iterator must request one value at a time. Use list() only when it is safe to take every value');
    }
    // A list that grows or shrinks while a loop goes through it: Python sees the change, Core goes through a copy.
    const over = it?.kind === 'name' ? it.name : null;
    if (over && ['list', null].includes(this.kind(it)) && inSteps(s.children, (n) => n.kind === 'call' && n.callee?.kind === 'member' && isName(n.callee.object, over) && ['append', 'pop', 'insert', 'remove', 'extend', 'popleft', 'appendleft', 'clear'].includes(n.callee.property))) {
      if (targets.length !== 1 || targets[0].kind !== 'name' || inSteps(s.children, (n) => n.kind === 'assign' && isName(n.target, over))) nt(`the loop changes ${over} while going through it, which Core does on a copy`);
      // Items added on the way are visited too, as Python does: go by position.
      const p = this.freshName('place');
      this.emit(d, `Set ${p} to 1`);
      this.emit(d, `Repeat while ${p} is at most (the count of ${this.named(over)}):`);
      return this.loopBody(s, d, [`Set ${this.named(targets[0].name)} to ${this.named(over)} at ${p}`, `Increase ${p} by 1`]);
    }
    // An item set on the way: Python's loop sees it, Core's copy does not. By position, or read again from its place.
    const seq = over ? it : it?.kind === 'call' && it.callee?.kind === 'name' && ['enumerate', 'reversed', 'zip', 'sorted'].includes(this.library(it)) && this.library(it) !== 'sorted' ? it.args : it?.kind === 'call' && it.callee?.kind === 'member' && ['items', 'values'].includes(it.callee.property) ? it.callee.object : null;
    const sets = (n, safe) => goingOn(s.children, (x) => x.kind === 'assign' && x.target?.kind === 'index' && isName(x.target.object, n) && !(safe && isName(x.target.index, safe)));
    const grown = (n) => goingOn(s.children, (x) => x.kind === 'call' && x.callee?.kind === 'member' && isName(x.callee.object, n) && ['append', 'pop', 'insert', 'remove', 'extend', 'popleft', 'appendleft', 'clear', 'sort', 'reverse'].includes(x.callee.property));
    let again = null;
    if (over && ['list', null].includes(this.kind(it)) && targets.length === 1 && targets[0].kind === 'name' && sets(over)) {
      const p = this.freshName('place');
      this.emit(d, `For each ${p} from 1 to the count of ${this.named(over)}:`);
      return this.loopBody(s, d, [`Set ${this.named(targets[0].name)} to ${this.named(over)} at ${p}`]);
    }
    if (over && ['list', null].includes(this.kind(it)) && sets(over)) nt(`the loop sets items of ${over} while going through it, which Core does on a copy`);
    if (seq && !over) {
      const first = targets[0]?.kind === 'name' ? targets[0].name : null, en = Array.isArray(seq) && this.library(it) === 'enumerate';
      for (const x of [].concat(seq)) if (x?.kind === 'name') {
        if (Array.isArray(seq) && grown(x.name)) nt(`the loop changes ${x.name} while going through it, which Core does on a copy`);
        if (!sets(x.name, en && it.args.length > 1 ? null : en || !Array.isArray(seq) ? first : null)) continue;
        if (en && it.args.length === 1 && targets.length === 2 && first && targets[1].kind === 'name') again = `Set ${this.named(targets[1].name)} to ${this.named(x.name)} at (${this.named(first)} + 1)`;
        else nt(`the loop sets items of ${x.name} while going through it, which Core does on a copy`);
      }
    }
    // `for _ in range(n)`: the count is all that matters, so it is `Repeat n times:` (0 or less runs it no times, as in Python).
    if (targets.length === 1 && targets[0].kind === 'name' && /^_+$/.test(targets[0].name) && it?.kind === 'call' && this.library(it) === 'range' && it.args.length >= 1 && it.args.length <= 2 && !again) {
      const [a, b] = it.args.length === 1 ? [null, it.args[0]] : it.args;
      const from = a ? intOf(a) : 0;
      const count = from !== null ? this.plus(b, -from) : `${this.value(b)} - ${paren(this.value(a))}`;
      this.emit(d, `Repeat ${count} times:`);
      return this.loopBody(s, d, []);
    }
    // `for i in range(n)` where i is only ever a place in a list or text: count i from 1, so `xs[i]` is `xs at i`, not
    // `xs at (i + 1)`. Only when i is not changed in the loop or used after it, and the list's kind is known.
    if (!again && targets.length === 1 && targets[0].kind === 'name' && it?.kind === 'call' && this.library(it) === 'range' && it.args.length <= 2 && (it.args.length === 1 || (intOf(it.args[0]) ?? -1) >= 0) && this.onlyPlaces(targets[0].name, s)) {
      const i = targets[0].name, [a, b] = it.args.length === 1 ? [null, it.args[0]] : it.args;
      this.emit(d, `For each ${this.named(i)} from ${a ? intOf(a) + 1 : 1} to ${this.bound(b)}:`);
      (this.shifted ??= new Set()).add(i);
      try { return this.loopBody(s, d, []); } finally { this.shifted.delete(i); }
    }
    const unpacked = again ? [again] : [];
    const names = targets.map((t) => {
      if (t.kind === 'name') return this.named(t.name);
      if (t.kind !== 'array') nt('this loop keeps each item in something other than a name');
      const n = this.freshName('pair');
      unpacked.push(`Set ${t.items.map((y) => (y.kind === 'name' ? this.named(y.name) : nt('a name list inside a name list'))).join(', ')} to ${n}`);
      return n;
    });
    this.emit(d, `For each ${names.length === 2 ? names.join(' and ') : names.join(', ')} ${this.over(it, targets.length)}:`);
    return this.loopBody(s, d, unpacked);
  }
  /** Is every use of the loop's name a place in a list or text (`xs[i]`, `xs[i + 1]`), and is it used nowhere else? */
  onlyPlaces(name, loopStep) {
    const inside = stepNodes(loopStep.children);
    const uses = inside.filter((n) => isName(n, name));
    if (!uses.length) return false;
    if (inside.some((n) => (n.kind === 'assign' || n.kind === 'loop' || n.kind === 'for' || n.kind === 'comprehension') && someNode(n.target ?? n.targets, (x) => isName(x, name)))) return false;
    if (inside.some((n) => n.kind === 'comprehension' || n.kind === 'lambda' || n.kind === 'function')) return false;
    const places = new Set();
    for (const n of inside) {
      if (n.kind !== 'index' || n.index?.kind === 'slice') continue;
      const k = n.index, plain = isName(k, name), moved = k?.kind === 'binary' && ['+', '-'].includes(k.op) && isName(k.left, name) && intOf(k.right) !== null;
      if (!plain && !moved) continue;
      if (!this.listLike(n.object)) return false;
      places.add(plain ? k : k.left);
    }
    if (places.size !== uses.length) return false;
    // Not after the loop: Python's name keeps its last value there. (A loop or a comprehension that sets the same name
    // again does not read it.)
    const binds = (e) => (e?.kind === 'loop' && someNode(e.targets, (x) => isName(x, name))) || (e?.kind === 'comprehension' && (e.clauses ?? []).some((c) => someNode(c.targets, (x) => isName(x, name))));
    const count = (n) => (!n || typeof n !== 'object' ? 0 : Array.isArray(n) ? n.reduce((a, x) => a + count(x), 0) : binds(n) ? 0 : (isName(n, name) ? 1 : 0) + Object.entries(n).reduce((a, [k, v]) => a + (k !== 'scope' && v && typeof v === 'object' ? count(v) : 0), 0));
    const outside = (steps) => (steps ?? []).reduce((a, st) => a + (st === loopStep || binds(st.expr) ? 0 : count(st.expr) + outside(st.children) + outside(st.otherwise)), 0);
    return outside(this.fn.steps) === 0;
  }
  /** Would `obj[k]` print as a place in a list (Python's 0 is Core's 1), as `indexed` decides? */
  listLike(obj) { const k = this.kindOf(obj); return ['list', 'text', 'tuple'].includes(k.k) && !(k.heap && this.from); }
  /** A list in one place and a deque in another: what is said of it must hold for both. */
  mixedEnds(k) { return !!(k.queue && k.plain); }
  /** A heap that came from Java, C#, or TypeScript keeps its items where that language puts them, not where Python's heapq (and Core) does: its order is not read. */
  ownOrder(k) { return !!(k.heap && this.from); }
  loopBody(s, d, first) {
    if (!s.children?.length) nt('the steps inside this loop were not read');
    const before = this.lines.length;
    for (const l of first) this.emit(d + 1, l);
    const was = this.bodyDepth;
    this.block(s.children, d + 1);
    this.bodyDepth = was;
    if (this.lines.length === before) { if ((s.children ?? []).every((c) => c.expr?.kind === 'pass')) this.emit(d + 1, 'Skip to the next one'); else nt('an empty loop'); }
    return undefined;
  }
  /** "in xs" or "from 1 to n": what a loop goes through. */
  over(it, names = 1, last = true) {
    const lib = it?.kind === 'call' ? this.library(it) : null;
    if (lib === 'range') return this.range(it.args, last);
    if (lib === 'reversed' && it.args[0]?.kind === 'call' && this.library(it.args[0]) === 'range' && it.args[0].args.length < 3) {
      const a = it.args[0].args;
      return `from ${this.less(a.at(-1))} down to ${a.length === 2 ? this.value(a[0]) : '0'}`;
    }
    if (it?.kind === 'call' && it.callee?.kind === 'member' && it.callee.property === 'items' && this.kind(it.callee.object) === 'map' && names === 2) return `in ${this.owner(it.callee.object)}`;
    const v = this.value(it);
    if (this.ownOrder(this.kindOf(it))) nt('goes through a heap in the order its own language happens to keep it');
    if (names > 1 && it.kind !== 'call' && this.kind(it) === 'map') nt('a map gives only its keys here');
    if (this.kind(it) === 'set') this.assume('a set gives its items in the order they were added (Python promises no order)');
    const plain = /^the (?:parts|lines|words|keys|values) of (?:\w+|\([^()]*\))$/.test(v); // "in the parts of line" needs no brackets
    return `in ${plain || (it.kind === "call" && ["enumerate", "zip"].includes(lib)) ? v : paren(v)}`;
  }
  range(args, last = true) {
    if (args.length === 3) {
      const step = intOf(args[2]);
      if (step === null) { this.assume(`the step ${this.value(args[2])} is at least 1 (Core stops if it is not)`); return `from ${this.bound(args[0])} to ${this.less(args[1])} by ${paren(this.value(args[2]))}`; }
      if (step === 0) nt('a range with a step of 0 is an error in Python');
      if (step < 0) return `from ${this.bound(args[0])} down to ${this.plus(args[1], 1)}${step === -1 ? '' : ` by ${-step}`}`;
      return this.upTo(intOf(args[0]) === 0 && step === 1 ? null : args[0], args[1], step === 1 ? '' : ` by ${step}`, last);
    }
    return this.upTo(args.length === 2 ? args[0] : null, args.at(-1), '', last);
  }
  /**
   * range(a, b) counts up to b - 1. "below b" says so without the "- 1"; where b is n + 1, "to n" is shorter still.
   * ("below" is read only in the last "for each" of a value, so an earlier one keeps "from … to".)
   */
  upTo(a, b, by, last = true) {
    if (a && intOf(a) === 0) a = null;
    const from = a ? this.bound(a) : '0', to = this.less(b), v = this.value(b);
    const size = (t) => (t.match(/[A-Za-z_]\w*|\d+(?:\.\d+)?|\S/g) ?? []).length;
    const plain = /^(?:(?:the )?count of )?[A-Za-z_][\w ]*$|^\d+$/.test(v) && !/\b(?:in|from|to|by|below|where|when|otherwise|for|and|or|is|are|not|at|with|as)\b/.test(v.replace(/^(?:the )?count of /, ''));
    const sum = b.kind === 'binary' && ['+', '-', '*'].includes(b.op) && !/\b(?:in|from|to|by|below|where|when|otherwise|for|and|or|is|are|not|with|as|shifted|rounded)\b|"/.test(v.replace(/\([^()]*\)/g, '()'));
    const hi = plain || sum ? v : paren(v);
    if (!last || size(to) < size(hi)) return `from ${from} to ${to}${by}`;
    return `${a ? `from ${intOf(a) !== null || /^[A-Za-z_][\w ]*$/.test(this.value(a)) || (a.kind === 'binary' && ['+', '-'].includes(a.op) && !/[()"]/.test(this.value(a)) && !/\b(?:in|from|to|by|below|where|when|otherwise|for|and|or|is|are|not|with|as|at|of)\b/.test(this.value(a))) ? this.value(a) : from} ` : ''}below ${hi}${by}`;
  }
  bound(e) { const v = this.value(e); return /^-?\d+$/.test(v) ? v : paren(v); }
  less(e) { const v = this.plus(e, -1); return v; }

  /** A whole number moved by n: i + 1, n - 1, with what is already added taken into account (i - 1 + 1 is i). */
  plus(e, n) {
    const shifted = (x) => isName(x) && this.shifted?.has(x.name);
    if (shifted(e)) return n === 1 ? this.value(e) : `${this.value(e)} ${n > 1 ? '+' : '-'} ${Math.abs(n - 1)}`;
    if (e?.kind === 'binary' && ['+', '-'].includes(e.op) && shifted(e.left) && intOf(e.right) !== null) {
      const c = (e.op === '+' ? 1 : -1) * intOf(e.right) + n - 1;
      return c === 0 ? this.value(e.left) : `${this.value(e.left)} ${c > 0 ? '+' : '-'} ${Math.abs(c)}`;
    }
    const i = intOf(e);
    if (i !== null) return String(i + n);
    if (e.kind === 'binary' && (e.op === '+' || e.op === '-') && intOf(e.right) !== null) {
      const c = (e.op === '+' ? 1 : -1) * intOf(e.right) + n;
      const l = e.left;
      if (c === 0) return this.value(l);
      const lv = l.kind === 'binary' && (l.op === '+' || l.op === '-') ? this.value(l) : paren(this.value(l));
      return `${lv} ${c > 0 ? '+' : '-'} ${Math.abs(c)}`;
    }
    if (n === 0) return this.value(e);
    const v = this.value(e);
    const loose = e.kind === 'binary' && ['+', '-'].includes(e.op);
    return `${loose ? v : paren(v)} ${n > 0 ? '+' : '-'} ${Math.abs(n)}`;
  }
  /** A Python position (from 0) as Core's (from 1). */
  position(obj, idx) {
    const n = intOf(idx);
    if (n !== null && n < 0) return n === -1 ? `the count of ${paren(this.value(obj))}` : `(the count of ${paren(this.value(obj))}) - ${-n - 1}`;
    const b = back(idx); if (b && this.sure(b)) { if (!pure(obj)) nt('a place counted from the end of a computed list'); if (this.from !== 'csharp') this.assume(FROM_END); return `(the count of ${paren(this.value(obj))}) - ${paren(this.value(b))} + 1`; }
    // xs[len(xs) - 1] is the last one.
    if (n === null && !(idx.kind === 'binary' && idx.op === '-' && idx.left?.kind === 'call' && this.library(idx.left) === 'len')) this.assume(FROM_ZERO);
    if ((!['num', null].includes(this.kind(idx)) || this.kindOf(idx).dec) && !(idx.kind === 'name' && this.wholeNow?.has(idx.name))) nt('this position is not a whole number');
    return this.plus(idx, 1);
  }

  // ── conditions ──

  condition(e, line, item = null) {
    if (e?.kind === 'logic') return this.logic(e, item);
    if (e?.kind === 'not') return this.negated(e.value ?? e.operand ?? e.expr, item);
    if (e?.kind === 'unary' && e.op === 'not') return this.negated(e.value ?? e.operand, item);
    if (isBoolish(e) || e?.kind === 'chain') return this.value(e, item);
    const t = this.truth(e, true, item);
    if (t) return t;
    return super.condition(e, line, item);
  }
  negated(e, item) {
    // not (x in xs) is x not in xs: "x is not in xs", with no bracket.
    if (e?.kind === 'compare' && e.op === 'in' && !e.chain && !e.comparators) return this.compare({ ...e, op: 'not in' }, item);
    const t = e?.kind === 'compare' || e?.kind === 'logic' || e?.kind === 'chain' || e?.kind === 'not' ? null : this.truth(e, false, item);
    if (t) return t;
    return `not ${paren(this.condition(e, null, item))}`;
  }
  /** What "if x" asks of a value of a known kind: is it not empty, not 0, not nothing? Null when the kind is not known. */
  truth(e, yes, item = null) {
    const k = this.kindOf(e);
    if (k.k === 'bool' && !k.opt) { const v = this.value(e, item); const c = e.kind === 'name' || e.kind === 'member' ? v : ['call', 'index'].includes(e.kind) && !/ for (any|every) | is | contains | starts with | ends with /.test(v) ? `${paren(v)} is true` : v; return yes ? c : c === `${paren(v)} is true` ? `${paren(v)} is not true` : `not ${paren(c)}`; }
    const not = yes ? ' not' : '';
    // An untyped subscription in Python may hold a numeric flag, not
    // necessarily a boolean. Membership evaluates the subscription once.
    if (!this.from && !k.k && !k.obj && e.kind === 'index' && e.index?.kind !== 'slice') {
      this.assume('items used as conditions are ordinary Python values with no custom test for emptiness');
      const test = this.helper('truth value', `item:
  Give item is not in [nothing, false, 0, "", [], an empty map, an empty set]`);
      return `(${test} with ${this.item(e, item)}) is ${yes ? 'true' : 'false'}`;
    }
    // (An object whose class has __bool__ or __len__ says itself whether it counts as true.)
    if (k.k === 'record' && this.classes.get(k.cls)?.methods.has('__bool__')) nt('"if" of an object whose class says when it counts as true (__bool__)');
    if (k.k === 'record' && this.classes.get(k.cls)?.methods.has('__len__')) {
      const own = k.opt ? null : this.lenOf(e, item);
      if (!own) nt('"if" of an object whose class says how long it is (__len__): Python counts an empty one as false');
      return `(${own}) is${not} 0`;
    }
    if (k.k === 'record') return `${paren(this.value(e, item))} is${not} nothing`;
    // node.next is read somewhere, so node is an object (of a class from another file) or nothing: Python counts an object as
    // true, unless its class says otherwise.
    if (this.isObject(k)) { const v = this.value(e, item); this.assume(`${v} is nothing or an object that counts as true (a Python class can say its objects are empty, with __len__ or __bool__)`); return `${paren(v)} is${not} nothing`; }
    if (k.opt && ['list', 'map', 'set', 'text', 'num'].includes(k.k) && pure(e)) { const v = paren(this.value(e, item)), w = k.k === 'num' ? '0' : 'empty'; return yes ? `(${v} is not nothing and ${v} is not ${w})` : `(${v} is nothing or ${v} is ${w})`; }
    // (Worked out by a call, so it is asked once: it is neither nothing nor empty.)
    if (k.opt && ['list', 'text', 'num'].includes(k.k) && !k.guessed) { const v = paren(this.value(e, item)), w = k.k === 'num' ? '0' : k.k === 'text' ? '""' : '[]'; return `${v} is${yes ? ' not' : ''} in [nothing, ${w}]`; }
    // (A group of two or three values is never empty, so only nothing counts as false.)
    if (k.opt && k.k === 'tuple' && k.items?.length) { const v = this.value(e, item); this.assume(`${v} is nothing or a group of ${k.items.length} values (Python also counts an empty group or list as false; Core stops when it is taken apart)`); return `${paren(v)} is${not} nothing`; }
    if (k.opt) { if (k.k) nt('this value can be nothing as well as empty or 0, and Python treats them the same here'); return null; }
    // (A kind that is only a careful guess, a list because a position of it is read, is said: Python asks something
    // else of a number or an object in an "if".)
    const guess = (v, what) => { if (k.guessed) this.assume(`${v} is ${what} ("if" asks whether it is ${what === 'a number' ? '0' : 'empty'}; Python asks something else of another kind of value)`); return v; };
    if (['list', 'map', 'set', 'text'].includes(k.k)) return `${guess(paren(this.value(e, item)), k.k === 'text' ? 'text' : `a ${k.k}`)} is${not} empty`;
    if (k.k === 'num') return `${guess(paren(this.value(e, item)), 'a number')} is${not} 0`;
    return null;
  }
  /** An object of a class this file does not have, or nothing: one of its fields is read, and nothing else is known of it. */
  isObject(k) { return !!k.obj && (!k.k || k.k === 'nothing'); }
  /** Can be worked out twice: it changes nothing, or it asks a text, a list, or a map something (not an object of the file's own). */
  twice(e) { if (e?.kind === 'call' && e.callee?.kind === 'member' && ['get', 'strip', 'lstrip', 'rstrip', 'lower', 'upper', 'split', 'replace', 'join', 'find', 'count'].includes(e.callee.property) && ['map', 'text', 'list'].includes(this.kind(e.callee.object))) return this.twice(e.callee.object) && (e.args ?? []).every((a) => this.twice(a)); return pure(e); }
  /** 0 <= i < n, and i >= 0 and i < n: one value between two others, said once ("i is at least 0 and less than n"). */
  bounds(a, b, item) {
    if (!FLIP[a.op] || !FLIP[b.op] || a.op[0] === b.op[0] || !pure(a.left)) return null;
    const [x, y] = [a, b].map((c) => this.compare({ kind: 'compare', ...c }, item)), m = /^(.+) is ((?:at least|at most|more than|less than) .+)$/.exec(y);
    return m && x.startsWith(`${m[1]} is `) ? `${x} and ${m[2]}` : null;
  }
  logic(e, item) {
    const ops = [...(e.operands ?? [])];
    if (e.op === 'and') for (let i = 0; i + 1 < ops.length; i++) {
      const [a, b] = [ops[i], ops[i + 1]]; if (a.kind !== 'compare' || b.kind !== 'compare' || a.chain || b.chain) continue;
      // (Each side as it is written, or turned around: 1 < x is x > 1.)
      const sides = (c) => (FLIP[c.op] ? [c, { op: FLIP[c.op], left: c.right, right: c.left }] : []);
      const same = sides(a).flatMap((p) => sides(b).map((q) => [p, q])).find(([p, q]) => p.left.kind !== 'literal' && sameExpr(p.left, q.left));
      const says = same && this.bounds(same[0], same[1], item); if (says) ops.splice(i, 2, { kind: 'said', says });
    }
    return ops.map((x) => { if (x.kind === 'said') return x.says;  const t = this.condition(x, null, item); return (x.kind === 'logic' && x.op !== e.op) || x.kind === 'chain' || / for (any|every) /.test(t) ? paren(t) : t; }).join(e.op === 'and' ? ' and ' : ' or ');
  }

  // ── values ──

  /** A value among others (an item of a list, one of several values, an input): put in parentheses when it is not one thing. */
  item(e, item = null) { const v = this.value(e, item); return /^(?:nothing|true|false|infinity)$/.test(v) ? v : paren(v); }
  itemValue(e, item = null) { return this.item(e, item); }

  floats(...es) { if (es.some((e) => this.kindOf(e).dec)) this.assume(FLOATS); }

  value(e, item = null) {
    if (this.oneMore?.has(e)) { this.oneMore.delete(e); try { return this.plus(e, 1); } finally { this.oneMore.add(e); } }
    if (!e) nt('a value Thunder did not read');
    switch (e.kind) {
      case 'name':
        { const f = this.functionValue(e.name); if (f) return f; }
        if (this.itemName && e.name === this.itemName) return 'it';
        if (this.classes.has(e.name) && !this.isLocal(e.name)) nt(`uses the class ${e.name} itself as a value`);
        if (this.lookupName(e.name) !== null) return this.lookupName(e.name);
        return super.value(e, item);
      case 'literal':
        if (e.type === 'number') return this.number(e);
        return super.value(e, item);
      case 'member': return this.member(e, item);
      case 'binary': return this.binary(e, item);
      case 'unary': {
        const v = e.value ?? e.operand;
        if (e.op === '-') return `-${paren(this.value(v, item))}`;
        if (e.op === '+') return this.value(v, item);
        if (e.op === '~') return `-${paren(this.value(v, item))} - 1`;
        return super.value(e, item);
      }
      case 'not': return this.negated(e.value ?? e.operand ?? e.expr, item);
      case 'chain': {
        const ops = e.ops, xs = e.operands;
        for (const x of xs.slice(1, -1)) if (!pure(x)) nt('a chained comparison whose middle value is worked out by a call (it would be worked out twice)');
        if (ops.length === 2) { const t = this.bounds({ op: FLIP[ops[0]], left: xs[1], right: xs[0] }, { op: ops[1], left: xs[1], right: xs[2] }, item); if (t) return t; }
        return ops.map((op, i) => this.compare({ kind: 'compare', op, left: xs[i], right: xs[i + 1] }, item)).join(' and ');
      }
      case 'conditional': {
        const a = this.item(e.then, item), b = e.else.kind === 'conditional' ? this.value(e.else, item) : this.item(e.else, item);
        const c = this.condition(e.test, null, item);
        return `${a} when ${/ (?:for (?:each|any|every)|when) /.test(c) ? paren(c) : c} otherwise ${b}`;
      }
      case 'logic': {
        // a or b gives back one of the two values, so it is a yes/no only when both are.
        const ops = e.operands;
        if (ops.every((x) => isBoolish(x) || x.kind === 'chain' || x.kind === 'logic' || this.kind(x) === 'bool')) return this.logic(e, item);
        if (ops.length > 2) return this.value({ ...e, operands: [ops[0], { ...e, operands: ops.slice(1) }] }, item);
        if (ops.length === 2 && !this.twice(ops[0])) nt(`gives back one of two values with "${e.op}", and the first is worked out by a call (it would be worked out twice)`);
        if (ops.length === 2) { const t = this.condition(ops[0], null, item); const [a, b] = [this.item(ops[0], item), this.item(ops[1], item)]; return e.op === 'or' ? `${a} when ${t} otherwise ${b}` : `${b} when ${t} otherwise ${a}`; }
        return super.value(e, item);
      }
      case 'array': case 'list': {
        const items = e.items ?? [];
        if (items.some((x) => x.kind === 'spread')) {
          const parts = []; let run = [];
          for (const x of items) if (x.kind === 'spread') { if (run.length) parts.push(`[${run.join(', ')}]`); run = []; parts.push(paren(`${paren(this.value(x.value, item))} as list`)); } else run.push(this.item(x, item));
          if (run.length) parts.push(`[${run.join(', ')}]`);
          if (e.form === 'set') return `a set of (${parts.join(' + ')})`;
          return parts.join(' + ');
        }
        const vs = items.map((x) => this.item(x, item));
        if (e.form === 'set') return vs.length ? `{${vs.join(', ')}}` : 'an empty set';
        if (e.form === 'tuple' && vs.length > 1) return `(${vs.join(', ')})`;
        return `[${vs.join(', ')}]`;
      }
      case 'object': {
        const es = e.entries ?? [];
        if (!es.length) return 'an empty map';
        return `{${es.map((x) => `${this.item(x.key, item)}: ${this.item(x.value, item)}`).join(', ')}}`;
      }
      case 'comprehension': return this.comprehension(e);
      case 'lambda': return nt('a function made on the spot (lambda) has no Core form here');
      case 'assign': return nt('a value set inside another value (:=) has no Core form');
      default: return super.value(e, item);
    }
  }
  number(e) {
    const raw = String(e.raw ?? e.value).replace(/_/g, '');
    if (/^0x[0-9a-f]+$/i.test(raw) || /^0b[01]+$/i.test(raw) || /^0o[0-7]+$/i.test(raw)) return BigInt(raw).toString();
    const m = /^(-?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(raw);
    if (!m) nt(`the number ${raw} has no Core form`);
    if (!m[4] && m[2] && m[3] !== '') return raw;
    const digits = (m[2] || '') + (m[3] ?? ''), p = (m[2] || '').length + Number(m[4] ?? 0);
    const whole = p <= 0 ? '0' : digits.padEnd(p, '0').slice(0, p).replace(/^0+(?=\d)/, '');
    const part = p <= 0 ? '0'.repeat(-p) + digits : digits.slice(p);
    return `${m[1]}${whole}${/[1-9]/.test(part) ? `.${part.replace(/0+$/, '')}` : ''}`;
  }

  member(e, item = null) {
    const o = this.kindOf(e.object);
    if (e.object.kind === 'name' && this.imports.get(e.object.name) === 'math' && !this.isLocal(e.object.name)) { if (e.property === 'inf') return 'infinity'; nt(`math.${e.property} has no Core form`); }
    if (o.k === 'record') {
      const prop = this.classes.get(o.cls)?.methods.get(e.property);
      if (prop?.method?.isProperty) return `(${prop.coreName} with ${this.item(e.object, item)})`; // a @property is worked out each time it is read
      const f = this.fieldOf(o.cls, e.property); if (item && isName(e.object, item)) return f;
      if (this.selfFields && isName(e.object, this.fn.method?.self) && this.selfFields.has(e.property)) return this.selfFields.get(e.property);
      if (!f) nt(`${e.property} is not a field of ${o.cls} that this file sets in __init__`);
      if (o.guessed) this.assume(`${this.value(e.object, item)} is a ${o.cls}`);
      return `${this.holder(e.object, item)}'s ${f}`;
    }
    if (item && isName(e.object, item)) return e.property;
    return `${this.holder(e.object, item)}'s ${e.property}`;
  }
  holder(e, item) { return e.kind === 'name' || e.kind === 'member' ? this.value(e, item) : paren(this.value(e, item)); }
  owner(e, item = null) {
    if (e.kind === 'name' || e.kind === 'member') return this.value(e, item);
    if (e.kind === 'index' && !['slice'].includes(e.index?.kind)) { const v = this.value(e, item); return /^the /.test(v) ? paren(v) : v; } // grid at (r + 1) at (c + 1)
    return paren(this.value(e, item));
  }

  binary(e, item) {
    const { op, left, right } = e, l = this.kindOf(left), r = this.kindOf(right);
    const L = () => paren(this.value(left, item)), R = () => paren(this.value(right, item));
    // a + b - c and a * b * c need no parentheses on the left.
    const loose = (ops) => { const v = this.value(left, item); return left.kind === 'binary' && ops.includes(left.op) && !this.special(left) ? v : paren(v); };
    if (op === '//') {
      if (l.dec || r.dec || [left, right].some((x) => lit(x)?.type === 'text')) nt('// on a value that is not a whole number gives a decimal in Python, which Core says differently');
      if (!this.sure(left) || !this.sure(right)) this.assume(`${this.value(left, item)} and ${this.value(right, item)} are whole numbers when divided with // (Core stops if either is not)`);
      return `${L()} / ${R()} rounded down`;
    }
    if (l.k === 'set' && r.k === 'set') {
      const n = this.freshItem('item');
      if (op === '|') return `a set of ((${L()} as list) + (${R()} as list))`;
      if (op === '&') return `a set of (${n} for each ${n} in ${L()} where ${n} is in ${R()})`;
      if (op === '-') return `a set of (${n} for each ${n} in ${L()} where ${n} is not in ${R()})`;
    }
    if (['&', '|', '^'].includes(op)) {
      if (op === '^' && (l.k === 'set' || r.k === 'set')) nt('what is in only one of two sets has no Core form yet');
      if (!l.k && !r.k) this.assume(`${op} is used on whole numbers here, not on sets`);
      if (l.k === 'bool' && r.k === 'bool') {
        // Unlike Python's 'and' and 'or', & and | evaluate both operands.
        const word = { '&': 'and', '|': 'or', '^': 'is not' }[op];
        const fn = this.helper(`combine flags ${op === '&' ? 'both' : op === '|' ? 'either' : 'different'}`, `first flag and second flag:
  Give first flag ${word} second flag`);
        return `${fn} with ${L()} and ${R()}`;
      }
      return `${L()} bits ${{ '&': 'and', '|': 'or', '^': 'xor' }[op]} ${R()}`;
    }
    const tight = (w) => (/'s /.test(w) && !/^\(/.test(w) ? `(${w})` : w);
    if (op === '<<' || op === '>>') return `${tight(L())} shifted ${op === '<<' ? 'left' : 'right'} by ${R()}`;
    if (op === '**') {
      if (r.dec) nt('a power that is not a whole number (a root) has no exact answer');
      this.floats(left);
      const base = L(); return `${/^-/.test(base) ? `(${base})` : base} ** ${R()}`;
    }
    if (op === '%' && l.k === 'text') nt('% formats text here, which has no Core form yet');
    if (op === '*' && [l.k, r.k].some((k) => k === 'list' || k === 'text' || k === 'tuple')) return `${L()} * ${R()}`;
    if (op === '/') this.assume(FLOATS); else if (l.dec || r.dec) this.assume(FLOATS);
    if (op === '+' && (l.k === 'bool' || r.k === 'bool')) nt('adds a yes/no as if it were 0 or 1');
    if (op === '+' || op === '-') return `${loose(['+', '-'])} ${op} ${R()}`;
    if (op === '*') return `${loose(['*'])} * ${R()}`;
    if (op === '/') return `${L()} / ${R()}`;
    if (op === '%') return `${L()} mod ${R()}`;
    return super.value(e, item);
  }
  special(e) { return ['//', '&', '|', '^', '<<', '>>', '**'].includes(e.op) || this.kind(e.left) === 'set'; }
  /** Known to be a whole number: not only used as if it were one. */
  sure(e) { const k = this.kindOf(e); return k.k === 'num' && !k.dec; }
  /** A whole number for certain: not a name that is a number only because it is used as one (int(-x) of 2.5 is -2). */
  whole(e) { const names = (x) => (!x || typeof x !== 'object' ? [] : x.kind === 'name' ? [x] : Object.values(x).flatMap((y) => (Array.isArray(y) ? y.flatMap(names) : names(y)))); return this.sure(e) && !names(e).some((x) => this.kindOf(x).taken); }

  indexed(e, item = null, setting = false) {
    const obj = e.object, key = e.index, k = this.kindOf(obj);
    if (key.kind === 'slice') return this.slice(e, item);
    const o = this.owner(obj, item);
    if (k.k === 'map') { if (this.kindOf(key).k === 'record') nt('an object used as a map key'); const at = this.entry(o, paren(this.value(key, item))); if (k.zero && !setting && !e.sure) { if (k.zero === 'other') nt('a defaultdict of this kind'); if (k.zero !== 'num') { this.assume('a missing entry stays missing when it is only read (a defaultdict would add it)'); return `(${at} otherwise ${k.zero === 'set' ? 'an empty set' : '[]'})`; } return `(${at} otherwise 0)`; } return setting ? noteEntry(at, !!e.sure) : at; } // (a map entry that is set may be new, unless a line above made sure of it)
    if (!['list', 'text', 'tuple'].includes(k.k)) {
      if (k.k === 'mixed' || k.k) nt(`takes an entry of a value that is not always the same kind`);
      const at = super.indexed({ ...e }, item);
      return setting ? noteEntry(at, false) : at;
    }
    if (k.queue && setting) nt('sets an item inside a deque (a queue is changed at its two ends)');
    // heap[0]: in heap order the smallest item is the first one, so it is read, not looked for.
    if (k.heap && intOf(key) === 0 && !setting) return `the first of ${o}`;
    if (this.ownOrder(k)) nt('reads inside a heap, whose order is its own language\'s');
    if (k.guessed && intOf(key) === null) this.assume(`${o} is a list (Python's position 0 is Core's position 1)`);
    const n = intOf(key);
    if (k.guessed && n !== null && n >= 0) this.assume(`${o} is read as a list (or tuple), so Python's position ${n} is Core's position ${n + 1}; a map with number keys would mean something else`);
    if (n === -1 && !setting) return `the last of ${o}`;
    const pos = this.position(obj, key);
    // xs[i], xs[i + 1], with the place worked out: "xs at index i" (counted from 0, as Python counts) reads as the
    // Python does, not shifted by one (xs at (i + 1), xs at (i + 2)). A place that is one name already stays: xs at i.
    // (Not when a name in it already counts from 1 here, a loop's own: then the place is said from 1.)
    const countsFromOne = (x) => !!x && typeof x === 'object' && (isName(x) ? !!(this.shifted?.has(x.name) || this.oneMore?.has(x)) : Object.values(x).some((y) => (Array.isArray(y) ? y.some(countsFromOne) : countsFromOne(y))));
    if (n === null && ['list', 'text'].includes(k.k) && !/^[A-Za-z_][\w ']*$/.test(pos) && !/^\(?the count of /.test(pos) && !back(key) && !countsFromOne(key) && !this.oneMore?.has(key)) {
      const i = this.value(key), at = `index ${isName(key) ? i : paren(i)}`;
      return / at index [\w ']+$/.test(o) || !/ at [A-Za-z_][\w ']*$/.test(o) && !/^the /.test(o) ? `${o} at ${at}` : `(${o}) at ${at}`;
    }
    // (A position in a list is there already, so setting it is a change: xs at i becomes v.)
    return setting && k.k === 'list' ? noteEntry(this.entry(o, paren(pos)), true) : this.entry(o, paren(pos));
  }
  /** grid at (r + 1) at (c + 1); when the first position is a plain name, (grid at r) at c, so it is never read as r at c. */
  entry(o, key) { if (/^the /.test(o)) return `(${o}) at ${key}`; return / at [A-Za-z_][\w ']*$/.test(o) ? `(${o}) at ${key}` : `${o} at ${key}`; }
  slice(e, item) {
    const { start, end, step } = e.index, o = paren(this.value(e.object, item)), k = this.kindOf(e.object);
    if (!['list', 'text', 'tuple'].includes(k.k)) nt('takes part of a value that Thunder cannot tell is a list or text');
    if (this.ownOrder(k)) nt('takes part of a heap, whose order is its own language\'s');
    const st = step ? intOf(step) : 1;
    if (st === -1 && !start && !end) return `${o} reversed`;
    if (st !== 1) nt('a slice with a step has no Core form yet');
    const a = start ? intOf(start) : 0, b = end ? intOf(end) : null;
    const count = `(the count of ${o})`, sb = back(start), eb = back(end);
    if (sb || eb) {
      if (!pure(e.object)) nt('a slice counted from the end of a computed list');
      if (this.from !== 'csharp') this.assume(FROM_END); if (sb && !end) return `the last ${paren(this.value(sb))} of ${o}`;
    }
    if (!pure(e.object) && ((a !== null && a < 0) || (b !== null && b < 0))) nt('a slice counted from the end of a computed list');
    for (const p of [start, end]) if (p && !back(p) && intOf(p) === null && !(p.kind === 'call' && this.library(p) === 'len')) this.assume('slice positions are 0 or more (Python counts a negative one from the end)');
    if (a !== null && a < 0 && !end) return `the last ${-a} of ${o}`;
    const from = sb ? `${count} - ${paren(this.value(sb))} + 1` : a !== null && a < 0 ? `${count} - ${-a - 1}` : start ? this.plus(start, 1) : '1';
    const to = !end ? 'the end' : eb ? `${count} - ${paren(this.value(eb))}` : b !== null && b < 0 ? `${count} - ${-b}` : this.value(end, item);
    // (xs[:] is a new list with the same items: a copy.)
    if (!end && from === '1') return k.k === 'text' ? o : k.k === 'list' && !k.guessed ? `a copy of ${o}` : `${o} as list`;
    if (end && from === '1' && !(b !== null && b < 0)) return `the first ${/^(?:count|length|size|total|sum|average|smallest|largest|first|last|keys|values|parts|lowercase|uppercase|trimmed|code|character)$/i.test(to) ? `(${to})` : paren(to)} of ${o}`;
    return `items ${paren(from)} to ${end ? paren(to) : to} of ${o}`;
  }

  compare(e, item) {
    const l = this.kindOf(e.left), r = this.kindOf(e.right), none = lit(e.right)?.type === 'null';
    if (l.k === 'set' && r.k === 'set' && ['<', '<=', '>', '>='].includes(e.op)) nt('asks whether one set is inside another, which Core has no words for');
    if (!none) {
      const shared = (k) => ['record', 'list', 'map', 'set'].includes(k.k);
      // (Two objects of a @dataclass are equal when their fields are, which is what Core's "is" asks of two records.)
      const byContent = ['==', '!='].includes(e.op) && [l, r].some((k) => k.k === 'record' && this.classes.get(k.cls)?.byContent) && [l, r].every((k) => k.k !== 'record' || this.classes.get(k.cls)?.byContent);
      const byId = !byContent && ['==', '!='].includes(e.op) && l.k === 'record' && r.k === 'record' && !this.classes.get(l.cls)?.methods.has('__eq__');
      // TOMB = object(): a value is that marker only when it is the very same one.
      if ((l.marker || r.marker) && ['is', 'is not'].includes(e.op)) return `${this.item(e.left, item)} is${e.op === 'is not' ? ' not' : ''} the same one as ${this.item(e.right, item)}`;
      if (byId || (['is', 'is not'].includes(e.op) && lit(e.right)?.type !== 'bool')) {
        if (!shared(l) && !shared(r) && !(this.isObject(l) && (this.isObject(r) || r.k === 'nothing'))) nt('"is" asks whether two names hold the very same object, and Thunder cannot tell what these are');
        const what = l.k === 'list' && r.k === 'list' && !l.guessed && !r.guessed ? 'list' : 'one';
        return `${this.item(e.left, item)} is${['is not', '!='].includes(e.op) ? ' not' : ''} the same ${what} as ${this.item(e.right, item)}`;
      }
      if (['==', '!='].includes(e.op) && l.k === 'record' && !byContent) nt('== between two objects calls their own __eq__');
      // x in ('a', 'b'): a list of choices.
      if (['in', 'not in'].includes(e.op) && e.right.kind === 'array' && e.right.form === 'tuple') return this.compare({ ...e, right: this.k.adopt({ ...e.right, form: 'list' }, this.k.of(e.right) ?? r) }, item);
      if (['in', 'not in'].includes(e.op) && l.k === 'record') nt('looks for the same object, which Core cannot say');
      if (['in', 'not in'].includes(e.op) && r.k === 'record') nt('"in" on an object calls its own method');
      if (this.ownOrder(r) && r.k === 'list' && !['in', 'not in'].includes(e.op)) nt('compares a heap, whose order is its own language\'s');
    }
    if (e.op === 'in' || e.op === 'not in') { const R = e.right.kind === 'call' && e.right.callee?.property === 'keys' ? this.owner(e.right.callee.object, item) : paren(this.value(e.right, item)); return `${this.item(e.left, item)} is${e.op === 'in' ? '' : ' not'} in ${R}`; }
    // (0.1 + 0.2 == 0.3 is False in Python and yes in Core: said wherever numbers that may be decimals are compared.)
    if (['==', '!=', '<', '<=', '>', '>='].includes(e.op) && (l.dec || r.dec || (['==', '!='].includes(e.op) && [e.left, e.right].some((x) => x.kind === 'binary' && ['+', '-', '*', '/'].includes(x.op) && (!this.kindOf(x).k || this.kindOf(x).k === 'num') && !this.whole(x))))) this.assume(FLOATS);
    if (e.op === 'is' && lit(e.right)?.type === 'bool') e = { ...e, op: '==' };
    if (e.op === 'is not' && lit(e.right)?.type === 'bool') e = { ...e, op: '!=' };
    return super.compare(e, item);
  }

  template(e, item) {
    const said = this.said === e; // (what is printed, and nothing else: its values are written as print() would be)
    for (const p of e.parts ?? []) if (typeof p !== 'string') {
      const k = this.kindOf(p.expr ?? p);
      if (k.queue) nt('Python writes a deque in text as deque([1, 2, 3]), and Core says a queue as [1, 2, 3]');
      if (said && !k.opt && (k.dec || ['bool', 'list', 'map', 'set', 'tuple'].includes(k.k))) { this.assume('what is printed is written the way Core writes it (yes and no, 4 and not 4.0)'); continue; }
      if (['bool', 'list', 'map', 'set', 'tuple', 'nothing', 'record'].includes(k.k) || k.opt) nt('Python writes this kind of value in text differently than Core does (True, None, or text in quotes)');
      if (k.dec) nt('Python may write this decimal differently in text than Core does');
    }
    return super.template(e, item);
  }

  // ── building lists ──

  /** "x * 2 for each x in xs where …": its names are its own. mode is each, any, or every. */
  clauses(e, mode, print) {
    const was = this.scope;
    const names = new Map();
    const sc = { parent: was, vars: this.k?.compScopes.get(e)?.vars ?? new Map(), funcs: new Map(), names };
    this.scope = sc;
    try {
      const out = [];
      for (const c of e.clauses) {
        const over = this.over(c.iter, c.targets.length, c === e.clauses.at(-1));
        if (c.targets.some((t) => t.kind !== 'name')) nt('a name list inside the names of a comprehension');
        const ids = c.targets.map((t) => { let n = t.name === '_' ? '_' : coreName(t.name); const base = n; const outer = new Set(this.globalNames); for (const x of names.values()) outer.add(x.toLowerCase()); for (let k = 2; n !== '_' && outer.has(n.toLowerCase()) && !(this.besideRecord(n) && ![...names.values()].some((x) => x.toLowerCase() === n.toLowerCase())); k++) n = `${base.replace(/_$/, '')}${k}`; if (this.besideRecord(n)) this.beside.add(n.toLowerCase()); names.set(t.name, n); sc.vars.set(t.name, sc.vars.get(t.name)); return n; });
        const conds = (c.conds ?? []).map((q) => this.condition(q));
        out.push(`for ${mode} ${ids.join(', ')} ${over}${conds.length ? ` where ${conds.map((q) => (conds.length > 1 || / for (?:each|any|every) /.test(q) ? paren(q) : q)).join(' and ')}` : ''}`);
      }
      const said = print(sc); // (one "for any" inside another is a value of its own)
      return `${mode !== 'each' && / for (?:each|any|every) /.test(said) ? paren(said) : said} ${out.join(' ')}`;
    } finally { this.scope = was; }
  }
  /**
   * [[] for _ in range(n)]: n separate lists. The item is made n times and nothing reads the counter, so no name is
   * needed for it. A plain number or text is the same value each time: [0] * n.
   */
  separate(e) {
    const c0 = e.clauses[0], t = c0.targets[0], it = c0.iter;
    if (e.form === 'dict' || e.form === 'set' || e.clauses.length !== 1 || c0.targets.length !== 1 || !isName(t) || !/^_+$/.test(t.name) || (c0.conds ?? []).length) return null;
    if (!(it?.kind === 'call' && this.library(it) === 'range' && it.args.length >= 1 && it.args.length <= 2) || someNode(e.item, (x) => isName(x, t.name))) return null;
    const [a, b] = it.args.length === 1 ? [null, it.args[0]] : it.args;
    const from = a ? intOf(a) : 0;
    const count = paren(from !== null ? this.plus(b, -from) : `${this.value(b)} - ${paren(this.value(a))}`);
    let item = null;
    this.clauses(e, 'each', () => (item = this.item(e.item)));
    if (lit(e.item) || intOf(e.item) !== null) return `[${item}] * ${count}`;
    const made = { '[]': 'lists', 'an empty list': 'lists', 'an empty set': 'sets', 'an empty map': 'maps' }[item.replace(/^\((.*)\)$/, '$1')];
    return `${count} separate ${made ?? (/^(?:lists|sets|maps)$/i.test(item) ? `(${item})` : paren(item))}`;
  }
  comprehension(e) {
    const c0 = e.clauses[0], short = this.fieldFrom(e) ?? this.separate(e); if (short) return short;
    // [x for x in xs] and [x for x in xs if …] keep the items themselves.
    if (e.form !== 'dict' && e.form !== 'set' && e.clauses.length === 1 && c0.targets.length === 1 && isName(e.item) && isName(c0.targets[0], e.item.name) && !(c0.conds ?? []).length && !(c0.iter.kind === 'call' && this.library(c0.iter) === 'range')) return `${paren(this.value(c0.iter))} as list`;
    if (e.form !== 'dict' && e.form !== 'set' && e.clauses.length === 1 && c0.targets.length === 1 && isName(e.item) && isName(c0.targets[0], e.item.name) && (c0.conds ?? []).length === 1) {
      // [o for o in orders if o.paid]: orders where paid.
      const kept = this.kept(c0, e.item.name);
      if (kept) return kept;
    }
    const body = this.clauses(e, 'each', () => (e.form === 'dict' ? `(${this.item(e.key)}, ${this.item(e.item)})` : this.item(e.item)));
    if (e.form === 'dict') return `a map of (${body})`;
    if (e.form === 'set') return `a set of (${body})`;
    return body;
  }
  recordOf(iter) { const k = this.elementKind(iter); return k?.k === 'record' ? this.classes?.get(k.cls) : null; }
  /** May this field be said by its name alone? (One that is also a function of the file would be read as that function.) */
  plainField(iter, f) {
    const rec = this.recordOf(iter), core = rec ? rec.fields.get(f) : f;
    return !!core && !rec?.methods.has(f) && ![...this.own.values()].some((o) => String(o?.core ?? o).toLowerCase() === core.toLowerCase());
  }
  /** [o.name for o in orders]: name from orders. */
  fieldFrom(e) {
    const c0 = e.clauses[0], it = e.item;
    if (e.form === 'dict' || e.form === 'set' || e.clauses.length !== 1 || c0.targets.length !== 1 || it?.kind !== 'member' || !isName(it.object) || !isName(c0.targets[0], it.object.name) || (c0.conds ?? []).length > 1) return null;
    if (!this.plainField(c0.iter, it.property) || (c0.iter.kind === 'call' && this.library(c0.iter) === 'range')) return null;
    const from = c0.conds?.length ? this.kept(c0, it.object.name) : this.value(c0.iter); if (!from) return null;
    return `${this.recordOf(c0.iter)?.fields.get(it.property) ?? it.property} from ${paren(from)}`;
  }
  /** "orders where paid", "xs where it is more than 3": shorter than naming each item, when the test is a plain one. */
  kept(c0, name) {
    const q = c0.conds[0], left = q.kind === 'compare' ? q.left : q;
    const field = left?.kind === 'member' && isName(left.object, name) && this.plainField(c0.iter, left.property), rec = this.recordOf(c0.iter);
    if (!field && !(q.kind === 'compare' && isName(left, name))) return null;
    if (q.kind === 'compare' && !(['<', '<=', '>', '>=', '==', '!='].includes(q.op) && ((q.right.kind === 'literal' && q.right.type !== 'null') || (rec && isName(q.right) && this.locals.has(q.right.name) && q.right.name !== name && ![...rec.fields.values()].some((f) => f.toLowerCase() === this.named(q.right.name).toLowerCase()))))) return null;
    if (c0.iter.kind === 'call' && this.library(c0.iter) === 'range') return null;
    const list = paren(this.value(c0.iter)), was = [this.itemName, this.scope];
    this.scope = { parent: this.scope, vars: new Map(), funcs: new Map(), names: new Map() };
    if (!field) this.itemName = name;
    try { return `${list} where ${this.condition(q, null, name)}`; } finally { [this.itemName, this.scope] = was; }
  }
  yesFor(e, mode) { return this.clauses(e, mode, () => { const c = this.condition(e.item); return / (and|or|when) /.test(c) ? paren(c) : c; }); }

  sortParts(args, of, named = Object.fromEntries(args.filter((a) => a.kind === 'named').map((a) => [a.name, a.value]))) {
    const rev = named.reverse;
    if (rev && lit(rev)?.type !== 'bool') nt('reverse= with a computed value has no Core form');
    if (!named.key || lit(named.key)?.type === 'null') return { key: null, down: !!rev?.value };
    return { key: this.keyWords(named.key, of), down: !!rev?.value };
  }
  /** lambda x: (x[1], -x[0]) → (it at 2, -(it at 1)) */
  keyWords(k, of) {
    if (k.kind === 'name' && k.name === 'len' && this.builtin('len')) return '(the count of it)';
    if (k.kind === 'name') { const x = { kind: 'name', name: ' it' }; this.k.adopt(x, of ?? { k: null }); const was = this.itemName; this.itemName = ' it'; try { return `(${this.value({ kind: 'call', callee: k, args: [x] })})`; } finally { this.itemName = was; } }
    if (k.kind !== 'lambda') nt('a sort key worked out by a call has no Core form yet');
    const ps = (k.params ?? []).map((p) => (typeof p === 'string' ? p : p.name));
    if (ps.length !== 1) nt('a sort key with more than one input');
    const body = k.body;
    const el = of?.at;
    if (body.kind === 'member' && isName(body.object, ps[0]) && el?.k !== 'record') return body.property;
    // "it" is the item: its kind is the list's, so positions and fields read the same way.
    const was = [this.itemName, this.scope];
    this.scope = { parent: this.scope, vars: new Map(), funcs: new Map(), names: new Map() };
    this.itemName = ps[0];
    try { const v = this.value(body); return /^\(.*\)$/.test(paren(v)) && paren(v) !== v ? paren(v) : /^\(/.test(v) && body.kind === 'array' ? v : `(${v})`; } finally { [this.itemName, this.scope] = was; }
  }

  // ── calls ──

  /** A method of a class in this file, called on an object of that class. */
  methodOf(e) {
    const c = e.callee;
    if (c?.kind !== 'member') return null;
    const o = this.kindOf(c.object);
    if (o.k !== 'record') return null;
    const cls = this.classes.get(o.cls);
    const m = cls?.methods.get(c.property);
    if (!m && this.fieldOf(o.cls, c.property)) return null; // (a function kept in a field: callHeld)
    if (!m) nt(`calls ${c.property}(), which is not a method written in ${o.cls} here${isName(c.object, this.fn.method?.self) ? ' (it may come from a parent class)' : ''}`);
    return { cls: o.cls, m, self: c.object };
  }
  /** A function itself, as a value: the function double. */
  functionValue(id) {
    const inner = this.innerFunc(id), top = !inner && !this.isLocal(id) && this.own.has(id) ? this.k?.tops.get(id) : null;
    const f = inner ?? top; if (!f) return null;
    const ps = signature(this.src, f.line).inputs, name = inner ? inner.core : this.own.get(id);
    if (ps.some((p) => p.name.startsWith('*'))) nt(`passes the function ${id}, which takes *args or **kwargs`);
    if (ps.some((p) => p.dflt)) nt(`passes the function ${id} itself as a value while it has an input that is filled in when it is not given (in Core a function kept as a value needs every input)`);
    return `the function ${name}`;
  }
  /** check(x), self.less(a, b), steps[0](x): calls the function that a name, a field, or an entry holds. */
  callHeld(e, item = null) {
    const c = e.callee, args = e.args ?? [];
    if (c?.kind === 'name') { if (this.lookupName(c.name) === null) return null; if (!['func', null, undefined].includes(this.kind(c))) nt(`calls ${c.name}, which is a value here, not a function Core knows`); }
    else if (c?.kind === 'member') { const o = this.kindOf(c.object); if (o.k !== 'record' || this.classes.get(o.cls)?.methods.has(c.property) || !this.fieldOf(o.cls, c.property)) return null; }
    else if (!['index', 'call'].includes(c?.kind)) return null;
    if (args.some((a) => a.kind === 'spread')) nt('*args in a call has no Core form');
    if (args.some((a) => a.kind === 'named')) nt('a named input of a function kept as a value (Core gives its inputs in order)');
    const f = this.value(c, item), vs = args.map((a) => this.item(a, item));
    const held = c.kind === 'name' || (c.kind === 'member' && /^[\w ]+'s [\w ]+$/.test(f)) ? f : paren(f);
    return vs.length ? `${held} with ${vs.length === 1 ? vs[0] : `${vs.slice(0, -1).join(', ')} and ${vs.at(-1)}`}` : `${held}()`;
  }
  callOwnFunction(e, item = null) {
    const c = e.callee, args = e.args ?? [];
    const write = (name, sig, first = []) => {
      const args = (e.args ?? []).flatMap((a) => (a.kind === 'spread' ? this.spread(a) : [a]));
      if (args.some((a) => a.kind === 'spread')) nt('*args in a call has no Core form');
      const given = args.filter((a) => a.kind !== 'named').map((a, i) => {
        // A callback with trailing defaults can be wrapped when the receiver
        // only ever invokes it with one positional argument.
        if (a.kind === 'name' && c.kind === 'name' && !this.isLocal(c.name) && !this.isLocal(a.name)) {
          const caller = this.k?.tops.get(c.name), callback = this.k?.tops.get(a.name);
          if (caller && callback && callback.params.length > 1 && callback.params.slice(1).every((p) => p.dflt)) {
            const param = caller.params[i]?.name, nodes = stepNodes(caller.steps);
            const calls = new Set(nodes.filter((x) => x.kind === 'call' && isName(x.callee, param) &&
              x.args.length === 1 && !['named', 'spread'].includes(x.args[0].kind)).map((x) => x.callee));
            if (calls.size && nodes.every((x) => !isName(x, param) || calls.has(x))) {
              const wrapper = this.helper(`${this.own.get(a.name)} defaults`, `argument:
  Give ${this.own.get(a.name)} with argument`);
              return `the function ${wrapper}`;
            }
          }
        }
        return this.item(a, item);
      });
      const byName = args.filter((a) => a.kind === 'named');
      for (let i = given.length; byName.length && i < sig.length; i++) {
        const k = byName.findIndex((a) => a.name === sig[i].name);
        if (k >= 0) { given.push(this.item(byName[k].value, item)); byName.splice(k, 1); } else if (byName.length) { if (!sig[i].dflt) nt(`the input ${sig[i].name} is missing`); given.push(paren(this.fixedDefault(sig[i]))); }
      }
      if (byName.length) nt(`an input named ${byName[0].name} that the function does not have`);
      const vs = [...first, ...given];
      return vs.length ? `${name} with ${vs.length === 1 ? vs[0] : `${vs.slice(0, -1).join(', ')} and ${vs.at(-1)}`}` : name;
    };
    const meth = this.methodOf(e);
    if (meth) {
      const { m, self, cls } = meth;
      if (m.method.decorated) nt(`calls ${cls}.${m.name}(), whose decorator changes what it is`);
      if (this.fn.method?.self && isName(self, this.fn.method.self)) this.assume(`${this.fn.method.self}.${m.name}() is read as ${cls}'s own ${m.name}; a subclass that replaces it would run its own version`);
      if (this.classes.get(cls)?.stateless && self.kind === 'call' && isName(self.callee, cls) && !self.args.length) {
        return write(m.coreName, signature(this.src, m.line).inputs.slice(1), ['nothing']);
      }
      return write(m.coreName, signature(this.src, m.line).inputs.slice(m.method.isStatic ? 0 : 1), m.method.isStatic ? [] : [this.item(self, item)]);
    }
    if (c?.kind !== 'name') return null;
    const inner = this.innerFunc(c.name);
    if (inner) return write(inner.core, signature(this.src, inner.line).inputs);
    if (this.isLocal(c.name)) return null;
    if (this.classes.has(c.name)) return this.construct(c.name, args, item);
    const top = this.k?.tops.get(c.name);
    if (this.own.has(c.name) && top) return write(this.own.get(c.name), signature(this.src, top.line).inputs);
    return null;
  }
  /** f(*pair), when the pair is known to have two items: f(pair[0], pair[1]). */
  spread(a) {
    const k = this.kindOf(a.value);
    if (k.k !== 'tuple' || !pure(a.value)) nt('*args in a call has no Core form');
    return k.items.map((_, i) => this.k.adopt({ kind: 'index', object: a.value, index: { kind: 'literal', type: 'number', value: i, raw: String(i) } }, k.items[i]));
  }
  /** Node(3, left): a record with its fields, or the function that sets one up. */
  construct(name, args, item) {
    const cls = this.classes.get(name);
    if (cls.stateless) nt('only a direct call on this stateless object can be translated');
    if (cls.why) nt(cls.why);
    if (args.some((a) => a.kind === 'spread')) nt('*args in a call has no Core form');
    const sig = cls.init ? signature(this.src, cls.init.line).inputs.slice(1) : [];
    const given = new Map();
    args.filter((a) => a.kind !== 'named').forEach((a, i) => { if (!sig[i]) nt(`${name} takes ${sig.length} values`); given.set(sig[i].name, a); });
    for (const a of args) if (a.kind === 'named') given.set(a.name, a.value);
    const vs = sig.map((p) => (given.has(p.name) ? this.item(given.get(p.name), item) : p.dflt ? paren(this.fixedDefault(p)) : nt(`${name} is made without ${p.name}`)));
    if (!cls.simple) return vs.length ? `${cls.make} with ${vs.length === 1 ? vs[0] : `${vs.slice(0, -1).join(', ')} and ${vs.at(-1)}`}` : cls.make;
    const fs = cls.simple.map(({ core, value }) => `${core} ${value.kind === 'name' && sig.some((p) => p.name === value.name) ? vs[sig.findIndex((p) => p.name === value.name)] : paren(this.value(value))}`);
    return fs.length ? `${/^[AEIOU]/i.test(cls.core) ? 'an' : 'a'} ${cls.core} with ${fs.length === 1 ? fs[0] : `${fs.slice(0, -1).join(', ')} and ${fs.at(-1)}`}` : `a ${cls.core}`;
  }

  /**
   * A call of something Python has (len, sorted, s.find): what its mapping writes, with every value the call was
   * given read. A mapping that answers without looking at one of them (int(x, 16) read as int(x)) would drop it, so
   * the call is refused there with the value it left out.
   */
  callValue(e, item) {
    const args = e.args ?? [], given = args.filter((a) => a.kind !== 'named'), read = new Set(), names = new Set();
    const pos = new Proxy(given, { get(t, k, r) { if (typeof k === 'string' && /^\d+$/.test(k)) read.add(Number(k)); return Reflect.get(t, k, r); } });
    const out = this.libraryValue(e, item, args, pos, names);
    if (out === null) return super.callValue(e, item);
    if (out.own) return out.own;
    const what = e.callee?.kind === 'member' ? `.${e.callee.property}()` : `${calleePath(e.callee)?.join('.') ?? 'this'}()`;
    const i = given.findIndex((_, j) => !read.has(j)); if (i >= 0) nt(`${what} with ${['a', 'a second', 'a third', 'a fourth'][i] ?? 'one more'} value, which Thunder does not read`);
    const n = args.find((a) => a.kind === 'named' && !names.has(a.name)); if (n) nt(`${what} with ${n.name}=, which Thunder does not read`);
    return out.says;
  }
  /** { says } from a mapping here, { own } for a function or object of the file, null when the mapping is the shared one. */
  libraryValue(e, item, args, pos, names) {
    const says = this.libraryWords(e, item, args, pos, names);
    return says === null || typeof says === 'object' ? says : { says };
  }
  libraryWords(e, item, args, pos, names) {
    if (this.from && e.callee?.kind === 'name' && /^__(not_read|quot|rem)__$/.test(e.callee.name)) {
      if (e.callee.name === '__not_read__') nt(String(pos[0]?.value ?? 'this step'));
      const [a, b] = pos.map((p) => paren(this.value(p, item)));
      return e.callee.name === '__quot__' ? `${a} / ${b} without the remainder` : `the remainder of ${a} / ${b}`;
    }
    const own = this.callOwnFunction(e, item);
    if (own) return { own };
    const c = e.callee;
    { const h = this.callHeld(e, item); if (h) return { own: h }; }
    if (args.some((a) => a.kind === 'spread')) nt('*args in a call has no Core form');
    const lib = this.library(e), v = (i) => paren(this.value(pos[i], item)), k = (i) => this.kindOf(pos[i]);
    const gen = pos.length === 1 && pos[0].kind === 'comprehension';
    if (lib) {
      const named = new Proxy(Object.fromEntries(args.filter((a) => a.kind === 'named').map((a) => [a.name, a.value])), { get(t, k) { names.add(k); return t[k]; } });
      const n = pos.length;
      switch (lib) {
        case 'len': if (n === 1) { if (k(0).k === 'record') { const own = this.lenOf(pos[0], item); if (own) return own; nt('len() of an object calls its own method'); } if (k(0).k === 'text') this.assume('text is counted in letters as people see them by both'); return `the count of ${v(0)}`; } break;
        case 'range': return `(unused for each unused ${this.range(pos)})`.replace(/unused/g, this.freshItem('number'));
        case 'int': {
          // (int(text, 16): the base changes the number. Base 10 is the one Core reads; any other is refused, never read as 10.)
          const base = n === 2 ? pos[1] : n === 1 ? named.base : undefined;
          if (base && intOf(base) !== 10) nt(intOf(base) === null ? 'int() with a base that is worked out (Core reads text as a number in base 10 only)' : `int() with base ${intOf(base)} (Core reads text as a number in base 10 only)`);
          if (n !== 1 && !base) break;
          if (pos[0].kind === 'binary' && pos[0].op === '/' && this.sure(pos[0].left) && this.sure(pos[0].right)) return `${paren(this.value(pos[0].left, item))} / ${paren(this.value(pos[0].right, item))} without the remainder`;
          if (k(0).k === 'text') { if (!['typescript', 'javascript'].includes(this.from)) this.assume('text read as a whole number holds only digits (Python stops for "1.0"; Core reads it as 1)'); return `${v(0)} as whole number`; }
          if (!k(0).k) { this.assume(`${v(0)} is a whole number, or text that reads as one (Core stops for any other)`); return `${v(0)} as whole number`; }
          if (k(0).k === 'bool') return `1 when ${this.condition(pos[0], null, item)} otherwise 0`;
          if (this.whole(pos[0])) return this.value(pos[0], item);
          this.assume(FLOATS); if (k(0).k && k(0).k !== 'num') nt('int() of this value'); return `the whole part of ${v(0)}`;
        }
        case 'float': if (n === 1) { const t = lit(pos[0]); if (t?.type === 'text' && /^\s*\+?inf(inity)?\s*$/i.test(t.value)) return 'infinity'; if (t?.type === 'text' && /^\s*-inf(inity)?\s*$/i.test(t.value)) return '-infinity'; this.assume(FLOATS); if (k(0).k === 'text') { if (!t) this.assume('text read as a number is written with digits and at most one point (Python also reads "1e3", "inf" and "nan")'); return `${v(0)} as number`; } if (k(0).k === 'num') return this.value(pos[0], item); if (!k(0).k) { this.assume(`${v(0)} is a number`); return this.value(pos[0], item); } } break;
        case 'str': if (n === 1) { if (k(0).k === 'text') return this.value(pos[0], item); if (this.sure(pos[0])) return `${v(0)} as text`; if (!k(0).k) { this.assume(`${v(0)} is a whole number or text (Core writes other values in its own way)`); return `${v(0)} as text`; } return nt('str() of this value writes it differently in Python than Core does'); } break;
        case 'bool': if (n === 1) return this.condition(pos[0], null, item); break;
        case 'ord': return `the code of ${v(0)}`;
        case 'chr': return `the character of ${v(0)}`;
        case 'abs': return `the absolute value of ${v(0)}`;
        case 'pow': if (n === 2) return this.binary({ kind: 'binary', op: '**', left: pos[0], right: pos[1] }, item); if (n === 3) return `(${v(0)} ** ${v(1)}) mod ${v(2)}`; break;
        // Counter(words): every different item with how many times it is there, counted in one pass, first seen first.
        case 'Counter': {
          if (!n && !args.length) return 'an empty map';
          if (n !== 1 || args.length !== 1) nt('Counter() of more than one value');
          if (!['list', 'text', 'tuple'].includes(k(0).k)) { if (k(0).k) nt('Counter() of a value that is not a list or text'); this.assume(`${v(0)} is a list or text (a Counter of a map copies its counts)`); }
          return `the count of each item in ${paren(v(0))}`;
        }
        case 'defaultdict': return 'an empty map';
        case 'divmod': return `(${v(0)} / ${v(1)} rounded down, ${v(0)} mod ${v(1)})`;
        case 'sum':
          if (n === 2) return `${v(1)} + (the sum of ${v(0)})`;
          if (n === 1 && named.start) return `${paren(this.value(named.start, item))} + (the sum of ${v(0)})`;
          if (this.kindOf(pos[0]).k === 'list' && this.kindOf(pos[0]).of.at.k === 'bool') { if (gen) return `the count of (${this.clauses({ ...pos[0], clauses: pos[0].clauses.map((q, i) => (i === pos[0].clauses.length - 1 ? { ...q, conds: [...(q.conds ?? []), pos[0].item] } : q)) }, 'each', () => '1')})`; nt('sum() of yes/no values counts the yeses'); }
          if (k(0).of?.at.dec) this.assume(FLOATS);
          return `the sum of ${v(0)}`;
        case 'min': case 'max': {
          const word = lib === 'max' ? 'largest' : 'smallest';
          if (named.key) { if (n !== 1) nt(`${lib}() of several values with key=`); const of = this.elementKind(pos[0]); return `the first of (${v(0)} sorted by ${this.keyWords(named.key, of)}${lib === 'max' ? ' descending' : ''})`; }
          // max((len(p) for p in parts), default=0): made from each item of one list (known to be one, not only read as
          // one), so it is empty when that list is.
          if (named.default !== undefined && n === 1 && pos[0].kind === 'comprehension' && pos[0].form !== 'dict' && pos[0].clauses?.length === 1 && !(pos[0].clauses[0].conds ?? []).length && pure(pos[0].clauses[0].iter) && ['list', 'set', 'map', 'text'].includes(this.kind(pos[0].clauses[0].iter)) && !this.kindOf(pos[0].clauses[0].iter).guessed) {
            return `(the ${word} of ${v(0)}) when ${paren(this.value(pos[0].clauses[0].iter, item))} is not empty otherwise ${this.item(named.default, item)}`;
          }
          if (named.default !== undefined) { if (!pure(pos[0])) { nt(`${lib}() with default= of a computed list has no Core form yet`); } return `(the ${word} of ${v(0)}) when ${v(0)} is not empty otherwise ${this.item(named.default, item)}`; }
          if (n === 1) return `the ${word} of ${v(0)}`;
          return `the ${word} of [${pos.map((a) => this.item(a, item)).join(', ')}]`;
        }
        case 'any': case 'all': {
          const mode = lib === 'any' ? 'any' : 'every';
          if (gen && pos[0].form !== 'dict') return this.yesFor(pos[0], mode);
          const of = this.elementKind(pos[0]);
          if (of?.k === 'bool') { const x = this.freshItem('answer'); return `${x} for ${mode} ${x} in ${v(0)}`; }
          break;
        }
        case 'sorted': {
          const keyFn = named.key;
          if (n === 1 && keyFn?.kind === 'call' && this.library(keyFn) === 'functools.cmp_to_key' &&
              keyFn.args.length === 1 && keyFn.args[0].kind === 'name' && !named.reverse) {
            const compare = this.functionValue(keyFn.args[0].name);
            if (compare && ['list', 'tuple', null].includes(k(0).k)) {
              this.assume('the comparison is consistent and has no side effects. The order and number of comparisons can differ');
              const sort = this.helper('stable merge sort', stableSort);
              return `${sort} with ${v(0)} and ${compare}`;
            }
          }
          const { key, down } = this.sortParts(args, this.elementKind(pos[0]), named); const from = k(0).k === 'map' && !/ of /.test(v(0)) ? `(the keys of ${v(0)})` : v(0); return `${from} sorted${key ? ` by ${key}` : ''}${down ? ' descending' : ''}`; }
        case 'reversed': return `${v(0)} reversed`;
        case 'deque':
          // deque(), deque(xs): a queue, quick at both ends.
          if (named.maxlen || n > 1) nt('a deque with a longest length has no Core form');
          if (args.length !== n) nt('deque() given a name has no Core form');
          if (!n) return 'an empty queue';
          if (this.ownOrder(k(0))) nt('copies a heap, whose order is its own language\'s');
          if (k(0).k === 'set') this.assume('a set gives its items in the order they were added (Python promises no order)');
          return `a queue of ${gen && pos[0].form !== 'dict' && pos[0].form !== 'set' ? paren(this.comprehension({ ...pos[0], form: 'list' })) : this.item(pos[0], item)}`;
        case 'list': case 'tuple':
          if (n > 1) nt('list() of more than one value has no Core form');
          if (!n) return '[]';
          if (k(0).k === 'record') {
            const cls = k(0).cls, iter = this.classes.get(cls)?.methods.get('__iter__');
            const target = iter && signature(this.src, iter.line).returns?.replace(/["']/g, '');
            const next = this.classes.get(target)?.methods.get('__next__');
            if (!iter || !next || !this.saysSpecial(iter) || !this.saysSpecial(next)) nt('list() needs the object’s iterator and its next method');
            const gather = this.helper(`collect ${this.classes.get(cls).core}`, `source:
  Set cursor to ${iter.coreName} with source
  Set result to []
  While true:
    Set element to ${next.coreName} with cursor
    If this fails:
      Leave the loop when error is "StopIteration"
      Stop with error
    Add element to result
  Give result`);
            return `${gather} with ${v(0)}`;
          }
          if (gen && pos[0].form !== 'dict' && pos[0].form !== 'set') return this.comprehension({ ...pos[0], form: 'list' });
          if (pos[0].kind === 'call' && ['range', 'sorted', 'reversed', 'zip', 'enumerate'].includes(this.library(pos[0])) && k(0).k === 'list') return this.value(pos[0], item);
          if (pos[0].kind === 'array' && (pos[0].form ?? 'list') !== 'set') return this.value({ ...pos[0], form: 'list' }, item);
          if (k(0).k === 'set') this.assume('a set gives its items in the order they were added (Python promises no order)');
          if (this.ownOrder(k(0))) nt('copies a heap, whose order is its own language\'s');
          if (pos[0].kind === 'call' && ['keys', 'values'].includes(pos[0].callee?.property)) return this.value(pos[0], item);
          // (list(xs) of a list is a new list with the same items: a copy.)
          if (k(0).k === 'list' && !k(0).guessed && !k(0).queue) return `a copy of ${paren(v(0))}`;
          return `${v(0)} as list`;
        case 'set': case 'frozenset': if (!n) return 'an empty set'; return gen ? `a set of ${paren(this.comprehension({ ...pos[0], form: 'list' }))}` : `a set of ${v(0)}`;
        case 'OrderedDict': if (!args.length && (c.kind === 'member' || this.imports.has(c.name))) return 'an empty map'; break;
        case 'dict': if (!n && !args.length) return 'an empty map'; if (n === 1 && k(0).k === 'map' && !k(0).guessed) return `a copy of ${paren(v(0))}`; if (n === 1 && ['map', 'list'].includes(k(0).k)) return `a map of ${v(0)}`; break;
        case 'enumerate': return `${v(0)} numbered from ${n > 1 ? v(1) : named.start ? paren(this.value(named.start, item)) : '0'}`;
        case 'filter': {
          if (n !== 2) break;
          const f = pos[0], ps = f.kind === 'lambda' ? (f.params ?? []).map((p) => (typeof p === 'string' ? p : p.name)) : null;
          if (ps ? ps.length !== 1 : f.kind !== 'name') break;
          const x = { kind: 'name', name: ps ? ps[0] : 'x' }; if (!ps) this.k.adopt(x, this.elementKind(pos[1]) ?? { k: null });
          return this.comprehension({ kind: 'comprehension', form: 'list', item: x, clauses: [{ targets: [x], iter: pos[1], conds: [ps ? f.body : { kind: 'call', callee: f, args: [x] }] }] });
        }
        case 'map': {
          if (n !== 2) break;
          const x = { kind: 'name', name: 'x' }, f = pos[0];
          this.k.adopt(x, this.elementKind(pos[1]) ?? { k: null });
          const ps = f.kind === 'lambda' ? (f.params ?? []).map((p) => (typeof p === 'string' ? p : p.name)) : null;
          if (ps) { if (ps.length !== 1) break; return this.comprehension({ kind: 'comprehension', form: 'list', item: f.body, clauses: [{ targets: [{ kind: 'name', name: ps[0] }], iter: pos[1], conds: [] }] }); }
          if (f.kind !== 'name') break;
          return this.comprehension({ kind: 'comprehension', form: 'list', item: { kind: 'call', callee: f, args: [x] }, clauses: [{ targets: [x], iter: pos[1], conds: [] }] });
        }
        case 'next': if (args.length === 1 && pos[0]?.kind === 'name' && this.counters?.has(pos[0].name)) {
          const next = this.helper('next count', nextCount);
          return `${next} with ${v(0)}`;
        }
          if (n === 1 && gen) return `the first of (${this.comprehension(pos[0])})`; break;
        // bisect: how many items are below x (bisect_left) or x and below (bisect_right), found by halving, as Python finds it.
        case 'bisect.bisect_left': case 'bisect.bisect_right': case 'bisect.bisect': {
          if (n !== 2 || Object.keys(named).length) nt('bisect with more than a list and a value');
          if (!['list', 'tuple'].includes(k(0).k)) { if (k(0).k) nt('bisect on a value that is not a list'); this.assume(`${v(0)} is a list`); }
          return `count ${lib.endsWith("left") ? "below" : "at most"} ${this.item(pos[1], item)} in sorted ${paren(v(0))}`;
        }
        // nlargest(n, xs), nsmallest(n, xs): what Python says they equal, sorted(xs, reverse=True)[:n] and sorted(xs)[:n].
        case 'nlargest': case 'nsmallest': {
          if (n !== 2 || Object.keys(named).length || !['list', 'tuple'].includes(k(1).k)) nt(`${lib}() of anything but a count and a list`);
          return `the first ${paren(v(0))} of (${paren(v(1))} sorted${lib === 'nlargest' ? ' descending' : ''})`;
        }
        case 'zip': if (n === 2) return `${v(0)} paired with ${v(1)}`; return nt('zip() of more than two lists has no Core form yet');
        case 'heappop': if (n !== 1 || args.length !== 1) nt('heappop() of more than a list'); return `the smallest taken from ${this.owner(pos[0], item)} in heap order`;
        case 'heapreplace': case 'heappushpop': if (n !== 2 || args.length !== 2) nt(`${lib}() of more than a list and a value`); return `the smallest taken from ${this.owner(pos[0], item)} ${lib === 'heappushpop' ? 'after' : 'before'} adding ${this.item(pos[1], item)} in heap order`;
        case 'heappush': case 'heapify': return nt(`${lib}() used as a value has no Core form`);
        // (a / b rounded down divides whole numbers; with a division inside it, the answer itself is rounded.)
        case 'math.floor': if (pos[0].kind === 'binary' && pos[0].op === '/' && ![pos[0].left, pos[0].right].some(divides)) return `${paren(this.value(pos[0].left, item))} / ${paren(this.value(pos[0].right, item))} rounded down`; return `${paren(v(0))} rounded down`;
        // copy.copy(x): a new list, map, set, or record holding the same items; copy.deepcopy(x): every list, map, set,
        // and record inside copied too, each once (Python's memo; Thunder's full copy keeps one table per copy too).
        case 'copy.copy': case 'copy.deepcopy': if (n === 1 && !args.some((a) => a.kind === 'named')) { if (this.ownOrder(k(0))) nt('copies a heap, whose order is its own language\'s'); return `a ${this.library(e) === 'copy.copy' ? '' : 'full '}copy of ${paren(v(0))}`; } break;
        case 'math.log': case 'math.log2': {
          if (args.length !== 1 || n !== 1 || (k(0).k && k(0).k !== 'num')) break;
          this.assume(FLOATS);
          this.assume('the logarithm is taken of a positive finite number and the answer does not depend on the last digits');
          const log = this.helper('natural logarithm', naturalLog);
          const call = `${log} with ${v(0)}`;
          return lib === 'math.log2' ? `(${call}) / 0.6931471805599453094172321215` : call;
        }
        case 'sys.getrecursionlimit':
          if (args.length || this.src.some((t) => /\bsetrecursionlimit\s*\(/.test(t))) break;
          this.helpers.set('python system', 'Use sys as python_system');
          this.assume('the recursion limit is read from the Python interpreter running this file');
          return 'python_system.getrecursionlimit()';
        case 'math.exp': return `e to the power of ${v(0)}`;
        case 'math.gcd': {
          if (Object.keys(named).length) break;
          for (let i = 0; i < n; i++) { if (k(i).k && (k(i).k !== 'num' || k(i).dec)) nt('gcd() of a value that is not a whole number'); if (!k(i).k || k(i).taken) this.assume(`${v(i)} is a whole number (gcd() takes nothing else, apart from True and False, which Core does not count as numbers)`); }
          return `the greatest common divisor of [${pos.map((p) => this.item(p, item)).join(', ')}]`;
        }
        case 'math.ceil': return `${paren(v(0))} rounded up`; case 'math.trunc': return `the whole part of ${v(0)}`;
        case 'round': {
          if (n === 1 && this.sure(pos[0])) { if (!lit(pos[0])) this.assume('round() is given a whole number here, so it changes nothing'); return this.value(pos[0], item); }
          // A single call with a float does not tell us the contract of an
          // unannotated parameter. It could be an int, Decimal or custom type.
          if (!n || (pos[0].kind === 'name' && signature(this.src, this.fn.line).inputs.some((p) =>
            p.name === pos[0].name && p.type !== 'float'))) break;
          const places = n === 1 ? 0 : n === 2 ? intOf(pos[1]) : null;
          if (args.length !== n || ![1, 2].includes(n) || k(0).k !== 'num' || !k(0).dec || places === null || places < 0 || places > 15) break;
          this.assume(FLOATS);
          this.assume('round uses a finite number. Earlier decimal arithmetic must give the same binary input as Python before rounding');
          const nearest = this.helper('nearest even quotient', nearestEven);
          // Reconstruct the 53-bit significand first. In particular 2.675
          // is stored just below the half, so round(2.675, 2) gives 2.67.
          const round = this.helper('rounded half even', halfEven(nearest));
          const factor = 10 ** places, call = `${round} with ${v(0)} and ${factor}`;
          return places ? `(${call}) / ${factor}` : call;
        }
        default:
      }
    }
    if (c?.kind === 'member' && !lib) {
      const o = c.object, m = c.property, ok = this.kindOf(o), obj = () => this.owner(o, item);
      if (args.some((a) => a.kind === 'named')) return null;
      // n.bit_length(): how many binary digits n has. For a number above 0 that is the length of its binary text.
      if (m === 'bit_length' && !pos.length && ok.k === 'num' && !ok.dec) {
        this.assume(`${this.value(o, item)} is above 0 (bit_length() gives 0 for 0 and does not count a minus sign; the binary text of 0 is "0", and of -5 "-101")`);
        return `the count of the binary text of ${paren(this.value(o, item))}`;
      }
      // bin(mask).count("1"): how many 1s the number has in binary. ("0b" and a minus sign have no 1, so the binary
      // text alone gives the same count for every whole number.)
      if (m === 'count' && pos.length === 1 && lit(pos[0])?.type === 'text' && lit(pos[0]).value === '1' && o.kind === 'call' && this.library(o) === 'bin' && (o.args ?? []).length === 1 && !['named', 'spread'].includes(o.args[0].kind)) {
        const n = o.args[0], kn = this.kindOf(n);
        if (kn.k && (kn.k !== 'num' || kn.dec)) nt('bin() of a value that is not a whole number');
        if (!kn.k || kn.taken) this.assume(`${this.value(n, item)} is a whole number (bin() takes nothing else, apart from True and False, which Core does not count as numbers)`);
        return `the count of "1" in the binary text of ${paren(this.value(n, item))}`;
      }
      if (m === 'pop' && ok.k === 'list') { const w = pos.length ? this.itemWords(o, pos[0]) : 'the last'; return `${w} taken from ${obj()}`; }
      if (m === 'popleft') return `the first taken from ${obj()}`;
      // counts.most_common(): the entries, most first; entries that tie stay in the order they were first counted.
      if (m === 'most_common' && ok.k === 'map' && ok.zero === 'num' && (!pos.length || (pos.length === 1 && this.kind(pos[0]) === 'num'))) { const all = `${paren(obj())} sorted by value descending`; return pos.length ? `the first ${paren(v(0))} of (${all})` : all; }
      if (m === 'pop' && ok.k === 'map' && pos.length === 1) return `item ${v(0)} taken from ${obj()}`;
      if (m === 'pop' && ok.k === 'set') nt('takes any one item of a set; Python promises no order');
      if (m === 'get' && pos.length === 1) return `(${obj()} at ${v(0)} otherwise nothing)`;
      if (m === 'keys' && ok.k === 'map') return `the keys of ${obj()}`;
      if (m === 'values' && ok.k === 'map') return `the values of ${obj()}`;
      if (m === 'items' && ok.k === 'map') { const [a, b] = [this.freshItem('key'), this.freshItem('value')]; return `(${a}, ${b}) for each ${a}, ${b} in ${obj()}`; }
      if (m === 'copy' && ['list', 'set', 'map'].includes(ok.k) && !this.ownOrder(ok)) return `a copy of ${paren(obj())}`;
      if (m === 'count' && ['list', 'text'].includes(ok.k)) return `the count of ${v(0)} in ${obj()}`;
      if (m === 'index' && ['list', 'text'].includes(ok.k) && pos.length === 1) return `(the position of ${v(0)} in ${obj()}) - 1`;
      // They mean the same on a tuple, and Core's count and position work on both a list and a text (a text counts and
      // finds a piece of text, never overlapping, as Python does). So a value whose kind is not known here is read as
      // one of them, and that is said as assumed. (Java, C#, and TypeScript come here typed; their own methods differ.)
      if ((m === 'count' || m === 'index') && pos.length === 1 && (ok.k === 'tuple' || (!ok.k && !this.from))) {
        if (!ok.k) this.assume(`${this.value(o, item)} is a list, a tuple, or a text (.${m}() of anything else means something else)`);
        return m === 'count' ? `the count of ${v(0)} in ${obj()}` : `(the position of ${v(0)} in ${obj()}) - 1`;
      }
      if (ok.k === 'text') {
        if (m === 'isdigit') { this.assume('the digits are 0 to 9 (Python also counts other scripts\' digits)'); return `${obj()} is a digit`; }
        if (m === 'find' && pos.length === 1 && pure(o) && pure(pos[0])) return `((the position of ${v(0)} in ${obj()}) - 1) when ${obj()} contains ${v(0)} otherwise -1`;
        if (m === 'isalnum') {
          // Every letter is one, and there is at least one, as Python asks. (One character, s[0] or a Java char, needs no "every".)
          if (!pure(o)) nt('isalnum() of a computed value'); this.assume('the digits are 0 to 9 (Python also counts other scripts\' digits)');
          if (['java', 'csharp'].includes(this.from) || (o.kind === 'index' && o.index?.kind !== 'slice')) return `(${obj()} is a letter or ${obj()} is a digit)`;
          const c = this.freshItem('character'); return `(${obj()} is not "" and ((${c} is a letter or ${c} is a digit) for every ${c} in ${obj()}))`;
        }
        if (m === 'isalpha') return `${obj()} is a letter`;
        if (m === 'join') return `${v(0)} joined with ${obj()}`;
      }
      if (m === 'join' && pos.length === 1) return `${v(0)} joined with ${obj()}`;
      if (['union', 'intersection', 'difference'].includes(m) && ok.k === 'set' && pos.length === 1 && k(0).k === 'set') return this.binary({ kind: 'binary', op: { union: '|', intersection: '&', difference: '-' }[m], left: o, right: pos[0] }, item);
      if (['append', 'add', 'extend', 'sort', 'reverse', 'insert'].includes(m)) nt(`.${m}() gives back nothing, so it is not a value`);
      if (ok.k === 'map' && m === 'setdefault') nt('setdefault() used as a value has no Core form yet');
    }
    return null;
  }
  elementKind(e) { const a = this.kindOf(e); return (a.k === 'list' || a.k === 'set' ? a.of : a.k === 'map' ? a.key : null)?.at ?? (a.k === 'text' ? a : null); }
}
void RESERVED; void calleePath; void NotTranslated;
