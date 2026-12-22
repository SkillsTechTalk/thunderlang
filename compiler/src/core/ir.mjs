// Thunder IR: a checked function as small steps, each doing one thing, in the order they happen. (thunder ir; docs/ir.md)
//
//   Give price * qty - 1   ─▶   %1 = load price    %2 = load qty    %3 = multiply %1 %2    %4 = whole 1
//                               %5 = subtract %3 %4    give %5
//
// Nothing is left to the reader: which value is worked out first, what "and" skips, when a value is checked. A function can
// be read two ways: as it was written, or after the compiler's own rewriting (lower.mjs). ir-run.mjs runs either one, so
// the two can be compared (ir-check.mjs). What has no step here is refused by name, with its line. Browser-safe.

export const IR_SCHEMA = 'thunder-ir-v1';
export class NotInIr extends Error { constructor(message, line) { super(message); this.line = line ?? null; } }

const NUMBERS = { '+': 'add', '-': 'subtract', '*': 'multiply', '/': 'divide', div: 'divide without the remainder', floordiv: 'divide rounded down', rem: 'remainder', mod: 'mod' };
const ASKS = { '==': 'is', '!=': 'is not', '<': 'less', '<=': 'at most', '>': 'more', '>=': 'at least' };
const OF = new Set(['keys', 'values', 'sum', 'count', 'length', 'min', 'max', 'first', 'last', 'abs', 'uppercase', 'lowercase']);
const FN = { indexIn: 'index in', exp: 'e to the power of', sameOne: 'same one', copyOf: 'copy', fullCopyOf: 'full copy', sortedBy: 'sorted by keys', unpack: 'parts', counted: 'counted', mapOf: 'map', takeFirst: 'take first', takeLast: 'take last', numbered: 'numbered', reversed: 'reversed' };
const TO = { text: 'as text', number: 'as number', whole: 'as whole number' };
const YES_NO = new Set(['cmp', 'contains', 'between', 'adj', 'isNothing', 'not', 'bool', 'affix']);
const PLAIN = ['whole', 'number', 'money', 'bool', 'text', 'list', 'map', 'record', 'optional', 'nothing'];

class Builder {
  constructor(outer = null) { this.steps = []; this.n = outer ? outer.n : { v: 0 }; this.rename = outer ? outer.rename : new Map(); this.item = outer?.item ?? null; this.subject = outer?.subject ?? null; this.line = outer?.line ?? 0; }
  inside(fill) { const b = new Builder(this); fill(b); return b.steps; }
  no(what, line) { throw new NotInIr(what, line ?? this.line); }
  put(op, rest = {}) { this.steps.push({ op, ...rest, at: this.line }); }
  make(op, rest = {}) { const to = `%${++this.n.v}`; this.steps.push({ op, to, ...rest, at: this.line }); return to; }
  hidden(base) { return `${base}~${++this.n.v}`; }
  named(py) { return this.rename.get(py) ?? py; }

  // ── values ──
  yes(e) { const v = this.x(e); return e.type?.k === 'bool' || YES_NO.has(e.k) || (e.k === 'bin' && (e.op === 'and' || e.op === 'or')) ? v : this.make('must be yes or no', { of: v }); }
  /** One of two ways, each giving a value. */
  pick(cond, a, b) { const to = `%${++this.n.v}`, way = (f) => this.inside((x) => { x.put('keep', { to, of: f(x) }); }); const then = way(a), otherwise = way(b); this.put('if', { cond, then, otherwise }); return to; }
  x(e) {
    if (e.line) this.line = e.line;
    switch (e.k) {
      case 'num': return this.make(e.whole ? 'whole' : 'number', { text: e.text.replace(/_/g, '') });
      case 'money': return this.make('money', { text: String(e.text).replace(/[$,_\s]/g, '') });
      case 'percent': { const [a, b = ''] = String(e.text).replace(/[%_\s]/g, '').split('.'), t = (a + b).padStart(b.length + 3, '0'); return this.make('number', { text: `${t.slice(0, -b.length - 2)}.${t.slice(-b.length - 2)}` }); } // 7% is 0.07
      case 'bool': return this.make('yes or no', { v: !!e.v });
      case 'nothing': return this.make('nothing');
      case 'paren': return this.x(e.e);
      case 'str': { const of = e.parts.map((p) => (typeof p === 'string' ? { text: p } : { v: this.x(p.e) })); return of.length <= 1 && of.every((p) => p.text != null) ? this.make('text', { text: of[0]?.text ?? '' }) : this.make('text of', { of }); }
      case 'list': return e.items ? this.make('list', { of: e.items.map((i) => this.x(i)) }) : this.make('map', { of: [] });
      case 'map': return this.make('map', { of: [] });
      case 'conv': if (!TO[e.to]) this.no(`Turning this into a ${e.to}`, e.line); return this.make(TO[e.to], { of: this.x(e.e) });
      case 'name': return this.name(e);
      case 'neg': return this.make('negate', { of: this.x(e.e) });
      case 'not': return this.make('not', { of: this.yes(e.e) });
      case 'when': { const c = this.yes(e.cond); return this.pick(c, (b) => b.x(e.a), (b) => b.x(e.b)); }
      case 'bin': {
        if (e.op === 'and' || e.op === 'or') { const c = this.yes(e.l), rest = (b) => b.yes(e.r), settled = (b) => b.make('yes or no', { v: e.op === 'or' }); return e.op === 'and' ? this.pick(c, rest, settled) : this.pick(c, settled, rest); }
        if (!NUMBERS[e.op]) this.no(`"${e.op}"`, e.line);
        const l = this.x(e.l), r = this.x(e.r); this.line = e.line ?? this.line; return this.make(NUMBERS[e.op], { of: [l, r] });
      }
      case 'cmp': {
        const l = e.r.k === 'bool' && (e.op === '==' || e.op === '!=') ? this.yes(e.l) : this.x(e.l), r = this.x(e.r);
        return this.make(ASKS[e.op], { of: [l, r] });
      }
      case 'between': { const lo = this.x(e.lo), v = this.x(e.e), c = this.make('at most', { of: [lo, v] }); return this.pick(c, (b) => b.make('at most', { of: [v, b.x(e.hi)] }), (b) => b.make('yes or no', { v: false })); }
      case 'contains': { const r = this.x(e.r); return this.make('holds', { of: [this.x(e.l), r] }); }
      case 'isNothing': { const v = this.make('is nothing', { of: this.x(e.e) }); return e.neg ? this.make('not', { of: v }) : v; }
      case 'adj': { const v = this.x(e.e); if (e.adj === 'empty') return this.make('is', { of: [this.make('the length', { of: v }), this.make('whole', { text: '0' })] }); return this.make({ positive: 'more', negative: 'less', zero: 'is' }[e.adj], { of: [v, this.make('whole', { text: '0' })] }); }
      case 'round': { const v = this.x(e.e); return this.make(e.mode ? `rounded ${e.mode}` : 'rounded', e.places ? { of: v, places: this.x(e.places) } : { of: v }); }
      case 'op': if (!OF.has(e.op)) this.no(`"the ${e.op} of"`, e.line); return this.make(`the ${e.op === 'count' ? 'length' : e.op}`, { of: this.x(e.arg) });
      case 'at': { const o = this.x(e.obj), k = this.x(e.key); return this.make(e.objKind === 'list' ? 'item' : e.objKind === 'map' ? 'map entry' : 'entry', { of: o, key: k, ...(e.dflt ? { other: this.x(e.dflt) } : {}) }); }
      case 'field': if (!e.static) return this.make('named field', { of: this.x(e.obj), name: e.text }); return this.make('field', { of: this.x(e.obj), name: e.py });
      case 'new': return this.make('new record', { record: e.py, fields: e.fields.map((f) => ({ name: f.py, v: this.x(f.e) })) });
      case 'call': if (e.method || e.args.some((a) => !a || a.k === 'notGiven')) this.no('This call', e.line); { const of = e.args.map((a) => this.x(a)); this.line = e.line ?? this.line; return this.make('call', { name: e.py, of }); }
      case 'fn': {
        if (!FN[e.fn]) this.no(`"${e.fn}"`, e.line);
        return this.make(FN[e.fn], { of: e.args.map((a) => this.x(a)) });
      }
      case 'where': case 'from': return this.filtered(e);
      case 'sortedValues': return this.make('sorted', { of: this.x(e.list), down: this.make('yes or no', { v: !!e.desc }) });
      case 'sorted': { if (e.mapSort || e.field?.dynamic) this.no('Sorting this', e.line); const list = this.x(e.list), keys = this.eachOf(list, (b, it) => b.make('field', { of: it, name: e.field.py })); return this.make('sorted by keys', { of: [list, keys, this.make('yes or no', { v: !!e.desc })] }); }
      // The two forms below are rewritten by the compiler before a program runs. Here they mean what they say.
      case 'comp': return this.comp(e);
      case 'sortedKey': { const list = this.x(e.list), keys = this.eachOf(list, (b, it) => { b.item = it; return b.x(e.cond); }); return this.make('sorted by keys', { of: [list, keys, this.make('yes or no', { v: !!e.desc })] }); }
      default: return this.no({ date: 'A date', today: 'Today', dot: 'A library', readFile: 'Reading a file', httpCall: 'Calling a service', secret: 'A secret', conv: 'Turning one kind into another', callValue: 'A function held in a name', funcValue: 'A function held in a name' }[e.k] ?? `"${e.k}"`, e.line);
    }
  }
  name(e) {
    const r = e.ref ?? {};
    if (r.kind === 'subject') return this.subject ?? this.no('This name', e.line);
    if (r.kind === 'elem') return this.item ?? this.no('"it" here', e.line);
    if (r.kind === 'elemField') return this.make('field', { of: this.item ?? this.no('This field', e.line), name: r.py });
    if (r.kind === 'elemKey') return this.no('A field of something whose kind is not known', e.line);
    if (r.kind === 'const') return this.make('load kept', { name: r.py });
    if (r.kind !== 'var' && r.kind !== 'param') this.no(r.kind === 'store' || r.store ? 'A saved list' : `"${e.text ?? e.name}" here`, e.line);
    return this.make('load', { name: this.named(r.py ?? e.name.replace(/ /g, '_')) });
  }
  /** A new list: `give` for each item of one. */
  eachOf(list, give, when = null) {
    const out = this.make('list', { of: [] }), it = `%${++this.n.v}`;
    this.put('for each', { of: list, to: it, body: this.inside((b) => { if (when) b.put('if', { cond: when(b, it), then: b.inside((c) => c.put('append', { to: out, of: give(c, it) })), otherwise: [] }); else b.put('append', { to: out, of: give(b, it) }); }) });
    return out;
  }
  filtered(e) {
    const inner = e.k === 'where' ? e : e.list.k === 'where' ? e.list : null, list = this.x(inner ? inner.list : e.list);
    if (e.k === 'from' && e.field.dynamic) this.no('A field of something whose kind is not known', e.line);
    const fits = inner && ((b, it) => { const was = b.item; b.item = it; const v = b.yes(inner.cond); b.item = was; return v; });
    return this.eachOf(list, (b, it) => (e.k === 'from' ? b.make('field', { of: it, name: e.field.py }) : it), fits);
  }
  /** x * 2 for each x in xs where …; or yes/no for "any" and "every", which look no further than they have to. */
  comp(e) {
    const L = e.line, each = e.mode === 'each', first = this.x(e.clauses[0].iter);
    const out = each ? this.make('list', { of: [] }) : `%${++this.n.v}`;
    if (!each) this.put('keep', { to: out, of: this.make('yes or no', { v: e.mode === 'every' }) });
    const was = new Map(this.rename);
    const clause = (b, i) => {
      const c = e.clauses[i]; if (!c) {
        if (each) { b.put('append', { to: out, of: b.x(e.item) }); return; }
        const v = b.yes(e.item); b.put('if', { cond: e.mode === 'any' ? v : b.make('not', { of: v }), then: b.inside((s) => { s.put('keep', { to: out, of: s.make('yes or no', { v: e.mode === 'any' }) }); s.put('leave', { loops: e.clauses.length }); }), otherwise: [] }); return;
      }
      const list = i ? b.x(c.iter) : first, it = `%${++b.n.v}`, names = c.vars.map((v) => [v.py, b.hidden(v.py)]);
      b.put('for each', { of: list, ...(names.length === 2 ? { two: c.iterKind === 'map' ? 'entries' : 'pairs' } : {}), to: it, body: b.inside((s) => {
        for (const [py, own] of names) s.rename.set(py, own);
        if (names.length === 1) s.put('set', { name: names[0][1], of: it });
        else { const parts = names.length === 2 ? it : s.make('parts', { of: [it, s.make('whole', { text: String(names.length) })] }); names.forEach(([, own], k) => s.put('set', { name: own, of: s.make('item', { of: parts, key: s.make('whole', { text: String(k + 1) }) }) })); }
        if (c.cond) { const v = s.yes(c.cond); s.put('if', { cond: v, then: s.inside((t) => clause(t, i + 1)), otherwise: [] }); } else clause(s, i + 1);
      }) });
    };
    clause(this, 0); this.rename.clear(); for (const [k, v] of was) this.rename.set(k, v); this.line = L;
    return out;
  }

  // ── steps ──
  block(body) { for (const s of body) this.stmt(s); }
  rules(rules, v) { for (const r of rules ?? []) this.never(r, v); }
  never(r, v) { this.put('if', { cond: this.ruled(r, v), then: [{ op: 'break rule', value: v, text: r.text, line: r.line, at: this.line }], otherwise: [] }); }
  ruled(r, v) { const was = this.subject; this.subject = v; const c = this.x(r.rule.cond); this.subject = was; return c; }
  assign(t, v, rules) {
    if (t.k === 'name') { this.rules(rules, v); this.put('set', { name: this.named(t.ref?.py), of: v }); return; }
    if (t.k === 'field' && t.static) { const obj = this.x(t.obj); this.put('set field', { of: obj, name: t.py, v }); return; }
    if (t.k === 'field') { const obj = this.x(t.obj); this.put('set named field', { of: obj, name: t.text, v }); return; }
    if (t.k === 'at') { const obj = this.x(t.obj), key = this.x(t.key); this.put(t.objKind === 'list' ? 'set item' : t.objKind === 'map' ? 'set map entry' : 'set entry', { of: obj, key, v }); return; }
    this.no('Changing this', t.line);
  }
  stmt(s) {
    const L = s.line; this.line = L;
    switch (s.k) {
      case 'set': { const v = this.x(s.e); this.line = L; this.assign(s.target, v, s.rules); return; }
      // Set a, b to b, a: every value first, then the names, left to right.
      case 'setMany': {
        let vs = s.values.map((v) => this.x(v)); this.line = L;
        if (s.values.length === 1) { const parts = this.make('parts', { of: [vs[0], this.make('whole', { text: String(s.sets.length) })] }); vs = null; s.sets.forEach((one, i) => this.assign(one.target, this.make('item', { of: parts, key: this.make('whole', { text: String(i + 1) }) }), one.rules)); return; }
        s.sets.forEach((one, i) => this.assign(one.target, vs[i], one.rules)); return;
      }
      case 'say': { const v = this.x(s.e); this.line = L; this.put('say', { of: v }); return; }
      case 'give': { const v = this.x(s.e); this.line = L; this.put('give', { of: v }); return; }
      case 'stop': { const v = this.x(s.e); this.line = L; this.put('stop', { of: v }); return; }
      case 'do': this.x(s.e); return;
      case 'if': {
        const way = (b, i) => { const one = s.branches[i]; if (!one) { if (s.otherwise) b.block(s.otherwise); return; } b.line = one.line ?? L; const c = b.yes(one.cond); b.put('if', { cond: c, then: b.inside((x) => x.block(one.body)), otherwise: b.inside((x) => way(x, i + 1)) }); };
        way(this, 0); return;
      }
      case 'each': {
        const it = `%${++this.n.v}`, list = this.x(s.iter); this.line = L;
        if (s.vars.some((v) => !v)) this.no('This loop', L);
        this.put('for each', { of: list, ...(s.vars.length === 2 ? { two: s.iterKind === 'map' ? 'entries' : 'pairs' } : {}), to: it, body: this.inside((b) => {
          const set = (v, of) => { b.rules(v.rules, of); b.put('set', { name: b.named(v.py), of }); };
          if (s.vars.length === 1) set(s.vars[0], it);
          else { const parts = s.vars.length === 2 ? it : b.make('parts', { of: [it, b.make('whole', { text: String(s.vars.length) })] }); s.vars.forEach((v, i) => set(v, b.make('item', { of: parts, key: b.make('whole', { text: String(i + 1) }) }))); }
          b.block(s.body);
        }) }); return;
      }
      case 'range': { const from = this.x(s.from), to = this.x(s.to), it = `%${++this.n.v}`; this.line = L; this.put('for each', { from, through: to, to: it, body: this.inside((b) => { b.rules(s.v.rules, it); b.put('set', { name: b.named(s.v.py), of: it }); b.block(s.body); }) }); return; }
      case 'times': { const n = this.x(s.count), one = this.make('whole', { text: '1' }); this.line = L; this.put('for each', { from: one, through: n, to: `%${++this.n.v}`, body: this.inside((b) => b.block(s.body)) }); return; }
      case 'while': this.put('repeat', { body: this.inside((b) => { const c = b.yes(s.cond), go = s.until ? b.make('not', { of: c }) : c; b.put('if', { cond: go, then: [], otherwise: [{ op: 'leave', loops: 1, at: L }] }); b.block(s.body); }) }); return;
      case 'leave': this.put('leave', { loops: 1 }); return;
      case 'skip': this.put('skip'); return;
      case 'increase': case 'decrease': {
        if (s.target.k !== 'name' && s.target.k !== 'field' && s.target.k !== 'at') this.no('Changing this', L);
        const was = this.x(s.target), by = this.x(s.e); this.line = L;
        this.assign(s.target, this.make(s.k === 'increase' ? 'add' : 'subtract', { of: [was, by] }), s.rules); return;
      }
      case 'add': case 'remove': {
        if (s.guard) this.no('A list watched by a rule', L);
        const v = this.x(s.e), target = this.x(s.target); this.line = L;
        if (s.targetKind === 'number') { this.assign(s.target, this.make(s.k === 'add' ? 'add' : 'subtract', { of: [target, v] }), s.rules); return; }
        if (s.targetKind === 'list' && s.rules?.length) this.no('Adding to this', L);
        if (s.k === 'add' && s.targetKind !== 'list') { this.assign(s.target, this.make('add to', { of: [target, v] }), s.rules); return; } // (a list is changed; a number or text is added to)
        this.put(s.k === 'add' ? 'append' : 'take out', s.k === 'add' ? { to: target, of: v } : { from: target, of: v }); return;
      }
      case 'tryFail': this.put('try', { body: this.inside((b) => b.stmt(s.stmt)), name: this.named(s.errPy), otherwise: this.inside((b) => b.block(s.handler)) }); return;
      default: this.no({ expect: 'An Expect', scoped: 'Something opened for a block', openFile: 'Something opened for a block', sort: 'Sorting in place', reverse: 'Reversing in place', func: 'A function inside a function' }[s.k] ?? `"${s.k}"`, L);
    }
  }
}

const kindOf = (t) => (!t ? null : t.k === 'map' ? { k: 'map', key: kindOf(t.key), of: kindOf(t.of) } : t.k === 'list' || t.k === 'optional' ? { k: t.k, of: kindOf(t.of) } : t.k === 'record' ? { k: 'record', name: t.record?.py ?? t.name ?? t.record?.name } : { k: t.k });
function func(f) {
  const b = new Builder(); b.line = f.line;
  for (const p of f.params) {
    if (p.type && !PLAIN.includes(p.type.k) && p.type.k !== 'unknown') b.no(`"${p.text ?? p.name}", an input of this kind,`, p.line ?? f.line);
    if (p.rules?.length) b.rules(p.rules, b.make('load', { name: p.py }));
  }
  b.block(f.body);
  return { name: f.py, says: f.text ?? f.name, at: f.line, inputs: f.params.map((p) => ({ name: p.py, says: p.text ?? p.name, kind: kindOf(p.type) })), steps: b.steps };
}

/**
 * A checked file (compileCore's result) as IR: { schema, file, functions, records, kept, left: [{ name, line, why }] }.
 * `as`: 'written', or 'built' (after the compiler's own rewriting). A function that can't be said is in `left`, with why.
 */
export function toIr(r, { as = 'built', main = false } = {}) {
  const left = [], take = (list, make) => list.flatMap((x) => { try { return [make(x)]; } catch (e) { if (!(e instanceof NotInIr)) throw e; left.push({ name: x.text ?? x.name, line: e.line, why: `${e.message} has no step in ${IR_SCHEMA}.` }); return []; } });
  const own = (x) => !r.info.imported?.has(x), funcs = as === 'written' ? r.program.body.filter((b) => b.k === 'func' && !b.nested) : r.info.funcs.filter(own);
  // main: the steps outside every function too, as a function with no inputs.
  const top = new Set(main ? r.program.main.map((s) => s.line) : []), start = r.program.body.filter((s) => top.has(s.line) && !['func', 'test', 'record', 'const', 'use'].includes(s.k));
  if (start.length) funcs.push({ name: 'the main program', py: '', params: [], line: start[0].line, body: start });
  return {
    schema: IR_SCHEMA, file: r.file ?? 'main.thunder', as, functions: take(funcs, func),
    records: take(r.info.records.filter(own), (x) => ({ name: x.py, fields: x.fields.map((f) => ({ name: f.py, kind: kindOf(f.type) })), rules: (x.rulesToCheck ?? []).map((one) => { const b = new Builder(); b.subject = '%value'; b.line = one.line; const cond = b.ruled(one, '%value'); return { field: x.fieldMap.get(one.subject).py, text: one.text, line: one.line, steps: b.steps, cond }; }), ...(x.alts ? (() => { throw new NotInIr('A record with a choice of shapes', x.line); })() : {}) })),
    kept: take(r.info.consts.filter(own), (k) => { const b = new Builder(); b.line = k.line; b.put('give', { of: b.x(k.e) }); return { name: k.py, at: k.line, steps: b.steps }; }),
    left,
  };
}

/** The IR as lines to read. */
export function printIr(ir) {
  const v = (x) => (Array.isArray(x) ? x.map(v).join(' ') : x && typeof x === 'object' ? (x.text != null ? JSON.stringify(x.text) : x.name ? `${x.name}=${x.v}` : x.v) : String(x)), out = [];
  let last = null;
  const go = (steps, pad) => { for (const s of steps) {
    const { op, to, at, body, then, otherwise, ...rest } = s, said = Object.entries(rest).map(([k, x]) => (k === 'of' ? v(x) : k === 'v' && op === 'yes or no' ? (x ? 'yes' : 'no') : k === 'text' || k === 'name' ? (op === 'text' ? JSON.stringify(x) : x) : `${k} ${v(x)}`)).join(' ');
    out.push(`${pad}${op === 'append' ? `append ${v(rest.of)} to ${to}` : `${to ? `${to} = ` : ''}${op}${said ? ` ${said}` : ''}`}${at === last ? '' : `  # line ${at}`}`); last = at;
    if (body) go(body, `${pad}  `); if (then) go(then, `${pad}  `); if (otherwise?.length) { out.push(`${pad}${op === 'try' ? 'if it fails' : 'otherwise'}`); go(otherwise, `${pad}  `); }
  } };
  for (const f of ir.functions) { out.push(`${f.says}(${f.inputs.map((i) => i.says).join(', ')})`); last = null; go(f.steps, '  '); out.push(''); }
  for (const l of ir.left) out.push(`${l.name}: left out. ${l.why} (line ${l.line})`);
  return `${out.join('\n').trimEnd()}\n`;
}
