// Make small random programs in a language from its grammar (grammars.mjs), and make a program smaller.
//
// A grammar is a table of templates. A hole says what kind of value goes there:
//   {I} whole number  {F} number with a fraction  {S} text  {B} yes/no  {L} list of whole numbers  {T} list of texts
//   {M} texts to whole numbers  {E} set of whole numbers  {Q} list of lists of whole numbers
//   {#} a small literal 1 to 5     {vL} a name that holds an {L} and may be changed      {new:I} a new name for an {I}
//   {x} a name the template itself makes (bind), seen only by the holes marked with it: {I^x}      {*} a block of steps
export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const NAMES = 'n a i x y total count first last value item word key left right size text number result row each top end start order rest it best seen name list2 line page step limit'.split(' ');
const HOLE = /\{(\*|#|new:[A-Z]|v[A-Z]|[A-Z](?:\^[a-z,]+)?|[a-z])\}/g;

export class Maker {
  constructor(g, seed) { this.g = g; this.r = rng(seed); this.loops = 0; }
  pick(a) { return a[Math.floor(this.r() * a.length)]; }
  many(lo, hi) { return lo + Math.floor(this.r() * (hi - lo + 1)); }
  fresh(scope) { const used = new Set(scope.map((v) => v.n)); const free = NAMES.filter((n) => !used.has(n) && !(this.g.avoid ?? []).includes(n)); return this.pick(free); }
  literal(t) {
    const I = () => String(this.pick([0, 1, 2, 3, 4, 5, 7, 10, 12, -1, -2, -3, -7])), S = () => this.pick(['', 'a', 'b', 'ab', 'ba', 'A', 'Bb', 'a b', ' a ', 'abc', 'a,b', '12', 'aab', 'x1']);
    const l = this.g.lit;
    switch (t) {
      case '#': return String(this.many(1, 5));
      case 'I': return I(); case 'F': return this.pick(['0.5', '1.5', '2.25', '-1.5', '3.0', '0.1']); case 'S': return JSON.stringify(S()); case 'B': return l.B[this.many(0, 1)];
      case 'L': return l.L(Array.from({ length: this.many(0, 4) }, I)); case 'T': return l.T(Array.from({ length: this.many(0, 4) }, () => JSON.stringify(S())));
      case 'E': return l.E([...new Set(Array.from({ length: this.many(0, 4) }, I))]); case 'Q': return l.Q(Array.from({ length: this.many(0, 3) }, () => (l.A ?? l.L)([I(), I()])));
      case 'A': case 'D': case 'P': case 'K': return l[t](Array.from({ length: this.many(0, 4) }, I));
      case 'M': { const ks = [...new Set(Array.from({ length: this.many(0, 3) }, S))]; return l.M(ks.map((k) => [JSON.stringify(k), I()])); }
      default: throw new Error(t);
    }
  }
  lit(t) { const s = this.literal(t); return { t, lit: s, p: s.startsWith('-') ? this.g.neg : 100 }; }
  /** An expression of kind t. */
  expr(t, scope, d) {
    if (t === '#') return this.lit('#');
    const vars = scope.filter((v) => v.t === t);
    const tpls = this.g.expr.filter((e) => e.t === t && !(this.loops && e.grows));
    if (d <= 0 || !tpls.length || this.r() < 0.18) return vars.length && this.r() < 0.8 ? { t, v: this.pick(vars).n, p: 100 } : this.lit(t);
    return this.fill(this.pick(tpls), scope, d - 1);
  }
  fill(e, scope, d) {
    const names = {}; let sc = scope;
    for (const [x] of Object.entries(e.bind ?? {})) { names[x] = this.fresh(sc); sc = [...sc, { n: names[x], t: '-' }]; }
    const kids = [];
    for (const [, h] of e.s.matchAll(HOLE)) {
      if (/^[a-z]$/.test(h)) { kids.push({ name: names[h] }); continue; }
      if (h === '*') { kids.push(null); continue; }
      if (h === '#') { kids.push(this.lit('#')); continue; }
      if (h.startsWith('new:')) { const n = this.fresh(sc); kids.push({ name: n, made: h[4] }); continue; }
      if (h[0] === 'v') { const ok = scope.filter((v) => v.t === h[1] && !v.locked); if (!ok.length) return e.k ? null : this.lit(e.t); kids.push({ t: h[1], v: this.pick(ok).n, p: 100, fixed: true }); continue; }
      const [k, seen] = h.split('^'); const inner = [...scope.filter((v) => !Object.values(names).includes(v.n)), ...(seen ? seen.split(',').map((x) => ({ n: names[x], t: e.bind[x], locked: true })) : [])];
      // (Inside a lambda, Java and C# only read names that never change; the grammar says so.)
      kids.push(this.expr(k, seen && this.g.finalOnly ? inner.filter((v) => v.locked || v.final) : inner, d));
    }
    return { t: e.t, e, kids, names, p: e.p ?? 100 };
  }
  block(scope, d, size) { const out = []; let sc = scope; for (let i = 0; i < size; i++) { const s = this.step(sc, d); if (!s) continue; out.push(s); for (const k of s.kids) if (k?.made) sc = [...sc, { n: k.name, t: k.made }]; if (s.e.ends) break; } return out; }
  step(scope, d) {
    const e = this.pick(this.g.step.filter((s) => (!s.deep || d > 0) && (!s.loop || this.loops) && !(s.grows && this.loops)));
    const s = this.fill(e, scope, this.many(0, 2)); if (!s) return null;
    const bound = Object.entries(e.bind ?? {}).map(([x, t]) => ({ n: s.names[x], t, locked: true }));
    // What a loop goes over is not changed inside it.
    const used = new Set(e.over ? names(s) : []); const inner = [...scope.map((v) => (used.has(v.n) ? { ...v, locked: true } : v)), ...bound];
    let i = 0; for (const [, h] of e.s.matchAll(HOLE)) { if (h === '*') { if (e.over) this.loops++; s.kids[i] = { block: this.block(inner, d - 1, this.many(1, 3)) }; if (e.over) this.loops--; } i++; }
    return s;
  }
  program() {
    const kinds = Object.keys(this.g.types), ps = []; let scope = [];
    for (let i = this.many(1, 3); i > 0; i--) { const n = this.fresh(scope), t = this.pick(kinds); ps.push({ n, t }); scope = [...scope, { n, t }]; }
    const big = this.r(); const body = big < 0.3 ? [] : this.block(scope, big < 0.75 ? 1 : 2, big < 0.75 ? this.many(1, 2) : this.many(2, 4)); const all = [...scope, ...body.flatMap((s) => s.kids.filter((k) => k?.made).map((k) => ({ n: k.name, t: k.made })))];
    const ret = this.pick(kinds);
    return { ps, body, ret: this.expr(ret, all, big < 0.3 ? this.many(1, 3) : this.many(0, 2)), calls: Array.from({ length: 3 }, () => ps.map((p) => this.lit(p.t))), typed: this.r() < 0.5 };
  }
}
const names = (n) => (n?.v ? [n.v] : (n?.kids ?? []).flatMap(names));

/** The text of an expression or a step. An operand gets brackets only when the language needs them. */
export function text(n, g) {
  if (n.lit !== undefined) return n.lit; if (n.v) return n.v; if (n.name) return n.name;
  let i = 0, first = true; const s = n.e.s;
  return s.replace(HOLE, (m, h, at) => {
    const k = n.kids[i++]; if (h === '*') return `\u0001${lines(k.block, g).join('\n')}\u0002`; if (k.name) return k.name;
    const after = s[at + m.length], t = text(k, g), postfix = (after === '.' || after === '[') && !s.slice(at + m.length).startsWith('..');
    const need = postfix ? 100 : n.p < 100 && !n.e.loose ? (first && !n.e.unary ? n.p : n.p + 1) : n.e.m ?? 0; first = false;
    return k.p < need || (postfix && /^\d/.test(t)) ? `(${t})` : t;
  });
}
export function lines(steps, g) {
  if (!steps.length) return g.empty ? [g.empty] : [];
  return steps.flatMap((s) => {
    const out = []; let ind = 0;
    for (const part of text(s, g).split(/(\u0001|\u0002|\n)/)) { if (part === '\u0001') { ind++; continue; } if (part === '\u0002') { ind--; continue; } if (part === '\n' || part === '') continue; out.push(g.tab.repeat(ind) + part); }
    return out;
  });
}
/** Every step and place of a program, with smaller versions of it. */
export function* smaller(p, g, r) {
  const copy = (x) => JSON.parse(JSON.stringify(x));
  for (let i = 0; i < p.calls.length && p.calls.length > 1; i++) { const q = copy(p); q.calls = [p.calls[i]]; yield q; }
  const blocks = function* (b, path) { for (let i = 0; i < b.length; i++) { yield [path, i, b[i]]; for (let j = 0; j < b[i].kids.length; j++) if (b[i].kids[j]?.block) yield* blocks(b[i].kids[j].block, [...path, i, 'kids', j, 'block']); } };
  const at = (q, path) => path.reduce((o, k) => o[k], q);
  for (const [path, i, s] of blocks(p.body, ['body'])) {
    let q = copy(p); at(q, path).splice(i, 1); yield q;
    const inner = s.kids.filter((k) => k?.block); for (const k of inner) { q = copy(p); at(q, path).splice(i, 1, ...copy(k.block)); yield q; }
  }
  const exprs = function* (n, path) { if (!n) return; if (n.block) { for (let i = 0; i < n.block.length; i++) yield* exprs(n.block[i], [...path, 'block', i]); return; } if (n.t && n.t !== '#' && !n.fixed) yield [path, n]; for (let i = 0; i < (n.kids?.length ?? 0); i++) yield* exprs(n.kids[i], [...path, 'kids', i]); };
  const below = (n) => (n?.kids ?? []).flatMap((k) => (k?.block ? [] : [k, ...below(k)])).filter((k) => k?.t);
  const places = [...exprs(p.ret, ['ret']), ...p.body.flatMap((s, i) => [...exprs(s, ['body', i])])];
  for (const [path, n] of places) {
    const put = (x) => { const q = copy(p); at(q, path.slice(0, -1))[path.at(-1)] = copy(x); return q; };
    if (n.e?.k) continue;
    for (const k of below(n)) if (k.t === n.t) yield put(k);
    if (n.lit === undefined) for (const s of g.small[n.t] ?? []) yield put({ t: n.t, lit: s, p: 100 });
  }
  for (let c = 0; c < p.calls.length; c++) for (let i = 0; i < p.ps.length; i++) for (const s of g.small[p.ps[i].t] ?? []) if (p.calls[c][i].lit !== s && p.calls[c][i].lit.length > s.length) { const q = copy(p); q.calls[c][i].lit = s; yield q; }
  for (let i = 0; i < p.ps.length && p.ps.length > 1; i++) { const q = copy(p); q.ps.splice(i, 1); for (const c of q.calls) c.splice(i, 1); yield q; }
}
export const size = (src) => src.length;
/** The templates a program uses. */
export const used = (p) => { const out = new Set(); const go = (n) => { if (!n) return; if (n.block) return n.block.forEach(go); if (n.e) out.add(n.e.s); (n.kids ?? []).forEach(go); }; go(p.ret); p.body.forEach(go); return out; };
