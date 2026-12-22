// Who can change what: which inputs a function changes, keeps, or only reads, and where two names are one list.
//
//   Set backup to prices       backup ──┐
//                                       ├──▶ [ $5, $7 ]     one list with two names: a change through one
//   Add $9 to prices           prices ──┘                   is seen through the other
//
// Found from the IR of the program as it was written, followed through calls, branches, and loops. Nothing has to be written
// by the person: Thunder keeps its simple rule (lists, maps, and records are shared), and this says where it matters.
// It says what *can* happen. Files are followed by the checker itself (TC220 to TC223). Browser-safe.
import { toIr } from './ir.mjs';

export const SHARING_SCHEMA = 'thunder-sharing-v1';
const none = new Set(), both = (...xs) => new Set(xs.flatMap((x) => [...(x ?? none)]));
const HOLDS = new Set(['list', 'map', 'record', 'unknown', undefined]); // kinds that can be changed in place
const PART = new Set(['item', 'entry', 'map entry', 'field', 'named field', 'the first', 'the last', 'the min', 'the max', 'take first', 'take last']);
const NEW = new Set(['list', 'map', 'sorted', 'sorted by keys', 'reversed', 'numbered', 'the keys', 'the values', 'parts', 'counted']);
const CHANGES = new Set(['append', 'take out', 'set item', 'set entry', 'set map entry', 'set field', 'set named field', 'take first', 'take last', 'add to']);
const canHold = (k) => !k || HOLDS.has(k.k) || (k.k === 'optional' && canHold(k.of));
const partsHold = (k) => (k?.k === 'optional' ? partsHold(k.of) : k?.k === 'list' || k?.k === 'map' ? canHold(k.of) : true); // (a list of money holds nothing that can be changed)
const kinds = (k) => (k?.k === 'optional' ? kinds(k.of) : k?.k);
const merge = (a, b) => { const out = new Map(a); for (const [k, v] of b) if (!out.has(k)) out.set(k, v); return out; };

/** For each step, the names read after it before they are set again, with the line that reads them. */
function laterReads(steps) {
  const after = new Map();
  const back = (list, out, loops) => { let live = out; for (let i = list.length - 1; i >= 0; i--) live = one(list[i], live, loops); return live; };
  const one = (s, out, loops) => {
    after.set(s, after.has(s) ? merge(after.get(s), out) : out);
    switch (s.op) {
      case 'load': return new Map(out).set(s.name, s.at);
      case 'set': { const m = new Map(out); m.delete(s.name); return m; }
      case 'give': case 'stop': case 'break rule': return new Map();
      case 'leave': return loops.at(-(s.loops ?? 1))?.out ?? out;
      case 'skip': return loops.at(-1)?.head ?? out;
      case 'if': return merge(back(s.then, out, loops), back(s.otherwise ?? [], out, loops));
      case 'try': return merge(back(s.body, out, loops), back(s.otherwise, out, loops));
      case 'for each': case 'repeat': { let head = out; for (let k = 0; k < 2; k++) head = merge(out, back(s.body, head, [...loops, { out, head }])); return head; }
      default: return out;
    }
  };
  back(steps, new Map(), []); return after;
}

/** One function, given what is known of the others so far: what it does with its inputs, and what is worth a look. */
function follow(f, known) {
  const T = new Map(), from = new Map(), heap = new Map(), bornAs = new Map(), after = laterReads(f.steps), finds = new Map();
  const sum = { changes: new Set(), gives: new Set(), stores: new Set(), unsure: new Set() }; // unsure: given to a function that could not be followed
  const inside = (ids) => both(...[...ids].map((id) => heap.get(id))), put = (ids, vs) => { for (const id of ids) heap.set(id, both(heap.get(id), vs)); };
  const get = (t) => T.get(t) ?? none, fresh = (s, kind, holds) => { const id = `new ${s.to}`; bornAs.set(id, kind); put([id], holds); return new Set([id]); };
  let vars = new Map(), same = new Map(); // same: name → Map(other name → the line that made them one)
  const madeAt = new Map(); // the line that made two names one → { to, from }: Set to to from
  f.inputs.forEach((p, i) => { if (!canHold(p.kind)) return; const id = `in ${i}`, part = `${id} part`; if (partsHold(p.kind)) { heap.set(id, new Set([part])); heap.set(part, new Set([part])); } bornAs.set(id, kinds(p.kind)); vars.set(p.name, new Set([id])); });
  const kindOf = (name) => { const ks = new Set([...(vars.get(name) ?? none)].map((id) => bornAs.get(id))); return ks.size === 1 ? [...ks][0] : null; };
  const changed = (t, s) => {
    for (const id of get(t)) if (id.startsWith('in ')) sum.changes.add(id);
    const a = from.get(t); if (a == null) return;
    for (const [b, line] of same.get(a) ?? []) { const read = after.get(s)?.get(b); if (read != null && b !== a) finds.set(`${b} ${a} ${s.at}`, { kind: 'two names', line: s.at, changed: a, also: b, since: line, ...(madeAt.has(line) ? { made: madeAt.get(line) } : {}), read, what: kindOf(a) }); }
  };
  const apart = (name) => { for (const m of same.values()) m.delete(name); same.delete(name); };
  const steps = (list) => list.forEach(step);
  const ways = (...fills) => { const was = [vars, same], outs = fills.map((fill) => { vars = new Map(was[0]); same = new Map([...was[1]].map(([k, m]) => [k, new Map(m)])); fill(); return [vars, same]; }); vars = new Map(); same = new Map(); for (const [v, e] of outs) { for (const [k, ids] of v) vars.set(k, both(vars.get(k), ids)); for (const [k, m] of e) same.set(k, merge(same.get(k) ?? new Map(), m)); } };
  function step(s) {
    const of = Array.isArray(s.of) ? s.of : s.of != null ? [s.of] : [];
    switch (s.op) {
      case 'load': T.set(s.to, vars.get(s.name) ?? none); from.set(s.to, s.name); return;
      case 'keep': T.set(s.to, both(T.get(s.to), get(s.of))); return;
      case 'set': {
        const a = from.get(s.of); if (a === s.name) return; apart(s.name); vars.set(s.name, get(s.of));
        if (a != null && get(s.of).size && ['list', 'map'].includes(kindOf(a))) { madeAt.set(s.at, { to: s.name, from: a }); const all = new Map(same.get(a) ?? []); all.set(a, s.at); same.set(s.name, all); for (const b of all.keys()) same.set(b, new Map(same.get(b) ?? []).set(s.name, s.at)); }
        return;
      }
      case 'if': ways(() => steps(s.then), () => steps(s.otherwise ?? [])); return;
      case 'try': ways(() => steps(s.body), () => { steps(s.body); steps(s.otherwise); }); return;
      case 'for each': case 'repeat': for (let k = 0; k < 3; k++) ways(() => {}, () => { if (s.to) T.set(s.to, s.two ? both(fresh(s, 'list', inside(get(s.of)))) : inside(get(s.of))); steps(s.body); }); return;
      case 'give': for (const id of get(s.of)) { if (id.startsWith('in ')) sum.gives.add(id); else { const seen = new Set(); const dig = (x) => { for (const y of heap.get(x) ?? none) if (!seen.has(y)) { seen.add(y); if (y.startsWith('in ')) sum.gives.add(`holds ${y}`); else dig(y); } }; dig(id); } } return;
      case 'new record': T.set(s.to, fresh(s, 'record', both(...s.fields.map((x) => get(x.v))))); return;
      case 'call': {
        const k = known.get(s.name), real = (id) => { const m = /^in (\d+)( part)?$/.exec(id); const ids = get(of[+m[1]]); return m[2] ? inside(ids) : ids; };
        if (!k) { for (const a of of) for (const id of get(a)) if (id.startsWith('in ')) sum.unsure.add(id); T.set(s.to, none); return; }
        for (const id of k.unsure) for (const x of real(id)) if (x.startsWith('in ')) sum.unsure.add(x);
        for (const id of k.changes) { const i = +/\d+/.exec(id)[0]; if (id.endsWith('part')) { for (const x of real(id)) if (x.startsWith('in ')) sum.changes.add(x); } else changed(of[i], s); }
        for (const pair of k.stores) { const [to, v] = pair.split(' ← '); for (const x of real(to)) store([x], real(v)); }
        const out = new Set(); for (const id of k.gives) if (!id.startsWith('holds ')) for (const x of real(id)) out.add(x);
        const held = both(...[...k.gives].filter((x) => x.startsWith('holds ')).map((x) => real(x.slice(6)))); if (held.size) for (const x of fresh(s, null, held)) out.add(x);
        T.set(s.to, out);
        // One list given twice, and changed there.
        of.forEach((a, i) => of.forEach((b, j) => { if (i !== j && k.changes.has(`in ${i}`) && !(k.changes.has(`in ${j}`) && j < i) && from.get(a) != null && [...get(a)].some((x) => get(b).has(x)) && get(a).size === 1) finds.set(`twice ${s.at} ${i} ${j}`, { kind: 'given twice', line: s.at, changed: from.get(a), also: from.get(b) ?? from.get(a), function: k.says, as: k.inputs[i], and: k.inputs[j], what: kindOf(from.get(a)) }); }));
        return;
      }
      default: break;
    }
    if (CHANGES.has(s.op)) {
      const on = s.op === 'append' ? s.to : s.op === 'take out' ? s.from : of[0], v = s.op === 'append' ? of[0] : s.op === 'add to' ? of[1] : s.v;
      changed(on, s); if (v != null && s.op !== 'take out') store(get(on), get(v));
      if (s.op === 'add to') { T.set(s.to, get(on)); from.set(s.to, from.get(on)); } else if (s.op.startsWith('take ') && s.to) T.set(s.to, inside(get(on)));
      return;
    }
    if (!s.to) return;
    if (PART.has(s.op)) T.set(s.to, both(inside(get(of[0])), get(s.other)));
    else if (NEW.has(s.op)) T.set(s.to, fresh(s, s.op === 'map' ? 'map' : 'list', s.op === 'list' || s.op === 'map' ? both(...of.map(get)) : inside(get(of[0]))));
    // a copy of x: a new list (or map, or record) that holds what x holds; a full copy of x: nothing of x at all.
    else if (s.op === 'copy' || s.op === 'full copy') { const was = get(of[0]); if (!was.size) T.set(s.to, none); else { const born = [...was].map((id) => bornAs.get(id)); T.set(s.to, fresh(s, born.every((k) => k === born[0]) && born[0] ? born[0] : 'list', s.op === 'copy' ? inside(was) : none)); } }
    else if (s.op === 'add') { const held = inside(both(...of.map(get))); T.set(s.to, held.size ? fresh(s, 'list', held) : none); }
    else T.set(s.to, none);
  }
  function store(ids, vs) { put(ids, vs); for (const to of ids) if (to.startsWith('in ')) for (const v of vs) if (v.startsWith('in ') && v !== to) sum.stores.add(`${to} ← ${v}`); }
  steps(f.steps);
  return { ...sum, says: f.says, inputs: f.inputs.map((p) => p.says), finds: [...finds.values()] };
}

/**
 * A checked file → { schema, file, functions: [{ name, line, inputs: [{ name, use: 'changes' | 'changes what is inside' | 'reads' | 'not known',
 * keeps, gives }] }], look: [{ line, says, fix }], left: [{ name, line, why }] }.
 */
export function sharing(r) {
  const ir = toIr(r, { as: 'written', main: true }), known = new Map(), size = () => [...known.values()].reduce((n, k) => n + k.changes.size + k.gives.size + k.stores.size + k.unsure.size, 0);
  for (let was = -1; was !== size();) { was = size(); for (const f of ir.functions) known.set(f.name, follow(f, known)); } // until nothing new is learned (functions that call each other)
  const left = new Set(ir.left.map((l) => l.name)), names = new Set(ir.functions.map((f) => f.name)), blind = new Map();
  const calls = (x, out = new Set()) => { if (x && typeof x === 'object') { if (x.op === 'call' && !names.has(x.name)) out.add(x.name); Object.values(x).forEach((y) => calls(y, out)); } return out; };
  for (const f of ir.functions) { const c = [...calls(f.steps)]; if (c.length) blind.set(f.name, c.map((n) => r.info.funcs.find((g) => g.py === n)?.text ?? n)); }
  const look = ir.functions.flatMap((f) => known.get(f.name).finds.map((x) => ({ function: f.says, ...x, ...words(x) }))).sort((a, b) => a.line - b.line);
  return {
    schema: SHARING_SCHEMA, file: ir.file,
    functions: ir.functions.filter((f) => f.name).map((f) => { const k = known.get(f.name); return { name: f.says, line: f.at, ...(blind.has(f.name) ? { notFollowed: blind.get(f.name) } : {}), inputs: f.inputs.flatMap((p, i) => (canHold(p.kind) ? [{ name: p.says, use: k.changes.has(`in ${i}`) ? 'changes' : k.changes.has(`in ${i} part`) ? 'changes what is inside' : k.unsure.has(`in ${i}`) || k.unsure.has(`in ${i} part`) ? 'not known' : 'reads', keeps: [...k.stores].some((x) => x.endsWith(`← in ${i}`) || x.endsWith(`← in ${i} part`)), gives: k.gives.has(`in ${i}`) || k.gives.has(`holds in ${i}`) }] : [])) }; }),
    look, left: ir.left.filter((l) => left.has(l.name)),
  };
}
const shown = (n) => n.replace(/~\d+$/, '').replace(/_/g, ' ');
// (a copy of x is a new outer list or map; a full copy of x also copies what is inside, when that changes too.)
const copyOf = (x) => `a copy of ${shown(x.changed)}`;
function words(x) {
  const thing = x.what === 'map' ? 'map' : 'list';
  if (x.kind === 'given twice') return { says: `${shown(x.changed)} is given to "${x.function}" twice, as ${x.as} and as ${x.and}. It is one ${thing}, and "${x.function}" changes it.`, fix: `If they should be two, give it a copy: ${copyOf(x)}.` };
  return { says: `${shown(x.changed)} and ${shown(x.also)} are the same ${thing} (since line ${x.since}). This line changes it, and line ${x.read} reads ${shown(x.also)}, so it sees the change.`, fix: x.made ? `If ${shown(x.also)} should stay as it was, copy it on line ${x.since}: Set ${shown(x.made.to)} to a copy of ${shown(x.made.from)} (a full copy, if what is inside is changed too).` : `If ${shown(x.also)} should stay as it was, copy it on line ${x.since}: ${copyOf({ ...x, changed: x.changed })}.` };
}
/** In words, for a terminal. */
export function renderSharing(s) {
  const out = [], and = (p) => [p.use === 'reads' ? `only reads ${p.name}` : p.use === 'not known' ? `may change ${p.name}` : `${p.use === 'changes' ? 'changes' : 'changes what is inside'} ${p.name}`, ...(p.keeps ? [`keeps ${p.name} in another value`] : []), ...(p.gives ? [`gives ${p.name} back`] : [])].join(', ');
  const rows = s.functions.filter((f) => f.inputs.length || f.notFollowed);
  if (rows.length) { out.push(`What each function does with the lists, maps, and records it is given (${s.file})`); for (const f of rows) out.push(`  ${f.name}${f.inputs.length ? `: ${f.inputs.map(and).join('; ')}` : ''}${f.notFollowed ? ` (not followed: what "${f.notFollowed.join('", "')}" does)` : ''}`); }
  if (s.look.length) { if (out.length) out.push(''); out.push('Worth a look'); for (const x of s.look) out.push(`  line ${x.line}: ${x.says}`, `    ${x.fix}`); }
  if (s.left.length) { if (out.length) out.push(''); out.push('Not followed'); for (const l of s.left) out.push(`  ${l.name}: ${l.why} (line ${l.line})`); }
  if (!out.length) out.push('Nothing here is given a list, a map, or a record, and no two names share one.');
  return `${out.join('\n')}\n`;
}
