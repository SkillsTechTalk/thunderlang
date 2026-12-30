// A bounded, precompiled path for loops over indexes and bits. No source is
// evaluated. Each node becomes a closure once, with the same runtime operations
// as Engine.x. Return and loop control are values, not thrown exceptions.
// Unsupported functions stay wholly on the interpreter, before any work runs.
import * as V from './engine-values.mjs';

export const SKIP = Symbol('skip'), LEAVE = Symbol('leave');
const unsupported = Symbol('unsupported');
const reject = () => { throw unsupported; };
const ops = new Map([['+', V.add], ['-', V.sub], ['*', V.mul], ['mod', V.modulo]]);
const helpers = new Set(['indexIn', 'bitAnd', 'bitOr', 'bitXor', 'shiftLeft', 'shiftRight', 'counted', 'countIn', 'takeLast']);
const plans = new WeakMap();

// An engine step dispatches one plan, including at most 16 loop iterations
// across all nested loops. Each further batch and non-inlined call costs a new
// step. Bound the plan itself as well, even for straight-line input.
const BATCH = 16;

export function chargeIteration(env) {
  if (env.remaining-- === 0) { env.engine.charge(); env.remaining = BATCH - 1; }
}
export function numericPlan(f) {
  if (!plans.has(f)) {
    try { plans.set(f, prepare(f)); }
    catch (e) { if (e !== unsupported) throw e; plans.set(f, null); }
  }
  return plans.get(f);
}

function prepare(f) {
  let loop = false, numeric = false, size = 0;
  // Mark the statements that can call back into Thunder, including their
  // enclosing branches and loops. The rest are safe to run synchronously.
  let calls = 0;
  const blocks = new Map();
  const limit = () => { if (++size > 256) reject(); };
  const read = (py) => (env) => env.locals.has(py) ? env.locals.get(py) : env.engine.lookup(env, py);
  const expr = (e) => {
    limit();
    switch (e.k) {
      case 'paren': return expr(e.e);
      case 'nothing': return () => null;
      case 'num': {
        if (!e.whole) reject();
        const n = BigInt(e.text.replace(/_/g, ''));
        return () => n;
      }
      case 'bool': return () => !!e.v;
      case 'str': if (e.parts.every((x) => typeof x === 'string')) { const s = e.parts.join(''); return () => s; } return reject();
      case 'name': if (!e.ref?.py || ['elem', 'subject', 'elemField', 'elemKey'].includes(e.ref.kind)) reject(); return read(e.ref.py);
      case 'list': {
        if (!e.items) reject();
        const items = e.items.map(expr);
        return (env) => items.map((get) => get(env));
      }
      case 'bin': {
        const l = expr(e.l), r = expr(e.r);
        if (e.op === 'and') return (env) => V.yesNo(l(env)) && V.yesNo(r(env));
        if (e.op === 'or') return (env) => V.yesNo(l(env)) || V.yesNo(r(env));
        const op = e.op === 'mod' && e.l.type?.k === 'whole' && e.r.type?.k === 'whole' ? V.intMod : ops.get(e.op);
        if (!op) reject();
        return (env) => op(l(env), r(env));
      }
      case 'cmp': {
        const l = expr(e.l), r = expr(e.r);
        if (e.r.k === 'bool' && ['==', '!='].includes(e.op)) {
          const yes = (e.op === '==') === !!e.r.v;
          return (env) => V.yesNo(l(env)) === yes;
        }
        return (env) => V.compare(e.op, l(env), r(env));
      }
      case 'at': {
        if (e.dflt) reject();
        const obj = expr(e.obj), key = expr(e.key);
        const get = e.objKind === 'list' ? V.itemAt : e.objKind === 'map' ? V.mapGet : V.entry;
        return (env) => get(obj(env), key(env));
      }
      case 'fn': {
        if (!helpers.has(e.fn)) reject();
        if (e.fn === 'indexIn' || /^(bit|shift)/.test(e.fn)) numeric = true;
        const fn = V[e.fn], args = e.args.map(expr);
        if (args.length === 2) return (env) => fn(args[0](env), args[1](env));
        return (env) => fn(...args.map((get) => get(env)));
      }
      case 'call': {
        calls++;
        if (e.method) reject();
        const fn = read(e.py), args = e.args.map(expr);
        if (args.length !== 1) return (env) => env.engine.call(fn(env), args.map((get) => get(env)));
        let last, update;
        return (env) => {
          const callee = fn(env), value = args[0](env);
          if (last !== callee) { last = callee; update = inlineUpdate(callee); }
          if (update && env.engine.frames.length < V.MAX_FRAMES) return update(env.engine, value);
          return env.engine.call(callee, [value]);
        };
      }
      case 'field': {
        const obj = expr(e.obj);
        return (env) => e.static ? env.engine.getAttr(obj(env), e.py) : env.engine.getField(obj(env), e.text);
      }
      case 'new': case 'when': case 'contains': calls++; return (env) => env.engine.x(e, env);
      case 'neg': case 'not': case 'isNothing': case 'op': case 'adj': {
        const get = expr(e.k === 'op' ? e.arg : e.e);
        if (e.k === 'neg') return (env) => V.neg(get(env));
        if (e.k === 'not') return (env) => !V.yesNo(get(env));
        if (e.k === 'isNothing') return (env) => (get(env) === null) !== !!e.neg;
        if (e.k === 'adj' && e.adj === 'empty') return (env) => V.eq(V.pyLen(get(env)), 0n);
        if (e.k === 'op' && ['binaryText', 'count'].includes(e.op)) return (env) => V.applyOp(e.op, get(env));
        return reject();
      }
      default: return reject();
    }
  };
  const store = (t) => {
    if (t.k === 'name') return (env, value) => { env.locals.set(t.ref.py, value); };
    if (t.k === 'field') { calls++; return (env, value) => { env.engine.store(t, value, env); }; }
    if (t.k !== 'at') reject();
    const obj = expr(t.obj), key = expr(t.key);
    const put = t.objKind === 'list' ? V.setItem : t.objKind === 'map' ? V.mapSet : V.setEntry;
    return (env, value) => { put(obj(env), key(env), value); };
  };
  const block = (ss) => {
    const resumable = [];
    const actions = ss.map(s => {
      const before = calls;
      const action = statement(s);
      resumable.push(before === calls ? action : null);
      return action;
    });
    blocks.set(ss, resumable);
    return (env) => {
      for (let i = 0; i < actions.length; i++) {
        env.frame.line = ss[i].line;
        const signal = actions[i](env);
        if (signal !== undefined) return signal;
      }
    };
  };
  function statement(s) {
    limit();
    if (s.rules?.length || s.guard) reject();
    switch (s.k) {
      case 'set': case 'increase': case 'decrease': {
        const put = store(s.target), get = expr(s.e);
        if (s.k === 'set') return (env) => put(env, get(env));
        const current = expr(s.target), op = s.k === 'increase' ? V.add : V.sub;
        return (env) => put(env, op(current(env), get(env)));
      }
      case 'add': calls++; return (env) => { env.engine.addRemove(s, env); };
      case 'do': { const run = expr(s.e); return (env) => { run(env); }; }
      case 'give': {
        const get = expr(s.e);
        if (s.status != null) reject();
        return (env) => {
          if (env.probe) return env.engine.runStmt(s, env);
          return { value: get(env) };
        };
      }
      case 'skip': return () => SKIP;
      case 'leave': return () => LEAVE;
      case 'if': {
        const choices = s.branches.map((b) => ({ check: expr(b.cond), run: block(b.body), line: b.line }));
        const otherwise = s.otherwise && block(s.otherwise);
        return (env) => {
          for (const b of choices) {
            env.frame.line = b.line;
            if (V.yesNo(b.check(env))) return b.run(env);
          }
          if (otherwise) return otherwise(env);
        };
      }
      case 'while': case 'range': case 'times': case 'each': {
        loop = true;
        const run = block(s.body);
        const v = s.k === 'each' ? s.vars[0] : s.v;
        if (v?.rules?.length || (s.k === 'each' && s.vars.length !== 1)) reject();
        const from = s.from && expr(s.from), to = s.to && expr(s.to);
        const count = s.count && expr(s.count), iter = s.iter && expr(s.iter), cond = s.cond && expr(s.cond);
        return (env) => {
          let i = from ? V.rangeInt(from(env)) : 0n, end, seq;
          if (to) end = V.rangeInt(V.add(to(env), 1n));
          if (count) end = V.rangeInt(count(env));
          if (iter) { const src = iter(env); seq = V.pyIter(src); if (src === seq) seq = seq.slice(); end = BigInt(seq.length); }
          for (;;) {
            env.frame.line = s.line;
            if (cond ? V.yesNo(cond(env)) === !!s.until : i >= end) return;
            chargeIteration(env);
            if (v) env.locals.set(v.py, seq ? seq[Number(i)] : i);
            const signal = run(env);
            if (signal === LEAVE) return;
            if (signal !== undefined && signal !== SKIP) return signal;
            if (!cond) i++;
          }
        };
      }
      default: return reject();
    }
  }
  const run = block(f.body);
  if (!loop || !numeric) return null;
  return { run, blocks, canCall: calls > 0, batch: BATCH };
}


// Inline a one-field state transition into the calling expression. No
// user calls, branches, defaults, guards or loops are allowed here. Retain
// the method frame, including the exact failing line and record rules.
function inlineUpdate(fn) {
  if (!fn?.isFunc) return null;
  const { f, mod } = fn, [set, give] = f.body, [p] = f.params;
  if (f.params.length !== 1 || p.dflt || p.rules?.length || f.body.length !== 2 ||
      set.k !== 'set' || set.rules?.length || give.k !== 'give' || give.status != null) return null;
  const field = (e) => e.k === 'field' && !e.static && e.obj.k === 'name' && e.obj.ref?.py === p.py;
  if (!field(set.target) || !field(give.e) || give.e.text !== set.target.text) return null;
  let left = 16;
  const compile = (e) => {
    if (--left < 0) return null;
    if (e.k === 'paren') return compile(e.e);
    if (field(e)) return (engine, obj) => engine.getField(obj, e.text);
    if (e.k === 'num' && e.whole) { const n = BigInt(e.text.replace(/_/g, '')); return () => n; }
    if (e.k !== 'bin') return null;
    const op = e.op === 'mod' && e.l.type?.k === 'whole' && e.r.type?.k === 'whole' ? V.intMod : ops.get(e.op);
    const l = compile(e.l), r = compile(e.r);
    return op && l && r && ((engine, obj) => op(l(engine, obj), r(engine, obj)));
  };
  const compute = compile(set.e);
  if (!compute) return null;
  return (engine, obj) => {
    const frame = { file: mod.file, line: set.line, fn: f.name ?? f.py };
    return engine.withFrame(frame, () => {
      engine.setField(obj, set.target.text, compute(engine, obj));
      frame.line = give.line;
      return engine.getField(obj, give.e.text);
    });
  };
}
