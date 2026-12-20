// Case check for a decision: try every case that can make a difference, then say, with a real example, where two rules
// both match with different results (first match wins, so the later one is hidden there), which rule can never apply,
// and which case no rule covers when there is no default. Pure (no Node deps): browser-safe.
//
// Why a finite set of cases is enough: when every condition compares an input with a fixed value (x > 100,
// status == active, approved, region in [EU, UK]), the answer can only change at those values. So for each input we
// try each value named in a rule, a value on each side of it, a value between each pair, and "something else" for
// names. That covers every region of every input, so "this rule never applies" is a real claim. A condition that does
// arithmetic or compares two inputs breaks that argument: then overlaps and gaps are still real (each comes with a
// case that shows it), but a rule that never applies may go unreported, and the result says so.
//
// Every example is run again through the decision runtime (runtime.mjs) before it is reported.

import { parseExpr, compileExpr, asNum } from './expr.mjs';
import { inferInputTypes, readGiven } from './target-types.mjs';
import { evaluateDecision } from './runtime.mjs';
import { nameWords, titleWords, exprToCondition } from './mission-sentences.mjs';

export const MAX_CASES = 20000;
// Cases times rules with a condition: about 100 ms at most. The editor's language server checks on every keystroke.
export const MAX_WORK = 400000;
const OTHER = '\u0000something else';
// A result that stops the action: Deny, Rejected, RefuseUnverified, Throttle, NotEligible, Halt ...
const isRefusal = (r) => {
  const w = String(r ?? '').replace(/[^A-Za-z]/g, '');
  return /^(den|block|refus|reject|forbid|halt|stop|throttl|quarantin|drop|escalat|review|needsreview|fail)/i.test(w) || /^(No|Not)([A-Z]|$)/.test(w) || /^(no|not)$/i.test(w);
};
const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
// A value the rules name, as a number to try around: a number, or a text that is that number as written ("100").
// "1.10" and "1e2" are texts to try as they are: the runtime (expr.mjs) does not compare two texts as numbers.
const numLike = (v) => (typeof v === 'number' || String(asNum(v)) === v ? asNum(v) : null);
const decimals = (n) => { const m = String(n).match(/\.(\d+)$/); return m ? m[1].length : 0; };
const tidy = (n, scale) => Number(n.toFixed(Math.min(scale, 20)));

// ── 1. What each input is compared with ──────────────────────────────────────────────────────────────────────────

function readConditions(dec) {
  const declared = new Set((dec.inputs || []).map(String));
  const vars = new Map(); // path -> { bools, nums: Set, names: Set }
  const used = []; // per rule: the inputs it reads
  const pairs = []; // two inputs put in order by one condition: [path, path]
  let partial = null; // the first rule whose condition is not "an input compared with a fixed value"
  const entry = (path) => { if (!vars.has(path)) vars.set(path, { bools: false, nums: new Set(), names: new Set() }); return vars.get(path); };
  // A fixed value: a literal, a negative number, or a bare name that is not a declared input (an enum value such as
  // "active"; the runtime reads an unknown name as its own text).
  const constant = (n) => {
    if (n.k === 'lit') return { v: n.v };
    if (n.k === 'neg' && n.a.k === 'lit' && typeof n.a.v === 'number') return { v: -n.a.v };
    if (n.k === 'ref' && !declared.has(n.path)) return { v: n.path };
    return null;
  };
  const add = (path, c, ordering) => {
    const e = entry(path);
    if (typeof c.v === 'boolean') e.bools = true;
    else if (numLike(c.v) !== null) e.nums.add(numLike(c.v));
    else if (ordering) return false; // "x > b" orders names: no fixed set of regions
    else e.names.add(String(c.v));
    return true;
  };
  for (const rule of dec.rules || []) {
    const seen = new Set();
    used.push(seen);
    if (!rule.when) continue;
    let tree;
    try { tree = parseExpr(rule.when); } catch { return { unreadable: rule.name ?? rule.when }; }
    const mark = (why) => { if (!partial) partial = { rule: rule.name, why }; };
    const walk = (n) => {
      if (n.k === 'or' || n.k === 'and') { walk(n.a); walk(n.b); return; }
      if (n.k === 'not') { walk(n.a); return; }
      if (n.k === 'ref') { entry(n.path).bools = true; seen.add(n.path); return; }
      if (n.k === 'lit' && typeof n.v === 'boolean') return;
      if (n.k === 'in') {
        if (n.a.k !== 'ref') { mark(n.a.k === 'arith' ? 'does arithmetic' : 'checks something that is not an input'); return; }
        for (const item of n.list) {
          const c = constant(item);
          if (!c) { mark(item.k === 'ref' ? 'compares two inputs' : 'compares with something that is not a fixed value'); return; }
          add(n.a.path, c, false);
        }
        seen.add(n.a.path); return;
      }
      if (n.k === 'cmp') {
        let [x, y] = [n.a, n.b];
        if (x.k !== 'ref' && y.k === 'ref' && constant(x) && declared.has(y.path)) [x, y] = [y, x]; // "100 < amount"
        if (x.k === 'ref' && y.k === 'ref' && declared.has(y.path)) {
          mark('compares two inputs');
          if (!['==', '!='].includes(n.op)) { pairs.push([x.path, y.path]); seen.add(x.path); seen.add(y.path); }
          return;
        }
        const c = x.k === 'ref' ? constant(y) : null;
        if (!c) { mark([x.k, y.k].includes('arith') ? 'does arithmetic' : 'compares with something that is not a fixed value'); return; }
        if (!add(x.path, c, !['==', '!='].includes(n.op))) { mark('puts names in order'); return; }
        seen.add(x.path); return;
      }
      mark(n.k === 'arith' ? 'does arithmetic' : 'uses a value that is not yes or no');
    };
    walk(tree);
  }
  return { vars, used, partial, pairs };
}

/**
 * The same inputs, with numbers to try for two that a rule puts in order (spend is at least budget): the numbers
 * either is compared with elsewhere, or 1 (candidates adds one more and one less). Not every case, so the decision
 * still counts as partly tried, but a case found this way is a real one.
 */
function withPairs(vars, pairs) {
  const out = new Map([...vars].map(([p, e]) => [p, { ...e, nums: new Set(e.nums) }]));
  for (const pair of pairs) {
    const es = pair.map((p) => { if (!out.has(p)) out.set(p, { bools: false, nums: new Set(), names: new Set() }); return out.get(p); });
    const nums = new Set([...es[0].nums, ...es[1].nums]);
    for (const e of es) for (const n of nums.size ? nums : [1]) e.nums.add(n);
  }
  return out;
}

// ── 2. The values worth trying for each input ────────────────────────────────────────────────────────────────────

function candidates(e) {
  const out = [];
  const push = (x) => { if (!out.some((y) => y === x)) out.push(x); };
  const ns = [...e.nums].sort((a, b) => a - b);
  for (const n of ns) push(n); // the values the rules name read best as examples, so they come first
  for (const n of ns) push(tidy(n + 1, decimals(n)));
  for (const n of ns) push(tidy(n - 1, decimals(n)));
  for (let i = 0; i + 1 < ns.length; i++) push(tidy((ns[i] + ns[i + 1]) / 2, Math.max(decimals(ns[i]), decimals(ns[i + 1])) + 1));
  for (const s of e.names) push(s);
  if (e.names.size) push(OTHER);
  if (e.bools || out.length === 0) { push(true); push(false); }
  return out;
}

// ── 3. Try every case ─────────────────────────────────────────────────────────────────────────────────────────────

const setPath = (obj, path, value) => {
  const parts = path.split('.');
  let cur = obj;
  for (const p of parts.slice(0, -1)) { if (cur[p] == null || typeof cur[p] !== 'object') cur[p] = {}; cur = cur[p]; }
  cur[parts.at(-1)] = value;
};
const show = (x) => (x === OTHER ? 'something no rule names' : typeof x === 'string' ? x : String(x));

/**
 * Try every case that can change a decision's answer.
 * @param {object} dec a decision from parseIntent
 * @param {{ tests?: Array<{given?: object, expect?: unknown, name?: string}>, words?: boolean }} [opts] the decision's test
 *   cases (an overlap a test already pins is on purpose, so it is a note, not a warning), and whether the mission was
 *   written in sentences (then findings quote it in the author's words: "key seen is true", not "keySeen is true")
 * @returns {{ decision: string, tried: number, complete: boolean, skipped?: string, findings: Array<{code: string, message: string, rule?: string, rules?: string[], example?: object}> }}
 */
export function findDecisionCases(dec, { tests = [], words = false } = {}) {
  const rules = dec.rules || [];
  // In the author's words when the mission was written in sentences: "invoice for key", "key seen is true".
  const D = words ? titleWords(dec.name).replace(/^./, (c) => c.toLowerCase()) : dec.name;
  const say = (p) => (words ? nameWords(p) : p);
  const cond = (w) => (words ? exprToCondition(w, dec.inputs || []) : w);
  const describeHere = (point, paths) => paths.map((p) => `${say(p)} is ${show(point[p])}`).join(' and ') || 'any input';
  const base = { decision: dec.name, tried: 0, complete: false, findings: [] };
  if (!rules.some((r) => r.when)) return { ...base, skipped: 'no conditions' };
  const read = readConditions(dec);
  if ('unreadable' in read) return { ...base, skipped: `rule "${read.unreadable}" is not a condition Thunder can run` };
  const { used, partial } = read;
  const conditioned = rules.filter((r) => r.when).length;
  const plan = (vars) => {
    const paths = [...vars.keys()], lists = paths.map((p) => candidates(vars.get(p)));
    return { paths, lists, total: lists.reduce((n, l) => n * l.length, 1) };
  };
  // (Numbers for two inputs compared with each other, unless that makes more cases than Thunder tries.)
  const more = read.pairs.length ? plan(withPairs(read.vars, read.pairs)) : null;
  const { paths, lists, total } = more && more.total <= MAX_CASES && more.total * conditioned <= MAX_WORK ? more : plan(read.vars);
  if (total > MAX_CASES) {
    return { ...base, skipped: 'too many cases', findings: [{ code: 'IL-DEC-008', message: `Decision "${D}": not every case was tried (${total} cases, the limit is ${MAX_CASES}). Splitting it into smaller decisions lets Thunder check each one.` }] };
  }
  if (total * conditioned > MAX_WORK) {
    return { ...base, skipped: 'too many cases', findings: [{ code: 'IL-DEC-008', message: `Decision "${D}": not every case was tried (${total} cases for ${conditioned} rules is more than Thunder tries at once). Splitting it into smaller decisions lets Thunder check each one.` }] };
  }
  // The runtime's own rule semantics (runtime.mjs evaluateDecision): a rule with no condition never matches, and a
  // condition that throws does not match. Each condition is compiled once.
  const preds = rules.map((r) => {
    if (!r.when) return () => false;
    const f = compileExpr(r.when);
    return (inputs) => { try { return !!f(inputs); } catch { return false; } };
  });

  const sameAsEarlier = rules.map((r, j) => rules.slice(0, j).some((q) => q.when && r.when && norm(q.when) === norm(r.when)));
  const reached = rules.map(() => false);
  const matchedAnywhere = rules.map(() => false);
  const overlaps = new Map(); // "i,j" -> example
  let gap = null;
  const idx = paths.map(() => 0);
  for (let n = 0; n < total; n++) {
    const point = {}; const inputs = {};
    paths.forEach((p, k) => { point[p] = lists[k][idx[k]]; setPath(inputs, p, point[p]); });
    const hits = preds.map((f) => f(inputs));
    hits.forEach((h, j) => { if (h) matchedAnywhere[j] = true; });
    const first = hits.indexOf(true);
    if (first === -1) { if (dec.default == null && !gap) gap = point; }
    else {
      reached[first] = true;
      for (let j = first + 1; j < rules.length; j++) {
        if (!hits[j] || sameAsEarlier[j] || norm(rules[j].result) === norm(rules[first].result)) continue;
        const key = `${first},${j}`;
        if (!overlaps.has(key)) overlaps.set(key, point);
      }
    }
    for (let k = paths.length - 1; k >= 0; k--) { if (++idx[k] < lists[k].length) break; idx[k] = 0; }
  }

  const findings = [];
  const complete = !partial;
  // The examples take part in what type each input has, in the runtime as in the code made from the decision.
  const ast = { tests: [{ name: dec.name, cases: tests }] };
  const types = inferInputTypes(ast, dec);
  const relevant = (...js) => paths.filter((p) => js.some((j) => used[j].has(p)));
  const confirm = (point, expected) => {
    const inputs = {}; for (const p of paths) setPath(inputs, p, point[p]);
    const r = evaluateDecision(dec, inputs, { ast });
    return expected === undefined ? r.undecided : r.matched === expected;
  };
  // Rules that refuse are often listed first on purpose (check what stops the action, then allow the rest), so most
  // overlaps are rule order doing its job: one quiet note per decision. The risky overlap is the other way round, a
  // rule that lets something through winning over a later rule that would refuse it: that one is a warning.
  const ordered = [];
  for (const [key, point] of overlaps) {
    const [i, j] = key.split(',').map(Number);
    if (complete && !reached[j]) continue; // reported below as a rule that never applies
    if (!confirm(point, rules[i].name)) continue;
    const a = rules[i]; const b = rules[j];
    const when = describeHere(point, relevant(i, j));
    // A test that gives a case both rules match and expects the first rule's answer says the order is on purpose.
    const pinnedBy = tests.find((c) => {
      if (c.expect === undefined || norm(c.expect) !== norm(a.result)) return false;
      const inputs = {}; for (const [k, val] of Object.entries(c.given || {})) setPath(inputs, k, readGiven(types[k], val));
      return preds[i](inputs) && preds[j](inputs);
    });
    if (isRefusal(b.result) && !isRefusal(a.result) && !pinnedBy) {
      findings.push({
        code: 'IL-DEC-005', rules: [a.name, b.name], example: pick(point, relevant(i, j)),
        message: `Decision "${D}": rule "${a.name}" lets through a case that rule "${b.name}" would refuse. When ${when}, the answer is ${a.result}, not ${b.result}, because "${a.name}" comes first. If that is not on purpose, move "${b.name}" above it.`,
      });
    } else ordered.push({ a, b, when, point: pick(point, relevant(i, j)), pinnedBy });
  }
  if (ordered.length) {
    const { a, b, when, point, pinnedBy } = ordered.find((o) => o.pinnedBy) ?? ordered[0];
    findings.push({
      code: 'IL-DEC-009', rules: [a.name, b.name], example: point,
      message: `Decision "${D}": rule order decides ${ordered.length === 1 ? 'one overlap' : `${ordered.length} overlaps`}. For example, when ${when}, rules "${a.name}" and "${b.name}" both match and "${a.name}" comes first, so the answer is ${a.result}, not ${b.result}.${pinnedBy ? ` Test "${pinnedBy.name}" says this is on purpose.` : ''}`,
    });
  }
  if (complete) {
    rules.forEach((r, j) => {
      if (!r.when || reached[j] || sameAsEarlier[j]) return;
      findings.push({
        code: 'IL-DEC-006', rule: r.name,
        message: matchedAnywhere[j]
          ? `Decision "${D}": rule "${r.name}" never applies. Every case it matches is caught first by an earlier rule.`
          : `Decision "${D}": rule "${r.name}" never applies. No input makes "${cond(r.when)}" true.`,
      });
    });
  }
  if (gap && confirm(gap)) {
    findings.push({
      code: 'IL-DEC-007', example: pick(gap, paths),
      message: `Decision "${D}": no rule covers the case ${describeHere(gap, paths)}, and there is no default, so the decision gives no answer.`,
    });
  }
  if (partial) {
    findings.push({
      code: 'IL-DEC-008', rule: partial.rule,
      message: `Decision "${D}": rule "${partial.rule}" ${partial.why}, so Thunder cannot be sure it tried every case. The cases it reports are real; a rule that never applies may be missed.`,
    });
  }
  return { decision: dec.name, tried: total, complete, findings };
}

const pick = (point, paths) => Object.fromEntries(paths.map((p) => [p, point[p] === OTHER ? null : point[p]]));
