// The faithfulness gate: words that say what code does must account for every operator in that code.
//
// A reading that drops a `!`, an `||` term, or a comparison is worse than no reading: it tells a person the
// opposite of what the code does, with Thunder's confidence. So before a condition (or a value) is put into
// words, the words are checked against the code: the same number of negations (`!`, `not`, `!=`, `unless`, …),
// the same number of `and` / `or` terms, and at least as many comparisons. When they do not match, the code is
// shown as code, marked "not explained", instead of a paraphrase. Vague but true beats precise but false.
//
// Everything here is linear in the length of the text: single passes and regexes with no nested quantifiers.
import { exprCounts } from './meaning.mjs';

/** Text with every quoted string replaced by Q (so operators inside strings are not counted). */
export const stripQuoted = (s) => String(s).replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, 'Q');

/**
 * Where the template text that opens at `i` (a backtick) closes: a value inside it (`${…}`) can hold braces in texts and
 * templates of its own. The next backtick when its values do not close (a raw text in a language without them). -1 when
 * it never closes.
 */
export function templateEnd(s, i) {
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === '\\') { j++; continue; }
    if (s[j] === '`') return j;
    if (s[j] === '$' && s[j + 1] === '{') {
      const c = closeOf(s, j + 1);
      if (c < 0) break;
      j = c;
    }
  }
  for (let j = i + 1; j < s.length; j++) { if (s[j] === '\\') { j++; continue; } if (s[j] === '`') return j; }
  return -1;
}

/** Skip a quoted string starting at i; returns the index of its closing quote (or the end). */
function skipQuote(s, i) {
  const q = s[i];
  if (q === '`') { const e = templateEnd(s, i); return e < 0 ? s.length - 1 : e; }
  for (let j = i + 1; j < s.length; j++) { if (s[j] === '\\') { j++; continue; } if (s[j] === q) return j; }
  return s.length - 1;
}

/** Index of the bracket that closes the one at `open` (quote-aware), or -1. */
export function closeOf(s, open) {
  const pairs = { __proto__: null, '(': ')', '[': ']', '{': '}' };
  const want = pairs[s[open]];
  if (!want) return -1;
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'" || c === '`') { i = skipQuote(s, i); continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') { depth--; if (depth === 0) return c === want ? i : -1; }
  }
  return -1;
}

/** True when the whole text is one bracketed group: `(a || b)`. */
export const wrapped = (s) => { const t = String(s).trim(); return t.startsWith('(') && closeOf(t, 0) === t.length - 1; };

/** Brackets and quotes balanced in this text. */
export function balancedText(s) {
  let d = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'" || c === '`') { const e = skipQuote(s, i); if (e >= s.length - 1 && s[e] !== c) return false; i = e; continue; }
    if (c === '(' || c === '[' || c === '{') d++;
    else if (c === ')' || c === ']' || c === '}') { if (--d < 0) return false; }
  }
  return d === 0;
}

/**
 * Split a condition at its top-level `and` / `or` (`&&`, `||`, `and`, `or`, `andalso`), outside brackets and
 * quotes. Returns { terms, ops } (ops[i] joins terms[i] and terms[i + 1]), or null when the text has a top-level
 * ternary or an unbalanced bracket (it cannot be split safely).
 */
export function splitLogic(text) {
  const s = String(text);
  const terms = [], ops = [];
  let depth = 0, from = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'" || c === '`') {
      // A Ruby/Rust lifetime or char like 'a is not a string start we can close; give up on a lone quote.
      const e = skipQuote(s, i);
      if (s[e] !== c) return null;
      i = e; continue;
    }
    if (c === '(' || c === '[' || c === '{') { depth++; continue; }
    if (c === ')' || c === ']' || c === '}') { if (--depth < 0) return null; continue; }
    if (depth) continue;
    let op = null, len = 0;
    if ((c === '&' && s[i + 1] === '&') || (c === '|' && s[i + 1] === '|')) { op = c === '&' ? 'and' : 'or'; len = 2; }
    else if (/\s/.test(c)) {
      const w = /^\s(and|or)(?=\s)/.exec(s.slice(i, i + 5));
      if (w) { op = w[1]; len = 1 + w[1].length; }
    } else if (c === '?' && /\s/.test(s[i - 1] || '') && /\s/.test(s[i + 1] || '')) return null; // a ? b : c
    if (op) { terms.push(s.slice(from, i).trim()); ops.push(op); from = i + len; i += len - 1; }
  }
  if (depth !== 0) return null;
  terms.push(s.slice(from).trim());
  if (terms.some((t) => !t)) return null;
  return { terms, ops };
}

const KEYWORD = /^(?:not|and|or|is|in|instanceof|typeof|true|false|null|nil|None|undefined|this|self|new|await)$/;
const wordsOf = (name) => String(name).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase().split(/\s+/).filter(Boolean);
const NEG_WORD = /^(?:not|no|non|never|cannot|none)$/;

/** Negations in names (`notFound`, `no_cache`): kept as words, so they count on both sides. */
function nameNegations(code) {
  let n = 0;
  for (const id of code.match(/[A-Za-z_][\w]*/g) || []) if (!KEYWORD.test(id)) for (const w of wordsOf(id)) if (NEG_WORD.test(w)) n++;
  return n;
}

/**
 * Operator counts in one code condition. Negations: `!`, `not`, `!=`, `!==`, `<>`, `is not`, `not in`; a loose
 * `!= null` / `!= nil` / `is not None` reads as "is set" (the negation is part of the meaning), so it is not
 * counted. Logic: `&&`, `||`, `and`, `or`. Comparisons: `==`, `!=`, `<`, `>`, `<=`, `>=`, `is`, `in`, `instanceof`.
 */
export function codeCounts(code) {
  let s = stripQuoted(code);
  s = s.replace(/(?<![!=])!=\s*(?:null|nil|None|undefined)\b/g, ' SET ').replace(/\bis\s+not\s+None\b/g, ' SET ').replace(/!==\s*(?:nil|None)\b/g, ' SET ');
  const neg = (s.match(/!==?|<>|!(?!=)|\bnot\b/g) || []).length + nameNegations(s);
  const logic = (s.match(/&&|\|\||\band\b|\bor\b/g) || []).length;
  const compare = (s.match(/===?|!==?|<=|>=|<>|(?<![-=<])<(?![=<-])|(?<![-=>])>(?![=>])|\bis\b|\bin\b|\binstanceof\b|\bSET\b/g) || []).length;
  return { neg, logic, compare };
}

/** The same counts in the words Thunder wrote. */
export function wordCounts(said) {
  // (A possessive is not a quote: in "the user's email is not the invite's email" the "is not" between the two
  // apostrophes still counts.)
  const s = stripQuoted(String(said).replace(/`[^`]*`/g, 'Q').replace(/(\w)'s\b/g, '$1s'));
  // (`None` written as a value is Python's empty value, not a negation.)
  const neg = (s.match(/\b(?:[Nn]ot|[Nn]o|[Nn]on|[Nn]ever|[Cc]annot|none)\b|n't\b/g) || []).length;
  const logic = (s.match(/\band\b|\bor\b/g) || []).length;
  const compare = (s.match(/\b(?:is|are|was|has|have|does|than|at least|at most|in|instanceof|equals?|matches|contains?|set|empty|null|undefined|nil|true|false)\b|[<>=]/g) || []).length;
  return { neg, logic, compare };
}

/**
 * True when the words keep every negation and every and/or of the code, and do not drop a comparison. With `tree`
 * (the condition's meaning tree, meaning.mjs) the code's operators are counted from the tree, which knows exactly
 * which `!` is a negation (not a TypeScript non-null claim) and which words are inside strings.
 */
export function accountsFor(code, said, tree = null) {
  said = unchained(said);
  // Operators left as symbols mean the code was not put into words.
  const bare = stripQuoted(String(said).replace(/`[^`]*`/g, 'Q').replace(/(\w)'s\b/g, '$1s'));
  if (/&&|\|\||[!=]==?|<=|>=|\s[<>]\s|^\s*[<>]|\bis is\b/.test(bare)) return false;
  const c = tree && tree.kind !== 'code' ? exprCounts(tree) : codeCounts(code), w = wordCounts(said);
  // C#'s String.IsNullOrEmpty / IsNullOrWhiteSpace asks two things in one call (null, or empty): its "or" is in the
  // name, so "x is empty or missing" keeps the code's logic exactly.
  const named = (String(code).match(/\bIsNullOr(?:Empty|WhiteSpace)\s*\(/g) || []).length;
  return c.neg === w.neg && c.logic + named === w.logic && w.compare >= c.compare;
}

// Python's `0 <= a <= 100` compares a once with each end. In words a person says where a is, not where 0 is:
//   0 is at most a is at most 100      ->  a is between 0 and 100
//   lo is at most a is less than hi    ->  a is at least lo and less than hi
// Only for a comparison the reader knows to be a chain: in JavaScript the same text compares yes or no with 100.
const SIDE = { __proto__: null, 'at most': 'at least', 'less than': 'more than', 'at least': 'at most', 'more than': 'less than' };
/** One chain in words ("0 is at most a is at most 100"), said about the value in the middle; any other text unchanged. */
export function chainSaid(said) {
  const m = /^(not )?(.+?) is (at most|less than) (.+?) is (at most|less than) (.+)$/.exec(said);
  if (!m || /["`]| is (?:at most|less than|at least|more than) /.test(`${m[2]}${m[4]} ${m[6]}`)) return said;
  const [, not, a, one, x, two, b] = m;
  if (one === 'at most' && two === 'at most') return `${x} is ${not ? 'not ' : ''}between ${a} and ${b}`;
  const said2 = `${x} is ${SIDE[one]} ${a} and ${two} ${b}`;
  return not ? `not (${said2})` : said2;
}
const SUBJECT = '(?<![\\w$])((?:(?!\\b(?:and|or|if|If|not|when|whether)\\b)[^(),])+?)';
const BETWEEN = new RegExp(`${SUBJECT} is (not )?between (.+?) and (.+?)(?= and | or |\\)|$)`, 'g');
const BOTH_ENDS = new RegExp(`${SUBJECT} is (at least|more than) ([^()]+?) and (at most|less than) `, 'g');
/** The same words with each chain as the code has it, for the checks that count what the code compares. */
export const unchained = (said) => (/\bbetween\b|\band (?:at most|less than)\b/.test(said) ? String(said)
  .replace(BETWEEN, (m, x, not, a, b) => `${not ? ' not ' : ' '}${a} is at most${x.startsWith(' ') ? x : ` ${x}`} is at most ${b}`)
  .replace(BOTH_ENDS, (m, x, one, a, two) => ` ${a} is ${SIDE[one]}${x.startsWith(' ') ? x : ` ${x}`} is ${two} `) : said);

/** A piece of code shown as code: in backticks, shortened visibly when it is long. */
export const asCodeWords = (code, n = 120) => { const t = String(code).replace(/\s+/g, ' ').trim(); return `\`${t.length > n ? `${t.slice(0, n - 1)}…` : t}\``; };
/** True when a condition's words are the code itself (the gate fell back). */
export const isCodeWords = (said) => /^`[^]*`$/.test(String(said).trim());

/** A Python import in words (the reader's form in steps.mjs, checked by say-less): null when it is not one plain import. */
export function pythonImportSays(code) {
  const t = String(code).trim().replace(/\s*#.*$/, '');
  const named = (x) => { const m = /^([A-Za-z_]\w*)(?:\s+as\s+([A-Za-z_]\w*))?$/.exec(x.trim()); return m ? (m[2] && m[2] !== m[1] ? `${m[1]} (called ${m[2]} here)` : m[1]) : null; };
  const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
  let m;
  if ((m = /^import\s+([A-Za-z_][\w.]*)(?:\s+as\s+([A-Za-z_]\w*))?$/.exec(t))) return `Loads the ${m[1]} module${m[2] && m[2] !== m[1] ? `, called ${m[2]} here` : ''}`;
  if ((m = /^from\s+(\.?)([A-Za-z_][\w.]*)?\s+import\s+\(?([^()*]+?)\)?$/.exec(t))) {
    const names = m[3].split(',').map((x) => x.trim()).filter(Boolean).map(named);
    if (!names.length || names.some((x) => !x) || (!m[1] && !m[2])) return null;
    const from = m[1] ? (m[2] ? `the ${m[2]} module in this package` : 'this package') : `the ${m[2]} module`;
    return `Loads ${list(names)} from ${from}`;
  }
  return null;
}

/**
 * A Python slice (or the last item) in words, `{x}` standing for the list: `[1:]` "{x} without the first 1", `[:3]`
 * "the first 3 of {x}", `[-2:]` "the last 2 of {x}", `[:-1]` "{x} without the last 1", `[-1]` "the last of {x}". Null
 * for anything else (both ends, a step, or a name for an end). Used by the reader and by say-less's check.
 */
export function sliceWords(start, end, single) {
  if (single != null) return single === '-1' ? 'the last of {x}' : null;
  const n = (x) => (x == null || x === '' ? null : Number(x));
  const a = n(start), b = n(end);
  if (a != null && b == null) return a > 0 ? `{x} without the first ${a}` : a < 0 ? `the last ${-a} of {x}` : null;
  if (a == null && b != null) return b > 0 ? `the first ${b} of {x}` : b < 0 ? `{x} without the last ${-b}` : null;
  return null;
}

/**
 * Where the block opens in a header written on one line with no brackets around its condition (Go, Rust, Swift):
 * `if c == 'a' { return 1; }`. A brace that belongs to the condition (`if let Foo { a } = f {`) is read past. -1 when none.
 */
export function oneLineBlock(t) {
  let depth = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '"' || c === '`' || (c === "'" && /^'(?:\\.|[^\\'])'/.test(t.slice(i, i + 5)))) { i = skipQuote(t, i); continue; }
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === '{' && depth === 0) {
      const e = closeOf(t, i);
      if (e > 0 && /^\s*(?:=(?!=)|[.&|<>?)]|==|!=)/.test(t.slice(e + 1))) { i = e; continue; }
      return i;
    }
  }
  return -1;
}
