// Thunder Core, after it is checked: a few forms that are easy to read become plain functions and steps, so the Thunder
// engine and every target run the same simple program. Browser-safe.
//
//   To outer: … To inner: …            an inner function becomes a function of its own that receives the outer one's
//                                       names it uses; a name an inner function changes is shared in a one-item list
//   x * 2 for each x in xs where …     a small function that builds the list (or, for any / every, answers yes or no)
//   xs sorted by (…)                   the keys worked out first, then sorted by them
//   Set a, b to b, a                   each value kept under a name of its own, then set
//   For each a, b, c in rows:          one row at a time, then its items
//
// The program as it was written (program.body) is left alone: what runs is program.main, info.funcs, and info.tests.

const KEEP = new Set(['type', 'ref', 'record', 'rules', 'field', 'alts', 'entry', 'own', 'inner', 'want', 'func', 'ret', 'gives', 'endpoint']);
/** A copy of a statement or expression; what the checker found out about it (kinds, names) is shared, not copied. */
function copy(n) {
  if (!n || typeof n !== 'object') return n;
  if (Array.isArray(n)) return n.map(copy);
  const out = {};
  for (const [k, v] of Object.entries(n)) out[k] = KEEP.has(k) ? v : copy(v);
  return out;
}
/** Does this statement or expression hold a form that has to change before it runs? */
function needsWork(n) {
  if (!n || typeof n !== 'object') return false;
  if (Array.isArray(n)) return n.some(needsWork);
  if (n.k === 'openFile' || n.k === 'writeTo' || n.k === 'closeFile' || n.k === 'nextLine' || n.k === 'comp' || n.k === 'callValue' || n.k === 'sortedKey' || n.k === 'setMany' || (n.k === 'func' && n.nested) || (n.k === 'sort' && n.key) || (n.k === 'each' && n.vars.length > 2) || n.inner) return true;
  for (const [k, v] of Object.entries(n)) if (!KEEP.has(k) && v && typeof v === 'object' && needsWork(v)) return true;
  return false;
}
/** Every node inside one (itself first). */
function* nodes(n) {
  if (!n || typeof n !== 'object') return;
  if (Array.isArray(n)) { for (const x of n) yield* nodes(x); return; }
  if (typeof n.k === 'string') yield n;
  for (const [k, v] of Object.entries(n)) if (!KEEP.has(k) && v && typeof v === 'object') yield* nodes(v);
}

const U = { k: 'unknown' };
const LOCAL = new Set(['var', 'param', 'input', 'state', 'item']);
const isLocal = (n) => n.k === 'name' && n.ref && LOCAL.has(n.ref.kind) && n.ref.py;

export function lowerProgram(program, info) {
  new Lower(program, info).run();
}

class Lower {
  constructor(program, info) {
    this.p = program; this.info = info;
    this.added = [];
    this.n = 0;
    this.taken = new Set([...info.funcs, ...info.records, ...info.consts, ...info.modules, ...info.tests, ...(info.stores ?? []), ...(info.screens ?? [])].map((x) => x.py));
  }

  run() {
    const own = (f) => !this.info.imported?.has(f);
    const funcs = [];
    for (const f of this.info.funcs) {
      if (!own(f) || !(needsWork(f.body) || f.params.some((p) => p.type?.own))) { funcs.push(f); continue; }
      const c = { ...f, body: copy(f.body) };
      this.inner(c);
      c.body = this.ownFiles(c, this.block(c.body));
      funcs.push(c);
      if (f.endpoint) this.info.endpoints = this.info.endpoints.map((x) => (x === f ? c : x));
    }
    const run = (body) => (needsWork(body) ? this.block(copy(body)) : body);
    this.info.tests = this.info.tests.map((t) => (needsWork(t.body) ? { ...t, body: run(t.body) } : t));
    this.p.main = run(this.p.main ?? []);
    for (const c of this.info.consts) if (needsWork(c.e)) c.e = this.x(c.e);
    for (const s of this.info.screens ?? []) this.screen(s);
    this.info.funcs = [...funcs, ...this.added];
  }

  fresh(base) { let n; do n = `${base}_${++this.n}`; while (this.taken.has(n)); this.taken.add(n); return n; }
  /** A name of the compiler's own, with the kind of what it holds. */
  name(py, type = U, line = 0) { return { k: 'name', name: py, text: py, line, type, ref: { kind: 'var', py, type } }; }
  set(target, e, line) { return { k: 'set', target, e, line, rules: target.k === 'name' ? target.rules ?? [] : undefined }; }
  num(n, line) { return { k: 'num', text: String(n), whole: true, line, type: { k: 'whole' } }; }
  at(obj, n, type, line) { return { k: 'at', obj, key: this.num(n, line), dflt: null, objKind: 'list', line, type }; }
  addFunc(base, params, body, line, text) {
    const py = this.fresh(base);
    const f = { k: 'func', name: py, text: text ?? py, py, params: params.map((p) => ({ name: p.py, text: p.py, py: p.py, type: p.type ?? U, rules: [], dflt: null, line })), body, line, made: true, gives: [], ret: U };
    this.added.push(f);
    return f;
  }

  // ── inner functions ──

  inner(root) {
    const all = []; // { f, parent }
    const find = (f) => { f.body = f.body.filter((s) => { if (s.k !== 'func' || !s.nested) return true; all.push({ f: s, parent: f, orig: null }); find(s); return false; }); };
    find(root);
    if (!all.length) return;
    const line = root.line;
    // Which function each name belongs to: an input, or a name first set there (the checker gave each its own name).
    const owner = new Map();
    const declares = (f) => {
      for (const p of f.params) owner.set(p.py, f);
      for (const n of nodes(f.body)) {
        if (n.k === 'each') for (const v of n.vars) if (v?.py && !owner.has(v.py)) owner.set(v.py, f);
        if (n.k === 'range' && !owner.has(n.v.py)) owner.set(n.v.py, f);
        if (n.k === 'tryFail' && !owner.has(n.errPy)) owner.set(n.errPy, f);
      }
    };
    const order = [root, ...all.map((x) => x.f)];
    for (const f of order) declares(f);
    for (const f of order) for (const n of nodes(f.body)) if ((n.k === 'set') && n.target.k === 'name' && n.target.ref?.py && !owner.has(n.target.ref.py)) owner.set(n.target.ref.py, f);
    for (const f of order) for (const n of nodes(f.body)) if (n.k === 'setMany') for (const t of n.targets) if (t.k === 'name' && t.ref?.py && !owner.has(t.ref.py)) owner.set(t.ref.py, f);
    const changesOf = (f) => {
      const out = new Set();
      for (const n of nodes(f.body)) {
        for (const t of n.k === 'setMany' ? n.targets : ['set', 'add', 'remove', 'increase', 'decrease'].includes(n.k) ? [n.target] : []) if (t.k === 'name' && t.ref?.py) out.add(t.ref.py);
        if (n.k === 'each') for (const v of n.vars) if (v?.py) out.add(v.py);
        if (n.k === 'range') out.add(n.v.py);
      }
      return out;
    };
    // A name one function has and another changes is shared: it lives in a one-item list both hold. ("Add x to xs"
    // changes a list both already share, so only a number, text, or a value whose kind is not known needs it.)
    const shared = new Map(); // py -> box name
    for (const f of order) for (const py of changesOf(f)) if (owner.get(py) && owner.get(py) !== f) {
      const only = [...nodes(f.body)].every((n) => !(['set', 'increase', 'decrease'].includes(n.k) && n.target.k === 'name' && n.target.ref?.py === py) && !((n.k === 'add' || n.k === 'remove') && n.target.k === 'name' && n.target.ref?.py === py && n.targetKind !== 'list' && n.targetKind !== 'map') && !(n.k === 'setMany' && n.targets.some((t) => t.k === 'name' && t.ref?.py === py)));
      if (!only) shared.set(py, `${py}_shared`);
    }
    // What each inner function uses of the functions around it, and what the functions it calls use.
    const uses = new Map(order.map((f) => [f, new Map()]));
    const calls = new Map(order.map((f) => [f, new Set()]));
    const byStmt = new Map(all.map((x) => [x.f.py, x.f]));
    for (const { f } of all) {
      const own = new Set();
      for (const n of nodes(f.body)) if (n.k === 'comp') for (const v of n.own) own.add(v);
      const see = (n) => { if (isLocal(n) && !own.has(n.ref) && owner.get(n.ref.py) !== f && owner.has(n.ref.py)) uses.get(f).set(n.ref.py, n.ref.type ?? n.type ?? U); };
      for (const n of nodes(f.body)) see(n);
    }
    for (const f of order) for (const n of nodes(f.body)) if ((n.k === 'call' || n.k === 'funcValue') && n.inner) calls.get(f).add(byStmt.get(n.inner.py));
    for (let changed = true; changed;) {
      changed = false;
      for (const { f } of all) for (const g of calls.get(f)) for (const [py, t] of uses.get(g)) if (owner.get(py) !== f && !uses.get(f).has(py)) { uses.get(f).set(py, t); changed = true; }
    }
    // A function kept as a value runs later, when a name it uses may hold something else by then: a name that is set
    // again (or in a loop, or after the function is taken) is shared too, so it is read as it is when the function runs.
    const asValue = new Set(order.flatMap((f) => [...nodes(f.body)].filter((n) => n.k === 'funcValue' && n.inner).map((n) => byStmt.get(n.inner.py))));
    for (const g of asValue) for (const py of uses.get(g).keys()) {
      if (shared.has(py)) continue;
      const f = owner.get(py);
      let sets = f.params.some((p) => p.py === py) ? 1 : 0, late = false, taken = false;
      const walk = (n, loop) => {
        if (!n || typeof n !== 'object') return;
        if (Array.isArray(n)) { n.forEach((x) => walk(x, loop)); return; }
        const inLoop = loop || ['each', 'range', 'while', 'until', 'times', 'repeat'].includes(n.k);
        for (const [k, v] of Object.entries(n)) if (!KEEP.has(k) && v && typeof v === 'object') walk(v, inLoop);
        if (n.k === 'funcValue' && n.inner) taken = true;
        const names = n.k === 'setMany' ? n.targets : n.k === 'set' || ['increase', 'decrease'].includes(n.k) || ((n.k === 'add' || n.k === 'remove') && !['list', 'map', 'set'].includes(n.targetKind)) ? [n.target] : n.k === 'each' ? n.vars.map((v) => ({ k: 'name', ref: v })) : n.k === 'range' ? [{ k: 'name', ref: n.v }] : [];
        for (const t of names) if (t?.k === 'name' && t.ref?.py === py) { sets++; if (inLoop || taken) late = true; }
      };
      walk(f.body, false);
      if (sets > 1 || late) shared.set(py, `${py}_shared`);
    }
    // Rewrite: a shared name is read and set through its list; a call gives the names the function uses.
    const boxName = (py, t) => this.name(shared.get(py), { k: 'list', of: t ?? U }, line);
    const rewrite = (n) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) { n.forEach(rewrite); return; }
      for (const [k, v] of Object.entries(n)) if (!KEEP.has(k) && v && typeof v === 'object') rewrite(v);
      if (isLocal(n) && shared.has(n.ref.py)) {
        const { line: L, type } = n, py = n.ref.py;
        for (const k of Object.keys(n)) delete n[k];
        Object.assign(n, this.at(boxName(py, type), 1, type ?? U, L));
      }
      if (n.k === 'call' && n.inner) {
        const g = byStmt.get(n.inner.py);
        n.args = [...[...uses.get(g)].map(([py, t]) => (shared.has(py) ? boxName(py, t) : this.name(py, t, n.line))), ...n.args];
        delete n.inner;
      }
      if (n.k === 'funcValue' && n.inner) {
        n.caps = [...uses.get(byStmt.get(n.inner.py))].map(([py, t]) => (shared.has(py) ? boxName(py, t) : this.name(py, t, n.line)));
        delete n.inner;
      }
    };
    for (const f of order) {
      // A loop's own name that another function changes: counted with a name of its own, then kept in the list.
      for (const n of [...nodes(f.body)]) {
        const vars = n.k === 'each' ? n.vars : n.k === 'range' ? [n.v] : [];
        for (const v of vars) if (v?.py && shared.has(v.py)) {
          const py = v.py, own = this.fresh(py);
          n.body.unshift(this.set({ k: 'name', name: py, text: py, line: n.line, type: U, ref: { kind: 'var', py, type: U } }, this.name(own, U, n.line), n.line));
          v.py = own;
        }
      }
      rewrite(f.body);
      const start = [];
      for (const [py, box] of shared) if (owner.get(py) === f) {
        const input = f.params.some((p) => p.py === py);
        start.push(this.set(this.name(box, { k: 'list', of: U }, f.line), { k: 'list', items: [input ? this.name(py, U, f.line) : { k: 'nothing', line: f.line, type: { k: 'nothing' } }], line: f.line, type: { k: 'list', of: U } }, f.line));
      }
      f.body.unshift(...start);
    }
    for (const { f } of all) {
      f.params = [...[...uses.get(f)].map(([py, t]) => ({ name: py, text: py, py: shared.get(py) ?? py, type: shared.has(py) ? { k: 'list', of: t } : t, rules: [], dflt: null, line: f.line })), ...f.params];
      f.nested = false;
      f.made = true;
      f.name = f.py;
      f.body = this.ownFiles(f, this.block(f.body));
      this.added.push(f);
    }
  }

  // ── steps ──

  block(body) { return body.flatMap((s) => this.stmt(s)); }

  /** The files a function is the one to close (file to write and close): closed when it ends, however it ends. */
  ownFiles(f, body) {
    for (const p of [...f.params].reverse()) if (p.type?.own) body = [{ k: 'scoped', e: this.name(p.py, p.type, p.line), body, line: p.line ?? f.line }];
    return body;
  }

  stmt(s) {
    if (s.k === 'setMany') return this.setMany(s);
    // An open file: opened, then kept open for the block only (scoped: every target closes it once, however the block ends).
    if (s.k === 'openFile') {
      const L = s.line, name = this.name(s.v.ref.py, s.v.ref.type, L), fn = (fn, args) => ({ k: 'fn', fn, args, line: L, type: U });
      if (s.lib) return [this.set(name, fn('openLibrary', [this.x(s.lib)]), L), { k: 'scoped', lib: true, e: name, body: this.block(s.body), line: L }];
      return [this.set(name, fn('openFile', [this.x(s.path), { k: 'str', parts: [s.mode], line: L, type: { k: 'text' } }]), L), { k: 'scoped', e: name, body: this.block(s.body), line: L }];
    }
    if (s.k === 'writeTo') return [{ k: 'do', e: { k: 'fn', fn: 'writeLine', args: [this.x(s.f), this.x(s.e)], line: s.line, type: U }, line: s.line }];
    if (s.k === 'closeFile') return [{ k: 'do', e: { k: 'fn', fn: 'closeFile', args: [this.x(s.f)], line: s.line, type: U }, line: s.line }];
    for (const k of ['body', 'handler', 'otherwise']) if (Array.isArray(s[k])) s[k] = this.block(s[k]);
    if (s.k === 'if') for (const b of s.branches) { b.cond = this.x(b.cond); b.body = this.block(b.body); }
    else if (s.k === 'tryFail') {
      const inside = this.stmt(s.stmt);
      s.stmt = inside.length === 1 ? inside[0] : { k: 'if', branches: [{ cond: { k: 'bool', v: true, line: s.stmt.line, type: { k: 'bool' } }, body: inside, line: s.stmt.line }], otherwise: null, line: s.stmt.line };
    } else if (s.k === 'sort' && s.key) {
      const L = s.line;
      return [{ k: 'do', e: { k: 'fn', fn: 'sortKeyed', args: [this.x(s.target), this.keys(this.x(s.target), s.key, s.target.type?.of, L), { k: 'bool', v: !!s.desc, line: L, type: { k: 'bool' } }], line: L, type: U }, line: L }];
    } else if (s.k === 'each' && s.vars.length > 2) {
      s.iter = this.x(s.iter);
      const row = this.fresh('row');
      s.body = [...this.unpack(s.vars.map((v) => ({ target: { ...this.name(v.py, v.entry?.type, s.line), rules: v.rules } })), this.name(row, U, s.line), s.line), ...s.body];
      s.vars = [{ name: row, text: row, py: row, rules: [] }];
      s.iterKind = 'unknown';
      return [s];
    }
    for (const k of ['e', 'target', 'iter', 'cond', 'from', 'to', 'count', 'msg', 'want', 'check']) if (s[k] && typeof s[k] === 'object' && s[k].k) s[k] = this.x(s[k]);
    return [s];
  }

  /** The items of one list, each set to its name: the list must hold exactly that many. */
  unpack(sets, value, line) {
    const all = this.fresh('parts');
    const ref = () => this.name(all, { k: 'list', of: U }, line);
    return [this.set(ref(), { k: 'fn', fn: 'unpack', args: [value, this.num(sets.length, line)], line, type: { k: 'list', of: U } }, line),
      ...sets.map((one, i) => this.set(one.target, this.at(ref(), i + 1, one.target.type ?? U, line), line))];
  }

  setMany(s) {
    const L = s.line;
    const sets = s.sets.map((one) => ({ target: Object.assign(this.x(copy(one.target)), { rules: one.rules }) }));
    const keep = (x, from) => Object.assign(x, { rules: from.rules ?? [] });
    if (s.values.length === 1) return this.unpack(sets, this.x(s.values[0]), L).map((x, i) => (i ? keep(x, sets[i - 1].target) : x));
    const values = s.values.map((v) => this.x(v));
    // Straight one after the other when no later value could see an earlier change.
    const names = new Set();
    const plain = s.sets.every((one, i) => {
      const ok = [...nodes(values[i])].every((n) => n.k !== 'call' && !(n.k === 'name' && names.has(n.ref?.py)));
      if (one.target.k !== 'name' && i < s.sets.length - 1) return false;
      names.add(one.target.ref?.py);
      return ok;
    });
    if (plain) return sets.map((one, i) => keep(this.set(one.target, values[i], L), one.target));
    const held = values.map((v) => this.name(this.fresh('new'), v.type, L));
    return [...values.map((v, i) => this.set(held[i], v, L)), ...sets.map((one, i) => keep(this.set(one.target, this.name(held[i].ref.py, values[i].type, L), L), one.target))];
  }

  // ── values ──

  x(e) {
    if (!e || typeof e !== 'object') return e;
    if (Array.isArray(e)) return e.map((x) => this.x(x));
    if (e.k === 'comp') return this.comp(e);
    if (e.k === 'sortedKey') {
      const list = this.x(e.list);
      const py = [...nodes(list)].some((n) => ['call', 'callValue', 'fn', 'comp', 'httpCall', 'dot'].includes(n.k)) ? null : list;
      // The list is worked out once: inside a small function when working it out could do something.
      if (py) return { k: 'fn', fn: 'sortedBy', args: [list, this.keys(list, e.cond, e.type?.of, e.line), { k: 'bool', v: !!e.desc, line: e.line, type: { k: 'bool' } }], line: e.line, type: e.type };
      const items = this.name('items', { k: 'list', of: e.type?.of ?? U }, e.line);
      const { args, params, cond } = this.outside(e.cond, new Set(), true);
      const keys = this.keys(items, cond, e.type?.of, e.line);
      const f = this.addFunc('_sorted', [{ py: 'items', type: items.type }, ...params], [{ k: 'give', e: { k: 'fn', fn: 'sortedBy', args: [items, keys, { k: 'bool', v: !!e.desc, line: e.line, type: { k: 'bool' } }], line: e.line, type: e.type }, line: e.line }], e.line);
      return this.callTo(f, [list, ...args], e);
    }
    for (const [k, v] of Object.entries(e)) if (!KEEP.has(k) && v && typeof v === 'object') e[k] = this.x(v);
    if (e.k === 'nextLine') return { k: 'fn', fn: 'nextLine', args: [e.f], line: e.line, type: e.type };
    if (e.k === 'callValue') return { k: 'fn', fn: 'callFunction', args: [e.f, { k: 'list', items: e.args, line: e.line, type: { k: 'list', of: U } }], line: e.line, type: e.type };
    return e;
  }
  callTo(f, args, e) { return { k: 'call', name: f.py, text: f.text, py: f.py, args, line: e.line, type: e.type ?? U }; }

  /** The key of each item, in order: what "sorted by (…)" sorts by. */
  keys(list, key, of, line) {
    const v = this.fresh('it');
    const entry = { kind: 'var', py: v, type: of ?? U };
    const it = () => ({ k: 'name', name: v, text: v, line, type: of ?? U, ref: entry });
    const swap = (n, deep = false) => {
      if (!n || typeof n !== 'object') return n;
      if (Array.isArray(n)) return n.map((x) => swap(x, deep));
      if (n.k === 'name' && !deep) {
        if (n.ref?.kind === 'elem') return it();
        if (n.ref?.kind === 'elemField') return { k: 'field', obj: it(), name: n.name, text: n.text, py: n.ref.py, static: true, line, type: n.type };
        if (n.ref?.kind === 'elemKey') return { k: 'field', obj: it(), name: n.name, text: n.ref.key, line, type: n.type };
      }
      const out = {};
      for (const [k, x] of Object.entries(n)) out[k] = KEEP.has(k) ? x : swap(x, deep || ((n.k === 'where' || n.k === 'sortedKey') && k === 'cond'));
      return out;
    };
    const comp = { k: 'comp', mode: 'each', item: swap(key), clauses: [{ vars: [{ name: v, text: v, py: v, entry }], iter: copy(list), cond: null }], own: [entry], line, type: { k: 'list', of: key.type ?? U } };
    return this.comp(comp);
  }

  /** The names a value uses from outside it, as the inputs of a small function and what to give it. */
  outside(e, own, itsOwnItem = false) {
    own = new Set(own);
    const params = new Map();
    let itemPy = null;
    const visit = (n, deep) => {
      if (!n || typeof n !== 'object') return n;
      if (Array.isArray(n)) return n.map((x) => visit(x, deep));
      if (n.k === 'comp') for (const v of n.own) own.add(v); // a list inside this one has names of its own
      if (n.k === 'name' && n.ref) {
        if (isLocal(n) && !own.has(n.ref)) { params.set(n.ref.py, n); return { ...n, maybeUnset: undefined }; }
        // Inside "where": the item (or its field) being looked at is given to the function too.
        if (!deep && ['elem', 'elemField', 'elemKey'].includes(n.ref.kind)) {
          itemPy ??= this.fresh('it');
          const it = this.name(itemPy, n.ref.kind === 'elem' ? n.type : U, n.line);
          params.set(itemPy, { k: 'name', name: 'it', text: 'it', line: n.line, type: U, ref: { kind: 'elem' } });
          return n.ref.kind === 'elem' ? it : { k: 'field', obj: it, name: n.name, text: n.ref.key ?? n.text, ...(n.ref.kind === 'elemField' ? { py: n.ref.py, static: true } : {}), line: n.line, type: n.type };
        }
      }
      const out = {};
      for (const [k, v] of Object.entries(n)) out[k] = KEEP.has(k) ? v : visit(v, deep || ((n.k === 'where' || n.k === 'sortedKey') && k === 'cond'));
      return out;
    };
    const cond = visit(e, itsOwnItem);
    return { cond, params: [...params].map(([py, n]) => ({ py, type: n.ref.type ?? n.type })), args: [...params.values()].map((n) => ({ ...n })) };
  }

  comp(e) {
    const L = e.line;
    const first = this.x(e.clauses[0].iter);
    const own = new Set(e.own);
    const inside = { item: e.item, clauses: e.clauses.map((c, i) => ({ ...c, iter: i ? c.iter : null })) };
    const { cond: part, params, args } = this.outside(inside, own);
    const items = this.fresh('items'), out = this.fresh('found');
    const each = e.mode === 'each';
    const U1 = { k: 'list', of: U };
    const yes = (v) => ({ k: 'give', e: { k: 'bool', v, line: L, type: { k: 'bool' } }, line: L });
    let body = each ? [{ k: 'add', e: part.item, target: this.name(out, U1, L), targetKind: 'list', rules: [], line: L }]
      : [{ k: 'if', branches: [{ cond: e.mode === 'any' ? part.item : { k: 'not', e: part.item, line: L, type: { k: 'bool' } }, body: [yes(e.mode === 'any')], line: L }], otherwise: null, line: L }];
    for (let i = part.clauses.length - 1; i >= 0; i--) {
      const c = part.clauses[i];
      if (c.cond) body = [{ k: 'if', branches: [{ cond: c.cond, body, line: L }], otherwise: null, line: L }];
      const iter = i ? c.iter : this.name(items, first.type ?? U, L);
      body = [{ k: 'each', vars: c.vars.map((v) => ({ ...v, rules: [] })), iter, iterKind: c.vars.length === 2 ? c.iterKind ?? 'unknown' : 'unknown', body, line: L }];
    }
    body = each ? [this.set(this.name(out, U1, L), { k: 'list', items: [], line: L, type: U1 }, L), ...body, { k: 'give', e: this.name(out, U1, L), line: L }]
      : [...body, yes(e.mode === 'every')];
    const f = this.addFunc(`_${e.mode}`, [{ py: items, type: first.type ?? U }, ...params], body, L, `for ${e.mode}`);
    f.body = this.block(f.body);
    return this.callTo(f, [first, ...args], e);
  }

  // ── screens ──

  screen(s) {
    const visit = (els) => { for (const el of els ?? []) {
      for (const k of ['e', 'iter', 'label', 'off', 'options']) if (el[k] && needsWork(el[k])) el[k] = this.x(copy(el[k]));
      for (const b of el.branches ?? []) { if (needsWork(b.cond)) b.cond = this.x(copy(b.cond)); visit(b.body); }
      for (const g of el.given ?? []) if (needsWork(g.e)) g.e = this.x(copy(g.e));
      if (el.press && needsWork(el.press.body)) { el.press.body = this.block(copy(el.press.body)); }
      visit(el.body); visit(el.otherwise);
    } };
    if (s.opened && needsWork(s.opened.body)) s.opened.body = this.block(copy(s.opened.body));
    visit(s.body);
    for (const r of s.remember) if (needsWork(r.e)) r.e = this.x(copy(r.e));
  }
}
