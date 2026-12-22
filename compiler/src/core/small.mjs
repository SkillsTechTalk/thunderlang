// The small part of Thunder that fits in a machine's own numbers: decisions on whole numbers, money, yes/no, and fixed texts.
// An experiment (thunder experiment; docs/experiments.md). to-wasm.mjs and to-llvm.mjs both write what this gives them.
//
//   Thunder IR (ir.mjs) ──toSmall──▶ the same steps, where every value has one kind and every way to stop has a number
//                        └─ refused ─▶ { name, line, why }: never a guess, and never a smaller meaning
//
// How a value is held:   whole number   64 bits, with a sign          money   64 bits, in cents
//                        yes/no         32 bits: 1 or 0               text    32 bits: its place in `texts`
// Thunder's own whole numbers have no largest one. Here a result that does not fit stops the function and says so. It is
// never a wrong number. Browser-safe.

import { MIN, MAX } from './small-run.mjs';

export const SMALL_SCHEMA = 'thunder-small-v1';
const KINDS = { whole: 'whole', money: 'money', bool: 'yesno', text: 'text' }, WIDE = new Set(['whole', 'money']);
export const isWide = (k) => WIDE.has(k);
const ARITH = { add: 'add', subtract: 'sub', multiply: 'mul', 'divide without the remainder': 'quot', 'divide rounded down': 'floor', remainder: 'rem', mod: 'mod' };
const CMP = { is: 'eq', 'is not': 'ne', less: 'lt', 'at most': 'le', more: 'gt', 'at least': 'ge' };
const SAID = { whole: 'a whole number', money: 'money', yesno: 'a yes/no value', text: 'text' };
const OUTSIDE = { say: 'Saying something', number: 'A decimal number', nothing: '"nothing"', divide: 'Dividing with "/", which can leave a fraction,', list: 'A list', map: 'A map', 'new record': 'A record', field: 'A record', 'text of': 'Text put together while running', try: 'Going on after a failure' };
class NotSmall extends Error { constructor(why, line) { super(why); this.line = line ?? null; } }

/** IR (as 'built') as small functions: { schema, functions, texts, sites, left }. A site is one place where a function can stop. */
export function toSmall(ir) {
  const texts = [], sites = [], done = new Map(), left = ir.left.map((l) => ({ ...l })), busy = new Set();
  const textId = (t) => { const i = texts.indexOf(t); return i >= 0 ? i : texts.push(t) - 1; };
  const site = (s) => sites.push(s) - 1;

  const build = (f) => {
    const locals = [], byName = new Map(), temps = new Map(); let gives = null;
    const no = (why, line) => { throw new NotSmall(why, line ?? f.at); };
    const local = (k, says) => locals.push({ k, says }) - 1;
    const con = (k, v, at) => { if (WIDE.has(k) && (v < MIN || v > MAX)) no(`The number ${v} is too big for 64 bits.`, at); return { k, c: v }; };
    const get = (id) => temps.get(id) ?? no('A step here', null);
    const name = (n, k, at) => { const was = byName.get(n); if (!was) { const i = local(k, n.replace(/~\d+$/, '').replace(/_/g, ' ')); byName.set(n, { i, k }); return i; } if (was.k !== k) no(`"${locals[was.i].says}" holds ${SAID[was.k]}, and here it is set to ${SAID[k]}.`, at); return was.i; };
    const inputs = f.inputs.map((p) => { const k = KINDS[p.kind?.k]; if (!k) no(`"${p.says}" is ${p.kind && p.kind.k !== 'unknown' ? `a ${p.kind.k === 'number' ? 'decimal number' : p.kind.k === 'optional' ? 'value that may be nothing' : p.kind.k}` : 'an input whose kind is not written'}. Only whole numbers, money, yes/no, and text fit here.`, f.at); return { name: p.name, says: p.says, k, local: name(p.name, k, f.at) }; });

    /** One list of steps. `known`: the names that surely have a value. Gives { steps, ends }: ends when nothing after it can run. */
    const block = (steps, known, loops) => {
      const body = []; const put = (s) => { body.push(s); };
      for (const s of steps) {
        const at = s.at, made = (k, step) => { const v = { k, i: local(k, null) }; put({ ...step, to: v.i, at }); temps.set(s.to, v); };
        switch (s.op) {
          case 'whole': temps.set(s.to, con('whole', BigInt(s.text), at)); break;
          case 'money': { const [a, b = ''] = s.text.replace('-', '').split('.'), cents = b.replace(/0+$/, ''); if (cents.length > 2) no(`$${s.text} has a part of a cent. Money is held in whole cents here.`, at); temps.set(s.to, con('money', BigInt((a || '0') + cents.padEnd(2, '0')) * (s.text.startsWith('-') ? -1n : 1n), at)); break; }
          case 'text': temps.set(s.to, { k: 'text', c: BigInt(textId(s.text)) }); break;
          case 'yes or no': temps.set(s.to, { k: 'yesno', c: s.v ? 1n : 0n }); break;
          case 'load': { const n = byName.get(s.name); if (!n || !known.has(s.name)) no(`"${s.name.replace(/~\d+$/, '').replace(/_/g, ' ')}" may not have a value yet on this line.`, at); made(n.k, { op: 'copy', a: { k: n.k, i: n.i } }); break; } // (copied: the name can change before the value is used)
          case 'load kept': { const k = ir.kept.find((x) => x.name === s.name); if (!k) no('This fixed value', at); const r = block(k.steps.slice(0, -1), new Set(), 0); body.push(...r.steps); temps.set(s.to, get(k.steps.at(-1).of)); break; }
          case 'keep': { const v = get(s.of); let t = temps.get(s.to); if (!t?.kept) temps.set(s.to, t = { k: v.k, i: local(v.k, null), kept: true }); if (t.k !== v.k) no(`This gives ${SAID[t.k]} one way and ${SAID[v.k]} the other.`, at); put({ op: 'copy', to: t.i, a: v, at }); break; }
          case 'set': { const v = get(s.of); put({ op: 'copy', to: name(s.name, v.k, at), a: v, at }); known.add(s.name); break; }
          case 'must be yes or no': { const v = get(s.of); if (v.k !== 'yesno') no(`This needs a yes/no value, but it is ${SAID[v.k]}.`, at); temps.set(s.to, v); break; }
          case 'not': { const v = get(s.of); if (v.k !== 'yesno') no('"not" of something that is not yes or no', at); made('yesno', { op: 'not', a: v }); break; }
          case 'negate': case 'the abs': { const v = get(s.of); if (!WIDE.has(v.k)) no(`A number was needed, but this is ${SAID[v.k]}.`, at); made(v.k, { op: s.op === 'negate' ? 'neg' : 'abs', a: v, site: site({ why: 'too big', line: at }) }); break; }
          case 'add': case 'subtract': case 'multiply': case 'divide without the remainder': case 'divide rounded down': case 'remainder': case 'mod': {
            let [a, b] = s.of.map(get); const f2 = ARITH[s.op], cash = [a, b].filter((v) => v.k === 'money').length;
            if (!WIDE.has(a.k) || !WIDE.has(b.k)) no(`This joins ${SAID[a.k]} and ${SAID[b.k]}. Only numbers are worked out here.`, at);
            if (cash && f2 === 'mul' && cash === 2) no("Money can't be multiplied by money.", at);
            if (cash === 1 && (f2 === 'add' || f2 === 'sub')) [a, b] = [a, b].map((v) => (v.k === 'whole' && v.c === 0n ? { k: 'money', c: 0n } : v));
            if (cash && !['add', 'sub', 'mul'].includes(f2)) no('Money can be divided only by "/", and that can leave a part of a cent.', at);
            if (a.k !== b.k && f2 !== 'mul') no('This mixes money and a plain number.', at);
            made(cash ? 'money' : 'whole', { op: 'arith', f: f2, a, b, site: site({ why: 'too big', line: at }), ...(['quot', 'floor', 'rem', 'mod'].includes(f2) ? { zero: site({ code: 'TC501', says: 'You divided by zero.', line: at }) } : {}) }); break;
          }
          case 'is': case 'is not': case 'less': case 'at most': case 'more': case 'at least': {
            let [a, b] = s.of.map(get); if (a.k !== b.k) [a, b] = [a, b].map((v) => (v.k === 'whole' && v.c === 0n ? { k: 'money', c: 0n } : v));
            if (a.k !== b.k) no(`This compares ${SAID[a.k]} with ${SAID[b.k]}.`, at);
            if (!WIDE.has(a.k) && !['is', 'is not'].includes(s.op)) no(`Which ${a.k === 'text' ? 'text comes first' : 'yes/no value is larger'} is not worked out here. Only "is" and "is not".`, at);
            made('yesno', { op: 'cmp', f: CMP[s.op], a, b }); break;
          }
          case 'if': {
            const c = get(s.cond), one = new Set(known), two = new Set(known); if (c.k !== 'yesno') no('This condition is not yes or no.', at);
            const a = block(s.then, one, loops), b = block(s.otherwise ?? [], two, loops); put({ op: 'if', cond: c, then: a.steps, otherwise: b.steps, at });
            for (const n of a.ends ? two : one) if (a.ends || b.ends || two.has(n)) known.add(n);
            if (a.ends && b.ends) return { steps: body, ends: true };
            break;
          }
          case 'repeat': { const r = block(s.body, new Set(known), loops + 1); put({ op: 'loop', body: r.steps, next: [], long: site({ why: 'too long', line: at }), at }); break; }
          case 'for each': {
            if (s.from == null) no('A loop over a list', at);
            const from = get(s.from), to = get(s.through); if (from.k !== 'whole' || to.k !== 'whole' || s.by != null || s.down) no('Counting this way', at);
            const i = { k: 'whole', i: local('whole', null) }, more = { k: 'yesno', i: local('yesno', null) }, go = { op: 'cmp', f: 'le', to: more.i, a: i, b: to, at }; temps.set(s.to, i);
            const r = block(s.body, new Set(known), loops + 1);
            // The last number is checked before 1 is added, so counting to the largest number ends too.
            put({ op: 'copy', to: i.i, a: from, at }); put(go);
            put({ op: 'if', cond: more, at, otherwise: [], then: [{ op: 'loop', body: r.steps, at, long: site({ why: 'too long', line: at }), next: [{ op: 'cmp', f: 'ge', to: more.i, a: i, b: to, at }, { op: 'if', cond: more, then: [{ op: 'leave', loops: 1, at }], otherwise: [], at }, { op: 'step', to: i.i, at }] }] }); break;
          }
          case 'leave': if (s.loops > loops) no('Leaving this loop', at); put({ op: 'leave', loops: s.loops, at }); return { steps: body, ends: true };
          case 'skip': put({ op: 'skip', at }); return { steps: body, ends: true };
          case 'give': { const v = get(s.of); if (gives && gives !== v.k) no(`This gives ${SAID[v.k]}, but another line gives ${SAID[gives]}.`, at); gives = v.k; put({ op: 'give', a: v, at }); return { steps: body, ends: true }; }
          case 'stop': { const v = get(s.of); put({ op: 'stop', site: site({ code: 'TC507', says: '{value}', kind: v.k, line: at }), a: v, at }); return { steps: body, ends: true }; }
          case 'break rule': { const v = get(s.value); put({ op: 'stop', site: site({ code: 'TC504', says: `${s.text} (the rule on line ${s.line}), but the value is {value}.`, kind: v.k, line: at }), a: v, at }); return { steps: body, ends: true }; }
          case 'call': {
            const g = need(s.name, at), args = s.of.map(get); args.forEach((v, n) => { if (v.k !== g.inputs[n]?.k) no(`"${g.says}" is given ${SAID[v.k]} here.`, at); });
            made(g.gives, { op: 'call', name: s.name, args }); break;
          }
          default: no(`${OUTSIDE[s.op] ?? `"${s.op}"`} is not in this small part of Thunder.`, at);
        }
      }
      return { steps: body, ends: false };
    };
    const r = block(f.steps, new Set(inputs.map((p) => p.name)), 0);
    if (!r.ends) no(gives ? 'It may end without giving an answer.' : 'It gives no answer.', f.at);
    return { name: f.name, says: f.says, at: f.at, inputs, gives, locals, steps: r.steps };
  };
  const need = (name, line) => {
    if (done.has(name)) { const d = done.get(name); if (d.why) throw new NotSmall(`It uses "${d.says}", which is left out.`, line); return d; }
    if (busy.has(name)) throw new NotSmall('A function that calls itself is not in this small part of Thunder.', line);
    const f = ir.functions.find((x) => x.name === name); if (!f) throw new NotSmall('It uses something that has no IR.', line);
    busy.add(name);
    try { const b = build(f); done.set(name, b); return b; }
    catch (e) { if (!(e instanceof NotSmall)) throw e; done.set(name, { says: f.says, why: e.message }); left.push({ name: f.says, line: e.line ?? f.at, why: e.message }); throw new NotSmall(`It uses "${f.says}", which is left out.`, line); }
    finally { busy.delete(name); }
  };
  for (const f of ir.functions) if (!done.has(f.name)) { try { need(f.name, f.at); } catch (e) { if (!(e instanceof NotSmall)) throw e; } }
  return { schema: SMALL_SCHEMA, file: ir.file, functions: [...done.values()].filter((d) => !d.why), texts, sites, left };
}
