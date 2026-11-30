// Behaviour changes in Thunder™ programs: what a change to Thunder Core code does, rule by rule, and what to look at
// again because of it (roadmap 3.4 + D.5). The Core side of `thunder review`, and the library calls
// coreChanges(oldFiles, newFiles) and affectedBy(files, change).
//
//   before ─┐  1. rules, each with a stable name   ┌─ "decide refund: now a review Refund instead of an approved
//           ├─ 2. paired by name, then compared ───┤   Refund when amount is from $50.00 to $99.99 (tried)"
//   after ──┘  3. both versions run on inputs      └─ look again at: POST /orders/{number}/refunds, test "…"
//
// 1. A rule's name comes from what it is, never from its line: `function:decide refund`, `endpoint:POST /orders`,
//    `keep:review limit`, `never:Product: Never allow a negative stock`, `record:Product`, `store:products`,
//    `test:the refund rule`. Moving, reformatting, or commenting code keeps the name; a function renamed with the
//    same steps is paired as a rename.
// 2. What each rule uses (functions it calls, kept values, data types and their Never rules, stored lists,
//    endpoints a test calls) is read from the checked program, so a change reaches everything that depends on it.
// 3. A function whose steps changed, or that uses something that changed, is run before and after on the same
//    inputs, made from the numbers and text in both versions (each number with one step either side) and the usual
//    edges. Answers that differ are grouped ("approved -> review") and, where one input decides it, given as the
//    range of values tried. Tested evidence, never a proof: it covers the inputs it tried. A function that reads
//    saved data or calls another service is not run, and says so. Each call has a step limit.
//
// Pure and browser-safe: takes [{ path, source }] for each side; the caller reads files and git.

import { isCoreProgram } from './core/kind.mjs';
import { coreSide as side, KIND_WORD, SKIP_KEYS, usesOf, reach, dependents } from './core-rules.mjs';
import { engineForCalls, OutOfSteps } from './core/engine-core.mjs';
import { inputValue, dataJson } from './core/store-format.mjs';
import { RecordVal, Dec, NOT_GIVEN, asPyErr, explain, show } from './core/engine-values.mjs';
import { byText } from './text-order.mjs';

export const CORE_CHANGES_SCHEMA = 'thunder-core-changes-v1';
export const AFFECTED_SCHEMA = 'thunder-affected-v1';

const MAX_RUNS = 3000; // inputs per function and side (a call is fast: thousands take well under a second)
const MAX_SHOWN_GROUPS = 4;
// Time limits, so a review stays quick however many functions changed: each function's runs, and the whole
// comparison. A comparison that stops early says how many inputs it tried.
const MS_PER_FUNCTION = 2000;
const MS_IN_ALL = 20000;

export { isCoreProgram };

// ── 2. Pairing and comparing ───────────────────────────────────────────────────────────────────────────────────

/** How deep each line is indented, as a level (0, 1, 2…): the blocks are the indentation, so it is part of the code. */
function levels(lines) {
  const open = [];
  return lines.map((l) => {
    const n = l.length - l.trimStart().length;
    while (open.length && open[open.length - 1] >= n) open.pop();
    open.push(n);
    return open.length;
  });
}
function sameText(a, b) {
  if (a.length !== b.length || !a.every((l, i) => l.trim() === b[i].trim())) return false;
  const la = levels(a), lb = levels(b);
  return la.every((n, i) => n === lb[i]);
}

/** Pairs by name, then a function or endpoint renamed with the same steps. Gives [[old, new]] (either may be null). */
function pair(A, B) {
  const pairs = [];
  const usedB = new Set();
  for (const [id, a] of A.units) { const b = B.units.get(id); if (b) { pairs.push([a, b]); usedB.add(id); } }
  const leftA = [...A.units.values()].filter((a) => !B.units.has(a.id));
  const leftB = [...B.units.values()].filter((b) => !usedB.has(b.id));
  for (const a of leftA) {
    const b = leftB.find((x) => !usedB.has(x.id) && x.kind === a.kind && (a.kind === 'function' || a.kind === 'endpoint' || a.kind === 'test') && sameText(a.text.slice(1), x.text.slice(1)) && a.text.length > 1);
    if (b) { usedB.add(b.id); pairs.push([a, b]); } else pairs.push([a, null]);
  }
  for (const b of leftB) if (!usedB.has(b.id)) pairs.push([null, b]);
  return pairs;
}

// ── 3. Running both versions ───────────────────────────────────────────────────────────────────────────────────

function engineOf(s) {
  if (!s.engine) {
    const ok = s.results.every((r) => r.ok);
    s.engine = ok ? engineForCalls({ results: s.results }) : { failed: 'the program has problems' };
  }
  return s.engine;
}
const modOf = (s, u) => engineOf(s).mods?.[s.results.indexOf(u.result)];

const LITERAL_KINDS = ['money', 'whole', 'number', 'text', 'date'];

/** The numbers and text written in `nodes`, in order: [{ kind, text, kept }]. A minus written before a number is its own. */
function literalsIn(nodes) {
  const out = [];
  const seen = new Set();
  const walk = (x, kept, sign = '') => {
    if (!x || typeof x !== 'object' || seen.has(x)) return;
    seen.add(x);
    if (Array.isArray(x)) { for (const y of x) walk(y, kept); return; }
    // kept: the numbers written in kept values (Keep review limit at $100): limits, so they and their neighbours come first.
    if (x.k === 'keep') kept = true;
    const push = (kind, text) => out.push({ kind, text, kept });
    if (x.k === 'money' && x.text) push('money', sign + String(x.text).replace(/[$,]/g, ''));
    else if (x.k === 'num' && x.text) push(x.whole ? 'whole' : 'number', sign + String(x.text).replace(/,/g, ''));
    else if (x.k === 'str' && Array.isArray(x.parts) && x.parts.every((p) => typeof p === 'string')) push('text', x.parts.join(''));
    else if (x.k === 'date' && x.text) push('date', String(x.text));
    for (const [k, v] of Object.entries(x)) if (!SKIP_KEYS.has(k)) walk(v, kept, x.k === 'neg' && k === 'e' ? '-' : '');
  };
  walk(nodes, false);
  return out;
}

const bySort = (list) => Object.fromEntries(LITERAL_KINDS.map((k) => [k, [...new Set(list.filter((l) => l.kind === k).map((l) => l.text))]]));

/** Numbers and text written in a program: the values the inputs are made from. `changed`: the ones that differ between the versions. */
function literals(sides) {
  const each = sides.map((s) => literalsIn(s.results.map((r) => r.program)));
  const all = each.flat();
  const count = new Map();
  each.forEach((list, i) => { for (const l of list) { const k = JSON.stringify([l.kind, l.text]); count.set(k, (count.get(k) ?? 0) + (i ? -1 : 1)); } });
  const changed = [...count].filter(([, n]) => n).map(([k]) => { const [kind, text] = JSON.parse(k); return { kind, text }; });
  return { all: bySort(all), kept: new Set(all.filter((l) => l.kept).map((l) => l.text)), changed: bySort(changed) };
}

/** The same, with the ones the function reaches (its own steps, and everything it uses, in either version). */
function literalsFor(lit, pairs) {
  const nodes = pairs.flatMap(([s, u]) => [u.id, ...reach(s, u.id)].map((id) => s.units.get(id)?.node).filter(Boolean));
  return { ...lit, reached: bySort(literalsIn(nodes)) };
}

const decStr = (d) => d.toString();
const sortDec = (xs) => [...new Map(xs.map((x) => [decStr(x), x])).values()].sort((a, b) => Dec.cmp(a, b));
/**
 * At most `n` values, in order: the numbers that changed and their neighbours (always, up to 60), kept values and
 * theirs, the edges, then the other numbers (the function's own first), in the order they are written. Given back sorted.
 */
function capped(changed, groups, n) {
  const out = new Map();
  for (const d of changed.slice(0, 60)) out.set(decStr(d), d);
  const most = Math.max(n, out.size + 8);
  for (const g of groups) for (const d of g) { if (out.size >= most) break; if (!out.has(decStr(d))) out.set(decStr(d), d); }
  return sortDec([...out.values()]);
}

/** The values to try for one input, and how many of the function's own numbers or texts were left out. */
function candidates(kind, lit) {
  const left = (texts, tried) => texts.filter((t) => !tried.has(t)).length;
  switch (kind) {
    case 'money': {
      const step = Dec.parse('0.01');
      const near = (ts) => ts.flatMap((t) => { const d = Dec.parse(t); return d ? [Dec.sub(d, step), d, Dec.add(d, step)].filter((x) => !x.s || x.isZero() || t.startsWith('-')) : []; });
      const values = capped(near(lit.changed.money), [near(lit.all.money.filter((t) => lit.kept.has(t))), ['0', '1000', '0.01', '1'].map((t) => Dec.parse(t)), near(lit.reached.money), near(lit.all.money)], 24).map((d) => d.toFixed(2));
      const tried = new Set(values);
      return { values, untried: left(lit.reached.money.map((t) => Dec.parse(t)?.toFixed(2)).filter(Boolean), tried) };
    }
    case 'whole': case 'number': {
      const one = Dec.parse('1');
      const of = (x) => (kind === 'number' ? [...x.whole, ...x.number] : x.whole);
      const near = (ts) => ts.map((t) => Dec.parse(t)).filter(Boolean).flatMap((d) => [Dec.sub(d, one), d, Dec.add(d, one)]);
      const decs = capped(near(of(lit.changed)), [near(of(lit.all).filter((t) => lit.kept.has(t))), ['0', '1', '1000', '-1', '2'].map((t) => Dec.parse(t)), near(of(lit.reached)), near(of(lit.all))], 18);
      const tried = new Set(decs.map(decStr));
      return { values: decs.map((d) => (kind === 'whole' ? Number(decStr(d)) : decStr(d))), untried: left(of(lit.reached).map((t) => Dec.parse(t)).filter(Boolean).map(decStr), tried) };
    }
    case 'text': {
      const short = (ts) => ts.filter((t) => t.length <= 40);
      const values = [...new Set(['', 'x', ...lit.changed.text.slice(0, 20), ...short(lit.reached.text), ...short(lit.all.text)])].slice(0, Math.max(10, Math.min(lit.changed.text.length, 20) + 4));
      return { values, untried: left(lit.reached.text, new Set(values)) };
    }
    case 'bool': return { values: [false, true], untried: 0 };
    case 'date': {
      const values = [...new Set(['2026-01-01', '2026-12-31', ...lit.changed.date.slice(0, 12), ...lit.reached.date, ...lit.all.date])].slice(0, Math.max(6, Math.min(lit.changed.date.length, 12) + 2));
      return { values, untried: left(lit.reached.date, new Set(values)) };
    }
    default: return null;
  }
}

const SCALAR = new Set(['money', 'whole', 'number', 'text', 'bool', 'date']);

/**
 * The inputs a function takes, as slots that each take one value: a plain input is one slot; a data type is one
 * slot per field (an either/or type also chooses its alternative). Gives { slots, build(rawValues) -> rows } or
 * { why } when an input has a kind the comparison doesn't make values for yet.
 */
function slotsFor(params, recordsInfo, lit) {
  const slots = [];
  const plan = [];
  const asked = new Map();
  let untried = 0;
  const valuesOf = (kind) => { if (!asked.has(kind)) { const c = candidates(kind, lit); asked.set(kind, c.values); untried += c.untried; } return asked.get(kind); };
  for (const [pi, p] of params.entries()) {
    let t = p.type;
    // Left out, when it has a default: the default is part of what the function does.
    const orNot = (values) => (p.dflt ? [...values, NOT_GIVEN] : values);
    const optional = t?.k === 'optional';
    if (optional) t = t.of;
    if (SCALAR.has(t?.k)) {
      const values = valuesOf(t.k);
      slots.push({ key: `${pi}`, label: p.text, kind: t.k, values: orNot(optional ? [null, ...values] : values) });
      plan.push({ p, at: slots.length - 1 });
    } else if (t?.k === 'record') {
      const rec = recordsInfo.get(t.name);
      if (!rec) return { why: `its input "${p.text}" is a data type this version does not have` };
      const fields = [];
      for (const f of rec.fields) {
        let ft = f.type, opt = ft?.k === 'optional';
        if (opt) ft = ft.of;
        if (rec.alts && f.py === 'which') { slots.push({ key: `${pi}|which`, label: `${p.text}'s alternative`, kind: 'which', values: rec.alts.map((a) => a.name) }); fields.push({ f, at: slots.length - 1 }); continue; }
        if (SCALAR.has(ft?.k)) { slots.push({ key: `${pi}|${f.name}`, label: `${p.text}'s ${f.name}`, kind: ft.k, values: valuesOf(ft.k) }); fields.push({ f, at: slots.length - 1 }); continue; }
        if (opt) { fields.push({ f, fixed: null }); continue; }
        if (ft?.k === 'list') { fields.push({ f, fixed: [] }); continue; }
        return { why: `its input "${p.text}" has a field (${f.text}) the comparison does not make values for yet` };
      }
      plan.push({ p, rec, fields });
    } else if (t?.k === 'list' && SCALAR.has(t.of?.k)) {
      const one = valuesOf(t.of.k);
      // The sizes the code asks about (the count of xs is more than 5), and one more, besides a few small ones.
      const sizes = [...lit.changed.whole, ...lit.reached.whole].map(Number).filter((n) => n > 2 && n <= 60).flatMap((n) => [n, n + 1]);
      const ofSize = (n) => Array.from({ length: n }, (_, i) => one[i % one.length]);
      slots.push({ key: `${pi}`, label: p.text, kind: 'list', values: orNot([[], [one[Math.floor(one.length / 2)]], one.slice(0, 3), ...[...new Set(sizes)].slice(0, 12).map(ofSize)]) });
      plan.push({ p, at: slots.length - 1 });
    } else if (optional) plan.push({ p, fixed: null });
    else return { why: `its input "${p.text}" is a kind the comparison does not make values for yet` };
  }
  return { slots, plan, untried };
}

/**
 * One list of slots for both versions. Inputs match by place, as a call gives them; a data type's fields match by name,
 * so a field that moved is the same input, and a field only one version has is a slot only that version reads. { slots, planA, planB } or { why }.
 */
function bothSlots(A, B) {
  const slots = B.slots.map((s) => ({ ...s }));
  const at = new Map(slots.map((s, i) => [s.key, i]));
  const to = [];
  for (const [i, s] of A.slots.entries()) {
    const j = at.get(s.key);
    if (j === undefined) { to[i] = slots.length; slots.push({ ...s }); continue; }
    if (slots[j].kind !== s.kind) return { why: `its input ${s.label} changed kind, so the two versions take different values` };
    slots[j].values = [...slots[j].values, ...s.values.filter((v) => !slots[j].values.some((w) => JSON.stringify(w) === JSON.stringify(v)))];
    to[i] = j;
  }
  const moved = (x) => ('at' in x ? { ...x, at: to[x.at] } : x);
  return { slots, planA: A.plan.map((step) => (step.fields ? { ...step, fields: step.fields.map(moved) } : moved(step))), planB: B.plan };
}

/** Seeded, so the same function always gets the same inputs. */
function seeded(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h += 0x6d2b79f5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Which values to try: every combination when there are few; otherwise each slot swept from several starting points, and a fixed sample. */
function inputsFor(slots, seedText) {
  const total = slots.reduce((n, s) => n * s.values.length, 1);
  const out = [], seen = new Set();
  const push = (idx) => { const k = idx.join(','); if (!seen.has(k) && out.length < MAX_RUNS) { seen.add(k); out.push(idx); } };
  if (total <= MAX_RUNS) {
    const idx = slots.map(() => 0);
    for (let n = 0; n < total; n++) { push([...idx]); for (let i = slots.length - 1; i >= 0; i--) { if (++idx[i] < slots[i].values.length) break; idx[i] = 0; } }
    return out;
  }
  const rnd = seeded(seedText);
  const pick = () => slots.map((s) => Math.floor(rnd() * s.values.length));
  // Starting points: each slot at its lowest or highest value, in every combination (a large total with nothing
  // refunded is one), in a fixed shuffled order; then a few chosen at random.
  const combos = [];
  const k = Math.min(slots.length, 8);
  for (let m = 0; m < 2 ** k; m++) combos.push(slots.map((s, i) => (i < k && (m >> i) & 1 ? s.values.length - 1 : 0)));
  const bases = [slots.map((s) => Math.floor(s.values.length / 2)), ...combos.map((c) => [rnd(), c]).sort((x, y) => x[0] - y[0]).map((x) => x[1])];
  for (let i = 0; i < 8; i++) bases.push(pick());
  for (const b of bases) for (let si = 0; si < slots.length; si++) for (let vi = 0; vi < slots[si].values.length; vi++) { const x = [...b]; x[si] = vi; push(x); }
  for (let tries = 0; out.length < MAX_RUNS && tries < MAX_RUNS * 4; tries++) push(pick());
  return out;
}

const article = (w) => (/^[aeiou]/i.test(w) ? 'an' : 'a');
const stopShape = (m) => m.replace(/\$?-?\d[\d,]*(\.\d+)?/g, '…');

/** What one call did, in words, with a key that says exactly what it gave (and its fields, for a record). */
function answer(fn) {
  try {
    const v = fn();
    let json = null;
    try { json = dataJson(v); } catch { /* not JSON: compared as shown */ }
    // The kind is part of the answer: $5 and the text "5.00" are not the same.
    const key = `${v?.constructor?.name ?? typeof v} ${json ?? ''} ${show(v)}`;
    if (v instanceof RecordVal) {
      const which = v.cls.alts ? v.f.get('which') : null;
      const label = which ? `${article(which)} ${which} ${v.cls.py}` : `${article(v.cls.py)} ${v.cls.py}`;
      let fields = null;
      try { fields = JSON.parse(json); } catch { /* not JSON: compared whole */ }
      return { key, label, group: label, fields };
    }
    const label = Array.isArray(v) ? `a list of ${v.length}` : typeof v === 'string' ? JSON.stringify(v) : show(v);
    return { key, label, group: label };
  } catch (e) {
    if (e instanceof OutOfSteps || e instanceof RangeError) return { unknown: true };
    const err = asPyErr(e);
    const msg = explain(err);
    if (err.pyType === 'Stop') return { key: `stop:${msg}`, label: `stops with "${msg}"`, group: `stops with "${stopShape(msg)}"` };
    if (err.pyType === 'RuleBroken') return { key: `rule:${msg}`, label: `breaks a rule (${msg})`, group: `breaks a rule (${stopShape(msg)})` };
    return { key: `fail:${msg}`, label: `fails (${msg})`, group: `fails (${stopShape(msg)})`, failed: true };
  }
}

const jsonOf = (v) => { try { return JSON.parse(dataJson(v)); } catch { return show(v); } };

/** What one call did: its answer, what it said, and what it left in the records and lists it was given. */
function outcome(api, mod, u, args) {
  const was = args.map((a) => (a && a !== NOT_GIVEN && typeof a === 'object' ? JSON.stringify(jsonOf(a)) : null));
  const o = answer(() => api.call(mod, u.node, args));
  if (o.unknown) return o;
  const said = api.eng.out.join('').trimEnd();
  const left = {};
  args.forEach((a, i) => {
    if (was[i] === null || a === NOT_GIVEN) return;
    const now = jsonOf(a), before = JSON.parse(was[i]);
    if (JSON.stringify(now) === was[i]) return;
    const name = u.node.params[i]?.text ?? `input ${i + 1}`;
    if (a instanceof RecordVal && now && typeof now === 'object') { for (const k of Object.keys(now)) if (JSON.stringify(now[k]) !== JSON.stringify(before?.[k])) left[`${name}'s ${fieldWords(k)}`] = now[k]; } else left[name] = now;
  });
  return { ...o, said, left, key: JSON.stringify([o.key, said, left]) };
}

const fieldWords = (k) => k.replace(/_/g, ' ');
const fieldValue = (v) => (typeof v === 'string' ? JSON.stringify(v) : v === null ? 'nothing' : String(v));

/**
 * How two different answers differ, as a group key and words: another kind of answer ("now a review Refund
 * instead of an approved Refund"), or the same kind with fields that changed ("its reason is now …").
 */
function difference(oa, ob) {
  if (oa.group !== ob.group) return { key: `${oa.group} -> ${ob.group}`, says: `now ${ob.group} instead of ${oa.group}`, otherKind: true };
  if (oa.fields && ob.fields) {
    const names = [...new Set([...Object.keys(oa.fields), ...Object.keys(ob.fields)])].filter((k) => JSON.stringify(oa.fields[k]) !== JSON.stringify(ob.fields[k]));
    if (names.length) {
      const shown = names.slice(0, 2).map((k) => `its ${fieldWords(k)} is now ${fieldValue(ob.fields[k])} instead of ${fieldValue(oa.fields[k])}`);
      return { key: `${ob.group}: ${names.join(',')}`, says: `still ${ob.group}, but ${shown.join(', and ')}${names.length > 2 ? ` (and ${names.length - 2} more fields)` : ''}` };
    }
  }
  if (oa.label === ob.label && oa.said !== ob.said) {
    const words = (t) => (t ? JSON.stringify(t.length > 120 ? `${t.slice(0, 120)}…` : t) : 'nothing');
    return { key: `${ob.group}: says ${stopShape(oa.said ?? '')} -> ${stopShape(ob.said ?? '')}`, says: `still ${ob.group}, but it says ${words(ob.said)} instead of ${words(oa.said)}` };
  }
  if (oa.label === ob.label) {
    const names = [...new Set([...Object.keys(oa.left ?? {}), ...Object.keys(ob.left ?? {})])].filter((k) => JSON.stringify(oa.left?.[k]) !== JSON.stringify(ob.left?.[k]));
    const words = (v) => (v === undefined ? 'unchanged' : typeof v === 'object' && v !== null ? JSON.stringify(v) : fieldValue(v));
    if (names.length) return { key: `${ob.group}: leaves ${names.join(',')}`, says: `still ${ob.group}, but ${names.slice(0, 2).map((k) => `${k} is left as ${words(ob.left?.[k])} instead of ${words(oa.left?.[k])}`).join(', and ')}${names.length > 2 ? ` (and ${names.length - 2} more)` : ''}` };
  }
  return { key: `${oa.label} -> ${ob.label}`, says: `now ${ob.label} instead of ${oa.label}` };
}

const recordsInfoOf = (u) => new Map((u.result.info?.records ?? []).map((r) => [r.name, r]));

/** The arguments for one input on one side, or { refused } when this side can't make them (a Never rule, say). */
function argsFor(api, mod, plan, slots, idx) {
  const args = [];
  for (const step of plan) {
    if ('fixed' in step && !step.rec) { args.push(step.fixed); continue; }
    if (!step.rec) { const raw = slots[step.at].values[idx[step.at]]; args.push(raw === null || raw === NOT_GIVEN ? raw : step.p.type.k === 'list' ? raw.map((x) => inputValue(x, step.p.type.of, step.p.text, false)) : inputValue(raw, step.p.type.k === 'optional' ? step.p.type.of : step.p.type, step.p.text, false)); continue; }
    const row = {};
    const altAt = step.fields.find((x) => x.f.py === 'which' && 'at' in x);
    const alt = altAt ? step.rec.alts.find((a) => a.name === slots[altAt.at].values[idx[altAt.at]]) : null;
    if (altAt && !alt) return { absent: true }; // an alternative this version does not have
    for (const x of step.fields) {
      if (x.f.py === 'which') { row.which = alt?.name; continue; }
      if (alt && !alt.fields.some((af) => af.py === x.f.py)) { row[x.f.py] = null; continue; }
      row[x.f.py] = 'fixed' in x ? x.fixed : slots[x.at].values[idx[x.at]];
    }
    const cls = mod.globals.get(step.rec.py);
    try { args.push(api.record(cls, row)); } catch (e) { return { refused: explain(asPyErr(e)) }; }
  }
  return { args };
}

const fmtSlot = (s, v) => (v === NOT_GIVEN ? 'not given' : v === null ? 'nothing' : s.kind === 'money' ? `$${v}` : s.kind === 'text' ? JSON.stringify(v) : s.kind === 'bool' ? (v ? 'yes' : 'no') : Array.isArray(v) ? `[${v.join(', ')}]` : String(v));

/** The inputs a function reads ("order's total", "amount"): shown first in an example. */
function readSlots(u, slots) {
  const read = new Set();
  const seen = new Set();
  const walk = (x) => {
    if (!x || typeof x !== 'object' || seen.has(x)) return;
    seen.add(x);
    if (Array.isArray(x)) { for (const y of x) walk(y); return; }
    if (x.k === 'field' && x.obj?.ref?.kind === 'param') read.add(`${x.obj.text}'s ${x.name}`);
    if (x.k === 'name' && x.ref?.kind === 'param') read.add(x.text);
    for (const [k, v] of Object.entries(x)) if (!SKIP_KEYS.has(k)) walk(v);
  };
  walk(u.node.body);
  return slots.map((sl, i) => (read.has(sl.label) ? i : -1)).filter((i) => i >= 0);
}

/** Run a function before and after on the same inputs. Gives { tried, unknown, changed, groups } or { why } when it isn't run. */
function compareRuns(A, B, a, b, lit, until = Infinity) {
  for (const [s, u] of [[A, a], [B, b]]) {
    const r = reach(s, u.id);
    if ([...r].some((d) => d.startsWith('store:'))) return { why: 'it reads or changes saved data (a stored list), so it is not run here' };
    if (r.has('http')) return { why: 'it calls another service, so it is not run here' };
    if (engineOf(s).failed) return { why: `the ${s === A ? 'old' : 'new'} version has problems, so it can't be run` };
  }
  const sig = (u) => u.node.params.map((p) => JSON.stringify(p.type, ['k', 'of', 'name'])).join('|');
  if (sig(a) !== sig(b)) return { why: 'its inputs changed, so the two versions take different values' };
  const own = literalsFor(lit, [[A, a], [B, b]]);
  const made = slotsFor(b.node.params, recordsInfoOf(b), own);
  if (made.why) return { why: made.why };
  const madeA = slotsFor(a.node.params, recordsInfoOf(a), own);
  if (madeA.why) return { why: madeA.why };
  const both = bothSlots(madeA, made);
  if (both.why) return { why: both.why };
  const { slots, planA, planB } = both;
  const inputs = inputsFor(slots, b.id);
  const apiA = engineOf(A), apiB = engineOf(B), modA = modOf(A, a), modB = modOf(B, b);
  let unknown = 0, stopped = false, failed = 0, failure = null;
  const done = []; // [idx, group key or null (the same answer)]
  const groups = new Map();
  const deadline = Math.min(until, Date.now() + MS_PER_FUNCTION);
  for (const idx of inputs) {
    if (Date.now() > deadline) { stopped = true; break; }
    const ga = argsFor(apiA, modA, planA, slots, idx), gb = argsFor(apiB, modB, planB, slots, idx);
    if (ga.absent || gb.absent) continue;
    if (ga.refused && gb.refused) continue;
    const oa = ga.refused ? { key: `refused:${ga.refused}`, label: `not allowed (${ga.refused})`, group: 'not allowed' } : outcome(apiA, modA, a, ga.args);
    const ob = gb.refused ? { key: `refused:${gb.refused}`, label: `not allowed (${gb.refused})`, group: 'not allowed' } : outcome(apiB, modB, b, gb.args);
    if (oa.unknown || ob.unknown) { unknown++; continue; }
    if (oa.key === ob.key) { if (oa.failed && ob.failed) { failed++; failure ??= oa.label; } done.push([idx, null]); continue; }
    const d = difference(oa, ob);
    if (!groups.has(d.key)) groups.set(d.key, { says: d.says, otherKind: !!d.otherKind, inputs: [] });
    groups.get(d.key).inputs.push(idx);
    done.push([idx, d.key]);
  }
  // No answer on either side: nothing was compared, so nothing is called the same.
  if (done.length && failed === done.length) return { why: `every input tried ${failure} in both versions, so its answers can't be compared` };
  if (!done.length && !unknown && !stopped) return { why: 'no input could be made that the data types allow, so its answers can\'t be compared' };
  const read = readSlots(b, slots);
  // Another kind of answer first (approved -> review), then changed fields; the most inputs first within each.
  const list = [...groups.entries()].sort((x, y) => (y[1].otherKind - x[1].otherKind) || y[1].inputs.length - x[1].inputs.length).map(([key, g]) => ({ says: g.says, ...describeGroup(key, g, slots, done, read) }));
  return { tried: done.length, unknown, stopped, ...(failed ? { failed } : {}), ...(made.untried ? { untried: made.untried } : {}), changed: list.reduce((n, g) => n + g.count, 0), groups: list };
}

/**
 * Where a group of changed answers happens. An input decides it when, with every other input held still, the
 * changed answers are one unbroken run of its values with unchanged answers on at least one side; the run seen
 * most often is given as the range tried ("amount is from $50.00 to $99.99"). And one example.
 */
function describeGroup(key, g, slots, done, read) {
  let best = null;
  slots.forEach((s, si) => {
    if (!['money', 'whole', 'number'].includes(s.kind)) return;
    const lines = new Map();
    for (const [idx, k] of done) {
      const lineKey = idx.filter((_, i) => i !== si).join(',');
      if (!lines.has(lineKey)) lines.set(lineKey, []);
      lines.get(lineKey).push([idx[si], k === key]);
    }
    const runs = new Map();
    for (const pts of lines.values()) {
      if (pts.length < 3 || slots[si].values.includes(NOT_GIVEN) && pts.some((x) => slots[si].values[x[0]] === NOT_GIVEN && x[1]) || !pts.some((x) => x[1])) continue;
      pts.sort((x, y) => x[0] - y[0]);
      const inside = pts.map((x, i) => (x[1] ? i : -1)).filter((i) => i >= 0);
      const lo = inside[0], hi = inside[inside.length - 1];
      if (hi - lo + 1 !== inside.length || (lo === 0 && hi === pts.length - 1)) continue; // broken up, or the whole line
      // open: the run reaches the lowest (or highest) value tried on its line, so it may go on past it.
      const k = [pts[lo][0], pts[hi][0], lo === 0 ? 1 : 0, hi === pts.length - 1 ? 1 : 0, inside.length].join(' ');
      runs.set(k, (runs.get(k) ?? 0) + 1);
    }
    const [top, n] = [...runs.entries()].sort((x, y) => y[1] - x[1])[0] ?? [];
    if (!top) return;
    const [lo, hi, openLo, openHi, width] = top.split(' ').map(Number);
    // The input that explains the most: the widest run of values, then the run seen on the most lines.
    if (!best || width > best.width || (width === best.width && n > best.n)) best = { si, n, lo, hi, openLo, openHi, width };
  });
  const first = g.inputs[0];
  const order = [...new Set([...(best ? [best.si] : []), ...read, ...slots.map((_, i) => i)])];
  const example = order.slice(0, 4).map((i) => `${slots[i].label} ${fmtSlot(slots[i], slots[i].values[first[i]])}`).join(', ');
  let where = null;
  if (best) {
    const s = slots[best.si];
    const lo = fmtSlot(s, s.values[best.lo]), hi = fmtSlot(s, s.values[best.hi]);
    where = best.openHi && !best.openLo ? `${s.label} is ${lo} or more` : best.openLo && !best.openHi ? `${s.label} is ${hi} or less`
      : lo === hi ? `${s.label} is ${lo}` : `${s.label} is from ${lo} to ${hi}`;
  }
  return { count: g.inputs.length, where, example };
}

function behaviourWords(run) {
  if (run.why) return `Not run: ${run.why}.`;
  const tried = `${run.tried} input${run.tried === 1 ? '' : 's'} tried`;
  const notDone = [run.unknown ? `${run.unknown} more did not finish within the step limit` : '', run.stopped ? 'stopped there to stay within the time limit' : '', run.failed ? `${run.failed} of them fail the same way in both` : '', run.untried ? `${run.untried} of the numbers and texts it uses were not tried` : ''].filter(Boolean).map((x) => ` (${x})`).join('');
  if (!run.tried) return `Not compared: no input gave an answer${notDone}.`;
  if (!run.changed) return `The same answer before and after on all ${tried}${notDone}.`;
  const shown = run.groups.slice(0, MAX_SHOWN_GROUPS).map((g) => `${g.says}${g.where ? ` when ${g.where}` : ''} (${g.count} input${g.count === 1 ? '' : 's'}; for example ${g.example})`);
  const more = run.groups.length > MAX_SHOWN_GROUPS ? `; and ${run.groups.length - MAX_SHOWN_GROUPS} more kinds of change` : '';
  return `On ${tried}, ${run.changed} answer${run.changed === 1 ? '' : 's'} changed${notDone}: ${shown.join('; ')}${more}.`;
}

/** Run a test on one side: { passed, problem }, or null when it can't run. */
function runTest(s, u) {
  const api = engineOf(s);
  if (api.failed) return null;
  const mod = modOf(s, u);
  try { api.test(mod, u.node); return { passed: true }; } catch (e) {
    if (e instanceof OutOfSteps) return null;
    return { passed: false, problem: explain(asPyErr(e)) };
  }
}

// ── The comparison ─────────────────────────────────────────────────────────────────────────────────────────────

/** An endpoint's method and path, whatever its parts are called: POST /orders/{}. */
const address = (u) => u.subject.replace(/\{[^}]*\}/g, '{}');
const whereOf = (u) => ({ file: u.file, line: u.line });
const ref = (s, id) => { const u = s.units.get(id); return u ? { id, subject: u.subject, kind: u.kind, ...whereOf(u) } : null; };

/**
 * What changed between two versions of a Thunder program, rule by rule (thunder-core-changes-v1):
 * { schema, files, changes: [{ id, kind, subject, change, severity, file, line, says, before, after, behaviour?,
 *   through?, affects: [{ id, subject, kind, file, line, via, test? }] }], unchanged, problems }.
 * change: added | removed | renamed | changed | affected (its own steps are the same, but something it uses changed)
 * | not-compiled. severity: risk | meaning, as in thunder review. Only spacing changed: counted as unchanged.
 */
export function coreChanges(oldFiles, newFiles) {
  const A = side(oldFiles), B = side(newFiles);
  const lit = literals([A, B]);
  const changes = [];
  // While a src/ file has problems, the tests that use it would only repeat them as names they can't find.
  const srcBroken = B.results.some((r) => r.kind === 'src' && !r.ok);
  const problems = B.results.filter((r) => !r.ok && !(srcBroken && r.kind === 'test')).map((r) => ({ file: r.path, diagnostics: (r.diagnostics ?? []).filter((d) => d.severity !== 'warning').map((d) => ({ line: d.line, code: d.code, message: d.message })) }));
  for (const p of problems) {
    const d = p.diagnostics[0];
    changes.push({ id: `file:${p.file}`, kind: 'file', subject: p.file, change: 'not-compiled', severity: 'risk', file: p.file, line: d?.line ?? 1, before: null, after: null, affects: [],
      says: `The new version has ${p.diagnostics.length} problem${p.diagnostics.length === 1 ? '' : 's'} (${d ? `line ${d.line}: ${d.message}` : 'it does not compile'}), so its behaviour can't be compared: fix ${p.diagnostics.length === 1 ? 'it' : 'them'} first.` });
  }
  const direct = new Set(); // new-side ids that changed themselves (or were added)
  let unchanged = 0;
  const entries = [];
  for (const [a, b] of pair(A, B)) {
    if (a && b && a.id === b.id && sameText(a.text, b.text)) { unchanged++; continue; }
    if (a && b) { direct.add(b.id); entries.push({ a, b, change: a.id === b.id ? 'changed' : 'renamed' }); continue; }
    if (b) { direct.add(b.id); entries.push({ a: null, b, change: 'added' }); continue; }
    entries.push({ a, b: null, change: 'removed' });
  }
  // What depends on each change, on the new side (for a removed rule, what used it on the old side).
  const affectsOf = (id, s) => [...dependents(s, new Set([id]))].map(([d, chain]) => ({ ...ref(s, d), via: chain.slice(1).map((x) => s.units.get(x)?.subject ?? x) }));
  const runs = new Map();
  const until = Date.now() + MS_IN_ALL;
  const runOf = (a, b) => {
    if (!runs.has(b.id)) runs.set(b.id, Date.now() > until ? { why: 'the comparison reached its time limit before this function' } : compareRuns(A, B, a, b, lit, until));
    return runs.get(b.id);
  };
  for (const { a, b, change } of entries) {
    const u = b ?? a;
    const s = b ? B : A;
    const affects = affectsOf(u.id, s);
    let severity = 'meaning';
    let says;
    const kw = KIND_WORD[u.kind];
    if (change === 'added') says = `New ${kw}${u.kind === 'never' ? `: values it refuses are no longer allowed` : ''}.`;
    else if (change === 'removed') {
      says = u.kind === 'never' ? `${u.record.text} no longer has this rule, so values it refused are now allowed.` : `Removed ${kw}.`;
      if (u.kind === 'never' || u.kind === 'test' || affects.length) severity = 'risk';
      if (affects.length && u.kind !== 'never') says += ` It was used by ${affects.slice(0, 3).map((x) => x.subject).join(', ')}${affects.length > 3 ? `, and ${affects.length - 3} more` : ''}.`;
    } else if (change === 'renamed' && u.kind === 'endpoint' && address(a) !== address(b)) {
      // Its address is what its callers know it by: a new one is the old one gone.
      severity = 'risk';
      says = `${a.subject} is no longer answered; ${b.subject} answers instead, with the same steps.`;
    } else if (change === 'renamed') says = `Renamed from ${a.subject}, with the same steps.`;
    else if (u.kind === 'keep') { const value = (x) => x.text.join(' ').trim().replace(/^Keep\s+/i, '').replace(new RegExp(`^${x.node.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(at|as|to)\\s+`, 'i'), ''); says = `Now ${value(b)} (was ${value(a)}).`; }
    else if (u.kind === 'never') says = `The rule changed: "${a.node.text}" is now "${b.node.text}".`;
    else if (u.kind === 'record') says = recordWords(a, b);
    else says = 'Its steps changed.';
    const entry = { id: u.id, kind: u.kind, subject: u.subject, change, severity, file: u.file, line: u.line, before: a?.text ?? null, after: b?.text ?? null, says, affects };
    if ((change === 'changed' || change === 'renamed') && u.kind === 'function') {
      const run = runOf(a, b);
      entry.behaviour = run;
      entry.says = `${says} ${behaviourWords(run)}`;
    }
    changes.push(entry);
  }
  // Functions whose own steps are the same, but which use something that changed: run them too.
  const reached = dependents(B, direct);
  for (const [id, chain] of reached) {
    const b = B.units.get(id), a = A.units.get(id);
    if (!a || b.kind !== 'function') continue;
    const run = runOf(a, b);
    // The same answers: it stays in the "look again" list of what changed. A run that tried nothing is not that.
    if (!run.why && !run.changed && run.tried) continue;
    const through = chain.map((x) => B.units.get(x)?.subject ?? x);
    changes.push({ id, kind: 'function', subject: b.subject, change: 'affected', severity: 'meaning', file: b.file, line: b.line, before: null, after: null, through,
      says: `Its own steps are the same, but it uses ${through.slice().reverse().join(', which uses ')}, which changed. ${behaviourWords(run)}`, behaviour: run, affects: affectsOf(id, B) });
  }
  // Tests that reach a change: run before and after.
  const touched = new Set([...direct, ...reached.keys()]);
  for (const [id, u] of B.units) {
    if (u.kind !== 'test' || !touched.has(id) || !A.units.has(id)) continue;
    const before = runTest(A, A.units.get(id)), after = runTest(B, u);
    if (!before || !after) continue;
    const entry = changes.find((c) => c.id === id);
    if (before.passed && !after.passed) {
      if (entry) Object.assign(entry, { severity: 'risk', says: `${entry.says} It passed before and fails now: ${after.problem}` });
      else changes.push({ id, kind: 'test', subject: u.subject, change: 'affected', severity: 'risk', file: u.file, line: u.line, before: null, after: null, affects: [], says: `Passed before and fails now: ${after.problem}` });
    } else if (!before.passed && after.passed) {
      if (entry) entry.says = `${entry.says} It failed before and passes now.`;
      else changes.push({ id, kind: 'test', subject: u.subject, change: 'affected', severity: 'meaning', file: u.file, line: u.line, before: null, after: null, affects: [], says: `Failed before (${before.problem}) and passes now.` });
    }
    for (const c of changes) for (const x of c.affects ?? []) if (x.id === id) x.test = after.passed ? 'passes' : 'fails';
  }
  const order = { __proto__: null, risk: 0, meaning: 1 };
  changes.sort((x, y) => order[x.severity] - order[y.severity] || byText(String(x.file), String(y.file)) || x.line - y.line);
  return { schema: CORE_CHANGES_SCHEMA, files: [...new Set([...A.files, ...B.files].map((f) => f.path))], changes, unchanged, problems };
}

function recordWords(a, b) {
  const fa = new Map(a.node.fields.map((f) => [f.name, f])), fb = new Map(b.node.fields.map((f) => [f.name, f]));
  const kind = (f) => JSON.stringify(f.type, ['k', 'of', 'name']);
  const parts = [];
  const added = [...fb.keys()].filter((k) => !fa.has(k) && k !== 'which'), removed = [...fa.keys()].filter((k) => !fb.has(k) && k !== 'which');
  const changed = [...fb.keys()].filter((k) => fa.has(k) && kind(fa.get(k)) !== kind(fb.get(k)));
  if (added.length) parts.push(`new field${added.length === 1 ? '' : 's'} ${added.map((k) => fb.get(k).text).join(', ')}`);
  if (removed.length) parts.push(`field${removed.length === 1 ? '' : 's'} ${removed.map((k) => fa.get(k).text).join(', ')} removed`);
  if (changed.length) parts.push(`${changed.map((k) => fb.get(k).text).join(', ')} changed kind`);
  return parts.length ? `${parts.join('; ')}.`.replace(/^./, (c) => c.toUpperCase()) : 'Its fields changed.';
}

// ── affectedBy ─────────────────────────────────────────────────────────────────────────────────────────────────

/** A rule named the way a person would: its id, its subject ("decide refund", "POST /orders"), or a kept value's name. */
function resolve(s, name) {
  if (s.units.has(name)) return [name];
  const want = String(name).trim().toLowerCase();
  return [...s.units.values()].filter((u) => u.subject.toLowerCase() === want || u.id.slice(u.id.indexOf(':') + 1).toLowerCase() === want).map((u) => u.id);
}

/**
 * What to look at again when `change` changes (thunder-affected-v1): the functions and endpoints that use it, all
 * the way up; the tests and the examples (Expect lines) that reach it; the Never rules and stored lists those
 * functions rely on. `change` is a rule's id or name ("decide refund", "keep:review limit"), or a list of them.
 * Each item cites its file and line and says how it is reached (via).
 */
export function affectedBy(files, change) {
  const s = side(files);
  const names = Array.isArray(change) ? change : [change];
  const roots = new Set();
  const unknown = [];
  for (const n of names) { const ids = resolve(s, n); if (ids.length) ids.forEach((id) => roots.add(id)); else unknown.push(String(n)); }
  const via = dependents(s, roots);
  const list = (kind) => [...via].filter(([id]) => s.units.get(id)?.kind === kind).map(([id, chain]) => ({ ...ref(s, id), via: chain.map((x) => s.units.get(x)?.subject ?? x) }));
  const reachedIds = new Set([...roots, ...via.keys()]);
  // Examples: each Expect line in an affected test that itself reaches a changed or affected rule.
  const examples = [];
  for (const [id] of via) {
    const u = s.units.get(id);
    if (u.kind !== 'test') continue;
    for (const st of u.node.body ?? []) {
      if (st.k !== 'expect') continue;
      const uses = usesOf({ id: '', kind: 'expect', file: u.file, node: st }, s.units, s.named);
      const hit = [...uses].find((d) => reachedIds.has(d));
      if (hit) examples.push({ file: u.file, line: st.line, test: u.subject, says: st.raw ?? null, reaches: s.units.get(hit)?.subject ?? hit });
    }
  }
  // The Never rules and stored lists the affected functions and endpoints rely on (not the tests: they only check).
  const relied = new Map();
  for (const id of reachedIds) for (const d of s.units.get(id)?.kind === 'test' ? [] : s.units.get(id)?.uses ?? []) {
    const k = s.units.get(d)?.kind;
    if ((k === 'never' || k === 'store') && !relied.has(d)) relied.set(d, { ...ref(s, d), usedBy: s.units.get(id).subject });
  }
  return {
    schema: AFFECTED_SCHEMA,
    of: [...roots].map((id) => ref(s, id)),
    unknown,
    functions: list('function'),
    endpoints: list('endpoint'),
    tests: list('test'),
    examples,
    rules: [...relied.values()].filter((x) => x.kind === 'never'),
    stored: [...relied.values()].filter((x) => x.kind === 'store'),
  };
}

/** affectedBy's answer as text for a terminal. */
export function renderAffected(r) {
  const out = [];
  for (const n of r.unknown) out.push(`No rule called "${n}" in these files. Name a function, endpoint ("POST /orders"), kept value, data type, stored list, or test.`);
  if (!r.of.length) return out.join('\n');
  out.push(`What to look at again if ${r.of.map((x) => `${x.subject} (${x.file}:${x.line})`).join(' and ')} change${r.of.length === 1 ? 's' : ''}:`);
  // via starts at the rule that changes; the rules after it are the ones in between, nearest last.
  const through = (x) => (x.via?.length > 1 ? `  (through ${x.via.slice(1).reverse().join(', ')})` : '');
  const section = (title, list, fmt) => { if (list.length) out.push('', title, ...list.map(fmt)); };
  section('Functions that use it', r.functions, (x) => `  ${x.subject}  ${x.file}:${x.line}${through(x)}`);
  section('Endpoints', r.endpoints, (x) => `  ${x.subject}  ${x.file}:${x.line}${through(x)}`);
  section('Tests', r.tests, (x) => `  ${x.subject}  ${x.file}:${x.line}${through(x)}`);
  section('Examples (Expect lines) that reach it', r.examples, (x) => `  ${x.file}:${x.line}  ${x.says ?? ''}`);
  section('Never rules they rely on', r.rules, (x) => `  ${x.subject}  ${x.file}:${x.line}  (used by ${x.usedBy})`);
  section('Stored lists they use', r.stored, (x) => `  ${x.subject.replace(/^stored list /, '')}  ${x.file}:${x.line}  (used by ${x.usedBy})`);
  if (!r.functions.length && !r.endpoints.length && !r.tests.length) out.push('', 'Nothing else in these files uses it.');
  return out.join('\n');
}

/** One line for a change, as short as it can be said: its changed answers, or its first sentence. */
function shortWords(c) {
  const run = c.behaviour;
  if (run && !run.why && run.changed) return `${c.subject}: ${run.groups.slice(0, 2).map((g) => `${g.says}${g.where ? ` when ${g.where}` : ''}`).join('; ')} (on ${run.tried} inputs tried)`;
  return `${c.subject}: ${c.says.split(/(?<=\.)\s/)[0]}`;
}

/**
 * Thunder Trace impact with what changes in the answers of a changed Thunder Core endpoint (part 2 of roadmap 3.4):
 * each route finding whose endpoint a Core change reaches gets `behaviour`: [{ id, subject, says, file, line }], the
 * changes that reach it, said shortly. `byRepo`: Map(repository name -> coreChanges result). Pure.
 */
export function withCoreBehaviour(impact, byRepo) {
  let used = false;
  const findings = impact.findings.map((f) => {
    const cc = byRepo.get(f.at?.repo);
    if (!cc || !String(f.at?.member ?? '').startsWith('endpoint:') || !/^route-/.test(f.kind)) return f;
    const id = f.at.member;
    const reaching = cc.changes.filter((c) => c.change !== 'not-compiled' && c.kind !== 'test' && (c.id === id || (c.affects ?? []).some((x) => x.id === id)));
    if (!reaching.length) return f;
    used = true;
    return { ...f, behaviour: reaching.map((c) => ({ id: c.id, subject: c.subject, says: shortWords(c), file: c.file, line: c.line })) };
  });
  return used ? { ...impact, findings, note: `${String(impact.note).replace(' (no code was run)', '')} Thunder Core programs were run before and after, on the Thunder engine (no files, network, or saved data), to say what changes in their answers: tested on the inputs tried, not proven.` } : impact;
}
