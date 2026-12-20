// Names that may be read before any line has set them: a Set inside a When that did not run, say. Browser-safe.
//
// Python and the Thunder engine stop there by themselves. A compiled language whose variables always hold something
// (null, undefined) would go on with a value the program never gave, so those targets ask here which reads to check.
// Only a read that may come first is checked; a name that is always set before it is read costs nothing.

const SKIP = new Set(['type', 'ref', 'record', 'rules', 'vars', 'field', 'raw', 'alts']);
/** Every expression node inside one (types and references are not expressions). */
function* nodes(n) {
  if (!n || typeof n !== 'object') return;
  if (Array.isArray(n)) { for (const x of n) yield* nodes(x); return; }
  if (typeof n.k === 'string') yield n;
  for (const [key, v] of Object.entries(n)) if (!SKIP.has(key) && v && typeof v === 'object') yield* nodes(v);
}

/**
 * Mark (maybeUnset) every read in a body that may come before its name is set. `params` are set from the start.
 * Gives back the names that have such a read.
 */
export function markUnset(body, params = []) {
  const found = new Set();
  const read = (e, set) => {
    for (const n of nodes(e)) {
      if (n.k !== 'name' || n.ref?.kind !== 'var' || !n.ref.py || !set || set.has(n.ref.py)) continue;
      n.maybeUnset = true;
      found.add(n.ref.py);
    }
  };
  // A set of the names that surely have a value, or null where nothing runs any more (after Give or Stop).
  const both = (a, b) => (a === null ? b : b === null ? a : new Set([...a].filter((x) => b.has(x))));
  const plus = (set, ...names) => (set === null ? null : new Set([...set, ...names.filter(Boolean)]));
  const block = (ss, set) => { for (const s of ss ?? []) set = step(s, set); return set; };
  const step = (s, set) => {
    switch (s.k) {
      case 'set':
        read(s.e, set);
        if (s.target.k !== 'name') { read(s.target, set); return set; }
        return plus(set, s.target.ref?.py);
      case 'give': case 'stop': read(s.e, set); return null;
      case 'leave': case 'skip': return null;
      case 'if': {
        let end = null;
        for (const b of s.branches) { read(b.cond, set); end = both(end, block(b.body, set)); }
        return both(end, s.otherwise ? block(s.otherwise, set) : set);
      }
      case 'each': read(s.iter, set); block(s.body, plus(set, ...s.vars.map((v) => v?.py))); return set;
      case 'range': read(s.from, set); read(s.to, set); block(s.body, plus(set, s.v.py)); return set;
      case 'while': read(s.cond, set); block(s.body, set); return set;
      case 'times': read(s.count, set); block(s.body, set); return set;
      case 'scoped': read(s.e, set); return block(s.body, set);
      case 'tryFail': { const worked = step(s.stmt, set); return both(worked, block(s.handler, plus(set, s.errPy))); }
      default:
        for (const [key, v] of Object.entries(s)) if (!SKIP.has(key) && v && typeof v === 'object') read(v, set);
        return set;
    }
  };
  block(body, new Set(params));
  return found;
}
