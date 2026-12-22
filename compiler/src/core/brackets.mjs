// Printed Core with fewer brackets. A translation puts brackets around nearly every part, to be safe: `(the count of a)`,
// `Set best to (value + extra)`. A bracket is taken out only when both hold:
//   1. The program means the same: every step and value parses to the same tree, bracket for bracket ignored (a run of
//      "and" is one list of its parts). A line with more than one "at" must also be the same after the checker, which
//      reads `grid at r at c` by the kinds it knows.
//   2. A person reads it the same way: what was inside is one thing (`the count of a`, `b at (j + 1)`), the whole value
//      of a step (`Give …`, `Set … to …`, `When …:`) or of a list item, or it holds together more than what stands
//      next to it, as in school arithmetic (`2 * n + 1`, `count of xs - 1 is below k`). Never `a * (b + c)` → `a * b + c`,
//      and never where the eye could split the line another way: `(prices at 1) * 2` keeps its bracket.
// Browser-safe (no Node APIs).

import { parseCore } from './parser.mjs';
import { checkCore } from './check.mjs';

// The parsed program with positions left out and every bracket opened up: what the program means, not how it is set out.
// (a and b) and (c and d) is a and b and c and d: the same parts asked in the same order, so a run of "and" (or of "or")
// is kept as one list of its parts.
const opened = (k, v) => {
  if (k === 'line' || k === 'col') return undefined;
  // (A bracketed entry used as a place stays: `counts at (s at i)` is the entry for a letter of s, and without the
  // bracket an `s` of no known kind is read as `(counts at s) at i`. That is decided after parsing, so it is kept here.)
  while (v && typeof v === 'object' && v.k === 'paren' && !(k === 'key' && v.e?.k === 'at')) v = v.e;
  if (v && typeof v === 'object' && v.k === 'bin' && (v.op === 'and' || v.op === 'or') && !v.parts) {
    const parts = [], open = (x) => { while (x && x.k === 'paren') x = x.e; if (x && x.k === 'bin' && x.op === v.op && !x.parts) { open(x.l); open(x.r); } else parts.push(x); };
    open(v);
    return { k: 'bin', op: v.op, parts };
  }
  return v;
};
const meaning = (source) => {
  const p = parseCore(source);
  if (p.diagnostics?.length) return null;
  return JSON.stringify(p.body, opened);
};

// The same, after the checker has settled what each part is (it reads `grid at r at c` left to right when r has no entries).
// The checked program points back into itself (a name to what it names), so a part met again is written as its number.
const checked = (source) => {
  try {
    const p = parseCore(source);
    if (p.diagnostics?.length || checkCore(p).diagnostics.length) return null;
    const met = new Map();
    const write = (v) => {
      while (v && typeof v === 'object' && v.k === 'paren') v = v.e;
      if (v === null || typeof v !== 'object') return typeof v === 'function' ? '"fn"' : JSON.stringify(v) ?? 'null';
      if (met.has(v)) return `{"again":${met.get(v)}}`;
      met.set(v, met.size);
      if (v instanceof Map) return `{"map":${write([...v])}}`;
      if (v instanceof Set) return `{"set":${write([...v])}}`;
      if (Array.isArray(v)) return `[${v.map(write).join(',')}]`;
      return `{${Object.keys(v).filter((k) => k !== 'line' && k !== 'col' && v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${write(v[k])}`).join(',')}}`;
    };
    return write(p.body);
  } catch { return null; }
};

// Where a line's code ends: before a # comment or a #@ source mark (quotes respected).
const codeEnd = (line) => {
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '\\') i++; else if (ch === '"') q = false; }
    else if (ch === '"') q = true;
    else if (ch === '#') return i;
  }
  return line.length;
};

// Each bracket pair on a line, outside quotes: [open, close], inner pairs first.
const pairs = (code) => {
  const found = [], open = [];
  let q = false;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (q) { if (ch === '\\') i++; else if (ch === '"') q = false; continue; }
    if (ch === '"') q = true;
    else if (ch === '(') open.push(i);
    else if (ch === ')' && open.length) found.push([open.pop(), i]);
  }
  return found;
};

// What is inside at its own level (inner brackets and quotes blanked out).
const topLevel = (s) => {
  let out = '', depth = 0, q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '\\') i++; else if (ch === '"') q = false; out += ' '; continue; }
    if (ch === '"') { q = true; out += ' '; continue; }
    if (ch === '(' || ch === '[') depth++;
    if (depth === 0) out += ch; else out += ' ';
    if (ch === ')' || ch === ']') depth--;
  }
  return ` ${out} `;
};
// One thing: no arithmetic, comparison, joining word, or list of values at its own level.
const ONE_THING_BREAKS = / [-+*/%] | (?:and|or|not|is|are|when|otherwise|for|where|joined|rounded|sorted|reversed|with|to|as|from|than) |,/;
const oneThing = (inner) => !ONE_THING_BREAKS.test(topLevel(inner));
// The whole value of a step or of a list item: what comes before it starts the value, what comes after ends it.
const WHOLE_STARTS = /(?:^|\s)(?:to|Give|When|Otherwise when|while|until|by|Say|say|Stop with|Add|Expect|where|be)$|[[,]$/;
const WHOLE_ENDS = /^(?:$|:|,|\]|when\b)/;
const wholeValue = (before, after) => (before.trim() === '' || WHOLE_STARTS.test(before.trimEnd())) && WHOLE_ENDS.test(after.trimStart());

// The first rule, kept as it was: one thing, or the whole value of a step or list item, loses its brackets, except a part
// that takes a value (`prices at 1`) next to an operator or a joining word.
function plainlyNeedless(inner, before, after) {
  const whole = wholeValue(before, after);
  if (!oneThing(inner) && !whole) return false;
  if (!whole && / (?:at|of) /.test(topLevel(inner)) && /^\s*(?:[-+*/%<>=]|(?:is|are|and|or|otherwise|rounded|joined|as)\b)/.test(after)) return false;
  if (!whole && / (?:at|of) /.test(topLevel(inner)) && /[-+*/%]\s*$/.test(before)) return false;
  return true;
}

// ---------------------------------------------------------------- what a reader needs no bracket for
// A line is read the way a sentence with sums in it is read. From what holds together most to what holds together least:
//   0  one thing            price, 3, "a", node's left, [1, 2], (a + b)
//   1  taking a value       prices at 1, count of xs, position of x in xs
//   2  times, divided       a * b, a / b              (2.5: a mod b, a / b rounded down, 2 ** n: only next to words)
//   3  plus, minus          a + b, a - b
//   4  a question           a is below b, xs contains x, node exists
//   5  and, or, not
//   6  the rest             f with a and b, a when c otherwise b, xs where …, x for each x in xs
// A bracket goes only when what is inside holds together more than what stands on both sides of it (school arithmetic,
// then questions, then and/or), and never where the eye could split it another way:
//   `(prices at 1) * 2` stays (nobody should read "the item at 1 * 2"), `(count of xs) - 1` goes (a list has no "- 1").
const WORD = /[A-Za-z_][A-Za-z0-9_]*/y, NUM = /\d[\d_.]*/y;
function tokensOf(code) {
  const out = [];
  for (let i = 0; i < code.length;) {
    const ch = code[i];
    if (ch === ' ' || ch === '\t') { i++; continue; }
    if (ch === '"') { let k = i + 1; while (k < code.length && code[k] !== '"') k += code[k] === '\\' ? 2 : 1; out.push({ t: 'str', text: '"', s: i, e: Math.min(k + 1, code.length) }); i = k + 1; continue; }
    WORD.lastIndex = i; let m = WORD.exec(code);
    if (m) { out.push({ t: 'word', text: m[0].toLowerCase(), s: i, e: i + m[0].length }); i += m[0].length; continue; }
    NUM.lastIndex = i; m = NUM.exec(code);
    if (m) { out.push({ t: 'num', text: m[0], s: i, e: i + m[0].length }); i += m[0].length; continue; }
    if (ch === "'" && code[i + 1] === 's') { out.push({ t: 'poss', text: "'s", s: i, e: i + 2 }); i += 2; continue; }
    const two = code.slice(i, i + 2), sym = ['<=', '>=', '!=', '==', '**'].includes(two) ? two : ch;
    out.push({ t: 'sym', text: sym, s: i, e: i + sym.length }); i += sym.length;
  }
  return out;
}
const is = (t, ...ws) => !!t && t.t !== 'str' && ws.includes(t.text);
const ADD = ['+', '-', 'plus', 'minus'], MUL = ['*', '/', 'times'];
const CMP = ['is', 'are', 'contains', 'exists', 'equals', 'starts', 'ends', 'does', '=', '==', '!=', '<', '<=', '>', '>='];
const ODD = ['mod', 'rounded', 'without', 'divided', 'bits', 'shifted', '**'];
const REST = ['when', 'otherwise', 'for', 'where', 'with', 'joined', 'sorted', 'reversed', 'as', 'from', 'replacing', 'split', 'numbered', 'paired', 'taken', 'items', 'to', 'unused', 'using', 'calling', 'answer'];
const TAKE = ['at', 'of', 'in', 'index'];
// The lists a reader never does arithmetic on: `count of xs - 1` can only be the count, less 1.
const OF_A_LIST = ['count', 'sum', 'largest', 'smallest', 'average', 'keys', 'values', 'first', 'last'];

/** What is inside a bracket, at its own level: how loosely it holds together (0 to 6; 7: several values, never opened). */
function insideOf(ts) {
  let level = 0, depth = 0, prev = null, slash = false, logic = new Set(), rest = new Set(), taking = false;
  const top = [];
  for (const t of ts) {
    if (t.t === 'sym' && '([{'.includes(t.text)) { if (depth++ === 0) top.push({ t: 'group', text: '()' }); continue; }
    if (t.t === 'sym' && ')]}'.includes(t.text)) { depth--; continue; }
    if (depth === 0) top.push(t);
  }
  const up = (n) => { if (n > level) level = n; };
  top.forEach((t, i) => {
    prev = top[i - 1] ?? null;
    if (t.t === 'str' || t.t === 'num' || t.t === 'group' || t.t === 'poss') return;
    if (is(t, ',', ':')) return up(7);
    if (is(t, 'and', 'or')) { logic.add(t.text); return up(5); }
    if (is(t, 'not')) { if (!is(prev, 'is', 'are', 'does')) { logic.add('not'); up(5); } return; }
    if (is(t, ...CMP)) return up(4);
    if (is(t, '-') && (!prev || is(prev, ...ADD, ...MUL, ...CMP, 'mod', 'than', 'least', 'most', 'below', 'above', 'to', 'at', 'of', 'index', 'by', 'and', 'or', 'not'))) return; // -x
    if (is(t, ...ADD)) return up(3);
    if (is(t, ...ODD)) return up(2.5);
    if (is(t, '/')) slash = true;
    if (is(t, ...MUL)) return up(2);
    if (is(t, 'with') && is(prev, 'starts', 'ends', 'start', 'end')) return;
    if (is(t, 'to') && is(prev, 'equal')) return;
    if (is(t, 'in') && is(prev, 'is', 'not')) return;
    if (is(t, 'at') && is(top[i + 1], 'least', 'most')) return;
    if (is(t, ...REST)) { rest.add(t.text); return up(6); }
    if (is(t, ...TAKE)) { taking = true; return up(1); }
  });
  // count of xs, sum of node's keys, largest of [a, b]: one list after "of", and nothing else.
  const start = is(top[0], 'the') ? 1 : 0;
  const ofAList = level === 1 && is(top[start], ...OF_A_LIST) && is(top[start + 1], 'of') && !top.slice(start + 2).some((t) => is(t, ...TAKE));
  const atChain = level === 1 && !top.some((t) => is(t, 'of', 'in'));
  return { level, logic, rest, slash, taking, ofAList, atChain, minus: is(top[0], '-') };
}

// What stands before the bracket: the loosest thing inside that a reader still takes as one part there.
const STARTS = /(?:^|\s)(?:to|Give|When|Otherwise when|[Ww]hile|until|by|Say|say|Stop with|Add|Expect|where|be|becomes)$|[[,(]$/;
const ENDS = /^(?:$|:|,|\]|\)|when\b)/;
function sides(ts, io, ic, before, after) {
  const p = ts[io - 1], p2 = ts[io - 2], n = ts[ic + 1];
  let left, right;
  if (before.trim() === '' || STARTS.test(before.trimEnd())) left = 'start';
  // Insert x at i + 1 in xs, Remove item i + 1 from xs: the step's own words mark where the place starts and ends.
  else if (/^\s*Insert .+ at $/.test(before) || /^\s*Remove item $/.test(before)) left = 'value';
  else if (is(p, 'when')) left = 'when';
  else if (is(p, 'in') && !is(p2, 'is', 'not')) left = 'in';
  else if (is(p, ...CMP, 'than', 'least', 'most', 'below', 'above', 'between', 'in') || (is(p, 'not') && is(p2, 'is', 'are')) || (is(p, 'with') && is(p2, 'starts', 'ends', 'start', 'end'))) left = 'cmp';
  else if (is(p, 'and', 'or')) left = p.text;
  else if (is(p, 'not')) left = 'not';
  else if (is(p, ...ADD)) left = 'add';
  else if (is(p, ...MUL, 'mod')) left = 'mul';
  else if (is(p, 'with', 'from', 'otherwise')) left = 'value';
  else left = 'other';
  if (ENDS.test(after.trimStart())) right = 'end';
  else if (is(n, 'for')) right = 'for';
  else if (is(n, 'otherwise')) right = 'otherwise';
  else if (is(n, ...CMP)) right = 'cmp';
  else if (is(n, 'and', 'or')) right = n.text;
  else if (is(n, ...ADD)) right = 'add';
  else if (is(n, ...MUL)) right = 'mul';
  else if (is(n, 'to', 'in', 'by', 'from') || (is(n, 'down') && is(ts[ic + 2], 'to'))) right = 'value';
  else if (is(n, 'at') && !is(ts[ic + 2], 'least', 'most')) right = 'at';
  else right = 'other';
  // For each x in (10, 20, 30): the values after "in" are the whole of what the step goes through.
  const goesThrough = left === 'in' && /^\s*For each [^()]*$/.test(before) && after.trim() === ':';
  return { left, right, next: n, goesThrough };
}

/** Would a reader take the line the same way without this bracket? (Whether it still means the same is asked after.) */
function needless(inside, { left, right, next, goesThrough }) {
  const { level: L, logic } = inside;
  if (L >= 7) return goesThrough;
  const sums = (side) => side === 'add' || side === 'mul';
  // The whole value of a step, a list item, or a group's item: nothing on either side to take a piece of it.
  if (left === 'start' && right === 'end') return true;
  // double with x for each x in xs, k as text for each k in keys: the value made for each item, when it is one call
  // or one value said as another kind.
  if (L === 6) return (left === 'in' && right === 'end') || (left === 'start' && right === 'for' && [...inside.rest].every((w) => w === 'with' || w === 'as') && [...logic].every((w) => w === 'and' && inside.rest.has('with')));
  // not (…): only one thing, so "not a and b" is never left to guess.
  if (left === 'not') return L <= 1 && !sums(right);
  if (logic.has('not')) return false;
  // -x after a sign or next to another value: kept.
  if (inside.minus && (sums(left) || left === 'other')) return false;
  // prices at 1 * 2, the code of ch - 97: a part that takes a value keeps its brackets next to arithmetic.
  if (L === 1 && inside.taking && !inside.ofAList && (sums(left) || sums(right))) return false;
  const most = (side, at) => {
    switch (side) {
      case 'start': case 'end': return 5;
      case 'when': return at === 'left' ? 5 : 0;
      case 'for': return 5;
      case 'otherwise': return left === 'when' ? 5 : 0;
      case 'and': case 'or': return L === 5 ? (logic.size === 1 && logic.has(side) ? 5 : 0) : 4;
      case 'cmp': case 'in': case 'value': return 3;
      case 'add': return at === 'left' ? 2 : (L === 2.5 ? 0 : 3);
      case 'mul': return at === 'left' ? 1 : (inside.slash ? 1 : 2);
      case 'at': return inside.atChain ? 1 : 0;
      default: return is(next, 'rounded', 'joined', 'as', 'mod') && at === 'right' && inside.taking ? 0 : 1;
    }
  };
  return L <= most(left, 'left') && L <= most(right, 'right');
}

/** Core text with the brackets a reader does not need taken out; the program means exactly the same. */
export function fewerBrackets(core) {
  let want = meaning(core);
  if (want == null) return core;
  let wantChecked; // the checked program, worked out only when a line needs it
  const lines = core.split('\n');
  for (let n = 0; n < lines.length; n++) {
    const full = lines[n], end = codeEnd(full);
    if (!full.slice(0, end).includes('(')) continue;
    let code = full.slice(0, end); const rest = full.slice(end);
    // Outer pairs first: once a whole value loses its brackets, the parts inside are judged as they now stand.
    for (let tries = 0; tries < 200; tries++) {
      let changed = false;
      const ts = tokensOf(code), at = new Map(ts.map((t, i) => [t.s, i]));
      const ps = pairs(code).sort((a, b) => a[0] - b[0]);
      for (const [o, c] of ps) {
        const inner = code.slice(o + 1, c), before = code.slice(0, o), after = code.slice(c + 1);
        if (/^\s*$/.test(inner)) continue;
        // A bracket right after a name is a call's inputs or part of a name: leave it.
        if (/[A-Za-z0-9_'"\]]$/.test(before) && !/(?:^|\s)(?:to|Give|When|while|While|until|by|Say|say|with|Add|Expect|where|be|of|at|is|than|most|least|below|above|and|or|not|in|each|from|index|becomes|otherwise|when|Stop with|Otherwise when|Set|Repeat)$/.test(before.trimEnd())) continue;
        const io = at.get(o), ic = at.get(c);
        if (io == null || ic == null) continue;
        const where = sides(ts, io, ic, before, after);
        if (!plainlyNeedless(inner, before, after) && !needless(insideOf(ts.slice(io + 1, ic)), where)) continue;
        const tried = `${before}${inner}${after}`;
        lines[n] = tried + rest;
        const text = lines.join('\n');
        let same = meaning(text) === want;
        // grid at r at c is read left to right when r has no entries (the checker's rule, by the kinds it knows). So a
        // line with more than one "at" is the same only when the checked program is: `(grid at r) at c` may lose its
        // bracket, and `m at (keys at i)` keeps it wherever the checker would then read (m at keys) at i.
        const ats = same || where.right === 'at' ? (tried.match(/\bat\b/g) ?? []).length : 0;
        if (ats > 1) { wantChecked ??= checked(core); same = wantChecked != null && checked(text) === wantChecked; }
        if (same) { code = tried; changed = true; want = meaning(text); break; }
        lines[n] = code + rest;
      }
      if (!changed) break;
    }
    lines[n] = code + rest;
  }
  return lines.join('\n');
}
