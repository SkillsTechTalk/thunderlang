// A function whose code changed: does it still answer the same? For small decisions this can be settled without a solver.
//
//   if amount > 100 and member:      both versions are put in one model; every limit in either one splits the inputs into
//   if member and 100 < amount:      stretches inside which nothing changes: below 100, 100, above 100. One input from
//                                    every stretch, in every combination, is every case there is.
//
// So "the same" here is for every input of the kinds the code declares, not only the ones tried. It is said only when both
// versions translate exactly, each condition compares one input with a fixed value, and what is given back is the same
// expression. Anything else gives null: the review then says what changed, as before. Pure; nothing is run.

import { differenceModel, ruleFor } from './claims.mjs';
import { valueOf } from './verify-model.mjs';
import { coreLanguageForFile } from './core/from-code.mjs';
import { codeTokens } from './code-tokens.mjs';

const MOST_CASES = 50000;

/** The values that matter for each input, or null when some condition is about more than one input at a time. */
function stretches(terms, leaves, texts) {
  const at = new Map(leaves.map((l) => [l.id, new Set()])), seen = new Set(), todo = [...terms];
  const oneInput = (x) => (x.op === 'var' ? { id: x.id, by: 1n } : x.op === '*' && x.a[0].op === 'int' && x.a[1].op === 'var' && x.a[0].v > 0n ? { id: x.a[1].id, by: x.a[0].v } : null);
  while (todo.length) {
    const x = todo.pop(); if (seen.has(x)) continue; seen.add(x);
    if (x.op === 'bool' || x.op === 'var') continue;
    if (['and', 'or', 'not'].includes(x.op)) { todo.push(...x.a); continue; }
    if (!['=', '<', '<='].includes(x.op)) return null;
    const [a, b] = x.a, v = oneInput(a) ?? oneInput(b), n = oneInput(a) ? b : a;
    if (!v) { if (x.op === '=' && leaves.find((l) => l.id === a.id)?.k === 'yesno') continue; return null; }
    if (n.op === 'bool') continue;
    if (n.op !== 'int') { const w = oneInput(n); if (w && x.op === '=' && [v.id, w.id].every((id) => leaves.find((l) => l.id === id)?.k === 'yesno')) continue; return null; }
    const down = n.v >= 0n || n.v % v.by === 0n ? n.v / v.by : n.v / v.by - 1n;
    for (const p of [down - 1n, down, down + 1n, down + 2n]) at.get(v.id).add(p);
  }
  const out = leaves.map((l) => (l.k === 'yesno' ? [true, false] : l.k === 'text' ? [...at.get(l.id), BigInt(texts.ids.size) + 1n].filter((n) => n >= 0n) : at.get(l.id).size ? [...at.get(l.id)] : [l.lo != null && l.lo > 0n ? l.lo : 0n]));
  return out.reduce((n, o) => n * o.length, 1) > MOST_CASES ? null : out;
}

const KINDS = { __proto__: null, python: { int: 'whole number', float: 'number', bool: 'yes/no', str: 'text' }, typescript: { number: 'number', boolean: 'yes/no', string: 'text' } };
/** Set on what declaredKinds gives when the first line also has inputs of other kinds, or of none said. */
const OTHERS = Symbol('other inputs');
/** The kinds a function's own first line declares: { amount: 'whole number' }. Only plain ones; anything else is left out. */
export function declaredKinds(source, name, language) {
  const t = codeTokens(source, language).map((x) => x.t), kinds = KINDS[language] ?? {}, out = {};
  let i = t.findIndex((x, k) => x === name && (t[k - 1] === 'def' || t[k - 1] === 'function' || (t[k + 1] === '=' && t[k + 2] === '('))); if (i < 0) return out;
  while (i < t.length && t[i] !== '(') i++;
  for (let depth = 0, start = true; i < t.length; i++) {
    if ('([{<'.includes(t[i])) depth++; else if (')]}>'.includes(t[i])) depth--;
    if (depth === 0) break;
    if (depth === 1 && start && t[i + 1] === ':' && kinds[t[i + 2]] && [',', ')', '='].includes(t[i + 3])) out[t[i]] = kinds[t[i + 2]];
    else if (depth === 1 && start && i + 1 < t.length && !['(', ',', ')'].includes(t[i])) Object.defineProperty(out, OTHERS, { value: true });
    start = depth === 1 && (t[i] === ',' || t[i] === '(');
  }
  return out;
}

/**
 * Compare one function (or rule) by name in two versions of its file. Gives { same: true, cases, decimals } when it answers
 * the same for every input, { same: false } when it does not, or null when this cannot be settled here.
 */
export function sameAnswers(path, oldSource, newSource, name) {
  const language = /\.thunder$/i.test(path) ? null : coreLanguageForFile(path); if (!language) return null;
  // Settled before any translating: an input whose kind is not said, or is not plain, can't be covered case by case.
  const declared = declaredKinds(newSource, name, language); if (!Object.keys(declared).length || declared[OTHERS]) return null;
  let m;
  try {
    const at = ruleFor([{ path, source: oldSource }], { file: path, name }); if (!at.ok) return null;
    // Six more digits than a declared number needs: one step either side of a limit is then always inside the next stretch.
    const inputs = declaredKinds(oldSource, at.calledAs, language), now = declaredKinds(newSource, at.calledAs, language);
    if (JSON.stringify(inputs) !== JSON.stringify(now)) return null;
    // One more digit than any number in the code: then one step either side of a limit is always inside the next stretch.
    const digits = 1 + Math.max(0, ...[...`${oldSource}\n${newSource}`.matchAll(/\.(\d[\d_]*)/g)].map((x) => x[1].length)); if (digits > 12 || /\de[-+]?\d/i.test(`${oldSource}\n${newSource}`)) return null;
    for (const k of Object.keys(inputs)) inputs[k] = { kind: inputs[k], ...(inputs[k] === 'number' ? { decimals: digits } : {}) };
    const set = { schema: 'thunder-claims-v1', rule: { file: path, name, version: null }, inputs, given: [], claims: [] };
    m = differenceModel([{ path, source: oldSource }], [{ path, source: newSource }], set, set);
    if (!m.ok || m.before.inputs.map((x) => x.key).join() !== m.after.inputs.map((x) => x.key).join()) return null;
  } catch { return null; }
  const leaves = m.inputs.flatMap((x) => x.leaves), values = stretches([m.differ, ...m.domain], leaves, m.texts); if (!values) return null;
  let cases = 0, differs = false; const vars = new Map();
  const go = (i) => {
    if (differs) return;
    if (i === leaves.length) { if (!m.domain.every((t) => valueOf(t, vars))) return; cases++; if (valueOf(m.differ, vars)) differs = true; return; }
    for (const v of values[i]) { vars.set(leaves[i].id, v); go(i + 1); }
  };
  go(0);
  return differs ? { same: false } : cases ? { same: true, cases, decimals: leaves.some((l) => l.k === 'number') } : null;
}
