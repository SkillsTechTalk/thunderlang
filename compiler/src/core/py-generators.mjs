// When may a Python generator be written as a function that gathers its values in a list? Browser-safe.
//
// Python works out each value of a generator only when it is asked for; Core works a list out at once. The two are
// the same program only where that can be shown from the file itself:
//
//   - every value is taken at once anyway: list(g()), sorted(g()), sum(g()), ", ".join(g()), xs.extend(g()). Python
//     itself works all of them out there, before anything else happens, so nothing more has to hold; or
//   - the values are taken one at a time (for x in g(): …, [f(x) for x in g()], any(g()), x in g()), and working a
//     later value out early changes nothing that can be seen: after its first value the generator cannot stop with
//     an error, cannot run forever, and changes nothing; and the loop that takes the values changes nothing the
//     generator may still read.
//
// Anything else stays a generator, which Core does not have: it is refused, and the reason names what could not be
// shown. Nothing is run here. What is not on a list below is taken to be able to fail or to change something, so a
// form this file does not know is refused, never let through. (A value of the wrong kind, a text where a number is
// needed, is outside this: the translation as a whole reads each value as the kind the file uses it as.)

const SCALAR_TYPE = /^(?:number|whole number|decimal|text|string|boolean|bool|yes\/no|int|float|str)$/i;

// Built-ins that give a value, change nothing, and cannot stop with an error for a value of the kind they take.
const TOTAL_CALLS = new Set(['len', 'range', 'abs', 'sorted', 'list', 'tuple', 'set', 'frozenset', 'str', 'bool', 'enumerate', 'zip', 'reversed', 'sum', 'any', 'all', 'isinstance', 'repr', 'dict', 'round']);
// Built-ins that change nothing but can stop with an error (int("x"), max([]), next(it)).
const FAILING_CALLS = new Set(['int', 'float', 'min', 'max', 'next', 'ord', 'chr', 'divmod', 'pow', 'bin', 'hex']);
// Built-ins that make a new value of their own (so changing it changes nothing else).
const FRESH_CALLS = new Set(['list', 'dict', 'set', 'sorted', 'tuple', 'str', 'frozenset', 'deque', 'defaultdict', 'Counter', 'bytearray']);
const TOTAL_METHODS = new Set(['join', 'strip', 'lstrip', 'rstrip', 'lower', 'upper', 'startswith', 'endswith', 'find', 'rfind', 'count', 'replace', 'get', 'keys', 'values', 'items', 'copy', 'isdigit', 'isalpha', 'isalnum', 'isspace', 'isupper', 'islower', 'title', 'capitalize', 'casefold', 'swapcase', 'splitlines', 'union', 'intersection', 'difference', 'issubset', 'issuperset']);
const FAILING_METHODS = new Set(['index', 'format', 'split', 'zfill']);
const CHANGING_TOTAL = new Set(['append', 'appendleft', 'extend', 'add', 'discard', 'clear', 'sort', 'reverse', 'insert', 'update']);
const CHANGING_FAILING = new Set(['pop', 'popleft', 'remove', 'popitem', 'setdefault']);
const MATERIAL = new Set(['list', 'tuple', 'sorted', 'set', 'frozenset', 'sum', 'max', 'min', 'reversed']);

const isInner = (s) => s.expr?.kind === 'function' && Array.isArray(s.children);
const eachStep = (ss, fn) => { for (const s of ss ?? []) { fn(s); eachStep(s.children, fn); eachStep(s.otherwise, fn); } };
const eachNode = (e, fn) => { if (!e || typeof e !== 'object') return; if (Array.isArray(e)) { for (const x of e) eachNode(x, fn); return; } if (e.kind) fn(e); for (const v of Object.values(e)) if (v && typeof v === 'object') eachNode(v, fn); };
const rootName = (e) => { while (e && (e.kind === 'index' || e.kind === 'member')) e = e.object; return e?.kind === 'name' ? e.name : null; };
const num = (e) => (e?.kind === 'literal' && e.type === 'number' ? Number(e.value) : e?.kind === 'unary' && e.op === '-' && num(e.value ?? e.operand) !== null ? -num(e.value ?? e.operand) : null);
const posArgs = (c) => (c.args ?? []).filter((a) => a.kind !== 'named' && a.kind !== 'spread');

/**
 * items: the file's functions and methods as the reader lists them (with what runs at the top level as one more).
 * names: the generators that could be written as lists (their names are the file's only ones of that name).
 * imports: the names the file imports (heapq, math, …).
 * Gives back Map(name -> null when it is shown to be the same, or the reason it is not).
 */
export function provenGenerators(items, names, imports = new Set()) {
  const byName = new Map();
  for (const it of items) if (!byName.has(it.name)) byName.set(it.name, it); else byName.set(it.name, null); // (two of one name: neither is known)
  const generator = (n) => (names.has(n) ? byName.get(n) : null);
  /** The function a call runs, when the file has it: f(…), self.f(…), cls.f(…). */
  const called = (c) => {
    const k = c.callee; if (!k) return null;
    const n = k.kind === 'name' ? k.name : k.kind === 'member' && k.object?.kind === 'name' && ['self', 'cls'].includes(k.object.name) ? k.property : null;
    return n && byName.get(n) ? n : null;
  };
  const isCallOf = (e, n) => e?.kind === 'call' && called(e) === n;

  // ── what a function's own values are ──
  const freshValue = (e) => !!e && (['literal', 'template', 'array', 'list', 'object', 'set', 'comprehension', 'binary', 'unary', 'compare', 'chain', 'not'].includes(e.kind)
    || (e.kind === 'call' && e.callee?.kind === 'name' && FRESH_CALLS.has(e.callee.name) && !byName.has(e.callee.name))
    || (e.kind === 'call' && e.callee?.kind === 'member' && ['copy', 'split', 'join', 'keys', 'values', 'items', 'lower', 'upper', 'strip'].includes(e.callee.property))
    || (e.kind === 'index' && e.index?.kind === 'slice'));
  const scopes = new Map();
  const scopeOf = (it) => {
    if (scopes.has(it)) return scopes.get(it);
    const params = new Map((it.inputs ?? []).map((p) => [p.name, SCALAR_TYPE.test(String(p.type ?? ''))]));
    const made = new Map(), other = new Set(), outer = new Set(); let inner = false;
    const target = (t, v) => { if (!t) return; if (t.kind === 'name') { if (v && freshValue(v)) { if (!made.has(t.name)) made.set(t.name, v); } else other.add(t.name); } else if (t.kind === 'array' || t.kind === 'list') (t.items ?? []).forEach((x) => target(x, null)); else if (t.kind === 'spread') target(t.value, null); };
    eachStep(it.steps, (s) => {
      const e = s.expr; if (!e) return;
      if (isInner(s)) inner = true;
      if (e.kind === 'declare') for (const n of e.names ?? []) outer.add(n);
      if (e.kind === 'loop') for (const t of e.targets ?? []) target(t, null);
      if (e.kind === 'with') for (const w of e.items ?? []) target(w.as, null);
      eachNode(e, (n) => { if (n.kind === 'assign' && n.op === '=') target(n.target, n.value); else if (n.kind === 'assign' && n.target?.kind !== 'name') target(n.target, null); if (n.kind === 'comprehension') for (const c of n.clauses ?? []) for (const t of c.targets ?? []) target(t, null); });
    });
    // A value of the function's own: every time it is set, it is set to something new, and it is not an input.
    const fresh = new Set([...made.keys()].filter((n) => !other.has(n) && !params.has(n) && !outer.has(n)));
    const locals = new Set([...made.keys(), ...other, ...params.keys()].filter((n) => !outer.has(n)));
    const sc = { params, fresh, locals, outer, inner, made };
    scopes.set(it, sc);
    return sc;
  };

  // ── what a function can do: fail (stop with an error or never end), or change something that is not its own ──
  const found = new Map(), busy = new Set();
  /** { fails, changes, reads }: the first reason of each kind (null when there is none); the outside names it reads. */
  const analyse = (it) => {
    if (found.has(it)) return found.get(it);
    if (busy.has(it)) return { fails: `${it.name} calls itself, and how deep that goes is not known`, changes: null, reads: new Set() };
    busy.add(it);
    const sc = scopeOf(it), isGen = names.has(it.name), out = { fails: null, changes: null, reads: new Set() };
    const fail = (why, on = true) => { if (on && !out.fails) out.fails = why; };
    const change = (why) => { if (!out.changes) out.changes = why; };
    if (sc.inner) { fail('it has a function inside it'); change('it has a function inside it'); }
    const own = (e) => e?.kind === 'name' && sc.fresh.has(e.name);
    const isMap = (n) => { const v = sc.made.get(n); return !!v && (v.kind === 'object' || (v.kind === 'call' && ['dict', 'defaultdict', 'Counter'].includes(v.callee?.name))); };
    const expr = (e, strict) => {
      if (!e || typeof e !== 'object') return;
      if (Array.isArray(e)) { for (const x of e) expr(x, strict); return; }
      switch (e.kind) {
        case 'name': if (!sc.locals.has(e.name) && !byName.has(e.name) && !imports.has(e.name)) out.reads.add(e.name); return;
        case 'literal': return;
        case 'template': for (const p of e.parts ?? []) if (typeof p !== 'string') expr(p.expr ?? p, strict); return;
        case 'array': case 'list': case 'set': expr(e.items ?? e.elements, strict); return;
        case 'object': for (const en of e.entries ?? []) { expr(en.key, strict); expr(en.value, strict); } return;
        case 'spread': case 'named': expr(e.value, strict); return;
        case 'unary': case 'not': expr(e.value ?? e.operand ?? e.expr, strict); return;
        case 'compare': expr(e.left, strict); expr(e.right, strict); return;
        case 'chain': case 'logic': expr(e.operands, strict); return;
        case 'conditional': expr(e.test, strict); expr(e.then, strict); expr(e.else, strict); return;
        case 'binary': {
          expr(e.left, strict); expr(e.right, strict);
          const r = num(e.right);
          if (['/', '//', '%'].includes(e.op)) fail(`it divides by a value that may be 0 (${e.op})`, strict && !(r !== null && r !== 0));
          else if (e.op === '**' || e.op === '<<' || e.op === '>>') fail(`"${e.op}" stops with an error for some numbers`, strict && !(r !== null && r >= 0));
          else if (!['+', '-', '*', '&', '|', '^'].includes(e.op)) fail(`it uses "${e.op}"`, strict);
          return;
        }
        case 'index':
          expr(e.object, strict);
          if (e.index?.kind === 'slice') { expr([e.index.start, e.index.end, e.index.step], strict); return; }
          expr(e.index, strict);
          fail('it reads a position of a list or an entry of a map, which stops with an error when there is none', strict);
          return;
        case 'member':
          expr(e.object, strict);
          if (!(e.object?.kind === 'name' && (['self', 'cls'].includes(e.object.name) || imports.has(e.object.name)))) fail(`it reads .${e.property} of a value that may be nothing`, strict);
          return;
        case 'comprehension': {
          for (const c of e.clauses ?? []) { expr(c.iter, strict); expr(c.conds, strict); if ((c.targets ?? []).length > 1 || c.targets?.[0]?.kind === 'array') fail('it takes each value of a list apart, which stops with an error when one has another shape', strict && !pairs(c.iter, (c.targets ?? []).length > 1 ? c.targets.length : c.targets[0].items.length)); }
          expr(e.item, strict); expr(e.key, strict);
          return;
        }
        case 'call': return call(e, strict);
        default: fail(`it uses a form that is not known to be safe (${e.kind})`); change(`it uses a form that is not known to change nothing (${e.kind})`);
      }
    };
    /** for a, b in …: the values are known to be groups of that many (enumerate, zip, items, or written out). */
    const pairs = (it0, n) => (it0?.kind === 'call' && it0.callee?.kind === 'name' && ((it0.callee.name === 'enumerate' && n === 2) || (it0.callee.name === 'zip' && posArgs(it0).length === n)))
      || (it0?.kind === 'call' && it0.callee?.kind === 'member' && it0.callee.property === 'items' && n === 2)
      || ((it0?.kind === 'array' || it0?.kind === 'list') && (it0.items ?? []).length > 0 && (it0.items ?? []).every((x) => (x.kind === 'array' || x.kind === 'list') && (x.items ?? []).length === n && !(x.items ?? []).some((y) => y.kind === 'spread')));
    const call = (e, strict) => {
      const c = e.callee;
      expr(e.args, strict);
      const user = called(e);
      if (user) {
        const f = byName.get(user), r = analyse(f);
        if (c.kind === 'member') out.reads.add('self');
        for (const n of r.reads) out.reads.add(n);
        if (r.changes) change(`it calls ${user}, and ${r.changes.replace(/^it /, `${user} `)}`);
        if (r.fails) fail(`it calls ${user}, and ${r.fails.replace(/^it /, `${user} `)}`, strict);
        // (A generator called inside another: its later values are worked out early too.)
        if (names.has(user) && r.fails === null && r.afterFirst) fail(`it calls ${user}, and ${r.afterFirst.replace(/^it /, `${user} `)}`, strict);
        return;
      }
      if (c?.kind === 'name') {
        const n = c.name;
        if (sc.locals.has(n) || byName.has(n)) { fail(`it calls ${n}, which is not known here`); change(`it calls ${n}, which is not known here`); return; }
        if (TOTAL_CALLS.has(n)) { if (n === 'range' && posArgs(e).length === 3) fail('a range whose step may be 0', strict && !(num(posArgs(e)[2]) !== null && num(posArgs(e)[2]) !== 0)); if (n === 'round' && posArgs(e).length !== 1) fail('it rounds to a number of places', strict); return; }
        if (FAILING_CALLS.has(n)) { fail(`${n}() stops with an error for some values`, strict && !(['min', 'max'].includes(n) && posArgs(e).length >= 2)); return; }
        fail(`it calls ${n}, which is not known to be safe`); change(n === 'print' || n === 'input' || n === 'open' ? `it calls ${n}(), which can be seen from outside` : `it calls ${n}, which is not known to change nothing`);
        return;
      }
      if (c?.kind === 'member') {
        const m = c.property, o = c.object;
        if (o?.kind === 'name' && imports.has(o.name) && !sc.locals.has(o.name)) {
          const first = posArgs(e)[0];
          if (o.name === 'math') { fail(`math.${m}() stops with an error for some numbers`, strict && !['floor', 'ceil', 'fabs', 'gcd', 'trunc'].includes(m)); return; }
          if (o.name === 'heapq' && ['heappush', 'heappop', 'heapify', 'heapreplace', 'heappushpop'].includes(m)) { if (!own(first)) change(`it changes ${rootName(first) ?? 'a list'} (heapq.${m})`); fail(`heapq.${m}() stops with an error on an empty list`, strict && !['heappush', 'heapify'].includes(m)); return; }
          fail(`it calls ${o.name}.${m}, which is not known to be safe`); change(`it calls ${o.name}.${m}, which is not known to change nothing`);
          return;
        }
        expr(o, strict);
        if (TOTAL_METHODS.has(m)) return;
        if (FAILING_METHODS.has(m)) { fail(`.${m}() stops with an error for some values`, strict); return; }
        if (CHANGING_TOTAL.has(m) || CHANGING_FAILING.has(m)) {
          if (!own(o)) change(`it changes ${rootName(o) ?? 'a value'} (.${m}), which is not a value of its own`);
          fail(`.${m}() stops with an error when there is nothing to take`, strict && CHANGING_FAILING.has(m));
          return;
        }
        fail(`it calls .${m}(), which is not known to be safe`); change(`it calls .${m}(), which is not known to change nothing`);
        return;
      }
      fail('it calls a value'); change('it calls a value');
    };
    const changedIn = (ss) => { const names0 = new Set(); eachStep(ss, (s) => eachNode(s.expr, (n) => { if (n.kind === 'assign' && n.target?.kind !== 'name') { const r = rootName(n.target); if (r) names0.add(r); } if (n.kind === 'assign' && n.op !== '=' && n.target?.kind === 'name') names0.add(n.target.name); if (n.kind === 'call' && n.callee?.kind === 'member' && (CHANGING_TOTAL.has(n.callee.property) || CHANGING_FAILING.has(n.callee.property))) { const r = rootName(n.callee.object); if (r) names0.add(r); } })); return names0; };
    const steps = (ss, strict) => {
      for (const s of ss ?? []) {
        const e = s.expr;
        if (!e) { fail('it has a line Thunder did not read'); change('it has a line Thunder did not read'); continue; }
        if (isInner(s)) continue; // (said once, above)
        switch (e.kind) {
          case 'assign': {
            expr(e.value, strict);
            const t = e.target;
            if (t.kind === 'name') {
              if (sc.outer.has(t.name)) change(`it sets ${t.name}, a value of the file`);
              else if (e.op !== '=' && !sc.fresh.has(t.name) && !(sc.params.get(t.name) === true) && !(['+=', '-='].includes(e.op) && num(e.value) !== null) && !['/=', '//=', '%=', '**='].includes(e.op)) change(`it may change ${t.name} in place (${e.op})`);
              if (['/=', '//=', '%='].includes(e.op)) fail(`it divides by a value that may be 0 (${e.op})`, strict && !(num(e.value) !== null && num(e.value) !== 0));
            } else if (t.kind === 'array' || t.kind === 'list') {
              for (const x of t.items ?? []) { if (x.kind !== 'name') { expr(x.object, strict); if (!own(x.object)) change(`it changes ${rootName(x) ?? 'a value'}, which is not a value of its own`); fail('it sets a position of a list, which stops with an error when there is none', strict && !(x.kind === 'index' && own(x.object) && isMap(x.object.name))); } else if (sc.outer.has(x.name)) change(`it sets ${x.name}, a value of the file`); }
              const v = e.value;
              fail('it takes a value apart, which stops with an error when it has another shape', strict && !((v?.kind === 'array' || v?.kind === 'list') && (v.items ?? []).length === (t.items ?? []).length && !(v.items ?? []).some((y) => y.kind === 'spread')));
            } else {
              expr(t.object, strict); if (t.kind === 'index') expr(t.index, strict);
              if (!own(t.object)) change(`it changes ${rootName(t) ?? 'a value'}, which is not a value of its own`);
              fail('it sets a position of a list, which stops with an error when there is none', strict && !(t.kind === 'index' && own(t.object) && isMap(t.object.name) && e.op === '='));
            }
            break;
          }
          case 'loop':
            if (e.form === 'each') {
              expr(e.iterable, strict);
              const n = (e.targets ?? []).length > 1 ? e.targets.length : e.targets?.[0]?.kind === 'array' ? e.targets[0].items.length : 1;
              fail('it takes each value of a list apart, which stops with an error when one has another shape', strict && n > 1 && !pairs(e.iterable, n));
              const r = rootName(e.iterable?.kind === 'call' && posArgs(e.iterable)[0] ? posArgs(e.iterable)[0] : e.iterable);
              fail(`it changes ${r} while it goes through it, which may never end`, !!r && changedIn(s.children).has(r));
            } else { expr(e.test ?? e.condition, true); fail('it has a "while" loop, which may never end'); }
            if (s.otherwise?.length) fail('its loop has an else');
            break;
          case 'if': expr(e.test, strict); break;
          case 'return': if (e.value) expr(e.value, strict); break;
          case 'yield':
            if (e.delegate && e.value?.kind === 'call' && generator(called(e.value) ?? '')) { call(e.value, true); break; }
            if (e.value) expr(e.value, strict);
            break;
          case 'call': call(e, strict); break;
          case 'jump': case 'pass': break;
          case 'throw': fail('it can raise an error'); break;
          case 'assert': fail('it has an assert, which can stop it'); expr(e.test, strict); break;
          case 'delete': fail('it deletes a position or an entry, which stops with an error when there is none'); if (!own(e.target?.object)) change(`it deletes from ${rootName(e.target) ?? 'a value'}, which is not a value of its own`); break;
          case 'declare': change(`it sets ${(e.names ?? []).join(', ')}, a value of the file`); break;
          default:
            if (['compare', 'chain', 'logic', 'not', 'name', 'literal', 'binary', 'unary', 'conditional', 'index', 'member', 'template', 'array', 'list', 'object', 'comprehension'].includes(e.kind)) { expr(e, strict); break; }
            fail(`it uses a form that is not known to be safe (${e.kind})`); change(`it uses a form that is not known to change nothing (${e.kind})`);
        }
        steps(s.children, strict); steps(s.otherwise, strict);
      }
    };
    if (isGen) {
      // What runs before the first value is given runs when the caller asks for it, in Python as in Core: an error
      // there is the same error at the same moment. Only what comes after it could be worked out too early.
      const has = (s) => { let y = false; eachStep([s], (x) => { if (x.expr?.kind === 'yield') y = true; }); return y; };
      const at = (it.steps ?? []).findIndex(has), first = it.steps?.[at];
      const plain = first && first.expr?.kind === 'yield' && !first.expr.delegate;
      const cut = at < 0 ? (it.steps ?? []).length : plain ? at + 1 : at;
      steps((it.steps ?? []).slice(0, cut), false);
      const before = out.fails; out.fails = null;
      steps((it.steps ?? []).slice(cut), true);
      // (fails: a reason found anywhere, for another function that calls this one in a place that must not fail.)
      out.afterFirst = out.fails; out.fails = before ?? out.fails;
      if (before && !out.afterFirst) { /* only what comes before the first value was unknown: nothing after it can fail */ }
    } else steps(it.steps, true);
    busy.delete(it);
    found.set(it, out);
    return out;
  };

  // ── where each generator's values are taken ──
  const sites = new Map([...names].map((n) => [n, []]));
  const unwrap = (e) => (e?.kind === 'call' && e.callee?.kind === 'name' && e.callee.name === 'enumerate' && !byName.has('enumerate') && posArgs(e).length >= 1 ? posArgs(e)[0] : e);
  for (const it of items) {
    const seen = new Set();
    const note = (callNode, site) => { const n = called(callNode); if (!n || !names.has(n) || seen.has(callNode)) return; seen.add(callNode); sites.get(n).push({ ...site, call: callNode, fn: it }); };
    const scan = (e) => eachNode(e, (n) => {
      if (n.kind === 'call' && n.callee?.kind === 'name' && MATERIAL.has(n.callee.name) && !byName.has(n.callee.name) && posArgs(n).length >= 1) note(posArgs(n)[0], { how: 'all' });
      else if (n.kind === 'call' && n.callee?.kind === 'member' && ['join', 'extend'].includes(n.callee.property) && posArgs(n).length === 1) note(posArgs(n)[0], { how: 'all' });
      else if (n.kind === 'call' && n.callee?.kind === 'name' && ['any', 'all'].includes(n.callee.name) && posArgs(n).length === 1) note(posArgs(n)[0], { how: 'some', what: `${n.callee.name}()` });
      else if (n.kind === 'compare' && ['in', 'not in'].includes(n.op)) note(n.right, { how: 'some', what: `"${n.op}"` });
      else if (n.kind === 'comprehension') for (const c of n.clauses ?? []) note(unwrap(c.iter), { how: 'each', body: null, exprs: [n.item, n.key, ...(n.clauses ?? []).flatMap((x) => [x.conds, x === c ? null : x.iter])] });
      else if (n.kind === 'yield' && n.delegate) note(n.value, { how: 'from' });
    });
    eachStep(it.steps, (s) => {
      const e = s.expr; if (!e) return;
      if (e.kind === 'loop' && e.form === 'each') note(unwrap(e.iterable), { how: 'each', body: s.children, line: s.line, orElse: !!s.otherwise?.length });
      scan(e);
      // (Any other place the generator is named or called: kept, handed on, asked with next().)
      eachNode(e, (n) => { if (n.kind === 'call') note(n, { how: 'other', line: s.line }); });
    });
  }

  // ── each generator: shown to be the same, or why not ──
  const verdict = new Map();
  const scalar = (e, sc) => !e || e.kind === 'literal' || (e.kind === 'name' && sc.params.get(e.name) === true) || (['binary', 'unary'].includes(e.kind) && [e.left, e.right, e.value ?? e.operand].every((x) => scalar(x, sc))) || (e.kind === 'call' && e.callee?.kind === 'name' && e.callee.name === 'len');
  /** Does what takes the values one at a time change anything the generator may still read? Null when it cannot. */
  const disturbs = (site, g, r) => {
    const sc = scopeOf(site.fn), args = site.call.args ?? [];
    const isMethod = site.call.callee?.kind === 'member';
    const mutable = isMethod || r.reads.size > 0 || args.some((a) => !scalar(a.kind === 'named' || a.kind === 'spread' ? a.value : a, sc));
    if (!mutable) return null;
    const given = new Set(); eachNode(args, (n) => { if (n.kind === 'name') given.add(n.name); });
    if (isMethod) given.add('self');
    const touched = (n) => (given.has(n) || r.reads.has(n) ? `the loop changes ${n}, which ${g} may still read` : !sc.fresh.has(n) ? `the loop changes ${n}, which may be a value ${g} still reads` : null);
    let why = null;
    const say = (w) => { if (w && !why) why = w; };
    const look = (e) => eachNode(e, (n) => {
      if (n.kind === 'assign' && n.target?.kind !== 'name') for (const t of n.target.kind === 'array' || n.target.kind === 'list' ? n.target.items ?? [] : [n.target]) { if (t.kind === 'name') continue; say(t.object?.kind === 'name' ? touched(t.object.name) : `the loop changes a value inside ${rootName(t) ?? 'another'}, which may be a value ${g} still reads`); }
      if (n.kind === 'assign' && n.op !== '=' && n.target?.kind === 'name' && !(sc.params.get(n.target.name) === true) && !(num(n.value) !== null)) say(touched(n.target.name));
      if (n.kind === 'delete') say(`the loop deletes from ${rootName(n.target) ?? 'a value'}, which may be a value ${g} still reads`);
      if (n.kind === 'lambda') say('the loop makes a function, and what it changes is not known');
      if (n.kind === 'call') {
        const c = n.callee, user = called(n);
        if (user) { const a = analyse(byName.get(user)); if (a.changes) say(`the loop calls ${user}, and ${a.changes.replace(/^it /, `${user} `)}`); return; }
        if (c?.kind === 'name') { if (!TOTAL_CALLS.has(c.name) && !FAILING_CALLS.has(c.name) && !FRESH_CALLS.has(c.name) && !['print', 'input'].includes(c.name)) say(`the loop calls ${c.name}, and what it changes is not known`); return; }
        if (c?.kind === 'member') {
          const m = c.property, o = c.object;
          if (o?.kind === 'name' && imports.has(o.name)) { if (o.name === 'heapq') { const f = posArgs(n)[0]; say(f?.kind === 'name' ? touched(f.name) : 'the loop changes a list with heapq'); } else if (o.name !== 'math') say(`the loop calls ${o.name}.${m}, and what it changes is not known`); return; }
          if (TOTAL_METHODS.has(m) || FAILING_METHODS.has(m)) return;
          if (CHANGING_TOTAL.has(m) || CHANGING_FAILING.has(m)) { say(o?.kind === 'name' ? touched(o.name) : `the loop changes a value inside ${rootName(o) ?? 'another'}, which may be a value ${g} still reads`); return; }
          say(`the loop calls .${m}(), and what it changes is not known`);
          return;
        }
        say('the loop calls a value, and what it changes is not known');
      }
    });
    if (site.body) eachStep(site.body, (s) => { if (isInner(s) || ['declare', 'try', 'with'].includes(s.expr?.kind)) say('the loop has a part whose changes are not known'); if (!s.expr) say('the loop has a line Thunder did not read'); look(s.expr); });
    else look(site.exprs);
    return why;
  };
  // A generator whose values go into another one (yield from) is taken the way that one is.
  const strictNeed = new Map();
  const need = (n, seen = new Set()) => {
    if (strictNeed.has(n)) return strictNeed.get(n);
    if (seen.has(n)) return null;
    seen.add(n);
    let why = null;
    for (const s of sites.get(n) ?? []) {
      if (why) break;
      if (s.how === 'each' || s.how === 'some') why = { site: s };
      else if (s.how === 'from' && names.has(s.fn.name)) { const up = need(s.fn.name, seen); if (up) why = up; }
    }
    strictNeed.set(n, why);
    return why;
  };
  for (const n of names) {
    const g = byName.get(n);
    if (!g) { verdict.set(n, 'the file has more than one function of this name'); continue; }
    const other = (sites.get(n) ?? []).find((s) => s.how === 'other' || (s.how === 'from' && !names.has(s.fn.name)));
    if (other) { verdict.set(n, `its values are not all taken at once${other.line ? ` (line ${other.line})` : ''}: it is kept, handed on, or asked for one value at a time`); continue; }
    const strict = need(n);
    if (!strict) { verdict.set(n, null); continue; }
    const r = analyse(g), s = strict.site, where = s.line ? `line ${s.line}` : `in ${s.fn.name}`;
    const taken = s.how === 'some' ? `${s.what} (${where}) stops asking as soon as it knows the answer` : `the loop at ${where} takes its values one at a time`;
    const reason = r.changes ? r.changes.replace(/^it /, `${n} `) : r.afterFirst ? `after its first value, ${r.afterFirst.replace(/^it /, `${n} `)}` : null;
    if (reason) { verdict.set(n, `${taken}, and ${reason}`); continue; }
    let clash = null;
    for (const x of sites.get(n) ?? []) { if (x.how === 'each') { if (x.orElse) clash = 'the loop that takes its values has an else'; clash ??= disturbs(x, n, r); } if (clash) break; }
    verdict.set(n, clash ? `${taken}, and ${clash}` : null);
  }
  // A generator that hands on the values of one that stays a generator stays one too.
  for (let more = true; more;) {
    more = false;
    for (const n of names) {
      if (verdict.get(n) !== null) continue;
      let inner = null; eachStep(byName.get(n).steps, (s) => eachNode(s.expr, (x) => { const c = x.kind === 'call' ? called(x) : null; if (c && c !== n && names.has(c) && verdict.get(c) !== null) inner ??= c; }));
      if (inner) { verdict.set(n, `it takes its values from ${inner}, which stays a generator: ${verdict.get(inner)}`); more = true; }
    }
  }
  return verdict;
}
