// thunder build --simplify: the same rule with simpler conditions, before it becomes code in another language.
//
//   10 * 3                    ─▶  30
//   not (a is less than b)    ─▶  a is at least b
//   yes and a is b            ─▶  a is b
//   If yes: … Otherwise: …    ─▶  the first part alone
//   Set limit to 30 … limit   ─▶  30, where limit is never set again
//   Set spare to n + 1        ─▶  gone, when nothing reads spare
//
// This file only rewrites. Whether a rewrite keeps the meaning is decided elsewhere (simplify-check.mjs), by asking Z3 for
// any input where the answers differ; a function that is not proved the same is built as it was written. Browser-safe.

export const SIMPLIFY_VERSION = 'thunder-simplify-2';
const FLIP = { __proto__: null, '<': '>=', '<=': '>', '>': '<=', '>=': '<', '==': '!=', '!=': '==' };
const inner = (e) => { while (e?.k === 'paren') e = e.e; return e; };
const whole = (e) => { const x = inner(e), neg = x?.k === 'neg', n = neg ? inner(x.e) : x; return n?.k === 'num' && n.whole && /^\d+$/.test(n.text) ? (neg ? -BigInt(n.text) : BigInt(n.text)) : null; };
const num = (v, like) => { const n = { k: 'num', text: String(v < 0n ? -v : v), whole: true, line: like.line, type: like.type }; return v < 0n ? { k: 'neg', e: n, line: like.line, type: like.type } : n; };
const yesNo = (v, like) => ({ k: 'bool', v, line: like.line, type: like.type });

/** The rewrites, each with a name. `rules` can be replaced in a test, to check that a wrong one is refused. */
export const RULES = {
  fold(e) {
    if (e.k === 'bin' && ['+', '-', '*'].includes(e.op)) { const a = whole(e.l), b = whole(e.r); if (a != null && b != null) { const v = e.op === '+' ? a + b : e.op === '-' ? a - b : a * b; if (String(v).length <= 15) return num(v, e); } }
    if (e.k === 'cmp' && FLIP[e.op]) { const a = whole(e.l), b = whole(e.r); if (a != null && b != null) return yesNo({ '<': a < b, '<=': a <= b, '>': a > b, '>=': a >= b, '==': a === b, '!=': a !== b }[e.op], e); }
    return null;
  },
  not(e) {
    if (e.k !== 'not') return null;
    const x = inner(e.e);
    if (x?.k === 'not') return inner(x.e);
    if (x?.k === 'bool') return yesNo(!x.v, e);
    return x?.k === 'cmp' && FLIP[x.op] ? { ...x, op: FLIP[x.op] } : null;
  },
  andOr(e) {
    if (e.k !== 'bin' || (e.op !== 'and' && e.op !== 'or')) return null;
    const l = inner(e.l), r = inner(e.r), keeps = e.op === 'and';
    if (l.k === 'bool') return l.v === keeps ? r : yesNo(!keeps, e);
    return r.k === 'bool' && r.v === keeps ? l : null; // "x and no" is left alone: looking at x may stop the program
  },
};

const skip = new Set(['type', 'ref', 'record', 'rules', 'alts', 'field']);
/** Every place a name stands in: [holder, key, node]. */
function places(body, name) {
  const out = [], go = (x) => { for (const [k, v] of Object.entries(x)) if (!skip.has(k) && v && typeof v === 'object') { if (v.k === 'name' && v.name === name) out.push([x, k, v]); go(v); } };
  go(body); return out;
}
/** A Set of one name at the top of a function that no Never rule is about: [its place, the Set, where else the name stands]. */
const setOnce = (body) => body.map((s, i) => [i, s]).filter(([, s]) => s.k === 'set' && s.target.k === 'name' && s.target.ref?.kind === 'var' && !s.rules?.length)
  .map(([i, s]) => [i, s, places(body, s.target.name).filter(([x]) => x !== s)]).filter(([, , used]) => used.every(([x, k]) => k !== 'target' && !Array.isArray(x.targets)));
const FIXED = new Set(['num', 'money', 'str', 'bool']), fixedValue = (e) => { const x = inner(e); return (FIXED.has(x?.k) && (x.k !== 'str' || x.parts.every((p) => typeof p === 'string'))) || whole(x) != null; };
const plain = (e) => { const x = inner(e); return fixedValue(x) || x?.k === 'name' || (x?.k === 'bin' && ['+', '-', '*'].includes(x.op) && plain(x.l) && plain(x.r)); };

/** The rewrites of steps, each with a name. Each changes one Set in the list of steps it is given, or gives false. */
export const STEP_RULES = {
  /** A name set once to a fixed value: the value itself, where the name was read. */
  fixed(body) {
    for (const [i, s, used] of setOnce(body)) if (used.length && fixedValue(s.e)) { for (const [x, k, at] of used) x[k] = { ...inner(s.e), line: at.line }; body.splice(i, 1); return true; }
    return false;
  },
  /** A name nothing reads: no Set. Only for arithmetic on plain names and values, which does nothing else. */
  unread(body) {
    for (const [i, s, used] of setOnce(body)) if (!used.length && plain(s.e) && body.length > 1) { body.splice(i, 1); return true; }
    return false;
  },
};

/** Simplify a checked function in place. Gives how many rewrites were made. */
export function simplifyFunction(f, rules = RULES, stepRules = STEP_RULES) {
  let n = 0;
  const expr = (x) => {
    if (!x || typeof x !== 'object') return x;
    if (Array.isArray(x)) { for (let i = 0; i < x.length; i++) x[i] = expr(x[i]); return x; }
    for (const [k, v] of Object.entries(x)) if (!skip.has(k) && v && typeof v === 'object') x[k] = expr(v);
    for (const rule of Object.values(rules)) { const y = rule(x); if (y) { n++; return expr(y); } }
    return x;
  };
  const block = (body) => {
    for (let i = 0; i < body.length; i++) {
      const s = body[i]; expr(s);
      for (const b of s.branches ?? []) block(b.body);
      for (const k of ['body', 'otherwise']) if (Array.isArray(s[k])) block(s[k]);
      if (s.k !== 'if') continue;
      const kept = []; let rest = s.otherwise ?? null;
      for (const b of s.branches) { const c = inner(b.cond); if (c?.k !== 'bool') { kept.push(b); continue; } n++; if (c.v) { rest = b.body; break; } }
      if (kept.length === s.branches.length) continue;
      if (kept.length) { s.branches = kept; s.otherwise = rest; } else { body.splice(i, 1, ...(rest ?? [])); i += (rest?.length ?? 0) - 1; }
    }
  };
  if (Array.isArray(f.body)) { for (const rule of Object.values(stepRules)) while (rule(f.body)) n++; block(f.body); while (stepRules.unread?.(f.body)) n++; }
  return n;
}
