// What each value in a Python file is (a list, a map, a set, text, a number, …), worked out from how the file makes
// and uses it. Browser-safe.
//
// Python's xs[i] is a list position (from 0) or a map key, and `if xs:` asks something different of a list, a number,
// and text. Thunder Core says these differently, so the translator has to know which it is. Nothing is run: names that
// are given the same value, used the same way, or passed to the same input share one kind. A kind that only follows
// from a guess (a number used as a position means a list) is marked `guessed`, so the translator can say so.

import { parseExpr } from '../meaning.mjs';

/** A kind that may still be found out. Two kinds found to be the same are joined (the older one follows the newer). */
export class Kind {
  constructor(k = null, o = {}) { this.k = k; this.to = null; Object.assign(this, o); }
  get at() { let x = this; while (x.to) x = x.to; return x; }
}
const K = (k, o) => new Kind(k, o);
const list = (of = K()) => K('list', { of });
const map = (key = K(), of = K()) => K('map', { key, of });
/** What deque() makes: a list to the kinds worked out here, marked as quick at both ends (Core: a queue). */
const queue = (of = K()) => K('list', { of, queue: true });
const plain = (l) => { l.plain = true; return l; };
const set = (of = K()) => K('set', { of });
const num = (dec = false) => K('num', { dec });
/** A number only because it is used as one (-x, x * 2): nothing says it is whole, so int() of it is not left out. */
const taken = () => K('num', { dec: false, taken: true });
const func = (params = [], ret = K()) => K('func', { params, ret });

export function same(a, b) {
  a = a.at; b = b.at;
  if (a === b) return;
  // (A marker, TOMB = object(), is kept in the same list as other values: it tells nothing about what they are.)
  if (a.marker || b.marker) return;
  if (!a.k || !b.k) {
    const [open, has] = a.k ? [b, a] : [a, b];
    open.to = has;
    if (open.opt) has.opt = true;
    if (open.obj) has.obj = true;
    if (open.heap) has.heap = true;
    if (open.queue) has.queue = true;
    if (open.plain) has.plain = true;
    if (open.zero) has.zero = open.zero;
    return;
  }
  if (a.k === 'nothing' || b.k === 'nothing') { const [n, o] = a.k === 'nothing' ? [a, b] : [b, a]; n.to = o; o.opt = true; if (n.obj) o.obj = true; return; }
  a.to = b;
  // (queue: made by deque(), so quick at both ends. plain: written as a list. Both: a list in one place, a deque in another.)
  for (const f of ['opt', 'heap', 'queue', 'plain', 'ordered', 'dec', 'guessed', 'zero', 'obj']) if (a[f]) b[f] = a[f];
  if (b.taken && !a.taken) b.taken = false;
  if (a.k === b.k) {
    if (a.k === 'tuple') {
      if (a.items.length === b.items.length) a.items.forEach((x, i) => same(x, b.items[i]));
      else { const of = K(); for (const x of [...a.items, ...b.items]) same(x, of); b.k = 'list'; b.of = of; b.items = null; }
    } else if (a.k === 'list' || a.k === 'set') same(a.of, b.of);
    else if (a.k === 'map') { same(a.key, b.key); same(a.of, b.of); }
    else if (a.k === 'func') { a.params.forEach((p, i) => (b.params[i] ? same(p, b.params[i]) : b.params.push(p))); same(a.ret, b.ret); }
    else if (a.k === 'record' && a.cls !== b.cls) b.k = 'mixed';
    return;
  }
  const t = a.k === 'tuple' ? a : b.k === 'tuple' ? b : null, l = a.k === 'list' ? a : b.k === 'list' ? b : null;
  if (t && l) { const of = l.of, items = t.items; b.k = 'list'; b.of = of; b.items = null; for (const x of items) same(x, of); return; }
  b.k = 'mixed';
}

/** A written type ("list[int]", "Optional[Node]", "dict[str, int] | None") as a kind. */
export function writtenKind(text, classes = new Map()) {
  const t = String(text ?? '').trim().replace(/^["']|["']$/g, '');
  if (!t) return K();
  const parts = cut(t, '|');
  if (parts.length > 1) { const rest = parts.filter((p) => p !== 'None'); if (rest.length !== 1) return K(); const k = writtenKind(rest[0], classes); if (rest.length < parts.length) k.opt = true; return k; }
  const m = /^(?:typing\.|collections\.)?([A-Za-z_]\w*)(?:\[([\s\S]*)\])?$/.exec(t);
  if (!m) return K();
  const inner = m[2] ? cut(m[2], ',') : [];
  const of = (i) => writtenKind(inner[i], classes);
  switch (m[1].toLowerCase()) {
    case 'int': return num();
    case 'float': return num(true);
    case 'str': return K('text');
    case 'bool': return K('bool');
    case 'none': return K('nothing');
    case 'deque': return queue(of(0));
    case 'list': case 'sequence': case 'iterable': return list(of(0));
    case 'set': case 'frozenset': return set(of(0));
    case 'dict': case 'mapping': case 'defaultdict': return map(of(0), of(1));
    case 'counter': return map(of(0), num());
    case 'tuple': if (!inner.length) return K(); if (inner[1] === '...') return list(of(0)); return K('tuple', { items: inner.map((_, i) => of(i)) });
    case 'callable': { const m1 = /^\s*\[([\s\S]*)\]\s*$/.exec(inner[0] ?? ''); return func(m1 ? cut(m1[1], ',').map((p) => writtenKind(p, classes)) : [], of(1)); }
    case 'optional': { const k = of(0); k.opt = true; return k; }
    default: return classes.has(m[1]) ? K('record', { cls: m[1] }) : K();
  }
}
function cut(t, sep) {
  const out = []; let cur = '', d = 0;
  for (const c of t) { if ('[('.includes(c)) d++; if ('])'.includes(c)) d--; if (c === sep && !d) { out.push(cur.trim()); cur = ''; } else cur += c; }
  out.push(cur.trim());
  return out.filter(Boolean);
}

/** The inputs of the def on a line: [{ name, type, dflt }], read from the source (the reader shortens the types). */
export function signature(src, line) {
  let sig = '', depth = 0, started = false;
  scan: for (let i = line - 1; i < src.length; i++) {
    for (const ch of src[i].replace(/#.*$/, '')) {
      if ('([{'.includes(ch)) { depth++; if (!started) { started = true; continue; } }
      if (')]}'.includes(ch) && --depth === 0) break scan;
      if (started) sig += ch;
    }
    if (started) sig += ' ';
  }
  const returns = /\)\s*->\s*(.+?)\s*:\s*(?:#.*)?$/.exec(src[line - 1] ?? '')?.[1] ?? null;
  return { returns, inputs: cut2(sig).map((p) => { const m = /^\s*(\*{0,2}[A-Za-z_]\w*)\s*(?::\s*([\s\S]*?))?\s*(?:=(?!=)\s*([\s\S]+?))?\s*$/.exec(p); return m ? { name: m[1], type: m[2] ?? null, dflt: m[3] ?? null } : null; }).filter(Boolean) };
}
function cut2(t) {
  const out = []; let cur = '', d = 0, q = null;
  for (const c of t) { if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if ('[({'.includes(c)) d++; else if ('])}'.includes(c)) d--; if (c === ',' && !d && !q) { out.push(cur); cur = ''; } else cur += c; }
  if (cur.trim()) out.push(cur);
  return out;
}

export const isInner = (s) => s.expr?.kind === 'function' && Array.isArray(s.children);

/** The names a function gives a value itself (not those of a function inside it), the ones it says are outer, and its inner functions. */
export function ownNames(steps) {
  const locals = new Set(), outer = new Set(), inner = [], unpacked = new Set();
  const target = (t) => { if (!t) return; if (t.kind === 'name') locals.add(t.name); else if (t.kind === 'array' || t.kind === 'list') (t.items ?? []).forEach(target); else if (t.kind === 'spread') target(t.value); };
  const expr = (e) => {
    if (!e || typeof e !== 'object') return;
    if (Array.isArray(e)) { e.forEach(expr); return; }
    if (e.kind === 'assign') target(e.target);
    if (e.kind === 'declare') for (const n of e.names) outer.add(n);
    if (e.kind === 'comprehension' || e.kind === 'lambda') return;
    for (const v of Object.values(e)) if (v && typeof v === 'object') expr(v);
  };
  const walk = (ss) => { for (const s of ss ?? []) {
    if (isInner(s)) { inner.push(s); continue; }
    if (s.expr?.kind === 'loop') for (const t of s.expr.targets ?? []) target(t);
    expr(s.expr); walk(s.children); walk(s.otherwise);
  } };
  walk(steps);
  for (const n of outer) locals.delete(n);
  return { locals, outer, inner, unpacked };
}

const TEXT = new Set(['lower', 'upper', 'strip', 'lstrip', 'rstrip', 'split', 'join', 'replace', 'startswith', 'endswith', 'isdigit', 'isalpha', 'isalnum', 'isspace', 'isupper', 'islower', 'title', 'capitalize', 'find', 'rfind', 'zfill', 'encode', 'format', 'casefold', 'swapcase', 'splitlines']);
const LIST = new Set(['append', 'appendleft', 'popleft', 'extendleft', 'rotate', 'extend', 'insert', 'sort', 'reverse']);
/** What only a deque has. */
const DEQUE = new Set(['appendleft', 'popleft', 'extendleft', 'rotate']);
const SET = new Set(['add', 'discard', 'union', 'intersection', 'difference', 'issubset', 'issuperset']);
const MAP = new Set(['items', 'keys', 'values', 'get', 'setdefault']);
const YES = new Set(['startswith', 'endswith', 'isdigit', 'isalpha', 'isalnum', 'isspace', 'isupper', 'islower', 'issubset', 'issuperset']);

/**
 * fns: the file's functions and methods, as the reader lists them. Gives back { of(expr), name(scope, id), scopes }.
 * classes: class name -> Map of its methods. moduleValues: name -> the value's expression.
 */
export function inferKinds(fns, { src, classes = new Map(), moduleValues = new Map(), imports = new Map(), markers = new Set() }) {
  const of = new Map(); // expression -> Kind
  const writes = [], later = [], compScopes = new Map(), read = []; // read: values a field is read from // (never kept on the tree itself: the reader shares it)
  const fields = new Map([...classes.keys()].map((c) => [c, new Map()]));
  const tops = new Map();
  const moduleKinds = new Map();
  const field = (cls, f) => { const m = fields.get(cls); if (!m.has(f)) m.set(f, K()); return m.get(f); };

  const scopeFor = (steps, inputs, parent, name, line) => {
    const own = ownNames(steps);
    const sig = signature(src, line);
    const sc = { name, parent, line, steps, vars: new Map(), funcs: new Map(), ret: sig.returns ? writtenKind(sig.returns, classes) : K(), params: [], own, gives: false };
    for (const p of inputs) { const w = sig.inputs.find((x) => x.name === p); const k = writtenKind(w?.type, classes); sc.vars.set(p, k); sc.params.push({ name: p, kind: k, dflt: w?.dflt ? parseExpr(w.dflt, 'python') : null }); }
    for (const n of own.locals) if (!sc.vars.has(n)) sc.vars.set(n, K());
    for (const s of own.inner) sc.funcs.set(s.expr.name, scopeFor(s.children, s.expr.params.map((p) => (typeof p === 'string' ? p.replace(/\s*[:=].*$/s, '') : p.name)), sc, s.expr.name, s.line));
    return sc;
  };
  const scopes = new Map();
  for (const f of fns) {
    const sc = scopeFor(f.steps, (f.inputs ?? []).map((p) => p.name), null, f.name, f.line);
    scopes.set(f, sc);
    if (f.method) { if (f.method.self && classes.has(f.method.cls)) same(sc.params[0].kind, K('record', { cls: f.method.cls })); classes.get(f.method.cls)?.set(f.name, sc); } else tops.set(f.name, sc);
  }
  const lookup = (sc, n) => { if (!sc && !moduleValues.has(n)) return null; for (let s = sc; s; s = s.parent) if (s.vars.has(n)) return s.vars.get(n); if (!moduleKinds.has(n) && moduleValues.has(n)) { moduleKinds.set(n, K()); const v = x(moduleValues.get(n), null); if (v.at.marker) moduleKinds.set(n, v); else same(moduleKinds.get(n), v); } return moduleKinds.get(n) ?? null; };
  const funcOf = (sc, n) => { for (let s = sc; s; s = s.parent) { if (s.funcs.has(n)) return s.funcs.get(n); if (s.vars.has(n)) return null; } return tops.get(n) ?? null; };

  /** The kind of what a loop gets from a value, one at a time. */
  const each = (k, out) => { const a = k.at; if (!a.k || a.k === 'nothing') return false; if (a.k === 'list' || a.k === 'set') same(a.of, out); else if (a.k === 'map') same(a.key, out); else if (a.k === 'text') same(K('text'), out); else if (a.k === 'tuple') for (const i of a.items) same(i, out); return true; };
  const eachOf = (k) => { const out = K(); if (!each(k, out)) later.push({ run: () => each(k, out), guess: () => { if (!k.at.k) same(k, Object.assign(list(), { guessed: true })); } }); return out; };
  const give = (t, k, sc) => {
    if (!t) return;
    if (t.kind === 'array' || t.kind === 'list') {
      const ts = t.items ?? [];
      const run = () => { const a = k.at; if (!a.k) return false; ts.forEach((one, i) => { give(one, a.k === 'tuple' ? a.items[i] ?? K() : a.k === 'list' ? a.of : a.k === 'text' ? K('text') : K(), sc); }); return true; };
      if (!run()) { const parts = ts.map(() => K()); ts.forEach((one, i) => give(one, parts[i], sc)); later.push({ run: () => { const a = k.at; if (!a.k) return false; parts.forEach((p, i) => { if (a.k === 'tuple') { if (a.items[i]) same(p, a.items[i]); } else if (a.k === 'list') same(p, a.of); }); return true; }, guess: () => { if (!k.at.k) same(k, K('tuple', { items: parts })); } }); }
      return;
    }
    // (for _, _ in pairs: a name for what is not used holds one thing after another, so it tells nothing about them.)
    if (t.kind === 'name' && t.name === '_') return;
    same(x(t, sc), k);
  };
  const clauses = (cs, sc) => {
    const inner = { name: null, parent: sc, vars: new Map(), funcs: new Map(), comp: true };
    for (const c of cs ?? []) {
      const it = x(c.iter, inner);
      const names = (t) => { if (t.kind === 'name') inner.vars.set(t.name, K()); else (t.items ?? []).forEach(names); };
      (c.targets ?? []).forEach(names);
      give(c.targets.length === 1 ? c.targets[0] : { kind: 'array', items: c.targets }, eachOf(it), inner);
      for (const q of c.conds ?? []) x(q, inner);
    }
    return inner;
  };

  const x = (e, sc) => {
    if (!e || typeof e !== 'object') return K();
    if (of.has(e)) return of.get(e);
    const k = kind(e, sc);
    of.set(e, k);
    return k;
  };
  const all = (es, sc) => (es ?? []).map((v) => x(v.kind === 'named' || v.kind === 'spread' ? v.value : v, sc));
  const kind = (e, sc) => {
    switch (e.kind) {
      case 'name': { const v = lookup(sc, e.name); if (v) return v; const f = funcOf(sc, e.name); return f ? func(f.params.map((p) => p.kind), f.ret) : K(); }
      case 'literal': return e.type === 'number' ? num(/[.e]/i.test(String(e.raw ?? e.value)) && !/^0x/i.test(String(e.raw))) : e.type === 'text' ? K('text') : e.type === 'bool' ? K('bool') : e.type === 'null' ? K('nothing') : K();
      case 'template': for (const p of e.parts ?? []) if (typeof p !== 'string') x(p.expr ?? p, sc); return K('text');
      case 'array': case 'list': {
        const ks = all(e.items ?? e.elements, sc);
        if (e.form === 'tuple') return K('tuple', { items: ks });
        if (e.form === 'set') { const s = set(); ks.forEach((k) => same(k, s.of)); return s; }
        const l = plain(list());
        (e.items ?? []).forEach((it, i) => (it.kind === 'spread' ? same(eachOf(ks[i]), l.of) : same(ks[i], l.of)));
        return l;
      }
      case 'object': { const m = map(); for (const en of e.entries ?? []) { same(x(en.key, sc), m.key); same(x(en.value, sc), m.of); } return m; }
      case 'set': { const s = set(); for (const k of all(e.items, sc)) same(k, s.of); return s; }
      case 'comprehension': {
        const inner = clauses(e.clauses, sc);
        compScopes.set(e, inner);
        const it = x(e.item, inner);
        if (e.form === 'dict') { const m = map(); same(x(e.key, inner), m.key); same(it, m.of); return m; }
        return e.form === 'set' ? set(it) : plain(list(it));
      }
      case 'conditional': {
        x(e.test, sc); const a = x(e.then, sc), b = x(e.else, sc);
        // (a if c else None, None if c else a: the value may be nothing, but what a itself is, a field or an item of a
        // list, does not become "or nothing" for that. So the result is a kind of its own, alike in what it holds.)
        const [na, nb] = [a.at.k === 'nothing', b.at.k === 'nothing'];
        if (na !== nb) {
          const v = na ? b : a, out = K(null, { opt: true });
          const copy = (k) => (k.k === 'list' ? list(k.of) : k.k === 'set' ? set(k.of) : k.k === 'map' ? map(k.key, k.of) : k.k === 'num' ? num(k.dec) : ['text', 'bool'].includes(k.k) ? K(k.k) : null);
          later.push({ run: () => { const k = v.at; if (!k.k) return false; const c = copy(k); if (c) { for (const f of ['heap', 'guessed', 'zero']) if (k[f]) c[f] = k[f]; same(out, c); } else same(out, v); return true; }, guess: () => { if (!v.at.k) same(out, v); } });
          return out;
        }
        const out = K(); same(out, a); same(b, out); return out;
      }
      case 'compare': case 'chain': case 'not': {
        const ks = e.kind === 'compare' ? [x(e.left, sc), x(e.right, sc)] : e.kind === 'chain' ? (e.operands ?? []).map((o) => x(o, sc)) : [x(e.value ?? e.operand ?? e.expr, sc)];
        if (e.kind !== 'not') for (let i = 0; i + 1 < ks.length; i++) {
          const [a, b] = [ks[i], ks[i + 1]], op = e.kind === 'chain' ? e.ops[i] : e.op;
          if (op === 'in' || op === 'not in') later.push({ run: () => { const c = b.at; if (!c.k) return false; if (c.k === 'list' || c.k === 'set') same(a, c.of); else if (c.k === 'map') same(a, c.key); return true; } });
          else if (b.at.k === 'nothing') a.at.opt = true;
          else later.push({ run: () => { if (a.at.k && !b.at.k) same(b, shape(a)); else if (b.at.k && !a.at.k) same(a, shape(b)); return !!(a.at.k && b.at.k); } });
        }
        return K('bool');
      }
      case 'logic': { const ks = (e.operands ?? []).map((o) => x(o, sc)); if (ks.every((k) => k.at.k === 'bool')) return K('bool'); const out = K(); later.push({ run: () => { if (!ks.every((k) => k.at.k)) return false; const a = ks[0].at; if (ks.every((k) => k.at.k === a.k)) same(out, shape(a)); else out.at.k = 'mixed'; return true; } }); return out; }
      case 'unary': { const k = x(e.value ?? e.operand, sc); if (!k.at.k) same(k, taken()); return num(k.at.dec); }
      case 'binary': return binary(e, sc);
      case 'member': {
        const o = x(e.object, sc);
        if (e.object.kind === 'name' && imports.get(e.object.name) === 'math' && !lookup(sc, e.object.name)) return num(true);
        const out = K();
        read.push(o);
        // (A value that is only known to be nothing so far, b = self.top with top = None, may still turn out to be an
        // object: its field is asked again once that is known, and not taken to have no kind.)
        later.push({ run: () => { const a = o.at; if (!a.k || a.k === 'nothing') return false; if (a.k === 'record') same(field(a.cls, e.property), out); return true; },
          guess: () => { const having = [...classes].filter(([c, ms]) => ms.has(e.property) || fields.get(c).has(e.property)); if ((!o.at.k || o.at.k === 'nothing') && having.length === 1) same(o, K('record', { cls: having[0][0], guessed: true })); } });
        return out;
      }
      case 'index': return index(e, sc);
      case 'assign': { const v = x(e.value, sc); for (const t of e.target.kind === 'array' ? e.target.items : [e.target]) if (t.kind === 'member') { const o1 = x(t.object, sc); writes.push([o1, t.property]); } if (e.op === '=') { give(e.target, v, sc); return v; } return augmented(e, v, sc); }
      case 'call': return call(e, sc);
      case 'lambda': return func((e.params ?? []).map(() => K()));
      default: for (const v of Object.values(e)) if (v && typeof v === 'object') (Array.isArray(v) ? v : [v]).forEach((y) => y?.kind && x(y, sc)); return K();
    }
  };
  /** The same kind for a value that is compared with another: what they hold is shared, being nothing is not. */
  const shape = (k) => { const a = k.at; return a.k === 'num' ? num(a.dec) : a.k === 'nothing' ? K() : ['text', 'bool'].includes(a.k) ? K(a.k) : a.k === 'mixed' ? K() : k; };
  const arith = (op, l, r, out) => {
    const a = l.at, b = r.at;
    if (op === '+') {
      if (a.k && b.k) { if (a.k === 'num' && b.k === 'num') same(out, num(a.dec || b.dec)); else if (a.k === 'list' || a.k === 'tuple' || a.k === 'text') { if (a.k === b.k && a.k !== 'tuple') { same(out, a.k === 'list' ? list(a.of) : K('text')); if (a.k === 'list') same(a.of, b.of); } else same(out, a.k === 'text' ? K('text') : list()); } return true; }
      const known = a.k ? a : b.k ? b : null;
      if (known && ['num', 'text', 'list'].includes(known.k)) { const other = known === a ? r : l; same(other, known.k === 'num' ? num() : known.k === 'text' ? K('text') : list(known.of)); return arith(op, l, r, out); }
      return false;
    }
    if (op === '*') { if (!a.k || !b.k) { if (a.k === 'num' && !out.at.k && !b.k) return false; return false; } const s = [a, b].find((k) => k.k === 'list' || k.k === 'text' || k.k === 'tuple'); same(out, s ? (s.k === 'list' ? list(s.of) : s.k === 'tuple' ? (() => { const t = list(); s.items.forEach((i) => same(i, t.of)); return t; })() : K('text')) : num(a.dec || b.dec)); return true; }
    if (op === '-' || op === '&' || op === '|' || op === '^') {
      if (a.k === 'set' || b.k === 'set') { same(l, r); same(out, set(l.at.of)); return true; }
      if (a.k && b.k) { same(out, a.k === 'num' ? num(a.dec || b.dec) : a.k === 'bool' ? K('bool') : K()); return true; }
      return false;
    }
    return true;
  };
  const binary = (e, sc) => {
    const l = x(e.left, sc), r = x(e.right, sc), op = e.op;
    if (op === '%' && l.at.k === 'text') return K('text');
    if (['/', '//', '%', '**', '<<', '>>'].includes(op)) { for (const k of [l, r]) if (!k.at.k) same(k, ['<<', '>>'].includes(op) ? num() : taken()); return num(op === '/' || (op !== '<<' && op !== '>>' && (l.at.dec || r.at.dec))); }
    const out = K();
    later.push({ run: () => arith(op, l, r, out), guess: () => { if (op !== '+' || !l.at.k) { if (!l.at.k) same(l, taken()); if (!r.at.k && l.at.k === 'num') same(r, taken()); } } });
    return out;
  };
  const augmented = (e, v, sc) => {
    const t = x(e.target, sc), op = e.op.slice(0, -1);
    if (['/', '//', '%', '**', '<<', '>>'].includes(op)) { for (const k of [t, v]) if (!k.at.k) same(k, num()); if (op === '/' && t.at.k === 'num') t.at.dec = true; return t; }
    later.push({ run: () => { const a = t.at, b = v.at; if (a.k === 'num' && b.k === 'num') { if (b.dec) a.dec = true; return true; } if (a.k && b.k) { if (a.k === 'list' && b.k === 'list') same(a.of, b.of); return true; } if (a.k && ['num', 'text'].includes(a.k)) { same(v, K(a.k, { dec: false })); return true; } if (b.k && ['num', 'text', 'list'].includes(b.k)) { same(t, b.k === 'list' ? list(b.of) : K(b.k, { dec: b.dec })); return true; } return false; }, guess: () => { if (!t.at.k) same(t, num()); } });
    return t;
  };
  const index = (e, sc) => {
    const o = x(e.object, sc), key = e.index;
    if (key?.kind === 'slice') {
      for (const p of [key.start, key.end, key.step]) if (p) { const pk = x(p, sc); if (!pk.at.k) same(pk, num()); }
      const out = K();
      later.push({ run: () => { const a = o.at; if (!a.k) return false; if (a.k === 'list') same(out, list(a.of)); else if (a.k === 'text') same(out, K('text')); else if (a.k === 'tuple' && !key.step && !key.start && key.end?.kind === 'literal' && key.end.value > 0) same(out, K('tuple', { items: a.items.slice(0, key.end.value) })); else if (a.k === 'tuple') { const l = list(); a.items.forEach((i) => same(i, l.of)); same(out, l); } return true; }, guess: () => { if (!o.at.k) same(o, Object.assign(list(), { guessed: true })); } });
      return out;
    }
    const k = x(key, sc), out = K();
    later.push({ run: () => {
      const a = o.at; if (a.k === 'nothing') return false; if (!a.k) { if (k.at.k === 'text' || k.at.k === 'tuple') same(o, map()); else return false; }
      const b = o.at;
      if (b.k === 'list') { same(b.of, out); if (!k.at.k) same(k, num()); } else if (b.k === 'map') { same(b.key, k);
        // Walking down a tree (cursor = cursor[key]) joins two maps, not
        // every value in the map. A sibling entry may hold a number or flag.
        if (out.at !== b) same(b.of, out); } else if (b.k === 'text') { same(out, K('text')); if (!k.at.k) same(k, num()); }
      else if (b.k === 'tuple') { const n = key.kind === 'literal' ? Number(key.value) : null; const i = n !== null ? (n < 0 ? b.items.length + n : n) : null; if (i !== null && b.items[i]) same(b.items[i], out); else b.items.forEach((y) => same(y, out)); }
      return true;
    }, guess: () => { if (!o.at.k) same(o, Object.assign(list(), { guessed: true })); } });
    return out;
  };
  const call = (e, sc) => {
    const args = e.args ?? [], c = e.callee;
    const pos = args.filter((a) => a.kind !== 'named' && a.kind !== 'spread');
    const ks = all(args, sc);
    /** A call of a function that a name or a field holds: what it is given and gives back. */
    const held = (k) => { const ps = pos.map(() => K()), out = K(); same(k, func(ps, out)); pos.forEach((a, i) => { const g = x(a, sc); later.push({ run: () => passed(g, ps[i]) }); }); return out; };
    // sorted(xs, key=lambda x: …): x is an item of the list.
    for (const a of args) if (a.kind === 'named' && a.value?.kind === 'lambda' && ['key'].includes(a.name)) {
      const list0 = c?.kind === 'member' && c.property === 'sort' ? x(c.object, sc) : pos[0] ? x(pos[0], sc) : null;
      const ps = (a.value.params ?? []).map((p) => (typeof p === 'string' ? p : p.name));
      if (list0 && ps.length === 1) x(a.value.body, { name: null, parent: sc, vars: new Map([[ps[0], eachOf(list0)]]), funcs: new Map() });
    }
    if (c?.kind === 'name') {
      const n = c.name;
      const f = funcOf(sc, n);
      if (f) { pos.forEach((a, i) => { if (f.params[i]) { const k = x(a, sc); later.push({ run: () => passed(k, f.params[i].kind) }); } }); return f.ret; }
      if (classes.has(n)) { const init = classes.get(n).get('__init__'); if (init?.params) pos.forEach((a, i) => { if (init.params[i + 1]) { const k = x(a, sc); later.push({ run: () => passed(k, init.params[i + 1].kind) }); } }); return K('record', { cls: n, ...(markers.has(n) ? { marker: true } : {}) }); }
      const v = lookup(sc, n); if (v && [undefined, null, 'func', 'nothing'].includes(v.at.k)) return held(v);
      const a = ks[0];
      const from = imports.get(n) ?? n;
      switch (from) {
        case 'len': return num();
        case '__quot__': case '__rem__': ks.forEach((k) => { if (!k.at.k) same(k, num()); }); return num();
        case 'range': ks.forEach((k) => { if (!k.at.k) same(k, num()); }); return list(num());
        case 'abs': return num(a?.at.dec);
        case 'int': {
          // A slice parsed as an integer is a stretch of digits. Prefer
          // this evidence to the later guess that any subscript is a list.
          const part = pos[0];
          if (part?.kind === 'index' && part.index?.kind === 'slice') {
            const source = x(part.object, sc);
            if (!source.at.k) same(source, K('text', { guessed: true }));
          }
          return num();
        }
        case 'ord': case 'hash': return num();
        case 'math.floor': case 'math.ceil': case 'math.trunc': case 'math.gcd': return num();
        case 'math.exp': return num(true);
        case 'float': return num(true);
        case 'round': return num(args.length > 1);
        case 'str': case 'chr': case 'bin': case 'hex': case 'repr': case 'input': if (from === 'chr' && a && !a.at.k) same(a, num()); return K('text');
        case 'bool': case 'any': case 'all': case 'isinstance': return K('bool');
        case 'sum': { const out = num(); if (a) { const it = eachOf(a); later.push({ run: () => { if (!it.at.k) return false; if (it.at.dec) out.at.dec = true; return true; }, guess: () => { if (!it.at.k) same(it, num()); } }); } return out; }
        case 'min': case 'max': { if (pos.length === 1) { const it = eachOf(x(pos[0], sc)); return it; } const out = K(); pos.forEach((p) => { const k = x(p, sc); later.push({ run: () => { if (!k.at.k) { if (!out.at.k) return false; same(k, shape(out)); } same(out, shape(k)); return true; }, guess: () => { if (!k.at.k) same(k, num()); } }); }); return out; }
        // (A copy is of the kind it copies.)
        case 'copy.copy': case 'copy.deepcopy': return a ?? K();
        case 'deque': case 'collections.deque': return a ? queue(eachOf(a)) : queue();
        case 'sorted': case 'reversed': case 'list': case 'tuple': return plain(a ? list(eachOf(a)) : list());
        case 'set': case 'frozenset': return a ? set(eachOf(a)) : set();
        case 'OrderedDict': return Object.assign(map(), { ordered: true });
        case 'dict': { const m = map(); if (a) later.push({ run: () => { if (!a.at.k) return false; if (a.at.k === 'map') same(a, m); return true; } }); return m; }
        case 'Counter': { const c0 = map(a ? eachOf(a) : K(), num()); c0.zero = 'num'; return c0; }
        case 'defaultdict': { const n0 = args[0]?.kind === 'name' ? args[0].name : ''; const d0 = map(K(), n0 === 'int' ? num() : n0 === 'list' ? list() : n0 === 'set' ? set() : K()); d0.zero = { int: 'num', list: 'list', set: 'set' }[n0] ?? 'other'; return d0; }
        case 'enumerate': return list(K('tuple', { items: [num(), a ? eachOf(a) : K()] }));
        case 'map': { if (pos.length !== 2) return K(); const it = eachOf(ks[1]); const f1 = pos[0].kind === 'name' ? pos[0].name : ''; if (pos[0].kind === 'lambda') return list(); return list(f1 === 'str' ? K('text') : ['int', 'len', 'ord', 'abs', 'float'].includes(f1) ? num(f1 === 'float') : (() => { const f2 = funcOf(sc, f1); if (f2?.params[0]) { later.push({ run: () => passed(it, f2.params[0].kind) }); return f2.ret; } return K(); })()); }
        case 'next': return a ? eachOf(a) : K();
        case 'bisect.bisect_left': case 'bisect.bisect_right': case 'bisect.bisect': return num();
        case 'zip': return list(K('tuple', { items: pos.map((p) => eachOf(x(p, sc))) }));
        case 'divmod': return K('tuple', { items: [num(), num()] });
        case 'pow': return num();
        case 'print': return K('nothing');
        case 'heappush': case 'heappop': case 'heapify': case 'heapreplace': case 'heappushpop': return heap(from, ks);
        case 'nlargest': case 'nsmallest': return ks[1] ? list(eachOf(ks[1])) : list();
        case 'bisect.insort': case 'bisect.insort_left': case 'bisect.insort_right': return K('nothing');
        default: return K();
      }
    }
    if (c?.kind !== 'member') return c ? held(x(c, sc)) : K();
    const m = c.property;
    if (c.object.kind === 'name' && imports.has(c.object.name) && !lookup(sc, c.object.name)) {
      const lib = imports.get(c.object.name);
      if (lib === 'heapq') return ['nlargest', 'nsmallest'].includes(m) ? (ks[1] ? list(eachOf(ks[1])) : list()) : heap(m, ks);
      if (lib === 'collections') return call({ ...e, callee: { kind: 'name', name: m } }, sc);
      if (lib === 'bisect') return m.startsWith('insort') ? K('nothing') : num();
      if (lib === 'math') return num(!['floor', 'ceil', 'gcd', 'isqrt', 'comb', 'factorial'].includes(m));
      return K();
    }
    const o = x(c.object, sc), out = K();
    const method = () => { const a = o.at; if (a.k !== 'record') return false; const f = classes.get(a.cls)?.get(m); if (!f && fields.has(a.cls)) { same(held(field(a.cls, m)), out); return true; } if (f?.params) { pos.forEach((p, i) => { if (f.params[i + 1]) passed(x(p, sc), f.params[i + 1].kind); }); same(f.ret, out); } return true; };
    const userNames = [...classes].filter(([, ms]) => ms.has(m));
    if (o.at.k === 'record') { method(); return out; }
    const want = userNames.length && !o.at.k ? null : TEXT.has(m) ? K('text') : LIST.has(m) ? list() : SET.has(m) ? set() : MAP.has(m) ? map() : null;
    if (want && !o.at.k) same(o, want);
    later.push({ run: () => {
      const a = o.at; if (!a.k || a.k === 'nothing') return false;
      if (a.k === 'record') return method();
      if (a.k === 'list') {
        if (DEQUE.has(m) && !a.plain) a.queue = true;
        if (m === 'extendleft' && ks[0]) same(eachOf(ks[0]), a.of);
        if (['append', 'appendleft', 'remove', 'index', 'count'].includes(m) && ks[0]) same(ks[0], a.of);
        if (m === 'insert' && ks[1]) same(ks[1], a.of);
        if (m === 'extend' && ks[0]) { const it = eachOf(ks[0]); same(it, a.of); }
        if (m === 'pop' || m === 'popleft') same(out, a.of);
        if (m === 'copy') same(out, list(a.of));
        if (m === 'index' || m === 'count') same(out, num());
      } else if (a.k === 'set') {
        if (['add', 'remove', 'discard'].includes(m) && ks[0]) same(ks[0], a.of);
        if (m === 'pop') same(out, a.of);
        if (['union', 'intersection', 'difference', 'copy'].includes(m)) same(out, set(a.of));
      } else if (a.k === 'map') {
        if (['get', 'pop', 'setdefault'].includes(m) && ks[0]) { same(ks[0], a.key);
          if (out.at === a && (m === 'get' || m === 'setdefault')) {
            if (ks[1] && ks[1].at.k !== 'nothing') same(ks[1], o);
            if (m === 'get' && !ks[1]) a.opt = true;
            return true;
          }
          if (ks[1]) { if (ks[1].at.k !== 'nothing') same(ks[1], a.of); } if (m === 'get' && (!ks[1] || ks[1].at.k === 'nothing')) { const v = shape(a.of); same(out, v === a.of ? a.of : v); out.at.opt = true; } else same(out, a.of); }
        if (m === 'keys') same(out, list(a.key));
        if (m === 'values') same(out, list(a.of));
        if (m === 'items' || m === 'most_common') same(out, list(K('tuple', { items: [a.key, a.of] })));
        if (m === 'copy') same(out, map(a.key, a.of));
      } else if (a.k === 'text') {
        same(out, YES.has(m) ? K('bool') : ['find', 'rfind', 'index', 'count'].includes(m) ? num() : m === 'split' || m === 'splitlines' ? list(K('text')) : K('text'));
        if (m === 'join' && ks[0]) { const it = eachOf(ks[0]); if (!it.at.k) same(it, K('text')); }
      }
      return true;
    }, guess: () => { if (o.at.k === 'nothing' && userNames.length === 1) same(o, K('record', { cls: userNames[0][0], guessed: true })); if (o.at.k) return; if (m === 'pop') same(o, args.length === 2 ? map() : list()); else if (userNames.length === 1) same(o, K('record', { cls: userNames[0][0], guessed: true })); } });
    return out;
  };
  /** A value given to an input: they share a kind, but a whole number given where a decimal may come stays whole. */
  const passed = (k, p) => { if (!k.at.k) { if (!p.at.k || p.at.k === 'nothing') return false; same(k, shape(p)); return true; } if (k.at.k === 'nothing') { p.at.opt = true; return true; } if (k.at.k === 'num' && p.at.k === 'num') { if (k.at.dec) p.at.dec = true; return true; } same(p, shape(k)); if (k.at.opt) p.at.opt = true; return true; };
  const heap = (m, ks) => {
    const h = ks[0]; if (!h) return K();
    if (!h.at.k) same(h, list());
    h.at.heap = true;
    if (ks[1] && h.at.of) same(ks[1], h.at.of);
    return m === 'heappush' || m === 'heapify' ? K('nothing') : h.at.of ?? K();
  };

  const steps = (ss, sc) => { for (const s of ss ?? []) {
    const e = s.expr;
    if (isInner(s)) { steps(s.children, sc.funcs.get(e.name)); finish(sc.funcs.get(e.name)); continue; }
    if (e?.kind === 'loop' && e.form === 'each') { const it = x(e.iterable, sc); give(e.targets.length === 1 ? e.targets[0] : { kind: 'array', items: e.targets }, eachOf(it), sc); }
    else if (e?.kind === 'loop') x(e.test ?? e.condition, sc);
    else if (e?.kind === 'if') x(e.test, sc);
    else if (e?.kind === 'return') { const home = sc; if (e.value) { const k = x(e.value, sc); home.gives = true; if (k.at.k === 'nothing') home.ret.at.opt = true; if (!(e.value.kind === 'literal' && e.value.type === 'null')) later.push({ run: () => { if (!k.at.k || k.at.k === 'nothing') { if (!home.ret.at.k || home.ret.at.k === 'nothing') return false; same(k, shape(home.ret)); } else passed(k, home.ret); return true; } }); } }
    else if (e) x(e, sc);
    steps(s.children, sc); steps(s.otherwise, sc);
  } };
  const finish = () => {};
  const defaults = (sc) => { for (const p of sc.params) if (p.dflt) { const k = x(p.dflt, null); if (k.at.k === 'nothing') p.kind.at.opt = true; else passed(k, p.kind); } for (const f of sc.funcs.values()) defaults(f); };
  for (const f of fns) defaults(scopes.get(f));
  for (const f of fns) steps(f.steps, scopes.get(f));
  // What was found out may tell more: go round until nothing new, then take one careful guess and go round again.
  const round = () => { let moved = false; for (let i = 0; i < later.length; i++) { const l = later[i]; if (!l.done && l.run()) { l.done = true; moved = true; } } return moved; };
  for (let k = 0; k < 10000; k++) {
    while (round());
    const open = later.find((l) => !l.done && l.guess && !l.guessed);
    if (!open) break;
    open.guessed = true;
    open.guess();
  }
  // A value whose field is read (node.next), and that is nothing this file knows: an object of a class from elsewhere.
  for (const o of [...read, ...writes.map(([w]) => w)]) { const a = o.at; if (!a.k || a.k === 'nothing') a.obj = true; }
  const written = new Set(writes.filter(([o]) => o.at.k === 'record').map(([o, f]) => `${o.at.cls}.${f}`));
  return { written, compScopes, adopt: (e, k) => { of.set(e, k); return e; }, of: (e) => (of.get(e) ?? K()).at, scopes, fields, lookup, funcOf, tops, moduleKinds, later };
}
