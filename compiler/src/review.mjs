// thunder review: what a change did to the MEANING of the code, in plain sentences, so a pull request can be reviewed
// without reading the code diff. Both versions are read into the Thunder model (model.mjs); each action, rule, and
// function is paired with its other version (by file and name, then by name, then by meaning), and the facts a
// reviewer checks are compared: the ways it stops and when, what it gives back, what it takes, what it changes or
// sends, what it relies on, and, for rules, their answers (by running both on every edge case, as `thunder same`).
//
// Honest by design: "same" or "only the form changed" is said only when it is shown: the code is identical apart
// from spacing and comments, or only local names changed, or a rule gives the same answer on every edge case. When
// Thunder's words read the same but the code differs, that is said too ("changed, check"), because Thunder's words
// leave some details out. Pure and browser-safe: takes [{ path, source }] for each side; the CLI does the git work.
import { thunderModel, readLevel, modelText } from './model.mjs';
import { codeTokens, sameTokens, headValues, bodyEnd, IMPORT_LINE, FRAME_LINE } from './code-tokens.mjs';
import { comparePlainRules, nameKey, answerForms } from './same.mjs';
import { sayCondition } from './read.mjs';
import { readableLanguage } from './read-repo.mjs';
import { byText } from './text-order.mjs';
import { isCoreProgram } from './core/kind.mjs';
import { nameIndex, usedValues, ruleWithValues, ownNames, lostInputs, callsOf, callsCanName, changedValues } from './review-names.mjs';
import { accessWidened } from './review-access.mjs';
import { rattleParts, withoutContracts, contractText } from './rattle.mjs';

export { codeTokens };
export const REVIEW_SCHEMA = 'thunder-review-v1';
export const REVIEW_MARKER = '<!-- thunder-review -->';

const SEVERITY_ORDER = ['risk', 'meaning', 'form'];
// Within a severity, what a reviewer should read first.
const KIND_ORDER = ['claim-broken', 'claim-changed', 'claim-unchecked', 'claim-repaired', 'unreadable', 'test-fails', 'access-wider', 'callers', 'input-renamed', 'promise-changed', 'needs-changed', 'not-read', 'infrastructure', 'stop-removed', 'stop-changed', 'address', 'effect-added', 'stop-added',
  'rule-limit', 'rule-answer', 'value-changed', 'rule-new-answer', 'rule-removed-answer', 'rule-facts', 'input-added', 'input-removed',
  'gives-back-added', 'gives-back-removed', 'gives-back-changed', 'effect-removed', 'effect-changed', 'relies-on', 'hidden',
  'steps', 'outside', 'added', 'removed', 'thing', 'renamed', 'moved', 'proof-step', 'form'];

const words = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase().trim();
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const lc = (s) => (s && !/^[A-Z]{2}|^[A-Z]\w*[A-Z_]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const answerWords = (r) => (/^true$/i.test(r) ? 'Yes' : /^false$/i.test(r) ? 'No' : cap(words(r)));
const stemKey = (path) => nameKey(String(path).replace(/\.[^./]+$/, '').replace(/\\/g, '/'));
const KIND_WORD = { __proto__: null, action: 'action', rule: 'rule', steps: 'function', setup: 'setup', 'not-read': 'function' };

const DECLARE = new Set(['const', 'let', 'var', 'val', 'def', 'fn', 'func', 'function', 'auto', 'my', 'local', 'for', 'as']);

/** For each token, the index of the bracket it sits in (-1: none), and where each bracket closes. */
function brackets(a) {
  const open = [], inner = [], close = new Map();
  a.forEach((x, i) => {
    if (x.k === 'op' && ')]}'.includes(x.t)) { const at = open.pop(); if (at != null) close.set(at, i); }
    inner.push(open.at(-1) ?? -1);
    if (x.k === 'op' && '([{'.includes(x.t)) open.push(i);
  });
  return { inner, close };
}

/**
 * Two token lists that differ only by a consistent renaming of names the code itself declares (inputs, local
 * values): [[old, new], …], or null when anything else differs. A renamed name that is also a field, a key, or a
 * named argument is not accepted, because renaming those changes what the code does.
 */
export function localRenames(a, b, language, allowed = []) {
  if (a.length !== b.length || a.exact != null || b.exact != null) return null;
  const fwd = new Map(), back = new Map();
  for (let i = 0; i < a.length; i++) {
    if (!a[i].gap !== !b[i].gap) return null;
    if (a[i].t === b[i].t) { if (a[i].k === 'id' && (fwd.has(a[i].t) || back.has(b[i].t)) && fwd.get(a[i].t) !== b[i].t) return null; continue; }
    if (a[i].k !== 'id' || b[i].k !== 'id') return null;
    if ((fwd.has(a[i].t) && fwd.get(a[i].t) !== b[i].t) || (back.has(b[i].t) && back.get(b[i].t) !== a[i].t)) return null;
    fwd.set(a[i].t, b[i].t); back.set(b[i].t, a[i].t);
  }
  // A name kept as-is somewhere and renamed elsewhere is not a consistent rename.
  // (Nor is one renamed to a name the code already uses for something else.)
  for (let i = 0; i < a.length; i++) if (a[i].k === 'id' && a[i].t === b[i].t && (fwd.has(a[i].t) && fwd.get(a[i].t) !== a[i].t || back.has(a[i].t) && back.get(a[i].t) !== a[i].t)) return null;
  const { inner, close } = brackets(a);
  // The head: the list of inputs, up to its closing parenthesis (`x => …` has none).
  const opens = a.findIndex((x) => x.t === '('), arrow = a.findIndex((x) => x.t === '=>');
  const head = opens < 0 || (arrow >= 0 && arrow < opens) ? Math.max(0, arrow) : close.get(opens) ?? a.length;
  const localAssign = (language === 'python' || language === 'ruby') && !a.some((x) => x.t === 'global' || x.t === 'nonlocal' || x.t === '$');
  for (const name of fwd.keys()) {
    if (allowed.includes(name)) continue;
    let declared = false;
    for (let i = 0; i < a.length; i++) {
      if (a[i].t !== name || a[i].k !== 'id') continue;
      const prev = a[i - 1]?.t, next = a[i + 1]?.t;
      if (['.', '?.', '!.', '->', '?->', '::'].includes(prev)) return null; // a field or a path
      if (i >= head && next === ':' && language !== 'python' && language !== 'go' && prev !== '?' && !DECLARE.has(prev)) return null; // an object key
      if (i >= head && next === '=' && (prev === '(' || prev === ',') && inner[i] >= 0 && a[inner[i]].t === '(') return null; // a named argument
      if (language !== 'python' && inner[i] >= 0 && a[inner[i]].t === '{' && (prev === '{' || prev === ',')) {
        // { name } and { name: x }, which name a key, also where an input or a value is taken apart.
        if (next === '}' || next === ',' || (next === ':' && language !== 'go')) return null;
        if (next === '=' && ['=', ')', ',', 'of', '=>'].includes(a[(close.get(inner[i]) ?? a.length) + 1]?.t)) return null; // { name = 1 } = …
      }
      if (DECLARE.has(prev) || (i < head && (prev === '(' || prev === ',' || prev === '*' || prev === '**'))) declared = true;
      // Python and Ruby: a name assigned at the start of a statement is local to the function (unless declared global).
      if (localAssign && (i === 0 || ['nl', 'indent', 'dedent'].includes(a[i - 1].k)) && next === '=') declared = true;
    }
    if (!declared) return null;
  }
  return [...fwd.entries()];
}

// ── Lines: before and after, only where they differ ──────────────────────────────────────────────────────────

/** The lines that changed, with one line of context above each change: { before: [...], after: [...] }. */
export function lineChanges(oldLines, newLines, max = 1500) {
  // Lines the same at the start and the end are not compared (one line of context is kept above the change).
  let p = 0;
  while (p < oldLines.length && p < newLines.length && oldLines[p] === newLines[p]) p++;
  let q = 0;
  while (q < oldLines.length - p && q < newLines.length - p && oldLines[oldLines.length - 1 - q] === newLines[newLines.length - 1 - q]) q++;
  const from = Math.max(0, p - 1);
  const a = oldLines.slice(from, oldLines.length - q).slice(0, max), b = newLines.slice(from, newLines.length - q).slice(0, max);
  const n = a.length, m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const keepA = new Array(n).fill(false), keepB = new Array(m).fill(false);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[i] === b[j]) { keepA[i] = keepB[j] = true; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  }
  const pick = (lines, keep) => {
    const out = [];
    lines.forEach((l, i) => {
      if (keep[i]) return;
      if (i > 0 && keep[i - 1] && !out.includes(`  ${lines[i - 1]}`) && lines[i - 1].trim()) out.push(`  ${lines[i - 1]}`);
      out.push(`> ${l}`);
    });
    return out;
  };
  return { before: pick(a, keepA), after: pick(b, keepB) };
}

// ── Reading one side ─────────────────────────────────────────────────────────────────────────────────────────

const stripLine = (l) => l.replace(/ {2}\(line \d+\)$/, '').replace(/\s+$/, '');

/**
 * One side of the change. `around`: the other files given (unchanged ones, and the project's), only looked up by name.
 */
function side(files, around = [], kept = null) {
  // Infrastructure and pipeline files are read by thunderModel now, but review does not compare Resources yet: they
  // stay a risk for a person to check (below), never a change described in words.
  const reading = kept?.get(files) ?? thunderModel(files.filter((f) => readableLanguage(f.path) && !isInfra(f.path)), { keepItems: true });
  kept?.set(files, reading);
  const copy = (o) => Object.defineProperties({}, Object.getOwnPropertyDescriptors(o)), model = Object.assign(copy(reading), { members: reading.members.map(copy) }); // (what is added to a member here is not kept)
  const index = nameIndex([...around.filter((f) => !files.some((g) => g.path === f.path)), ...files]);
  const sources = new Map(files.map((f) => [f.path, String(f.source ?? '')]));
  const thingName = new Map(model.things.map((t) => [t.id, t.name]));
  const members = [], byKey = new Map(), seen = new Map();
  // Rattle: code is compared without its contracts, and the contracts on their own (compareContracts).
  const compared = new Map();
  for (const [p, src] of sources) if (readableLanguage(p) === 'rattle') compared.set(p, withoutContracts(src, rattleParts(src), model.members.filter((m) => m.file === p).map((m) => m.lines[0])));
  for (const m of model.members) {
    const base = `${stemKey(m.file)}#${nameKey(thingName.get(m.owner) ?? '')}#${nameKey(m.name)}`;
    const nth = (seen.get(base) || 0) + 1; seen.set(base, nth);
    const key = nth > 1 ? `${base}#${nth}` : base;
    let text;
    try { text = modelText(model, m.id).split('\n').filter((l) => l.trim() && !/^\s*Author's note:/.test(l)).map(stripLine); } catch { text = [m.label]; }
    const all = (sources.get(m.file) ?? '').split('\n');
    const runs = compared.get(m.file)?.split('\n') ?? all;
    const end = Math.max(m.lines[1], bodyEnd(all, m.lines[0], m.language) ?? 0);
    m.reviewLines = [m.lines[0], end];
    const lines = all.slice(m.lines[0] - 1, end);
    const entry = { key, m, model, text, sig: text.slice(1).join('\n'), code: lines, tokens: codeTokens(runs.slice(m.lines[0] - 1, end).join('\n'), m.language) };
    members.push(entry); byKey.set(key, entry);
  }
  // The fixed values of the names a function uses (LIMIT), and its rule with them put in.
  for (const e of members) {
    const around2 = members.filter((x) => x !== e && x.m.file === e.m.file && x.m.reviewLines[0] < e.m.reviewLines[0] && x.m.reviewLines[1] >= e.m.reviewLines[1]);
    e.values = usedValues(index, e.m.file, e.tokens, e.m.language, new Set(around2.flatMap((x) => [...ownNames(x.tokens, x.m.language)])));
    if (e.values.size) { const rule = ruleWithValues(e.m.item, e.values, e.tokens); if (rule) e.m.rule = rule; }
  }
  return { model, sources, compared, members, byKey, index };
}

let detailsCache = new WeakMap();
const details = (e) => {
  if (!detailsCache.has(e)) { let d; try { d = readLevel(e.model, 'details', e.m.id); } catch { d = {}; } detailsCache.set(e, d); }
  return detailsCache.get(e);
};

// ── Sentences ────────────────────────────────────────────────────────────────────────────────────────────────

function whenPart(w) {
  if (w.says) return w.says;
  const q = String(w.question).replace(/\?$/, '');
  if ((w.answer === 'Yes' || w.answer === 'No') && /\?$/.test(w.question)) return `the answer to "${w.question}" is ${w.answer.toLowerCase()}`;
  if (w.answer === 'Yes') return lc(q.replace(/^If /, ''));
  if (w.answer === 'For each') return lc(q);
  return `${lc(q)}: ${lc(w.answer)}`;
}
const whenText = (when, skip = new Set()) => {
  const parts = (when || []).filter((w) => !skip.has(w.question)).map(whenPart);
  return parts.length ? ` when ${parts.join(' and ')}` : '';
};
const stopName = (s) => `${s.error}${s.message ? ` ("${s.message}")` : ''}`;
const whenLines = (when) => (when || []).map((w) => `${w.question} ${w.answer}`);

function item(kind, severity, subject, where, says, evidence) {
  return { kind, severity, subject, where, says, ...(evidence ? { evidence } : {}) };
}
const whereOf = (e, line) => ({ file: e.m.file, line: line ?? e.m.lines[0] });
const subjectOf = (e) => (e.m.route ? e.m.route : `${e.m.label}${e.m.yesNo ? '?' : ''}`);

// ── Answers as the code writes them ──────────────────────────────────────────────────────────────────────────
//
//   return "false"   ->  the text "false"        return "priority_delivery"  ->  the text "priority_delivery"
//   return false     ->  No, a yes/no value      return "priorityDelivery"   ->  the text "priorityDelivery"
//
// In words both pairs read alike (No; Priority delivery), and a caller treats them differently. So an answer is
// compared as the value the code writes, and its readable name is made only for showing it.

/** An answer with its kind, read from the rule's own line: { type, value, says }. */
function typedAnswer(e, result, line) {
  const r = String(result), made = (type, value, says) => ({ type, value, says });
  if (/^"/.test(r)) { let v = r.slice(1, -1); try { v = JSON.parse(r); } catch { /* as written */ } return made('text', v, `the text ${JSON.stringify(v)}`); }
  if (/^(true|false)$/.test(r)) return made('yes/no', r === 'true', `${r === 'true' ? 'Yes' : 'No'}, a yes/no value`);
  if (/^-?\d/.test(r)) return made('number', r, `the number ${r}`);
  // A bare word is a text ("Approve") or a name the code declares (Status.Approve): its own line says which.
  const esc = r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const forms = (code) => ({ text: new RegExp(`(["'\`])${esc}\\1`).test(code), name: code.match(new RegExp(`(?<![\\w"'\`.:])(?:[A-Za-z_]\\w*(?:\\.|::))*${esc}(?![\\w"'\`])`))?.[0] });
  const own = line == null ? null : e.code[line - e.m.lines[0]];
  let f = own == null ? { text: false, name: null } : forms(own);
  if (f.text === !!f.name) f = forms(e.code.join('\n'));
  if (f.text && !f.name) return made('text', r, `the text ${JSON.stringify(r)}`);
  if (f.name && !f.text) return made('name', f.name, `the name ${f.name}`);
  return made('unknown', r, `${r} (Thunder could not tell whether the code writes this as a text or as a name)`);
}
/** Where a rule gives an answer: the line of the first rule that gives it. */
const answerLine = (e, result) => { const it = e.m.item; return [...(it?.rules ?? []), it?.otherwise].find((r) => r && String(r.result) === String(result))?.line ?? null; };
/**
 * Both sides of a changed answer for showing: the readable names when they tell the two apart and are one kind of
 * value, else each value as the code writes it. The values themselves are always given (beforeValue, afterValue).
 */
function answerPair(o, n, old, now, lineOld = answerLine(o, old), lineNew = answerLine(n, now)) {
  const a = typedAnswer(o, old, lineOld), b = typedAnswer(n, now, lineNew);
  // (Readable names drop capitals, quotes, and the marks between words: "next-day" and "next_day" are one name.)
  const plain = a.type === b.type && a.type !== 'unknown' && nameKey(answerWords(old)).replace(/"/g, '') !== nameKey(answerWords(now)).replace(/"/g, '');
  return { before: plain ? answerWords(old) : a.says, after: plain ? answerWords(now) : b.says, beforeValue: { type: a.type, value: a.value }, afterValue: { type: b.type, value: b.value } };
}
const sameAnswer = (p) => p.beforeValue.type === p.afterValue.type && p.beforeValue.value === p.afterValue.value;

/**
 * Two versions that ask the same questions in the same order and give another answer to some: each is said with both
 * values as the code writes them. For rules that could not be drawn as cards (a text answer such as "false" or "on hold").
 * Gives back whether anything was said.
 */
function answerChanges(o, n, items) {
  const a = o.m.item, b = n.m.item;
  if (a?.kind !== 'decision' || b?.kind !== 'decision' || !a.otherwise || !b.otherwise || a.rules.length !== b.rules.length || a.rules.some((r, i) => r.when !== b.rules[i].when)) return false;
  const subject = subjectOf(n), label = n.m.label + (n.m.yesNo ? '?' : ''), from = items.length;
  const lines = (it) => [...it.rules.map((r) => `${r.result} when ${sayCondition(r.when)}`), `${it.otherwise.result} otherwise`];
  [...a.rules, a.otherwise].forEach((r, i) => {
    const r2 = b.rules[i] ?? b.otherwise, pair = answerPair(o, n, r.result, r2.result, r.line, r2.line);
    if (sameAnswer(pair)) return;
    const facts = i < a.rules.length ? sayCondition(r.when) : a.rules.length ? 'no rule before it holds' : null;
    items.push(item('rule-answer', 'meaning', subject, whereOf(n, r2.line), `${label}: ${facts ? `when ${facts}, ` : ''}it now gives ${pair.after} (was ${pair.before}).`,
      { before: lines(a), after: lines(b), counterexample: { facts: facts ?? 'always', ...pair } }));
  });
  return items.length > from;
}

/** Pair two lists by a key, keeping order: [[a, b]] with a or b missing when it has no partner. */
function pairBy(as, bs, key) {
  const left = new Map();
  for (const a of as) { const k = key(a); if (!left.has(k)) left.set(k, []); left.get(k).push(a); }
  const out = [];
  for (const b of bs) { const list = left.get(key(b)); out.push([list?.length ? list.shift() : undefined, b]); }
  for (const list of left.values()) for (const a of list) out.push([a, undefined]);
  return out;
}

// ── Comparing one member with its other version ──────────────────────────────────────────────────────────────

/** A rule's answer for one value of its one number fact, read from its limits. */
const rangeAnswer = (lim, v) => lim.ranges.find((x) => (x.from == null || v >= x.from) && (x.to == null || v <= x.to))?.answer;

function ruleChanges(o, n, r, items) {
  const subject = subjectOf(n);
  const label = n.m.label + (n.m.yesNo ? '?' : '');
  const dO = details(o), dN = details(n);
  const ansLines = (d) => (d.answers || []).map((a) => `${a.answer}${a.when === 'otherwise' ? ' otherwise' : ` when ${a.when}`}`);
  const evidence = { before: ansLines(dO), after: ansLines(dN) };
  if (r.counterexample) {
    const ins = r.inputs ?? o.m.rule.inputs;
    const facts = ins.map((i) => { const v = r.counterexample.values[i.id]; return i.kind === 'yesno' ? (v ? i.yes ?? `${i.label} is yes` : i.no ?? `${i.label} is no`) : `${i.label.replace(/^the /, '')} is ${v}`; }).join(' and ');
    evidence.counterexample = { facts, ...answerPair(o, n, r.counterexample.old, r.counterexample.new), values: r.counterexample.values };
  }
  // Answers that differ only in how the code writes them read alike here: then both lists show them as written.
  const written = (e) => { const it = e.m.item; return it?.kind === 'decision' && it.otherwise ? [...it.rules.map((x) => `${x.result} when ${sayCondition(x.when)}`), `${it.otherwise.result} otherwise`] : null; };
  if (evidence.before.join('\n') === evidence.after.join('\n') && written(o) && written(n)) Object.assign(evidence, { before: written(o), after: written(n) });
  let said = false;
  // Someone who was kept out is now let in: said first, with every such case.
  const wider = accessWidened(n.m.name, o.m.rule, n.m.rule);
  if (wider) {
    const inWords = (values) => wider.inputs.map((i) => { const v = values[i.id]; return i.kind === 'yesno' ? (v ? i.yes ?? `${i.label} is yes` : i.no ?? `${i.label} is no`) : `${i.label.replace(/^the /, '')} is ${v}`; }).join(' and ');
    const cases = wider.cases.map((c) => ({ facts: inWords(c.values), ...answerPair(o, n, c.before, c.after), values: c.values }));
    evidence.counterexample = cases[0]; evidence.newlyAllowed = cases; evidence.reasons = wider.why;
    items.push(item('access-wider', 'risk', subject, whereOf(n), `${label}: may now let more through. ${cases.slice(0, 3).map((c) => `When ${c.facts}, it now gives ${c.after} (was ${c.before}).`).join(' ')}${cases.length > 3 ? ` ${cases.length - 3} more such ${cases.length === 4 ? 'case is' : 'cases are'} in the details.` : ''} It reads as a permission (${wider.why.join(', ')}): check that this is meant.`, evidence));
    return;
  }
  // Limits: the same answers in the same order, with a boundary that moved.
  if (dO.limits && dN.limits && dO.limits.fact === dN.limits.fact) {
    // A whole-number example reads better than an edge value such as 7.01: the first whole number where they differ.
    const all = [...dO.limits.ranges, ...dN.limits.ranges].flatMap((x) => [x.from, x.to]).filter((x) => x != null);
    for (let v = Math.min(...all) - 1; v <= Math.max(...all) + 1; v++) {
      const x = rangeAnswer(dO.limits, v), y = rangeAnswer(dN.limits, v);
      if (x !== y) { evidence.counterexample = { facts: `${dN.limits.fact} is ${v}`, before: x, after: y, values: { [n.m.rule.inputs[0].id]: v } }; break; }
    }
    // Where the left range ends, in words true for every number, not only whole ones: `total >= 50` leaves the
    // fee for "less than 50" (49.99 too), `days <= 7` for "7 or less" (from the model's limitWords).
    const end = (d, i) => {
      const w = d.limitWords?.[i] ?? '';
      const m = w.match(/less than (-?[\d.]+)$/) ?? w.match(/(-?[\d.]+) or less$/) ?? w.match(/ to (-?[\d.]+)$/);
      return m ? { at: m[1], words: /less than/.test(m[0]) ? `less than ${m[1]}` : `${m[1]} or less` } : null;
    };
    const bounds = (lim, d) => lim.ranges.slice(0, -1).map((x, i) => ({ pair: `${x.answer}→${lim.ranges[i + 1].answer}`, at: x.to, end: end(d, i), left: x.answer, right: lim.ranges[i + 1].answer }));
    for (const [a, b] of pairBy(bounds(dO.limits, dO), bounds(dN.limits, dN), (x) => x.pair)) {
      if (a && b && a.at !== b.at) {
        const says = a.end && b.end && a.end.at === b.end.at
          // The same number, now on the other side: `<= 7` became `< 7`.
          ? `${label}: at ${a.end.at} ${dN.limits.fact}, the limit between ${a.left} and ${a.right} changed sides: ${a.left} is now for ${b.end.words} (was ${a.end.words}).`
          : a.end && b.end
          ? `${label}: the limit between ${a.left} and ${a.right} moved from ${a.end.at} to ${b.end.at} ${dN.limits.fact}: ${a.left} is now for ${b.end.words} (was ${a.end.words}).`
          : `${label}: the limit between ${a.left} and ${a.right} moved from ${a.at} to ${b.at} ${dN.limits.fact}: ${a.left} now goes up to ${b.at} (was ${a.at}).`;
        items.push(item('rule-limit', 'meaning', subject, whereOf(n), says, evidence));
        said = true;
      }
    }
  }
  const before = new Set((dO.answers || []).map((a) => a.answer)), after = new Set((dN.answers || []).map((a) => a.answer));
  for (const a of after) if (!before.has(a)) { items.push(item('rule-new-answer', 'meaning', subject, whereOf(n), `${label}: can now answer ${a}.`, evidence)); said = true; }
  for (const a of before) if (!after.has(a)) { items.push(item('rule-removed-answer', 'meaning', subject, whereOf(n), `${label}: no longer answers ${a}.`, evidence)); said = true; }
  // A fact the rule now asks about (or no longer does) is said first: it is why the answers moved.
  const depends = [r.uses?.added?.length ? `now also depends on ${r.uses.added.join(' and ')}` : '', r.uses?.dropped?.length ? `no longer depends on ${r.uses.dropped.join(' and ')}` : ''].filter(Boolean).join(', and ');
  if (!said && r.counterexample) {
    const c = evidence.counterexample;
    items.push(item('rule-answer', 'meaning', subject, whereOf(n), `${label}: ${depends ? `${depends}. When ` : 'when '}${c.facts}, it now gives ${c.after} (was ${c.before}).`, evidence));
  } else if (!said) {
    items.push(item('rule-facts', 'meaning', subject, whereOf(n), `${label}: ${lc(r.reason || 'its answers changed.')}`, evidence));
  }
}

function compareInputs(o, n, items) {
  const subject = subjectOf(n);
  const gi = new Set(o.m.youGive), gn = new Set(n.m.youGive);
  for (const x of n.m.youGive) if (!gi.has(x)) items.push(item('input-added', 'meaning', subject, whereOf(n), `Now also takes ${x}.`));
  for (const x of o.m.youGive) if (!gn.has(x)) items.push(item('input-removed', 'meaning', subject, whereOf(n), `No longer takes ${x}.`));
}

function compareFacets(o, n, items) {
  const subject = subjectOf(n);
  const dO = details(o), dN = details(n);
  const before = items.length;
  if ((o.m.route || '') !== (n.m.route || '')) {
    items.push(item('address', 'risk', subject, whereOf(n), `The address changed: ${o.m.route || 'none'} is now ${n.m.route || 'none'}. Anything calling the old address must change too.`));
  }
  compareInputs(o, n, items);
  // Stops: paired by their error, in order.
  const added = [], removed = [];
  const stopPairs = pairBy(dO.stops || [], dN.stops || [], (s) => s.error);
  for (const [a, b] of stopPairs) { if (!a) added.push(b); if (!b) removed.push(a); }
  // A new check guards everything after it: its question is left out of the other facts' conditions, and said once.
  const guardsNew = new Set(added.map((s) => s.when.at(-1)?.question).filter(Boolean));
  const guardsOld = new Set(removed.map((s) => s.when.at(-1)?.question).filter(Boolean));
  const skipO = guardsOld, skipN = guardsNew;
  for (const s of added) {
    items.push(item('stop-added', 'meaning', subject, whereOf(n, s.line), `Now stops with ${stopName(s)}${whenText(s.when)}.`, { before: null, after: [...whenLines(s.when), `Stop: ${stopName(s)}`] }));
  }
  for (const s of removed) {
    items.push(item('stop-removed', 'risk', subject, whereOf(n), `No longer stops with ${stopName(s)}${whenText(s.when)}. Check that this is no longer needed.`, { before: [...whenLines(s.when), `Stop: ${stopName(s)}`], after: null }));
  }
  for (const [a, b] of stopPairs) {
    if (!a || !b) continue;
    if ((a.message || '') !== (b.message || '')) items.push(item('stop-changed', 'meaning', subject, whereOf(n, b.line), `When it stops with ${b.error}, it now says "${b.message ?? ''}" (was "${a.message ?? ''}").`));
    const wa = whenText(a.when, skipO), wb = whenText(b.when, skipN);
    if (wa !== wb) items.push(item('stop-changed', 'risk', subject, whereOf(n, b.line), `Stops with ${b.error} under different conditions: now${wb || ' always'} (was${wa || ' always'}).`, { before: [...whenLines(a.when), `Stop: ${stopName(a)}`], after: [...whenLines(b.when), `Stop: ${stopName(b)}`] }));
  }
  // What it gives back (rules are compared by their answers instead).
  if (n.m.kind !== 'rule') {
    for (const [a, b] of pairBy(dO.givesBack || [], dN.givesBack || [], (g) => g.text)) {
      if (!a) items.push(item('gives-back-added', 'meaning', subject, whereOf(n, b.line), `Now also ${lc(b.text)}${whenText(b.when, skipN)}.`, { before: null, after: [...whenLines(b.when), b.text] }));
      else if (!b) items.push(item('gives-back-removed', 'meaning', subject, whereOf(n), `No longer ${lc(a.text)}${whenText(a.when, skipO)}.`, { before: [...whenLines(a.when), a.text], after: null }));
      else if (whenText(a.when, skipO) !== whenText(b.when, skipN)) items.push(item('gives-back-changed', 'meaning', subject, whereOf(n, b.line), `${b.text} under different conditions: now${whenText(b.when, skipN) || ' always'} (was${whenText(a.when, skipO) || ' always'}).`));
    }
  }
  // What it changes, saves, sends, or asks of another service.
  const effects = (e, d) => {
    const out = (d.changes || []).map((c) => ({ text: c.text, does: c.does, line: c.line, when: c.when }));
    for (const nd of e.m.flow.nodes) if ((nd.does === 'ask' || nd.does === 'redirect') && nd.kind === 'step' && !out.some((x) => x.text === nd.text)) out.push({ text: nd.text, does: nd.does, line: nd.line ?? null, when: null });
    return out;
  };
  // Reaching outside the program (another service, a payment, an email, stored data) is worth a careful look; adding
  // to a list in memory or writing a log is not.
  const outward = (x) => x.does === 'ask' || x.does === 'redirect' || (x.does === 'send' && !/^Writes a log/.test(x.text))
    || (x.does === 'save' && /^(Writes to the database|Saves|Stores|Records|Deletes|Updates|Creates|Inserts)\b/.test(x.text));
  for (const [a, b] of pairBy(effects(o, dO), effects(n, dN), (x) => x.text)) {
    if (!a) items.push(item('effect-added', outward(b) ? 'risk' : 'meaning', subject, whereOf(n, b.line), `Now also ${lc(b.text)}${b.when ? whenText(b.when, skipN) : ''}.`, { before: null, after: [...whenLines(b.when), b.text] }));
    else if (!b) items.push(item('effect-removed', 'meaning', subject, whereOf(n), `No longer ${lc(a.text)}${a.when ? whenText(a.when, skipO) : ''}.`, { before: [...whenLines(a.when), a.text], after: null }));
    else if (a.when && b.when && whenText(a.when, skipO) !== whenText(b.when, skipN)) items.push(item('effect-changed', 'meaning', subject, whereOf(n, b.line), `${b.text} under different conditions: now${whenText(b.when, skipN) || ' always'} (was${whenText(a.when, skipO) || ' always'}).`));
  }
  // What it relies on.
  const ro = new Set((dO.reliesOn || []).map((r) => r.label)), rn = new Set((dN.reliesOn || []).map((r) => r.label));
  for (const r of rn) if (!ro.has(r)) items.push(item('relies-on', 'meaning', subject, whereOf(n), `Now also relies on ${r}.`));
  for (const r of ro) if (!rn.has(r)) items.push(item('relies-on', 'meaning', subject, whereOf(n), `No longer relies on ${r}.`));
  return items.length - before;
}

const literals = (tokens) => tokens.filter((t) => t.k === 'str' || t.k === 'num').map((t) => t.t);
function valueChanges(o, n) {
  const a = literals(o.tokens), b = literals(n.tokens);
  const onlyA = a.filter((x) => !b.includes(x)), onlyB = b.filter((x) => !a.includes(x));
  if (!onlyA.length && !onlyB.length) return '';
  if (onlyA.length === 1 && onlyB.length === 1) return ` (${onlyA[0]} became ${onlyB[0]})`;
  return ` (values ${onlyA.length ? `${onlyA.slice(0, 4).join(', ')} removed` : ''}${onlyA.length && onlyB.length ? ', ' : ''}${onlyB.length ? `${onlyB.slice(0, 4).join(', ')} added` : ''})`;
}

/**
 * A contract that changed (Rattle): what callers must show, and what they are promised. Fewer promises, or more needs,
 * can break a caller, so those are said first. Returns whether anything was said.
 */
function compareContracts(o, n, items) {
  const before = items.length, subject = subjectOf(n);
  const say = (kind, severity, says, a, b) => items.push(item(kind, severity, subject, whereOf(n, b?.line), says, { before: a ? [contractText(a)] : null, after: b ? [contractText(b)] : null }));
  for (const kind of new Set([...(o.m.contract ?? []), ...(n.m.contract ?? [])].map((c) => c.kind))) {
    const same = (c) => `${c.about ?? ''}|${c.code.replace(/\s+/g, ' ')}`, of = (e) => (e.m.contract ?? []).filter((c) => c.kind === kind);
    const gone = [], added = [];
    for (const [a, b] of pairBy(of(o), of(n), same)) { if (!a) added.push(b); if (!b) gone.push(a); }
    while (gone.length || added.length) {
      const a = gone.shift(), b = added.shift(), words = (c) => `${c.inWords ? '' : '`'}${c.says}${c.inWords ? '' : '`'}`;
      if (kind === 'prove') say('proof-step', 'form', `${a && b ? 'A fact proved on the way changed' : a ? 'A fact is no longer proved on the way' : 'A fact is now proved on the way'}: ${words(b ?? a)}. It never runs.`, a, b);
      else if (kind === 'requires') say('needs-changed', b ? 'risk' : 'meaning', a && b ? `What it needs changed: now ${words(b)} (was ${words(a)}). Every caller must meet the new need.` : b ? `Now also needs: ${words(b)}. Every caller must meet it.` : `No longer needs: ${words(a)}.`, a, b);
      else say('promise-changed', a ? 'risk' : 'meaning', a && b ? `What it claims changed: ${b.lead.toLowerCase()} ${words(b)} (was ${words(a)}). Callers may rely on the old claim.` : a ? `No longer ${a.lead.toLowerCase()}: ${words(a)}. Callers may rely on it.` : `Now also ${b.lead.toLowerCase()}: ${words(b)}.`, a, b);
    }
  }
  return items.length > before;
}

/** Names whose fixed value is not the same for the two versions: [{ name, before, after, file, line, stop }]. */
function movedValues(o, n) {
  const out = [];
  for (const [name, b] of n.values) {
    const a = o.values.get(name);
    if (!a) continue;
    const show = (v) => (v.stop ? null : typeof v.value === 'string' ? `"${v.value}"` : v.value === true ? 'yes' : v.value === false ? 'no' : String(v.value));
    if (show(a) !== show(b) || (a.stop && b.stop && (a.raw ?? '') !== (b.raw ?? ''))) out.push({ name, before: show(a), after: show(b), file: b.file ?? null, line: b.line ?? null, ...(a.stop || b.stop ? { stop: b.stop ?? a.stop } : {}) });
  }
  return out;
}

/** A function whose own code is the same, but a name it uses now stands for another value. */
function compareValues(o, n, moved, items) {
  const subject = subjectOf(n), lead = moved.filter((x) => !x.stop).map((x) => `${x.name} changed from ${x.before} to ${x.after}${x.file ? ` (${x.file}:${x.line})` : ''}`).join(', and ');
  const dependsOn = moved.map((x) => ({ ...x, usedIn: whereOf(n) }));
  const from = items.length, unsure = moved.filter((x) => x.stop);
  if (lead && o.m.rule && n.m.rule && !o.m.rule.partial && !n.m.rule.partial) {
    const r = comparePlainRules(o.m.rule, n.m.rule);
    if (r.same) items.push(item('value-changed', 'form', subject, whereOf(n), `${lead}. The answers are the same: Tested on all ${r.tried} edge cases, run on both versions (not every input).`));
    else { ruleChanges(o, n, r, items); for (const x of items.slice(from)) x.says = `${lead}. ${x.says}`; }
  } else if (lead) {
    items.push(item('value-changed', 'meaning', subject, whereOf(n), `${lead}, and this code uses it: check what it does now.`, { before: moved.map((x) => `${x.name} is ${x.before}`), after: moved.map((x) => `${x.name} is ${x.after}`) }));
  }
  for (const x of unsure) items.push(item('value-changed', 'meaning', subject, whereOf(n), `It uses ${x.name}, which changed, but Thunder could not follow the value: ${x.stop}. Check what this code does now.`));
  for (const x of items.slice(from)) x.evidence = { ...(x.evidence ?? {}), dependsOn };
}

/**
 * An input that callers can name (`refund(amount=100)`) and that is now called something else, or is gone. Says which
 * calls break, or could. Gives back whether anything was said.
 */
function compareInputNames(o, n, items, S, renames, { only = false } = {}) {
  const language = n.m.language;
  if (!S || o.m.language !== language || !callsCanName(language)) return false;
  const method = !!n.m.owner || !!o.m.owner;
  const { lost, moved, any } = lostInputs(o.tokens, n.tokens, language, { method, renames });
  if (!lost.length && !moved.length) return false;
  const subject = subjectOf(n), from = items.length, fn = n.m.name.split('.').at(-1);
  S.needs?.words.add(fn);
  const calls = callsOf(S.index, { name: fn, file: n.m.file }, { language, method });
  const twins = language !== 'python' && S.members.filter((x) => x.m.name === n.m.name).length > 1;
  const at = (c) => `${c.file}:${c.line}`, some = (cs) => cs.slice(0, 5).map(at).join(', ') + (cs.length > 5 ? `, and ${cs.length - 5} more` : '');
  const breaks = language === 'python' ? 'stop with a TypeError' : language === 'php' || language === 'r' || language === 'ruby' ? 'stop with an error' : 'no longer build';
  const marked = (() => { const all = S.sources.get(n.m.file)?.split('\n') ?? []; let l = n.m.lines[0] - 2; const out = []; while (l >= 0 && /^\s*@/.test(all[l])) out.unshift(all[l--].trim()); return out; })();
  for (const x of lost) {
    const named = calls.filter((c) => c.names.includes(x.name)), sure = named.filter((c) => c.sure && !twins && !any || (language !== 'python' && !twins)), maybe = named.filter((c) => !sure.includes(c)), spread = calls.filter((c) => c.spread && !named.includes(c));
    const was = x.now ? `The input ${x.name} is now called ${x.now}` : `The input ${x.name} is gone`;
    const evidence = { callers: [...sure.map((c) => ({ file: c.file, line: c.line, breaks: 'yes' })), ...[...maybe, ...spread].map((c) => ({ file: c.file, line: c.line, breaks: 'maybe' }))], input: { before: x.name, after: x.now } };
    if (sure.length) items.push(item('input-renamed', 'risk', subject, whereOf(n), `${was}. ${some(sure)} still ${sure.length > 1 ? 'call' : 'calls'} it with the input named ${x.name}, so ${sure.length > 1 ? 'those calls' : 'that call'} will ${breaks}.`, evidence));
    if (maybe.length || spread.length) items.push(item('input-renamed', 'risk', subject, whereOf(n), `${was}. ${[maybe.length ? `${some(maybe)} ${maybe.length > 1 ? 'name' : 'names'} ${x.name} in a call to something called ${fn}${any ? ' (which now takes any name, so it may ignore it)' : ', which Thunder could not follow to this function'}` : '', spread.length ? `${some(spread)} ${spread.length > 1 ? 'pass' : 'passes'} inputs with **, whose names Thunder cannot see` : ''].filter(Boolean).join('. ')}. ${named.length + spread.length > 1 ? 'Those calls' : 'That call'} could break: check.`, evidence));
    if (!named.length && !spread.length && !only) {
      items.push(item('input-renamed', 'meaning', subject, whereOf(n), `${was}. A call that names this input (${fn}(${x.name}${language === 'python' || language === 'kotlin' || language === 'scala' || language === 'r' ? '=' : ': '}…)) must change too. ${calls.length ? `None of the ${calls.length} ${calls.length === 1 ? 'call' : 'calls'} found ${calls.length === 1 ? 'does' : 'do'} that` : 'No call was found'} in the files Thunder was given.${marked.length ? ` ${marked[0]} may also use the name.` : ''}`, evidence));
    }
  }
  if (moved.length && !only) items.push(item('input-renamed', 'risk', subject, whereOf(n), `The inputs ${moved.join(' and ')} changed places: a call that gives them in order now gives each one the other's value.`, { callers: calls.map((c) => ({ file: c.file, line: c.line, breaks: 'maybe' })) }));
  return items.length > from;
}

/** The same code apart from the fixed values written in it (texts, numbers, yes and no). */
const VALUE_WORD = /^(?:true|false|True|False)$/;
const onlyValuesDiffer = (a, b) => a.length === b.length && a.exact == null && b.exact == null
  && a.every((x, i) => x.t === b[i].t || ((x.k === 'str' || x.k === 'num' || VALUE_WORD.test(x.t)) && (b[i].k === 'str' || b[i].k === 'num' || VALUE_WORD.test(b[i].t))));

function compareMember(o, n, items, { extracted = false, S = null } = {}) {
  if ((o.m.contract || n.m.contract) && compareContracts(o, n, items) && sameTokens(o.tokens, n.tokens)) return 'changed';
  const subject = subjectOf(n);
  const sameCode = sameTokens(o.tokens, n.tokens);
  const withoutContract = (e) => (e.m.contract ? e.text.slice(1).filter((l) => !e.m.contract.some((c) => l === `  ${contractText(c)}`)).join('\n') : e.sig);
  const sameThunder = withoutContract(o) === withoutContract(n);
  const moved = movedValues(o, n);
  if (moved.length && sameCode) { compareValues(o, n, moved, items); return 'changed'; }
  const renamedOrMoved = [];
  if (o.m.file !== n.m.file) renamedOrMoved.push(`moved from ${o.m.file} to ${n.m.file}`);
  // A route handler is named after its address: a new address is said once, as the address.
  // (Steps moved into a new function are not a rename: the old function is still there and runs the new one.)
  if (!extracted && nameKey(o.m.name) !== nameKey(n.m.name) && (o.m.route ?? '') === (n.m.route ?? '')) renamedOrMoved.push(`renamed from ${o.m.label} to ${n.m.label}`);
  const moveKind = o.m.file !== n.m.file && nameKey(o.m.name) === nameKey(n.m.name) ? 'moved' : 'renamed';
  const formOnly = (why) => items.push(item(renamedOrMoved.length ? moveKind : 'form', 'form', subject, whereOf(n),
    `${renamedOrMoved.length ? `${cap(renamedOrMoved.join(' and '))}. ` : ''}Only the form changed: ${why}`));
  if (sameCode && sameThunder) {
    if (!renamedOrMoved.length && o.code.join('\n') === n.code.join('\n')) return 'unchanged';
    formOnly(renamedOrMoved.length ? 'the code is the same.' : 'spacing, line breaks, or comments; the code is otherwise identical.');
    return 'form';
  }
  const noteMove = () => { if (renamedOrMoved.length) items.push(item(moveKind, 'form', subject, whereOf(n), `${cap(renamedOrMoved.join(' and '))}.`)); };
  // Only local names changed (an input, a value it works out), consistently, and nothing else.
  const renames = localRenames(o.tokens, n.tokens, n.m.language, [o.m.name]);
  if (renames && !extracted && compareInputNames(o, n, items, S, renames)) { if (moved.length) compareValues(o, n, moved, items); return 'changed'; }
  if (!extracted) compareInputNames(o, n, items, S, renames ?? [], { only: true });
  if (renames && !moved.length) {
    const list = renames.filter(([a]) => a !== o.m.name).map(([a, b]) => `${a} is now ${b}`);
    if (!list.length && sameCode) { formOnly('spacing, line breaks, or comments; the code is otherwise identical.'); return 'form'; }
    if (!list.length) { formOnly('the code is the same apart from its name.'); return 'form'; }
    formOnly(`only names it declares itself changed (${list.join(', ')}); the code is otherwise identical.`);
    return 'form';
  }
  if (o.m.kind === 'not-read' || n.m.kind === 'not-read') {
    noteMove();
    items.push(item('not-read', 'risk', subject, whereOf(n), 'Thunder cannot read this yet, and its code changed: check the code itself.', lineChanges(o.code, n.code)));
    return 'changed';
  }
  if (o.m.rule && n.m.rule && !o.m.rule.partial && !n.m.rule.partial) {
    const r = comparePlainRules(o.m.rule, n.m.rule);
    if (r.same) {
      if (o.m.language === n.m.language && headValues(o.tokens) !== headValues(n.tokens)) {
        noteMove();
        items.push(item('hidden', 'meaning', subject, whereOf(n), `Changed, check: the answers are the same, but the values its inputs start with changed${valueChanges(o, n)}.`, lineChanges(o.code, n.code)));
        return 'changed';
      }
      // The same names for the answers, written as another kind of value ("Active" became Status.Active): not the same.
      if (o.m.language === n.m.language && o.m.item && n.m.item && answerForms(o.m.item, o.code.join('\n'), o.m.language) !== answerForms(n.m.item, n.code.join('\n'), n.m.language)) {
        noteMove();
        if (!answerChanges(o, n, items)) items.push(item('hidden', 'meaning', subject, whereOf(n), `Changed, check: the answers read the same, but the code writes them differently: ${answerForms(o.m.item, o.code.join('\n'), o.m.language)} became ${answerForms(n.m.item, n.code.join('\n'), n.m.language)}.`, lineChanges(o.code, n.code)));
        return 'changed';
      }
      // Not "only the form": the code changed and the answers matched where they were tried. That is Tested evidence
      // (docs/evidence-words.md), so it says how many cases, and that other inputs were not tried.
      items.push(item(renamedOrMoved.length ? moveKind : 'form', 'form', subject, whereOf(n),
        `${renamedOrMoved.length ? `${cap(renamedOrMoved.join(' and '))}. ` : ''}The code changed, but the answers are the same: Tested on all ${r.tried} edge cases, run on both versions (not every input).`));
      return 'form';
    }
    noteMove();
    ruleChanges(o, n, r, items);
    return 'changed';
  }
  noteMove();
  const start = items.length;
  // Only answers changed, and nothing else in the code but values: said rule by rule, with nothing left to check by eye.
  const answered = answerChanges(o, n, items);
  compareFacets(o, n, items);
  if (answered && onlyValuesDiffer(o.tokens, n.tokens)) return 'changed';
  const flat = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '');
  const facetEvidence = flat(items.slice(start).map((x) => JSON.stringify(x.evidence ?? '') + x.says).join(' '));
  if (sameThunder) {
    items.push(item('hidden', 'meaning', subject, whereOf(n), `Changed, check: Thunder reads the same, but the code differs in details Thunder's words leave out${valueChanges(o, n)}.`, lineChanges(o.code, n.code)));
    return 'changed';
  }
  const diff = lineChanges(o.text.slice(1), n.text.slice(1));
  const changed = [...diff.before, ...diff.after].filter((l) => l.startsWith('> '))
    .map((l) => l.slice(2).trim().replace(/^- /, '').replace(/^(Ask|Answer): /, ''))
    .filter((l) => !/^(Yes|No|For each|Always, at the end|If anything goes wrong)(:.*)?$/.test(l) && !/^(You give it|You get back|When someone calls):?/.test(l));
  const uncovered = changed.filter((l) => !facetEvidence.includes(flat(l).slice(0, 40)));
  if (uncovered.length || items.length === start) {
    items.push(item('steps', 'meaning', subject, whereOf(n), `${items.length === start ? 'Steps changed' : 'Other steps changed too'}, check the before and after.`, diff));
  }
  return 'changed';
}

function summaryOf(e) {
  const parts = [];
  if (e.m.youGive.length) parts.push(`takes ${e.m.youGive.join(', ')}`);
  if (e.m.youGetBack) parts.push(e.m.youGetBack.includes('stops with') ? `gives back ${e.m.youGetBack}` : `gives back ${e.m.youGetBack}`);
  if (e.m.kind === 'rule') { const d = details(e); if (d.answers?.length) parts.push(`answers ${d.answers.map((a) => a.answer).join(', ')}`); }
  return parts.length ? `: ${parts.join('; ')}` : '';
}

// ── Things (records, choices) ───────────────────────────────────────────────────────────────────────────────

function compareThings(A, B, items) {
  const key = (t) => `${stemKey(t.file)}#${nameKey(t.name)}`;
  let pairs = pairBy(A.model.things, B.model.things, key);
  // A Thing in a moved file: the same name, once on each side.
  const count = (list) => { const c = new Map(); for (const t of list) c.set(nameKey(t.name), (c.get(nameKey(t.name)) || 0) + 1); return c; };
  const lonelyA = pairs.filter(([a, b]) => a && !b).map(([a]) => a), lonelyB = pairs.filter(([a, b]) => b && !a).map(([, b]) => b);
  const ca = count(lonelyA), cb = count(lonelyB);
  for (const a of lonelyA) {
    if (ca.get(nameKey(a.name)) !== 1 || cb.get(nameKey(a.name)) !== 1) continue;
    const b = lonelyB.find((t) => nameKey(t.name) === nameKey(a.name));
    pairs = pairs.filter(([x, y]) => x !== a && y !== b).concat([[a, b]]);
    items.push(item('moved', 'form', b.label, { file: b.file, line: b.lines[0] }, `Moved from ${a.file} to ${b.file}.`));
  }
  for (const [a, b] of pairs) {
    const t = b ?? a;
    const where = { file: t.file, line: t.lines[0] };
    if (!a) { items.push(item('thing', 'meaning', t.label, where, `New ${t.kind === 'choices' ? 'set of choices' : t.kind}: ${t.label}${t.knows.length ? `, which knows ${[...new Set(t.knows.map((k) => k.label))].join(', ')}` : ''}${t.choices.length ? `: one of ${t.choices.join(', ')}` : ''}.`)); continue; }
    if (!b) { items.push(item('thing', 'meaning', t.label, where, `Removed ${t.kind === 'choices' ? 'set of choices' : t.kind}: ${t.label}.`)); continue; }
    const ka = new Map(a.knows.map((k) => [k.label, k])), kb = new Map(b.knows.map((k) => [k.label, k]));
    for (const [l, k] of kb) {
      if (!ka.has(l)) items.push(item('thing', 'meaning', t.label, { file: b.file, line: k.line ?? b.lines[0] }, `${b.label} now also knows ${l}${k.start ? ` (${k.start})` : ''}.`));
      else if ((ka.get(l).start ?? '') !== (k.start ?? '')) items.push(item('thing', 'meaning', t.label, { file: b.file, line: k.line ?? b.lines[0] }, `${b.label}: ${l} is now ${k.start ?? 'not set'} (was ${ka.get(l).start ?? 'not set'}).`));
    }
    for (const x of a.always ?? []) if (!b.always?.includes(x)) items.push(item('promise-changed', 'risk', t.label, where, `${b.label} no longer promises to always keep: ${x}. Code that uses it may rely on that.`));
    for (const x of b.always ?? []) if (!a.always?.includes(x)) items.push(item('promise-changed', 'meaning', t.label, where, `${b.label} now promises to always keep: ${x}.`));
    for (const l of ka.keys()) if (!kb.has(l)) items.push(item('thing', 'meaning', t.label, where, `${b.label} no longer knows ${l}.`));
    for (const c of b.choices) if (!a.choices.includes(c)) items.push(item('thing', 'meaning', t.label, where, `${b.label} can now also be ${c}.`));
    for (const c of a.choices) if (!b.choices.includes(c)) items.push(item('thing', 'meaning', t.label, where, `${b.label} can no longer be ${c}.`));
  }
}

// ── Files Thunder does not read as steps ────────────────────────────────────────────────────────────────────

const INFRA = [/\.tf$/i, /\.tfvars$/i, /\.bicep$/i, /(^|\/)Dockerfile[^/]*$/i, /(^|\/)docker-compose[^/]*\.ya?ml$/i, /(^|\/)compose\.ya?ml$/i,
  /(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/i, /(^|\/)\.gitlab-ci\.ya?ml$/i, /azure-pipelines[^/]*\.ya?ml$/i, /(^|\/)(k8s|kubernetes|helm|charts|deploy|infra|manifests)\/.+\.ya?ml$/i,
  /(^|\/)serverless\.ya?ml$/i, /(^|\/)template\.ya?ml$/i, /\.cfn\.(json|ya?ml)$/i];
const isInfra = (p) => INFRA.some((re) => re.test(p));

/** Code outside every action and rule (settings, imports, top-level values), as tokens: changes there change meaning. */
function outsideTokens(S, path) {
  const src = S.compared.get(path) ?? S.sources.get(path);
  if (src == null) return null;
  const lang = readableLanguage(path);
  const covered = new Set();
  for (const e of S.members) if (e.m.file === path) for (let l = e.m.reviewLines[0]; l <= e.m.reviewLines[1]; l++) covered.add(l);
  const all = src.split('\n');
  const at = all.map((_, i) => i + 1).filter((l) => !covered.has(l));
  const lines = at.map((l) => all[l - 1]);
  return { lines, at, all, tokens: codeTokens(lines.join('\n'), lang) };
}

/**
 * What a whole new or removed file does outside its functions: { line, lines, key }, or null when there is nothing
 * (imports, class headings, brackets, notes, and Things, which are listed on their own).
 */
function topLevelCode(S, path) {
  const o = outsideTokens(S, path);
  if (!o) return null;
  const things = new Set();
  for (const t of S.model.things) if (t.file === path) for (let l = t.lines[0]; l <= t.lines[1]; l++) things.add(l);
  const keep = o.at.map((l, i) => ({ l, text: o.lines[i] })).filter(({ l, text }) => !things.has(l) && !IMPORT_LINE.test(text) && !FRAME_LINE.test(text) && !/^[\s{}()[\],;]*$/.test(text));
  const tokens = codeTokens(keep.map((x) => x.text).join('\n'), readableLanguage(path)).filter((t) => t.k !== 'nl' && t.k !== 'indent' && t.k !== 'dedent');
  if (!tokens.some((t) => t.k !== 'op')) return null;
  return { line: keep.find((x) => x.text.trim() && !/^\s*(#|\/\/|\/\*|\*)/.test(x.text))?.l ?? keep[0].l, lines: keep.map((x) => x.text).filter((t) => t.trim()), key: o.tokens.map((t) => t.t).join(' ') };
}

/** The name of the function a line sits in, from the nearest declaration above it (any common language). */
function enclosingName(lines, line) {
  // A line can only sit inside a declaration indented less than itself; a line at the left edge is in none.
  const indent = (l) => (l ?? '').match(/^[ \t]*/)[0].replace(/\t/g, '    ').length;
  const target = indent(lines[line - 1]);
  if (!target) return null;
  for (let i = line - 2; i >= 0 && i >= line - 400; i--) {
    if (!lines[i].trim() || indent(lines[i]) >= target) continue;
    const m = lines[i].match(/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?|def|func|fn|fun|sub)\s+(?:\([^)]*\)\s*)?([A-Za-z_$][\w$]*)/)
      || lines[i].match(/^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function|\(|[A-Za-z_$][\w$]*\s*=>)/)
      || lines[i].match(/^\s*(?:(?:public|private|protected|internal|static|override|async|final)\s+)+[\w<>\[\],\s]*?\b([A-Za-z_]\w*)\s*\([^;]*$/);
    if (m && !/^(if|for|while|switch|catch|return|else|elif|when|match|new|throw|await|typeof)$/.test(m[1])) return m[1];
  }
  return null;
}

// ── The review ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * What changed in meaning between two versions of some code. `oldFiles` and `newFiles` are [{ path, source }];
 * pass only the files that changed (and, for a moved file, both paths) or whole trees. Returns
 * { schema, summary, items, notRead, unchanged } with items ordered by importance (risk, then meaning, then form).
 */
/** Whether most of `a`'s code tokens (by count) are also in `b`: three out of four or more, ignoring punctuation. */
function mostlyIn(a, b) {
  const words = (ts) => ts.map((t) => t.t).filter((t) => /\w/.test(t));
  const have = new Map();
  for (const t of words(b)) have.set(t, (have.get(t) || 0) + 1);
  const want = words(a);
  if (want.length < 12) return false;
  let hit = 0;
  for (const t of want) { const c = have.get(t) || 0; if (c) { hit++; have.set(t, c - 1); } }
  return hit / want.length >= 0.75;
}

/**
 * Code that did not change, in files that did not change, but that uses a name whose fixed value did: its answers are
 * compared as if it had changed. Only files that mention such a name (or one that stands for it) are read.
 */
function compareUnchangedUsers(A, B, changed, context, needs, items) {
  if (!changed.length) return;
  const names = new Set(changed.map((x) => x.name)), given = new Map((context?.old ?? []).map((f) => [f.path, f.source]));
  const rest = (context?.new ?? []).filter((f) => f && !B.sources.has(f.path) && !A.sources.has(f.path) && given.get(f.path) === f.source && readableLanguage(f.path) && !isInfra(f.path));
  // Names that stand for a changed name: `from limits import LIMIT as MOST`, `MOST = LIMIT * 2`.
  for (let size = -1; size !== names.size;) {
    size = names.size;
    for (const p of [...B.sources.keys(), ...rest.map((f) => f.path)]) {
      const f = B.index.names(p); if (!f) continue;
      for (const [as, i] of f.imports) if (names.has(i.name)) names.add(as);
      for (const [as, v] of f.values) if (v.value.some((t) => t.k === 'id' && names.has(t.t))) names.add(as);
      for (const [as, e] of f.exports) if (names.has(e.name ?? e.local)) names.add(as);
    }
  }
  names.delete('default');
  for (const n of names) needs.words.add(n);
  const uses = rest.filter((f) => f.source.split(/[^\w$]+/).some((w) => names.has(w)));
  if (uses.length) {
    const a = side(uses, context.old.concat([...A.sources].map(([path, source]) => ({ path, source })))), b = side(uses, context.new.concat([...B.sources].map(([path, source]) => ({ path, source }))));
    for (const n of b.members) {
      const o = a.byKey.get(n.key), moved = o ? movedValues(o, n) : [];
      if (moved.length) compareValues(o, n, moved, items);
    }
    for (const p of b.index.missing) needs.files.add(p);
  }
  for (const p of B.index.missing) needs.files.add(p);
}

// What can differ in a function besides its answers: how it is called, where it is, who is let in before it runs.
const NOT_ANSWERS = new Set(['input-renamed', 'input-added', 'input-removed', 'address', 'promise-changed', 'not-read', 'moved', 'renamed', 'effect-added', 'effect-removed', 'effect-changed']);
/** The lines above a function that change how it runs (@admin_only), and its own first line up to its steps. */
function headOf(S, e) {
  const all = S.sources.get(e.m.file)?.split('\n') ?? [], out = []; let l = e.m.lines[0] - 2;
  while (l >= 0 && /^\s*[@[]/.test(all[l])) out.unshift(all[l--].trim());
  let depth = 0; const end = e.m.language === 'python' ? ':' : '{';
  for (const t of e.tokens) { if (depth === 0 && t.t === end) break; if ('([{'.includes(t.t)) depth++; if (')]}'.includes(t.t)) depth--; out.push(t.t); }
  return out.join(' ');
}
/** One line in place of a list of changed steps, when the function is settled to answer the same for every input. */
function writtenDifferently(A, B, o, n, found, sameAnswers) {
  if (!found.length || found.some((x) => NOT_ANSWERS.has(x.kind)) || o.m.file !== n.m.file || o.m.name !== n.m.name || o.m.owner || n.m.owner || o.m.route || n.m.route || headOf(A, o) !== headOf(B, n)) return null;
  const r = sameAnswers(n.m.file, A.sources.get(o.m.file), B.sources.get(n.m.file), n.m.name); if (!r?.same) return null;
  if (found.every((x) => x.severity === 'form')) return true; // (said already)
  return item('form', 'form', subjectOf(n), whereOf(n), `Written differently, with the same answers. Every limit in both versions was looked at on each side (${r.cases} case${r.cases === 1 ? '' : 's'}), and that covers every input of the kinds it declares${r.decimals ? ' (NaN aside)' : ''}.`, lineChanges(o.code, n.code));
}

/** What a changed fixed value outside every function means for the code that uses it, in one sentence each. */
function valueSentences(changed, items) {
  return changed.map((x) => {
    const users = [...new Set(items.filter((i) => i.evidence?.dependsOn?.some((d) => d.file === x.file && d.line === x.line || d.name === x.name)).map((i) => i.subject))];
    const what = x.before == null ? `${x.name} is new: ${x.after}` : x.after == null ? `${x.name} (${x.before}) is gone` : `${x.name} changed from ${x.before} to ${x.after}`;
    return `${what}. ${users.length ? `Used by ${users.slice(0, 6).join(', ')}${users.length > 6 ? `, and ${users.length - 6} more` : ''}: see there.` : 'No action or rule Thunder was given is shown to use it.'}`;
  });
}

/**
 * Review two versions. Thunder Core programs are compared when `core` is given: coreChanges from
 * @skillstech/thunderlang/program (it brings the Core compiler and engine, so this entry stays small without it).
 * `context`: Thunder Core files that did not change but belong to a changed program's project ({ old, new }), so its
 * tests can be run and what uses a change can be found (reviewGit reads them).
 * `kept`: a Map, when the same two lists are reviewed again with more context: their files are then read once.
 */
export function thunderReview(oldFiles, newFiles, { core = null, context = null, claims: checkClaims = null, same: sameAnswers = null, kept = null } = {}) {
  detailsCache = new WeakMap();
  const before = oldFiles || [], after = newFiles || [];
  const A = side(before, context?.old, kept), B = side(after, context?.new, kept);
  // What more files would settle: who uses a name that changed, and files that were looked for and not given.
  const needs = { words: new Set(), files: new Set() }; B.needs = needs;
  const items = [];
  const used = new Set(), pairs = [];
  // 1. Same file and name.
  for (const o of A.members) { const n = B.byKey.get(o.key); if (n && !used.has(n)) { used.add(n); pairs.push([o, n]); o.paired = true; } }
  // 2. The same name, used once on each side (a moved file).
  const unique = (list) => { const c = new Map(); for (const e of list) c.set(`${nameKey(e.m.name)}#${e.m.kind}`, (c.get(`${nameKey(e.m.name)}#${e.m.kind}`) || 0) + 1); return c; };
  const leftA = () => A.members.filter((e) => !e.paired), leftB = () => B.members.filter((e) => !used.has(e));
  {
    const ua = unique(leftA()), ub = unique(leftB());
    for (const o of leftA()) {
      const k = `${nameKey(o.m.name)}#${o.m.kind}`;
      if (ua.get(k) !== 1 || ub.get(k) !== 1) continue;
      const n = leftB().find((e) => `${nameKey(e.m.name)}#${e.m.kind}` === k);
      if (n) { used.add(n); pairs.push([o, n]); o.paired = true; }
    }
  }
  // 3. A route handler whose address changed: the same file and method, and the same code apart from the address.
  const withoutAddress = (e) => e.tokens.map((t) => (t.k === 'str' && e.m.route && t.t.slice(1, -1) === e.m.route.split(' ').slice(1).join(' ') ? '"ADDRESS"' : t.t)).join(' ');
  for (const o of leftA().filter((e) => e.m.route)) {
    const n = leftB().find((e) => e.m.route && e.m.file === o.m.file && e.m.route.split(' ')[0] === o.m.route.split(' ')[0] && withoutAddress(e) === withoutAddress(o));
    if (n) { used.add(n); pairs.push([o, n]); o.paired = true; }
  }
  // 4. By meaning: a renamed function whose code is the same apart from its name, or a rule with the same answers.
  for (const o of leftA()) {
    const n = leftB().find((e) => e.m.kind === o.m.kind && e.m.language === o.m.language && ((e.sig === o.sig && localRenames(o.tokens, e.tokens, e.m.language, [o.m.name]))
      || (o.m.rule && e.m.rule && !o.m.rule.partial && !e.m.rule.partial && comparePlainRules(o.m.rule, e.m.rule).same)));
    if (n) { used.add(n); pairs.push([o, n]); o.paired = true; }
  }
  // 5. Steps moved into a new function: the function now runs a new one in the same file, and most of its old code
  //    is there. Its old steps are compared with the new function (what really changed in them), and the function
  //    itself is said to run it, instead of "no longer gives back …" for every step that only moved.
  const movedInto = new Map();
  for (const [o, n] of pairs) {
    const named = new Set(n.tokens.map((t) => t.t));
    const target = leftB().find((b) => b.m.file === n.m.file && b.m.kind !== 'not-read' && named.has(b.m.name) && b.m.name !== n.m.name && mostlyIn(o.tokens, b.tokens));
    if (target) { used.add(target); movedInto.set(o, target); }
  }
  let unchanged = 0;
  const stillSame = new Set();
  for (const [o, n] of pairs) {
    const from = items.length;
    const settled = () => { const r = sameAnswers && writtenDifferently(A, B, o, n, items.slice(from), sameAnswers); if (r === true) { stillSame.add(n); return; } if (!r) return; items.splice(from, items.length - from, r); stillSame.add(n); };
    const into = movedInto.get(o);
    if (!into) { if (compareMember(o, n, items, { S: B }) === 'unchanged') unchanged++; else settled(); continue; }
    const now = n.text.slice(1).map((l) => l.trim()).filter(Boolean);
    items.push(item('moved-into', 'meaning', subjectOf(n), whereOf(n), `Its steps moved to ${subjectOf(into)}, a new function it now runs; what changed in them is listed under ${subjectOf(into)}.`, { before: null, after: now }));
    // The function itself keeps its own name and callers: what it takes is compared with what it took.
    compareInputs(o, n, items);
    compareMember(o, into, items, { extracted: true });
    settled();
  }
  for (const o of leftA()) items.push(item('removed', 'meaning', subjectOf(o), whereOf(o), `Removed ${KIND_WORD[o.m.kind] ?? 'function'}: ${subjectOf(o)}.`, { before: o.text, after: null }));
  // A function made only to be used by ones that still answer the same changes nothing by being there.
  const namedIn = (name, e) => e.tokens.some((t) => t.t === name), helps = (n) => { const users = B.members.filter((e) => e !== n && namedIn(n.m.name, e)); return n.m.kind !== 'not-read' && !n.m.route && users.length > 0 && users.every((e) => stillSame.has(e) && e.m.file === n.m.file); };
  for (const t of movedInto.values()) if (helps(t)) items.push(item('added', 'form', subjectOf(t), whereOf(t), `New function: ${subjectOf(t)}. It holds steps that were in ${B.members.filter((e) => stillSame.has(e) && namedIn(t.m.name, e)).map(subjectOf).join(', ')}.`, { before: null, after: t.text }));
  for (const n of leftB()) if (helps(n)) items.push(item('added', 'form', subjectOf(n), whereOf(n), `New function: ${subjectOf(n)}. Only ${B.members.filter((e) => e !== n && namedIn(n.m.name, e)).map(subjectOf).join(', ')} uses it, with the same answers as before.`, { before: null, after: n.text }));
  else items.push(item('added', n.m.kind === 'not-read' ? 'risk' : 'meaning', subjectOf(n), whereOf(n),
    n.m.kind === 'not-read' ? "New function that Thunder cannot read yet: check the code itself." : `New ${KIND_WORD[n.m.kind] ?? 'function'}: ${subjectOf(n)}${summaryOf(n)}.`, { before: null, after: n.text }));
  compareThings(A, B, items);
  const changed = changedValues(A.index, B.index, [...new Set([...A.sources.keys(), ...B.sources.keys()])].filter((p) => A.sources.get(p) !== B.sources.get(p)));
  compareUnchangedUsers(A, B, changed, context, needs, items);

  // Thunder Core programs: rule by rule, with both versions run (core-changes.mjs).
  const coreRead = core ? coreReview(core, oldFiles || [], newFiles || [], context, items) : { paths: new Set(), result: null };
  const corePaths = coreRead.paths;

  // Files: code outside every action and rule, files Thunder could not read, and files it does not read.
  const paths = [...new Set([...A.sources.keys(), ...B.sources.keys()])];
  const notRead = [];
  for (const p of paths) {
    const before = A.sources.get(p), after = B.sources.get(p);
    if (before === after) continue;
    if (corePaths.has(p)) continue;
    const lang = !isInfra(p) && readableLanguage(p);
    if (!lang) {
      if (isInfra(p)) items.push(item('infrastructure', 'risk', p, { file: p, line: 1 }, `${before == null ? 'New' : after == null ? 'Removed' : 'Changed'} infrastructure or pipeline file. Thunder does not read these in this version, so check it yourself.`, before != null && after != null ? lineChanges(before.split('\n'), after.split('\n')) : null));
      else notRead.push({ path: p, status: before == null ? 'added' : after == null ? 'removed' : 'changed' });
      continue;
    }
    const why = B.model.unknowns.find((u) => u.file === p && /^Could not read this file/.test(u.why));
    if (why) { items.push(item('unreadable', 'risk', p, { file: p, line: 1 }, `Thunder could not read this file, so its changes are not described here: check it yourself. (${why.why})`)); continue; }
    if (before == null || after == null) {
      // A whole new or removed file: its members and Things are listed; what it does outside them is said here.
      const code = topLevelCode(before == null ? B : A, p);
      const other = before == null ? A : B;
      // A moved file with the same code outside its functions is not new code.
      const moved = code && [...other.sources.keys()].some((q) => q !== p && !(before == null ? B : A).sources.has(q) && topLevelCode(other, q)?.key === code.key);
      if (code && !moved) items.push(item('outside', 'meaning', p, { file: p, line: code.line }, `${before == null ? 'New' : 'Removed'} code outside any function, which runs when this file is used: check it.`,
        before == null ? { before: null, after: code.lines } : { before: code.lines, after: null }));
      continue;
    }
    if (readableLanguage(p) === 'rattle') {
      const d = (src) => rattleParts(src).crate.dialect === 'Rust', was = d(before), now = d(after);
      if (was !== now) items.push(item('promise-changed', 'risk', p, { file: p, line: 1 }, now ? 'The whole file now uses the Rust dialect: arithmetic that does not fit stops the program when it runs, instead of having to be proved impossible first.' : 'The whole file no longer uses the Rust dialect: arithmetic must now be proved to fit before it builds, instead of stopping the program when it runs.'));
    }
    const oa = outsideTokens(A, p), ob = outsideTokens(B, p);
    if (oa && ob && !sameTokens(oa.tokens, ob.tokens)) {
      const diff = lineChanges(oa.lines, ob.lines);
      // Where: the first changed line in the new file, and the function it sits in when the code names one.
      let k = 0;
      while (k < oa.lines.length && k < ob.lines.length && oa.lines[k] === ob.lines[k]) k++;
      const line = ob.at[Math.min(k, ob.at.length - 1)] ?? 1;
      const near = enclosingName(ob.all, line);
      const changedLines = [...diff.before, ...diff.after].filter((l) => l.startsWith('> ') && l.slice(2).trim());
      const here = changed.filter((x) => x.file === p), named = (l) => here.some((x) => new RegExp(`(^|[^\\w$])${x.name.replace(/\$/g, '\\$')}([^\\w$]|$)`).test(l));
      if (here.length && changedLines.every((l) => named(l.slice(2)))) {
        // A new fixed value that only names what was written out before, in functions that still answer the same.
        const users = (x) => B.members.filter((e) => e.m.file === p && e.tokens.some((t) => t.t === x.name)), kept = here.every((x) => x.before == null && users(x).length && users(x).every((e) => stillSame.has(e)));
        if (kept) items.push(item('outside', 'form', p, { file: p, line: here[0].line ?? line }, here.map((x) => `${x.name} is new: ${x.after}. Used by ${users(x).map(subjectOf).join(', ')}, with the same answers as before.`).join(' '), diff));
        else items.push(item('outside', 'meaning', p, { file: p, line: here[0].line ?? line }, valueSentences(here, items).join(' '), diff));
      } else if (changedLines.length && changedLines.every((l) => IMPORT_LINE.test(l.slice(2)) || /^[\s{}()[\],;]*$/.test(l.slice(2)) || /^\s*[\w$]+,?\s*$/.test(l.slice(2)))) {
        items.push(item('outside', 'meaning', p, { file: p, line }, 'What this file uses from other files changed (its imports): check the before and after.', diff));
      } else {
        items.push(item('outside', 'meaning', p, { file: p, line }, `Changed in code Thunder did not read as an action or rule${near ? ` (in or near ${near})` : ' (outside any function)'}, which can change what the code does: check the before and after.`, diff));
      }
    }
  }

  // A moved file: one line, not one per function.
  const moved = items.filter((x) => x.kind === 'moved' && x.severity === 'form' && /Only the form changed/.test(x.says));
  const groups = new Map();
  for (const x of moved) { const k = x.says.match(/moved from (\S+) to (\S+?)\. /i)?.slice(1).join('→'); if (k) { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); } }
  for (const [k, list] of groups) {
    if (list.length < 2) continue;
    const [from, to] = k.split('→');
    for (const x of list) items.splice(items.indexOf(x), 1);
    items.push(item('moved', 'form', to, { file: to, line: 1 }, `Moved from ${from} to ${to}. Only the form changed: ${list.length} actions, rules, or functions have the same code.`));
  }

  // The same sentence about several functions (a renamed input passed everywhere): one item that names them all.
  const same = new Map();
  for (const x of [...items]) {
    if (x.severity === 'form' || x.kind === 'outside' || x.kind === 'hidden' || x.kind === 'steps' || x.kind === 'not-read') continue;
    const k = `${x.severity}|${x.kind}|${x.says}`;
    if (!same.has(k)) { same.set(k, x); continue; }
    (same.get(k).also ||= []).push({ subject: x.subject, where: x.where });
    items.splice(items.indexOf(x), 1);
  }
  // "Changed, check" and "cannot read" in many functions: one item each, naming the functions.
  for (const kind of ['hidden', 'not-read']) {
    const list = items.filter((x) => x.kind === kind);
    if (list.length < 4) continue;
    const [first, ...rest] = list;
    first.also = rest.map((x) => ({ subject: x.subject, where: x.where, ...(x.evidence ? { evidence: x.evidence } : {}) }));
    for (const x of rest) items.splice(items.indexOf(x), 1);
  }
  for (const x of items) if (x.also) x.subject = `${x.subject} and ${x.also.length} more`;

  // What the team says must always be true of a rule (claims files), checked on both sides of the change.
  const all = (files, around) => [...(around ?? []), ...files], oldAll = all(before, context?.old), newAll = all(after, context?.new);
  // (`checkClaims` is reviewClaims of review-claims.mjs, given by the caller: it brings the Thunder engine with it.)
  const there = [...oldAll, ...newAll].some((f) => /\.claims\.json$/i.test(f.path));
  // (Thunder programs with Needs or Promise lines have claims too.)
  const inline = [...oldAll, ...newAll].some((f) => /^[ \t]*(?:Needs|Promise|needs|promise)\b/m.test(f.source ?? '') && isCoreProgram(f.path, f.source));
  const claimed = (there || inline) && checkClaims ? checkClaims(oldAll, newAll, new Set([...paths.filter((p) => A.sources.get(p) !== B.sources.get(p)), ...items.map((x) => x.where.file)]), item) : null;
  if (claimed) {
    // A broken claim says it exactly, with its examples: the guess that a permission let more through is not repeated.
    const broken = new Set(claimed.claims.filter((c) => c.evidenceLevel === 'violated').map((c) => `${c.rule.file}#${nameKey(c.rule.name)}`));
    for (const x of items.filter((y) => y.kind === 'access-wider' && broken.has(`${y.where.file}#${nameKey(y.subject)}`))) items.splice(items.indexOf(x), 1);
    items.push(...claimed.items);
  }

  items.sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)
    || byText(String(a.where.file), String(b.where.file)) || (a.where.line ?? 0) - (b.where.line ?? 0));
  const count = (s) => items.filter((x) => x.severity === s).length;
  const summary = { meaning: count('meaning'), risk: count('risk'), form: count('form'), unchanged, files: paths.filter((p) => A.sources.get(p) !== B.sources.get(p)).length };
  const onlyNotRead = !items.length && summary.files && notRead.length === summary.files;
  const out = { schema: REVIEW_SCHEMA, summary, says: `${onlyNotRead ? 'Only files Thunder does not read changed.' : summaryLine(summary)}${claimed?.blocked ? ' Blocked by a claim.' : ''}`, items, notRead, ...(there && !checkClaims ? { limits: ['a claims file is here, and nothing was given to check it with (the `claims` option of thunderReview).'] } : {}), ...(claimed ? { claims: claimed.claims, blocked: claimed.blocked } : {}) };
  // The Thunder Core comparison itself (thunder-core-changes-v1), for callers that go on with it (review --services).
  Object.defineProperty(out, 'needs', { value: { words: [...needs.words].sort(), files: [...needs.files].sort() }, enumerable: false }); // (for a caller that can give more files)
  if (coreRead.result) Object.defineProperty(out, 'core', { value: coreRead.result, enumerable: false });
  return out;
}

// The review kind for a Thunder Core change, so it sorts with the changes like it in other languages.
function coreKind(c) {
  if (c.change === 'not-compiled') return 'unreadable';
  if (c.kind === 'test' && c.severity === 'risk' && c.change !== 'removed') return 'test-fails';
  if (c.kind === 'endpoint' && c.change === 'renamed' && c.severity === 'risk') return 'address';
  if (c.change === 'added' || c.change === 'removed' || c.change === 'renamed') return c.kind === 'never' && c.change === 'removed' ? 'stop-removed' : c.change;
  if (c.kind === 'keep') return 'rule-limit';
  if (c.kind === 'function' && c.behaviour?.changed) return 'rule-answer';
  if (c.kind === 'never') return 'stop-changed';
  if (c.kind === 'record' || c.kind === 'store') return 'thing';
  if (c.kind === 'main') return 'outside';
  return 'steps';
}
const CORE_SUBJECT = { __proto__: null, keep: (c) => `${c.subject} (kept value)`, main: (c) => c.subject };

/** Thunder Core changes as review items. Gives the paths it read, so they are not listed as "not read". */
function coreReview(coreChanges, oldFiles, newFiles, context, items) {
  const core = (fs) => fs.filter((f) => f && isCoreProgram(f.path, f.source));
  const merge = (changed, extra) => { const have = new Set(changed.map((f) => f.path)); return [...changed, ...core(extra ?? []).filter((f) => !have.has(f.path))]; };
  const oldCore = core(oldFiles), newCore = core(newFiles);
  if (!oldCore.length && !newCore.length) return { paths: new Set(), result: null };
  const r = coreChanges(merge(oldCore, context?.old), merge(newCore, context?.new));
  for (const c of r.changes) {
    const look = (c.affects ?? []).slice(0, 6).map((x) => `${x.subject} (\`${x.file}:${x.line}\`${x.test ? `, ${x.test === 'fails' ? '**fails now**' : 'passes'}` : ''})`);
    const more = (c.affects?.length ?? 0) > 6 ? `, and ${c.affects.length - 6} more` : '';
    const says = look.length ? `${c.says} Look again at: ${look.join(', ')}${more}.` : c.says;
    const evidence = c.before || c.after ? { before: c.before, after: c.after } : null;
    items.push(item(coreKind(c), c.severity, (CORE_SUBJECT[c.kind] ?? ((x) => x.subject))(c), { file: c.file, line: c.line }, says, evidence));
  }
  return { paths: new Set([...oldCore, ...newCore].map((f) => f.path)), result: r };
}

/**
 * Add other services to a review (thunder review --services): each Thunder Trace finding with callers in another
 * repository becomes an item that names them, with what changes in the answers when Thunder Core said so. Mutates
 * and gives back the review, with its summary counted again.
 */
export function addServiceCallers(review, impact) {
  for (const f of impact.findings) {
    if (!f.dependents?.length) continue;
    const who = f.dependents.slice(0, 6).map((d) => `${d.repo}: ${d.label} (\`${d.cite}\`)`).join(', ') + (f.dependents.length > 6 ? `, and ${f.dependents.length - 6} more` : '');
    const what = (f.behaviour ?? []).map((x) => x.says).join(' ');
    review.items.push(item('callers', f.risk === 'high' ? 'risk' : 'meaning', f.at.label, { file: f.at.file, line: f.at.line },
      `${cap(f.says)}. Called from: ${who}.${what ? ` What changes: ${what}` : ''}`));
  }
  review.items.sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)
    || byText(String(a.where.file), String(b.where.file)) || (a.where.line ?? 0) - (b.where.line ?? 0));
  for (const s of ['meaning', 'risk', 'form']) review.summary[s] = review.items.filter((x) => x.severity === s).length;
  review.says = `${summaryLine(review.summary)}${review.blocked ? ' Blocked by a claim.' : ''}`; // (the same decision as before the callers were added)
  return review;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
function summaryLine(s) {
  if (!s.meaning && !s.risk && !s.form) return s.files ? 'No change in the code Thunder reads, apart from comments or spacing outside its actions and rules.' : 'Nothing changed.';
  return `${plural(s.meaning, 'change', 'changes')} in meaning, ${plural(s.risk, 'risk', 'risks')}, ${s.form} form-only.`;
}

// ── Markdown, for a pull request comment ─────────────────────────────────────────────────────────────────────

const fence = (lines) => ['```', ...lines.map((l) => l.replace(/```/g, "'''")), '```'];
function evidenceBlock(ev) {
  if (!ev) return [];
  const out = [];
  if (ev.counterexample) out.push(`Tried both: when ${ev.counterexample.facts}, before: **${ev.counterexample.before}**, after: **${ev.counterexample.after}**.`, '');
  if (ev.before?.length) out.push('Before:', ...fence(ev.before));
  if (ev.after?.length) out.push('After:', ...fence(ev.after));
  return out.length ? ['<details><summary>Before and after</summary>', '', ...out, '', '</details>'] : [];
}

/** The review as Markdown for a pull request comment, starting with REVIEW_MARKER so a bot can find and update it. */
export function renderReview(r, { title = 'Thunder review', maxChars = 60000, footer = '' } = {}) {
  const out = [REVIEW_MARKER, `### ${title}`, '', `**${r.says}**`, ''];
  out.push('Read from the code by the Thunder compiler, with no AI. "Only the form changed" is said only when it is shown: the code is identical apart from spacing, comments, or names it declares itself. A rule whose code changed but whose answers match on every edge case tried is listed here too, marked Tested: other inputs were not tried.', '');
  const alsoIn = (x) => (x.also?.length ? [`  <details><summary>Also in ${x.also.length} more</summary>`, '', ...x.also.slice(0, 50).map((a) => `  - **${a.subject}** · \`${a.where.file}:${a.where.line}\``), ...(x.also.length > 50 ? [`  - and ${x.also.length - 50} more`] : []), '', '  </details>'] : []);
  const line = (x) => [`- **${x.subject}** · \`${x.where.file}:${x.where.line}\`: ${x.says}`, ...evidenceBlock(x.evidence).map((l) => (l ? `  ${l}` : '')), ...alsoIn(x)];
  const section = (sev, head) => {
    const list = r.items.filter((x) => x.severity === sev);
    if (!list.length) return;
    if (sev === 'form') { out.push(`<details><summary>${head} (${list.length})</summary>`, '', ...list.map((x) => `- **${x.subject}** · \`${x.where.file}:${x.where.line}\`: ${x.says}`), '', '</details>', ''); return; }
    out.push(`#### ${head}`, '');
    for (const x of list) out.push(...line(x));
    out.push('');
  };
  section('risk', 'Needs a careful look');
  section('meaning', 'Changes in meaning');
  section('form', 'Only the form changed, or the same answers where tested');
  if (r.notRead.length) out.push(`Also changed, not read by Thunder: ${r.notRead.slice(0, 20).map((f) => `\`${f.path}\``).join(', ')}${r.notRead.length > 20 ? `, and ${r.notRead.length - 20} more` : ''}.`, '');
  for (const l of r.limits ?? []) out.push(`Not everything was looked at: ${l}`, '');
  if (footer) out.push(footer, '');
  let text = out.join('\n');
  if (text.length > maxChars) text = `${text.slice(0, maxChars - 200)}\n\n…cut short to fit. Run \`thunder review\` locally to see every change.\n`;
  return text;
}
