// Thunder Core parser: lines of tokens -> a syntax tree with a line number on every node.
//
// Two passes, both deterministic:
//   1. Collect every name the program declares (Set/Keep targets, Receive inputs, For each items, functions,
//      records and their fields, Use aliases). Names may be several words ("tax rate"), so expressions need
//      this list to know where one name ends.
//   2. Parse each statement. In an expression, a run of words is matched against the known names, longest first.
//
// The grammar is in docs/core.md. Nothing here guesses: a line that does not fit the grammar
// gets a diagnostic with a code, never a best-effort reading.

import { libraryHome, libraryNameProblem } from './libraries.mjs';
import { lex } from './lexer.mjs';
import { diag, CoreError, closest } from './diagnostics.mjs';
import { isClaimLine, readClaimLines, misplacedClaim } from './inline-claims.mjs';

// Words that belong to Thunder and cannot be part of a name.
export const RESERVED = new Set(['is', 'are', 'and', 'or', 'not', 'to', 'at', 'of', 'with', 'from', 'where', 'by', 'in', 'as',
  'than', 'the', 'a', 'an', 'plus', 'minus', 'times', 'divided', 'mod', 'true', 'false', 'yes', 'no', 'nothing', 'otherwise',
  'sorted', 'descending', 'ascending', 'equals', 'contains', 'between', 'yes/no', 'joined', 'split', 'replacing', 'starts', 'ends']);

// Built-in operations written "the <op> of <value>".
export const OPS = { __proto__: null,
  sum: 'sum', total: 'sum', average: 'average', mean: 'average', count: 'count', number: 'count',
  min: 'min', minimum: 'min', smallest: 'min', lowest: 'min', max: 'max', maximum: 'max', largest: 'max', highest: 'max',
  length: 'length', words: 'words', lines: 'lines', lowercase: 'lowercase', uppercase: 'uppercase', trimmed: 'trimmed',
  keys: 'keys', values: 'values', first: 'first', last: 'last', parts: 'parts', code: 'code', character: 'character',
};

export const STATEMENT_WORDS = ['say', 'print', 'set', 'keep', 'give', 'stop', 'when', 'if', 'otherwise', 'for each', 'repeat',
  'to', 'receive', 'a … has', 'expect', 'never allow', 'use', 'test', 'add', 'insert', 'remove', 'increase', 'decrease', 'sort', 'reverse', 'leave the loop', 'skip to the next one', 'open file', 'write', 'close'];
export const LIST_ACTIONS = ['sort', 'reverse', 'add', 'remove'];

const keyOf = (words) => words.map((w) => w.lower).join(' ');
const isWord = (t, w) => t && t.t === 'word' && (w === undefined || t.lower === w);
const isSym = (t, s) => t && t.t === 'sym' && t.text === s;
const ordered = t => t?.t === 'sym' && ['<', '<=', '>', '>='].includes(t.text);
// Read the longer forms first. The "or" here belongs to the comparison.
const RELATIONS = [
  [['less', 'than', 'or', 'equal', 'to'], '<='], [['greater', 'than', 'or', 'equal', 'to'], '>='],
  [['more', 'than', 'or', 'equal', 'to'], '>='],
  [['at', 'least'], '>='], [['at', 'most'], '<='], [['more', 'than'], '>'], [['greater', 'than'], '>'],
  [['less', 'than'], '<'], [['fewer', 'than'], '<'], [['above'], '>'], [['below'], '<'], [['equal', 'to'], '=='],
];
const OPENS = (t) => t.t === 'sym' && (t.text === '(' || t.text === '[' || t.text === '{');
const CLOSES = (t) => t.t === 'sym' && (t.text === ')' || t.text === ']' || t.text === '}');
// `x * 2 for each x in xs`, `x > 3 for any x in xs`, `x > 3 for every x in xs`: where the part after the value starts.
const forAt = (ts, k) => isWord(ts[k], 'for') && (isWord(ts[k + 1], 'each') || isWord(ts[k + 1], 'any') || isWord(ts[k + 1], 'every'));

// ---------------------------------------------------------------- blocks

// A condition may continue on the next line: a more-indented line that starts with "and" or "or" belongs to
// the line above (when that line has not opened a block with ":"). No statement starts with "and" or "or",
// so this never changes what another line means.
//   When member is yes
//     and total is at least 100:
// Two spellings that read as one already known, rewritten here so every later step sees the known one:
//   While queue is not empty:   is   Repeat while queue is not empty:
//   low becomes middle + 1      is   Set low to middle + 1   (a line that starts with what it changes; Set … to is the same)
const word = (text, at) => ({ t: 'word', text, lower: text.toLowerCase(), col: at?.col, line: at?.line });
const STARTS = new Set(['say', 'print', 'set', 'keep', 'give', 'stop', 'when', 'if', 'otherwise', 'for', 'repeat', 'to', 'receive',
  'expect', 'never', 'use', 'test', 'add', 'insert', 'remove', 'increase', 'decrease', 'sort', 'reverse', 'leave', 'skip', 'open',
  'write', 'append', 'wait', 'depending', 'while']);
export function spelledAsKnown(tokens) {
  if (isWord(tokens[0], 'while') && isSym(tokens[tokens.length - 1], ':')) return [word('Repeat', tokens[0]), { ...tokens[0], text: 'while', lower: 'while' }, ...tokens.slice(1)];
  if (!tokens.length || STARTS.has(tokens[0].lower) || isSym(tokens[tokens.length - 1], ':')) return tokens;
  let depth = 0;
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    if (OPENS(t)) depth++; else if (CLOSES(t)) depth--;
    else if (depth === 0 && k > 0 && isWord(t, 'becomes') && k < tokens.length - 1) return [word('Set', tokens[0]), ...tokens.slice(0, k), { ...t, text: 'to', lower: 'to' }, ...tokens.slice(k + 1)];
  }
  return tokens;
}

function joinContinuations(lines) {
  const out = [];
  for (let l of lines) {
    l = { ...l, tokens: spelledAsKnown(l.tokens) };
    const prev = out[out.length - 1];
    const startsJoin = isWord(l.tokens[0], 'and') || isWord(l.tokens[0], 'or');
    if (prev && startsJoin && l.indent > prev.indent && !isSym(prev.tokens[prev.tokens.length - 1], ':')) {
      out[out.length - 1] = { ...prev, tokens: [...prev.tokens, ...l.tokens], raw: `${prev.raw} ${l.raw.trim()}` };
    } else out.push(l);
  }
  return out;
}

function buildBlocks(lines, diagnostics) {
  lines = joinContinuations(lines);
  let i = 0;
  const endsColon = (l) => isSym(l.tokens[l.tokens.length - 1], ':');
  function block(indent) {
    const out = [];
    while (i < lines.length) {
      const l = lines[i];
      if (l.indent < indent) break;
      if (l.indent > indent) {
        diagnostics.push(out.length && endsColon(out[out.length - 1])
          ? diag('TC104', l.line, 'This line is indented differently from the lines above it.', 'Use the same number of spaces for every line in a block (two per level).')
          : diag('TC102', l.line, 'This line is indented, but the line above does not end with ":", so nothing opens a block here.', 'Remove the extra spaces, or end the line above with ":".'));
        i++; continue;
      }
      const node = { line: l.line, tokens: l.tokens, raw: l.raw, children: [] };
      i++;
      if (endsColon(l)) {
        if (i < lines.length && lines[i].indent > indent) node.children = block(lines[i].indent);
        else diagnostics.push(diag('TC103', l.line, `"${l.raw}" ends with ":", so the lines under it should be indented.`, 'Indent the lines that belong to it by two spaces.'));
      }
      out.push(node);
    }
    return out;
  }
  return block(lines.length ? lines[0].indent : 0);
}

// ---------------------------------------------------------------- pass 1: names

/** The parts of a list of names written with commas (and, in a For each, "and"): a, b and c. */
function commaNames(ts, and = false) {
  const out = [[]];
  let depth = 0;
  for (const t of ts) {
    if (OPENS(t)) depth++; else if (CLOSES(t)) depth--;
    if (depth === 0 && (isSym(t, ',') || (and && isWord(t, 'and')))) out.push([]); else out[out.length - 1].push(t);
  }
  return out;
}

/** "below n" ends at n - 1: the last whole number that is below n. */
const lastBelow = (n, line) => ({ k: 'bin', op: '-', l: n, r: { k: 'num', text: '1', whole: true, line }, line });

/** Whether a step ends with the words "in heap order". */
const inHeapOrder = (ts) => ts.length > 3 && isWord(ts.at(-3), 'in') && isWord(ts.at(-2), 'heap') && isWord(ts.at(-1), 'order');
function splitTop(tokens, pred) {
  let depth = 0;
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    if (OPENS(t)) depth++;
    else if (CLOSES(t)) depth--;
    else if (depth === 0 && pred(t, k)) return k;
  }
  return -1;
}
function lastTop(tokens, pred) {
  let depth = 0, found = -1;
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    if (OPENS(t)) depth++;
    else if (CLOSES(t)) depth--;
    else if (depth === 0 && pred(t, k)) found = k;
  }
  return found;
}
const allWords = (ts) => ts.length > 0 && ts.every((t) => t.t === 'word');
// `a` on its own is a name (Python's `a`, `b`): "a at 1", "Set a to 3". Before another word it is still "a" the article.
const loneA = (ts) => ts.length === 1 && isWord(ts[0], 'a');
const reservedIn = (ts) => !loneA(ts) && ts.some((t) => RESERVED.has(t.lower));
const aName = (ts) => isWord(ts[0], 'a') && (ts.length === 1 || ts[1].t !== 'word' || A_THEN.has(ts[1].lower));
const stripArticle = (ts) => (aName(ts) ? ts : isWord(ts[0], 'the') || isWord(ts[0], 'a') || isWord(ts[0], 'an') ? ts.slice(1) : ts);
// After a name `a`: what may follow it (anything that is not a word, or a word that joins values).
const A_THEN = new Set(['at', 'is', 'are', 'and', 'or', 'otherwise', 'when', 'to', 'with', 'by', 'mod', 'plus', 'minus', 'times', 'divided', 'has', 'have', 'contains', 'starts', 'ends', 'sorted', 'reversed', 'joined', 'as', 'rounded', 'in', 'for', 'where', 'from', 'then', 'does', 'if', 'than', 'repeated', 'split', 'trimmed', 'shifted', 'xor', 'each', 'numbered', 'paired']);
const noColon = (ts) => (isSym(ts[ts.length - 1], ':') ? ts.slice(0, -1) : ts);

function collectNames(nodes, names) {
  const add = (kind, words) => {
    if (!words.length) return;
    if (kind === 'record') { names.records.add(keyOf(words)); return; }
    const cur = names.known.get(keyOf(words));
    if (!cur || cur === 'var') names.known.set(keyOf(words), kind);
  };
  // Names a value brings with it: `x * 2 for each x in xs`, also inside the {holes} of a text.
  const inValue = (ts, from) => {
    for (let k = from; k < ts.length; k++) {
      if (ts[k].t === 'str') { for (const p of ts[k].parts) if (p.tokens) inValue(p.tokens, 0); continue; }
      if (!forAt(ts, k)) continue;
      let j = k + 2;
      const run = [];
      while (ts[j] && !isWord(ts[j], 'in') && !isWord(ts[j], 'from') && (ts[j].t === 'word' || isSym(ts[j], ','))) run.push(ts[j++]);
      // x for each i below n: the name ends at "below" (where no "in" or "from" follows the words).
      const below = run.findIndex((t) => isWord(t, 'below'));
      if (below > 0 && !isWord(ts[j], 'in') && !isWord(ts[j], 'from') && allWords(run.slice(0, below))) add('var', run.slice(0, below));
      else if (ts[j] && run.length) for (const g of commaNames(run)) if (allWords(g)) add('var', g);
    }
  };
  for (const n of nodes) {
    const ts = n.tokens;
    const w0 = ts[0]?.t === 'word' ? ts[0].lower : '';
    inValue(ts, w0 === 'for' ? 2 : 0);
    if (w0 === 'set') {
      const k = splitTop(ts, (t) => isWord(t, 'to'));
      // Set a, b to b, a: several names at once.
      const several = commaNames(ts.slice(1, k < 0 ? ts.length : k));
      if (several.length > 1) { for (const g of several) { const w = stripArticle(g); if (allWords(w) && !reservedIn(w) && !names.known.has(keyOf(w))) add('var', w); } collectNames(n.children, names); continue; }
      const target = stripArticle(ts.slice(1, k < 0 ? ts.length : k));
      if (allWords(target) && !reservedIn(target) && !names.known.has(keyOf(target))) add('var', target);
    } else if (w0 === 'keep') {
      const k = splitTop(ts, (t) => isWord(t, 'at'));
      add('const', stripArticle(ts.slice(1, k < 0 ? ts.length : k)));
    } else if (w0 === 'store' && ts.some((t) => isWord(t, 'as'))) {
      const k = splitTop(ts, (t) => isWord(t, 'as'));
      add('const', stripArticle(ts.slice(1, k)));
    } else if (w0 === 'receive') {
      for (const p of paramGroups(ts.slice(1))) add('var', p.words);
    } else if (w0 === 'for' && isWord(ts[1], 'each')) {
      const k = splitTop(ts, (t) => isWord(t, 'in') || isWord(t, 'from'));
      const below = k < 0 ? splitTop(ts, (t) => isWord(t, 'below')) : -1; // For each i below n:
      const head = ts.slice(2, below > 2 ? below : k < 0 ? ts.length : k);
      for (const g of commaNames(head, true)) add('var', stripArticle(g));
    } else if (w0 === 'to' && isSym(ts[ts.length - 1], ':')) {
      // (`To grade with score:`: the inputs named on the "To" line, the way a call gives them, "grade with 95".)
      const withAt = ts.findIndex((t) => isWord(t, 'with'));
      const head = withAt > 1 ? ts.slice(1, withAt) : ts.slice(1, -1);
      add('func', head);
      if (head[0]) names.verbs.add(head[0].lower);
      const inputs = [];
      if (withAt > 1) {
        for (const p of paramGroups(ts.slice(withAt + 1, -1))) { add('var', p.words); inputs.push({ key: keyOf(p.words), text: p.words.map((x) => x.text).join(' '), defaultTokens: p.defaultTokens }); }
        names.funcInputs.set(keyOf(head), inputs);
        collectNames(n.children, names);
        continue;
      }
      // Its inputs, in order (for a call written with names): every Receive line at the top of the block.
      for (const c of n.children) {
        if (!isWord(c.tokens[0], 'receive')) break;
        for (const p of paramGroups(c.tokens.slice(1))) inputs.push({ key: keyOf(p.words), text: p.words.map((x) => x.text).join(' '), defaultTokens: p.defaultTokens });
      }
      names.funcInputs.set(keyOf(ts.slice(1, -1)), inputs);
    } else if ((w0 === 'a' || w0 === 'an') && isOneOf(ts)) {
      // A Payment is one of: its alternatives (Successful with amount as money) and their fields, and "which".
      const words = ts.slice(1, -4);
      add('record', words);
      const own = ['which'];
      const alts = [];
      for (const c of n.children) {
        const at = c.tokens.findIndex((t) => isWord(t, 'with'));
        const altWords = stripArticle(at < 0 ? c.tokens : c.tokens.slice(0, at));
        if (altWords.length) { alts.push(keyOf(altWords)); names.alts.set(keyOf(altWords), [...(names.alts.get(keyOf(altWords)) ?? []), keyOf(words)]); }
        if (at >= 0) for (const g of paramGroups(c.tokens.slice(at + 1))) if (g.words.length) { names.fields.add(keyOf(g.words)); own.push(keyOf(g.words)); }
      }
      names.fields.add('which');
      names.recordFields.set(keyOf(words), [...new Set(own)]);
      names.recordText.set(keyOf(words), words.map((x) => x.text).join(' '));
      names.altsOf.set(keyOf(words), alts);
    } else if ((w0 === 'a' || w0 === 'an') && isWord(ts[ts.length - 2], 'has')) {
      const words = ts.slice(1, -2);
      add('record', words);
      const own = [];
      for (const c of n.children) {
        const k = c.tokens.findIndex((t) => isWord(t, 'is') || isWord(t, 'are'));
        if (k > 0 && !isWord(c.tokens[0], 'never')) { names.fields.add(keyOf(c.tokens.slice(0, k))); own.push(keyOf(c.tokens.slice(0, k))); }
      }
      names.recordFields.set(keyOf(words), own);
      names.recordText.set(keyOf(words), words.map((x) => x.text).join(' '));
    } else if (opensBlock(ts)) {
      const k = splitTop(ts, (t) => isWord(t, 'as')); if (k > 0) add('var', ts.slice(k + 1, -1));
    } else if (w0 === 'use') {
      const k = ts.findIndex((t) => isWord(t, 'as'));
      if (k > 0) add('module', ts.slice(k + 1)); else if (ts[1]?.t === 'word') add('module', [ts[1]]);
    } else if (w0 === 'if' && keyOf(ts.slice(0, 3)) === 'if this fails') {
      add('var', [{ lower: 'error' }]);
    } else if (w0 === 'screen' && isSym(ts[ts.length - 1], ':')) {
      // A screen: its name (for "Show <screen>" and "opens <screen>") and its inputs, in order.
      const inputs = [];
      for (const c of n.children) {
        if (!isWord(c.tokens[0], 'receive')) break;
        for (const p of paramGroups(c.tokens.slice(1))) inputs.push({ key: keyOf(p.words), text: p.words.map((x) => x.text).join(' '), defaultTokens: p.defaultTokens });
      }
      const words = stripArticle(ts.slice(1, -1));
      names.screens.set(keyOf(words), { text: words.map((x) => x.text).join(' '), inputs });
    } else if (w0 === 'remember') {
      add('var', rememberName(ts.slice(1)));
    } else if (w0 === 'show' && keyOf(ts.slice(1, 5)) === 'a list with each') {
      const k = splitTop(ts, (t) => isWord(t, 'in'));
      add('var', ts.slice(5, k < 0 ? ts.length : k));
    }
    collectNames(n.children, names);
  }
}

// "coupon as text, starting at \"\"" / "count starting at 0": the name a Remember line declares.
function rememberName(ts) {
  const end = ts.findIndex((t) => isWord(t, 'as') || isWord(t, 'starting') || isSym(t, ','));
  return stripArticle(end < 0 ? ts : ts.slice(0, end));
}

// "total and member", "total as money, member as yes/no", "price and rate (7% if not given)"
/** "A Payment is one of:": a data type with alternatives. */
function isOneOf(ts) {
  const n = ts.length;
  return n >= 6 && isSym(ts[n - 1], ':') && isWord(ts[n - 2], 'of') && isWord(ts[n - 3], 'one') && isWord(ts[n - 4], 'is');
}

function paramGroups(ts) {
  const groups = [];
  let cur = [];
  let depth = 0;
  for (const [i, t] of ts.entries()) {
    if (isSym(t, '(')) depth++;
    if (isSym(t, ')')) depth--;
    // log as file to write and close: one input.
    const andClose = isWord(t, 'and') && isWord(ts[i + 1], 'close') && (i + 2 === ts.length || isSym(ts[i + 2], ',') || isWord(ts[i + 2], 'and')) && keyOf(cur.slice(-3)).match(/^file to (read|write)$/);
    if (depth === 0 && !andClose && (isSym(t, ',') || isWord(t, 'and'))) { if (cur.length) groups.push(cur); cur = []; } else cur.push(t);
  }
  if (cur.length) groups.push(cur);
  return groups.map((g) => {
    // A default: "(<value> if not given)" at the end of the input.
    let defaultTokens = null;
    if (isSym(g[g.length - 1], ')')) {
      let d = 0, open = -1;
      for (let i = g.length - 1; i >= 0; i--) { if (isSym(g[i], ')')) d++; if (isSym(g[i], '(')) { d--; if (d === 0) { open = i; break; } } }
      const inner = open >= 0 ? g.slice(open + 1, -1) : [];
      const n = inner.length;
      if (n > 3 && isWord(inner[n - 3], 'if') && isWord(inner[n - 2], 'not') && isWord(inner[n - 1], 'given')) { defaultTokens = inner.slice(0, -3); g = g.slice(0, open); }
    }
    const k = g.findIndex((t) => isWord(t, 'as'));
    const raw = k < 0 ? g : g.slice(0, k);
    return { words: stripArticle(raw), raw, typeTokens: k < 0 ? null : g.slice(k + 1), defaultTokens };
  });
}

// ---------------------------------------------------------------- expressions

class Stream {
  constructor(tokens, line) { this.ts = tokens; this.i = 0; this.line = line; }
  peek(k = 0) { return this.ts[this.i + k]; }
  next() { return this.ts[this.i++]; }
  done() { return this.i >= this.ts.length; }
  word(w) { if (isWord(this.peek(), w)) { this.i++; return true; } return false; }
  words(...ws) { if (ws.every((w, k) => isWord(this.peek(k), w))) { this.i += ws.length; return true; } return false; }
  sym(s) { if (isSym(this.peek(), s)) { this.i++; return true; } return false; }
  fail(msg, hint, code = 'TC105') { throw new CoreError(diag(code, this.line, msg, hint)); }
  expectSym(s, what) { if (!this.sym(s)) this.fail(`I expected "${s}" ${what}${this.peek() ? `, but found "${show(this.peek())}"` : ''}.`, null, 'TC108'); }
}
export const show = (t) => (t.t === 'word' ? t.text : t.t === 'sym' ? t.text : t.t === 'num' ? t.text : t.t === 'money' ? `$${t.text}` : t.t === 'percent' ? `${t.text}%` : t.t === 'poss' ? "'s" : '"…"');

export class ExprParser {
  constructor(names) { this.names = names; }

  parse(tokens, line, opts = {}) {
    const s = new Stream(tokens, line);
    if (s.done()) s.fail('A value is missing here.', null, 'TC108');
    const e = this.expr(s, opts);
    // "frobnicate with 1": a call of a "To" block that doesn't exist. Name it, rather than stopping at "with".
    if (!s.done() && e.k === 'name' && e.unknown && isWord(s.peek(), 'with')) {
      const funcs = [...this.names.known].filter(([, kind]) => kind === 'func').map(([key]) => key);
      const near = closest(e.name, funcs);
      s.fail(`I don't know a "To" block called "${e.text}".`, near ? `Did you mean "${near.replace(/_/g, ' ')}"?` : `Write one (To ${e.text}:), or check the spelling.`, 'TC201');
    }
    // any (x > 4 for each x in xs): the question goes first, then "for any" (or "for every").
    const asked = s.i > 0 && ['any', 'every', 'all'].includes(s.ts[s.i - 1]?.lower) && s.ts.slice(s.i).some((t) => isWord(t, 'for'));
    if (!s.done()) s.fail(`I understood the line up to "${show(s.peek())}", but not from there on.`, asked ? ANY_HINT : opts.extraHint ?? 'Check the spelling, or put parentheses around a part to group it.', 'TC112');
    return e;
  }

  expr(s, o = {}) {
    const inArg = o.inArg || (o.noAnd && !o.whole); // a value given to a function stops before these: `f with x when …`
    const line = s.line;
    let e = this.or(s, { ...o, inArg });
    if (inArg) return e;
    // a when c otherwise b: one of two values. (Without "otherwise" it is the one-line form of a statement.)
    if (isWord(s.peek(), 'when')) {
      const from = s.i;
      s.next();
      const cond = s.done() ? null : this.or(s, { inArg: false });
      if (cond && s.word('otherwise') && !s.done()) e = { k: 'when', cond, a: e, b: this.expr(s, { ...o, inValue: true }), line };
      else s.i = from;
    }
    if (!o.inValue && forAt(s.ts, s.i)) e = this.comp(s, e);
    return e;
  }
  /**
   * x * 2 for each x in xs where x > 1: a new list, one value for each item. "for any" and "for every" ask instead:
   * x > 3 for any x in xs is yes when one item fits. More "for each" parts go inside the first, as loops do.
   */
  comp(s, item) {
    const line = s.line;
    const clauses = [];
    let mode = null;
    while (forAt(s.ts, s.i)) {
      const word = s.ts[s.i + 1].lower;
      if (mode && word !== mode) s.fail(`Use one of "for each", "for any", or "for every" in one value, not "for ${mode}" and "for ${word}".`, null, 'TC108');
      mode = word;
      s.i += 2;
      const start = s.i;
      let vars, iter;
      try {
        const head = [];
        while (s.peek() && !isWord(s.peek(), 'in') && !isWord(s.peek(), 'from')) head.push(s.next());
        vars = commaNames(head, true).map((g) => nameWords(g, line, `"for ${word}"`));
        if (s.word('in')) iter = this.or(s, { noWhere: true });
        else if (s.word('from')) iter = this.counted(s, line);
        else s.fail(`Say what it goes through: for ${word} x in xs.`, null, 'TC108');
      } catch (problem) {
        // for each i below n: 0, 1, … n - 1. Only where the words were not understood before (a name of yours that
        // holds the word "below" keeps its meaning).
        let k = start;
        while (s.ts[k]?.t === 'word' && !isWord(s.ts[k], 'below')) k++;
        if (!(problem instanceof CoreError) || k === start || !isWord(s.ts[k], 'below')) throw problem;
        try { vars = [nameWords(s.ts.slice(start, k), line, `"for ${word}"`)]; } catch { throw problem; }
        s.i = k + 1;
        iter = this.countedBelow(s, line, { k: 'num', text: '0', whole: true, line });
      }
      const cond = s.word('where') ? this.or(s, {}) : null;
      clauses.push({ vars, iter, cond });
    }
    return { k: 'comp', mode, item, clauses, line };
  }
  /** from 1 to 10, from 10 down to 1, from 0 to n by 2: whole numbers in order (after "from"). */
  counted(s, line) {
    const part = { noAnd: true, inArg: true, noWhere: true };
    const lo = this.add(s, part);
    const down = s.word('down');
    if (!down && s.word('below')) return this.countedBelow(s, line, lo);
    if (!s.word('to')) s.fail('"from" needs "to": from 1 to 10.', null, 'TC108');
    const hi = this.add(s, part);
    const by = s.word('by') ? this.add(s, part) : null;
    return { k: 'fn', fn: 'counted', args: [lo, hi, by ?? { k: 'num', text: '1', whole: true, line }, { k: 'bool', v: down, line }], line };
  }
  /** below n, from 2 below n, from 0 below n by 2: whole numbers up to n - 1 (after "below"). */
  countedBelow(s, line, lo) {
    const part = { noAnd: true, inArg: true, noWhere: true };
    const hi = this.add(s, part);
    const by = s.word('by') ? this.add(s, part) : null;
    return { k: 'fn', fn: 'counted', args: [lo, lastBelow(hi, line), by ?? { k: 'num', text: '1', whole: true, line }, { k: 'bool', v: false, line }], line };
  }
  or(s, o) {
    let l = this.and(s, o);
    while (isWord(s.peek(), 'or')) { s.next(); l = { k: 'bin', op: 'or', l, r: this.and(s, o), line: s.line }; }
    return l;
  }
  and(s, o) {
    let l = this.not(s, o);
    while (!o.noAnd && isWord(s.peek(), 'and')) { s.next(); l = { k: 'bin', op: 'and', l, r: this.not(s, o), line: s.line }; }
    return l;
  }
  not(s, o) {
    if (s.word('not')) return { k: 'not', e: this.not(s, o), line: s.line };
    return this.cmp(s, o);
  }
  cmp(s, o) {
    const l = this.add(s, o);
    const t = s.peek();
    const line = s.line;
    if (t?.t === 'sym' && ['=', '==', '!=', '<', '<=', '>', '>='].includes(t.text)) {
      s.next();
      const op = { __proto__: null, '=': '==', '==': '==' }[t.text] ?? t.text;
      let middle = this.add(s, o);
      let e = { k: 'cmp', op, l, r: middle, line };
      // 0 < requested <= available. Only repeat a plain value, never a call or a read.
      while (ordered(t) && ordered(s.peek())) {
        if (!['name', 'num', 'money', 'percent'].includes(middle.k) || this.asks(middle))
          s.fail('The middle of a comparison needs a name or a number.', 'Set the value once, then test it. For example, Set n to the count of items, then ask 0 < n <= 5.', 'TC108');
        const next = s.next().text, left = { ...middle };
        middle = this.add(s, o);
        e = { k: 'bin', op: 'and', l: e, r: { k: 'cmp', op: next, l: left, r: middle, line }, line };
      }
      return e;
    }
    // node exists: the same as node is not nothing (a name of yours that is "exists" stays a name: it is read before this).
    if (isWord(t, 'exists') && !this.names.known.has('exists')) { s.next(); return { k: 'isNothing', e: l, neg: true, line }; }
    if (s.word('equals')) return { k: 'cmp', op: '==', l, r: this.add(s, o), line };
    if (s.word('contains')) return { k: 'contains', l, r: this.add(s, o), line };
    if (s.words('starts', 'with')) return { k: 'affix', end: false, l, r: this.add(s, o), line };
    if (s.words('ends', 'with')) return { k: 'affix', end: true, l, r: this.add(s, o), line };
    for (const way of ['start', 'end']) if (s.words('does', 'not', way, 'with')) return { k: 'not', e: { k: 'affix', end: way === 'end', l, r: this.add(s, o), line }, line };
    if (s.words('does', 'not', 'contain')) return { k: 'not', e: { k: 'contains', l, r: this.add(s, o), line }, line };
    if (isWord(t, 'is') || isWord(t, 'are')) {
      s.next();
      const neg = s.word('not');
      const wrap = (e) => (neg ? { k: 'not', e, line } : e);
      for (const [ws, op] of RELATIONS) if (s.words(...ws)) {
        let e = { k: 'cmp', op, l, r: this.add(s, o), line };
        // age is at least 18 and less than 65: the same value, asked about again.
        while (!neg && isWord(s.peek(), 'and')) {
          const next = RELATIONS.find(([w, op]) => op !== '==' && w.every((x, i) => isWord(s.peek(i + 1), x)));
          if (!next) break;
          // A second condition such as "and below target is yes" can start with a name.
          if (next[0].length === 1 && l.k !== 'hole') {
            const run = [];
            for (let i = 1; isWord(s.peek(i)) && !RESERVED.has(s.peek(i).lower); i++) run.push(s.peek(i));
            if (this.longest(run, (key) => this.names.known.has(key))) break;
          }
          if (this.asks(l)) s.fail('A value that a function works out can be asked about once here: the function would run twice.', 'Set a name to it first, then ask about the name.', 'TC108');
          s.i += 1 + next[0].length;
          e = { k: 'bin', op: 'and', l: e, r: { k: 'cmp', op: next[1], l: JSON.parse(JSON.stringify(l)), r: this.add(s, o), line }, line };
        }
        return wrap(e);
      }
      // due is before today, paid on is after due: two dates (a name of yours that starts with the word comes first).
      for (const way of ['before', 'after']) if (isWord(s.peek(), way) && s.peek(1)) {
        const run = []; for (let j = s.i; s.ts[j]?.t === 'word' && !RESERVED.has(s.ts[j].lower); j++) run.push(s.ts[j]);
        if (this.longest(run, (key) => this.names.known.has(key))) break;
        s.next();
        return wrap({ k: 'cmp', op: way === 'before' ? '<' : '>', dates: way, l, r: this.add(s, o), line });
      }
      if (s.word('nothing')) return { k: 'isNothing', e: l, neg, line };
      // x is the same one as y: the very same record, list, or map, not only one that holds the same.
      if (isWord(s.peek(), 'the') && s.words('the', 'same', 'one', 'as')) return wrap({ k: 'fn', fn: 'sameOne', args: [l, this.add(s, o)], line });
      // x is the same list as y: the very same list (changing one changes the other); both must be lists.
      if (isWord(s.peek(), 'the') && s.words('the', 'same', 'list', 'as')) return wrap({ k: 'fn', fn: 'sameOne', kind: 'list', args: [l, this.add(s, o)], line });
      // ch is a digit, ch is a letter (unless the program has a record of that name)
      for (const what of ['digit', 'letter']) if (isWord(s.peek(), 'a') && isWord(s.peek(1), what) && !this.names.records.has(what) && !this.names.known.has(what)) { s.i += 2; return wrap({ k: 'fn', fn: what === 'digit' ? 'isDigit' : 'isLetter', args: [l], line }); }
      for (const adj of ['empty', 'positive', 'negative', 'zero']) {
        if (isWord(s.peek(), adj) && (s.i + 1 >= s.ts.length || isWord(s.ts[s.i + 1], 'for') || !(s.ts[s.i + 1].t === 'word' && !RESERVED.has(s.ts[s.i + 1].lower)))) { s.next(); return wrap({ k: 'adj', adj, e: l, line }); }
      }
      if (s.word('between')) {
        const lo = this.add(s, o);
        if (!s.word('and')) s.fail('"is between" needs "and": is between 1 and 10.', null, 'TC108');
        const hi = this.add(s, o);
        return wrap({ k: 'between', e: l, lo, hi, line });
      }
      if (s.word('in')) return wrap({ k: 'contains', l: this.add(s, o), r: l, line });
      if (s.done()) s.fail('Something is missing after "is".', 'For example: is 10, is at least 18, is nothing, is empty.', 'TC108');
      // payment is successful: which alternative of a data type it is (a name of a value comes first).
      if (this.names.alts?.size && s.peek()?.t === 'word') {
        const run = []; for (let j = s.i; s.ts[j]?.t === 'word' && !RESERVED.has(s.ts[j].lower); j++) run.push(s.ts[j]);
        const ak = this.longest(run, (key) => this.names.alts.has(key));
        if (ak && !this.longest(run, (key) => this.names.known.has(key))) {
          s.i += ak;
          return wrap({ k: 'isAlt', e: l, alt: keyOf(run.slice(0, ak)), text: run.slice(0, ak).map((x) => x.text).join(' '), col: run[0].col, line });
        }
      }
      return { k: 'cmp', op: neg ? '!=' : '==', l, r: this.add(s, o), line };
    }
    return l;
  }
  /** Does working this value out run one of the program's own functions, or take something out of a list? */
  asks(e) {
    if (!e || typeof e !== 'object') return false;
    if (Array.isArray(e)) return e.some((x) => this.asks(x));
    return ['call', 'callValue', 'new'].includes(e.k) || (e.k === 'name' && this.names.known.get(e.name) === 'func') || (e.k === 'fn' && /^take/.test(e.fn)) || Object.values(e).some((x) => this.asks(x));
  }
  add(s, o) {
    let l = this.mul(s, o);
    for (;;) {
      const t = s.peek();
      if (isSym(t, '+') || isWord(t, 'plus')) { s.next(); l = { k: 'bin', op: '+', l, r: this.mul(s, o), line: s.line }; }
      else if (isSym(t, '-') || isWord(t, 'minus')) { s.next(); l = { k: 'bin', op: '-', l, r: this.mul(s, o), line: s.line }; }
      else return l;
    }
  }
  mul(s, o) {
    let l = this.unary(s, o);
    for (;;) {
      const t = s.peek();
      if (isWord(t, 'rounded') && ['down', 'up'].includes(s.peek(1)?.lower)) l = this.roundedTo(s, l);
      else if (isWord(t, 'rounded') && isWord(s.peek(1), 'to')) { const places = this.placesAhead(s); if (places == null) return l; l = { k: 'round', e: l, places, line: s.line }; }
      else if (isSym(t, '*') || isWord(t, 'times')) { s.next(); l = { k: 'bin', op: '*', l, r: this.unary(s, o), line: s.line }; }
      else if (isSym(t, '/')) { s.next(); l = this.wholeDivision(s, { k: 'bin', op: '/', l, r: this.unary(s, o), line: s.line }); }
      else if (isWord(t, 'divided') && isWord(s.peek(1), 'by')) { s.i += 2; l = this.wholeDivision(s, { k: 'bin', op: '/', l, r: this.unary(s, o), line: s.line }); }
      else if (isWord(t, 'bits') && ['and', 'or', 'xor'].includes(s.peek(1)?.lower)) { const fn = { and: 'bitAnd', or: 'bitOr', xor: 'bitXor' }[s.peek(1).lower]; s.i += 2; l = { k: 'fn', fn, args: [l, this.unary(s, o)], line: s.line }; }
      else if (isWord(t, 'shifted') && ['left', 'right'].includes(s.peek(1)?.lower) && isWord(s.peek(2), 'by')) { const fn = s.peek(1).lower === 'left' ? 'shiftLeft' : 'shiftRight'; s.i += 3; l = { k: 'fn', fn, args: [l, this.unary(s, o)], line: s.line }; }
      else if (isWord(t, 'mod')) { s.next(); l = { k: 'bin', op: 'mod', l, r: this.unary(s, o), line: s.line }; }
      else return l;
    }
  }
  /**
   * Whole-number division, said right after the division it belongs to: `a / b without the remainder` drops the
   * fraction (toward zero: -7 / 2 is -3), `a / b rounded down` rounds down (-7 / 2 is -4). Plain / stays exact.
   */
  wholeDivision(s, e) {
    if (s.words('without', 'the', 'remainder')) e.op = 'div';
    else if (s.words('rounded', 'down')) e.op = 'floordiv';
    // (-7 / 2 rounded up is the other side of 7 / 2 rounded down.)
    else if (s.words('rounded', 'up')) return { k: 'neg', e: { ...e, op: 'floordiv', l: { k: 'neg', e: e.l, line: e.line } }, line: e.line };
    return e;
  }
  /** `x rounded to 2 places`, `x rounded to cents`: "round x to 2 places", said after the value. Null when it is not that. */
  placesAhead(s) {
    const n = s.peek(2), k = isWord(s.peek(3), 'decimal') ? 4 : 3;
    if (isWord(n, 'cents')) { s.i += 3; return { k: 'num', text: '2', whole: true, line: s.line }; }
    if (n?.t !== 'num' || !['place', 'places'].includes(s.peek(k)?.lower)) return null;
    s.i += 2; const places = this.unary(s, {}); s.i += k - 2; return places;
  }
  /** A number to the whole number below it or above it: `x rounded down`, `x rounded up`. */
  roundedTo(s, e) {
    const mode = s.words('rounded', 'down') ? 'down' : s.words('rounded', 'up') ? 'up' : s.fail('Say "rounded down" or "rounded up" (and "the whole part of x" drops the part after the point).');
    return { k: 'round', e, places: null, mode, line: s.line };
  }
  unary(s, o) {
    if (s.sym('-')) return { k: 'neg', e: this.unary(s, o), line: s.line };
    const e = this.postfix(s, o);
    // 2 ** 10: to the power of.
    if (isSym(s.peek(), '**')) { s.next(); return { k: 'fn', fn: 'power', args: [e, this.unary(s, o)], line: s.line }; }
    return e;
  }
  postfix(s, o) {
    const first = s.peek();
    let e = this.primary(s, o);
    for (;;) {
      const t = s.peek();
      if (t?.t === 'poss') {
        s.next();
        // A field called a (self's a, as in Python's self.a), when a value's end or a joining word follows it.
        const aField = isWord(s.peek(), 'a') && (!s.peek(1) || s.peek(1).t !== 'word' || A_THEN.has(s.peek(1).lower));
        const run = aField ? [s.next()] : this.wordRun(s);
        if (!run.length) s.fail(`I expected a field name after "'s".`, null, 'TC108');
        // (A field no "has" names yet ends before "when": node's left when key is 3 otherwise 5.)
        const when = run.findIndex((w, n) => n > 0 && w.lower === 'when');
        const k = this.longest(run, (key) => this.names.fields.has(key)) || (when > 0 ? when : run.length);
        s.i -= run.length - k;
        e = { k: 'field', obj: e, name: keyOf(run.slice(0, k)), text: run.slice(0, k).map((w) => w.text).join(' '), col: run[0].col, line: s.line };
      } else if (isWord(t, 'with') && !o.noWith && ['field', 'paren', 'callValue'].includes(e.k)) {
        // self's less with a and b, (steps at 1) with x: the function a field or an entry holds, called.
        s.next();
        e = { k: 'callValue', f: e, args: this.withArgs(s), line: s.line };
      } else if (isWord(t, 'at') && !isWord(s.peek(1), 'least') && !isWord(s.peek(1), 'most')) {
        s.next();
        // scores at index i: the position counted from 0 (index 0 is the first), for numbers that come counted that
        // way; it is the same checked step as scores at (i + 1). A value of yours named index keeps its meaning.
        if (this.zeroBased(s)) {
          const col = s.peek().col; s.next();
          let i = this.unary(s, { ...o, noAnd: true });
          // board at index r at index c: each "at" belongs to the board (r has no positions), as in board at 2 at 3.
          const more = [];
          while (i.k === 'at' && !i.dflt) { more.unshift(i.key); i = i.obj; }
          e = { k: 'at', obj: e, key: { k: 'bin', op: '+', l: i, r: { k: 'num', text: '1', whole: true, line: s.line }, index: true, col, line: s.line }, dflt: null, line: s.line };
          for (const key of more) e = { k: 'at', obj: e, key, dflt: null, line: s.line };
          if (s.word('otherwise')) e.dflt = this.unary(s, { ...o, noAnd: true });
          continue;
        }
        const key = this.unary(s, { ...o, noAnd: true });
        let dflt = null;
        if (s.word('otherwise')) dflt = this.unary(s, { ...o, noAnd: true });
        // grid at (r + 1) at (c + 1), grid at 2 at 3: a number has no entries, so this is the entry of an entry.
        const isNumber = (x) => x.k === 'num' || (x.k === 'paren' && (['bin', 'num', 'neg'].includes(x.e.k) || (x.e.k === 'op' && x.e.op === 'count')));
        let k1 = key;
        while (k1.k === 'at' && isNumber(k1.obj)) { e = { k: 'at', obj: e, key: k1.obj, dflt: null, line: s.line }; dflt ??= k1.dflt; k1 = k1.key; }
        e = { k: 'at', obj: e, key: k1, dflt, line: s.line };
      } else if (isWord(t, 'as')) {
        s.next();
        e = { k: 'conv', e, type: this.typeRef(s), line: s.line };
      } else if (isWord(t, 'where') && !o.noWhere) {
        s.next();
        e = { k: 'where', list: e, cond: this.or(s, { ...o, stopSorted: true }), line: s.line };
      } else if (isWord(t, 'sorted') && isWord(s.peek(1), 'by')) {
        s.i += 2;
        // sorted by (-it): by a value worked out from each item.
        if (isSym(s.peek(), '(') || isSym(s.peek(), '[')) {
          const key = this.primary(s, {});
          const down = s.word('descending') ? true : (s.word('ascending'), false);
          e = { k: 'sortedKey', list: e, cond: key, desc: down, line: s.line };
          continue;
        }
        const run = this.wordRun(s);
        if (!run.length) s.fail('"sorted by" needs a field: sorted by date.', null, 'TC108');
        const desc = s.word('descending') ? true : (s.word('ascending'), false);
        e = { k: 'sorted', list: e, by: keyOf(run), text: run.map((w) => w.text).join(' '), desc, line: s.line };
      } else if (isWord(t, 'sorted')) {
        // "xs sorted" / "xs sorted descending": the values themselves, smallest first.
        s.next();
        const desc = s.word('descending') ? true : (s.word('ascending'), false);
        e = { k: 'sortedValues', list: e, desc, line: s.line };
      } else if (isWord(t, 'reversed')) {
        s.next();
        e = { k: 'fn', fn: 'reversed', args: [e], line: s.line };
      } else if (t?.t === 'word' && DATE_STEPS.has(t.lower) && (isWord(s.peek(1), 'after') || isWord(s.peek(1), 'before'))) {
        // 3 days after due, 1 month before due: another date. "1 day after 1 month after start" works from the right.
        s.next(); const word = (x) => ({ k: 'str', parts: [x], line: s.line }), way = s.next().lower;
        return { k: 'fn', fn: 'movedDate', args: [e, word(t.lower.replace(/s$/, '')), word(way), this.postfix(s, { ...o, noAnd: true })], line: s.line };
      } else if (isWord(t, 'separate') && s.peek(1) && !isSym(s.peek(1), ')') && !isSym(s.peek(1), ']') && !isSym(s.peek(1), ',')) {
        // n separate lists: a list of n new empty lists (also sets, maps), each one its own, so a change to one leaves
        // the others alone. n separate ([0] * m): the value after it is worked out n times, a new one each time.
        s.next();
        const made = { lists: () => ({ k: 'list', items: [], line: s.line }), maps: () => ({ k: 'map', items: [], line: s.line }), sets: () => ({ k: 'fn', fn: 'setOf', args: [{ k: 'list', items: [], line: s.line }], line: s.line }) }[s.peek().t === 'word' ? s.peek().lower : ''];
        const item = made ? (s.next(), made()) : this.unary(s, { ...o, noAnd: true });
        const one = { k: 'num', text: '1', whole: true, line: s.line };
        // (The counter's name, "a separate", is one no program can write: a name never starts with "a".)
        e = { k: 'comp', mode: 'each', item, clauses: [{ vars: [{ name: 'a separate', text: 'a separate', col: t.col }], iter: { k: 'fn', fn: 'counted', args: [one, e, one, { k: 'bool', v: false, line: s.line }], line: s.line }, cond: null }], line: s.line };
      } else if (isWord(t, 'numbered')) {
        // For each i, x in xs numbered: each item with its position, from 1 (or "numbered from 0").
        s.next();
        e = { k: 'fn', fn: 'numbered', args: [e, s.word('from') ? this.unary(s, { ...o, noAnd: true }) : { k: 'num', text: '1', whole: true, line: s.line }], line: s.line };
      } else if (isWord(t, 'paired') && isWord(s.peek(1), 'with')) {
        s.i += 2;
        e = { k: 'fn', fn: 'paired', args: [e, this.unary(s, { ...o, noAnd: true })], line: s.line };
      } else if (isWord(t, 'joined') && isWord(s.peek(1), 'with')) {
        s.i += 2;
        e = { k: 'joined', list: e, sep: this.unary(s, { ...o, noAnd: true }), line: s.line };
      } else if (isWord(t, 'split') && isWord(s.peek(1), 'at')) {
        s.i += 2;
        e = { k: 'splitAt', text: e, sep: this.unary(s, { ...o, noAnd: true }), line: s.line };
      } else if (isWord(t, 'replacing')) {
        s.next();
        const from = this.unary(s, { ...o, noAnd: true, noWith: true });
        if (!s.word('with')) s.fail('"replacing" needs "with": name replacing "-" with " ".', null, 'TC108');
        e = { k: 'replacing', text: e, from, to: this.unary(s, { ...o, noAnd: true }), line: s.line };
      } else if (isSym(t, '.') && s.peek(1)?.t === 'word') {
        s.next();
        const name = s.next(), attr = name.text, open = isSym(s.peek(), '(') ? s.peek() : null;
        let args = null;
        if (open) args = this.parenArgs(s);
        e = { k: 'dot', obj: e, attr, args, line: s.line };
        // Where it is written (columns from 1, end not included), for a fix that replaces exactly it. Not enumerable:
        // the tree compares and prints as before.
        const last = s.ts[s.i - 1];
        if (first?.col && last?.col && first.line === last.line) Object.defineProperty(e, 'span', { value: { line: first.line, col: first.col, dot: t.col, open: open?.col ?? null, end: last.col + (last === name ? attr.length : 1) } });
      } else return e;
    }
  }

  // words that may form a name (stops at reserved words and non-words)
  wordRun(s) {
    const run = [];
    while (s.peek()?.t === 'word' && !RESERVED.has(s.peek().lower) && !forAt(s.ts, s.i)) run.push(s.next());
    return run;
  }
  // Does a known field name start k tokens ahead? (So "," inside a list is not read as "and the next field".)
  fieldAhead(s, k) {
    const run = [];
    for (let j = s.i + k; s.ts[j]?.t === 'word' && !RESERVED.has(s.ts[j].lower); j++) run.push(s.ts[j]);
    return this.longest(run, (key) => this.names.fields.has(key)) > 0;
  }
  longest(run, ok) {
    for (let k = run.length; k > 0; k--) if (ok(keyOf(run.slice(0, k)))) return k;
    return 0;
  }
  parenArgs(s) {
    s.expectSym('(', 'to start the values');
    const args = [];
    if (s.sym(')')) return args;
    for (;;) {
      args.push(this.expr(s, {}));
      if (s.sym(')')) return args;
      s.expectSym(',', 'between values');
    }
  }
  /** The values after "with". most: in a list, how many the function takes, when known: [h with p, h with q] is two
   * calls, as a comma after the last value it takes starts the next item (one more value would be refused anyway). */
  withArgs(s, most = Infinity) {
    const args = [this.expr(s, { noAnd: true })];
    while (args.length < most || !isSym(s.peek(), ',') ? (s.sym(',') ? (s.word('and'), true) : s.word('and')) : false) args.push(this.expr(s, { noAnd: true }));
    return args;
  }

  typeRef(s) {
    const t = this.oneKind(s);
    // a Node or nothing
    if (isWord(s.peek(), 'or') && isWord(s.peek(1), 'nothing')) { s.i += 2; return t.k === 'optional' ? t : { k: 'optional', of: t }; }
    return t;
  }
  /** The name of an open file. */
  fileName(s, line) {
    const run = this.wordRun(s); if (!run.length) s.fail('The name of an open file is missing here.', null, 'TC108');
    const k = this.longest(run, (key) => this.names.known.has(key)) || run.length; s.i -= run.length - k;
    return { k: 'name', name: keyOf(run.slice(0, k)), text: run.slice(0, k).map((x) => x.text).join(' '), col: run[0].col, line };
  }
  oneKind(s) {
    s.word('a'); s.word('an');
    const t = s.next();
    if (!t || t.t !== 'word') s.fail('A kind of value is missing (number, whole number, text, yes/no, money, date, list, map, or a record name).', null, 'TC306');
    const w = t.lower;
    // log as file to write; log as file to write and close (then this function is the one that closes it).
    if (w === 'file' && isWord(s.peek(), 'to') && (isWord(s.peek(1), 'read') || isWord(s.peek(1), 'write'))) {
      const mode = s.peek(1).lower; s.i += 2;
      const own = isWord(s.peek(), 'and') && isWord(s.peek(1), 'close'); if (own) s.i += 2;
      return { k: 'file', mode, own };
    }
    if (w === 'optional') return { k: 'optional', of: this.typeRef(s) };
    if (w === 'whole' && (s.word('number') || s.word('numbers'))) return { k: 'whole' };
    if (w === 'yes' && s.word('or') && s.word('no')) return { k: 'bool' };
    if (w === 'list') { if (s.word('of')) return { k: 'list', of: this.typeRef(s) }; return { k: 'list', of: { k: 'unknown' } }; }
    if (w === 'anything') return { k: 'unknown' };
    if (w === 'set') return { k: 'set', of: s.word('of') ? this.typeRef(s) : { k: 'unknown' } };
    // q is queue, q is queue of whole numbers (a record of yours called Queue keeps the word).
    if (w === 'queue' && !this.names.records.has('queue')) return { k: 'queue', of: s.word('of') ? this.typeRef(s) : { k: 'unknown' } };
    if (w === 'map') { if (s.word('of')) { const key = this.typeRef(s); if (!s.word('to')) s.fail('"map of" needs "to": map of text to number.', null, 'TC306'); return { k: 'map', key, of: this.typeRef(s) }; } return { k: 'map', key: { k: 'unknown' }, of: { k: 'unknown' } }; }
    const simple = { __proto__: null, number: 'number', numbers: 'number', text: 'text', texts: 'text', 'yes/no': 'bool', money: 'money', date: 'date', integer: 'whole' }[w];
    if (simple) return { k: simple };
    if (w === 'dates' && !this.names.records.has('dates')) return { k: 'date' };
    if (w === 'function' && !this.names.records.has('function')) return { k: 'function' };
    const run = [t, ...this.wordRun(s)];
    const k = this.longest(run, (key) => this.names.records.has(key)) || this.longest(run, (key) => oneOf(key).some((x) => this.names.records.has(x)));
    if (!k) s.fail(`I don't know the kind of value "${run.map((x) => x.text).join(' ')}".`, 'Kinds: number, whole number, text, yes/no, money, date, list of …, map of … to …, optional …, or a record you defined with "A … has:".', 'TC306');
    s.i -= run.length - k;
    const key = keyOf(run.slice(0, k));
    return { k: 'record', name: oneOf(key).find((x) => this.names.records.has(x)) ?? key.replace(/s$/, ''), col: run[0].col, line: s.line };
  }

  /** The fields a record is built with: with name "Ann" and balance $10 (none without "with"). */
  recordFields(s, line) {
    const fields = [];
    if (s.word('with')) {
      do {
        const fr = this.wordRun(s);
        if (!fr.length) s.fail(`I expected a field name after "with" (for example: with name "Ann").`, null, 'TC108');
        const fk = this.longest(fr, (key) => this.names.fields.has(key)) || fr.length;
        s.i -= fr.length - fk;
        fields.push({ name: keyOf(fr.slice(0, fk)), text: fr.slice(0, fk).map((x) => x.text).join(' '), e: this.expr(s, { noAnd: true }), line });
      } while ((isSym(s.peek(), ',') || isWord(s.peek(), 'and')) && this.fieldAhead(s, 1) && s.next());
    }
    return fields;
  }

  /**
   * Part of a list or text, and taking from a list:
   *   items 2 to 4 of xs      items 2 to the end of xs      the first 3 of xs      the last 3 of xs
   *   the first taken from xs      the smallest taken from xs      item 2 taken from xs      the position of x in xs
   * Null when the words are something else (a value called "items", "first", "item"), with nothing read.
   */
  partOf(s, w, o, line) {
    const from = s.i;
    const back = () => { s.i = from; return null; };
    const num = (text) => ({ k: 'num', text, whole: true, line });
    if (['first', 'last', 'smallest', 'largest'].includes(w) && isWord(s.peek(1), 'taken') && isWord(s.peek(2), 'from')) {
      s.i += 3;
      const list = this.unary(s, o);
      // the smallest taken from h in heap order: h keeps heap order (the smallest first), and only one path of it is
      // compared. "after adding x" puts x in first; "before adding x" puts it in after.
      // (count of the smallest taken from xs in heap order, where "heap order" is a list of yours: the count in that list, as before.)
      if (w === 'smallest' && !(o.beforeIn && this.names.known.has('heap order'))) {
        if (s.words('in', 'heap', 'order')) return { k: 'fn', fn: 'takeHeap', args: [list], line };
        const when = isWord(s.peek(1), 'adding') && ['after', 'before'].includes(s.peek()?.lower) ? s.peek().lower : null;
        if (when) {
          s.i += 2; const x = this.add(s, { ...o, noAnd: true, inArg: 'in' });
          if (!s.words('in', 'heap', 'order')) s.fail(`"${when} adding" is for a list in heap order: the smallest taken from h ${when} adding x in heap order.`, null, 'TC108');
          return { k: 'fn', fn: when === 'after' ? 'takeHeapAfter' : 'takeHeapBefore', args: [list, x], line };
        }
      }
      return { k: 'fn', fn: { first: 'takeFirst', last: 'takeLast', smallest: 'takeSmallest', largest: 'takeLargest' }[w], args: [list], line };
    }
    // the remainder of a / b: what is left after a / b without the remainder (with a's sign: the remainder of -7 / 2 is -1).
    if (w === 'remainder' && isWord(s.peek(1), 'of')) {
      s.i += 2; const l = this.unary(s, o); if (!s.sym('/')) s.fail('"the remainder of" needs a division after it: the remainder of 7 / 2'); const r = this.unary(s, o);
      return { k: 'bin', op: 'rem', l, r, line };
    }
    if (w === 'whole' && isWord(s.peek(1), 'part') && isWord(s.peek(2), 'of')) { s.i += 3; return { k: 'fn', fn: 'wholePart', args: [this.unary(s, o)], line }; }
    if (w === 'position' && isWord(s.peek(1), 'of')) {
      s.i += 2;
      const what = this.add(s, { noAnd: true, inArg: true, beforeIn: true });
      if (!s.word('in')) return back();
      return { k: 'fn', fn: 'positionOf', args: [what, this.unary(s, o)], line };
    }
    if (!['items', 'item', 'first', 'last'].includes(w) || !s.peek(1) || isWord(s.peek(1), 'of')) return null;
    const next = s.peek(1);
    if (!(next.t === 'num' || isSym(next, '(') || isSym(next, '-') || (next.t === 'word' && (!RESERVED.has(next.lower) || next.lower === 'the')))) return null;
    // A name that starts with the word ("first name", "items left") is that name.
    const run = []; for (let j = s.i; s.ts[j]?.t === 'word' && !RESERVED.has(s.ts[j].lower); j++) run.push(s.ts[j]);
    if (this.longest(run, (key) => this.names.known.has(key) || this.names.fields.has(key)) > 1) return null;
    s.next();
    let a;
    if (w === 'item') {
      // item j taken from xs: the words up to "taken" say which item.
      const to = s.ts.findIndex((x, i) => i > s.i && isWord(x, 'taken') && isWord(s.ts[i + 1], 'from'));
      if (to < 0) return back();
      const all = s.ts;
      s.ts = all.slice(0, to);
      try { a = this.add(s, { noAnd: true, inArg: true }); if (!s.done()) { s.ts = all; return back(); } } catch (e) { s.ts = all; if (e instanceof CoreError) return back(); throw e; }
      s.ts = all;
    } else try { a = this.add(s, { noAnd: true, inArg: true }); } catch (e) { if (e instanceof CoreError) return back(); throw e; }
    if (w === 'first' || w === 'last') {
      if (!s.word('of')) return back();
      return { k: 'fn', fn: w === 'first' ? 'firstOf' : 'lastOf', args: [a, this.unary(s, o)], line };
    }
    if (w === 'item') {
      if (!s.words('taken', 'from')) return back();
      return { k: 'fn', fn: 'takeAt', args: [a, this.unary(s, o)], line };
    }
    if (!s.word('to')) return back();
    let b = null;
    if (s.words('the', 'end')) b = { k: 'nothing', line };
    else { try { b = this.add(s, { noAnd: true, inArg: true }); } catch (e) { if (e instanceof CoreError) return back(); throw e; } }
    if (!s.word('of')) return back();
    return { k: 'fn', fn: 'slice', args: [a, b, this.unary(s, o)], line };
  }

  /**
   * Whether "at" is followed by "index <value>", a position counted from 0. Not when the words are a name of yours
   * ("index", "index count") on their own: then the name is the position, as it always was. A name index followed by
   * another value ("index i") was never a whole step before, so it means the position counted from 0 there too.
   */
  zeroBased(s) {
    if (!isWord(s.peek(), 'index')) return false;
    const next = s.peek(1);
    if (!next) return false;
    const run = []; for (let j = s.i; s.ts[j]?.t === 'word' && !RESERVED.has(s.ts[j].lower); j++) run.push(s.ts[j]);
    const own = this.longest(run, (key) => this.names.known.has(key));
    if (own > 1) return false;
    if (next.t === 'num' || (next.t === 'sym' && next.text === '(')) return true;
    if (next.t === 'sym' && next.text === '-') return !own;
    return next.t === 'word' && (!RESERVED.has(next.lower) || (next.lower === 'a' && this.names.known.has('a')));
  }
  primary(s, o) {
    const t = s.peek();
    const line = s.line;
    const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
    // the answer from GET "https://…" [with <value>] [as <Kind>]: call another service over HTTP.
    if (isWord(t, 'answer') && isWord(s.peek(1), 'from') && METHODS.includes(s.peek(2)?.lower)) {
      s.i += 2;
      const method = s.next().text.toUpperCase();
      const url = this.primary(s, { ...o, noAnd: true, noWith: true });
      let body = null, as = null, using = null;
      if (s.word('with')) {
        body = this.expr(s, { ...o, noAnd: true });
        // "with charge as Receipt": the "as" belongs to the call (what the answer is), not to the value sent.
        if (body.k === 'conv' && body.type) { as = body.type; body = body.e; }
      }
      // using key [in header "X-Api-Key"]: a secret sent with the call, as its sign-in token (Authorization: Bearer)
      // or in the header named. One term, so "key in header" is never read as "key is in a list".
      if (!as && s.word('using')) {
        const value = this.primary(s, { ...o, noAnd: true });
        let header = null;
        if (isWord(s.peek(), 'in') && isWord(s.peek(1), 'header')) {
          s.i += 2;
          const h = s.peek();
          if (h?.t !== 'str' || h.parts.some((x) => typeof x !== 'string')) throw new CoreError(diag('TC105', line, 'The header is named in quotes, written out: using key in header "X-Api-Key".'));
          s.next();
          header = h.parts.join('');
        }
        using = { value, header };
      }
      if (!as && s.word('as')) as = this.typeRef(s);
      return { k: 'httpCall', method, url, body, as, using, line };
    }
    // the function double: the function itself, kept as a value (its name alone would call it).
    if (isWord(t, 'function')) {
      const run = [];
      for (let j = s.i + 1; s.ts[j]?.t === 'word' && !RESERVED.has(s.ts[j].lower); j++) run.push(s.ts[j]);
      const k = this.longest(run, (key) => this.names.known.get(key) === 'func');
      // (A value the program itself named "function double" keeps its meaning.)
      const own = this.longest([t, ...run], (key) => ['var', 'const'].includes(this.names.known.get(key)));
      if (k && own <= k) { s.i += 1 + k; return { k: 'funcValue', name: keyOf(run.slice(0, k)), text: run.slice(0, k).map((x) => x.text).join(' '), col: run[0].col, line }; }
    }
    // the secret "PAYMENT_KEY": a secret read from the environment while the program runs. Its name is written out,
    // so anyone reading the program (and thunder security) can list every secret it uses.
    if (isWord(t, 'secret') && s.peek(1)?.t === 'str') {
      s.next();
      const n = s.next();
      if (n.parts.some((x) => typeof x !== 'string') || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(n.parts.join(''))) {
        throw new CoreError(diag('TC105', line, 'A secret is named by its environment variable, written out: the secret "PAYMENT_KEY" (letters, digits, and _).'));
      }
      return { k: 'secret', name: n.parts.join(''), line };
    }
    // calling GET /habits/walk [with name "run" and …]: an endpoint of this program, called directly (in tests).
    if (isWord(t, 'calling') && METHODS.includes(s.peek(1)?.lower) && isSym(s.peek(2), '/')) {
      s.i += 2;
      const method = s.ts[s.i - 1].text.toUpperCase();
      // The path is the tokens written against each other: / habits / walk (a space ends it).
      let path = '';
      let prev = null;
      while (s.peek() && (prev === null ? isSym(s.peek(), '/') : s.peek().col === prev.col + String(prev.text).length && (isSym(s.peek(), '/') || isSym(s.peek(), '-') || s.peek().t === 'word' || s.peek().t === 'num'))) {
        prev = s.next();
        path += prev.text;
      }
      return { k: 'callEndpoint', method, path, fields: this.recordFields(s, line), line };
    }
    if (!t) s.fail('A value is missing at the end of this line.', null, 'TC108');
    if (t.t === 'num') { s.next(); return { k: 'num', text: t.text, whole: t.whole, line }; }
    if (t.t === 'money') { s.next(); return { k: 'money', text: t.text, line }; }
    if (t.t === 'percent') {
      s.next();
      const p = { k: 'percent', text: t.text, line };
      if (s.word('of')) return { k: 'bin', op: '*', l: p, r: this.unary(s, o), line, percentOf: true };
      return p;
    }
    if (t.t === 'str') {
      s.next();
      return { k: 'str', parts: t.parts.map((p) => (typeof p === 'string' ? p : { e: this.parse(p.tokens, line), source: p.source })), line };
    }
    // A hole in a draft: ? alone, or ?number / ?money / ?Habit with the kind written right after it. It never runs;
    // the checker says what could go here and asks (TC120).
    if (isSym(t, '?')) {
      s.next();
      const next = s.peek();
      let want = null;
      // A word right against the ? is its kind, so a misspelt kind is reported as one.
      if (next && next.t === 'word' && t.col != null && next.col === t.col + 1) want = this.typeRef(s);
      return { k: 'draftHole', want, line, col: t.col };
    }
    if (isSym(t, '(')) {
      s.next();
      const was = this.inList; this.inList = false;
      let e; try { e = this.expr(s, {}); } finally { this.inList = was; }
      // (3, "a"): a few values kept together, each of its own kind. It is a list with a fixed set of items.
      if (isSym(s.peek(), ',')) {
        const items = [e];
        while (s.sym(',')) { if (isSym(s.peek(), ')')) break; items.push(this.expr(s, {})); }
        s.expectSym(')', 'to close the parenthesis');
        return { k: 'list', items, group: true, line };
      }
      s.expectSym(')', 'to close the parenthesis');
      return { k: 'paren', e, line };
    }
    // {"a": 1, "b": 2} is a map with entries, {1, 2} is a set, {} is an empty map.
    if (isSym(t, '{')) {
      s.next();
      if (s.sym('}')) return { k: 'map', items: [], line };
      const items = [];
      let map = null;
      for (;;) {
        const key = this.expr(s, {});
        if (map === null) map = isSym(s.peek(), ':');
        if (map) { s.expectSym(':', 'between a key and its value'); items.push(key, this.expr(s, {})); } else items.push(key);
        if (s.sym('}')) break;
        // {x: 0 for each x in xs}: one entry for each item.
        s.expectSym(',', map ? 'between entries' : 'between the items of a set');
      }
      return map ? { k: 'fn', fn: 'mapOf', args: items, line } : { k: 'fn', fn: 'setOf', args: [{ k: 'list', items, group: true, line }], line };
    }
    if (isSym(t, '[')) {
      s.next();
      const items = [];
      const was = this.inList; this.inList = true;
      try { if (!s.sym(']')) for (;;) { items.push(this.expr(s, {})); if (s.sym(']')) break; s.expectSym(',', 'between list items'); } } finally { this.inList = was; }
      return { k: 'list', items, line };
    }
    if (t.t !== 'word') s.fail(`I didn't expect "${show(t)}" here.`, null, 'TC105');
    const w = t.lower;
    if (w === 'true' || w === 'yes') { s.next(); return { k: 'bool', v: true, line }; }
    if (w === 'false' || w === 'no') { s.next(); return { k: 'bool', v: false, line }; }
    if (w === 'nothing') { s.next(); return { k: 'nothing', line }; }
    if ((w === 'an' || w === 'a') && isWord(s.peek(1), 'empty') && isWord(s.peek(2), 'set')) { s.i += 3; return { k: 'fn', fn: 'setOf', args: [{ k: 'list', items: [], line }], line }; }
    // an empty queue, a queue of xs: items in a row that is quick at both ends (a name of yours called "empty queue" keeps its meaning).
    if (w === 'an' && isWord(s.peek(1), 'empty') && isWord(s.peek(2), 'queue') && !this.names.known.has('empty queue')) { s.i += 3; return { k: 'fn', fn: 'queueOf', args: [{ k: 'list', items: [], line }], line }; }
    if (w === 'a' && isWord(s.peek(1), 'queue') && isWord(s.peek(2), 'of')) { s.i += 3; return { k: 'fn', fn: 'queueOf', args: [this.unary(s, o)], line }; }
    // a set of xs: its different items, each once. a map of pairs: an entry for each (key, value).
    if (w === 'a' && (isWord(s.peek(1), 'set') || isWord(s.peek(1), 'map')) && isWord(s.peek(2), 'of')) { const fn = s.peek(1).lower === 'set' ? 'setOf' : 'mapFrom'; s.i += 3; return { k: 'fn', fn, args: [this.unary(s, o)], line }; }
    // e to the power of x: Python's math.exp (exact to 28 digits).
    if (w === 'e' && isWord(s.peek(1), 'to') && isWord(s.peek(2), 'the') && isWord(s.peek(3), 'power') && isWord(s.peek(4), 'of')) { s.i += 5; return { k: 'fn', fn: 'exp', args: [this.unary(s, o)], line }; }
    // a copy of grid: a new outer list (its rows are still shared); a full copy of grid: nothing shared with grid.
    if (w === 'a' && isWord(s.peek(1), 'copy') && isWord(s.peek(2), 'of')) { s.i += 3; return { k: 'fn', fn: 'copyOf', args: [this.unary(s, o)], line }; }
    if (w === 'a' && isWord(s.peek(1), 'full') && isWord(s.peek(2), 'copy') && isWord(s.peek(3), 'of')) { s.i += 4; return { k: 'fn', fn: 'fullCopyOf', args: [this.unary(s, o)], line }; }
    if ((w === 'an' || w === 'a') && isWord(s.peek(1), 'empty') && (isWord(s.peek(2), 'list') || isWord(s.peek(2), 'map'))) {
      s.i += 3;
      const kind = s.ts[s.i - 1].lower === 'list' ? 'list' : 'map';
      if (kind === 'list' && isWord(s.peek(), 'of')) { s.next(); return { k: 'list', items: [], of: this.typeRef(s), line }; }
      return { k: kind, items: [], line };
    }
    // `a` known as a name, before a value's end or a joining word (a at 1, a(), a + b): the name, read as any name is.
    if (w === 'a' && this.names.known.has('a') && (!s.peek(1) || s.peek(1).t !== 'word' || A_THEN.has(s.peek(1).lower))) {
      s.next(); const name = { k: 'name', name: 'a', text: t.text, col: t.col, line };
      // a(), a with x: calls the function that a holds, as for any name.
      if (['var', 'const'].includes(this.names.known.get('a'))) {
        if (isSym(s.peek(), '(')) return { k: 'callValue', f: name, args: this.parenArgs(s), line };
        if (!o.noWith && s.word('with')) return { k: 'callValue', f: name, args: this.withArgs(s), line };
      }
      return name;
    }
    if (w === 'the' || w === 'a' || w === 'an') { s.next(); return this.primary(s, { ...o, article: w !== 'the' }); }
    // the absolute value of x, the JSON text of v, the JSON data in t
    if (w === 'absolute' && isWord(s.peek(1), 'value') && isWord(s.peek(2), 'of')) { s.i += 3; return { k: 'op', op: 'abs', word: 'absolute value', arg: this.unary(s, o), line }; }
    // the binary text of 5: "101", the whole number written with only 0 and 1.
    if (w === 'binary' && isWord(s.peek(1), 'text') && isWord(s.peek(2), 'of')) { s.i += 3; return { k: 'op', op: 'binaryText', word: 'binary text', arg: this.unary(s, o), line }; }
    // the greatest common divisor of [12, 18]: 6, the largest whole number that divides them all.
    if (w === 'greatest' && isWord(s.peek(1), 'common') && isWord(s.peek(2), 'divisor') && isWord(s.peek(3), 'of')) { s.i += 4; return { k: 'op', op: 'gcd', word: 'greatest common divisor', arg: this.unary(s, o), line }; }
    if (w === 'json' && isWord(s.peek(1), 'text') && isWord(s.peek(2), 'of')) { s.i += 3; return { k: 'op', op: 'jsonText', word: 'JSON text', arg: this.unary(s, o), line }; }
    if (w === 'json' && isWord(s.peek(1), 'data') && isWord(s.peek(2), 'in')) { s.i += 3; return { k: 'op', op: 'jsonData', word: 'JSON data', arg: this.unary(s, o), line }; }
    if (w === 'infinity' && !this.names.known.has('infinity')) { s.next(); return { k: 'fn', fn: 'infinity', args: [], line }; }
    const part = this.partOf(s, w, o, line);
    if (part) return part;
    // count below x in sorted xs, count at most x in sorted xs: how many items are below x (or x and below), found by
    // halving a list that is already in order. Without "in sorted" after it, the words keep the meaning they had.
    if (w === 'count' && (isWord(s.peek(1), 'below') || (isWord(s.peek(1), 'at') && isWord(s.peek(2), 'most')))) {
      const from = s.i, most = isWord(s.peek(1), 'at');
      s.i += most ? 3 : 2;
      let x = null; try { x = this.add(s, { ...o, noAnd: true, inArg: 'in' }); } catch { x = null; }
      if (x && s.words('in', 'sorted')) return { k: 'fn', fn: most ? 'countAtMost' : 'countBelow', args: [x, this.unary(s, o)], line };
      s.i = from;
    }
    // the <op> of <value>
    if (OPS[w] && isWord(s.peek(1), 'of')) {
      s.i += 2;
      // count of each item in words: every different item with how many times it is there (unless "each item" is a name of yours).
      if (w === 'count' && o.inArg !== 'in' && isWord(s.peek(), 'each') && isWord(s.peek(1), 'item') && isWord(s.peek(2), 'in') && !this.names.known.has('each item')) {
        s.i += 3; return { k: 'fn', fn: 'countEach', args: [this.unary(s, o)], line };
      }
      if (OPS[w] === 'count') {
        // the count of 3 in xs: how many times it is there.
        const what = this.unary(s, { ...o, noAnd: true, beforeIn: true });
        if (o.inArg !== 'in' && isWord(s.peek(), 'in')) { s.next(); return { k: 'fn', fn: 'countIn', args: [what, this.unary(s, o)], line }; }
        return { k: 'op', op: 'count', word: t.text, arg: what, line };
      }
      return { k: 'op', op: OPS[w], word: t.text, arg: this.unary(s, o), line };
    }
    if (w === 'round') {
      s.next();
      const e = this.unary(s, { ...o, noAnd: true });
      let places = null;
      if (s.word('to')) {
        places = this.unary(s, o);
        s.word('decimal');
        if (!s.word('places') && !s.word('place')) s.fail('Write "round X to 2 places" (or "to 2 decimal places").', null, 'TC108');
      }
      return { k: 'round', e, places, line };
    }
    // next line of orders: the next line of an open file, or nothing after the last one.
    if (w === 'next' && isWord(s.peek(1), 'line') && isWord(s.peek(2), 'of') && s.peek(3)?.t === 'word' && !this.names.fields.has('next line')) { s.i += 3; return { k: 'nextLine', f: this.fileName(s, line), line }; }
    if (w === 'read' && isWord(s.peek(1), 'file')) { s.i += 2; return { k: 'readFile', path: this.unary(s, o), line }; }
    if (w === 'days' && isWord(s.peek(1), 'from') && !this.names.known.has('days')) {
      s.i += 2; const from = this.postfix(s, { ...o, noAnd: true }); if (!s.word('to')) s.fail('"days from" needs "to": days from start to due.', null, 'TC108');
      return { k: 'fn', fn: 'daysFrom', args: [from, this.postfix(s, { ...o, noAnd: true })], line };
    }
    if (w === 'today' && !this.names.known.has('today')) { s.next(); return { k: 'today', line }; }
    if (w === 'date' && s.peek(1)?.t === 'str') { s.next(); const str = s.next(); const hole = str.parts.some((p) => typeof p !== 'string'); return { k: 'date', text: str.parts.map((p) => (typeof p === 'string' ? p : '{…}')).join(''), ...(hole ? { hole } : {}), line }; }
    if (RESERVED.has(w)) s.fail(`"${t.text}" is a Thunder word and can't start a value here.`, null, 'TC105');

    const run = this.wordRun(s);
    // an alternative of a data type: "a successful Payment with amount $5", "a pending Payment"
    if (o.article && this.names.alts?.size) {
      for (let i = 1; i < run.length; i++) {
        const alt = keyOf(run.slice(0, i));
        const recs = this.names.alts.get(alt);
        if (!recs) continue;
        const rk = this.longest(run.slice(i), (key) => recs.includes(key));
        if (!rk || i + rk !== run.length) continue;
        s.i -= run.length - i - rk;
        const node = { k: 'new', record: keyOf(run.slice(i, i + rk)), alt, altText: run.slice(0, i).map((x) => x.text).join(' '), altCol: run[0].col, recordCol: run[i].col, fields: this.recordFields(s, line), line };
        return node;
      }
      // "a refunded Payment": words before a data type that has alternatives, but not one of them (the checker says so).
      for (let i = 1; i < run.length; i++) {
        const rk = this.longest(run.slice(i), (key) => this.names.altsOf.has(key));
        if (!rk || i + rk !== run.length) continue;
        s.i -= run.length - i - rk;
        return { k: 'new', record: keyOf(run.slice(i, i + rk)), alt: keyOf(run.slice(0, i)), altText: run.slice(0, i).map((x) => x.text).join(' '), altCol: run[0].col, recordCol: run[i].col, fields: this.recordFields(s, line), line };
      }
    }
    // a record: "a Customer with name "Ann" and balance $10", "a new Customer"
    // ("new day" is a value of yours when there is one, also with a Day record in the program)
    let off = run[0]?.lower === 'new' && run.length > 1 && (o.article || !this.names.known.has(keyOf(run))) ? 1 : 0;
    const recK = this.longest(run.slice(off), (key) => this.names.records.has(key));
    const wantsRecord = o.article || off || isWord(s.peek(), 'with') || !this.longest(run, (key) => this.names.known.has(key));
    if (recK && wantsRecord && (recK + off === run.length)) {
      s.i -= run.length - off - recK;
      const name = keyOf(run.slice(off, off + recK));
      const fields = this.recordFields(s, line);
      const node = { k: 'new', record: name, recordCol: run[off].col, fields, line };
      if (!o.article && !off) node.bare = run.slice(0, recK).map((x) => x.text).join(' '); // may be a field: see newRecord in check.mjs
      if (!fields.length && this.open) this.open.push(node); // a block of "field: value" lines may fill it
      return node;
    }
    off = 0;
    // a field taken from each item: "prices from orders"
    // ("xs numbered from 0" counts from 0; it does not take a field.)
    const counts = run.length > 1 && run[run.length - 1].lower === 'numbered' && this.longest(run.slice(0, -1), (key) => this.names.known.has(key)) > 0;
    if (isWord(s.peek(), 'from') && !counts) {
      s.next();
      return { k: 'from', name: keyOf(run), text: run.map((x) => x.text).join(' '), list: this.unary(s, o), line };
    }
    const k = this.longest(run, (key) => this.names.known.has(key));
    if (k) {
      s.i -= run.length - k;
      const key = keyOf(run.slice(0, k));
      const text = run.slice(0, k).map((x) => x.text).join(' ');
      if (this.names.known.get(key) === 'func') {
        const col = run[0].col;
        if (isSym(s.peek(), '(')) return { k: 'call', name: key, text, col, args: this.parenArgs(s), line };
        if (s.word('with')) return { k: 'call', name: key, text, col, args: this.withArgs(s, this.inList ? this.names.funcInputs.get(key)?.length ?? Infinity : Infinity), line };
        const node = { k: 'call', name: key, text, col, args: [], line, bare: true };
        if (this.open) this.open.push(node); // a block of "input: value" lines may fill it
        return node;
      }
      const name = { k: 'name', name: key, text, col: run[0].col, line };
      // check with x, check(x): calls the function that "check" holds.
      if (['var', 'const'].includes(this.names.known.get(key))) {
        if (isSym(s.peek(), '(')) return { k: 'callValue', f: name, args: this.parenArgs(s), line };
        if (!o.noWith && s.word('with')) return { k: 'callValue', f: name, args: this.withArgs(s), line };
      }
      return name;
    }
    const fk = this.longest(run, (key) => this.names.fields.has(key));
    if (fk) { s.i -= run.length - fk; return { k: 'name', name: keyOf(run.slice(0, fk)), text: run.slice(0, fk).map((x) => x.text).join(' '), col: run[0].col, line, unknown: true }; }
    // An unknown name: kept whole, so the checker can say exactly what it did not know.
    return { k: 'name', name: keyOf(run), text: run.map((x) => x.text).join(' '), col: run[0]?.col, line, unknown: true };
  }
}

// ---------------------------------------------------------------- statements

export function parseCore(source, { seed = null } = {}) {
  const { lines, diagnostics } = lex(source);
  const tree = buildBlocks(lines, diagnostics);
  const names = { known: new Map(seed?.known ?? []), fields: new Set(seed?.fields ?? []), records: new Set(seed?.records ?? []), recordFields: new Map(seed?.recordFields ?? []), funcInputs: new Map(seed?.funcInputs ?? []), recordText: new Map(), screens: new Map(), alts: new Map(seed?.alts ?? []), altsOf: new Map(seed?.altsOf ?? []), verbs: new Set([...(seed?.known ?? [])].filter(([, kind]) => kind === 'func').map(([key]) => key.split(' ')[0])) };
  collectNames(tree, names);
  const ep = new ExprParser(names);
  const body = parseBlock(tree, ep, names, diagnostics, { top: true });
  const files = body.filter((s) => s.k === 'useFile');
  return { kind: 'program', body: files.length ? body.filter((s) => s.k !== 'useFile') : body, names, diagnostics, ...(files.length ? { files } : {}) };
}

function parseBlock(nodes, ep, names, diagnostics, ctx) {
  const out = [];
  if (ctx.several) ctx = { ...ctx, several: false }; // (only the line itself is read again, never the lines under it)
  // The last reading of a line that was refused: Give a, b and For each x in 1, 2: take their values as one group.
  const SEVERAL = (n) => isWord(n.tokens[0], 'give') || (isWord(n.tokens[0], 'for') && isWord(n.tokens[1], 'each'));
  const again = (n) => {
    if (!SEVERAL(n)) return null;
    const c = { ...ctx, several: true };
    try { return { st: parseStatement(n, ep, names, diagnostics, c, out) }; } catch (e) { if (!(e instanceof CoreError)) throw e; }
    try { return isWord(n.tokens[0], 'give') ? oneLine(n, ep, names, diagnostics, c, out) : null; } catch (e) { if (!(e instanceof CoreError)) throw e; return null; }
  };
  for (const n of nodes) {
    // (Needs and Promise belong at the top of a function; the "To" line reads them there.)
    if (isClaimLine(n, names)) { diagnostics.push(misplacedClaim(n)); continue; }
    try {
      const lines = fieldBlock(n, diagnostics);
      if (lines) {
        // A record or a call written as a block: "Set trade to a Trade:" / "Set profit to calculate profit:", with
        // one "name: value" line each under it. The head is read as usual; its record (or call) gets the values.
        ep.open = [];
        let st, open;
        try { st = parseStatement({ ...n, tokens: n.tokens.slice(0, -1), raw: n.raw.replace(/\s*:\s*(#.*)?$/, ''), children: [] }, ep, names, diagnostics, ctx, out); }
        finally { open = ep.open; ep.open = null; }
        fillBlock(open, lines, n, ep, names);
        if (st) out.push(st);
        continue;
      }
      let st;
      try {
        st = parseStatement(n, ep, names, diagnostics, ctx, out);
        // (A name of several words swallows a trailing "when" or "otherwise": `Increase total by o's price when o's
        // paid is true` would read a field "price when o". No name holds those words, so the one-line form wins.)
        if (st && swallowed(st)) { const one = oneLine(n, ep, names, diagnostics, ctx, out); if (one) { if (one.otherwiseOf) { one.otherwiseOf.otherwise = [one.st]; continue; } st = one.st; } }
      } catch (e) {
        // (A line that does not read as written may be one of the one-line forms: `Give "A" when score is at least
        // 90`, `Give "F" otherwise`. Tried only then, so a line that meant something before still means it.)
        let one;
        try { one = e instanceof CoreError && oneLine(n, ep, names, diagnostics, ctx, out); } catch (e2) { if (!(e2 instanceof CoreError)) throw e2; one = again(n); if (!one) throw e2; }
        one ||= e instanceof CoreError && again(n);
        if (!one) throw e;
        if (one.otherwiseOf) { one.otherwiseOf.otherwise = [one.st]; continue; }
        st = one.st;
      }
      if (st) out.push(st);
    } catch (e) {
      if (e instanceof CoreError) diagnostics.push(e.diagnostic); else throw e;
    }
  }
  return out;
}

/** True when a parsed statement holds a name of several words with "when" or "otherwise" among them. */
function swallowed(st) {
  let hit = false;
  const walk = (x) => { if (hit || !x || typeof x !== 'object') return; if (typeof x.name === 'string' && / /.test(x.name) && /\b(?:when|otherwise)\b/i.test(x.name)) { hit = true; return; } for (const v of Object.values(x)) walk(v); };
  walk(st);
  return hit;
}

/**
 * The one-line forms: a statement, then "when <condition>" (`Give "A" when score is at least 90`, `Stop with "No
 * funds" when amount is more than balance`), read as a "When" block holding that statement; and a statement, then
 * "otherwise" (`Give "F" otherwise`), read as the "Otherwise" of the "When" just above it. Null when it is neither.
 */
function oneLine(n, ep, names, diagnostics, ctx, siblings) {
  const ts = n.tokens;
  if (n.children.length || !ts.length || isSym(ts[ts.length - 1], ':') || !/^(?:give|stop|set|say|print|add|insert|remove|increase|decrease|leave|skip)$/.test(ts[0]?.lower ?? '')) return null;
  const quiet = [];
  const part = (tokens) => { try { return parseStatement({ ...n, tokens, raw: tokens.map((t) => t.text ?? '').join(' ') }, ep, names, quiet, ctx, siblings); } catch (e) { if (e instanceof CoreError) return null; throw e; } };
  if (isWord(ts[ts.length - 1], 'otherwise') && ts.length > 2) {
    const prev = siblings[siblings.length - 1];
    if (!prev || prev.k !== 'if' || prev.otherwise) throw new CoreError(diag('TC109', n.line, '"… otherwise" must come right after a "… when …" line or a "When" block.'));
    const st = part(ts.slice(0, -1));
    return st ? { st, otherwiseOf: prev } : null;
  }
  const at = splitTop(ts, (t) => isWord(t, 'when'));
  if (at <= 1 || at === ts.length - 1) return null;
  const st = part(ts.slice(0, at));
  if (!st) return null;
  const cond = ep.parse(ts.slice(at + 1), n.line);
  return { st: { k: 'if', branches: [{ cond, body: [st], line: n.line }], otherwise: null, line: n.line, oneLine: true } };
}

// Words that open a block of steps, for "did you mean" when a header is misspelt; and every statement's first word.
const BLOCK_WORDS = ['when', 'if', 'otherwise', 'for', 'repeat', 'test', 'depending', 'while', 'until'];
const STATEMENT_FIRST = new Set(STATEMENT_WORDS.map((w) => w.split(' ')[0]));

// Statements whose ":" opens a block of statements (never a block of "name: value" lines).
/** Open file "log.txt" to write as log:   or   Open sqlite.connect("shop.db") as shop: */
const opensBlock = (ts) => isWord(ts[0], 'open') && isSym(ts[ts.length - 1], ':') && (isWord(ts[1], 'file') || splitTop(ts, (t) => isWord(t, 'as')) > 1);
// The names one of several can have: orders -> order, boxes -> box, activities -> activity.
const oneOf = (key) => [key, key.replace(/s$/, ''), key.replace(/es$/, ''), key.replace(/ies$/, 'y')];
// Steps on the calendar: 3 days after due.
const DATE_STEPS = new Set(['day', 'days', 'week', 'weeks', 'month', 'months', 'year', 'years']);
const BLOCK_STATEMENTS = new Set(['when', 'if', 'otherwise', 'for', 'repeat', 'to', 'test', 'receive', 'never', 'use', 'screen', 'depending']);

/** The "name: value" lines under a statement that is not itself a block statement, or null. */
function fieldBlock(n, diagnostics = []) {
  const ts = n.tokens;
  if (!n.children.length || !isSym(ts[ts.length - 1], ':')) return null;
  const w0 = ts[0]?.t === 'word' ? ts[0].lower : '';
  if (BLOCK_STATEMENTS.has(w0) || (w0 === 'open' && isWord(ts[1], 'file')) || opensBlock(ts) || ((w0 === 'a' || w0 === 'an') && (isWord(ts[ts.length - 2], 'has') || isOneOf(ts)))) return null;
  return n.children.map((c) => {
    const colon = c.tokens.findIndex((t) => isSym(t, ':'));
    const nameTs = colon > 0 ? c.tokens.slice(0, colon) : [];
    if (colon <= 0 || !allWords(nameTs) || c.children.length) {
      // "Wen x is 1:", "Fro each …", "Otherwse:": a misspelt block word reads better as that than as a field block.
      const near = w0 && !STATEMENT_FIRST.has(w0) ? closest(w0, BLOCK_WORDS) : null;
      if (near) throw new CoreError(diag('TC401', n.line, `I don't know how to '${ts[0].text}' yet.`, `Did you mean "${ts[0].text[0] === ts[0].text[0].toUpperCase() ? near[0].toUpperCase() + near.slice(1) : near}"?`));
      throw new CoreError(diag('TC113', c.line, `Each line under "${n.raw.trim()}" should be "name: value", like: quantity: 10.`, c.children.length ? 'A value under a block cannot open a block of its own.' : 'Put the name, then ":", then the value.'));
    }
    const valueTs = c.tokens.slice(colon + 1);
    if (!valueTs.length) {
      // (The block reader also said this line opens nothing; one message is enough.)
      for (let i = diagnostics.length - 1; i >= 0; i--) if (diagnostics[i].code === 'TC103' && diagnostics[i].line === c.line) diagnostics.splice(i, 1);
      throw new CoreError(diag('TC113', c.line, `"${nameTs.map((x) => x.text).join(' ')}:" has no value after it.`, `Write the value after the ":", like: ${nameTs.map((x) => x.text).join(' ')}: 10.`));
    }
    return { key: keyOf(nameTs), text: nameTs.map((x) => x.text).join(' '), valueTs, line: c.line };
  });
}

/** Give the record (or the call) on the head line the values from its "name: value" lines. */
function fillBlock(open, lines, n, ep, names) {
  // The last record or call on the line takes the lines under it, unless they can only be another's: in "Add a Row to
  // rows at chosen:", "name: …" is the row's field, because "chosen" receives nothing called that.
  const takes = (t) => {
    const keys = t.k === 'new' ? names.recordFields.get(t.record) : names.funcInputs.get(t.name)?.map((p) => p.key);
    return !!keys && lines.every((l) => keys.includes(l.key));
  };
  const target = [...open].reverse().find(takes) ?? open[open.length - 1];
  if (!target) {
    throw new CoreError(diag('TC117', n.line, `"${n.raw.trim()}" ends with ":", but there is no record or function call at its end to give the lines under it to.`,
      'Lines like "quantity: 10" give values to a record (Set trade to a Trade:) or to a function (Set profit to calculate profit:).'));
  }
  const seen = new Map();
  for (const l of lines) {
    if (seen.has(l.key)) throw new CoreError(diag('TC114', l.line, `"${l.text}" is given twice (also on line ${seen.get(l.key)}).`, 'Give each value once.'));
    seen.set(l.key, l.line);
  }
  // Values are read as on one line, and keep the head's line, so the program is exactly the one-line form.
  const value = (l) => ep.parse(l.valueTs, n.line);
  if (target.k === 'new') {
    const own = names.recordFields.get(target.record);
    for (const l of lines) {
      if (own && !own.includes(l.key)) {
        const near = closest(l.key, own);
        const rec = names.recordText.get(target.record) ?? target.record;
        throw new CoreError(diag('TC206', l.line, `${/^[aeiouAEIOU]/.test(rec) ? 'An' : 'A'} ${rec} has no field "${l.text}".${near ? ` Did you mean "${near}"?` : ''}`, own.length ? `Its fields: ${own.join(', ')}.` : null));
      }
      target.fields.push({ name: l.key, text: l.text, e: value(l), line: n.line });
    }
    return;
  }
  // A call written with names: the values go in the order of the function's inputs.
  const inputs = names.funcInputs.get(target.name);
  if (!inputs) throw new CoreError(diag('TC115', n.line, `I don't know the inputs of "${target.text}" here, so it can't be called with names.`, `Give the values in order: ${target.text} with … and …`));
  const keys = inputs.map((p) => p.key);
  for (const l of lines) {
    if (!keys.includes(l.key)) {
      const near = closest(l.key, keys);
      throw new CoreError(diag('TC115', l.line, `"${target.text}" has no input called "${l.text}".${near ? ` Did you mean "${near}"?` : ''}`, keys.length ? `Its inputs: ${keys.join(', ')}.` : `"${target.text}" receives no inputs.`));
    }
  }
  const last = Math.max(...lines.map((l) => keys.indexOf(l.key)));
  const args = [];
  for (let i = 0; i <= last; i++) {
    const given = lines.find((l) => l.key === keys[i]);
    if (given) args.push(value(given));
    else if (inputs[i].defaultTokens) args.push(ep.parse(inputs[i].defaultTokens, n.line)); // left out: its default
    else throw new CoreError(diag('TC116', n.line, `"${target.text}" needs "${inputs[i].text}", but it is not given.`, `Add a line: ${inputs[i].text}: …`));
  }
  for (let i = last + 1; i < inputs.length; i++) {
    if (!inputs[i].defaultTokens) throw new CoreError(diag('TC116', n.line, `"${target.text}" needs "${inputs[i].text}", but it is not given.`, `Add a line: ${inputs[i].text}: …`));
  }
  target.args = args;
  delete target.bare;
}

/** For "any x > 4 for each x in xs", which reads as a name "any x". */
export const ANY_HINT = 'To ask whether one item fits, write the question first and then "for any": x > 4 for any x in xs. For all of them: x > 4 for every x in xs.';
function nameWords(ts, line, what) {
  const words = stripArticle(ts);
  if (!words.length) {
    // The name was only "a", "an", or "the": Thunder skips those words in a name ("the total" is "total").
    const only = ts.length === 1 && ts[0].t === 'word' ? ts[0].text : null;
    if (only) throw new CoreError(diag('TC108', line, `"${only}" can't be a name on its own: Thunder skips "a", "an", and "the" in names ("the total" is "total").`, `Use a word that says what it holds, like "first number" or "amount".`));
    throw new CoreError(diag('TC108', line, `${what} is missing a name.`));
  }
  for (const t of words) {
    if (t.t !== 'word') throw new CoreError(diag('TC105', line, `A name can only use words, but "${show(t)}" is not a word.`));
    if (RESERVED.has(t.lower) && !loneA(words)) throw new CoreError(diag('TC202', line, `A name can't contain the word "${t.text}", because it belongs to Thunder.`, `Try a name without "${t.text}".`));
  }
  return { name: keyOf(words), text: words.map((x) => x.text).join(' '), col: words[0].col };
}

function parseStatement(n, ep, names, diagnostics, ctx, siblings) {
  const ts = n.tokens;
  const line = n.line;
  const E = (tokens, opts) => ep.parse(tokens, line, opts);
  const children = (c = { ...ctx, funcBody: false }) => parseBlock(n.children, ep, names, diagnostics, c);
  const fail = (code, msg, hint) => { throw new CoreError(diag(code, line, msg, hint)); };
  const header = () => { if (!isSym(ts[ts.length - 1], ':')) fail('TC108', `This line should end with ":".`); return ts.slice(0, -1); };
  const w0 = ts[0].t === 'word' ? ts[0].lower : '';
  const rest = ts.slice(1);
  // Give a, b, c   /   For each x in 10, 20, 30:   Several values after the last word of the step are one group, the
  // same as (a, b, c). Read this way only on the second reading of a line that every other reading refused
  // (ctx.several, set by parseBlock), so every line that meant something still means it: Give larger with a, b is a
  // call with two values, as it always was.
  const several = (tokens) => {
    if (!ctx.several) return E(tokens);
    const open = ep.open ? [...ep.open] : null;
    try { return E(tokens); } catch (e) {
      const after = ep.open ? [...ep.open] : null, back = () => { if (ep.open) ep.open.splice(0, ep.open.length, ...after); return e; };
      if (!(e instanceof CoreError) || !tokens.length || isSym(tokens[tokens.length - 1], ',') || splitTop(tokens, (t) => isSym(t, ',')) < 0) throw e;
      let depth = 0;
      for (const t of tokens) { if (OPENS(t)) depth++; else if (CLOSES(t) && --depth < 0) throw e; }
      if (depth !== 0) throw e;
      const at = { col: tokens[0].col, line: tokens[0].line };
      if (ep.open) ep.open.splice(0, ep.open.length, ...open);
      let group;
      try { group = E([{ t: 'sym', text: '(', ...at }, ...tokens, { t: 'sym', text: ')', ...at }]); } catch (again) { if (again instanceof CoreError) throw back(); throw again; }
      if (group.k !== 'list' || !group.group || group.items.length < 2) throw back();
      return group;
    }
  };

  // When someone calls GET /habits/{name}:  an endpoint. Underneath it is a function whose inputs are its Receive
  // lines; the server (and "calling GET /habits/walk" in a test) passes the path parts and the body to them.
  if (w0 === 'when' && isWord(ts[1], 'someone') && isWord(ts[2], 'calls') && ts[4]?.t === 'path') {
    if (!ctx.top) fail('TC402', 'An endpoint ("When someone calls …") must be written at the left edge, not inside another block.');
    const method = ts[3].text.toUpperCase();
    const path = ts[4].text;
    const segments = path.split('/').filter(Boolean).map((seg) => { const m = seg.match(/^\{([^{}]+)\}$/); return m ? { param: m[1].trim().toLowerCase(), text: m[1].trim() } : { lit: seg }; });
    const kids = n.children;
    const params = [];
    let r = 0;
    while (kids[r] && isWord(kids[r].tokens[0], 'receive')) {
      const kid = kids[r];
      // Receive session as optional text from the cookie "session": read from that cookie, and nowhere else.
      const all = kid.tokens.slice(1), from = cookieNamed(all.slice(-3), kid.line);
      if (from && !isWord(all[all.length - 4], 'from')) fail('TC108', 'Say where it comes from: Receive session as optional text from the cookie "session".');
      const given = paramGroups(from ? all.slice(0, -4) : all);
      if (from && given.length !== 1) fail('TC112', 'A cookie is one input, so it has its own "Receive" line.');
      params.push(...given.map((p) => ({ ...nameWords(p.raw, kid.line, '"Receive"'), type: p.typeTokens ? typeOf(ep, p.typeTokens, kid.line) : null, dflt: p.defaultTokens ? ep.parse(p.defaultTokens, kid.line) : null, ...(from ? { cookie: from } : {}), line: kid.line })));
      r++;
    }
    const words = ['answer', method.toLowerCase(), ...segments.map((g) => (g.param ? g.param : g.lit.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim())).filter(Boolean)];
    const name = words.join(' ');
    return { k: 'func', name, text: `${method} ${path}`, params, body: parseBlock(kids.slice(r), ep, names, diagnostics, { inFunc: true, inEndpoint: true }), line, endpoint: { method, path, segments, line } };
  }
  if (w0 === 'say' || w0 === 'print') return { k: 'say', e: E(rest), line };
  // Set the cookie "session" to token   |   Remove the cookie "session": what the answer asks the browser to keep.
  if (w0 === 'set' || w0 === 'remove') {
    const cookie = cookieNamed(rest.slice(0, 3), line);
    if (cookie) {
      if (!ctx.inEndpoint) fail('TC218', 'A cookie goes with an endpoint\'s answer, so it is set or removed inside "When someone calls …".');
      if (w0 === 'remove' ? rest.length > 3 : !isWord(rest[3], 'to') || rest.length < 5) fail('TC108', w0 === 'remove' ? 'Write it like this: Remove the cookie "session".' : 'Write it like this: Set the cookie "session" to token.');
      return { k: 'cookie', name: cookie, e: w0 === 'set' ? E(rest.slice(4)) : null, line };
    }
  }
  if (w0 === 'set') {
    const at = splitTop(rest, (t) => isWord(t, 'to'));
    if (at < 0) fail('TC108', '"Set" needs "to": Set total to 0.');
    const place = (ts0) => {
      const targetTs = stripArticle(ts0);
      // Set A to 3: "a", "an", and "the" are read as in English (a copy of grid, the count of items), never as a name.
      if (!targetTs.length && ts0.length === 1 && ts0[0].t === 'word') fail('TC202', `"${ts0[0].text}" can't be a name on its own: Thunder reads "a", "an", and "the" as in English (a copy of grid, the count of items).`, 'Use a name with a word in it, such as "first" or "total".');
      if (!targetTs.length) fail('TC108', '"Set" is missing the name to set.');
      if (allWords(targetTs) && !reservedIn(targetTs)) return { k: 'name', ...nameWords(targetTs, line, '"Set"'), line };
      // Only words, one of them Thunder's own ("in stock", "total with tax"): unless they read as an entry
      // (counts at word), a name was meant, so say which word it can't contain, as the "To" line does.
      const asName = () => { if (allWords(targetTs)) nameWords(targetTs, line, '"Set"'); };
      let target;
      try { target = E(targetTs); } catch (e) { asName(); throw e; }
      if (!['name', 'field', 'at'].includes(target.k)) { asName(); fail('TC305', 'Only a name, a field (customer\'s balance), or an entry (counts at word) can be set.'); }
      return target;
    };
    const several = commaNames(rest.slice(0, at));
    // Set a, b to b, a: every value is worked out first, then each is kept. Set a, b to pair: the items of one list.
    if (several.length > 1) {
      const targets = several.map(place);
      const parts = commaNames(rest.slice(at + 1));
      // (Set a, b to move with x, y and z: one value, whose own commas are between its inputs.)
      const values = parts.length === targets.length ? parts.map((v) => E(v)) : [E(rest.slice(at + 1))];
      if (values.length !== 1 && values.length !== targets.length) fail('TC108', `"Set" has ${targets.length} names but ${values.length} values.`, 'Give one value for each name, or one list that holds them all.');
      return { k: 'setMany', targets, values, line };
    }
    const target = place(rest.slice(0, at));
    return { k: 'set', target, e: E(rest.slice(at + 1)), line };
  }
  // Store <name> as a list of <Record>: a list that is saved between runs (data/<name>.json).
  if (w0 === 'store' && rest.some((t) => isWord(t, 'as'))) {
    if (!ctx.top) fail('TC402', 'A "Store" line must be written at the left edge of the file.');
    const as = splitTop(rest, (t) => isWord(t, 'as'));
    const typeTokens = stripArticle(rest.slice(as + 1));
    if (!typeTokens.length) fail('TC108', 'Write what the store holds: Store habits as a list of Habit.');
    return { k: 'store', ...nameWords(rest.slice(0, as), line, '"Store"'), type: typeOf(ep, typeTokens, line), line };
  }
  if (w0 === 'keep') {
    const at = splitTop(rest, (t) => isWord(t, 'at'));
    if (at < 0) fail('TC108', '"Keep" needs "at": Keep tax rate at 7%.');
    return { k: 'keep', ...nameWords(rest.slice(0, at), line, '"Keep"'), e: E(rest.slice(at + 1)), line };
  }
  // "… with status 201" (Give) and "… and status 404" (Stop): the HTTP status an endpoint answers with.
  // A Stop's status may be set in any function (a helper like "find order" says 404; it matters only when an
  // endpoint answers with it). Give's status only in the endpoint itself, where the answer is made.
  const statusAt = (r, joiner) => {
    const n = r.length;
    if (n >= 3 && isWord(r[n - 3], joiner) && isWord(r[n - 2], 'status') && r[n - 1].t === 'num') {
      if (joiner === 'with' && !ctx.inEndpoint) fail('TC218', `"with status" sets the HTTP status of an endpoint's answer, so it goes inside "When someone calls …".`, 'Outside an endpoint, Give the value; the endpoint that gives it sets the status.');
      return { status: Number(r[n - 1].text), r: r.slice(0, -3) };
    }
    return { status: null, r };
  };
  if (w0 === 'give') {
    let r = rest;
    if (isWord(r[0], 'back')) r = r.slice(1);
    const st = statusAt(r, 'with');
    return { k: 'give', e: st.r.length ? several(st.r) : { k: 'nothing', line }, status: st.status, line };
  }
  if (w0 === 'stop') {
    let r = rest;
    if (isWord(r[0], 'with') || isSym(r[0], ':')) r = r.slice(1);
    const st = statusAt(r, 'and');
    return { k: 'stop', e: st.r.length ? E(st.r) : { k: 'str', parts: ['Stopped'], line }, status: st.status, line };
  }
  if (w0 === 'if' && keyOf(ts.slice(0, 3)) === 'if this fails') {
    header();
    const prev = siblings[siblings.length - 1];
    if (!prev || prev.k === 'func' || prev.k === 'record' || prev.k === 'test' || prev.k === 'tryFail') fail('TC110', '"If this fails:" goes right after the statement it protects.');
    siblings.pop();
    return { k: 'tryFail', stmt: prev, handler: children(), line };
  }
  // Depending on payment:  /  Successful: …  /  Declined: …  /  Otherwise: …
  if (w0 === 'depending' && isWord(ts[1], 'on')) {
    const subject = E(header().slice(2));
    const cases = [];
    let otherwise = null;
    for (const c of n.children) {
      try {
        const ct = c.tokens;
        if (!isSym(ct[ct.length - 1], ':') || ct.length < 2) throw new CoreError(diag('TC108', c.line, 'Under "Depending on", each case is an alternative and a colon, for example: Successful:'));
        const sub = parseBlock(c.children, ep, names, diagnostics, { ...ctx, funcBody: false });
        if (ct.length === 2 && isWord(ct[0], 'otherwise')) { otherwise = sub; continue; }
        const { name, text, col } = nameWords(ct.slice(0, -1), c.line, 'A case');
        cases.push({ alt: name, text, col, body: sub, line: c.line });
      } catch (e) { if (e instanceof CoreError) diagnostics.push(e.diagnostic); else throw e; }
    }
    return { k: 'depending', subject, cases, otherwise, line };
  }
  if (w0 === 'when' || w0 === 'if') {
    const cond = E(header().slice(1));
    return { k: 'if', branches: [{ cond, body: children(), line }], otherwise: null, line };
  }
  if (w0 === 'otherwise') {
    const prev = siblings[siblings.length - 1];
    if (!prev || prev.k !== 'if' || prev.otherwise) fail('TC109', '"Otherwise" must come right after a "When" or "If" block (at the same indentation).');
    const h = header();
    if (h.length === 1) { prev.otherwise = children(); return null; }
    if (!isWord(h[1], 'when') && !isWord(h[1], 'if')) fail('TC108', 'Write "Otherwise:" or "Otherwise when <condition>:".');
    prev.branches.push({ cond: E(h.slice(2)), body: children(), line });
    return null;
  }
  if (w0 === 'for' && isWord(ts[1], 'each')) {
    const h = header().slice(2);
    // "below n" is "to n - 1", so both spellings are one loop: counting stops before n.
    const countBelow = (nameTs, from, rest) => {
      const v = nameWords(nameTs, line, '"For each"');
      const byAt = splitTop(rest, (t) => isWord(t, 'by'));
      const to = lastBelow(E(byAt > 0 ? rest.slice(0, byAt) : rest), line);
      if (byAt > 0) return { k: 'each', vars: [v], iter: { k: 'fn', fn: 'counted', args: [from, to, E(rest.slice(byAt + 1)), { k: 'bool', v: false, line }], line }, body: children(), line };
      return { k: 'range', v, from, to, body: children(), line };
    };
    const inAt = splitTop(h, (t) => isWord(t, 'in'));
    const fromAt = splitTop(h, (t) => isWord(t, 'from'));
    if (inAt >= 0 && (fromAt < 0 || inAt < fromAt)) {
      const vars = commaNames(h.slice(0, inAt), true).map((g) => nameWords(g, line, '"For each"'));
      return { k: 'each', vars, iter: several(h.slice(inAt + 1)), body: children(), line };
    }
    if (fromAt >= 0) {
      const toAt = splitTop(h, (t) => isWord(t, 'to'));
      // For each i from 2 below n:  (2, 3, … n - 1)
      const belowAt = toAt < 0 ? splitTop(h, (t, k) => k > fromAt + 1 && isWord(t, 'below')) : -1;
      if (belowAt > 0 && belowAt < h.length - 1) return countBelow(h.slice(0, fromAt), E(h.slice(fromAt + 1, belowAt)), h.slice(belowAt + 1));
      if (toAt < 0) fail('TC108', '"For each … from" needs "to": For each n from 1 to 10:');
      const v = nameWords(h.slice(0, fromAt), line, '"For each"');
      // from 10 down to 1, from 0 to n by 2
      const byAt = splitTop(h, (t, k) => k > toAt && isWord(t, 'by'));
      const down = toAt - 1 > fromAt + 1 && isWord(h[toAt - 1], 'down') && !names.known.has(keyOf(h.slice(fromAt + 1, toAt).filter((t) => t.t === 'word')));
      if (down || byAt > 0) {
        const by = byAt > 0 ? E(h.slice(byAt + 1)) : { k: 'num', text: '1', whole: true, line };
        const iter = { k: 'fn', fn: 'counted', args: [E(h.slice(fromAt + 1, down ? toAt - 1 : toAt)), E(h.slice(toAt + 1, byAt > 0 ? byAt : h.length)), by, { k: 'bool', v: down, line }], line };
        return { k: 'each', vars: [v], iter, body: children(), line };
      }
      return { k: 'range', v, from: E(h.slice(fromAt + 1, toAt)), to: E(h.slice(toAt + 1)), body: children(), line };
    }
    // For each i below n:  (0, 1, … n - 1)
    const belowAt = inAt < 0 ? splitTop(h, (t) => isWord(t, 'below')) : -1;
    if (belowAt > 0 && belowAt < h.length - 1) return countBelow(h.slice(0, belowAt), { k: 'num', text: '0', whole: true, line }, h.slice(belowAt + 1));
    fail('TC108', 'Write "For each item in list:" or "For each n from 1 to 10:".');
  }
  if (w0 === 'repeat') {
    const h = header().slice(1);
    if (isWord(h[0], 'while')) return { k: 'while', cond: E(h.slice(1)), body: children(), line };
    if (isWord(h[0], 'until')) return { k: 'while', until: true, cond: E(h.slice(1)), body: children(), line };
    if (isWord(h[h.length - 1], 'times')) return { k: 'times', count: E(h.slice(0, -1)), body: children(), line };
    fail('TC108', 'Write "Repeat while <condition>:", "Repeat until <condition>:", or "Repeat 3 times:".');
  }
  if (w0 === 'to' && isSym(ts[ts.length - 1], ':')) {
    // A "To" block inside another one is a function only that one uses; it sees and changes the outer one's names.
    if (!ctx.top && !ctx.funcBody) fail('TC402', 'A "To" block (a function) must be written at the left edge, or as a step of another "To" block (not inside a When or a loop).');
    const h = header().slice(1);
    const withAt = h.findIndex((t) => isWord(t, 'with'));
    const { name, text, col } = nameWords(withAt > 0 ? h.slice(0, withAt) : h, line, '"To"');
    const kids = n.children;
    let params = [];
    // (`To grade with score:` names its inputs on the "To" line; then it has no Receive line.)
    if (withAt > 0) {
      if (kids[0] && isWord(kids[0].tokens[0], 'receive')) fail('TC111', 'This "To" line already names its inputs after "with", so it has no "Receive" line.', 'Keep one: "To grade with score:" or a "Receive score" line.');
      params = paramGroups(h.slice(withAt + 1)).map((p) => ({ ...nameWords(p.raw, line, '"To … with"'), type: p.typeTokens ? typeOf(ep, p.typeTokens, line) : null, dflt: p.defaultTokens ? ep.parse(p.defaultTokens, line) : null, line }));
      // Needs and Promise lines (what it needs, what it promises): kept beside the function, never among its steps.
      const { claims, rest } = readClaimLines(kids, names, diagnostics, { nested: !ctx.top });
      return { k: 'func', name, text, col, params, body: parseBlock(rest, ep, names, diagnostics, { inFunc: true, funcBody: true }), line, nested: !ctx.top, ...(claims ? { claims } : {}) };
    }
    let bodyNodes = kids;
    // One "Receive" line, or several in a row ("Receive total as a number", "Receive member as yes or no").
    let r = 0;
    while (kids[r] && isWord(kids[r].tokens[0], 'receive')) {
      const kid = kids[r];
      params.push(...paramGroups(kid.tokens.slice(1)).map((p) => ({ ...nameWords(p.raw, kid.line, '"Receive"'), type: p.typeTokens ? typeOf(ep, p.typeTokens, kid.line) : null, dflt: p.defaultTokens ? ep.parse(p.defaultTokens, kid.line) : null, line: kid.line })));
      r++;
    }
    const { claims, rest } = readClaimLines(kids.slice(r), names, diagnostics, { nested: !ctx.top });
    bodyNodes = rest;
    return { k: 'func', name, text, col, params, body: parseBlock(bodyNodes, ep, names, diagnostics, { inFunc: true, funcBody: true }), line, nested: !ctx.top, ...(claims ? { claims } : {}) };
  }
  if (w0 === 'receive') fail('TC111', '"Receive" must be the first line inside a "To" block or a "Screen".');
  if (w0 === 'screen' && isSym(ts[ts.length - 1], ':')) {
    if (!ctx.top) fail('TC402', 'A "Screen" must be written at the left edge, not inside another block.');
    return parseScreen(n, ep, names, diagnostics);
  }
  if (w0 === 'open' && ctx.inPress) {
    const { name, text } = nameWords(rest, line, '"Open"');
    return { k: 'open', name, text, line };
  }
  if (w0 === 'remember') fail('TC119', '"Remember" goes at the top of a "Screen", after its "Receive" lines.', 'A function keeps nothing between calls; a screen remembers values while it is shown.');
  // show frames with 2, where the program has "To show frames with n:": a call of that function. Otherwise "Show"
  // belongs inside a Screen.
  const ownShow = w0 === 'show' && (() => { const run = []; for (const t of ts) { if (t.t === 'word' && !RESERVED.has(t.lower)) run.push(t); else break; } return ep.longest(run, (key) => names.known.get(key) === 'func') > 0; })();
  if (w0 === 'show' && !ownShow) fail('TC118', '"Show" is used inside a "Screen" (a screen shows things). In a program, write: Say …', ts.some((t) => isWord(t, 'with')) ? 'To call a function of yours, name it as its "To" line does: To show frames with n: … then show frames with 2.' : null);
  // A Payment is one of:
  //   Successful with amount as money
  //   Declined with reason as text
  //   Pending
  // A record underneath: "which" (the alternative's name) and every alternative's fields, each optional. The checker
  // makes sure a field is only read where the alternative is known, and that "Depending on" covers every one.
  if ((w0 === 'a' || w0 === 'an') && isOneOf(ts)) {
    if (!ctx.top) fail('TC402', 'A data type ("A … is one of:") must be written at the left edge, not inside another block.');
    const { name, text, col } = nameWords(ts.slice(1, -4), line, 'A data type');
    const alts = [];
    for (const c of n.children) {
      try {
        const at = c.tokens.findIndex((t) => isWord(t, 'with'));
        const alt = nameWords(at < 0 ? c.tokens : c.tokens.slice(0, at), c.line, 'An alternative');
        const fields = [];
        if (at >= 0) {
          for (const g of paramGroups(c.tokens.slice(at + 1))) {
            if (!g.typeTokens) throw new CoreError(diag('TC108', c.line, `Write each field with its kind: ${alt.text} with ${g.words.map((x) => x.text).join(' ') || 'amount'} as money.`));
            fields.push({ ...nameWords(g.raw, c.line, 'A field'), type: typeOf(ep, g.typeTokens, c.line), line: c.line });
          }
        }
        alts.push({ ...alt, fields, line: c.line });
      } catch (e) { if (e instanceof CoreError) diagnostics.push(e.diagnostic); else throw e; }
    }
    if (!alts.length) fail('TC108', `Write the alternatives under it, one per line, for example: Successful with amount as money.`);
    const opt = (t) => (t.k === 'optional' ? t : { k: 'optional', of: t });
    const fields = [{ name: 'which', text: 'which', type: { k: 'text' }, line, hidden: true }];
    for (const a of alts) for (const f of a.fields) if (!fields.some((x) => x.name === f.name)) fields.push({ ...f, type: opt(f.type) });
    return { k: 'record', name, text, col, fields, rules: [], alts, line };
  }
  if ((w0 === 'a' || w0 === 'an') && isWord(ts[ts.length - 2], 'has') && isSym(ts[ts.length - 1], ':')) {
    if (!ctx.top) fail('TC402', 'A record ("A … has:") must be written at the left edge, not inside another block.');
    const { name, text, col } = nameWords(ts.slice(1, -2), line, 'A record');
    const fields = [], rules = [];
    for (const c of n.children) {
      try {
        if (isWord(c.tokens[0], 'never')) { rules.push(parseNever(c.tokens, c.line, ep)); continue; }
        const k = c.tokens.findIndex((t) => isWord(t, 'is') || isWord(t, 'are'));
        // (Is active is yes/no: the name starts with a word of Thunder's, so say that, as a "To" line does.)
        if (k === 0 && c.tokens.slice(1).some((t) => isWord(t, 'is') || isWord(t, 'are'))) nameWords(c.tokens.slice(0, 1), c.line, 'A field');
        if (k <= 0) throw new CoreError(diag('TC108', c.line, 'A field is written "<name> is <kind>", for example: Balance is money.'));
        fields.push({ ...nameWords(c.tokens.slice(0, k), c.line, 'A field'), type: typeOf(ep, c.tokens.slice(k + 1), c.line), line: c.line });
      } catch (e) { if (e instanceof CoreError) diagnostics.push(e.diagnostic); else throw e; }
    }
    return { k: 'record', name, text, col, fields, rules, line };
  }
  if (w0 === 'expect') return { ...parseExpect(rest, line, ep), raw: n.raw };
  if (w0 === 'never') return parseNever(ts, line, ep);
  if (w0 === 'use') {
    if (!ctx.top) fail('TC402', '"Use" must be written at the left edge of the file.');
    // Use <python module> [from Python] [as <name>]   or   Use "<npm package>" from npm as <name>
    //   or   Use "<.NET type>" from .NET as <name>   or   Use "<.NET type>" from NuGet "<package>" version "<v>" as <name>
    // Use "rules.thunder": another file of this program (core/files.mjs).
    if (rest.length === 1 && rest[0].t === 'str' && rest[0].parts.length === 1 && /\.thunder$/i.test(String(rest[0].parts[0]))) return { k: 'useFile', name: rest[0].parts[0], line };
    const asAt = rest.findIndex((t) => isWord(t, 'as'));
    let modTs = asAt < 0 ? rest : rest.slice(0, asAt);
    const fromAt = modTs.findIndex((t) => isWord(t, 'from'));
    let ecosystem = 'python';
    if (fromAt >= 0) {
      const eco = modTs.slice(fromAt + 1);
      const plain = (t) => t && typeof t.parts === 'undefined' ? null : t && t.parts.every((x) => typeof x === 'string') ? t.parts.join('') : null;
      const word0 = eco[0]?.t === 'word' ? eco[0].text.toLowerCase() : '';
      let said = eco.length === 1 && eco[0].t === 'word' ? word0 : '';
      // Java and Go classes and packages, and Maven packages (libraries.mjs).
      const home = libraryHome(eco, plain, isWord);
      if (home) {
        const name = fromAt === 1 && modTs[0].t === 'str' ? plain(modTs[0]) : null, bad = libraryNameProblem(name, home.problem ? { ecosystem: word0 } : home);
        if (home.problem) fail('TC108', home.problem);
        if (bad) fail('TC108', bad);
        if (asAt < 0) fail('TC108', `Give the library a name to use in Thunder: Use "${name}" from ${{ go: 'Go', java: 'Java', maven: 'Maven', rust: 'Rust', cargo: 'Cargo' }[home.ecosystem]} … as <name>.`);
        return { k: 'use', module: name, ...home, ...nameWords(rest.slice(asAt + 1), line, '"Use"'), line };
      }
      // ".NET" is read as a dot and the word NET.
      if (eco.length === 2 && eco[0].t === 'sym' && eco[0].text === '.' && eco[1].t === 'word' && eco[1].text.toLowerCase() === 'net') said = 'dotnet';
      if (word0 === 'nuget') {
        // NuGet "<package>" version "<version>": the package and its exact version, so every build gets the same code.
        const pkg = eco[1]?.t === 'str' ? plain(eco[1]) : null;
        const ver = isWord(eco[2], 'version') && eco[3]?.t === 'str' ? plain(eco[3]) : null;
        if (!pkg || !ver || eco.length !== 4 || !/^[A-Za-z0-9_.-]+$/.test(pkg) || !/^\d+(\.\d+){1,3}([-+][\w.-]+)?$/.test(ver)) fail('TC108', 'Name the NuGet package and its version: Use "Humanizer.NumberToWordsExtension" from NuGet "Humanizer.Core" version "2.14.1" as words.');
        said = 'nuget';
        modTs = modTs.slice(0, fromAt);
        ecosystem = said;
        var nuget = { package: pkg, version: ver };
      } else {
        if (!['python', 'npm', 'dotnet'].includes(said)) fail('TC108', `A library comes from Python, npm, .NET, NuGet, Java, Maven, Go, Rust, or Cargo, for example: Use csv from Python as csv, Use "date-fns" from npm as dates, or Use "System.IO.Path" from .NET as paths.`);
        ecosystem = said;
        modTs = modTs.slice(0, fromAt);
      }
    }
    if (ecosystem === 'dotnet' || ecosystem === 'nuget') {
      const t = modTs[0];
      const type = modTs.length === 1 && t.t === 'str' && t.parts.every((x) => typeof x === 'string') ? t.parts.join('') : null;
      if (type == null || !/^[A-Za-z_]\w*(\.[A-Za-z_]\w*)+$/.test(type)) fail('TC108', 'Write a .NET type with its namespace, in quotes, for example: Use "System.IO.Path" from .NET as paths.');
      if (asAt < 0) fail('TC108', `Give the type a name to use in Thunder: Use "${type}" from ${ecosystem === 'nuget' ? 'NuGet' : '.NET'} … as <name>.`);
      return { k: 'use', module: type, ecosystem, ...(ecosystem === 'nuget' ? nuget : {}), ...nameWords(rest.slice(asAt + 1), line, '"Use"'), line };
    }
    if (ecosystem === 'npm' || modTs[0]?.t === 'str') {
      const t = modTs[0];
      const pkg = modTs.length === 1 && t.t === 'str' && t.parts.every((x) => typeof x === 'string') ? t.parts.join('') : null;
      if (pkg == null || !/^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(\/[\w.-]+)*$|^node:[a-z_/]+$/i.test(pkg)) fail('TC108', 'Write an npm package in quotes, for example: Use "date-fns" from npm as dates.');
      if (ecosystem !== 'npm') fail('TC108', `Say where "${pkg}" comes from: Use "${pkg}" from npm as <name>.`);
      if (asAt < 0) fail('TC108', `Give the package a name to use in Thunder: Use "${pkg}" from npm as <name>.`);
      return { k: 'use', module: pkg, ecosystem, ...nameWords(rest.slice(asAt + 1), line, '"Use"'), line };
    }
    const module = modTs.map((t) => (t.t === 'word' ? t.text : t.t === 'sym' && t.text === '.' ? '.' : '\u0000')).join('');
    if (!module || module.includes('\u0000') || !/^[A-Za-z_][\w]*(\.[A-Za-z_][\w]*)*$/.test(module)) fail('TC108', 'Write "Use <python module> as <name>", for example: Use csv as csv. For npm: Use "date-fns" from npm as dates.');
    const alias = asAt < 0 ? { name: module.split('.')[0].toLowerCase(), text: module.split('.')[0] } : nameWords(rest.slice(asAt + 1), line, '"Use"');
    return { k: 'use', module, ecosystem, ...alias, line };
  }
  if (w0 === 'test') {
    if (!ctx.top) fail('TC402', 'A "Test" block must be written at the left edge of the file.');
    const h = header().slice(1);
    const title = h.length === 1 && h[0].t === 'str' ? h[0].parts.filter((p) => typeof p === 'string').join('') : h.map((t) => show(t)).join(' ');
    if (!title) fail('TC108', 'A test needs a name: Test "members get 20% off":');
    return { k: 'test', title, body: children({ inFunc: true, inTest: true }), line };
  }
  // A list in heap order (the smallest first; adding or taking compares one path of it, not the whole list):
  //   Add x to h in heap order      Remove the smallest from h in heap order      Put h in heap order
  //   Remove the smallest from h after adding x in heap order      … before adding x in heap order
  if (inHeapOrder(rest) && ['add', 'remove', 'put'].includes(w0)) {
    const body = rest.slice(0, -3), fn = (fn, ...args) => ({ k: 'fn', fn, args, line });
    if (w0 === 'put') { if (!body.length) fail('TC108', '"Put" needs the list: Put scores in heap order.'); return { k: 'do', e: fn('heapOrder', E(body)), line }; }
    if (w0 === 'add') {
      const to = lastTop(body, (t) => isWord(t, 'to'));
      if (to < 1 || to === body.length - 1) fail('TC108', '"Add" needs "to": Add 5 to scores in heap order.');
      if (isWord(body[0], 'each') && isWord(body[1], 'of') && to > 2) return { k: 'each', vars: [{ name: 'item added', text: 'item added' }], iter: E(body.slice(2, to)), body: [{ k: 'do', e: fn('heapAdd', E(body.slice(to + 1)), { k: 'name', name: 'item added', text: 'item added', line }), line }], line };
      return { k: 'do', e: fn('heapAdd', E(body.slice(to + 1)), E(body.slice(0, to))), line };
    }
    const from = lastTop(body, (t) => isWord(t, 'from'));
    if (from !== 2 || !isWord(body[0], 'the') || !isWord(body[1], 'smallest') || from === body.length - 1) fail('TC108', 'A list in heap order gives its smallest item: Remove the smallest from scores in heap order.');
    const after = body.slice(from + 1), when = lastTop(after, (t, k) => (isWord(t, 'after') || isWord(t, 'before')) && isWord(after[k + 1], 'adding'));
    if (when < 0) return { k: 'do', e: fn('takeHeap', E(after)), line };
    if (when === 0 || when + 2 >= after.length) fail('TC108', `Write it like this: Remove the smallest from scores ${after[when]?.lower ?? 'after'} adding 5 in heap order.`);
    return { k: 'do', e: fn(after[when].lower === 'after' ? 'takeHeapAfter' : 'takeHeapBefore', E(after.slice(0, when)), E(after.slice(when + 2))), line };
  }
  // Add x to the front of q  |  Add each of xs to the front of q: a queue takes an item at its front without moving the others.
  if (w0 === 'add') {
    const to = lastTop(rest, (t, k) => isWord(t, 'to') && isWord(rest[k + 1], 'the') && isWord(rest[k + 2], 'front') && isWord(rest[k + 3], 'of'));
    if (to > 0 && to + 4 < rest.length) {
      const q = E(rest.slice(to + 4)), front = (x) => ({ k: 'do', e: { k: 'fn', fn: 'addFront', args: [q, x], line }, line });
      if (isWord(rest[0], 'each') && isWord(rest[1], 'of') && to > 2) return { k: 'each', vars: [{ name: 'item added', text: 'item added' }], iter: E(rest.slice(2, to)), body: [front({ k: 'name', name: 'item added', text: 'item added', line })], line };
      return front(E(rest.slice(0, to)));
    }
  }
  if (w0 === 'add' || w0 === 'remove') {
    const word = w0 === 'add' ? 'to' : 'from';
    // Add each of ys to xs: every item, in order.
    if (w0 === 'add' && isWord(rest[0], 'each') && isWord(rest[1], 'of')) {
      const to = lastTop(rest, (t) => isWord(t, 'to'));
      if (to > 2) return { k: 'each', vars: [{ name: 'item added', text: 'item added' }], iter: E(rest.slice(2, to)), body: [{ k: 'add', e: { k: 'name', name: 'item added', text: 'item added', line }, target: E(rest.slice(to + 1)), line }], line };
    }
    // Remove the first from xs  |  Remove the last from xs  |  Remove item 2 from xs: by where it is.
    const at = lastTop(rest, (t) => isWord(t, word));
    if (w0 === 'remove' && at > 0) {
      const head = keyOf(rest.slice(0, at).filter((t) => t.t === 'word'));
      const fn = at === 2 && isWord(rest[0], 'the') ? { __proto__: null, 'the first': 'takeFirst', 'the last': 'takeLast', 'the smallest': 'takeSmallest', 'the largest': 'takeLargest' }[head] : null;
      if (fn && !names.known.has(rest[1].lower)) return { k: 'do', e: { k: 'fn', fn, args: [E(rest.slice(at + 1))], line }, line };
      if (isWord(rest[0], 'item') && at > 1 && !names.known.has(keyOf(rest.slice(0, at))) && (rest[1].t !== 'sym' || OPENS(rest[1]))) return { k: 'do', e: { k: 'fn', fn: 'takeAt', args: [E(rest.slice(1, at)), E(rest.slice(at + 1))], line }, line };
    }
    if (at < 0) fail('TC108', w0 === 'add' ? '"Add" needs "to": Add 5 to total, or Add order to orders.' : '"Remove" needs "from": Remove item from cart.');
    return { k: w0, e: E(rest.slice(0, at)), target: E(rest.slice(at + 1)), line };
  }
  // Insert x at 1 in xs: the item goes there, and the ones from there on move one place back.
  if (w0 === 'insert' && !(names.known.has('insert') && (!rest.length || isWord(rest[0], 'with')))) {
    const inAt = lastTop(rest, (t) => isWord(t, 'in'));
    const at = inAt < 0 ? -1 : lastTop(rest.slice(0, inAt), (t) => isWord(t, 'at'));
    if (at > 0) return { k: 'do', e: { k: 'fn', fn: 'insertAt', args: [E(rest.slice(inAt + 1)), E(rest.slice(at + 1, inAt)), E(rest.slice(0, at))], line }, line };
    fail('TC108', '"Insert" says where: Insert x at 1 in xs.');
  }
  // Leave the loop  |  Skip to the next one
  const phrase = w0 === 'leave' ? 3 : w0 === 'skip' ? 5 : 0;
  const said = phrase && allWords(ts.slice(0, phrase)) ? ts.slice(0, phrase).map((t) => t.lower).join(' ') : '';
  if (said === 'leave the loop' || said === 'skip to the next one') {
    if (ts.length === phrase) return { k: w0, line };
    fail('TC108', `"${ts.slice(0, phrase).map((t) => t.text).join(' ')}" takes nothing after it, except "when …".`);
  }
  if (w0 === 'increase' || w0 === 'decrease') {
    const at = splitTop(rest, (t) => isWord(t, 'by'));
    if (at < 0) fail('TC108', `"${ts[0].text}" needs "by": ${ts[0].text} balance by 10.`);
    return { k: w0, target: E(rest.slice(0, at)), e: E(rest.slice(at + 1)), line };
  }
  if (w0 === 'sort') {
    const at = splitTop(rest, (t) => isWord(t, 'by'));
    let by = null, desc = false, text = null, whole = rest;
    // Sort xs descending: the items themselves, largest first.
    if (at < 0 && rest.length > 1 && ['descending', 'ascending'].includes(rest.at(-1).lower)) { desc = rest.at(-1).lower === 'descending'; whole = rest.slice(0, -1); }
    const target = E(at < 0 ? whole : rest.slice(0, at));
    if (at >= 0) {
      let f = rest.slice(at + 1);
      if (isWord(f[f.length - 1], 'descending')) { desc = true; f = f.slice(0, -1); } else if (isWord(f[f.length - 1], 'ascending')) f = f.slice(0, -1);
      if (isSym(f[0], '(') || isSym(f[0], '[')) return { k: 'sort', target, key: E(f), desc, line };
      by = keyOf(f); text = f.map((x) => x.text).join(' ');
    }
    return { k: 'sort', target, by, text, desc, line };
  }
  // Open file "log.txt" to write as log:   the file is open inside the block, and always closed when the block ends.
  if (w0 === 'open' && isWord(ts[1], 'file') && isSym(ts[ts.length - 1], ':')) {
    const h = header(), as = splitTop(h, (t) => isWord(t, 'as')), to = splitTop(h, (t, k) => isWord(t, 'to') && (isWord(h[k + 1], 'read') || isWord(h[k + 1], 'write')) && k + 2 === as);
    if (as < 0 || to < 3) fail('TC108', 'Write: Open file "orders.csv" to read as orders: (or "to write").');
    return { k: 'openFile', path: E(h.slice(2, to)), mode: h[to + 1].lower, v: nameWords(h.slice(as + 1), line, '"Open file"'), body: children(), line };
  }
  // Open sqlite.connect("shop.db") as shop:   what a library opens, closed when the block ends.
  // (a line that starts with the name of a function of yours, such as "open session", calls it)
  const opensOwn = () => ts.some((_, n) => n > 1 && ts.slice(0, n).every((t) => t.t === 'word') && names.known.has(keyOf(ts.slice(0, n))));
  if (opensBlock(ts) && !ctx.inPress && !(names.verbs.has('open') && opensOwn())) {
    const h = header(), as = splitTop(h, (t) => isWord(t, 'as'));
    return { k: 'openFile', lib: E(h.slice(1, as)), v: nameWords(h.slice(as + 1), line, '"Open"'), body: children(), line };
  }
  // Write "paid" to log   (one line, in an open file)
  if (w0 === 'write' && !names.verbs.has('write')) {
    const at = splitTop(rest, (t) => isWord(t, 'to')), name = rest.slice(at + 1);
    if (at > 0 && name.length && allWords(name)) return { k: 'writeTo', e: E(rest.slice(0, at)), f: { k: 'name', ...nameWords(name, line, '"Write"') }, line };
  }
  // Close log   (before its block ends)
  if (w0 === 'close' && !names.verbs.has('close') && rest.length && allWords(rest)) return { k: 'closeFile', f: { k: 'name', ...nameWords(rest, line, '"Close"') }, line };
  if (w0 === 'reverse') return { k: 'reverse', target: E(rest), line };

  // Swap xs at i with xs at j: the two trade values. It is "Set xs at i, xs at j to xs at j, xs at i": both values are
  // read first, then each is kept. (A function or a name of yours that starts with "swap" keeps its meaning.)
  if (w0 === 'swap' && !(() => { const run = []; for (const t of ts) { if (t.t === 'word' && !RESERVED.has(t.lower)) run.push(t); else break; } return ep.longest(run, (key) => names.known.has(key)) > 0; })()) {
    const at = splitTop(rest, (t) => isWord(t, 'with'));
    if (at < 1 || at === rest.length - 1) fail('TC108', '"Swap" needs "with": Swap xs at 1 with xs at 2.');
    const place = (ts0) => {
      const target = E(ts0);
      if (!['name', 'field', 'at'].includes(target.k) || target.dflt) fail('TC305', 'Only a name, a field (customer\'s balance), or an entry (xs at 1) can be swapped.');
      return target;
    };
    const [a, b] = [rest.slice(0, at), rest.slice(at + 1)];
    return { k: 'setMany', targets: [place(a), place(b)], values: [E(b), E(a)], line };
  }
  // A call used as a statement: "greet with "Ann"", "csv.writer(out)".
  if (ts[0].t === 'word' && !RESERVED.has(w0)) {
    const run = [];
    for (const t of ts) { if (t.t === 'word' && !RESERVED.has(t.lower)) run.push(t); else break; }
    const known = ep.longest(run, (key) => names.known.has(key));
    if (!known) {
      const restTs = ts.slice(1);
      return { k: 'unknownVerb', verb: ts[0].text, object: restTs.length ? safeParse(ep, restTs, line) : null, line, raw: n.raw };
    }
  }
  const e = E(ts);
  if (e.k !== 'call' && e.k !== 'callValue' && !(e.k === 'dot' && e.args)) fail('TC401', `I don't know what to do with "${n.raw}".`, `A line starts with an action: ${STATEMENT_WORDS.slice(0, 12).join(', ')}, …`);
  return { k: 'do', e, line };
}

function safeParse(ep, ts, line) { try { return ep.parse(ts, line); } catch { return null; } }

function typeOf(ep, tokens, line) {
  const s = new Stream(tokens, line);
  const t = ep.typeRef(s);
  if (!s.done()) s.fail(`I understood the kind of value up to "${show(s.peek())}", but not after it.`, null, 'TC112');
  return t;
}

function parseExpect(rest, line, ep) {
  const at = splitTop(rest, (t, k) => isWord(t, 'to') && (isWord(rest[k + 1], 'be') || isWord(rest[k + 1], 'fail') || isWord(rest[k + 1], 'contain')));
  if (at < 0) return { k: 'expect', mode: 'true', e: ep.parse(rest, line), line, text: rest.map(show).join(' ') };
  const actual = ep.parse(rest.slice(0, at), line);
  const tail = rest.slice(at + 1);
  if (isWord(tail[0], 'fail')) {
    let msg = null;
    if (isWord(tail[1], 'with')) msg = ep.parse(tail.slice(2), line);
    else if (tail.length > 1) throw new CoreError(diag('TC112', line, 'Write "Expect <action> to fail" or "Expect <action> to fail with "message"".'));
    return { k: 'expect', mode: 'fail', e: actual, msg, line };
  }
  if (isWord(tail[0], 'contain')) return { k: 'expect', mode: 'cmp', op: 'contains', e: actual, want: ep.parse(tail.slice(1), line), line };
  // to be …: reuse the comparison words by parsing "<actual> is …"
  const s = new Stream([{ t: 'word', text: 'is', lower: 'is' }, ...tail.slice(1)], line);
  const placeholder = { k: 'hole', line };
  const fake = new ExprParser(ep.names);
  fake.add = function (st, o) { if (st.i === 0) return placeholder; return ExprParser.prototype.add.call(this, st, o); };
  const cmp = fake.cmp(s, {});
  if (!s.done()) throw new CoreError(diag('TC112', line, `I understood "Expect … to be" up to "${show(s.peek())}", but not after it.`));
  return { k: 'expect', mode: 'be', e: actual, check: cmp, line };
}

// Never allow a negative quantity | Never allow quantity to be negative | Never allow balance is less than 0
function parseNever(ts, line, ep) {
  if (!isWord(ts[1], 'allow')) throw new CoreError(diag('TC108', line, 'Write "Never allow …", for example: Never allow a negative quantity.'));
  let r = ts.slice(2);
  const text = `Never allow ${r.map(show).join(' ')}`;
  const ADJ = { __proto__: null, negative: 'negative', zero: 'zero', empty: 'empty', missing: 'nothing' };
  const r2 = stripArticle(r);
  if (r2[0]?.t === 'word' && ADJ[r2[0].lower] && allWords(r2.slice(1)) && r2.length > 1) {
    const subj = { k: 'name', name: keyOf(r2.slice(1)), text: r2.slice(1).map((x) => x.text).join(' '), line };
    const adj = ADJ[r2[0].lower];
    return { k: 'never', text, cond: adj === 'nothing' ? { k: 'isNothing', e: subj, neg: false, line } : { k: 'adj', adj, e: subj, line }, line };
  }
  const toBe = splitTop(r, (t, k) => isWord(t, 'to') && isWord(r[k + 1], 'be'));
  if (toBe > 0) r = [...r.slice(0, toBe), { t: 'word', text: 'is', lower: 'is' }, ...r.slice(toBe + 2)];
  return { k: 'never', text, cond: ep.parse(r, line), line };
}

// ---------------------------------------------------------------- screens

// Screen Cart:
//   Receive items as a list of Item, title as text ("Your cart" if not given)
//   Remember coupon as text, starting at ""
//   Show a heading: title
//   When items is empty:
//     Show "Your cart is empty"
//   Otherwise:
//     Show a list with each item in items:
//       Show "{item's name}: {item's price}"
//   Show a text box "Coupon code" for coupon
//   Show a button "Checkout" (off when items is empty):
//     When pressed:
//       …steps…
//   Show a button "Back" that opens Home
//
// A screen is a description of what is shown, not a list of steps: its lines are elements. Only the steps under
// "When pressed:" run, one press at a time.
export const SCREEN_ELEMENTS = ['a heading', 'text', 'a list with each … in …', 'a row', 'a text box', 'a number box', 'a date box', 'a password box', 'a choice', 'a button', 'another screen'];

/** the cookie "session": the cookie's name, or null when these three words are something else. */
function cookieNamed(ts, line) {
  if (ts.length !== 3 || !isWord(ts[0], 'the') || !isWord(ts[1], 'cookie') || ts[2].t !== 'str') return null;
  const name = ts[2].parts.every((x) => typeof x === 'string') ? ts[2].parts.join('') : '';
  if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(name)) throw new CoreError(diag('TC105', line, 'A cookie is named in quotes with letters, digits, - and _, like the cookie "session".'));
  return name;
}

function parseScreen(n, ep, names, diagnostics) {
  const line = n.line;
  const { name, text } = nameWords(n.tokens.slice(1, -1), line, 'A screen');
  const params = [], remember = [];
  let k = 0;
  const kids = n.children;
  while (kids[k] && isWord(kids[k].tokens[0], 'receive')) {
    const kid = kids[k];
    try {
      params.push(...paramGroups(kid.tokens.slice(1)).map((p) => ({ ...nameWords(p.raw, kid.line, '"Receive"'), type: p.typeTokens ? typeOf(ep, p.typeTokens, kid.line) : null, dflt: p.defaultTokens ? ep.parse(p.defaultTokens, kid.line) : null, line: kid.line })));
    } catch (e) { if (e instanceof CoreError) diagnostics.push(e.diagnostic); else throw e; }
    k++;
  }
  while (kids[k] && isWord(kids[k].tokens[0], 'remember')) {
    try { remember.push(parseRemember(kids[k], ep)); } catch (e) { if (e instanceof CoreError) diagnostics.push(e.diagnostic); else throw e; }
    k++;
  }
  // When opened: steps that run once, when the screen is first shown (for example, to ask the server for its data).
  let opened = null;
  if (kids[k] && kids[k].tokens.length === 3 && keyOf(kids[k].tokens.slice(0, 2)) === 'when opened' && isSym(kids[k].tokens[2], ':')) {
    opened = { body: parseBlock(kids[k].children, ep, names, diagnostics, { inFunc: true, inPress: true }), line: kids[k].line }; k++;
  }
  const body = parseElements(kids.slice(k), ep, names, diagnostics, name);
  return { k: 'screen', name, text, params, remember, ...(opened ? { opened } : {}), body, line };
}

// Remember coupon as text, starting at ""   |   Remember count starting at 0
function parseRemember(c, ep) {
  const ts = c.tokens.slice(1);
  const line = c.line;
  const at = splitTop(ts, (t, i) => isWord(t, 'starting') && isWord(ts[i + 1], 'at'));
  if (at < 0) throw new CoreError(diag('TC108', line, '"Remember" needs a starting value: Remember count starting at 0.', 'A screen shows its remembered values right away, so each one starts somewhere.'));
  let head = ts.slice(0, at);
  if (isSym(head[head.length - 1], ',')) head = head.slice(0, -1);
  const asAt = head.findIndex((t) => isWord(t, 'as'));
  const nm = nameWords(asAt < 0 ? head : head.slice(0, asAt), line, '"Remember"');
  const type = asAt < 0 ? null : typeOf(ep, head.slice(asAt + 1), line);
  const valueTs = ts.slice(at + 2);
  if (!valueTs.length) throw new CoreError(diag('TC108', line, `"Remember ${nm.text}" has no starting value after "starting at".`));
  return { ...nm, type, e: ep.parse(valueTs, line), line };
}

function parseElements(nodes, ep, names, diagnostics, screen) {
  const out = [];
  for (const c of nodes) {
    try {
      const el = parseElement(c, ep, names, diagnostics, screen, out);
      if (el) out.push(el);
    } catch (e) { if (e instanceof CoreError) diagnostics.push(e.diagnostic); else throw e; }
  }
  return out;
}

function parseElement(c, ep, names, diagnostics, screen, siblings) {
  const ts = c.tokens;
  const line = c.line;
  const fail = (code, msg, hint) => { throw new CoreError(diag(code, line, msg, hint)); };
  const w0 = ts[0]?.t === 'word' ? ts[0].lower : '';
  const opens = isSym(ts[ts.length - 1], ':');
  const noBlock = (what) => { if (c.children.length) fail('TC118', `${what} has nothing inside it, so the lines under it don't belong to it.`, 'Remove the ":" and the indented lines, or move them out.'); };
  if (w0 === 'when' || w0 === 'if') {
    if (!opens) fail('TC108', 'This line should end with ":".');
    return { k: 'when', branches: [{ cond: ep.parse(ts.slice(1, -1), line), body: parseElements(c.children, ep, names, diagnostics, screen), line }], otherwise: null, line };
  }
  if (w0 === 'otherwise') {
    const prev = siblings[siblings.length - 1];
    if (!prev || prev.k !== 'when' || prev.otherwise) fail('TC109', '"Otherwise" must come right after a "When" or "If" block (at the same indentation).');
    if (!opens) fail('TC108', 'This line should end with ":".');
    const h = ts.slice(0, -1);
    if (h.length === 1) { prev.otherwise = parseElements(c.children, ep, names, diagnostics, screen); return null; }
    if (!isWord(h[1], 'when') && !isWord(h[1], 'if')) fail('TC108', 'Write "Otherwise:" or "Otherwise when <condition>:".');
    prev.branches.push({ cond: ep.parse(h.slice(2), line), body: parseElements(c.children, ep, names, diagnostics, screen), line });
    return null;
  }
  if (w0 === 'receive' || w0 === 'remember') fail('TC119', `"${ts[0].text}" goes at the top of a screen: first the Receive lines, then the Remember lines, then what it shows.`);
  if (w0 !== 'show') {
    // (Swapped letters count too: "Shwo" is "Show".)
    const same = (a, b) => [...a].sort().join('') === [...b].sort().join('');
    const near = closest(w0, ['show', 'when', 'otherwise']) ?? ['show', 'when', 'otherwise'].find((w) => same(w, w0)) ?? null;
    fail('TC118', `A screen shows things, so each line in it starts with "Show" (or is a "When … :" choice). "${c.raw.trim()}" isn't something a screen can show.`,
      near && near !== w0 ? `Did you mean "${near[0].toUpperCase()}${near.slice(1)}"?` : 'Steps that change something go under a button: Show a button "Save": then When pressed: and the steps.');
  }
  const r = opens ? ts.slice(1, -1) : ts.slice(1);
  const key = (i, j) => keyOf(r.slice(i, j));
  const label = (at, what) => {
    if (r[at]?.t !== 'str') fail('TC108', `${what} needs its words in quotes, like: Show ${what.toLowerCase()} "Save".`);
    return ep.parse([r[at]], line);
  };
  // Show a heading: <text>   |   Show a heading "Welcome"
  if (key(0, 2) === 'a heading') {
    noBlock('A heading');
    let v = r.slice(2);
    if (isSym(v[0], ':')) v = v.slice(1);
    if (!v.length) fail('TC108', 'A heading needs its words: Show a heading "Welcome", or Show a heading: title.');
    return { k: 'heading', e: ep.parse(v, line), line };
  }
  // Show a list with each item in items:  (the lines under it are shown once for each item)
  if (key(0, 4) === 'a list with each') {
    const inAt = splitTop(r, (t) => isWord(t, 'in'));
    if (inAt < 0) fail('TC108', 'Write "Show a list with each item in items:".');
    if (!opens || !c.children.length) fail('TC103', `"${c.raw.trim()}" needs the lines to show for each item, indented under it.`, `For example:\n    Show "{${r.slice(4, inAt).map((x) => x.text).join(' ') || 'item'}}"`);
    const v = nameWords(r.slice(4, inAt), line, 'The list');
    return { k: 'list', v, iter: ep.parse(r.slice(inAt + 1), line), body: parseElements(c.children, ep, names, diagnostics, screen), line };
  }
  if (key(0, 2) === 'a list') fail('TC108', 'A list names each item: Show a list with each item in items:', 'Then indent what to show for each item under it.');
  // Show a row:  (the lines under it, side by side)
  if (key(0, 2) === 'a row') {
    if (r.length > 2) fail('TC112', 'Write "Show a row:" and put what it holds on the lines under it.');
    if (!opens || !c.children.length) fail('TC103', '"Show a row:" needs the things to put side by side, indented under it.');
    return { k: 'row', body: parseElements(c.children, ep, names, diagnostics, screen), line };
  }
  // Show a choice "Size" for size from sizes: one of a list of texts, picked instead of typed.
  if (key(0, 2) === 'a choice' && r[2]?.t === 'str') {
    noBlock('A choice');
    const from = r.findIndex((t) => isWord(t, 'from'));
    if (!isWord(r[3], 'for') || from < 5 || from === r.length - 1) fail('TC108', 'A choice says which remembered value it changes, and what there is to choose: Show a choice "Size" for size from sizes.');
    return { k: 'choicebox', label: label(2, 'A choice'), target: { k: 'name', ...nameWords(r.slice(4, from), line, 'A choice'), line }, options: ep.parse(r.slice(from + 1), line), line };
  }
  // Show a text box "Coupon code" for coupon   |   Show a number box "Quantity" for quantity   |   a date box, a password box
  if (/^a (text|number|date|password) box$/.test(key(0, 3))) {
    noBlock('A box');
    const kind = `${r[1].lower}box`;
    const what = `A ${r[1].lower} box`;
    const lab = label(3, what);
    if (!isWord(r[4], 'for')) fail('TC108', `${what} says which remembered value it changes: Show ${what.toLowerCase()} "${lab.parts?.join('') ?? '…'}" for <name>.`);
    const target = nameWords(r.slice(5), line, what);
    return { k: kind, label: lab, target: { k: 'name', ...target, line }, line };
  }
  // Show a button "Checkout" (off when items is empty) that opens Home:
  //   When pressed:
  //     …steps…
  if (key(0, 2) === 'a button') {
    const lab = label(2, 'A button');
    let i = 3, off = null, opensScreen = null;
    if (isSym(r[i], '(')) {
      let d = 0, close = -1;
      for (let j = i; j < r.length; j++) { if (isSym(r[j], '(')) d++; if (isSym(r[j], ')')) { d--; if (d === 0) { close = j; break; } } }
      const inner = r.slice(i + 1, close < 0 ? r.length : close);
      if (!(isWord(inner[0], 'off') && isWord(inner[1], 'when')) || inner.length < 3) fail('TC108', 'In parentheses after a button, say when it is off: (off when items is empty).');
      off = ep.parse(inner.slice(2), line);
      i = close + 1;
    }
    if (isWord(r[i], 'that') && isWord(r[i + 1], 'opens')) {
      opensScreen = { ...nameWords(r.slice(i + 2), line, '"opens"'), line };
      i = r.length;
    }
    if (i < r.length) fail('TC112', `I understood the button up to "${show(r[i])}", but not after it.`, 'A button is: Show a button "Label", then (off when …) or that opens <screen>, if needed.');
    let press = null;
    if (opens) {
      for (const k2 of c.children) {
        if (keyOf(k2.tokens.slice(0, 2)) !== 'when pressed' || !isSym(k2.tokens[k2.tokens.length - 1], ':') || k2.tokens.length !== 3) {
          throw new CoreError(diag('TC118', k2.line, `Under a button goes one "When pressed:" with the steps to run, but this line is "${k2.raw.trim()}".`, 'Write:\n    When pressed:\n      <the steps>'));
        }
        if (press) throw new CoreError(diag('TC118', k2.line, 'This button already has a "When pressed:" block. Put all its steps in one.'));
        press = { body: parseBlock(k2.children, ep, names, diagnostics, { inFunc: true, inPress: true }), line: k2.line };
      }
    }
    if (!press && !opensScreen) fail('TC118', `The button ${c.raw.trim().replace(/^Show a button\s*/i, '').replace(/:$/, '')} does nothing when it is pressed.`, 'Add "that opens <screen>", or end the line with ":" and put "When pressed:" and its steps under it.');
    return { k: 'button', label: lab, off, opens: opensScreen, press, line };
  }
  // Show Summary   |   Show Summary:  (with one "input: value" line each)
  const scrWords = stripArticle(r);
  if (allWords(scrWords) && names.screens.has(keyOf(scrWords))) {
    const target = { name: keyOf(scrWords), text: names.screens.get(keyOf(scrWords)).text };
    const given = [];
    if (opens) {
      for (const k2 of c.children) {
        const colon = k2.tokens.findIndex((t) => isSym(t, ':'));
        const nameTs = colon > 0 ? k2.tokens.slice(0, colon) : [];
        if (colon <= 0 || !allWords(nameTs) || k2.children.length || colon === k2.tokens.length - 1) {
          throw new CoreError(diag('TC113', k2.line, `Each line under "${c.raw.trim()}" gives the screen one input, as "name: value", like: total: 10.`));
        }
        given.push({ name: keyOf(nameTs), text: nameTs.map((x) => x.text).join(' '), e: ep.parse(k2.tokens.slice(colon + 1), k2.line), line: k2.line });
      }
    }
    return { k: 'child', screen: target, given, line };
  }
  if (opens || c.children.length) {
    const near = closest(keyOf(scrWords), [...names.screens.keys()]);
    fail('TC118', `"${c.raw.trim()}" ends with ":", but ${allWords(scrWords) ? `there is no screen called "${scrWords.map((x) => x.text).join(' ')}"` : 'only a list, a row, a button, or another screen holds lines under it'}.`, near ? `Did you mean "${names.screens.get(near).text}"?` : null);
  }
  // Show <text or a value>
  return { k: 'text', e: ep.parse(r, line), line };
}

export { closest };
