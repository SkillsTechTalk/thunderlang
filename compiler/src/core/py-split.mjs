// Python lets one name hold a list of pairs and later a list of numbers. A Core name keeps one kind of value, so the
// later use gets a name of its own (stack, then stack2), when the two uses provably never meet. Browser-safe.

/** A copy in which no two parts are one object: the reader gives the same tree for the same words in two places. */
export const ownCopy = (x) => (Array.isArray(x) ? x.map(ownCopy) : x && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, ownCopy(v)])) : x);

const SKIP = new Set(['span', 'line']);
function* namesIn(e) {
  if (!e || typeof e !== 'object') return;
  if (Array.isArray(e)) { for (const x of e) yield* namesIn(x); return; }
  if (e.kind === 'name') { yield e; return; }
  for (const [k, v] of Object.entries(e)) if (!SKIP.has(k) && v && typeof v === 'object') yield* namesIn(v);
}
const has = (e, n) => { for (const x of namesIn(e)) if (x.name === n) return true; return false; };
const inStep = (s, n) => has(s.expr, n) || (s.children ?? []).some((c) => inStep(c, n)) || (s.otherwise ?? []).some((c) => inStep(c, n)) || (s.handlers ?? []).some((h) => (h.steps ?? []).some((c) => inStep(c, n)));
const targetsName = (t, n) => t?.kind === 'name' ? t.name === n : ['array', 'list'].includes(t?.kind) && (t.items ?? []).some((x) => targetsName(x, n));
/** The inner functions and lambdas of a step that use this name: what they see depends on when they run. */
const inInner = (ss, n) => (ss ?? []).some((s) => (s.expr?.kind === 'function' && Array.isArray(s.children) && s.children.some((c) => inStep(c, n))) || inInner(s.children, n) || inInner(s.otherwise, n));
const rename = (s, n, to) => {
  for (const x of namesIn(s.expr)) if (x.name === n) x.name = to;
  for (const c of [...(s.children ?? []), ...(s.otherwise ?? [])]) rename(c, n, to);
};

/**
 * One place where name n starts again: a plain "n = …" (or a loop over n) after which nothing before or outside sees
 * this value. Gives back a function that does the renaming, for each such place, the last first.
 */
export function freshStarts(steps, n) {
  const out = [];
  if (inInner(steps, n)) return out;
  const walk = (ss, usedOutside) => {
    for (let i = ss.length - 1; i >= 0; i--) {
      const s = ss[i], e = s.expr;
      const before = ss.slice(0, i).some((x) => inStep(x, n)), after = ss.slice(i + 1).some((x) => inStep(x, n));
      if (e?.kind === 'assign' && e.op === '=' && targetsName(e.target, n) && e.value?.kind !== 'assign' && !usedOutside.loop(ss, i, n) && !usedOutside.after) {
        out.push((to) => { const from = e.value; e.value = null; for (const x of namesIn(e.target)) if (x.name === n) x.name = to; e.value = from; for (const x of ss.slice(i + 1)) rename(x, n, to); });
      }
      if (e?.kind === 'loop' && e.form === 'each' && (e.targets ?? []).some((t) => targetsName(t, n)) && !after && !usedOutside.after && !has(e.iterable, n) && !(usedOutside.inLoop && before)) {
        out.push((to) => { for (const t of e.targets) for (const x of namesIn(t)) if (x.name === n) x.name = to; for (const c of s.children ?? []) rename(c, n, to); });
      }
      const loops = e?.kind === 'loop';
      const inner = {
        after: usedOutside.after || after || (loops && has(e, n)) || (usedOutside.inLoop && before) || has(e?.test, n),
        inLoop: loops || usedOutside.inLoop,
        // Inside a loop, what comes before in the same steps runs again after it.
        loop: (list, k, name) => (loops || usedOutside.inLoop) && list.slice(0, k).some((x) => inStep(x, name)),
      };
      walk(s.children ?? [], inner);
      // (The other side of an if never sees what this side set, and what comes after is already looked at.)
      walk(s.otherwise ?? [], inner);
    }
  };
  walk(steps, { after: false, inLoop: false, loop: () => false });
  return out;
}
