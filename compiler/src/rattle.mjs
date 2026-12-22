// Rattle (.rt): a Rust-like language whose functions carry contracts and proofs. Its code reads as Rust once the
// clauses are lifted out; the clauses are written in a proof language (AnTT), and are what this file puts into words.
//
// Honest by design: a clause is what the code CLAIMS. Thunder does not run Rattle's checker, so it never says a claim
// is proved. A clause it cannot put into words whole is shown as its own code. Every place (line and column) stays
// where it was: what is lifted out leaves spaces behind. Pure and browser-safe.

export const RATTLE_NOTE = 'What a function needs and promises is what its code claims. Thunder does not check the proofs: building it with Rattle does.';

const CLAUSE = new Set(['requires', 'ensures', 'canceled', 'always', 'spec', 'panics_only_if', 'total_if']);
// A clause follows a signature; after one of these words the name is an ordinary value (`if spec { … }`).
const NOT_BEFORE = new Set(['if', 'while', 'match', 'in', 'let', 'return', 'else', 'mut', 'ref', 'fn', 'mod', 'struct', 'enum', 'union', 'trait', 'impl', 'use', 'as', 'loop', 'break', 'dyn', 'unsafe', 'const', 'static', 'type', 'pub']);

/** The end of a comment, text, or character starting at i, or i when none starts there. */
function skipQuiet(s, i) {
  if (s[i] === '/' && s[i + 1] === '/') { const e = s.indexOf('\n', i); return e < 0 ? s.length : e; }
  if (s[i] === '/' && s[i + 1] === '*') {
    let d = 1, j = i + 2;
    for (; d && j < s.length; j++) { if (s[j] === '/' && s[j + 1] === '*') { d++; j++; } else if (s[j] === '*' && s[j + 1] === '/') { d--; j++; } }
    return j;
  }
  if ((s[i] === 'r' || s[i] === 'b') && !/[\w]/.test(s[i - 1] ?? '')) {
    const raw = /^b?r(#*)"/.exec(s.slice(i, i + 24));
    if (raw) { const e = s.indexOf(`"${raw[1]}`, i + raw[0].length); return e < 0 ? s.length : e + 1 + raw[1].length; }
  }
  if (s[i] === '"') { let j = i + 1; for (; j < s.length && s[j] !== '"'; j++) if (s[j] === '\\') j++; return Math.min(s.length, j + 1); }
  if (s[i] === "'") { const c = /^'(?:\\(?:u\{[^}]*\}|x[0-9a-fA-F]{2}|.)|[^\\'\n])'/u.exec(s.slice(i, i + 14)); if (c) return i + c[0].length; }
  return i;
}
/** Where the bracket at `open` closes (its own index), or -1. Inside a clause, text is AnTT: comments there are `--`. */
function closing(s, open, proof = false) {
  let d = 0;
  for (let i = open; i < s.length; i++) {
    if (proof && s[i] === '-' && s[i + 1] === '-' && /\s/.test(s[i - 1] ?? ' ')) { const e = s.indexOf('\n', i); if (e < 0) return -1; i = e; continue; }
    if (proof ? s[i] === '"' : true) { const e = skipQuiet(s, i); if (e > i) { i = e - 1; continue; } }
    if ('([{'.includes(s[i])) d++;
    else if (')]}'.includes(s[i]) && --d === 0) return i;
  }
  return -1;
}

/**
 * The Rust in a Rattle source, with everything only Rattle has left as spaces, and what was lifted out:
 * { code, clauses: [{ kind, name?, about?, text, at, line }], checks, ghosts, marks, crate }.
 */
export function rattleParts(source) {
  const s = String(source ?? ''), out = s.split('');
  const clauses = [], ghosts = [], marks = [], crate = { marks: [], dialect: null };
  const blank = (a, b) => { for (let i = a; i < b; i++) if (out[i] !== '\n' && out[i] !== '\r') out[i] = ' '; };
  const starts = [0]; for (let i = 0; i < s.length; i++) if (s[i] === '\n') starts.push(i + 1);
  const lineOf = (at) => { let lo = 0, hi = starts.length; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (starts[m] <= at) lo = m; else hi = m; } return lo + 1; };
  const tidy = (t) => t.replace(/\s+--\s[^\n]*/g, '').replace(/\s+/g, ' ').trim();
  let prev = ''; // (the word or sign before this one)
  for (let i = 0; i < s.length;) {
    const q = skipQuiet(s, i); if (q > i) { if (!/^\/[/*]/.test(s.slice(i, i + 2))) prev = 'text'; i = q; continue; }
    if (/\s/.test(s[i])) { i++; continue; }
    const attr = /^#(!?)\[\s*(total|never_panics|unconfined|partial|dialect)\b/.exec(s.slice(i, i + 40));
    if (attr) {
      const e = closing(s, i + attr[0].indexOf('['));
      if (e > 0) {
        const whole = s.slice(i, e + 1);
        if (attr[2] === 'dialect') { crate.dialect = /\(\s*(\w+)/.exec(whole)?.[1] ?? null; }
        else if (attr[1]) { if (!/\(\s*derives/.test(whole)) crate.marks.push(attr[2]); }
        else marks.push({ mark: attr[2], at: i, end: e + 1, line: lineOf(i) });
        blank(i, e + 1); i = e + 1; continue;
      }
    }
    const w = /^[A-Za-z_]\w*/.exec(s.slice(i, i + 80))?.[0];
    if (!w) { prev = s[i]; i++; continue; }
    const rest = s.slice(i + w.length, i + w.length + 200);
    // prove! { … }: a fact proved at this place; it never runs.
    let m;
    if (w === 'prove' && (m = /^\s*!\s*([{([])/.exec(rest))) {
      const open = i + w.length + m[0].length - 1, e = closing(s, open, true);
      if (e > 0) {
        const semi = /^\s*;/.exec(s.slice(e + 1))?.[0].length ?? 0;
        clauses.push({ kind: 'prove', text: tidy(s.slice(open + 1, e)), at: i, end: e + 1 + semi, line: lineOf(i) });
        blank(i, e + 1 + semi); i = e + 1 + semi; prev = ';'; continue;
      }
    }
    // ghost { … };  ghost name: { … }  ghost name = { … };
    if (w === 'ghost' && prev !== '.' && (m = /^\s*(?:([A-Za-z_]\w*)\s*([:=])\s*)?\{/.exec(rest))) {
      const open = i + w.length + m[0].length - 1, e = closing(s, open, true);
      if (e > 0) {
        ghosts.push({ name: m[1] ?? null, form: m[2] ?? 'import', text: tidy(s.slice(open + 1, e)), at: i, line: lineOf(i) });
        const after = /^\s*[;,]/.exec(s.slice(e + 1))?.[0].length ?? 0;
        blank(i, e + 1 + after); i = e + 1 + after; continue;
      }
    }
    if (CLAUSE.has(w) && !NOT_BEFORE.has(prev) && /^(?:[)\]}>|;,]|\w+)$/.test(prev) && (m = /^(\*?)\s*([A-Za-z_]\w*)?\s*\{/.exec(rest))) {
      const open = i + w.length + m[0].length - 1, e = closing(s, open, true);
      if (e > 0) {
        clauses.push({ kind: w, ...(m[1] ? { memory: true } : {}), ...(m[2] === 'io' ? { about: 'io' } : m[2] ? { name: m[2] } : {}), text: tidy(s.slice(open + 1, e)), at: i, end: e + 1, line: lineOf(i) });
        blank(i, e + 1); i = e + 1; prev = '}'; continue;
      }
    }
    // asm fn … for "x86-64-v3" { specs.… }: which processor the machine code is for.
    if (w === 'for' && (m = /^\s*"([^"]*)"\s*\{/.exec(rest))) {
      const open = i + w.length + m[0].length - 1, e = closing(s, open, true);
      if (e > 0) { blank(i, e + 1); i = e + 1; prev = '}'; continue; }
    }
    if (w === 'asm' && /^\s+fn\b/.test(rest)) { blank(i, i + 3); i += 3; continue; }
    // Levels of the logic: `<level l, T>` and `logic l` say nothing about what runs.
    if (w === 'level' && (prev === '<' || prev === ',') && (m = /^\s+[A-Za-z_]\w*\s*(,?)/.exec(rest))) { blank(i, i + w.length + m[0].length); i += w.length + m[0].length; continue; }
    if (w === 'logic' && (m = /^\s+[A-Za-z_]\w*/.exec(rest)) && /^(?:[,)\]>]|where|\w+)$/.test(prev) && !NOT_BEFORE.has(prev)) { blank(i, i + w.length + m[0].length); i += w.length + m[0].length; continue; }
    // `&pin mut self`, `pin self`, `pin field: T`: where a value stays in memory.
    if (w === 'pin' && /^\s+(?:mut\b|self\b|const\b|[a-z_]\w*\s*:)/.test(rest)) { blank(i, i + 3); i += 3; continue; }
    prev = w; i += w.length;
  }
  // `<level l>` leaves `<  >`, which is not Rust.
  const code = out.join('').replace(/<(\s+)>/g, (x) => ' '.repeat(x.length).replace(/^ +$/, () => [...x].map((c) => (c === '\n' ? c : ' ')).join('')));
  return { code, clauses, ghosts, marks, crate, lineOf };
}

// ── A clause in words ────────────────────────────────────────────────────────────────────────────────────────

const SIGNS = ['<ℤ', '≤ℤ', '>ℤ', '≥ℤ', '+ℤ', '-ℤ', '*ℤ', '++', '≡', '≢', '≤', '≥', '<', '>', '×', '⊎', '→', '¬', '^', '+', '-', '∸', '*', '/', '%', '(', ')', '[', ']', ',', '«', '»'];
function tokens(text) {
  const out = [];
  for (let i = 0; i < text.length;) {
    if (/\s/.test(text[i])) { i++; continue; }
    const n = /^(?:0x[0-9a-fA-F_]+|\d[\d_]*)(?![\w.])/.exec(text.slice(i)); if (n) { out.push({ k: 'num', t: n[0].replace(/_/g, '') }); i += n[0].length; continue; }
    // A name: `self.old`, `specs.larger`, `result.0`, `this-call.ends`, `get_elem?`.
    const w = /^[A-Za-z_]\w*(?:-[A-Za-z_]\w*)*\??(?:\.(?:[A-Za-z_]\w*(?:-[A-Za-z_]\w*)*\??|\d+))*/.exec(text.slice(i)); if (w) { out.push({ k: 'name', t: w[0] }); i += w[0].length; continue; }
    const sign = SIGNS.find((x) => text.startsWith(x, i)); if (!sign) return null;
    out.push({ k: 'op', t: sign }); i += sign.length;
  }
  return out;
}
const spaced = (n) => n.replace(/_/g, ' ');
// Words of the proof language that bind or build: a clause with one is shown as its code.
const PROOF_WORDS = new Set(['let', 'in', 'elim', 'record', 'Type', 'Triple', 'bounds', 'model']);
const PLACES = ['first', 'second', 'third', 'fourth', 'fifth'];
/** A name from a clause as a reader says it, or null. `.old` and `.new` are a lent value before and after the call. */
function nameWords(t) {
  // `types.tokens-ALL`: the constant ALL of the module tokens. Any other dash names a member of the proof's own records.
  const constant = /^types\.\w+-([A-Z][A-Z0-9_]*)$/.exec(t); if (constant) return constant[1];
  if (/-/.test(t)) return null;
  const parts = t.split('.'); let when = '';
  if (['old', 'new', 'now'].includes(parts.at(-1)) && parts.length > 1) { const p = parts.pop(); when = p === 'old' ? ' before' : p === 'new' ? ' after' : ''; }
  if (parts.some((p) => ['old', 'new', 'now'].includes(p)) || parts[0] === 'specs' || parts[0] === 'types' && parts.length !== 2) return null;
  if (parts[0] === 'types') parts.shift();
  const own = parts[0] === 'result' ? 'the answer' : parts[0] === 'self' ? 'this' : spaced(parts[0]);
  let says = own;
  for (const p of parts.slice(1)) says = /^\d+$/.test(p) ? (PLACES[p] ? `the ${PLACES[p]} part of ${says}` : null) : says === 'this' ? spaced(p) : `the ${spaced(p)} of ${says}`;
  return says && says + when;
}

/** A clause's text in words, or null when any part of it is not certain. */
export function clauseWords(text) {
  const toks = tokens(text); if (!toks?.length) return null;
  let i = 0;
  const op = (...ts) => (toks[i]?.k === 'op' && ts.includes(toks[i].t) ? toks[i++].t : null);
  const fail = () => { throw fail; };
  const starts = () => toks[i] && (toks[i].k !== 'op' || toks[i].t === '(' || toks[i].t === '[');
  // Each part: { says, kind: 'fact' | 'value', level } (level: how tightly it holds together, for "and", "or").
  const arg = () => atom(true); // (a value something is applied to never applies itself to the next one)
  const atom = (alone = false) => {
    const t = toks[i]; if (!t) fail();
    if (op('(')) { const first = any(); if (op(',')) { const list = [val(first)]; do list.push(val(any())); while (op(',')); if (!op(')')) fail(); return { says: `(${list.join(', ')})`, kind: 'value', level: 9 }; } if (!op(')')) fail(); return first.kind === 'value' && first.level < 9 ? { ...first, says: `(${first.says})`, level: 9 } : first; }
    if (op('[')) { const list = []; if (!op(']')) { do list.push(val(any())); while (op(',')); if (!op(']')) fail(); } return { says: list.length ? `the list [${list.join(', ')}]` : 'an empty list', kind: 'value', level: 9, empty: !list.length, one: list.length === 1 ? list[0] : null }; }
    if (t.k === 'num') { i++; return { says: t.t, kind: 'value', level: 9 }; }
    if (t.k !== 'name') fail();
    i++;
    if (t.t === 'true' || t.t === 'false') return { says: t.t === 'true' ? 'yes' : 'no', kind: 'value', level: 9, bool: t.t };
    if (t.t === 'pos' && toks[i]?.k === 'num') return { says: toks[i++].t, kind: 'value', level: 9 };
    if (alone && /^(?:length|List\.length|Some|Ok|Err|pos)$/.test(t.t)) fail();
    if (t.t === 'length' || t.t === 'List.length') { const x = arg(); return { says: `the number of items in ${val(x)}`, kind: 'value', level: 8 }; }
    if (t.t === 'Some') { const x = arg(); return { says: val(x), kind: 'value', level: 8, some: true }; }
    if (t.t === 'None') return { says: 'nothing', kind: 'value', level: 9 };
    if (t.t === 'Ok' || t.t === 'Err') { const x = toks[i]?.t === 'tt' ? (i++, null) : arg(); return { says: t.t === 'Ok' ? (x ? `success with ${val(x)}` : 'success') : x ? `the error ${val(x)}` : 'an error', kind: 'value', level: 8 }; }
    // The crate's own word for something (`specs.larger x y`): its name is kept, because its meaning is in specs/.
    const spec = /^specs\.([A-Za-z_]\w*)$/.exec(t.t);
    if (spec) { const args = []; while (!alone && starts()) args.push(val(arg())); return { says: args.length ? `${spec[1]}(${args.join(', ')})` : spec[1], kind: /^[A-Z]/.test(spec[1]) ? 'fact' : 'value', level: 9, spec: spec[1] }; }
    // What a function that was passed in needs and gives: `F-Fn.pre f.now x`, `F-Fn.post f.now x result`.
    const passed = /^\w+-Fn(?:Mut|Once)?\.(pre|post)$/.exec(t.t);
    if (passed && !alone && starts()) {
      const list = []; while (starts()) list.push(arg());
      const f = list.shift().says, gives = passed[1] === 'post' ? list.pop()?.says : null;
      const given = list.map((x) => x.says).filter((x) => x !== 'tt').join(' and ') || 'nothing';
      if (passed[1] === 'post' && !gives) fail();
      return { says: gives ? `${gives} is what ${f} can give for ${given}` : `${f} accepts ${given}`, kind: 'fact', level: 4 };
    }
    // A name applied to values: another word of the crate's own, kept as it is written.
    if (/^[A-Za-z_]\w*$/.test(t.t) && !PROOF_WORDS.has(t.t) && !alone && starts()) { const args = []; while (starts()) args.push(val(arg())); return { says: `${t.t}(${args.join(', ')})`, kind: /^[A-Z]/.test(t.t) ? 'fact' : 'value', level: 9, spec: t.t }; }
    const says = nameWords(t.t); if (!says || (!alone && starts())) fail();
    return { says, kind: 'value', level: 9 };
  };
  const val = (x) => (x.kind === 'value' ? x.says : fail());
  const two = (next, signs, level) => () => { let a = next(); for (let o; (o = op(...Object.keys(signs)));) { const b = next(); a = { says: signs[o](val(a), val(b), b), kind: 'value', level }; } return a; };
  const power = () => { const a = atom(); if (!op('^')) return a; const b = power(); return { says: `${val(a)} to the power ${val(b)}`, kind: 'value', level: 8 }; };
  const times = two(power, { '*': (a, b) => `${a} times ${b}`, '*ℤ': (a, b) => `${a} times ${b}`, '/': (a, b) => `${a} divided by ${b}, rounded down`, '%': (a, b) => `the remainder of ${a} divided by ${b}` }, 7);
  const plus = two(times, { '+': (a, b) => `${a} plus ${b}`, '+ℤ': (a, b) => `${a} plus ${b}`, '-ℤ': (a, b) => `${a} minus ${b}`, '-': (a, b) => `${a} minus ${b} (never below 0)`, '∸': (a, b) => `${a} minus ${b} (never below 0)` }, 6);
  const joined = two(plus, { '++': (a, b, x) => (x.one != null ? `${a} with ${x.one} added at the end` : `${a} followed by ${b}`) }, 5);
  const IS = { '≡': 'is', '≢': 'is not', '<': 'is less than', '≤': 'is at most', '>': 'is more than', '≥': 'is at least', '<ℤ': 'is less than', '≤ℤ': 'is at most', '>ℤ': 'is more than', '≥ℤ': 'is at least' };
  const FLIP = { '<': '>', '≤': '≥', '>': '<', '≥': '≤' };
  const fact = () => {
    if (op('¬')) { const x = fact(); if (x.kind !== 'fact') fail(); return { says: `it is not so that ${x.says}`, kind: 'fact', level: 4 }; }
    const a = joined(), o = op(...Object.keys(IS)); if (!o) return a;
    const b = joined();
    if (toks[i]?.k === 'op' && IS[toks[i].t]) fail();
    if (o === '≡' && b.bool && a.kind === 'value') return { says: `${val(a)} is ${b.says}`, kind: 'fact', level: 4 };
    if (o === '≡' && b.empty) return { says: `${val(a)} is empty`, kind: 'fact', level: 4 };
    // `0 < n` is said about n.
    if (FLIP[o] && /^\d+$/.test(a.says) && !/^\d+$/.test(val(b))) return { says: `${b.says} ${IS[FLIP[o]]} ${a.says}`, kind: 'fact', level: 4 };
    return { says: `${val(a)} ${IS[o]} ${val(b)}`, kind: 'fact', level: 4 };
  };
  const claim = (x) => (x.kind === 'fact' ? x : fail());
  const and = () => { let a = fact(); while (op('×')) { const b = fact(); claim(a); claim(b); if (a.level === 2 || b.level < 3) fail(); a = { says: `${a.says}, and ${b.says}`, kind: 'fact', level: 3 }; } return a; };
  const or = () => { let a = and(); while (op('⊎')) { const b = and(); claim(a); claim(b); if (a.level === 3 || b.level === 3) fail(); a = { says: `${a.says}, or ${b.says}`, kind: 'fact', level: 2 }; } return a; };
  const any = () => { const a = or(); if (!op('→')) return a; const b = any(); claim(a); claim(b); if (b.level === 1) fail(); return { says: `if ${a.says}, then ${b.says}`, kind: 'fact', level: 1 }; };
  try { const x = any(); return i === toks.length && x.kind === 'fact' ? x.says : null; } catch (e) { if (e === fail) return null; throw e; }
}

const LEAD = { __proto__: null, requires: 'Needs', ensures: 'Promises', canceled: 'If it is canceled', always: 'At every moment', spec: 'Limits', prove: 'Claims on the way', panics_only_if: 'Crashes only if', total_if: 'Finishes if' };
const IO_LEAD = { __proto__: null, requires: 'Needs, of what was read and written before', ensures: 'Promises, of what it reads and writes', always: 'After everything it reads or writes' };
const MARK = { __proto__: null, total: 'it never crashes, and it always finishes', never_panics: 'it never crashes', unconfined: null };
/** One line of a contract: { kind, lead, says, code, inWords, line }. */
function contractLine(c) {
  const says = c.memory || c.kind === 'spec' ? null : clauseWords(c.text);
  return { kind: c.kind, ...(c.name ? { name: c.name } : {}), ...(c.about ? { about: c.about } : {}), lead: c.memory ? `${LEAD[c.kind]}, of raw memory` : (c.about === 'io' && IO_LEAD[c.kind]) || LEAD[c.kind], says: says ?? c.text, code: c.text, inWords: says != null, line: c.line };
}
export const contractText = (c) => `${c.lead}: ${c.inWords ? '' : '? '}${c.says}`;

/** Which function each clause and mark belongs to: the header just before a clause, and just after a mark. */
function owners(parts, functionLines) {
  const read = new Set(functionLines), headers = [...parts.code.matchAll(/\bfn\s+[A-Za-z_]\w*/g)].map((m) => parts.lineOf(m.index));
  const mine = (l) => (l != null && read.has(l) ? l : null); // (a function Thunder did not read keeps its clauses to itself)
  return { clause: (c) => mine(headers.findLast((l) => l <= c.line)), mark: (m) => mine(headers.find((l) => l >= m.line)) };
}

/** Each function's contract, by the line its `fn` is on: Map(line → lines of the contract). */
export function contractsByLine(parts, functionLines) {
  const out = new Map([...functionLines].map((l) => [l, []])), own = owners(parts, functionLines), marked = new Map();
  for (const m of parts.marks) { const f = own.mark(m); if (f != null && (MARK[m.mark] || m.mark === 'partial')) marked.set(f, m.mark); }
  const crate = parts.crate.marks.findLast((m) => MARK[m]);
  for (const l of out.keys()) {
    const mark = marked.get(l) ?? crate;
    if (MARK[mark]) out.get(l).push({ kind: 'mark', lead: 'Promises', says: MARK[mark], code: `#[${mark}]`, inWords: true, line: l });
  }
  for (const c of parts.clauses) { const f = own.clause(c); if (f != null) out.get(f).push(contractLine(c)); }
  return out;
}

/**
 * The source with only the contracts that contractsByLine gives left out. Everything else Rattle adds stays (a type's
 * ghost fields, the dialect, a clause whose function was not read), so a change there is never missed.
 */
export function withoutContracts(source, parts, functionLines) {
  const out = String(source ?? '').split(''), own = owners(parts, functionLines);
  const gone = [...parts.clauses.filter((c) => own.clause(c) != null), ...parts.marks.filter((m) => MARK[m.mark] && own.mark(m) != null)];
  for (const x of gone) for (let i = x.at; i < x.end; i++) if (out[i] !== '\n' && out[i] !== '\r') out[i] = ' ';
  return out.join('');
}

/** What is always true of a type: its ghost fields, by line. */
export const invariantsOf = (parts) => parts.ghosts.filter((g) => g.form === ':').map((g) => { const says = clauseWords(g.text); return { ...g, says: says ?? `? ${g.text}` }; });

/** Does this look like Rattle rather than Rust? Only what Rust never writes counts. */
export const looksLikeRattle = (s) => /^\s*(?:requires|ensures|canceled|spec)\*?\s*(?:\w+\s*)?\{/m.test(s) && /\bfn\s+\w+/.test(s) || /^\s*ghost\s+(?:\w+\s*[:=]\s*)?\{/m.test(s) || /^#!?\[(?:dialect\(Rust\)|total|never_panics|unconfined)\]/m.test(s) || /\bprove!\s*\{/.test(s);


// ── A clause as a Thunder condition ──────────────────────────────────────────────────────────────────────────
/**
 * A clause as a condition Thunder's own checker reads, when that says exactly the same: { when, then, usesAnswer },
 * with `when` null unless the clause is "if …, then …". Null when any part has no exact Thunder condition: a word from
 * specs/, a value before or after the call, a subtraction of whole numbers (Rattle's stops at 0), a binder.
 * `result` is `answer`, as in a claims file.
 */
export function clauseCondition(text) {
  const toks = tokens(String(text ?? '')); if (!toks?.length) return null;
  let i = 0, answer = false;
  const fail = () => { throw fail; };
  const op = (...ts) => (toks[i]?.k === 'op' && ts.includes(toks[i].t) ? toks[i++].t : null);
  const lit = (x) => /^\d+$/.test(x.s);
  const atom = () => {
    const t = toks[i]; if (!t) fail();
    if (op('(')) { const x = or(); if (!op(')')) fail(); return x.k === 'fact' ? x : { ...x, s: lit(x) || x.name ? x.s : `(${x.s})` }; }
    i++;
    if (t.k === 'num') return { k: 'val', s: t.t };
    if (t.k !== 'name') fail();
    if (t.t === 'true' || t.t === 'false') return { k: 'bool', s: t.t };
    if (t.t === 'pos') { const n = toks[i++]; if (n?.k !== 'num') fail(); return { k: 'val', s: n.t }; }
    if (t.t === 'length' || t.t === 'List.length') { const n = toks[i++], m = n?.k === 'name' && /^([A-Za-z_]\w*)\.now$/.exec(n.t); if (!m) fail(); return { k: 'val', s: `count of ${spaced(m[1])}` }; }
    const m = /^([A-Za-z_]\w*)(\.now)?$/.exec(t.t); if (!m || PROOF_WORDS.has(m[1]) || ['self', 'specs', 'types', 'Some', 'None', 'Ok', 'Err', 'tt'].includes(m[1])) fail();
    if (toks[i] && (toks[i].k !== 'op' || toks[i].t === '(' || toks[i].t === '[')) fail(); // (a word applied to something)
    if (m[1] === 'result') { answer = true; return { k: 'val', s: 'answer', name: true }; }
    if (m[1] === 'answer') fail();
    return { k: 'val', s: spaced(m[1]), name: true };
  };
  const num = (x) => (x.k === 'val' ? x.s : fail());
  const times = () => { let a = atom(); for (let o; (o = op('*', '*ℤ', '/', '%'));) { const b = atom(); if (o === '/' || o === '%') { if (!lit(b) || /^0+$/.test(b.s)) fail(); a = { k: 'val', s: o === '/' ? `(${num(a)} / ${b.s} without the remainder)` : `(the remainder of ${num(a)} / ${b.s})` }; } else a = { k: 'val', s: `${num(a)} * ${num(b)}` }; } return a; };
  const plus = () => { let a = times(); for (let o; (o = op('+', '+ℤ', '-ℤ', '-', '∸'));) { if (o === '-' || o === '∸') fail(); const b = times(); a = { k: 'val', s: `${num(a)} ${o === '-ℤ' ? '-' : '+'} ${/[+-] /.test(b.s) && !b.s.startsWith('(') ? `(${num(b)})` : num(b)}` }; } return a; };
  const IS = { '≡': 'is', '≢': 'is not', '<': 'is less than', '≤': 'is at most', '>': 'is more than', '≥': 'is at least', '<ℤ': 'is less than', '≤ℤ': 'is at most', '>ℤ': 'is more than', '≥ℤ': 'is at least' };
  const fact = () => {
    if (op('¬')) { const x = fact(); if (x.k !== 'fact') fail(); return { k: 'fact', s: `not (${x.s})` }; }
    const a = plus(), o = op(...Object.keys(IS)); if (!o) return a;
    const b = plus();
    if (toks[i]?.k === 'op' && IS[toks[i].t]) fail();
    if (a.k === 'fact' || b.k === 'fact') fail();
    if (a.k === 'bool' || b.k === 'bool') { if (!['≡', '≢'].includes(o) || !(a.name || b.name)) fail(); return { k: 'fact', s: `${a.s} ${IS[o]} ${b.s}` }; }
    return { k: 'fact', s: `${num(a)} ${IS[o]} ${num(b)}` };
  };
  const claim = (x) => (x.k === 'fact' ? x : fail());
  const and = () => { let a = fact(); while (op('×')) { const b = fact(); claim(a); claim(b); a = { k: 'fact', s: `${a.or ? `(${a.s})` : a.s} and ${b.or ? `(${b.s})` : b.s}`, and: true }; } return a; };
  const or = () => { let a = and(); while (op('⊎')) { const b = and(); claim(a); claim(b); a = { k: 'fact', s: `${a.and ? `(${a.s})` : a.s} or ${b.and ? `(${b.s})` : b.s}`, or: true }; } return a; };
  try {
    const a = claim(or());
    if (op('→')) { const b = claim(or()); if (i !== toks.length) return null; return { when: a.s, then: b.s, usesAnswer: answer }; }
    return i === toks.length ? { when: null, then: a.s, usesAnswer: answer } : null;
  } catch (e) { if (e === fail) return null; throw e; }
}
