import { sayLibraryCall } from './libraries.mjs';
import { splitLogic, wrapped, accountsFor, chainSaid, asCodeWords, isCodeWords, closeOf, balancedText, templateEnd, pythonImportSays, sliceWords, oneLineBlock } from './faithful.mjs';
import { parseStatement, parseExpr } from './meaning.mjs';
// Steps: read any function as a short list of plain steps (check, branch, loop, set, call, return, fail).
// Decisions become rules; everything else becomes steps. Deterministic and pattern-based, like the rest of
// the reader: a statement it does not recognize is kept as `other` with its original text, never guessed.
export const STEPS_SCHEMA = 'thunder-steps-v1';
const MAX_STEPS = 14;

// What is worked out once per file (see classifyStatement, sayCommon). Emptied before each reading.
const CLASSIFIED = new Map(), COMMON = new Map();
export function forgetSteps() { CLASSIFIED.clear(); COMMON.clear(); }

// The language being read, for the few shapes that mean different things in different languages (C's `p->x` is a
// field; Java's `x->y` is a lambda). Set only for the length of one reading (see withLanguage); null otherwise.
let LANG = null;
const C_FAMILY = new Set(['c', 'cpp']);
/** Run `fn` with the reader's language set, so C, C++, and Swift shapes are read the way that language means them. */
export function withLanguage(language, fn) {
  const before = LANG;
  LANG = language || null;
  try { return fn(); } finally { LANG = before; }
}

// Names become words (deliveryFee, delivery_fee -> "delivery fee"); text inside quotes is never changed.
const wordsPlain = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
const WORDS = new Map();
/** A name in words (remembered: the same few names come again and again). */
function nameWords(t) {
  let w = WORDS.get(t);
  if (w !== undefined) return w;
  w = wordsPlain(t).trim();
  if (t.length <= 64) { if (WORDS.size > 20000) WORDS.clear(); WORDS.set(t, w); }
  return w;
}
const words = (s) => {
  const t = String(s);
  if (!/["'`]/.test(t)) return nameWords(t);
  let out = '', last = 0;
  for (const m of t.matchAll(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g)) { out += wordsPlain(t.slice(last, m.index)) + m[0]; last = m.index + m[0].length; }
  return (out + wordsPlain(t.slice(last))).trim();
};
/**
 * True unless the value goes on past its first call in a way that changes what it is: `isObject(s) || t ? a : b`
 * is not "worked out from is object". A chain (`a.b().c()`) or a call cut at the end of its line still counts.
 */
function wholeValueCall(value) {
  const e = String(value).trim().replace(/;$/, '');
  const at = e.search(/[\w$>\]]\s*\(/);
  if (at < 0) return true;
  const close = closeOf(e, e.indexOf('(', at));
  if (close < 0) return true;
  const rest = e.slice(close + 1).trim();
  if (worksOnResult(e)) return false;
  return !rest || /^(?:\.|\?\.|!\.|\)|\.Error\b)/.test(rest) && !/(?:&&|\|\||\s\?\s|[=!<>]=|\s[<>]\s)/.test(rest.replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, 'Q'));
}

/**
 * `a || b` / `a or b` / `a ?? b` as a value: "a, or b when that has no value". Null when the value is not a
 * fallback; false when it is one whose parts cannot all be said (it must then be shown as code, never as just a).
 */
function fallbackWords(value) {
  const v = String(value).trim();
  if (!/\|\||\bor\b|\?\?/.test(v)) return null;
  const parts = splitFallback(v);
  if (!parts) return null;
  const said = parts.terms.map((t) => sayValue(t) ?? sayArithmetic(t) ?? (/^\$?[\w$]+(?:\.[\w$]+)*$/.test(t) ? possessiveWords(t) : null));
  if (said.some((x) => x == null)) return false;
  // `a || 'free'` in JavaScript, Python, Ruby: the fallback is used when a is empty, zero, or false too, not only
  // when it has no value, so it says so (one "or", as in the code).
  if (said.length === 2 && !/\?\?/.test(v) && /^(?:javascript|typescript|python|ruby)$/.test(LANG)) return `${said[0]}, falling back to ${said[1]} when that is empty, zero, false, or missing`;
  return said.reduce((acc, x, i) => (i ? `${acc}, or ${x} when that has no value` : x), '');
}
function splitFallback(v) {
  const out = [];
  let d = 0, from = 0, op = null;
  for (let i = 0; i < v.length; i++) {
    const c = v[i];
    if (c === '"' || c === "'" || c === '`') { const q = c; for (i++; i < v.length && v[i] !== q; i++) if (v[i] === '\\') i++; continue; }
    if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--;
    if (d) continue;
    let len = 0;
    if ((c === '|' && v[i + 1] === '|') || (c === '?' && v[i + 1] === '?')) len = 2;
    else if (c === ' ' && /^ or (?=\S)/.test(v.slice(i, i + 5))) len = 4;
    else if (c === '&' && v[i + 1] === '&') return null;
    else if (c === ' ' && /^ and /.test(v.slice(i, i + 5))) return null;
    else if (c === '?' && v[i + 1] === ' ') return null;
    else if (/[=!<>]/.test(c) && (v[i + 1] === '=' || /[<>]/.test(c))) return null;
    if (len) { out.push(v.slice(from, i).trim()); from = i + len; i += len - 1; op = true; }
  }
  if (!op) return null;
  out.push(v.slice(from).trim());
  return out.every(Boolean) ? { terms: out } : null;
}

/** Top-level arguments of a call's argument text: "a, f(b, c), d" -> ['a', 'f(b, c)', 'd']. */
function splitTopArgs(t) {
  const out = [];
  let d = 0, from = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '"' || c === "'" || c === '`') { i = skipQuoted(t, i); continue; }
    if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--;
    else if (c === ',' && d === 0) { out.push(t.slice(from, i).trim()); from = i + 1; }
  }
  if (t.slice(from).trim()) out.push(t.slice(from).trim());
  return out;
}
/** Each quoted text in the code rewritten by `fn` (given whole, quotes included); everything else as it is. */
function mapTexts(code, fn) {
  const t = String(code);
  let out = '', last = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c !== '"' && c !== "'" && c !== '`') continue;
    const e = c === '`' ? templateEnd(t, i) : textEnd(t, i);
    if (e < 0) continue;
    out += t.slice(last, i) + fn(t.slice(i, e + 1));
    last = e + 1;
    i = e;
  }
  return out + t.slice(last);
}
/** Where the text that opens at `i` closes on its own line, or -1 (a lone quote: an apostrophe, a lifetime). */
function textEnd(t, i) {
  for (let j = i + 1; j < t.length; j++) {
    if (t[j] === '\\') { j++; continue; }
    if (t[j] === t[i]) return j;
    if (t[j] === '\n') return -1;
  }
  return -1;
}
/** Run `fn` on the code with the inside of every quoted text held aside, so a rewrite of code never changes a text. */
function outsideText(text, fn) {
  const held = [];
  const masked = mapTexts(text, (q) => `${q[0]}\u0003${held.push(q.slice(1, -1)) - 1}\u0003${q[0]}`);
  if (!held.length && !masked.includes('\u0003')) return fn(masked);
  return fn(masked).replace(/\u0003(\d+)\u0003/g, (m, i) => held[Number(i)]);
}
/** The code with the inside of every quoted text blanked (same length), for looking at what is written outside texts. */
const blankText = (text) => mapTexts(text, (q) => q[0] + '_'.repeat(q.length - 2) + q[0]);
/**
 * The first quoted text in a statement, whole: a quote of one kind closes only at the same kind, so
 * 'The `ky.retry()` options' is never cut at its inner backtick. Long text is shortened visibly with "…".
 */
function firstText(text, n = 60) {
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    const q = s[i];
    if (q !== '"' && q !== "'" && q !== '`') continue;
    let j = i + 1, out = '';
    for (; j < s.length && s[j] !== q; j++) { if (s[j] === '\\' && j + 1 < s.length) { out += s[j + 1] === q ? q : s[j] + s[j + 1]; j++; } else out += s[j]; }
    if (j >= s.length) return null;
    if (!out.trim()) { i = j; continue; }
    if (q === '`') out = out.replace(/\$\{[^}]*\}/g, '…');
    return out.length > n ? `${out.slice(0, n - 1).trimEnd()}…` : out;
  }
  return null;
}
/** Where the text that starts a value ends (the index of its closing quote), or -1. */
const firstTextEnd = (t) => { const q = t[0]; for (let i = 1; i < t.length; i++) { if (t[i] === '\\') { i++; continue; } if (t[i] === q) return i; } return -1; };
/** The first text in a statement as a message; when the code joins more onto it (`"No " + name`), it ends in "…". */
function messageStart(head) {
  const msg = firstText(head);
  if (!msg || msg.endsWith('…')) return msg;
  const at = String(head).search(/["'`]/), end = at < 0 ? -1 : firstTextEnd(String(head).slice(at));
  return end > 0 && /^\s*\+/.test(String(head).slice(at + end + 1)) ? `${msg}…` : msg;
}
/** True when the whole value is one quoted text. */
const wholeText = (t) => { const v = String(t).trim(); return /^["'`]/.test(v) && firstTextEnd(v) === v.length - 1; };
const clip = (s, n = 70) => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const stripTail = (s) => String(s).trim().replace(/[;{]\s*$/, '').replace(/:\s*$/, '').trim();

// Calls that mean something to a reader, recognized by name. Same spirit as the Thunder map patterns.
const KNOWN_CALLS = [
  { re: /^(?:requests\.(?:get|post|put|patch|delete)|fetch|axios(?:\.\w+)?|http\.(?:Get|Post|NewRequest)|HttpClient\.\w+|client\.(?:get|post|put|delete))$/i, say: () => 'Calls another service over HTTP' },
  { re: /^stripe\./i, say: () => 'Calls Stripe' },
  { re: /^(?:send_?email|sendMail|mailer\.\w+|smtp\.\w+)$/i, say: () => 'Sends an email' },
  { re: /^(?:db|database|repo|repository|session|conn|cursor)\.(?:insert|save|add|create|update|execute|exec|query|delete|remove|commit)\w*$/i, say: (m) => `Writes to the database (${m.split('.').pop()})` },
  { re: /^(?:events?|bus|publisher|emitter|queue)\.(?:publish|emit|send|enqueue|push)$/i, say: () => 'Announces an event' },
  { re: /^(?:log|logger|console|logging|fmt|Log|System\.out|println|print|puts|echo|printf|fprintf|fputs|perror|NSLog|os_log|debugPrint|syslog|std\.(?:cout|cerr|print|println))\b/i, say: () => 'Writes a log or message' },
];

/**
 * Python `range(…)` in a loop, in words: `range(3)` "Counts i from 0 to 2", `range(n)` "Counts i from 0 up to n (not n
 * itself)", `range(a, b)` "from a up to b (not b itself)", `range(len(xs))` "For each position i in xs", `_` "Repeats n
 * times". Null for a step, or for anything but numbers and plain names.
 */
function pythonRangeWords(v, argText) {
  const args = splitTopArgs(argText).map((x) => x.trim());
  const plainPath = (x) => /^[A-Za-z_][\w.]*$/.test(x);
  const num = (x) => /^\d+$/.test(x);
  if (args.length === 1) {
    const n = args[0];
    if (v === '_') return /^\w+$/.test(n) ? `Repeats ${n} times` : null;
    const len = /^len\(\s*([A-Za-z_][\w.]*)\s*\)$/.exec(n);
    if (len) return `For each position ${words(v)} in ${possessiveWords(len[1])}`;
    if (num(n)) return Number(n) > 0 ? `Counts ${words(v)} from 0 to ${Number(n) - 1}` : null;
    if (plainPath(n)) return `Counts ${words(v)} from 0 up to ${possessiveWords(n)} (not ${possessiveWords(n)} itself)`;
    return null;
  }
  // `range(1, n + 1)`: 1 to n, n included.
  if (args.length === 2 && v !== '_' && /^(?:\d+|[A-Za-z_][\w.]*)$/.test(args[0]) && /^[A-Za-z_][\w.]*\s*\+\s*1$/.test(args[1])) {
    const end = args[1].replace(/\s*\+\s*1$/, '');
    return `Counts ${words(v)} from ${num(args[0]) ? args[0] : possessiveWords(args[0])} to ${possessiveWords(end)}`;
  }
  if (args.length === 2 && v !== '_') {
    const [a, b] = args;
    if (num(a) && num(b)) return Number(b) > Number(a) ? `Counts ${words(v)} from ${a} to ${Number(b) - 1}` : null;
    if ((num(a) || plainPath(a)) && (num(b) || plainPath(b))) {
      const say = (x) => (num(x) ? x : possessiveWords(x));
      return `Counts ${words(v)} from ${say(a)} up to ${say(b)} (not ${say(b)} itself)`;
    }
  }
  return null;
}

/** entry['easy'] -> "the entry's easy"; $x->y -> "the x's y"; plain names as words. */
const possessiveWords = (path) => {
  if ((C_FAMILY.has(LANG) || LANG === 'swift') && /\[/.test(String(path)) && !/\[\s*['"]/.test(String(path))) return indexedWords(String(path).replace(/->/g, '.'));
  return possessivePlain(path);
};
/** A path with an index in it, owners kept: `c.argv[j].ptr` -> "the ptr of c.argv[j]", `c.argv[1]` -> "the 1 entry in c.argv". */
function indexedWords(p) {
  const t = p.replace(/^(?:self|this)\./, '');
  let m;
  if ((m = t.match(/^(.*\])\.([A-Za-z_]\w*)$/))) return `the ${words(m[2])} of ${m[1]}`;
  if ((m = t.match(/^([\w.]+)\[\s*([^\[\]]+?)\s*\]$/))) return `the ${m[2]} entry in ${m[1].includes('.') ? possessivePlain(m[1]) : words(m[1])}`;
  return possessivePlain(p);
}
const possessivePlain = (path) => { const parts = String(path).replace(/^\$/, '').replace(/\[\s*['"]?([\w$]+)['"]?\s*\]/g, '.$1').split(/\.|->/).filter((x) => x && !/^(self|this)$/.test(x)); if (parts.length <= 1) return words(parts[0] || path);
  // (`request.headers.host` is "the host header"; a longer path keeps every owner, `scan.qualityGate.status` is
  // "the scan's quality gate's status", so no name the code reads is dropped from the words.)
  if (parts.length <= 3 && /^headers?$/i.test(parts.at(-2)) && (parts.length === 2 || /^(?:req|request|ctx|c)$/.test(parts[0]))) return `the ${words(parts.at(-1))} header`;
  return `the ${parts.slice(0, -1).map(words).join("'s ")}'s ${words(parts.at(-1))}`; };

/** Enum values read as words: Status.ON_SHELF -> "on shelf", Color.RED -> "red". */
// (Constants of the number and text classes are not choices: `Integer.TYPE`, `Long.MAX_VALUE` stay as written.)
// (Quoted text is left as written: `"{PodeHelpers.NEW_LINE}"` inside a string is text, not a constant to put in words.)
export const plainEnums = (text) => String(text).split(/("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/).map((part, i) => (i % 2 ? part : plainEnumsOutside(part))).join('');
const plainEnumsOutside = (text) => String(text).replace(/\b([A-Z][A-Za-z0-9]*)\.([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*)\b(?!\s*\()/g, (m, owner, v) => (v.length > 1 && v === v.toUpperCase() && !/^(?:Integer|Long|Short|Byte|Float|Double|Character|Boolean|Void|Number|Math|BigInteger|BigDecimal|Int|UInt|Char)$/.test(owner) ? words(v) : m));

/** A condition as words when it can't be fully translated: c.ctx == nil -> "c.ctx is empty". */
/**
 * Request and settings idioms in words, before anything else touches them: req.headers['x-admin-secret'] -> "the
 * x-admin-secret header", process.env.ADMIN_SECRET -> "the ADMIN_SECRET setting", req.query.force -> "the force in
 * the address", req.body.email -> "the email it was sent". The names inside are kept exactly as written.
 */
export function requestIdioms(text) {
  return String(text)
    .replace(/\b(?:req|request|ctx\.request|c\.req|ctx\.req|event)\s*\.\s*headers\s*(?:\[\s*['"`]([^'"`]+)['"`]\s*\]|\.\s*get\(\s*['"`]([^'"`]+)['"`]\s*\)|\.\s*([A-Za-z_][\w]*))/g, (m, a, b, c) => `the ${a || b || c} header`)
    .replace(/\b(?:req|request|c)\s*\.\s*(?:header|get|Header|GetHeader)\(\s*['"`]([^'"`]+)['"`]\s*\)/g, (m, a) => `the ${a} header`)
    .replace(/\b(?:req|request|ctx\.request|ctx|c\.req)\s*\.\s*(?:query|searchParams|params|args)\s*(?:\.\s*get\(\s*['"`]([^'"`]+)['"`]\s*\)|\[\s*['"`]([^'"`]+)['"`]\s*\]|\.\s*([A-Za-z_][\w]*))/g, (m, a, b, c) => `the ${a || b || c} in the address`)
    .replace(/\b(?:req|request|ctx\.request)\s*\.\s*(?:body|json|form)\s*(?:\[\s*['"`]([^'"`]+)['"`]\s*\]|\.\s*([A-Za-z_][\w]*))/g, (m, a, b) => `the ${a || b} it was sent`)
    .replace(/\bprocess\s*\.\s*env\s*(?:\.\s*([A-Za-z_][\w]*)|\[\s*['"`]([^'"`]+)['"`]\s*\])/g, (m, a, b) => `the ${a || b} setting`)
    .replace(/\bos\s*\.\s*(?:environ\s*\[\s*['"]([^'"]+)['"]\s*\]|environ\.get\(\s*['"]([^'"]+)['"][^)]*\)|getenv\(\s*['"]([^'"]+)['"][^)]*\))/g, (m, a, b, c) => `the ${a || b || c} setting`)
    .replace(/\b(?:System\.getenv|Environment\.GetEnvironmentVariable|os\.Getenv|std::env::var|ENV\.fetch)\(\s*["']([^"']+)["'][^)]*\)|\bENV\[\s*["']([^"']+)["']\s*\]/g, (m, a, b) => `the ${a || b} setting`);
}

/**
 * A code condition in words, checked by the faithfulness gate: split at its top-level and / or, each part said on
 * its own, and each part's words must keep that part's negations and comparisons. When they do not, the whole
 * condition is given back as code in backticks (`isCodeWords`), which every view shows as "not explained".
 */
export function sayCodeCondition(cond) {
  let raw = String(cond).replace(/\s+/g, ' ').trim().replace(/\s*(\{|:|\bthen|\bdo)\s*$/, '').trim();
  while (wrapped(raw)) raw = raw.slice(1, -1).trim();
  const said = sayLogic(raw, 0);
  if (said == null || said.length > 260) return asCodeWords(raw);
  return said;
}

function sayLogic(text, depth) {
  let t = String(text).trim();
  while (wrapped(t)) t = t.slice(1, -1).trim();
  if (!t || depth > 6) return null;
  const parts = splitLogic(t);
  if (!parts) return null;
  if (parts.terms.length === 1) return sayAtom(t);
  const said = [];
  for (const term of parts.terms) {
    // A bare number or text beside and / or is not compared with anything: `x == 1 or 2` is not "x is 1 or 2".
    if (/^(?:-?\d[\d_.]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')$/.test(term.trim())) return null;
    const inner = wrapped(term) && splitLogic(term.slice(1, -1))?.terms.length > 1 ? sayLogic(term, depth + 1) : sayAtom(term);
    if (inner == null) return null;
    said.push(wrapped(term) && splitLogic(term.slice(1, -1))?.terms.length > 1 ? `(${inner})` : inner);
  }
  return said.reduce((acc, s, i) => (i ? `${acc} ${parts.ops[i - 1]} ${s}` : s), '');
}

/** One condition with no top-level and / or, in words, or null when the words would not keep what the code says. */
function sayAtom(atom) {
  const a = String(atom).trim();
  if (/^(?:!|not\s+)\s*\(/.test(a) && wrapped(a.replace(/^(?:!|not\s+)\s*/, ''))) {
    // not (a or b): the group in words, with "not" in front of it.
    const inner = sayLogic(a.replace(/^(?:!|not\s+)\s*/, ''), 1);
    return inner == null ? null : `not (${inner})`;
  }
  const said = sayAtomWords(a);
  // (C and C++ write the empty pointer as NULL or nullptr: for the gate it is null, so `p != nullptr` is "p is set".)
  // (`!strcmp(a, b)` and `strcmp(a, b) == 0` ask whether a is b; the reader says them that way.)
  const gated = C_FAMILY.has(LANG) ? a.replace(/\b(?:nullptr|NULL)\b/g, 'null').replace(/(!\s*)?(?:std::)?\b(?:strcmp|strcasecmp)\(\s*([^,()]+?)\s*,\s*([^,()]+?)\s*\)(\s*(==|!=)\s*0\b)?/g, (all, neg, x, y, cmp, op) => (neg || op === '==' ? `${x} == ${y}` : `${x} != ${y}`)) : a;
  // The words are checked against the condition's tree when it parses (exact operators, no strings or comments in
  // the way); otherwise against the text.
  const tree = said == null || isCodeWords(said) ? null : parseExpr(gated, readingLanguage());
  if (said == null || isCodeWords(said) || !accountsFor(gated, said, tree) || losesGrouping(tree) > (said.match(/(?<![\w\])])\(/g) ?? []).length) return null;
  // (Python's `0 <= a <= 100`, checked as written, then said the way a person says it.)
  if ((tree?.kind === 'not' ? tree.value : tree)?.kind === 'chain') return chainSaid(said);
  return said;
}

/**
 * How many sides of comparisons are themselves a yes or no the code works out first: `!status === "cancelled"` compares
 * (not status) with the text, and `1 < x < 5` outside Python compares (1 < x) with 5. Words in a row would read as
 * "status is not cancelled" and "x is between 1 and 5", which is not what the code does. The words must have a bracket
 * for each such side ("(not a) is b"), or the condition is shown as code.
 */
function losesGrouping(tree, depth = 0) {
  if (!tree || typeof tree !== 'object' || depth > 60) return 0;
  let n = 0;
  if (tree.kind === 'compare') n += [tree.left, tree.right].filter((x) => x?.kind === 'not' || x?.kind === 'compare' || x?.kind === 'chain' || x?.kind === 'logic').length;
  if (tree.kind === 'chain') n += tree.operands.filter((x) => x?.kind === 'not' || x?.kind === 'logic').length;
  for (const v of Object.values(tree)) for (const x of Array.isArray(v) ? v : [v]) n += losesGrouping(x, depth + 1);
  return n;
}

/** True when `request` here is a web framework's request (so `request.body.x` is a field it was sent). */
function webRequest() {
  const ps = FN_CONTEXT?.params;
  if (!ps) return true;
  if (FN_CONTEXT.route) return true;
  if (!ps.some((p) => /^(?:req|request)$/.test(p.name))) return true;
  return ps.some((p) => /^(?:res|reply|response|ctx|c|next)$/.test(p.name) || /HttpRequest|ServerRequest|FastifyRequest|NextRequest|HttpServletRequest|Express|Koa/.test(String(p.type || '')));
}

function sayAtomWords(cond) {
  if (!webRequest()) return sayCodeConditionInner(cond);
  // Keep request and settings names exactly as written (x-admin-secret, ADMIN_SECRET) while the rest becomes words.
  const kept = [];
  const keep = (t) => `\u0000${kept.push(t) - 1}\u0000`;
  const restore = (t) => String(t).replace(/\u0000(\d+)\u0000/g, (m, i) => kept[Number(i)]);
  const idioms = requestIdioms(String(cond)).replace(/the [^\u0000]*? (?:header|setting|in the address|it was sent)(?=$|[\s)!=<>&|,;])/g, (m) => keep(m));
  if (idioms !== String(cond)) return restore(sayCodeConditionInner(idioms).replace(/'([^']*)'/g, '"$1"'));
  return sayCodeConditionInner(cond);
}

// `typeof x === 'string'` -> "x is text": what a reader means by each JavaScript type name.
const TYPEOF_WORDS = { __proto__: null, string: 'text', number: 'a number', boolean: 'a true/false value', function: 'a function', object: 'an object', undefined: 'undefined', bigint: 'a big number', symbol: 'a symbol' };
// PHP's type checks: is_string($x) -> "x is text".
const PHP_IS = { __proto__: null, is_string: 'text', is_array: 'an array', is_int: 'a whole number', is_integer: 'a whole number', is_float: 'a decimal number', is_numeric: 'a number', is_bool: 'a true/false value', is_object: 'an object', is_callable: 'callable', is_resource: 'a resource', is_iterable: 'iterable', is_scalar: 'a single value' };

function sayCodeConditionInner(cond) {
  let ty0;
  let c = plainEnums(String(cond)).trim().replace(/\s*(\{|:|then|do)\s*$/, '').trim();
  if (C_FAMILY.has(LANG)) {
    c = cNormalize(c).replace(/'\\0'/g, 'the end of the text');
    // C text comparison: `strcmp(a, b) == 0` and `!strcmp(a, b)` are "a is b"; `strcmp(a, b)` alone is "a is not b".
    c = c.replace(/(!\s*)?(?:std::)?\b(?:strcmp|strcasecmp)\(\s*([^,()]+?)\s*,\s*([^,()]+?)\s*\)(\s*(==|!=)\s*0\b)?/g, (all, neg, a, b, cmp, op) => (neg || op === '==' ? `${a} == ${b}` : op === '!=' || !cmp ? `${a} != ${b}` : all));
  }
  // Swift `T.self is String.Type` asks whether the type T is String.
  if (LANG === 'swift' && (ty0 = String(c).match(/^([A-Za-z_]\w*)\.self\s+is\s+([A-Za-z_][\w.]*)\.Type$/))) return `${ty0[1]} is the type ${ty0[2]}`;
  if (LANG === 'swift') c = c.replace(/(^|[\s(!=<>])\.([a-z]\w*)\b(?!\s*\()/g, (m0, pre, v) => `${pre}${words(v)}`); // .onShelf -> on shelf
  while (c.startsWith('(') && matchingClose(c, 0) === c.length - 1) c = c.slice(1, -1).trim();
  let ty;
  // Yoda order (`false === f(x)`, `null != y`): the value being checked first.
  if ((ty = c.match(/^(true|false|null|nil|None|undefined|-?\d+(?:\.\d+)?|"[^"]*"|'[^']*')\s*(===?|!==?)\s*([^=!<>&|?]+)$/)) && !/^(?:true|false|null|nil|None|undefined|-?\d|["'])/.test(ty[3].trim())) c = `${ty[3].trim()} ${ty[2]} ${ty[1]}`;
  if (c === 'super') return 'the parent version says yes';
  if ((ty = c.match(/^typeof\s+([\w$.]+)\s*(===?|!==?)\s*["'](\w+)["']$/)) && TYPEOF_WORDS[ty[3]]) return `${possessiveWords(ty[1])} is ${/^!/.test(ty[2]) ? 'not ' : ''}${TYPEOF_WORDS[ty[3]]}`;
  if ((ty = c.match(/^(!|not\s+)?\\?(is_\w+)\(\s*\$?([\w$.\[\]'">-]+)\s*\)$/)) && PHP_IS[ty[2]]) return `${possessiveWords(ty[3])} is ${ty[1] ? 'not ' : ''}${PHP_IS[ty[2]]}`;
  // `x instanceof Foo` / `x is Foo` (Kotlin, C#) / isinstance(x, Foo): "x is a Foo".
  if ((ty = c.match(/^(!|not\s+)?\(?\s*([\w$.]+)\s+instanceof\s+([\w$.\\]+)\s*\)?$/))) return `${possessiveWords(ty[2])} is ${ty[1] ? 'not ' : ''}${aWord(ty[3].split(/[.\\]/).pop())}`;
  if ((ty = c.match(/^([\w$.]+)\s+(is|!is)\s+([A-Z][\w.<>?]*)$/)) && !/^(?:True|False|None|Null|Nil|NULL)$/.test(ty[3])) return `${possessiveWords(ty[1])} is ${ty[2] === '!is' ? 'not ' : ''}${aWord(ty[3].split('.').pop())}`;
  // Ruby `x.is_a?(String)` / `kind_of?` / `instance_of?`: "x is a String".
  if ((ty = c.match(/^(!|not\s+)?\(?\s*([\w$.@]+)\.(?:is_a|kind_of|instance_of)\?\s*\(?\s*([A-Z][\w:]*)\s*\)?\s*\)?$/))) return `${possessiveWords(ty[2].replace(/^@/, ''))} is ${ty[1] ? 'not ' : ''}${aWord(ty[3].split('::').pop())}`;
  if ((ty = c.match(/^(not\s+)?isinstance\(\s*([\w.]+)\s*,\s*\(?\s*([\w.]+(?:\s*,\s*[\w.]+)*)\s*\)?\s*\)$/))) { const kinds = ty[3].split(/\s*,\s*/).map((x) => x.split('.').pop()); return `${possessiveWords(ty[2])} is ${ty[1] ? 'not ' : ''}${kinds.length > 1 ? `one of ${kinds.join(', ')}` : aWord(kinds[0])}`; }
  // Everyday checks on text and lists, said the way a person would (quoted text kept exactly):
  // `!name?.trim()` -> "name is not filled in" (missing, or only spaces); `!['owner', 'admin'].includes(role)` -> "role is not one of "owner", "admin"";
  // `url.startsWith('https://x/')` -> "url starts with "https://x/""; `a.toLowerCase().trim() !== b.toLowerCase().trim()`
  // -> "a is not b (ignoring capitals, extra spaces)". (No "and"/"or" in the extra words: the gate counts them.) A call the code waits for (`await`) asks the same question.
  c = c.replace(/^(!|not\s+)?await\s+/, '$1');
  let ev;
  if ((ev = c.match(/^(!|not\s+)?([\w$]+(?:\??\.[\w$]+)*)\??\.(?:trim|strip)\(\)$/))) return `${possessiveWords(ev[2].replace(/\?\./g, '.'))} is ${ev[1] ? 'not filled in' : 'filled in'}`;
  if ((ev = c.match(/^(!|not\s+)?\[((?:\s*(?:'[^']*'|"[^"]*")\s*,?)+)\]\.includes\(\s*([\w$.]+)\s*\)$/))) return `${possessiveWords(ev[3])} is ${ev[1] ? 'not ' : ''}one of ${ev[2].split(',').map((x) => x.trim()).filter(Boolean).map((x) => `"${x.slice(1, -1)}"`).join(', ')}`;
  if ((ev = c.match(/^(!|not\s+)?([\w$]+(?:\??\.[\w$]+)*)\??\.(startsWith|endsWith|startswith|endswith)\(\s*('[^']*'|"[^"]*")\s*\)$/))) return `${possessiveWords(ev[2].replace(/\?\./g, '.'))} ${ev[1] ? 'does not ' : ''}${/^starts/i.test(ev[3]) ? (ev[1] ? 'start' : 'starts') : (ev[1] ? 'end' : 'ends')} with "${ev[4].slice(1, -1)}"`;
  // `!(await store.getWorkspace(id))`: a look-up used as a yes/no asks whether it found anything.
  if ((ev = c.match(/^(!|not\s+)?\(?\s*(?:await\s+)?((?:[a-z_$][\w$]*\.)?(?:get|find|load|fetch|lookup|read)[A-Z_]\w*)\(([^()]*)\)\s*\)?$/)) && (!/^\(/.test(c.replace(/^(!|not\s+)/, '')) || /\)\s*\)$/.test(c))) return `${words(ev[2].split('.').pop())} gives back ${ev[1] ? 'no' : 'a'} result`;
  const folded = (x) => x.match(/^([\w$]+(?:\??\.[\w$]+)*)\??\.(?:toLowerCase|toUpperCase|lower|upper)\(\)(?:\.trim\(\)|\.strip\(\))?$/);
  if ((ev = c.match(/^(.+?)\s*(===?|!==?)\s*(.+)$/)) && folded(ev[1].trim()) && folded(ev[3].trim())) return `${possessiveWords(folded(ev[1].trim())[1].replace(/\?\./g, '.'))} is ${/^!/.test(ev[2]) ? 'not ' : ''}${possessiveWords(folded(ev[3].trim())[1].replace(/\?\./g, '.'))} (ignoring capitals, extra spaces)`;
  // A bare yes/no property reads as a sentence: `order.refunded` -> "order is refunded", `!user.isAdmin` -> "user is not admin".
  const prop = c.match(/^(not\s+|!)?(?:self\.|this\.)?([A-Za-z_]\w*)\.([A-Za-z_]\w*)(\(\))?$/);
  const plural = (w, call) => !call && !/ /.test(w) && /[^sui]s$/.test(w) && w.length > 3;
  // (Only where an empty list counts as no: in JavaScript, Ruby, and the rest an empty list is still there.)
  if (prop && /^(?:python|php)$/.test(LANG || 'python') && plural(words(prop[3]), !!prop[4])) return `${words(prop[2])} ${prop[1] ? 'has no' : 'has'} ${words(prop[3])}`;
  const yesNo = (w, call) => /^(is|has|can|should|was) /.test(w) || (!call && (/ed$/.test(w) || /^(active|valid|open|empty|ready|visible|available|enabled|required|admin|public|private|paid|due|overdue|eligible|blocked)$/.test(w)));
  if (prop && yesNo(words(prop[3]), !!prop[4])) {
    const neg = !!prop[1];
    const w = words(prop[3]).replace(/^(is|has|can|should|was) /, (m) => m);
    const verb = /^(is|was) /.test(w) ? w.replace(/^(is|was) /, neg ? '$1 not ' : '$1 ') : /^(has|can|should) /.test(w) ? (neg ? `does not ${w.replace(/^has /, 'have ')}` : w).replace(/^does not can /, 'cannot ').replace(/^does not should /, 'should not ') : `is ${neg ? 'not ' : ''}${w}`;
    return `${words(prop[2])} ${verb}`;
  }
  // Ruby predicates: `running?` -> "it is running", `order.paid?` -> "order is paid".
  let pred;
  // A name that is itself negative (`not_found?`) keeps its words joined, so "not found" is never flipped into "found".
  if ((pred = c.match(/^(!|not\s+)?(?:([\w$]+)\.)?([a-z_]\w*)\?$/))) return `${pred[2] ? words(pred[2]) : 'it'} is ${pred[1] ? 'not ' : ''}${words(pred[3]).replace(/^(not|no|non) /, '$1-')}`;
  // How many: count($a) / len(a) / a.length / a.Count / a.size() -> "how many a".
  c = c.replace(/\\?\b(?:count|len|sizeof)\(\s*\$?([\w$.\[\]'">-]+)\s*\)/g, (m0, x) => `how many ${possessiveWords(x)}`)
    .replace(/\b([\w$]+(?:\.[\w$]+)*)\.(?:length|Length|Count|count\(\)|size\(\)|len\(\))(?![\w(])/g, (m0, x) => `how many ${possessiveWords(x)}`);
  // PHP built-ins and yes/no calls: !empty($x) -> "x is not empty", isset($x) -> "x is set", isValid(x) -> "is valid".
  c = c.replace(/\\(?=[a-z_]\w*\()/g, '');
  let call;
  if ((call = c.match(/^(!|not\s+)?(empty|isset|is_null)\(\s*\$?([\w$.\[\]'">-]+)\s*\)$/))) {
    const neg = !!call[1] !== (call[2] === 'isset');
    const what = possessiveWords(call[3]);
    if (call[2] === 'is_null') return `${what} is ${call[1] ? 'not ' : ''}null`;
    return call[2] === 'isset' ? `${what} is ${call[1] ? 'not ' : ''}set` : `${what} is ${neg ? 'not ' : ''}empty`;
  }
  // C#: String.IsNullOrEmpty(x) -> "x is empty or missing"; IsNullOrWhiteSpace -> "x is blank or missing".
  if ((call = c.match(/^(!|not\s+)?[Ss]tring\.IsNullOr(Empty|WhiteSpace)\(\s*([\w$.]+)\s*\)$/))) {
    return `${possessiveWords(call[3])} is ${call[1] ? 'not ' : ''}${call[2] === 'Empty' ? 'empty' : 'blank'}${call[1] ? ' and is set' : ' or missing'}`;
  }
  // isObject(x) -> "x is object"; !isRequest(options.request) -> "the options's request is not request".
  if ((call = c.match(/^(!|not\s+)?(?:(?:self|this)\.)?is_?([A-Z]\w*)\s*\(\s*([\w$.]+)\s*\)$/)) && !/^(?:Empty|Set|Null)$/.test(call[2])) {
    return `${possessiveWords(call[3])} is ${call[1] ? 'not ' : ''}${words(call[2])}`;
  }
  if ((call = c.match(/^(!|not\s+)?(?:(?:self|this|[a-z_$][\w$]*)\.)?((?:is|has|can|should|was|are|does)[A-Z_]\w*)\s*\([^()]*\)$/))) {
    const w = words(call[2]);
    // "not: " is kept for `unless` (it flips the whole question); a negated call says its own "not".
    if (!call[1]) return w;
    return w.replace(/^(is|was|are|should|has|can|does) /, (m0, v) => ({ __proto__: null, has: 'does not have ', can: 'cannot ', does: 'does not ' }[v] ?? `${v} not `));
  }
  // A plain name or property path used as a yes/no: `if proxy` -> "proxy is set"; `not url.host` -> "the url's host is not set".
  const bare = c.match(/^(not\s+|!)?(?:self\.|this\.)?([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?)$/);
  if (bare && !/^(true|false|True|False|None|null|nil)$/.test(bare[2])) {
    const parts = bare[2].split('.');
    const what = parts.length > 1 ? `the ${words(parts[0])}'s ${words(parts[1])}` : words(parts[0]);
    return `${what} is ${bare[1] ? 'not ' : ''}set`;
  }
  // (C, C++, Swift: quoted text is kept exactly while the operators around it become words: "lie in between" stays.)
  const quotes = [];
  if (C_FAMILY.has(LANG) || LANG === 'swift') c = c.replace(/"(?:\\.|[^"\\])*"/g, (q) => `\u0001${quotes.push(q) - 1}\u0001`);
  // (Elsewhere too: `== "a && b"` is that text, never "a and b". An empty text is left for "is empty".)
  else c = mapTexts(c, (q) => (q.length < 3 || q[0] === '`' ? q : `\u0001${quotes.push(q) - 1}\u0001`));
  return conditionOperatorWords(c).replace(/\u0001(\d+)\u0001/g, (m0, i) => quotes[Number(i)]);
}
function conditionOperatorWords(text) {
  let c = text;
  // (`email.includes("@")`: "email contains "@"", for text and lists alike; `!x.includes(y)`: "x does not contain y".)
  if (c.includes('.includes(')) c = c.replace(/!\s*([\w$.]+)\.includes\(\s*("[^"]*"|'[^']*'|\u0001\d+\u0001|[\w$.]+)\s*\)/g, '$1 does not contain $2').replace(/([\w$.]+)\.includes\(\s*("[^"]*"|'[^']*'|\u0001\d+\u0001|[\w$.]+)\s*\)/g, '$1 contains $2');
  // (Each kind of operator is looked for only when its sign is there: most conditions hold one or two.)
  // (`nums.length === 0`: "nums is empty"; `> 0` and `!== 0`: "nums is not empty".)
  if (c.includes('.length')) c = c.replace(/([\w$.]+)\.length\s*===?\s*0\b/g, '$1 is empty').replace(/([\w$.]+)\.length\s*(?:!==?|>)\s*0\b/g, '$1 is not empty');
  if (c.includes('=')) {
    // Strict equality keeps null and undefined apart (a reader must be able to tell `=== null` from `=== undefined`).
    c = c.replace(/\s*===\s*(null|undefined)(?=\s|\)|$)/g, ' is $1').replace(/\s*!==\s*(null|undefined)(?=\s|\)|$)/g, ' is not $1')
      // (A null check says null, never "is empty": a list or text that is there but empty is not null.)
      .replace(/\s*(?<!!)(===|==)\s*(nil|null|None|undefined|NULL|nullptr)(?=\s|\)|$)/g, (m0, op, v) => ` is ${/^(?:NULL|nullptr)$/.test(v) ? 'null' : v}`)
      .replace(/\s*(?<!!)(===|==)\s*(""|'')(?=\s|\)|$)/g, ' is empty')
      .replace(/\s*(!==|!=)\s*(""|'')(?=\s|\)|$)/g, ' is not empty')
      .replace(/\s*(!==|!=)\s*(nil|null|None|undefined|NULL|nullptr)\b/g, ' is set');
  }
  if (c.includes('is not None')) c = c.replace(/\bis not None\b/g, 'is set');
  if (c.includes('=')) c = c.replace(/\s*(!==|!=)\s*/g, ' is not ').replace(/\s*(===|==)\s*/g, ' is ');
  if (c.includes('&&')) c = c.replace(/\s*&&\s*/g, ' and ');
  if (c.includes('||')) c = c.replace(/\s*\|\|\s*/g, ' or ');
  // (Text in a text, Python's `"@" in email`: "email contains "@"", as JavaScript's includes reads.)
  if (c.includes(' in ')) c = c.replace(/(\u0001\d+\u0001)\s+not\s+in\s+([\w$.]+)/g, '$2 does not contain $1').replace(/(\u0001\d+\u0001)\s+in\s+([\w$.]+)/g, '$2 contains $1');
  // Membership: `book not in student.books` -> "book is not in student.books".
  if (c.includes('in')) c = c.replace(/\s+not\s+in\s+/g, ' is not in ').replace(/(?<!\bis(?: not)?)\s+in\s+(?=[\w$])/g, ' is in ');
  // Comparisons as words; `->` and `=>` are never comparisons.
  if (c.includes('<')) c = c.replace(/\s+<=\s+/g, ' is at most ');
  if (c.includes('>')) c = c.replace(/\s+>=\s+/g, ' is at least ');
  if (c.includes('<')) c = c.replace(/\s+<\s+/g, ' is less than ');
  if (c.includes('>')) c = c.replace(/(?<![-=])\s+>\s+/g, ' is more than ');
  if (c.includes('!')) c = c.replace(/(^|[\s(])!(?=[\w(])/g, '$1not ');
  return c.replace(/\s+/g, ' ').trim();
}
function matchingClose(str, open) {
  let depth = 0;
  for (let i = open; i < str.length; i++) { if (str[i] === '(') depth++; else if (str[i] === ')' && --depth === 0) return i; }
  return -1;
}
const lastWords = (path) => words(String(path).split('.').pop());
/** "a" or "an" by the sound of a type's name: an Error, an OrderedDict, an HTTPError; a User, a URL. */
const aWord = (w) => {
  const t = String(w);
  const an = /^(?:[AEIOaeio]|U(?:n|m|nd|tt|pp)|u(?:n|m)|[FHLMNRSX][A-Z0-9]|[fhlmnrsx](?=[A-Z0-9]))/.test(t) && !/^(?:Eu|eu|Uni|uni|Use|use|Usu|One|one|Ur)/.test(t);
  return `${an ? 'an' : 'a'} ${t}`;
};
/**
 * A call's name in words, never ending on a dangling preposition: a function named after what it is for
 * (`changeApprovalFor(x, …)`) gets its first argument when that is a plain name ("change approval for x"), and
 * otherwise loses the preposition ("change approval"), instead of "change approval for ".
 */
const ENDS_ON_PREPOSITION = /\s(?:for|from|to|of|with|by|in|on|at|about|into|as|via)$/;
function callWords(c, text) {
  const w = lastWords(c);
  if (!ENDS_ON_PREPOSITION.test(w)) return w;
  const args = String(text ?? '');
  const open = args.indexOf('(');
  if (open >= 0) {
    let depth = 0, end = open + 1;
    for (; end < args.length; end++) {
      const ch = args[end];
      if ('([{'.includes(ch)) depth++;
      else if (')]}'.includes(ch)) { if (depth === 0) break; depth--; }
      else if (ch === ',' && depth === 0) break;
    }
    const first = args.slice(open + 1, end).trim();
    if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(first)) return `${w} ${words(first.split('.').pop())}`;
  }
  return w.replace(ENDS_ON_PREPOSITION, '');
}
/** "cmd.commandCalledAs.called" -> "called on command called as"; "this.count" -> "count". */
function targetWords(path) {
  // (C, C++, Swift: an index keeps its place, `events[i].mask` is "the mask of events[i]", never just "events".)
  if ((C_FAMILY.has(LANG) || LANG === 'swift') && /\[[^\]]*\]\s*(?:\.|->)/.test(String(path))) return indexedWords(String(path).replace(/->/g, '.'));
  // (A path that goes on past an index, `@ctx.registers[:site].cache[:url]`, is shown as written: its first two
  // names alone would name a different thing.)
  if (/\][^\]]|\[.*\]$/.test(String(path).trim()) && !/^[@$]?[\w.]+\[\s*['"]?[\w-]+['"]?\s*\]$/.test(String(path).trim())) return `\`${String(path).trim()}\``;
  const parts = String(path).replace(/^[@$]+/, '').replace(/#/g, '').replace(/\[.*$/, '').split('.').filter((p) => !/^(this|self)$/.test(p));
  if (parts.length <= 1) return words(parts[0] || path);
  return `the ${words(parts[parts.length - 2])}'s ${words(parts[parts.length - 1])}`;
}

function callee(text) {
  const m = String(text).replace(/\[[^\]]*\]/g, '').match(/^(?:(?:await|try[?!]?|yield|void)\s+)*(?:new\s+)?([A-Za-z_$#@][\w$#]*(?:<[^()]*?>)?(?:(?:\.|::|->)[A-Za-z_$#][\w$#]*(?:<[^()]*?>)?(?:\(\))?)*)!?\s*\(/);
  if (!m) return null;
  let name = m[1];
  // Template arguments, innermost first, so `unique_ptr<typed_node<T>>` is `unique_ptr` (not `unique_ptr>`).
  if (C_FAMILY.has(LANG)) for (let k = 0; k < 6 && /<[^<>()]*>/.test(name); k++) name = name.replace(/<[^<>()]*>/g, '');
  return name.replace(/<[^()]*?>/g, '').replace(/\(\)/g, '').replace(/::|->/g, '.').replace(/#/g, '');
}
function sayCall(name, args) {
  // A bare capitalized Swift call makes a value of that type (`Logger(label: …)` makes a logger; it does not write one).
  if (LANG === 'swift' && /^[A-Z]\w*$/.test(name) && !/^NSLog$/.test(name)) return null;
  // In C and C++ `fmt::` is the {fmt} library (fmt::format makes text, fmt::format_to fills a buffer): only its print
  // functions write a message; std::print likewise.
  if (C_FAMILY.has(LANG) && /^(?:fmt|std)\./.test(name) && !/^(?:fmt|std)\.(?:print|println|cout|cerr)$/.test(name)) return null;
  for (const k of KNOWN_CALLS) if (k.re.test(name)) {
    // (`fetch("/users/" + id)` goes to what starts with that text; `"x".repeat(80)` is not that text.)
    const lead = args.match(/^\s*["'`]([\w.\-/: ]{1,60})["'`]\s*([,)+]|$)/);
    const target = lead && (lead[2] === '+' ? `${lead[1]}…` : lead[1]);
    const base = k.say(name);
    // A message says what it writes: `console.log("Saved.")`, `print(f"Total: {t}")`, `console.error(report(x))`.
    if (base === 'Writes a log or message' && (LANG === 'typescript' || LANG === 'javascript' || LANG === 'python')) {
      const what = messageWhat(args);
      if (what) return `${base}: ${what}`;
    }
    return target ? `${base}: ${target}` : base;
  }
  return null;
}
/** Shortened text ends on a whole word ("… the exact…", never "… the exact cr…"); it stays a prefix of the text. */
const wholeWords = (q) => (q && q.endsWith('…') && q.length > 24 ? `${q.slice(0, -1).replace(/\s+\S*$/, '').replace(/[\s,;:.-]+$/, '')}…` : q);

/**
 * JavaScript/TypeScript template text with each value as a «placeholder» (the spec's form, as for Swift and C):
 * `Wrote ${opts.out}.` -> `Wrote «opts.out».`. Null when it is not one whole template. Long text ends in "…".
 */
function templateWithValues(lit, n = 70) {
  const t = String(lit).trim();
  if (!t.startsWith('`')) return null;
  let out = '';
  for (let i = 1; i < t.length; i++) {
    const c = t[i];
    if (c === '\\') { out += t[i + 1] === '`' ? '`' : t[i + 1] === '$' ? '$' : c + (t[i + 1] ?? ''); i++; continue; }
    if (c === '`') return i === t.length - 1 ? (out.length > n ? wholeWords(`${out.slice(0, n - 1).trimEnd()}…`) : out) : null;
    if (c === '$' && t[i + 1] === '{') {
      // (The hole closes at its own brace: one inside a text in it, `${names["}"]}`, is text.)
      const j = closeOf(t, i + 1);
      if (j < 0) return null;
      // (A value worked out inside the hole, `${a ? `x` : ''}`, is shown as «…»: only a name or a field is spelled.)
      const hole = t.slice(i + 2, j).trim();
      out += /^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)*$/.test(hole) ? `«${hole}»` : '«…»'; i = j; continue;
    }
    out += c;
  }
  return null;
}

/**
 * What a list or a table written out in the code is made of, when it has no words of its own: `[...a, ...b.map(f)]` is
 * "everything in a, then one for each item in b". Each part is said in order; one without words is said by its kind.
 */
/** A list put into another: `(a ?? [])` when a is there, `(cond ? x : [])` only in some cases, or what a call gives back. */
function partWords(inner, named) {
  const or = /^\(?\s*([\w$.?]+)\s*(?:\?\?|\|\|)\s*(?:\[\s*\]|\{\s*\})\s*\)?$/.exec(inner);
  if (or) { const n = named(or[1].replace(/\?\./g, '.')); return n ? `everything in ${n} if it is set` : null; }
  if (/^\([\s\S]*\?[\s\S]*:\s*(?:\[\s*\]|\{\s*\})\s*\)$/.test(inner) || /^\([\s\S]*&&[\s\S]*\)$/.test(inner) || /^\([\s\S]*\bif\b[\s\S]*\belse\s*(?:\[\s*\]|\{\s*\})\s*\)$/.test(inner)) return 'values in some cases';
  // `new Set(a)` (Python `set(a)`) holds each value once. Another thing made new is not said by its name alone.
  const set = (LANG === 'python' ? /^set\(([\s\S]*)\)$/ : /^new\s+Set(?:<[^()]*>)?\(([\s\S]*)\)$/).exec(inner);
  if (set && closeOf(inner, inner.indexOf('(')) === inner.length - 1) {
    const of = set[1].trim(), n = named(of);
    if (n) return `each value in ${n} once`;
    const made = of.startsWith('[') ? builtFrom(of, { named: true }) : sayPython(of) ?? sayChain(of, of);
    return made && made !== 'unsaid' ? `${made}, each once` : 'values, each once';
  }
  if (/^new\b/.test(inner)) return null;
  const c = callee(inner);
  if (c && /^[A-Za-z_$][\w$]*$/.test(c) && closeOf(inner, inner.indexOf('(')) === inner.length - 1) return `everything in the result of ${callWords(c, inner)}`;
  return null;
}
function builtFrom(value, { named: only = false } = {}) {
  if (!/^(?:javascript|typescript|python|ruby|php)$/.test(LANG)) return null;
  const e = String(value).trim().replace(/;$/, '').trim();
  const open = e[0];
  if ((open !== '[' && open !== '{') || closeOf(e, 0) !== e.length - 1) return null;
  if (open === '{' && !/^(?:javascript|typescript|python)$/.test(LANG)) return null;
  const inside = e.slice(1, -1).trim();
  // (A comprehension is read elsewhere; what is in quotes is never code.)
  if (!inside || /\bfor\b/.test(outsideText(inside, (c) => c).replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, 'Q'))) return null;
  const parts = splitTopArgs(inside).filter((x) => x.trim());
  // (The parts are counted as the code's own reader counts them: `Map<string, number>` and a pattern hold commas too.)
  const tree = parseExpr(e, readingLanguage() || LANG);
  if ((tree?.items ?? tree?.entries)?.length !== parts.length) return null;
  const spread = LANG === 'javascript' || LANG === 'typescript' || LANG === 'php' ? /^\.\.\./ : open === '{' ? /^\*\*/ : /^\*(?!\*)/;
  const spreads = parts.filter((x) => spread.test(x)).length;
  const named = (x) => (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(x) && !/^(?:None|null|undefined|True|False|true|false|self|this)$/.test(x) ? possessiveWords(x) : null);
  if (open === '{') {
    const said = parts.map((x) => {
      if (spread.test(x)) { const inner = x.replace(spread, '').trim(), n = named(inner); return n ? `everything in ${n}` : partWords(inner, named) ?? 'everything in another'; }
      const k = /^["']?([A-Za-z_$][\w$-]*)["']?\s*(?::|$)/.exec(x);
      return k ? words(k[1]) : null;
    });
    if (!said.every(Boolean)) return null;
    if (spreads) return said.length > 4 ? null : `a table with ${said.join(', then ')}`;
    return `a table with ${said.length > 4 ? `${said.slice(0, 4).join(', ')}, and more` : listWords(said)}`;
  }
  // PHP `['a' => 1]` is a table with a name for each value.
  if (LANG === 'php' && parts.some((x) => /=>/.test(x))) {
    const keys = parts.map((x) => /^["']([A-Za-z_][\w-]*)["']\s*=>/.exec(x)?.[1]);
    return keys.every(Boolean) && !spreads ? `a table with ${keys.length > 4 ? `${keys.slice(0, 4).map(words).join(', ')}, and more` : listWords(keys.map(words))}` : null;
  }
  if (!spreads) return parts.length > 1 && !only ? `a list of ${parts.length} items` : null;
  const said = parts.map((x) => {
    if (!spread.test(x)) return named(x) ?? (joinedTexts(x) || /^["'`]/.test(x) ? 'a text' : 'a value');
    const inner = x.replace(spread, '').trim();
    const n = named(inner);
    return n ? `everything in ${n}` : partWords(inner, named) ?? sayPython(inner) ?? sayChain(inner, inner) ?? 'everything in another list';
  });
  const unnamed = (x) => /^(?:a value|a text|everything in another list|values, each once)$/.test(x);
  // (Two parts that would read the same, `...f(a.left), ...f(a.right)`: the code tells them apart.)
  if (said.some((x, i) => !unnamed(x) && x !== 'values in some cases' && said.indexOf(x) < i)) return 'unsaid';
  if (only && said.some(unnamed)) return null;
  if (said.every((x) => unnamed(x) || x === 'values in some cases') && said.some((x) => /another list|in some cases|each once/.test(x))) return 'unsaid';
  // (The same kind twice in a row is said once: "everything in other lists".)
  const PLURAL = { __proto__: null, 'a value': 'values', 'a text': 'texts', 'everything in another list': 'everything in other lists' };
  const out = [];
  for (const x of said) { if (x === 'values in some cases' && out[out.length - 1] === x) continue; if (unnamed(x) && PLURAL[x] && (out[out.length - 1] === x || out[out.length - 1] === PLURAL[x])) out[out.length - 1] = PLURAL[x]; else out.push(x); }
  // (A long list is said by how it starts.)
  return out.length > 4 ? `${out.slice(0, 3).join(', then ')}, and more` : out.join(', then ');
}

/** What `x += …` adds when the words for it are not known: its kind, so nothing is left out. */
function addedKind(value) {
  const t = String(value).trim();
  // Python and Ruby add each value of a list (Python of a tuple too): `lines += [f"{a}"]`, `lines += [""] + xs`.
  const listy = LANG === 'python' ? /^[[(]/ : /^(?:ruby|swift)$/.test(LANG) ? /^\[/ : null;
  if (listy?.test(t)) {
    const end = closeOf(t, 0);
    const inside = t.slice(1, end);
    if (end > 0 && (t[0] === '[' || splitTopArgs(inside).length > 1 || /,\s*$/.test(inside)) && /^\s*(?:$|\+(?!=))/.test(t.slice(end + 1))) return 'the values of a list';
  }
  if (/^&?format!\(/.test(t) && closeOf(t, t.indexOf('(')) === t.length - 1) return 'a text';
  if (/^[bru]{0,2}("""|''')(?:(?!\1)[\s\S])*\1$/i.test(t) || /^[bru]{1,2}(?:"[^"]*"|'[^']*')$/i.test(t) || joinedTexts(t)) return 'a text';
  return 'a worked-out value';
}

/** Texts joined together at the top level, and nothing else that could change what comes out: `a ${b}` + `c`, "x" + a. */
function joinedTexts(t) {
  let d = 0, from = 0, joins = 0, texts = 0;
  const part = (p) => { if (/^\$?(?:f|rf|fr|r)?["'`]/i.test(p.trim())) texts++; };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < t.length && t[j] !== c) { if (t[j] === '\\') j++; else if (c === '`' && t[j] === '$' && t[j + 1] === '{') { const k = closeOf(t, j + 1); if (k < 0) return false; j = k; } j++; }
      if (j >= t.length) return false;
      i = j; continue;
    }
    if (/[([{]/.test(c)) { d++; continue; }
    if (/[)\]}]/.test(c)) { d--; continue; }
    if (d) continue;
    if (c === '+') { part(t.slice(from, i)); from = i + 1; joins++; continue; }
    if (/[?|&<>=%*\/]/.test(c) || c === '-' || c === ',') return false;
  }
  part(t.slice(from));
  return joins > 0 ? texts > 0 : /^(?:`[\s\S]*`|\$"[\s\S]*"|f"[\s\S]*"|f'[\s\S]*')$/.test(t.trim()) && texts === 1;
}

/** What a message call writes, from its first argument: its text, a named value, or the result of a call. */
function messageWhat(args) {
  const t = String(args ?? '');
  let depth = 0, end = 0, q = null;
  for (; end < t.length; end++) {
    const c = t[end];
    if (q) { if (c === '\\') { end++; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { if (depth === 0) break; depth--; }
    else if (c === ',' && depth === 0) break;
  }
  let a = t.slice(0, end).trim();
  if (!a) return null;
  const more = t[end] === ',';
  if (LANG === 'python') a = a.replace(/^[fFrR]{1,2}(?=["'])/, '');
  if (/^["'`]/.test(a)) {
    // (Python f-string holes stay as written, `{name}`; a JavaScript template's values become «placeholders».)
    let text = a.startsWith('`') ? templateWithValues(a, 80) : wholeWords(firstText(a, 80));
    // Text joined with more (`"Total: " + t`, `"x %s" % a`) starts with this text and goes on; any other use of it
    // (`"=".repeat(40)`, `", ".join(xs)`, `"a" if x else "b"`) is not this text.
    if (!a.startsWith('`') && !wholeText(a)) {
      if (!text || !/^\s*[+%]/.test(a.slice(firstTextEnd(a) + 1)) || /\?|\bif\b/.test(blankText(a))) return null;
      text = /^\s*%/.test(a.slice(firstTextEnd(a) + 1)) ? text.replace(/%[-+ #0-9.]*[sdifrxXeEgGcuo]/g, '…') : `${text.replace(/…$/, '')}…`;
      return /\w/.test(text) ? `"${text}"${more ? ', and more' : ''}` : null;
    }
    // printf-style holes filled by the values after it (`"Starting job %s", job_id`) are shown as "…".
    if (text && more) text = text.replace(/%[-+ #0-9.]*[sdifrxXeEgGcuo]|\{\}/g, '…');
    return text && /\w/.test(text) ? `"${text}"${more && !/…/.test(text) ? ', and more' : ''}` : null;
  }
  const tail = more ? ', and more' : '';
  if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(a)) return `${possessiveWords(a)}${tail}`;
  const c = callee(a);
  if (c && closeOf(a, a.indexOf('(')) === a.length - 1) return `the result of ${callWords(c, a)}${tail}`;
  return null;
}
function firstArgs(text) {
  const open = text.indexOf('(');
  return open >= 0 ? text.slice(open + 1, open + 120) : '';
}

/** A value without the type it is cast to at its end (`x as Foo<Bar>`); `x as u64 > 3` is a comparison and keeps it all. */
const CAST_END = /\s+as\s+[A-Za-z_][\w.]*(?:<[\w.<>\[\]|, ]*>)?(?:\[\])*(?:\s*\|\s*[A-Za-z_][\w.]*(?:<[\w.<>\[\]|, ]*>)?(?:\[\])*)*$/;
const withoutCast = (e) => { const t = e.replace(CAST_END, ''); return t !== e && LANG && LANG !== 'typescript' && /\|/.test(e.slice(t.length)) ? e : t; };
function sayValue(expr) {
  if (/^(?:new\.target|import\.meta)\b/.test(String(expr).trim())) return null;
  if (/^[A-Z][A-Za-z0-9]*\.[A-Z][A-Z0-9_]+$/.test(stripTail(expr))) return plainEnums(stripTail(expr));
  const e = withoutCast(stripTail(expr));
  // A setting read from the environment: `process.env.HOST` -> "the HOST setting" (as in conditions, requestIdioms).
  let envName;
  if ((envName = /^process\s*\.\s*env\s*(?:\.\s*([A-Za-z_]\w*)|\[\s*['"`]([^'"`]+)['"`]\s*\])$/.exec(e))) return `the ${envName[1] || envName[2]} setting`;
  // Rust `Some(v)` / `Ok(v)` hand back v (there is one / it worked); they are not calls.
  let rw;
  if (LANG === 'rust' && (rw = e.match(/^(Some|Ok)\s*\(/)) && closeOf(e, rw[0].length - 1) === e.length - 1) {
    const inner = e.slice(rw[0].length, -1).trim();
    const v = /^\*?[A-Za-z_][\w.]*$|^(["'])(?:\\.|(?!\1)[^\\])*\1$|^-?\d+(?:\.\d+)?$/.test(inner) ? sayValue(inner.replace(/^\*/, '')) : inner === '()' ? 'nothing' : null;
    return v ? `${v}${rw[1] === 'Some' ? ' (Some)' : ' (Ok)'}` : null;
  }
  const py = sayPython(e);
  if (py) return py;
  const common = sayCommon(e);
  if (common) return common;
  // Swift `SocketAddress.init(…)` makes a new SocketAddress.
  if (LANG === 'swift' && /^[A-Z][\w.]*\.init\(/.test(e) && closeOf(e, e.indexOf('(')) === e.length - 1) return `a new ${e.slice(0, e.indexOf('.init(')).split('.').pop()}`;
  // Swift text with values inside: the literal kept exactly, each value a «placeholder» (docs/spec.md).
  if (LANG === 'swift' && /^"/.test(e) && /\\\(/.test(e)) { const tv = swiftTextWithValues(e); if (tv) return tv.length > 90 ? `${tv.slice(0, 88)}…"` : tv; }
  // Quoted text is kept exactly (its spaces, case, and escapes); a quote character inside keeps its own quotes ('"').
  if (/^(["'`])(?:\\.|(?!\1)[^\\])*\1$/.test(e) && !(/^`/.test(e) && /\$\{/.test(e))) { const inner = e.slice(1, -1); return /"/.test(inner) && e[0] !== '"' ? e : /\n/.test(inner) ? `"${clip(inner, 40)}"` : `"${inner.length > 40 ? `${inner.slice(0, 39)}…` : inner}"`; }
  if (/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(e) || /^(true|false|True|False|nil|null|None|undefined)$/.test(e)) return e;
  if (C_FAMILY.has(LANG) && /^-?(?:0[xX][\da-fA-F]+|\d+(?:\.\d+)?)[uUlLfF]*$/.test(e)) return e.replace(/(?<=\d|[a-fA-F])[uUlLfF]+$/, '').replace(/^(-?\d+(?:\.\d+)?)[uUlLfF]+$/, '$1');
  if (C_FAMILY.has(LANG) && /^(?:NULL|nullptr)$/.test(e)) return 'nothing';
  if (LANG === 'cpp' && /^\*this$/.test(e)) return 'itself';
  // Swift enum cases: .cancelled -> "cancelled"; .failure(error) -> "failure with error".
  if (LANG === 'swift' && /^\.[a-z]\w*(?:\(.*\))?$/.test(e)) {
    const sm = e.match(/^\.([a-z]\w*)(?:\((.*)\))?$/);
    const arg = sm[2] != null ? sm[2].trim() : '';
    return arg ? (/^[A-Za-z_][\w.]*$/.test(arg) ? `${words(sm[1])} with ${words(arg.split('.').pop())}` : words(sm[1])) : words(sm[1]);
  }
  if (C_FAMILY.has(LANG) && /^(?:[A-Za-z_]\w*::)+([A-Za-z_]\w*)$/.test(e)) return words(e.split('::').pop()); // token_type::parse_error
  const c = callee(e);
  if (c) {
    // `search.trim().length > 0` is not "the result of trim": the call must be the whole value.
    const open = e.indexOf('(', e.search(/[\w$]\s*(?:<[^()]*?>)?\s*\(/));
    const close = open < 0 ? -1 : closeOf(e, open);
    if (close >= 0 && close !== e.length - 1) return null;
    if (/^new\s/.test(e)) return `a new ${c.split('.').pop()}`;
    // Swift makes a value by calling its type: Loan(title: t) is a new Loan (so does C++: std::string(s)).
    if ((LANG === 'swift' || LANG === 'cpp') && /^[A-Z]\w*$/.test(c) && !/^[A-Z][A-Z0-9_]+$/.test(c) && !C_STYLE_FUNCTION.test(c)) return `a new ${c}`;
    // (A value Thunder can name, `Math.max(...nums)` "the largest of nums", is never "the result of max".)
    const named = sayAverage(e);
    if (named) return named;
    return `the result of ${callWords(c, e)}`;
  }
  if (LANG === 'swift' && /^[A-Za-z_][\w.]*\.count$/.test(e)) return `how many ${possessiveWords(e.replace(/\.count$/, ''))}`;
  // A path keeps its owner: `callback.call` is "the callback's call", not "call"; `Boolean.TYPE` stays as written.
  if (/^[A-Za-z_$][\w$.]*$/.test(e)) {
    const parts = e.replace(/^\$/, '').split('.').filter((p) => !/^(?:self|this)$/.test(p));
    if (parts.length > 1 && /^[A-Z][A-Z0-9_]+$/.test(parts[parts.length - 1])) return parts.slice(-2).join('.');
    // A constant keeps its name (`PATH_MAX`): "path max" would read as the variable path_max.
    if (parts.length === 1 && /^[A-Z][A-Z0-9]*_[A-Z0-9_]+$/.test(parts[0])) return parts[0];
    return parts.length > 1 ? possessiveWords(parts.join('.')) : words(parts[0] ?? e);
  }
  // (An index inside the path keeps the path as written: `cache[input].dup` is not "the input's dup".)
  if (/^\$?[A-Za-z_][\w$]*(?:\[\s*['"]?\w+['"]?\s*\]|->\w+|\.\w+)+$/.test(e)) return /\]/.test(e) && !C_FAMILY.has(LANG) && LANG !== 'swift' ? `\`${e}\`` : possessiveWords(e);
  return null;
}

/**
 * Simple arithmetic between two names or numbers, used for each side of a choice: `order.total - discount` -> "the
 * order's total minus discount". `+` only with a number (two names joined by `+` may be text put together).
 */
function sayArithmetic(expr) {
  // (`5 + weight * 2`: the part done first is said first, "weight times 2, plus 5", so the words cannot be read the other way.)
  const mix = String(expr).trim().match(/^([A-Za-z_$][\w$.]*|\d+(?:\.\d+)?)\s*([-+])\s*([A-Za-z_$][\w$.]*|\d+(?:\.\d+)?)\s*([*/])\s*([A-Za-z_$][\w$.]*|\d+(?:\.\d+)?)$/)
    || null;
  if (mix) {
    const inner = sayArithmetic(`${mix[3]} ${mix[4]} ${mix[5]}`), side = /^\d/.test(mix[1]) ? mix[1] : possessiveWords(mix[1]);
    if (inner && (mix[2] === '-' || /^\d/.test(mix[1]))) return mix[2] === '+' ? `${inner}, plus ${side}` : `${side} minus ${inner}`;
  }
  // (`n % 10`, `n // 2`: in Python and Ruby `%` also fills in a text, so there only with a number after it.)
  const whole = String(expr).trim().match(/^([A-Za-z_$][\w$.]*|\d+)\s*(%|\/\/)\s*([A-Za-z_$][\w$.]*|\d+)$/);
  if (whole && (whole[2] === '%' ? /^\d/.test(whole[3]) || !['python', 'ruby'].includes(LANG) : LANG === 'python')) {
    const [x, y] = [whole[1], whole[3]].map((v) => (/^\d/.test(v) ? v : possessiveWords(v)));
    return whole[2] === '%' ? `the remainder of ${x} divided by ${y}` : `${x} divided by ${y}, rounded down`;
  }
  const ar = String(expr).trim().match(/^([A-Za-z_$][\w$.]*|\d+(?:\.\d+)?)\s*([-+*/])\s*([A-Za-z_$][\w$.]*|\d+(?:\.\d+)?)$/);
  if (!ar || (ar[2] === '+' && !/^\d/.test(ar[1]) && !/^\d/.test(ar[3]))) return null;
  const side = (x) => (/^\d/.test(x) ? x : possessiveWords(x));
  return `${side(ar[1])} ${{ __proto__: null, '+': 'plus', '-': 'minus', '*': 'times', '/': 'divided by' }[ar[2]]} ${side(ar[3])}`;
}

/** Python comprehensions and the builtins that summarize a collection, said as what they produce. */
const PY_SUMMARY = [
  { re: /^any$/, say: (src, cond) => `whether any item in ${src}${cond ? ` where ${cond}` : ''} matches` },
  { re: /^all$/, say: (src, cond) => `whether every item in ${src}${cond ? ` where ${cond}` : ''} matches` },
  { re: /^sum$/, say: (src) => `the sum of ${src}` },
  { re: /^min$/, say: (src) => `the smallest of ${src}` },
  { re: /^max$/, say: (src) => `the largest of ${src}` },
  { re: /^(?:sorted)$/, say: (src) => `${src}, sorted` },
];
const lastSeg = (x) => words(String(x).trim().replace(/\(\)$/, '').split('.').pop());
/** "[r for r in rules if r.active]" -> "the items in rules where active"; "any(x.ok for x in xs)" -> "whether any item in xs matches". */
function sayPython(value) {
  const e = String(value).trim();
  // (Python 3.15 `[*x for x in xs]` puts every item of every x in one list: not one item for each x.)
  if (/^[\w.]*[[({]\s*\*/.test(e) && /\bfor\b/.test(e)) return null;
  let m = e.match(/^\[\s*(.+?)\s+for\s+([\w, ()]+?)\s+in\s+(.+?)(?:\s+if\s+(.+?))?\s*\]$/);
  if (m) {
    const [, expr, v, src, cond] = m;
    const vars = v.replace(/[()]/g, '').split(/\s*,\s*/);
    const bareCond = cond && cond.replace(new RegExp(`\\b(?:${vars.join('|')})\\.`, 'g'), '');
    const condSaid = cond ? (/^\w+$/.test(bareCond) ? words(bareCond) : sayCodeCondition(bareCond)) : null;
    // (A test on the item's own field reads "whose": "the items in people whose age is at least 18".)
    const own = cond && vars.length === 1 && new RegExp(`^${vars[0]}\\.\\w+`).test(cond.trim()) && !/\b(?:and|or)\b/.test(cond);
    if (vars.includes(expr.trim()) && condSaid && own && /^\w+$/.test(bareCond.trim())) return `the ${condSaid} items in ${lastSeg(src)}`;
    if (vars.includes(expr.trim())) return condSaid ? `the items in ${lastSeg(src)} ${own ? 'whose' : 'where'} ${condSaid}` : `the items in ${lastSeg(src)}`;
    const fieldOnly = vars.length === 1 && !cond && new RegExp(`^${vars[0]}\\.(\\w+)$`).exec(expr.trim());
    if (fieldOnly) return eachOf(lastSeg(src), words(fieldOnly[1]));
    return `one ${lastSeg(expr.replace(/\(.*$/, ''))} for each item in ${lastSeg(src)}${condSaid ? ` where ${condSaid}` : ''}`;
  }
  if ((m = e.match(/^\{\s*(.+?)\s*:\s*.+?\s+for\s+[\w, ()]+?\s+in\s+(.+?)(?:\s+if\s+.+?)?\s*\}$/))) return `a lookup by ${lastSeg(m[1])} built from ${lastSeg(m[2])}`;
  if ((m = e.match(/^len\(\s*([\w.]+)\s*\)$/))) return `how many ${lastSeg(m[1])}`;
  if ((m = e.match(/^len\(\s*([\w.]+)\.split\(\s*\)\s*\)$/))) return `the number of words in ${lastSeg(m[1])}`;
  if ((m = e.match(/^(\w+)\(\s*(.+?)\s+for\s+([\w, ()]+?)\s+in\s+(.+?)(?:\s+if\s+(.+?))?\s*\)$/))) {
    const hit = PY_SUMMARY.find((k) => k.re.test(m[1]));
    // (`any(i.late > 30 for i in xs)`, `sum(i.price * i.qty for i in items)`: the test or the value said.)
    if (hit && !m[5] && /^\w+$/.test(m[3].trim())) {
      const one = m[3].trim();
      if (/^(?:any|all)$/.test(m[1])) { const t = itemTest(`(${one} => ${m[2]})`); if (t) return eachSays(m[1] === 'any' ? 'any' : 'every', lastSeg(m[4]), t); }
      if (m[1] === 'sum') { const v = sayArithmetic(m[2].replace(new RegExp(`\\b${one}\\.`, 'g'), '')); const f = new RegExp(`^${one}\\.(\\w+)$`).exec(m[2].trim()); if (v || f) return `the sum of ${v ?? words(f[1])} over ${lastSeg(m[4])}`; }
    }
    if (hit) {
      const vars = m[3].replace(/[()]/g, '').split(/\s*,\s*/);
      const condSaid = m[5] ? sayCodeCondition(m[5].replace(new RegExp(`\\b(?:${vars.join('|')})\\.`, 'g'), '')) : null;
      return hit.say(lastSeg(m[4]), condSaid);
    }
  }
  if ((m = e.match(/^(any|all|sum|min|max|sorted)\(\s*([\w.]+)\s*\)$/))) return PY_SUMMARY.find((k) => k.re.test(m[1])).say(lastSeg(m[2]));
  return null;
}

/**
 * Everyday value shapes said as what they are, the same in every language: a new object, a value looked up by
 * key, text built from parts, a conversion. Null when the shape is not one of these.
 */
/** True for a PHP choice whose last part is another choice with no brackets around it: `a ? b : c ? d : e`. */
export function phpNestedChoice(text) {
  const t = blankText(String(text));
  let depth = 0, choices = 0, short = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (depth === 0 && c === '?' && t[i + 1] === '?') i++;
    else if (depth === 0 && c === '?' && t[i + 1] !== '.' && t[i + 1] !== '-') { choices++; if (t[i + 1] === ':') short = true; }
  }
  return choices > 1 && !short;
}

function sayCommon(value) {
  const place = placeKey(), key = String(value);
  let here = COMMON.get(place);
  if (!here) COMMON.set(place, here = new Map());
  const known = here.get(key);
  if (known !== undefined) return known;
  const outer = USED_CONTEXT;
  USED_CONTEXT = false;
  const r = sayCommonNew(value);
  if (!USED_CONTEXT && r !== undefined) here.set(key, r);
  USED_CONTEXT ||= outer;
  return r;
}
function sayCommonNew(value) {
  const e = withoutCast(String(value).trim());
  let m;
  if (LANG === 'php' && phpNestedChoice(e)) return null;
  // cond ? a : b  ->  "a if cond, otherwise b" (not TypeScript optional types or labels).
  // Each side must be said in full (a value, simple arithmetic, or a plain name or path); anything else and the
  // whole choice is left unsaid rather than half-said.
  const side = (x) => { const t = x.trim(); return sayValue(t) ?? sayArithmetic(t) ?? (/^\$?[\w$]+(?:\.[\w$]+)*$/.test(t) ? possessiveWords(t) : null); };
  const choice = (yes, cond, no) => {
    if (![yes, cond, no].every((x) => balancedText(x))) return null;
    const a = side(yes), b = side(no), c = sayCodeCondition(cond);
    return a != null && b != null && !isCodeWords(c) ? `${a} if ${c}, otherwise ${b}` : null;
  };
  if ((m = e.match(/^(.+?)\s+\?\s+([^:?]+?)\s+:\s+([^:?]+)$/)) && !/^(?:[\w$]+\??\s*:)/.test(e)) return choice(m[2], m[1], m[3]);
  if ((m = e.match(/^(.+?)\s+if\s+(.+?)\s+else\s+(.+)$/)) && !/^(?:if|unless)\b/.test(e)) return choice(m[1], m[2], m[3]);
  // An `if` used as a value, said like a ternary: Kotlin `if (a) b else c`, Rust `if a { b } else { c }`,
  // Ruby `if a then b else c end`.
  const ifValue = ifAsValue(e);
  if (ifValue) return choice(ifValue.yes, ifValue.cond, ifValue.no);
  // (Only when the new value is the whole expression: `Builder::new().x(1).build()` is what build makes, not a builder.)
  if (((m = e.match(/^&?([A-Z]\w*)(?:::new\s*\(|\s*\{)/)) || (m = e.match(/^(?:[\w.]+\.)?([A-Z]\w*)\{/))) && [-1, (LANG === "rust" ? e.replace(/(?:\.unwrap\(\)|\?)$/, "") : e).length - 1].includes(closeOf(e, m[0].length - 1))) return `a new ${m[1]}`;
  if ((m = e.match(/^new\s*\(\s*(?:[\w]+\.)?([A-Z]\w*)\s*\)$/))) return `a new ${m[1]}`;
  if ((m = e.match(/^&([A-Z]\w*)$/))) return `a new ${m[1]}`;
  if ((m = e.match(/^[\w.]+\.(?:get|get_or_404|find|Find|findById|find_by_id)\(\s*([A-Z]\w*)\s*,\s*([\w.]+)\s*\)$/))) return `the ${m[1]} with ${lastSeg(m[2])}`;
  // (A key that is another value's field keeps its owner: `touched.get(f.id)` is "the entry for f's id in touched".)
  if ((m = e.match(/^([\w.]+)\.get\(\s*([A-Za-z_][\w.]*)\s*[,)]/)) || (m = e.match(/^([\w.]+)\[\s*([A-Za-z_][\w.]*)\s*\]$/))) return /\./.test(m[2]) && !/^(?:self|this)\./.test(m[2]) ? `the entry for ${possessiveWords(m[2])} in ${possessiveWords(m[1])}` : `the ${lastSeg(m[2])} entry in ${possessiveWords(m[1])}`;
  // Everyday Python calls, said by what they give back (only when what they are given is a name).
  if (LANG === 'python') {
    const plain = (x) => (/^[A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)*$/.test(String(x).trim()) ? possessiveWords(String(x).trim()) : null);
    let mm;
    // A class called like a function makes a new object: `FontDict()` is a new FontDict.
    if ((mm = e.match(/^([A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*)\(\s*\)$/))) return `a new ${mm[1]}`;
    if ((mm = e.match(/^(list|tuple|set|frozenset|sorted|reversed)\(\s*([^(),]+?)\s*\)$/)) && plain(mm[2])) return { __proto__: null, list: `${plain(mm[2])}, as a list`, tuple: `${plain(mm[2])}, as a tuple`, set: `the different values in ${plain(mm[2])}`, frozenset: `the different values in ${plain(mm[2])}`, sorted: `${plain(mm[2])}, sorted`, reversed: `${plain(mm[2])}, in reverse order` }[mm[1]];
    if ((mm = e.match(/^([\w.]+)\.index\(\s*([^(),]+?)\s*\)$/)) && plain(mm[1]) && plain(mm[2])) return `the position of ${plain(mm[2])} in ${plain(mm[1])}`;
  }
  // Everyday JavaScript and TypeScript calls, said by what they give back (only when what they are given is a name).
  if (LANG === 'typescript' || LANG === 'javascript') {
    const plain = (x) => (/^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)*$/.test(String(x).trim()) ? possessiveWords(String(x).trim().replace(/\?\./g, '.')) : null);
    const one = (re) => { const mm = e.match(re); return mm ? plain(mm[1]) : null; };
    let w;
    if ((w = one(/^Object\.keys\(\s*([^(),]+?)\s*\)$/))) return `the keys of ${w}`;
    if ((w = one(/^Object\.values\(\s*([^(),]+?)\s*\)$/))) return `the values in ${w}`;
    if ((w = one(/^Object\.entries\(\s*([^(),]+?)\s*\)$/))) return `each key and value in ${w}`;
    if ((w = one(/^Date\.parse\(\s*([^(),]+?)\s*\)$/))) return `the time written in ${w}`;
    if ((w = one(/^Array\.from\(\s*([^(),]+?)\s*\)$/))) return `a list made from ${w}`;
    if ((m = e.match(/^([A-Z][\w$]*)\.from\(\s*([^(),]+?)\s*\)$/)) && plain(m[2])) return `a ${m[1]} made from ${plain(m[2])}`;
    if ((m = e.match(/^([\w$.]+)\.exec\(\s*([^(),]+?)\s*\)$/)) && /(?:^|[._$])(?:re|rx|reg|regex|regexp|pattern)$|(?:Re|RE|Rx|Regex|RegExp|Regexp|Pattern|_re|_RE|_REGEX|_PATTERN|REGEX|REGEXP|PATTERN)$/.test(m[1]) && plain(m[1]) && plain(m[2])) return `the first match of ${plain(m[1])} in ${plain(m[2])}`;
    if ((m = e.match(/^([A-Z][\w$]*)\.parse\(\s*([^(),]+?)\s*\)$/)) && plain(m[2]) && m[1] !== 'JSON' && m[1] !== 'Date') return `${plain(m[2])}, checked and read by ${m[1]}`;
    if ((m = e.match(/^Math\.(max|min)\(\s*([^()]+?)\s*\)$/))) {
      const xs = splitTopArgs(m[2]).map(plain);
      if (xs.length >= 2 && xs.every(Boolean)) return `the ${m[1] === 'max' ? 'largest' : 'smallest'} of ${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
    }
    if ((m = e.match(/^Math\.(round|floor|ceil|abs|trunc)\(\s*([^(),]+?)\s*\)$/)) && plain(m[2])) return { __proto__: null, round: `${plain(m[2])} rounded`, floor: `${plain(m[2])} rounded down`, ceil: `${plain(m[2])} rounded up`, abs: `the absolute value of ${plain(m[2])}`, trunc: `${plain(m[2])} without its fraction` }[m[1]];
  }
  const wholeCall = (() => { const c = e.match(/^(?:new\s+)?[\w$.]+(?:<[^()]*?>)?\s*\(/); return !!c && closeOf(e, c[0].length - 1) === e.length - 1; })();
  if (/["'`]\s*\+|\+\s*["'`]/.test(e) && !/[<>=!&|]/.test(e) && !wholeCall) return 'text built from its parts';
  // PHP joins text with ` . ` (spaced when PHP is read): `$a . ':' . $b`.
  if (!wholeCall && /\s\.\s/.test(e.replace(/(["'])(?:\\.|(?!\1)[^\\])*\1/g, 'Q')) && !/[<>=!&|?]/.test(e.replace(/(["'])(?:\\.|(?!\1)[^\\])*\1/g, 'Q'))) return 'text built from its parts';
  if ((m = e.match(/^[A-Za-z_][\w.]*(\s*,\s*[A-Za-z_][\w.]*)+$/))) return e.split(/\s*,\s*/).map(lastSeg).join(' and ');
  // (`make([]string, len(m))` has len(m) items, each the empty value; only `make([]T, 0…)` is empty.)
  if ((m = e.match(/^make\(\s*(\[\]|map\[)/))) { const a = splitTopArgs(e.slice(e.indexOf('(') + 1, -1)); if (m[1] === '[]' && a.length > 1 && !/^0$/.test(a[1].trim())) return null; return m[1] === '[]' ? 'an empty list' : 'an empty lookup table'; }
  // A JavaScript template or a Python f-string whose values are plain names: the text kept exactly, each value a
  // «placeholder» (as for Swift); anything worked out inside a placeholder stays a summary.
  if (/^`/.test(e) || /^f["']/.test(e)) { const tv = templateTextWithValues(e); if (tv) return tv.length > 90 ? `${tv.slice(0, 88)}…"` : tv; }
  // (A value worked out inside a JavaScript template is shown as «…», as in messages: the text around it is exact.)
  if (/^`/.test(e) && /\$\{/.test(e)) { const q = templateWithValues(e, 80); if (q != null && !/"/.test(q)) return `"${q}"`; }
  if (/^(?:f|rf|fr)["']/.test(e) || /^`[^`]*\$\{/.test(e) || /^\$"/.test(e) || /^(?:fmt\.Sprintf|String\.format|format!)\(/.test(e)) return 'text built from its parts';
  // (`d.get("k", fallback)`: the fallback is said too, never dropped.)
  if ((m = e.match(/^([\w.]+)\.get\(\s*["'`]([\w.\-: ]{1,40})["'`]\s*\)$/))) return `the "${m[2]}" value from ${lastSeg(m[1])}`;
  if (LANG === 'python' && (m = e.match(/^([\w.]+)\.get\(\s*["'`]([\w.\-: ]{1,40})["'`]\s*,\s*(.+?)\s*\)$/)) && balancedText(m[3])) {
    const d = /^[A-Za-z_][\w.]*$/.test(m[3]) && !/^(?:None|True|False)$/.test(m[3]) ? possessiveWords(m[3]) : sayValue(m[3]);
    if (d && d.length < 40) return `the "${m[2]}" value from ${lastSeg(m[1])}, or ${d} if it has none`;
  }
  if ((m = e.match(/^([\w.]+)\[\s*["'`]([\w.\-: ]{1,40})["'`]\s*\]$/))) return `the "${m[2]}" value from ${lastSeg(m[1])}`;
  if (FN_CONTEXT?.language === 'ruby' && (m = e.match(/^@?([\w.]+)\[\s*:(\w+)\s*\]$/))) return `the "${m[2]}" value from ${lastSeg(m[1])}`;
  if ((m = e.match(/^([\w.]+)\.split\(\s*["'`]([^"'`]{0,10})["'`]/))) return `${lastSeg(m[1])} split at "${m[2]}"`;
  if ((m = e.match(/^@?([\w.]+?)(?:\.copy|\.clone|\.Clone|\.dup)(?:\(\))?$/))) return `a copy of ${lastSeg(m[1])}`;
  if ((m = e.match(/^@?([\w.]+\[[^\[\]]+\])(?:\.copy|\.clone|\.Clone|\.dup)(?:\(\))?$/))) return `a copy of \`${m[1]}\``;
  if ((m = e.match(/^(?:str|String|string)\(\s*([\w.]+)\s*\)$/)) || (m = e.match(/^([\w.]+)\.(?:toString\(\)|to_s(?:\(\))?|ToString\(\))$/))) return `${lastSeg(m[1])} as text`;
  if ((m = e.match(/^(?:int|float|Number|parseInt|parseFloat|strconv\.Atoi|Integer\.parseInt|int\.Parse)\(\s*([\w.]+)/))) return `${lastSeg(m[1])} as a number`;
  if ((m = e.match(/^(?:JSON\.parse|json\.loads|json\.load|JsonSerializer\.Deserialize\w*)\(\s*([\w.]+)/))) return `${lastSeg(m[1])} read as JSON`;
  if ((m = e.match(/^(?:JSON\.stringify|json\.dumps|JsonSerializer\.Serialize)\(\s*([\w.]+)/))) return `${lastSeg(m[1])} written as JSON`;
  if (/^(?:dict|Map|HashMap|map)\(\s*\)$|^\{\s*\}$|^new (?:Map|HashMap|Dictionary)(?:<[^()]*>)?\s*(?:\(\s*\))?\s*(?:\{\s*\})?$/.test(e)) return 'an empty lookup table';
  if (/^(?:list|Array|ArrayList|vec!?)\(?\s*\)?$|^\[\s*\]$|^new (?:ArrayList|List)(?:<[^()]*>)?\s*(?:\(\s*\))?\s*(?:\{\s*\})?$/.test(e)) return 'an empty list';
  if ((m = e.match(/^len\(\s*([\w.]+)\s*\)$/)) || (m = e.match(/^([\w.]+)\.(?:length|size\(\)|Count|count\(\)|len\(\))$/))) return `how many ${lastSeg(m[1])}`;
  // Python `set()` / JavaScript `new Set()`: an empty set (of different values).
  if (/^(?:set|frozenset)\(\s*\)$|^new Set(?:<[^()]*>)?\(\s*\)$/.test(e)) return 'an empty set';
  // A list written out of plain names, numbers, and short texts: `[a, b]` "a list of a and b".
  if ((m = e.match(/^\[\s*(.+?)\s*,?\s*\]$/)) && !/\bfor\b/.test(m[1])) {
    const items = splitTopArgs(m[1]).map((x) => x.trim());
    const said = items.map((x) => (/^[A-Za-z_][\w.]*$/.test(x) && !/^(?:None|null|undefined|True|False|true|false|self|this)$/.test(x) ? possessiveWords(x) : /^-?\d+(?:\.\d+)?$/.test(x) ? x : /^(["'])[\w .:/-]{0,24}\1$/.test(x) ? `"${x.slice(1, -1)}"` : null));
    if (items.length && items.length <= 4 && said.every(Boolean)) return items.length === 1 ? `a list with only ${said[0]}` : `a list of ${listWords(said)}`;
  }
  // Python slices and the last item: `xs[1:]` "xs without the first 1", `xs[:3]` "the first 3 of xs", `xs[-1]`.
  if (LANG === 'python' && (m = e.match(/^([A-Za-z_][\w.]*)\[\s*(-?\d+)?\s*(:)?\s*(-?\d+)?\s*\]$/)) && (m[3] || m[2] === '-1')) {
    const t = sliceWords(m[3] ? m[2] : undefined, m[3] ? m[4] : undefined, m[3] ? null : m[2]);
    if (t) return t.replace('{x}', possessiveWords(m[1]));
  }
  return null;
}
/** `if (a) b else c` / `if a { b } else { c }` / `if a then b else c end` as { cond, yes, no }; null otherwise. */
function ifAsValue(e) {
  let m;
  if ((m = e.match(/^if\s*\(/))) {
    const close = matchingClose(e, e.indexOf('('));
    if (close < 0) return null;
    const rest = e.slice(close + 1).match(/^\s*(?:\{\s*([^{};]+?)\s*\}|([^{};]+?))\s+else\s+(?:\{\s*([^{};]+?)\s*\}|([^{};]+))$/);
    if (rest) return { cond: e.slice(e.indexOf('(') + 1, close), yes: rest[1] ?? rest[2], no: rest[3] ?? rest[4] };
    return null;
  }
  if ((m = e.match(/^if\s+([^{}]+?)\s*\{\s*([^{};]+?)\s*\}\s*else\s*\{\s*([^{};]+?)\s*\}$/))) return { cond: m[1], yes: m[2], no: m[3] };
  if ((m = e.match(/^if\s+(.+?)\s+then\s+(.+?)\s+else\s+(.+?)\s+end$/))) return { cond: m[1], yes: m[2], no: m[3] };
  if ((m = e.match(/^unless\s+(.+?)\s+then\s+(.+?)\s+else\s+(.+?)\s+end$/))) return { cond: m[1], yes: m[3], no: m[2] };
  return null;
}

/** The text with every bracketed group (and quoted text) replaced by one placeholder: what is left is top level. */
const topLevel = (e) => { if (!/["'`([{]/.test(e)) return String(e); let t = String(e).replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, 'Q'); for (let k = 0; k < 20 && /\([^()]*\)|\[[^\[\]]*\]|\{[^{}]*\}/.test(t); k++) t = t.replace(/\([^()]*\)|\[[^\[\]]*\]|\{[^{}]*\}/g, 'P'); return t; };
/** One part of an and / or that is plainly a yes/no: a comparison, a negation, true/false, or a yes/no name or call. */
function boolish(term) {
  let t = String(term).trim();
  while (wrapped(t)) t = t.slice(1, -1).trim();
  if (/^(?:!|not\s)/.test(t) || /^(?:true|false|True|False)$/.test(t)) return true;
  const parts = splitLogic(t);
  if (parts && parts.terms.length > 1) return parts.terms.every(boolish);
  const top = topLevel(t);
  if (/[=!]==?|<=|>=|(?<![-=<])<(?![<=-])|(?<![-=>])>(?![>=])|\binstanceof\b|\bis\b|\bin\b|\bnot in\b/.test(top)) return true;
  return /(?:^|\.)(?:is|has|can|should|was|are|does|did|will|needs?|allows?|includes|contains|starts[Ww]ith|ends[Ww]ith|matches|test|exists?|isEmpty|isNaN|isArray|empty\??)(?:[A-Z_]\w*)?\s*(?:\(.*\))?\??$/.test(t) || /\w\?(?:\(.*\))?$/.test(t);
}
/**
 * True when an and / or gives back one of its values, not yes or no: in JavaScript, Python, and Ruby
 * `queue || []` is the queue (or a new list), and `x or default` is x when it has a value.
 */
function valueLogic(e) {
  if (!/^(?:javascript|typescript|python|ruby)$/.test(LANG)) return false;
  let t = String(e).trim();
  while (wrapped(t)) t = t.slice(1, -1).trim();
  const parts = splitLogic(t);
  if (!parts || parts.terms.length < 2) return false;
  // `a && b` gives back b when a holds: it is yes or no when b is. `a || b` is yes or no when every part is.
  if (parts.ops.every((o) => o === 'and')) return !boolish(parts.terms[parts.terms.length - 1]);
  return !parts.terms.every(boolish);
}

/** A boolean expression (comparison or logic), said as a yes/no question. */
const LOGIC = /(&&|\|\||[<>]=?|[!=]==?|\band\b|\bor\b|\bnot\b|\bis\b|^\s*!)/;
function sayWhether(expr) {
  const e = String(expr).trim();
  // (Type arguments are not comparisons: `.filterIsInstance<Dns.Record>()` gives back a list.)
  const noGenerics = e.replace(/([\w$])<[\w.?, <>\[\]*]*>(?=\s*[(.:]|\s*$)/g, '$1');
  if (!LOGIC.test(noGenerics.replace(/->/g, '.')) || /=>|\blambda\b|\s\?\s.*:/.test(e)) return null;
  if (valueLogic(e)) return null;
  // (An assignment inside the value, `(cache ||= {})`, gives back what is stored: not yes or no.)
  if (/\|\|=|&&=|\?\?=|[-+*/%]=|(?<![=!<>:])=(?![=>~])/.test(topLevel(e).replace(/^\((.*)\)$/, '$1')) || /\|\|=|&&=|\?\?=/.test(e)) return null;
  // (`bin_sig << 4` shifts bits: it is not a comparison.)
  if (/<<|>>/.test(e.replace(/(["'])(?:\\.|(?!\1)[^\\])*\1/g, 'Q'))) return null;
  // (A Swift range `a..<b` is not a comparison, and `(a, b)` is two values, not one yes/no.)
  if (LANG === 'swift' && (/\.\.[.<]/.test(e) || splitTopArgs(e.replace(/^\((.*)\)$/, '$1')).length > 1)) return null;
  const said = sayCodeCondition(e);
  return isCodeWords(said) ? null : `whether ${said}`;
}

// ── What the function around a statement is: its inputs, so `next(…)` can be told apart from a local helper ──
let FN_CONTEXT = null;
// Set when words depended on the function's inputs or on where it is called from, so they are not reused elsewhere.
let USED_CONTEXT = false;
const contextPart = (k) => { USED_CONTEXT = true; return FN_CONTEXT?.[k]; };
// What most words depend on in the function around them: its language, and what `request` and `next` are in it.
const PLACES = new WeakMap();
const placeKey = () => {
  if (!FN_CONTEXT) return `${LANG}|-`;
  let k = PLACES.get(FN_CONTEXT);
  if (k == null) PLACES.set(FN_CONTEXT, k = `${FN_CONTEXT.language || ''}|${webRequest()}|${nextKind()}`);
  return `${LANG}|${k}`;
};
/** Read steps with the function's inputs known ({ params: [{ name, type }], language }). */
export function withFunctionContext(ctx, fn) {
  const before = FN_CONTEXT;
  FN_CONTEXT = ctx;
  try { return fn(); } finally { FN_CONTEXT = before; }
}
/**
 * What `next` is in this function: 'middleware' (Express/Koa/Fastify style `(req, res, next)` or a NextFunction),
 * 'pipeline' (a .NET handler delegate: calling it runs the rest of the pipeline and gives its answer), or null
 * (a local helper named next, or no such input): then `next(x)` is an ordinary call.
 */
function nextKind() {
  const ps = FN_CONTEXT?.params || [];
  // A route handler's `next` (`app.get('/', function (req, res, next) { … })`).
  if (FN_CONTEXT?.route && !ps.some((x) => x.name === 'next' && /Delegate|Func</.test(String(x.type || '')))) return 'middleware';
  const p = ps.find((x) => x.name === 'next');
  if (!p) return null;
  if (/RequestHandlerDelegate|Delegate\b|Func</.test(String(p.type || ''))) return 'pipeline';
  if (/NextFunction|Next\b/.test(String(p.type || ''))) return 'middleware';
  const names = ps.map((x) => x.name);
  const i = names.indexOf('next');
  if (i >= 1 && /^(?:req|request|res|response|reply|ctx|context|c|err|error|e)$/.test(names[i - 1] || '')) return 'middleware';
  return null;
}

/** Classify one statement (its first line or header). Returns { kind, says, code } where code is the original text. */
const CHAIN = [
  { re: /\.(?:map|Select|flatMap|SelectMany|map_values|collect\{)\s*[({]/g, say: (src) => `one for each item in ${src}` },
  { re: /\.(?:reject|filterNot|exclude|delete_if|reject!)\s*[({]/g, say: (src) => `the items in ${src} that do not match` },
  { re: /\.(?:filter|Where|filter_map|select|grep)\s*[({]/g, say: (src) => `the items in ${src} that match` },
  // (Only with a test to match: `svc.find(id)` and `rows.First()` find something else.)
  { re: /\.(?:find|First|FirstOrDefault|find_first|detect)\s*[({]/g, say: (src) => `the first item in ${src} that matches`, test: true },
  { re: /\.(?:some|Any|any)\s*[({]/g, say: (src) => `whether any item in ${src} matches` },
  { re: /\.(?:every|All|all)\s*[({]/g, say: (src) => `whether every item in ${src} matches` },
  { re: /\.(?:reduce|Aggregate|fold|inject|sum|Sum)\s*[({]/g, say: (src) => `a total over ${src}` },
  { re: /\.(?:sort|sorted|OrderBy|sortBy|sort_by)\s*[({]/g, say: (src) => `${src}, sorted` },
  { re: /\.(?:join|Join|joinToString)\s*[({]/g, say: (src) => `${src} joined into text` },
];
/** What may follow the last collection step without changing what the value is: `.toList()`, `.collect(…)`, `?`. */
const CHAIN_END = /^(?:\s*\.\s*(?:toList|ToList|toArray|ToArray|to_a|to_list|collect|toSet|ToSet|asIterable|ToListAsync|ToArrayAsync)\s*(?:::<[^()]*>)?\s*(?:\([^()]*(?:\([^()]*\))?[^()]*\))?)*\s*\??\s*;?$/;
/**
 * "items.filter(x => …)" -> "the items in items that match". Only the chain's own steps count: a method called inside a
 * callback (`items.map(x => x.tags.some(…))`) is not a step of the chain. One step, or a filter followed by a map or
 * a sort; any other chain is left to the general reading.
 */
function sayChain(value, whole = null) {
  // In Rust, `.map` straight on a value (not on `.iter()`) is on an Option or a Result: it changes the value if
  // there is one; it does not go through items.
  if (FN_CONTEXT?.language === 'rust' && !/\.(?:iter|into_iter|iter_mut|chars|bytes|lines|split\w*|keys|values|windows|chunks)\(\)/.test(value) && /\.(?:map|filter|and_then|find)\s*\(/.test(value)) return null;
  // The brackets' insides (callbacks and arguments) and texts are blanked: what is left is the chain itself.
  const top = chainOnly(value);
  const hits = [];
  if (!top.includes('.')) return null;
  for (const c of CHAIN) for (const m of top.matchAll(c.re)) {
    const open = m.index + m[0].length - 1;
    if (c.test && value[open] === '(' && !/^\(\s*(?:async\s*)?(?:\(|\||&|function\b|fn\b|func\b|[\w$]+\s*=>|\w+\s*->|\w*::|\\)/.test(value.slice(open))) return null;
    hits.push({ index: m.index, open, c });
  }
  if (!hits.length) return null;
  hits.sort((x, y) => x.index - y.index);
  // The items are the source's only when the first collection step comes straight after a plain name or path: in
  // `Orderer.Prioritize(list, r).Select(…)` they are what Prioritize gives back, not the orderer's.
  const src = value.slice(0, hits[0].index).replace(/^await\s+/, '').replace(/\.(?:iter|into_iter|stream|asSequence|values|keys|entries)\(\)$/, '');
  if (!/^[A-Za-z_$#][\w$#.]*$/.test(src)) return null;
  // (The last step's brackets close at the end: what is done with its result, `.length`, `[0]`, `+ 1`, is not it.)
  // (A callback over several lines closes later in the statement: what follows it is looked at there.)
  let text = value, open = hits[hits.length - 1].open;
  if (closeOf(text, open) < 0 && whole) {
    const step = value.slice(hits[hits.length - 1].index, open + 1);
    const at = String(whole).indexOf(step);
    if (at >= 0) { text = String(whole).trim(); open = text.indexOf(step) + step.length - 1; }
  }
  const end = closeOf(text, open);
  if (end < 0 || !CHAIN_END.test(text.slice(end + 1))) return null;
  const name = words(src.split('.').pop().replace(/^#/, ''));
  const last = hits[hits.length - 1].c;
  const KEEPS = CHAIN[2], MAKES = CHAIN[0], FIND = CHAIN[3], ANY = CHAIN[4], EVERY = CHAIN[5], TOTAL = CHAIN[6];
  // (Said with its test when the small function is one plain question about the item: "the items in orders whose
  // total is more than 10", "the first item in users whose id is wanted", "the sum of price over …".)
  const testOf = (h) => itemTest(text.slice(h.open, closeOf(text, h.open) + 1));
  const kept = (h) => { const t = testOf(h); return !t ? null : /^that are (?!not )\w+$/.test(t) ? `the ${t.slice(9)} items in ${name}` : `the items in ${name} ${t}`; };
  if (hits.length === 1) {
    const t = last === TOTAL ? null : testOf(hits[0]);
    if (t && last === KEEPS) return /^that are (?!not )\w+$/.test(t) ? `the ${t.slice(9)} items in ${name}` : `the items in ${name} ${t}`;
    if (t && last === FIND) return `the first item in ${name} ${t}`;
    if (t && last === ANY) return eachSays('any', name, t);
    if (t && last === EVERY) return eachSays('every', name, t);
    // (`users.map((u) => u.name)`: "each user's name", never "one for each item", which loses what it takes.)
    if (last === MAKES) { const f = /^\(\s*\(?\s*([A-Za-z_$]\w*)\s*\)?\s*=>\s*\1\.([A-Za-z_]\w*)\s*\)$/.exec(text.slice(hits[0].open, closeOf(text, hits[0].open) + 1)); if (f) return eachOf(name, words(f[2])); }
    if (last === TOTAL) { const f = sumField(text.slice(hits[0].open, closeOf(text, hits[0].open) + 1)); if (f) return `the sum of ${f} over ${name}`; }
    return last.say(name);
  }
  if (hits.length === 2 && hits[0].c === KEEPS && last === TOTAL) {
    const k = kept(hits[0]), f = sumField(text.slice(hits[1].open, closeOf(text, hits[1].open) + 1));
    if (k && f) return `the sum of ${f} over ${k}`;
  }
  if (hits.length === 2 && hits[0].c === KEEPS && last === FIND) { const k = testOf(hits[0]), t = testOf(hits[1]); if (k && t) return `the first item in ${name} ${k}, ${t}`; }
  if (hits.slice(0, -1).every((h) => h.c === KEEPS) && (last === MAKES || last === KEEPS)) return last === MAKES ? `one for each item in ${name} that matches` : last.say(name);
  return null;
}
const ITEM_OPS = { '===': 'is', '==': 'is', '!==': 'is not', '!=': 'is not', '>': 'is more than', '>=': 'is at least', '<': 'is less than', '<=': 'is at most' };
/**
 * The test of a small function on one item, as words, when it is one plain question about the item:
 * `(x => x.price > 10)` -> "whose price is more than 10"; `(u => u.active)` -> "that are active". Else null.
 */
function itemTest(args) {
  const m = /^\(\s*(?:\(\s*([A-Za-z_$]\w*)\s*(?::[^)]*)?\)|([A-Za-z_$]\w*))\s*(?:=>|->)\s*(.+?)\s*\)$/s.exec(String(args))
    || /^\(\s*\|\s*&?([A-Za-z_]\w*)\s*\|\s*()(.+?)\s*\)$/s.exec(String(args));
  if (!m) return null;
  const p = m[1] || m[2], body = m[3];
  const field = (t) => { const f = new RegExp(`^${p}\\.([A-Za-z_]\\w*)$`).exec(t.trim()); return f ? f[1] : null; };
  const plain = (t) => /^(?:-?\d+(?:\.\d+)?|"[^"]{0,40}"|'[^']{0,40}'|[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?)$/.test(t.trim()) && !new RegExp(`^${p}\\b`).test(t.trim());
  const f0 = field(body);
  if (f0) { const w = words(f0); return /^is /.test(w) ? `that are ${w.slice(3)}` : /^has /.test(w) ? `that have ${w.slice(4)}` : `that are ${w}`; }
  const neg = /^!\s*(.+)$/.exec(body);
  if (neg && field(neg[1])) { const w = words(field(neg[1])); return /^is /.test(w) ? `that are not ${w.slice(3)}` : /^has /.test(w) ? `that do not have ${w.slice(4)}` : `that are not ${w}`; }
  const c = /^(.+?)\s*(===|!==|==|!=|>=|<=|>|<)\s*(.+)$/.exec(body);
  if (!c || !field(c[1]) || !plain(c[3])) return null;
  const v = /^["']/.test(c[3].trim()) ? `"${c[3].trim().slice(1, -1)}"` : /^-?\d/.test(c[3].trim()) ? c[3].trim() : words(c[3].trim().split('.').pop());
  return `whose ${words(field(c[1]))} ${ITEM_OPS[c[2]]} ${v}`;
}
/** `((s, x) => s + x.price, 0)` -> "price"; else null. */
function sumField(args) {
  const m = /^\(\s*\(\s*([A-Za-z_$]\w*)\s*,\s*([A-Za-z_$]\w*)\s*\)\s*=>\s*\1\s*\+\s*(.+?)\s*,\s*0\s*\)$/.exec(String(args));
  if (!m) return null;
  const f = new RegExp(`^${m[2]}\\.([A-Za-z_]\\w*)$`).exec(m[3]);
  if (f) return words(f[1]);
  // (`(s, i) => s + i.price * i.qty`: "price times qty"; only names of the item, never the running total.)
  if (new RegExp(`\\b${m[1]}\\b`).test(m[3])) return null;
  return sayArithmetic(m[3].replace(new RegExp(`\\b${m[2]}\\.`, 'g'), ''));
}
/** "each user's name" (or "the name of each item in xs" when the list's name is not a plural). */
function eachOf(name, field) {
  const one = /^people$/.test(name) ? 'person' : /[^s]s$/.test(name) && !/ /.test(name) ? name.slice(0, -1) : null;
  return one ? `each ${one}'s ${field}` : `the ${field} of each item in ${name}`;
}
/** "any"/"every" with an item test, said about one item: "whether any invoice's days late is more than 30". */
function eachSays(q, name, t) {
  const one = /^people$/.test(name) ? 'person' : /[^s]s$/.test(name) && !/ /.test(name) ? name.slice(0, -1) : null;
  if (!one) return `whether ${q} item in ${name} is one ${t}`;
  let m;
  if ((m = /^whose (.+)$/.exec(t))) return `whether ${q} ${one}'s ${m[1]}`;
  if ((m = /^that are (not )?(.+)$/.exec(t))) return `whether ${q} ${one} is ${m[1] ?? ''}${m[2]}`;
  if ((m = /^that (do not )?have (.+)$/.exec(t))) return `whether ${q} ${one} ${m[1] ? 'does not have' : 'has'} ${m[2]}`;
  return `whether ${q} item in ${name} is one ${t}`;
}
/** `sum(xs) / len(xs)`, `xs.reduce((a, b) => a + b, 0) / xs.length`: "the average of xs". */
function sayAverage(expr) {
  const e = String(expr).trim().replace(/;$/, '');
  // (JavaScript's `t.trim().split(/\s+/).length` counts words, except that empty text gives 1: said, not hidden.)
  // (`Math.max(...nums)`: "the largest of nums".)
  const mm = /^Math\.(max|min)\(\s*\.\.\.([\w.]+)\s*\)$/.exec(e);
  if (mm) return `the ${mm[1] === 'max' ? 'largest' : 'smallest'} of ${lastSeg(mm[2])}`;
  const w = /^([\w.]+)\.trim\(\)\.split\(\s*\/\\s\+\/\s*\)\.length$/.exec(e);
  if (w) return `the number of words in ${lastSeg(w[1])} (1 for empty text)`;
  let m = /^sum\(\s*([\w.]+)\s*\)\s*\/\s*len\(\s*([\w.]+)\s*\)$/.exec(e);
  if (m && m[1] === m[2]) return `the average of ${lastSeg(m[1])}`;
  m = /^([\w.]+)\.reduce\(\s*\(\s*(\w+)\s*,\s*(\w+)\s*\)\s*=>\s*\2\s*\+\s*\3\s*,\s*0\s*\)\s*\/\s*([\w.]+)\.length$/.exec(e);
  if (m && m[1] === m[4]) return `the average of ${lastSeg(m[1])}`;
  return null;
}
/** The value with the inside of every bracket group and every text blanked (same length). */
function chainOnly(value) {
  let out = '', depth = 0;
  const t = blankText(value);
  for (const c of t) {
    if (')]}'.includes(c)) depth--;
    out += depth > 0 ? ' ' : c;
    if ('([{'.includes(c)) depth++;
  }
  return out;
}

export const HTTP_STATUS = { __proto__: null, 200: 'OK', 201: 'Created', 202: 'Accepted', 204: 'No Content', 400: 'Bad Request', 401: 'Unauthorized', 402: 'Payment Required', 403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed', 406: 'Not Acceptable', 407: 'Proxy Authentication Required', 408: 'Request Timeout', 409: 'Conflict', 410: 'Gone', 411: 'Length Required', 412: 'Precondition Failed', 413: 'Payload Too Large', 414: 'URI Too Long', 415: 'Unsupported Media Type', 416: 'Range Not Satisfiable', 417: 'Expectation Failed', 418: 'Teapot', 421: 'Misdirected Request', 422: 'Unprocessable Content', 423: 'Locked', 424: 'Failed Dependency', 425: 'Too Early', 426: 'Upgrade Required', 428: 'Precondition Required', 429: 'Too Many Requests', 431: 'Request Header Fields Too Large', 451: 'Unavailable For Legal Reasons', 500: 'Internal Server Error', 501: 'Not Implemented', 502: 'Bad Gateway', 503: 'Service Unavailable', 504: 'Gateway Timeout', 505: 'HTTP Version Not Supported', 506: 'Variant Also Negotiates', 507: 'Insufficient Storage', 508: 'Loop Detected', 510: 'Not Extended', 511: 'Network Authentication Required' };

/**
 * An HTTP error response, returned or sent: Fastify `reply.code(400).send(...)`, Express `res.status(404).json(...)`,
 * `new Response(..., { status: 403 })`, FastAPI `JSONResponse(..., status_code=422)`, Flask `return jsonify(...), 400`.
 * Gives a fail step: { kind: 'fail', says, error: '400 Bad Request', message, status } or null.
 */
function httpErrorOf(head) {
  const expr = head.replace(/^return\s+/, '').replace(/^await\s+/, '').replace(/;\s*$/, '').trim();
  const named = /^return\b/.test(head) && expr.match(/^(NotFound|BadRequest|Unauthorized|Forbid|Conflict|UnprocessableEntity|ValidationProblem|Problem)\s*\((.*)\)$/);
  if (named && callIsWhole(expr)) {
    const status = { __proto__: null, NotFound: 404, BadRequest: 400, Unauthorized: 401, Forbid: 403, Conflict: 409, UnprocessableEntity: 422, ValidationProblem: 400, Problem: 500 }[named[1]];
    const msg = firstText(named[2], 80);
    return { kind: 'fail', says: `Fails with ${status} ${HTTP_STATUS[status]}${msg ? `: "${msg}"` : ''}`, error: `${status} ${HTTP_STATUS[status]}`, ...(msg ? { message: msg } : {}), status };
  }
  let m = expr.match(/^(?:reply|res|response|resp|ctx\.response)\s*\.\s*(?:code|status|statusCode)\s*\(\s*([45]\d\d)\s*\)/)
    || expr.match(/^(?:res|response)\s*\.\s*sendStatus\s*\(\s*([45]\d\d)\s*\)/)
    || expr.match(/^c\s*\.\s*(?:JSON|String|AbortWithStatusJSON|AbortWithStatus)\s*\(\s*(?:http\.Status\w+?|([45]\d\d))\b/) && (() => { const g = expr.match(/^c\s*\.\s*\w+\s*\(\s*([^,)]+)/); const st = g && statusOf(g[1]); return st && st >= 400 ? [null, String(st)] : null; })()
    || expr.match(/^ResponseEntity\s*\.\s*(?:status\s*\(\s*(?:HttpStatus\.)?(\w+)\s*\)|(notFound|badRequest|unprocessableEntity)\s*\(\s*\))/) && (() => { const g = expr.match(/ResponseEntity\s*\.\s*(?:status\s*\(\s*([^)]+)\)|(notFound|badRequest|unprocessableEntity))/); const st = g[2] ? { __proto__: null, notFound: 404, badRequest: 400, unprocessableEntity: 422 }[g[2]] : statusOf(g[1]); return st && st >= 400 ? [null, String(st)] : null; })()
    || responseStatus(expr)
    || (/^return\b/.test(head) ? expr.match(/^.+,\s*([45]\d\d)\s*$/) : null);
  if (!m) return null;
  // (`res.status(404).set("a", "b")` only prepares the response: nothing is sent, and the steps after it still run.)
  if (!/^return\b/.test(head) && /^(?:reply|res|response|resp|ctx\.response)\s*\.\s*(?:code|status|statusCode)\s*\(/.test(expr) && !/\.\s*(?:json|send|end|jsonp|render|sendFile|sendStatus|redirect|text|html|body|write|pipe|view|type|download|xml|format)\s*\(/.test(blankText(expr))) return null;
  if (!callIsWhole(expr) && !/^(?:jsonify|[\w.]+)\b.*,\s*[45]\d\d\s*$/.test(expr) && /^[\w.\s]*\(/.test(expr)) return null;
  const status = Number(m[1]);
  const name = HTTP_STATUS[status] ?? (status >= 500 ? 'Server Error' : 'Client Error');
  const msg = (expr.match(/\b(?:error|message|detail|msg)\s*[:=]\s*["'`]([^"'`]{1,80})["'`]/) || expr.match(/\.(?:send|json|end)\(\s*["'`]([^"'`]{1,80})["'`]/) || [])[1];
  return { kind: 'fail', says: `Fails with ${status} ${name}${msg ? `: "${msg}"` : ''}`, error: `${status} ${name}`, ...(msg ? { message: msg } : {}), status };
}

/** The 4xx/5xx status written in a response's own arguments (`JSONResponse(x, status_code=422)`, `new Response(x, { status: 403 })`), as a match; null otherwise. */
function responseStatus(expr) {
  const head = expr.match(/^(?:new\s+)?(?:Response|NextResponse(?:\.json)?|HttpResponse|JSONResponse|PlainTextResponse|Response\.json)\s*\(/);
  if (!head) return null;
  const close = closeOf(expr, head[0].length - 1);
  if (close < 0) return null;
  const args = splitTopArgs(expr.slice(head[0].length, close));
  for (const [i, a] of args.entries()) {
    const named = a.match(/^status(?:_code)?\s*=\s*(?:status\.HTTP_)?([45]\d\d)(?:_\w+)?$/);
    if (named) return [null, named[1]];
    if (i === 0 || !/^\{[\s\S]*\}$/.test(a)) continue;
    for (const part of splitTopArgs(a.slice(1, -1))) { const st = part.match(/^["']?status["']?\s*:\s*([45]\d\d)$/); if (st) return [null, st[1]]; }
  }
  return null;
}
/** True when the call at the start of `e` closes at its end: `f(a)`, not `f(a) if x else f(b)` or `f(a) || g(b)`. */
function callIsWhole(e) {
  const t = String(e).trim().replace(/;$/, '').trim();
  let i = t.indexOf('(');
  // (A chain, `res.status(201).json(x)`, is whole when its last call closes at the end.)
  while (i >= 0) {
    const c = closeOf(t, i);
    if (c < 0 || c === t.length - 1) return true; // (cut at the end of its line: nothing follows it that can be seen)
    const next = t.slice(c + 1).match(/^\s*(?:\.|->|::|\?\.)\s*[\w$]+\s*(?=\()/);
    if (!next) return false;
    i = c + 1 + next[0].length;
  }
  return false;
}
/** Where a redirect goes, in words: '/login' stays a path, `${GOOGLE_AUTH_URL}?…` -> "the Google auth URL", url_for('home') -> "the home page". */
function redirectTarget(arg) {
  const a = String(arg || '').trim().replace(/^(?:url|to|location|redirect_to)\s*=\s*/, '');
  let m;
  if ((m = a.match(/^(?:new\s+URL\(\s*)?["'`](\/[^"'`$?#]*|https?:\/\/[^"'`$/?#]+[^"'`$?#]*)/))) return m[1];
  if ((m = a.match(/^`\$\{\s*([A-Za-z_][\w.]*)\s*\}/))) return `the ${words(m[1].split('.').pop()).replace(/\burl\b/i, 'URL')}`;
  if ((m = a.match(/\b(?:url_for|reverse|route|url)\(\s*["']([\w.:-]+)["']/))) return `the ${words(m[1].split(/[.:]/).pop())} page`;
  if ((m = a.match(/^([A-Za-z_][\w.]*)$/))) return `the ${words(m[1].split('.').pop()).replace(/\burl\b/i, 'URL')}`;
  return 'another page';
}

/**
 * A redirect: Fastify/Express `reply.redirect(url)` / `res.redirect(302, url)`, `Response.redirect(url)`,
 * `NextResponse.redirect(...)`, Flask/Django/Next `redirect(url)`, `HttpResponseRedirect(url)`,
 * FastAPI `RedirectResponse(url)`, Laravel `redirect()->route('home')`. Gives a step that says where the person goes.
 */
function redirectOf(head) {
  const isReturn = /^return\b/.test(head);
  const expr = head.replace(/^return\s+/, '').replace(/^await\s+/, '').replace(/;\s*$/, '').trim();
  let m = expr.match(/^(?:reply|res|response|resp|ctx|c)\s*\.\s*redirect\s*\(\s*(?:\d{3}\s*,\s*)?(.*)\)\s*$/)
    || expr.match(/^(?:Response|NextResponse)\s*\.\s*redirect\s*\(\s*(.*?)\s*(?:,\s*\d{3}\s*)?\)\s*$/)
    || expr.match(/^(?:HttpResponseRedirect|HttpResponsePermanentRedirect|RedirectResponse|redirect)\s*\(\s*(.*?)\s*(?:,\s*(?:\d{3}|status(?:_code)?\s*=\s*\d{3}|permanent\s*=\s*\w+)\s*)?\)\s*$/)
    || expr.match(/^redirect\(\s*\)\s*->\s*(route\(.*\))\s*$/);
  // (`return redirect(a) if x else redirect(b)` goes to one of two places: it is not this one redirect.)
  if (!m || !callIsWhole(expr)) return null;
  const to = redirectTarget(m[1]);
  // A redirect ends the response whether or not the code writes `return` before it.
  return { kind: 'return', says: `Sends the person to ${to}`, redirect: to, response: true };
}

/** The top-level keys of an object literal: `{ org, repos: list, ...rest, 'avg': x }` -> ['org', 'repos', 'avg']; null when the value is more than one object. */
function objectKeys(expr) {
  const open = expr.indexOf('{');
  if (open < 0) return [];
  let close = -1;
  for (let i = open, d = 0; i < expr.length; i++) {
    const c = expr[i];
    if (c === '"' || c === "'" || c === '`') { for (i++; i < expr.length && expr[i] !== c; i++) if (expr[i] === '\\') i++; continue; }
    if (c === '{') d++; else if (c === '}' && --d === 0) { close = i; break; }
  }
  if (close < 0) return [];
  // (`{ a: 1 } if x else { b: 2 }`, `{ a }.a`: the object is only a part of the value.)
  if (!/^\s*\)*\s*;?\s*$/.test(expr.slice(close + 1))) return null;
  const keys = [];
  const take = (part) => { const m = part.trim().match(/^(?:["'](\w+)["']|(\w+))\s*(?::|$|\()/); if (m && !part.trim().startsWith('...')) keys.push(m[1] || m[2]); };
  for (const part of splitTopArgs(expr.slice(open + 1, close))) take(part);
  return keys.length > 8 ? [...keys.slice(0, 7), 'more'] : keys;
}
const listWords = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')}${xs.length > 2 ? ',' : ''} and ${xs.at(-1)}`);

// ── C, C++, and Swift statement shapes ──────────────────────────────────────────────────────────────────

/** `p->x` as `p.x`, C casts dropped (`(char *)buf` -> `buf`, `(void)f()` -> `f()`), `*out = v` as `out = v`. */
function cNormalize(head) {
  return String(head)
    .replace(/(\w|\))->(?=[A-Za-z_])/g, '$1.')
    .replace(/\((?:const\s+)?(?:unsigned\s+|signed\s+|struct\s+|enum\s+)?(?:void|char|int|long|short|float|double|size_t|ssize_t|u?int\d+_t|bool|unsigned|[A-Za-z_]\w*\s*\*+)\s*\)\s*(?=[\w(&*"'])/g, '')
    .replace(/^\*+\s*(?=[A-Za-z_][\w.]*\s*(?:[-+*/|&]?=)(?!=))/, '')
    .replace(/\b(?:reinterpret|const|dynamic)_cast\s*<[^<>()]*(?:<[^<>()]*>[^<>()]*)*>\s*\(\s*([\w.]+)\s*\)/g, '$1');
}

const NOT_A_TYPE = /^(?:return|throw|yield|await|new|delete|case|goto|else|typeof|let|const|var|val|if|for|while|do|switch|using|namespace|typedef|public|private|protected|def|func|fn|fun|import|export|from|echo|print|puts|go|defer|not|and|or|in|is|as|of|mut|ref|out|static|final|readonly|unless|until|when|guard|try|catch|sizeof|template|operator|class|struct|enum|union|co_return|co_await|co_yield|raise|assert|super|this|self)$/;
/**
 * A C/C++ declaration: `char *buf = malloc(n)`, `size_t len = strlen(s)`, `struct node *n;`, `std::vector<int> v(10);`.
 * Gives { type, name, value } (value null when there is none; ctor true for `Type name(args)`). Java-style
 * `String x = …` is left to the typed-declaration reading.
 */
function cDeclaration(head) {
  const m = String(head).match(/^((?:(?:static|const|constexpr|volatile|register|unsigned|signed|struct|enum|union|thread_local|mutable|inline|long(?=\s+(?:long|int|double|unsigned)\b)|short(?=\s+int\b))\s+)*)((?:[A-Za-z_]\w*::)*[A-Za-z_]\w*(?:<[^=;]*?>)?)(\s*[*&]+\s*|\s+)((?:const\s+)?[a-zA-Z_]\w*)\s*(?:\[[^\]]*\])*\s*(?:=(?!=)\s*(.*?)|(\{[^{}]*\}|\([^()]*\)))?\s*;?\s*$/);
  if (!m || NOT_A_TYPE.test(m[2]) || NOT_A_TYPE.test(m[4].replace(/^const\s+/, ''))) return null;
  const type = m[2], pointer = /[*&]/.test(m[3]), quals = m[1].trim();
  // Leave `String name = …`, `int x = …`, `auto x = …` to the typed reading unless it is plainly C (a pointer, a
  // qualifier, `::`, or a lowercase type such as size_t).
  const array = /\[/.test(String(head).slice(m[1].length + m[2].length + m[3].length).split('=')[0]);
  const cish = pointer || array || /::/.test(type) || /\b(?:struct|enum|union|unsigned|signed|const|static|constexpr|register|volatile)\b/.test(quals) || (/^[a-z_]\w*$/.test(type) && !/^(?:int|long|double|float|boolean|bool|char|byte|short|string|decimal|var|auto|let|val|dynamic|object)$/.test(type)) || /^\s*\{/.test(m[5] ?? '');
  // `int j;` / `RedisModuleIO io;`: in C a type and a name with nothing else is always a declaration.
  if (!cish && (m[5] != null || m[6])) return null;
  if (m[6]) return /^\{\s*\}$|^\(\s*\)$/.test(m[6]) ? { type, name: m[4], value: '{}', ctor: false } : { type, name: m[4], value: m[6], ctor: true };
  return { type, name: m[4].replace(/^const\s+/, ''), value: m[5] == null ? null : m[5], array };
}

const pluralOf = (w) => (/(?:s|x|ch|sh)$/.test(w) ? `${w}es` : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`);
const CAST = String.raw`(?:\(\s*[\w\s*]+\)\s*)?`;
const SIZEOF = String.raw`sizeof\s*\(?\s*\*?\s*([\w\s*:]+?)\s*\)?`;
const ALLOC_ONE = new RegExp(String.raw`^${CAST}(?:z|x|je_|ck_)?malloc\(\s*${SIZEOF}\s*\)$`);
const ALLOC_N = new RegExp(String.raw`^${CAST}(?:z|x|je_|ck_)?malloc\(\s*([\w.]+)\s*\*\s*${SIZEOF}\s*\)$`);
const ALLOC_N2 = new RegExp(String.raw`^${CAST}(?:z|x|je_|ck_)?malloc\(\s*${SIZEOF}\s*\*\s*([\w.]+)\s*\)$`);
const CALLOC = new RegExp(String.raw`^${CAST}(?:z|x|je_|ck_)?calloc\(\s*([\w.]+)\s*,\s*${SIZEOF}\s*\)$`);
/** How much memory a C allocation asks for, as words: "memory for 10 books", "memory for one node", or "memory". */
function memoryFor(value) {
  const v = String(value).trim().replace(/;$/, '');
  const ofType = (t) => words(String(t).replace(/\b(?:struct|const|unsigned)\s+/g, '').replace(/\s*\*+$/, '').trim().split('::').pop());
  const count = (n) => (/^\d+$/.test(n.trim()) ? n.trim() : words(n.trim()));
  let m;
  if ((m = v.match(ALLOC_ONE))) return `memory for one ${ofType(m[1])}`;
  if ((m = v.match(ALLOC_N))) return `memory for ${count(m[1])} ${pluralOf(ofType(m[2]))}`;
  if ((m = v.match(ALLOC_N2))) return `memory for ${count(m[2])} ${pluralOf(ofType(m[1]))}`;
  if ((m = v.match(CALLOC))) return m[1].trim() === '1' ? `memory for one ${ofType(m[2])}` : `memory for ${count(m[1])} ${pluralOf(ofType(m[2]))}`;
  if ((m = v.match(/^new\s+([\w:<>]+)\s*\[\s*([^\]]+?)\s*\]$/))) return `memory for ${count(m[2])} ${pluralOf(ofType(m[1]))}`;
  if (new RegExp(String.raw`^${CAST}(?:z|x|je_|ck_)?(?:malloc|calloc|alloca|aligned_alloc)\(`).test(v)) return 'memory';
  return null;
}

/** Calls into the C library that read plainly: free, memcpy, memset, strcpy, printf, exit. */
function sayCLibrary(head) {
  const h = String(head).trim().replace(/;$/, '').trim();
  let m;
  // Allocations: `buf = malloc(len + 1)`, `nodes = calloc(n, sizeof(Node))`, `p = realloc(p, size)`, `a = new int[n]`.
  if ((m = h.match(/^(?:var\s+)?([A-Za-z_][\w.\[\]]*)\s*=(?!=)\s*(.+)$/))) {
    const target = targetWords(m[1]);
    const mem = memoryFor(m[2]);
    if (mem) return { kind: 'set', says: mem === 'memory' ? `Gets memory for ${target}` : `Gets ${mem} as ${target}` };
    const re = m[2].match(new RegExp(String.raw`^${CAST}(?:z|x)?realloc\(\s*([\w.]+)\s*,`));
    if (re) return { kind: 'set', says: re[1] === m[1] ? `Resizes the memory for ${target}` : `Resizes the memory for ${targetWords(re[1])}, as ${target}` };
    const made = m[2].match(/^(?:std::)?make_(?:unique|shared)\s*<\s*([\w:]+)/);
    if (made) return { kind: 'set', says: `Creates a new ${made[1].split('::').pop()} as ${target}` };
    const dup = m[2].match(/^(?:z|x)?strn?dup\(\s*([\w.]+)/);
    if (dup) return { kind: 'set', says: `Sets ${target} to a copy of ${targetWords(dup[1])}` };
    const len = m[2].match(/^strlen\(\s*([\w.]+)\s*\)$/);
    if (len) return { kind: 'set', says: `Sets ${target} to the length of ${targetWords(len[1])}` };
    return null;
  }
  if ((m = h.match(/^(?:z|x|je_|ck_)?free\(\s*([\w.[\]]+)\s*\)$/)) || (m = h.match(/^delete\s*(?:\[\s*\])?\s*([\w.]+)$/))) return { kind: 'call', says: `Frees ${targetWords(m[1])}`, callee: 'free' };
  if ((m = h.match(/^(?:std::)?(?:memcpy|memmove|strcpy|strncpy|strlcpy)\(\s*&?([\w.[\]]+)\s*,\s*&?([\w.[\]]+)\s*(?:,|\))/))) return { kind: 'call', says: `Copies ${targetWords(m[2])} into ${targetWords(m[1])}`, callee: 'copy' };
  if ((m = h.match(/^(?:std::)?(?:strcat|strncat|strlcat)\(\s*([\w.[\]]+)\s*,\s*([\w.[\]]+|"[^"]*")\s*(?:,|\))/))) return { kind: 'call', says: `Adds ${/^"/.test(m[2]) ? m[2] : targetWords(m[2])} to the end of ${targetWords(m[1])}`, callee: 'append' };
  if ((m = h.match(/^(?:std::)?memset\(\s*&?([\w.[\]]+)\s*,\s*(?:0|'\\0')\s*,/))) return { kind: 'call', says: `Fills ${targetWords(m[1])} with zeros`, callee: 'memset' };
  if ((m = h.match(/^(?:std::)?(?:exit|_exit|quick_exit)\(\s*(.+?)\s*\)$/))) return /^(?:0|EXIT_SUCCESS)$/.test(m[1]) ? { kind: 'return', says: 'Ends the program' } : { kind: 'fail', says: `Stops the program (exit code ${m[1].replace(/^EXIT_FAILURE$/, '1')})`, error: 'exit' };
  if (/^(?:std::)?abort\(\s*\)$/.test(h)) return { kind: 'fail', says: 'Stops the program', error: 'abort' };
  if (/^(?:std::)?(?:cout|cerr|clog)\s*<</.test(h)) return { kind: 'call', says: 'Writes a log or message', callee: 'cout' };
  return null;
}

/** Swift and C++ make a value by calling its type (`Request()`, `Response.Body(…)`, `std::string(s)`). */
// (Apple's C functions are named like types but are calls: SecPolicyCreateSSL, CFStringCreateCopy, CGRectMake.)
const C_STYLE_FUNCTION = /[a-z0-9](?:Create|Copy|Get|Make|Set)(?:[A-Z0-9]\w*)?$/;
/** True when the called name is the declared type itself (`Foo f = Foo(…)`, `auto` excepted). */
const sameType = (c, type) => !!type && !/^(?:auto|var)$/.test(type) && String(c).split(/\.|::/).pop() === String(type).replace(/<.*$/, '').split('::').pop();
const makesType = (c) => (LANG === 'swift' || LANG === 'cpp') && /^(?:[A-Z]\w*\.)*[A-Z]\w*$/.test(String(c || '')) && !/^[A-Z][A-Z0-9_]+$/.test(String(c).split('.').pop()) && !C_STYLE_FUNCTION.test(String(c).split('.').pop());

/** Vapor's HTTP status names (`Abort(.notFound)`) and their numbers. */
export const VAPOR_STATUS = { __proto__: null, badRequest: 400, unauthorized: 401, paymentRequired: 402, forbidden: 403, notFound: 404, methodNotAllowed: 405, conflict: 409, gone: 410, payloadTooLarge: 413, unsupportedMediaType: 415, unprocessableEntity: 422, tooManyRequests: 429, internalServerError: 500, notImplemented: 501, badGateway: 502, serviceUnavailable: 503 };

/** A Swift condition list (`let user = user, user.isActive, count > 0`) in words: "user is set and …". */
function swiftCondition(cond) {
  const parts = [];
  let depth = 0, from = 0;
  const c = String(cond);
  for (let i = 0; i <= c.length; i++) {
    const ch = c[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++; else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (ch === '"') { for (i++; i < c.length && c[i] !== '"'; i++) if (c[i] === '\\') i++; }
    if (i === c.length || (ch === ',' && depth === 0)) { parts.push(c.slice(from, i).trim()); from = i + 1; }
  }
  return parts.filter(Boolean).map((p) => {
    let m;
    if ((m = p.match(/^(?:let|var)\s+(\w+)(?:\s*:\s*[^=]+)?(?:\s*=\s*(.+))?$/))) return `${words(m[1])} is set`;
    // `case KingfisherError.responseError = context.error`: that one case of the type, not any value of it.
    if ((m = p.match(/^case\s+(?:let\s+|var\s+)?([A-Z]\w*(?:\.[A-Z]\w*)*)\.([a-z]\w*)(?:\s*\([^()]*\))?\s*=\s*(.+)$/)) && /^[\w.]+$/.test(m[3].trim())) return `${possessiveWords(m[3].trim())} is ${m[1]}.${m[2]}`;
    if ((m = p.match(/^case\s+(?:let\s+|var\s+)?\.?(\w+)(?:\s*\([^()]*\))?\s*=\s*(.+)$/)) && /^[\w.]+$/.test(m[2].trim())) return `${possessiveWords(m[2].trim())} is ${words(m[1])}`;
    if ((m = p.match(/^case\s+(?:let\s+|var\s+)?\.?(\w+)/))) return `it is ${words(m[1])}`;
    return sayCodeCondition(p);
  }).join(' and ');
}

/** `a..<b`, `a...b` (Swift) and `a..b`, `a..=b` (Rust) as words: "from 0 up to n (not n itself)", "from 1 to 10". */
function rangeWords(expr) {
  // Each side is a number or a name path; a dot is only part of a name when a letter follows it (`1...3` is a range).
  const m = String(expr).trim().match(/^\(?\s*(-?\w+(?:\.[A-Za-z_]\w*)*(?:\s*[-+]\s*\d+)?)\s*(\.\.<|\.\.\.|\.\.=|\.\.)\s*(-?\w+(?:\.[A-Za-z_]\w*)*(?:\(\))?(?:\s*[-+]\s*\d+)?)\s*\)?$/);
  if (!m) return null;
  const side = (x) => (/^-?\d+$/.test(x.trim()) ? x.trim() : /\.count$/.test(x.trim()) ? `how many ${possessiveWords(x.trim().replace(/\.count$/, ''))}` : possessiveWords(x.trim().replace(/\(\)$/, '')));
  const inclusive = m[2] === '...' || m[2] === '..=';
  if (!inclusive && /^-?\d+$/.test(m[1].trim()) && /^-?\d+$/.test(m[3].trim())) return { from: m[1].trim(), to: m[3].trim(), says: `from ${m[1].trim()} to ${Number(m[3]) - 1}` };
  return { from: m[1].trim(), to: m[3].trim(), says: inclusive ? `from ${side(m[1])} to ${side(m[3])}` : `from ${side(m[1])} up to ${side(m[3])} (not ${side(m[3])} itself)` };
}

/**
 * Shapes that belong to C, C++, and Swift: labels and goto, do/repeat … while, C++ range-for, Swift ranges, guard,
 * if let, defer blocks, do/catch, throw of an enum case, Vapor's Abort, and functions kept in a name. Null otherwise.
 */
function sayNativeShape(head, text, innerNote) {
  let m;
  const swift = LANG === 'swift';
  // A label (`cleanup:`) and the goto that jumps to it.
  if ((m = head.match(/^([A-Za-z_]\w*)\s*:$/)) && !/^(?:default|public|private|protected|else|case)$/.test(m[1]) && (C_FAMILY.has(LANG) || LANG === 'go')) return { kind: 'call', says: `The "${m[1]}" part starts here` };
  if ((m = head.match(/^goto\s+([A-Za-z_]\w*)\s*;?$/))) return { kind: 'call', says: `Jumps to the "${m[1]}" part` };
  if (/^\[\[fallthrough\]\]\s*;?$/.test(head)) return { kind: 'call', says: 'Carries on into the next case too' };
  // do { … } while (cond) written on one line; Swift's repeat { … } while cond; Swift's do { try … } catch { … }.
  if (/^(?:do|repeat)\s*\{/.test(head)) {
    const tail = text.slice(text.lastIndexOf('}') + 1).trim();
    const dw = tail.match(/^while\s*\(([\s\S]*)\)\s*;?$/) || tail.match(/^while\s+([\s\S]+?)\s*;?$/);
    if (dw) return { kind: 'loop', says: `Runs once, then repeats while ${sayCodeCondition(dw[1].replace(/\s+/g, ' '))}${innerNote}` };
    if (swift && /^do\b/.test(head)) return { kind: 'try', says: `Tries the next steps and handles any error${innerNote}` };
  }
  // Loops that never end on their own.
  if (/^(?:while\s*\(\s*(?:1|true|TRUE)\s*\)|while\s+true|for\s*\(\s*;\s*;\s*\))\s*\{?\s*$/.test(head)) return { kind: 'loop', says: `Repeats until a step inside stops it${innerNote}` };
  // C++ range-for: for (const auto& item : items) / for (auto [key, value] : map).
  if ((m = head.match(/^for\s*\(\s*(?:const\s+)?(?:auto|[\w:<>, ]+?)\s*[&*]{0,2}\s*(\[[^\]]*\]|\w+)\s*:(?!:)\s*(.+?)\s*\)\s*\{?\s*$/)) && C_FAMILY.has(LANG)) {
    const src = words(stripTail(m[2]).replace(/\(\)$/, '').split(/\.|->/).pop());
    const pair = m[1].match(/^\[\s*(\w+)\s*,\s*(\w+)\s*\]$/);
    return { kind: 'loop', says: pair ? `For each ${words(pair[1])} and ${words(pair[2])} in ${src}${innerNote}` : `For each ${words(m[1].replace(/[[\]]/g, ''))} in ${src}${innerNote}` };
  }
  // Swift ranges: for i in 0..<n / for _ in 1...3.
  if (swift && (m = head.match(/^for\s+(_|\w+)\s+in\s+(.+?)\s*\{?\s*$/))) {
    const r = rangeWords(m[2]);
    if (r) {
      if (m[1] === '_') return { kind: 'loop', says: /^0$/.test(r.from) && /^\d+$/.test(r.to) && !/\.\.\.|\.\.=/.test(m[2]) ? `Repeats ${r.to} times${innerNote}` : `Repeats for each number ${r.says}${innerNote}` };
      return { kind: 'loop', says: `Counts ${words(m[1])} ${r.says}${innerNote}` };
    }
  }
  // `for x in xs where cond {`: only the items for which cond holds.
  if (swift && (m = head.match(/^for\s+(?:case\s+)?(?:let\s+)?([\w]+)\s+in\s+(.+?)\s+where\s+(.+?)\s*\{?\s*$/)) && balancedText(m[2])) {
    const src = /^[\w.]+$/.test(m[2]) ? possessiveWords(m[2]) : `\`${m[2]}\``;
    const c = sayCodeCondition(m[3]);
    return { kind: 'loop', says: `For each ${words(m[1])} in ${src}, only those where ${c}${innerNote}` };
  }
  if (swift && (m = head.match(/^for\s+_\s+in\s+([\w.]+)\s*\{?\s*$/))) return { kind: 'loop', says: `Repeats once for each item in ${possessiveWords(m[1])}${innerNote}` };
  if (swift && (m = head.match(/^while\s+(?:let|var)\s+(\w+)\s*=/))) return { kind: 'loop', says: `Repeats while there is a next ${words(m[1])}${innerNote}` };
  // guard cond else { … }: the else block is the way out; the steps after it run only when the condition holds.
  if (swift && (m = head.match(/^guard\s+(.+?)\s+else\s*(?:\{.*)?$/))) {
    const binds = /(?:^|,)\s*(?:let|var|case)\b/.test(m[1]) || /,/.test(m[1]);
    return { kind: 'branch', says: `If not: ${swiftCondition(m[1])}${innerNote}`, ...(binds ? {} : { cond: m[1], negate: true }) };
  }
  // if let x = … / if let x, y > 0 / if case .a = x
  if (swift && (m = head.match(/^(?:else\s+)?if\s+(.+?)\s*(?:\{.*)?$/)) && (/^(?:let|var|case)\b/.test(m[1]) || /,\s*(?:let|var|case)?\s*\w/.test(m[1].replace(/\([^()]*\)/g, '')))) {
    return { kind: 'branch', says: `If ${swiftCondition(m[1])}${innerNote}` };
  }
  if (swift && /^defer\s*\{/.test(head)) return { kind: 'call', says: 'At the end, runs these steps' };
  // Vapor: throw Abort(.notFound, reason: "…") refuses the request with that HTTP status.
  if ((m = head.match(/^throw\s+Abort\(\s*\.(\w+)(?:\s*,\s*reason:\s*"([^"]{1,80})")?/))) {
    const status = VAPOR_STATUS[m[1]];
    const name = status ? `${status} ${words(m[1]).replace(/\b\w/g, (x) => x.toUpperCase()).replace(/^Unprocessable Entity$/, 'Unprocessable Content')}` : words(m[1]);
    return { kind: 'fail', says: `Fails with ${name}${m[2] ? `: "${m[2]}"` : ''}`, error: name, ...(m[2] ? { message: m[2] } : {}), ...(status ? { status } : {}) };
  }
  // throw LibraryError.full / throw .full (Swift errors are often enum cases).
  if (swift && (m = head.match(/^throw\s+([A-Z]\w*)?\.([a-z]\w*)\b/))) {
    const msg = (head.match(/"([^"]{1,60})"/) || [])[1];
    return { kind: 'fail', says: `Fails with ${m[1] ? `${m[1]} (${words(m[2])})` : words(m[2])}${msg ? `: "${msg}"` : ''}`, error: `${m[1] ? `${m[1]}.` : ''}${m[2]}`, ...(msg ? { message: msg } : {}) };
  }
  // A function kept in a name: C++ `auto cmp = [&](…) { … }`, Swift `let format = { (x: Int) in … }`.
  if ((m = head.match(/^(?:const\s+)?(?:auto|std::function<.*>|let|var)\s+(\w+)\s*(?::\s*[^=]+)?=\s*(?:\[[^\]]*\]\s*(?:\([^)]*\))?\s*(?:mutable\s*)?(?:->\s*[\w:<>]+\s*)?\{|\{)/)) && (C_FAMILY.has(LANG) && /=\s*\[/.test(head) || swift && /=\s*\{/.test(head))) return { kind: 'set', says: `Defines a helper, ${words(m[1])}` };
  if (swift && (m = head.match(/^case\s+(.+?)\s*:\s*(.*)$/))) return { kind: 'check', says: armSays(m[1]), caseLabel: true };
  // Passing a caught error on: Swift `throw error`, C++ `throw;`.
  if ((swift && /^throw\s+(?:error|err|e)\s*$/.test(head)) || (C_FAMILY.has(LANG) && /^throw\s*;?$/.test(head))) return { kind: 'fail', says: 'Passes the error on' };
  // Vapor routes registered in place: app.get("orders", ":id") { req in … } / todos.post(use: create).
  if (swift && (m = head.match(/^(\w+)\.(get|post|put|patch|delete)\(([^(){}]*)\)\s*(\{.*)?$/))) {
    const use = m[3].match(/\buse:\s*(?:self\.)?(\w+)/);
    const pieces = m[3].replace(/\buse:[\s\S]*$/, '').split(',').map((x) => x.trim()).filter(Boolean);
    if ((use || m[4]) && pieces.every((x) => /^"[^"]*"$/.test(x))) {
      const path = pieces.map((x) => x.slice(1, -1).replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/');
      const where = /^(?:app|routes?|router)$/.test(m[1]) ? `/${path}` : `${path ? `${path} ` : ''}under ${words(m[1])}`;
      return { kind: 'call', says: use ? `Handles ${m[2].toUpperCase()} ${where} with ${words(use[1])}` : `Handles ${m[2].toUpperCase()} ${where} with these steps` };
    }
  }
  return null;
}

/** Status names as code writes them, without their separators and case: http.StatusTooManyRequests, HttpStatus.NOT_FOUND. */
const STATUS_NAMES = (() => {
  const key = (x) => x.toLowerCase().replace(/[^a-z]/g, '');
  const out = { continue: 100, switchingprotocols: 101, processing: 102, earlyhints: 103, ok: 200, created: 201, accepted: 202, nonauthoritativeinfo: 203, nonauthoritativeinformation: 203, nocontent: 204, resetcontent: 205, partialcontent: 206, multistatus: 207, alreadyreported: 208, imused: 226, multiplechoices: 300, movedpermanently: 301, found: 302, seeother: 303, notmodified: 304, useproxy: 305, temporaryredirect: 307, permanentredirect: 308 };
  for (const [n, name] of Object.entries(HTTP_STATUS)) out[key(name)] = Number(n);
  // The other names these go by (Go, Spring, .NET, Python).
  return Object.assign(out, { proxyauthrequired: 407, requestentitytoolarge: 413, requesturitoolong: 414, requestedrangenotsatisfiable: 416, iamateapot: 418, imateapot: 418, unprocessableentity: 422, httpversionnotsupported: 505 });
})();
const SUCCESS_WORDS = { __proto__: null, 200: '', 201: '201 Created', 202: '202 Accepted', 204: '204 No Content' };
/** A status written as a number, http.StatusCreated, HttpStatus.CREATED, status.HTTP_201_CREATED, or StatusCodes.Status201Created. */
function statusOf(text) {
  const t = String(text || '').trim();
  let m;
  if ((m = t.match(/^(\d{3})$/))) return Number(m[1]);
  if ((m = t.match(/HTTP_(\d{3})/)) || (m = t.match(/Status(\d{3})/))) return Number(m[1]);
  // (A bare lowercase name, `found`, is a variable; a status name is written like a constant or a type's member.)
  if ((m = t.match(/^(.*[.:])?(?:Status)?([A-Z]\w*)$/)) && (m[1] || /^Status[A-Z]|^[A-Z][A-Z_]+$/.test(t) || /^(?:Status)?[A-Z][a-z]+(?:[A-Z][a-z]+)+$/.test(t))) return STATUS_NAMES[m[2].toLowerCase().replace(/[^a-z]/g, '')] ?? null;
  return null;
}
/** What is sent back, in words: user -> "user"; { ok, user } -> "ok and user"; "Hello" -> "\"Hello\"". */
function payloadWords(arg) {
  const a = String(arg || '').trim().replace(/^content\s*=\s*/, '');
  if (!a) return null;
  if (/^\{/.test(a)) {
    // Each key, with its value when the code makes it plain: { success: true, data: result } -> "success (yes) and data (result)".
    const inner = a.slice(1, a.lastIndexOf('}'));
    const parts = callArgs(inner).map((p) => {
      const kv = p.match(/^["']?([A-Za-z_$][\w$]*)["']?\s*:\s*(.+)$/s);
      if (!kv) return /^[A-Za-z_$][\w$]*$/.test(p) ? words(p) : null;
      const v = kv[2].trim();
      const plain = /^(true|false)$/i.test(v) ? (v === 'true' ? 'yes' : 'no') : /^-?\d+(\.\d+)?$/.test(v) ? v : /^["'`][^"'`]{0,40}["'`]$/.test(v) ? `"${v.slice(1, -1)}"` : /^[A-Za-z_$][\w$.]*$/.test(v) && words(v) !== words(kv[1]) ? possessiveWords(v) : null;
      return plain ? `${words(kv[1])} (${plain})` : words(kv[1]);
    }).filter(Boolean);
    return parts.length ? listWords(parts.length > 8 ? [...parts.slice(0, 7), 'more'] : parts) : 'an object';
  }
  if (/^\[/.test(a)) return 'a list';
  const made = a.match(/^new\s+([A-Z]\w*)/);
  if (made) return `a new ${words(made[1])}`;
  if (/^(["'`])(?:\\.|(?!\1)[^\\])*\1$/.test(a) && !/^`[^`]*\$\{/.test(a)) return a.length < 50 ? `"${a.replace(/^["'`]|["'`]$/g, '')}"` : 'a message';
  if (/^["'`]/.test(a) || /["'`]\s*\+|\+\s*["'`]/.test(a)) return 'text built from its parts';
  if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(a)) return possessiveWords(a);
  const call = a.match(/^(?:await\s+)?([\w.]+)\s*\(/);
  if (call) return `what ${words(call[1].split('.').pop())} gives back`;
  return 'a value';
}
/** Split a call's argument text at top-level commas (commas and brackets inside texts are text). */
const callArgs = (text) => splitTopArgs(String(text));
const sentStep = (payload, status, extra = {}) => {
  // A status the code works out (`c.JSON(code, body)`) is said as that: it may be a success or an error.
  const unknown = typeof status === 'string' ? (/^[\w.]+$/.test(status) ? `with the status in ${status}` : 'with a status worked out here') : null;
  if (unknown) return { kind: 'return', says: `Returns ${payload || 'a response'}, ${unknown}`, response: true, ...extra };
  const st = SUCCESS_WORDS[status] ?? (status ? String(status) : '');
  const what = status === 204 ? 'nothing' : payload || 'a response';
  return { kind: 'return', says: `Returns ${what}${st && status !== 204 ? ` (${st})` : status === 204 ? ' (204 No Content)' : ''}`, response: true, ...(status ? { status } : {}), ...extra };
};

/**
 * A successful response sent back to the caller (an error response is a Stop, see httpErrorOf): Express/Fastify
 * res.json/send/status().json/sendStatus/render, Koa ctx.body =, Gin c.JSON, ASP.NET Ok/Created/NoContent, Spring
 * ResponseEntity, Flask jsonify, FastAPI JSONResponse. Gives a return step that says what the person gets back.
 */
function responseOf(head) {
  const expr = head.replace(/^return\s+/, '').replace(/^await\s+/, '').replace(/;\s*$/, '').trim();
  let m;
  // (`Ok(a) ?? Ok(b)`, `jsonify(a) if x else jsonify(b)`: one of two responses is not this one.)
  if (!/^ctx\.body\s*=/.test(expr) && !callIsWhole(expr.replace(/\)\s*,\s*\d{3}$/, ')'))) return null;
  // res.json(x) / res.status(201).json(x) / reply.code(201).send(x) / res.send(x) / res.end()
  if ((m = expr.match(/^(?:res|reply|response|resp)\s*(?:\.\s*(?:status|code)\s*\(\s*([^)]*)\))?\s*\.\s*(json|send|jsonp|end)\s*\((.*)\)$/))) {
    const status = m[1] ? statusOf(m[1]) ?? m[1].trim() : null;
    if (status >= 300) return null;
    return sentStep(payloadWords(m[3]), status);
  }
  if ((m = expr.match(/^(?:res|response)\s*\.\s*sendStatus\s*\(\s*([^)]*)\)$/))) { const st = statusOf(m[1]); return st && st < 300 ? sentStep(null, st) : null; }
  if ((m = expr.match(/^(?:res|response)\s*\.\s*render\s*\(\s*["'`]([^"'`]+)["'`]/))) return { kind: 'return', says: `Shows the ${words(m[1].split('/').pop().replace(/\.\w+$/, ''))} page`, response: true };
  if ((m = expr.match(/^ctx\.body\s*=\s*(.+)$/))) return sentStep(payloadWords(m[1]), null);
  // Gin / Echo: c.JSON(http.StatusOK, user), c.String(200, "ok")
  if ((m = expr.match(/^c\s*\.\s*(JSON|IndentedJSON|String|XML|YAML)\s*\((.*)\)$/))) { const [st, body] = callArgs(m[2]); const status = statusOf(st) ?? String(st ?? '').trim(); if (status >= 300) return null; return sentStep(m[1] === 'String' && callArgs(m[2]).length > 2 ? 'text built from its parts' : payloadWords(body), status === 200 ? null : status); }
  // ASP.NET: Ok(x), Created(uri, x), CreatedAtAction(name, routeValues, x), Accepted(x), NoContent()
  // (Rust's `Ok(x)` is a result that worked, not an HTTP answer.)
  if (/^return\b/.test(head) && LANG !== 'rust' && (m = expr.match(/^(Ok|Accepted|Created|CreatedAtAction|CreatedAtRoute|NoContent|Json)\s*\((.*)\)$/))) {
    const args = callArgs(m[2]);
    const status = { __proto__: null, Ok: null, Json: null, Accepted: 202, Created: 201, CreatedAtAction: 201, CreatedAtRoute: 201, NoContent: 204 }[m[1]];
    return sentStep(payloadWords(args.at(-1)), status);
  }
  // Spring: ResponseEntity.ok(x), ResponseEntity.status(HttpStatus.CREATED).body(x), ResponseEntity.noContent().build()
  if ((m = expr.match(/^ResponseEntity\s*\.\s*(ok|accepted|created|noContent|status)\s*\(([^)]*)\)(?:\s*\.\s*(?:body|build)\s*\((.*)\))?$/))) {
    const status = m[1] === 'status' ? statusOf(m[2]) ?? m[2].trim() : { __proto__: null, ok: null, accepted: 202, created: 201, noContent: 204 }[m[1]];
    if (status && status >= 300) return null;
    return sentStep(payloadWords(m[1] === 'ok' ? m[2] || m[3] : m[3]), status);
  }
  // Flask jsonify(x) / jsonify(x), 201; FastAPI JSONResponse(content=x, status_code=201)
  if (/^return\b/.test(head) && (m = expr.match(/^jsonify\s*\((.*)\)\s*(?:,\s*(\d{3}))?$/))) { const status = m[2] ? Number(m[2]) : null; if (status && status >= 300) return null; return sentStep(payloadWords(m[1]), status); }
  if (/^return\b/.test(head) && (m = expr.match(/^(?:JSONResponse|ORJSONResponse|HTMLResponse|PlainTextResponse)\s*\((.*)\)$/))) {
    const args = callArgs(m[1]);
    const st = args.find((x) => /^status_code\s*=/.test(x));
    const status = st ? statusOf(st.split('=')[1]) ?? st.slice(st.indexOf('=') + 1).trim() : null;
    if (status >= 300) return null;
    return sentStep(payloadWords(args.find((x) => !/^\w+\s*=/.test(x) || /^content\s*=/.test(x))), status);
  }
  return null;
}

/** True when the value does something with the result of its call: arithmetic, a comparison, a negation, a choice. */
function worksOnResult(value) {
  const t = topLevel(String(value).trim().replace(/^(?:await|try[?!]?)\s+/, '').replace(/^[&*]+(?=\w)/, '').replace(/<[\w.,\s[\]|?:]*>(?=\s*\()/g, ''));
  return /^!|^not\s/.test(t) || /\s(?:[-+*/%<>]|\*\*|[=!<>]==?|\?|\?\?|&&|\|\||<<|>>)\s|[=!]==?|\s(?:and|or|not|is|in|if|else|instanceof)\s/.test(t);
}
/** A step for a library call written alone, stored in a name, or returned. */
function libraryStep(head) {
  const h = head.replace(/;\s*$/, '').trim();
  let m;
  // (A value that goes on past the call — `count() + 1`, `get(url).status == 200`, `!compare(a, b)` — is not the call.)
  if (worksOnResult(h.replace(/^return\s+/, '').replace(/^(?:(?:const|let|var|val|final|auto)\s+)?[^=(]*?:?=(?![=>])\s*/, ''))) return null;
  // Returned: return await prisma.user.findMany(...)
  if ((m = h.match(/^return\s+(.+)$/))) {
    const lib = sayLibraryCall(m[1]);
    if (lib) return { kind: 'return', says: lib.value ? `Returns ${lib.says}` : `${lib.says}, and gives ${/^(Finds the \w+s\b|Finds all|Finds rows|Finds the [\w ]+ (?:whose|marked))/.test(lib.says) && !/^Finds the first/.test(lib.says) && /s\b/.test(lib.says.split(' ')[2] ?? '') ? 'them' : 'it'} back`, library: true };
    return null;
  }
  // Stored: const user = await prisma.user.findUnique(...) / user = session.query(...).first() / err := db.Create(&u).Error
  if ((m = h.match(/^(?:(?:const|let|var|val|final|auto)\s+)?(?:[A-Za-z_$][\w$<>[\],.?]*\s+)?([@$]{0,2}[A-Za-z_][\w$.]*|\{[^}]*\}|\[[^\]]*\])\s*(?::\s*[^=]+?)?\s*:?=(?!=)\s*(.+)$/)) && !/^(if|while|for|return)\b/.test(h)) {
    // (A value that goes on past the library call — `a.get("x") or b`, `f() ? a : b` — is not just that call.)
    const parts = splitLogic(m[2]);
    if (!parts || parts.terms.length > 1 || /\?\?/.test(m[2])) return null;
    const lib = sayLibraryCall(m[2].replace(/\.Error$/, ''));
    if (!lib) return null;
    const target = words(m[1].replace(/^[@$]+/, '').replace(/^[{[]\s*|\s*[}\]]$/g, '').split('.').pop());
    if (lib.value) return { kind: 'set', says: `Sets ${target} to ${lib.says}`, library: true };
    const mentions = new RegExp(`\\b${target.split(' ').pop().replace(/s$/, '')}`, 'i').test(lib.says);
    return { kind: 'set', says: mentions || /^err(or)?$/.test(target) ? lib.says : `${lib.says} (as ${target})`, library: true, does: lib.does };
  }
  // Alone: await prisma.order.create(...) / session.commit()
  const lib = sayLibraryCall(h);
  return lib && !lib.value ? { kind: 'call', says: lib.says, library: true, does: lib.does } : null;
}

// ── Text with values inside (C, C++, Swift) ──────────────────────────────────────────────────────────────
// Quoted text keeps every literal character exactly as the code writes it; each inserted value is a placeholder in
// guillemets, holding the code that is inserted (a plain name exactly as spelled). See docs/spec.md, "Text with values
// inside". Null when the values cannot be paired with their places: the code is then shown as code.

/** The literal text between the quotes of `lit` (a C/C++/Swift "…" literal, with its quotes), or null. */
function quotedBody(lit) {
  const t = String(lit).trim();
  if (!/^"/.test(t) || t.length < 2 || !t.endsWith('"')) return null;
  for (let i = 1; i < t.length - 1; i++) { if (t[i] === '\\') { i++; continue; } if (t[i] === '"') return null; }
  return t.slice(1, -1);
}
/** Swift: `"Bearer \(token)"` -> `"Bearer «token»"`. Null when the literal is not one plain "…" text. */
const PLAIN_PLACEHOLDER = /^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*|\[\d+\])*(?:\(\))?$/;
/** `` `@scope/x@${version}` `` -> `"@scope/x@«version»"`; f"{n:>3} items" -> `"«n as {:>3}» items"`; null when a value
 *  inside is worked out (an operator, a call with arguments) or the literal is not one whole piece of text. */
export function templateTextWithValues(lit) {
  const t = String(lit).trim();
  const js = t[0] === '`';
  if (!js && !/^f(["'])/.test(t)) return null;
  const q = js ? '`' : t[1];
  if (!js && t.slice(1, 4) === q.repeat(3)) return null;
  let out = '', i = js ? 1 : 2, any = false;
  for (; i < t.length; i++) {
    const c = t[i];
    if (c === q) break;
    if (c === '\\') { out += c + (t[i + 1] ?? ''); i++; continue; }
    if (js ? c === '$' && t[i + 1] === '{' : c === '{') {
      if (!js && t[i + 1] === '{') { out += '{'; i++; continue; }
      const open = js ? i + 1 : i;
      const close = closeOf(t, open);
      if (close < 0) return null;
      let inner = t.slice(open + 1, close).trim(), spec = '';
      if (!js) { const m = /^([^:!]+?)\s*((?:![rsa])?(?::[^{}]*)?)$/.exec(inner); if (!m) return null; inner = m[1].trim(); spec = m[2]; }
      if (!PLAIN_PLACEHOLDER.test(inner)) return null;
      out += spec ? `«${inner} as {${spec}}»` : `«${inner}»`;
      any = true;
      i = close;
      continue;
    }
    if (!js && c === '}' && t[i + 1] === '}') { out += '}'; i++; continue; }
    if (c === '"') { out += '\\"'; continue; }
    out += c;
  }
  return any && i === t.length - 1 ? `"${out}"` : null;
}
export function swiftTextWithValues(lit) {
  const t = String(lit).trim();
  if (!/^"/.test(t) || /^"""/.test(t)) return null;
  let out = '', i = 1;
  for (; i < t.length; i++) {
    const c = t[i];
    if (c === '"') break;
    if (c === '\\' && t[i + 1] === '(') {
      const close = closeOf(t, i + 1);
      if (close < 0) return null;
      out += `«${t.slice(i + 2, close).trim()}»`;
      i = close;
      continue;
    }
    if (c === '\\') { out += c + (t[i + 1] ?? ''); i++; continue; }
    out += c;
  }
  return i === t.length - 1 ? `"${out}"` : null;
}
const PLAIN_CONVERSION = /^%(?:hh|h|ll|l|j|z|t|L|q)?[diusc@]$/;
/** C printf: `"%s/alias %d\n"` with [dir, n] -> `"«dir»/alias «n»\n"`; `%5.2f` with x -> `«x as %5.2f»`. */
export function printfTextWithValues(lit, args) {
  const body = quotedBody(lit);
  if (body == null) return null;
  let out = '', k = 0, last = 0;
  for (const m of body.matchAll(/%(?:%|[-+ #0']*(?:\d+|\*)?(?:\.(?:\d+|\*))?(?:hh|h|ll|l|j|z|t|L|q)?[diouxXeEfFgGaAcspn@])/g)) {
    if (m[0] === '%%') continue;
    if (/\*/.test(m[0]) || k >= args.length) return null;
    const a = String(args[k++]).trim();
    out += body.slice(last, m.index) + (PLAIN_CONVERSION.test(m[0]) ? `«${a}»` : `«${a} as ${m[0]}»`);
    last = m.index + m[0].length;
  }
  if (k !== args.length) return null;
  return `"${out}${body.slice(last)}"`;
}
/** {fmt} / std::format: `"{}/{:>8}"` with [a, b] -> `"«a»/«b as {:>8}»"`; `{0}` is the first argument. */
export function braceTextWithValues(lit, args) {
  const body = quotedBody(lit);
  if (body == null) return null;
  let out = '', next = 0, last = 0;
  const used = new Set();
  for (const m of body.matchAll(/\{\{|\}\}|\{(\d*)(:[^{}]*)?\}/g)) {
    if (m[0] === '{{' || m[0] === '}}') continue;
    const at = m[1] === '' ? next++ : Number(m[1]);
    if (at >= args.length) return null;
    used.add(at);
    const a = String(args[at]).trim();
    out += body.slice(last, m.index) + (m[2] && m[2] !== ':' ? `«${a} as {${m[2]}}»` : `«${a}»`);
    last = m.index + m[0].length;
  }
  if (used.size !== args.length) return null;
  return `"${out}${body.slice(last)}"`;
}
/** `std::cout << "a: " << x << '\n'` -> `"a: «x»\n"` (string and character literals kept, everything else a value). */
function streamTextWithValues(parts) {
  let out = '';
  for (const p0 of parts) {
    const p = p0.trim();
    const q = quotedBody(p);
    if (q != null) { out += q; continue; }
    const ch = p.match(/^'((?:\\.|[^'\\])+)'$/);
    if (ch) { out += ch[1]; continue; }
    if (/^["']/.test(p) || !p) return null;
    out += `«${p}»`;
  }
  return `"${out}"`;
}
/** Split at top-level `<<` (strings and brackets skipped). */
function splitShift(t) {
  const out = [];
  let d = 0, from = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '"' || c === "'") { const q = c; for (i++; i < t.length && t[i] !== q; i++) if (t[i] === '\\') i++; continue; }
    if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--;
    else if (d === 0 && c === '<' && t[i + 1] === '<') { out.push(t.slice(from, i)); from = i + 2; i++; }
  }
  out.push(t.slice(from));
  return out;
}
/** The arguments of the call that starts at `name(` in `t`, or null when its parentheses are not closed at the end. */
function wholeCallArgs(t, name) {
  const at = t.indexOf('(', name.length - 1);
  const close = at >= 0 ? closeOf(t, at) : -1;
  if (close < 0 || t.slice(close + 1).trim().replace(/;$/, '').trim()) return null;
  return splitTopArgs(t.slice(at + 1, close));
}

/**
 * C, C++, and Swift statements that must be said exactly or shown as code: messages with values inside, a value
 * written where a pointer points, `+=` / `-=` of a call, other compound operators, a statement that is a ternary, and
 * compile-time checks. Null for anything else (the usual reading takes over).
 */
function sayExactly(first, head) {
  const t = String(first).trim().replace(/;\s*$/, '').trim();
  const c = C_FAMILY.has(LANG);
  let m, args;
  // Messages: printf / fprintf / puts / fmt::print / std::print / cout << … / Swift print("…\(x)").
  if (c && (m = t.match(/^(?:std::)?(printf|fprintf|dprintf|puts|fputs|perror)\s*\(/)) && (args = wholeCallArgs(t, m[0]))) {
    const fmtAt = m[1] === 'fprintf' || m[1] === 'dprintf' ? 1 : 0;
    const to = m[1] === 'fputs' ? args[1] : fmtAt ? args[0] : null;
    const lit = m[1] === 'fputs' ? args[0] : args[fmtAt];
    const text = /^(?:puts|fputs|perror)$/.test(m[1]) ? (quotedBody(lit) != null ? `"${quotedBody(lit)}"` : null) : lit && printfTextWithValues(lit, args.slice(fmtAt + 1));
    if (!text) return { kind: 'other', says: clip(t, 70) };
    return { kind: 'call', says: `Writes a log or message${to && !/^(?:stdout|stderr)$/.test(to.trim()) ? ` to ${words(to.trim())}` : ''}: ${text}`, callee: m[1] };
  }
  if (c && (m = t.match(/^(?:std::)?(sn?printf)\s*\(/)) && (args = wholeCallArgs(t, m[0]))) {
    const fmtAt = m[1] === 'snprintf' ? 2 : 1;
    const text = args[fmtAt] && printfTextWithValues(args[fmtAt], args.slice(fmtAt + 1));
    return text ? { kind: 'set', says: `Writes the text ${text} into ${targetWords(args[0].trim().replace(/^&/, ''))}` } : { kind: 'other', says: clip(t, 70) };
  }
  if (c && (m = t.match(/^(?:fmt|std)::(print|println)\s*\(/)) && (args = wholeCallArgs(t, m[0]))) {
    const lit = /^"/.test(args[0] || '') ? 0 : 1;
    const text = args[lit] && braceTextWithValues(args[lit], args.slice(lit + 1));
    return text ? { kind: 'call', says: `Writes a log or message${lit ? ` to ${words(args[0].trim())}` : ''}: ${text}`, callee: m[1] } : { kind: 'other', says: clip(t, 70) };
  }
  if (c && /^(?:std::)?(?:cout|cerr|clog)\s*<</.test(t)) {
    const parts = splitShift(t).slice(1);
    const text = parts.length && parts.length <= 12 ? streamTextWithValues(parts) : null;
    return text ? { kind: 'call', says: `Writes a log or message: ${text}`, callee: 'cout' } : { kind: 'other', says: clip(t, 70) };
  }
  if (LANG === 'swift' && (m = t.match(/^(print|debugPrint|NSLog)\s*\(\s*(".*")\s*\)$/)) && (args = wholeCallArgs(t, m[1] + '('))?.length === 1) {
    const text = swiftTextWithValues(args[0]);
    if (text) return { kind: 'call', says: `Writes a log or message: ${text}`, callee: m[1] };
  }
  // `eItem newitem, curitem = f(x);` declares two names at once: shown as code (it is not a call to eItem).
  if (c && /^(?:(?:const|unsigned|signed|struct|static|long|short)\s+)*[A-Za-z_][\w:]*(?:\s*\*+\s*|\s+)\**[A-Za-z_]\w*\s*(?:=|,)/.test(t) && !/^(?:return|else|case|goto|delete|throw|new|sizeof)\b/.test(t) && splitTopArgs(t).length > 1) return { kind: 'other', says: clip(t, 70) };
  if (c) {
    // `*out = v` writes v where out points (out itself does not change); `*p++ = v` is shown as code.
    if ((m = t.match(/^\*\s*([A-Za-z_][\w.]*(?:->[A-Za-z_]\w*)*)\s*=(?!=)\s*(.+)$/))) {
      const v = sayValue(m[2]) ?? sayArithmetic(m[2]);
      return v ? { kind: 'set', says: `Writes ${v} where ${targetWords(m[1].replace(/->/g, '.'))} points` } : { kind: 'other', says: clip(t, 70) };
    }
    if (/^static_assert\s*\(/.test(t)) return { kind: 'check', says: 'Checks a fact about the types when the code is compiled' };
  }
  // Compound assignment: `x += f(y)` adds (it does not replace x); bit and shift operators are shown as code.
  if ((m = String(head).trim().replace(/;\s*$/, '').match(/^([A-Za-z_][\w.\[\]>-]*)\s*(\+|-|\||&|\^|<<|>>)=\s*(.+)$/)) && !/[-+]$/.test(m[1])) {
    if (m[2] !== '+' && m[2] !== '-') return { kind: 'other', says: clip(t, 70) };
    const value = c ? cNormalize(m[3]) : m[3];
    const v = sayValue(value) ?? sayArithmetic(value);
    const target = targetWords(m[1].replace(/->/g, '.'));
    return v ? { kind: 'set', says: `${m[2] === '+' ? 'Adds' : 'Subtracts'} ${v} ${m[2] === '+' ? 'to' : 'from'} ${target}` } : { kind: 'other', says: clip(t, 70) };
  }
  // A statement that is a ternary (`locking ? a(x) : b(x);`) does one of two things: shown as code.
  const bare = stripQuotedText(t);
  if (!/^(?:return|throw|if|for|while|switch|case|let|var|guard)\b/.test(t) && !/^[\w.\[\]>-]+\s*[-+*/%|&^]?=(?!=)/.test(t) && /\s\?\s.*\s:\s/.test(bare)) return { kind: 'other', says: clip(t, 70) };
  return null;
}
const stripQuotedText = (s) => String(s).replace(/(["'])(?:\\.|(?!\1)[^\\])*\1/g, 'Q');


/**
 * One statement as a step: its short words (`says`), its kind, and `expr`, the full meaning underneath the words
 * (thunder-expr-v1, see meaning.mjs): every name, argument, and value, or `{ kind: 'code', text }` when the statement
 * is not fully understood. The words stay short; `expr` keeps everything one level down.
 */
// Words that start a block or a statement: "Calls unsafe" / "Calls using" / "Calls foreach" would name a function
// that does not exist, so such a step is shown as its code instead.
const NOT_CALLED = /^Calls (unsafe|using|foreach|for|while|if|else|return|lock|fixed|checked|unchecked|try|do|switch|match|loop|static|const|let|var|val|mut|typeof|sizeof)$/;
/** Where the TypeScript type that starts at `i` ends (the index after it), or -1 when it cannot be told. */
function tsTypeEnd(s, i) {
  const ws = () => { while (/\s/.test(s[i] || '')) i++; };
  const one = () => {
    ws();
    let m = /^(?:(?:keyof|typeof|readonly|unique|infer|asserts)\s+|new\s+(?=\())/.exec(s.slice(i));
    if (m) { i += m[0].length; return one(); }
    const c = s[i];
    if (c === '"' || c === "'" || c === '`') i = skipQuoted(s, i) + 1;
    else if (c === '(' || c === '[' || c === '{') {
      const e = closeOf(s, i);
      if (e < 0) return false;
      i = e + 1;
      // A function type: `(a: X) => Y`.
      const at = i;
      ws();
      if (c === '(' && s[i] === '=' && s[i + 1] === '>') { i += 2; return type(); }
      i = at;
    } else if ((m = /^-?\d[\w.]*/.exec(s.slice(i)))) i += m[0].length;
    else if ((m = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*/.exec(s.slice(i)))) {
      i += m[0].length;
      const plain = /^(?:number|string|boolean|any|unknown|never|null|undefined|void|object|symbol|bigint|this|true|false|const)$/.test(m[0]);
      if (s[i] === '<' && !plain) {
        let d = 0, j = i;
        for (; j < s.length; j++) {
          if (s[j] === '"' || s[j] === "'" || s[j] === '`') { j = skipQuoted(s, j); continue; }
          if (s[j] === '<') d++;
          else if (s[j] === '>' && s[j - 1] !== '=' && --d === 0) break;
        }
        if (j >= s.length) return false;
        i = j + 1;
      }
    } else return false;
    while (s[i] === '[') { const e = closeOf(s, i); if (e < 0) return false; i = e + 1; }
    return true;
  };
  const joins = () => (s[i] === '|' && s[i + 1] !== '|' && s[i + 1] !== '=') || (s[i] === '&' && s[i + 1] !== '&' && s[i + 1] !== '=');
  const type = () => {
    ws();
    if (joins()) i++;
    if (!one()) return false;
    for (;;) {
      const at = i;
      ws();
      if (joins()) { i++; if (!one()) return false; continue; }
      if (/^extends\b/.test(s.slice(i))) return false;
      i = at;
      return true;
    }
  };
  return type() ? i : -1;
}
/** True when what stands right before `at` is one operand (a name, a member, a call, a text), not `a + b`. */
function oneOperandBefore(s, at) {
  let i = at - 1;
  const open = { ')': '(', ']': '[', '}': '{' };
  while (i >= 0) {
    const c = s[i];
    if (/[\w$.?!]/.test(c)) { i--; continue; }
    if (c === '"' || c === "'" || c === '`') { i = (i > 0 ? s.lastIndexOf(c, i - 1) : 0) - 1; continue; }
    if (open[c]) { let d = 0; for (; i >= 0; i--) { if (s[i] === c) d++; else if (s[i] === open[c] && --d === 0) break; } i--; continue; }
    break;
  }
  const before = s.slice(0, i + 1).trimEnd();
  return /=>$/.test(before) || !/(?:[-+*/%&|^<>]|\b(?:in|instanceof))$/.test(before);
}
/**
 * TypeScript's types say nothing about what a statement does, so they are set aside before it is read (the step
 * still shows the original code): `(request.body ?? {}) as { a?: string }` is `request.body ?? {}`, `ctx.repo!` is
 * `ctx.repo`, and `const reviews: Record<string, 'a' | 'b'> = {}` is `const reviews = {}`.
 */
export function stripTsTypes(text) {
  return outsideText(text, stripTypesOutsideText);
}
function stripTypesOutsideText(text) {
  let s = text;
  // A type after "as" or a declaration's ":" runs to the first , ; ) ] } = at depth 0 (or the end).
  const typeEnd = (from, stops) => {
    let depth = 0, q = null;
    for (let i = from; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c === q && s[i - 1] !== '\\') q = null; continue; }
      if (c === "'" || c === '"' || c === '`') { q = c; continue; }
      if (c === '<' || c === '{' || c === '(' || c === '[') depth++;
      else if ((c === '>' && s[i - 1] !== '=') || c === '}' || c === ')' || c === ']') { if (depth === 0) return i; depth--; }
      else if (depth === 0 && stops.includes(c)) return i;
    }
    return s.length;
  };
  // `x as Type`: only the type goes; what is done with the value after it (`x as number ?? 42`, `x as number + 1`)
  // stays. When taking the type away would change what the rest works on (`a + b as number * 2`), nothing is changed.
  for (let guard = 0; guard < 20; guard++) {
    const m = /\s+as\s+(?=[A-Za-z_${(\['"`-])/.exec(s);
    if (!m || /\bimport\b|\bexport\b/.test(s.slice(0, m.index))) break;
    const end = tsTypeEnd(s, m.index + m[0].length);
    if (end < 0) return text;
    if (/^\s*(?:[-+*/%^]|&(?!&)|\|(?!\|)|<<|>>)/.test(s.slice(end)) && !oneOperandBefore(s, m.index)) return text;
    s = s.slice(0, m.index) + s.slice(end);
  }
  // `const name: Type = value` -> `const name = value`.
  const decl = /^(\s*(?:export\s+)?(?:const|let|var)\s+[A-Za-z_$][\w$]*)\s*:\s*/.exec(s);
  if (decl) { const end = typeEnd(decl[0].length, '=;'); if (s[end] === '=') s = `${decl[1]} ${s.slice(end)}`; }
  // A non-null assertion `x!` (never `!=` or `!x`), and parentheses left around a plain name or member.
  s = s.replace(/([\w$\])])!(?![=\w(])/g, '$1').replace(/\(([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\)(?=\.)/g, '$1');
  // Parentheses that only held the value for its type (`= (request.body ?? {});`) are not needed once it is gone.
  // (A destructured name too: `const { id } = (request.params as { id: string });`.)
  const wrapped = /^(\s*(?:export\s+)?(?:const|let|var)\s+(?:[A-Za-z_$][\w$]*|\{[^{}]*\}|\[[^[\]]*\])\s*=\s*|\s*return\s+)\(([\s\S]*)\)(\s*;?\s*)$/.exec(s);
  if (wrapped) {
    let depth = 0, whole = true;
    for (let i = 0; i < wrapped[2].length; i++) { const c = wrapped[2][i]; if (c === '(') depth++; else if (c === ')') { if (depth === 0) { whole = false; break; } depth--; } }
    if (whole && depth === 0) s = `${wrapped[1]}${wrapped[2]}${wrapped[3]}`;
  }
  return s;
}

const OPTIONAL_LANGS = /^(?:javascript|typescript|csharp|kotlin|swift|php)$/;
/**
 * What a statement's own call or assignment needs to have a value: `a?.b?.c()` -> "a.b" (the path before its last `?.`).
 * Null when it needs nothing; false when what it needs is not a plain path.
 */
function optionalReceiver(text) {
  const t = blankText(text).replace(/^(?:await|try[?!]?)\s+/, '');
  let depth = 0, at = -1;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (depth === 0 && c === '?' && t[i + 1] === '.' && !/\d/.test(t[i + 2] || '')) at = i;
    else if (depth === 0 && (c === ' ' || c === '=' || c === '\n') && !/^\s*\??\./.test(t.slice(i, i + 200))) break;
  }
  if (at < 0) return null;
  const path = t.slice(0, at).replace(/\s+/g, '').replace(/\?\./g, '.');
  return /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(path) ? path : false;
}

/**
 * A statement in words. The same statement often comes again in one file (a function inside another is read on its own
 * and inside it; `return null;`): it is worked out once per file, unless its words depended on the function around it.
 */
export function classifyStatement(raw, opts) {
  const place = `${placeKey()}|${opts?.inner || 0}`, key = String(raw);
  let here = CLASSIFIED.get(place);
  if (!here) CLASSIFIED.set(place, here = new Map());
  const known = here.get(key);
  if (known) return { ...known };
  const outer = USED_CONTEXT;
  USED_CONTEXT = false;
  const r = classifyNew(raw, opts);
  if (!USED_CONTEXT) here.set(key, { ...r });
  USED_CONTEXT ||= outer;
  return r;
}
// (A first look: whether any of it can be there.)
const CHANGES_NOTHING = /\sas\s|[\w$\])]!|\?\.|\.\(|^\(\*|\(\(|=\s*\(\s*[A-Z]|\.ConfigureAwait/;
/** Code without what changes nothing for a reader: casts, non-null assertions, optional calls, `.ConfigureAwait(false)`. */
function plainHead(code0) {
  let c = code0;
  // (PHP `foreach ($a as $k => $v)` is a loop, not a cast.)
  if (/\sas\s/.test(c) && !/^foreach\b/.test(c)) c = c.replace(/(^|[^\w$\])])\(\s*([\w$#.]+)\s+as\s+[^()]+\)/g, '$1$2').replace(/([\w$\])])\(\s*([\w$#.]+)\s+as\s+[^()]+\)/g, '$1($2)');
  if (c.includes('!')) c = c.replace(/([\w$\])])!(?=[.(\[])/g, LANG === 'rust' ? '$1!' : '$1');
  if (c.includes('?.')) c = c.replace(/\?\.(?=[\w(\[])/g, '.');
  if (c.includes('.(')) c = c.replace(/(?<!\.)\.\(/g, '(');
  if (c.startsWith('(*')) c = c.replace(/^\(\*+(self|this)\)\./, '$1.');
  if (!c.includes('(')) return c;
  // Java/C# casts: ((JsonTreeReader) reader).promote() -> reader.promote(); (int) x -> x
  c = c.replace(/\(\(\s*[A-Z][\w.<>\[\]?, ]*\s*\)\s*([\w$.]+)\s*\)/g, '$1').replace(/^(\w[\w.]*\s*=\s*)\(\s*[A-Z][\w.<>\[\]?]*\s*\)\s*/, '$1');
  // .NET: `.ConfigureAwait(false)` only says which thread carries on.
  return c.includes('.ConfigureAwait') ? c.replace(/\.ConfigureAwait\(\s*(?:false|true)\s*\)/g, '') : c;
}
function classifyNew(raw, opts) {
  // An event handler whose body is one expression: `child.on('close', (c) => resolve(c))` -> Whenever "close" happens,
  // it calls resolve. (A handler with a block body is read with its steps, elsewhere.)
  if (LANG === 'typescript' || LANG === 'javascript') {
    const ev = /^\s*[\w$.]+\.(?:on|once|addEventListener|addListener)\(\s*(['"`])([\w:.\-]+)\1\s*,\s*(?:async\s*)?(?:\([^()]*\)|[\w$]+)\s*=>\s*(?!\{)([\s\S]+?)\)\s*;?\s*$/.exec(String(raw));
    if (ev && balancedText(ev[3])) {
      const body = ev[3].trim();
      const c = callee(body);
      if (c && closeOf(body, body.indexOf('(')) === body.length - 1) return { kind: 'call', says: `Whenever "${ev[2]}" happens, it calls ${callWords(c, body)}`, code: clip(String(raw).replace(/\s+/g, ' ').trim(), 90), callee: c, expr: statementExpr(raw) };
    }
  }
  // Two loops on one line (`for (const r of rows) for (const f of r.files) {`): each, in order, never one mixed loop.
  if (LANG === 'typescript' || LANG === 'javascript') {
    const t = String(raw).trim();
    const m = /^for\s*\(/.exec(t);
    if (m) {
      let depth = 0, close = -1;
      for (let i = t.indexOf('('); i < t.length; i++) { if (t[i] === '(') depth++; else if (t[i] === ')' && --depth === 0) { close = i; break; } }
      const rest = close > 0 ? t.slice(close + 1).trim() : '';
      if (/^for\s*\(/.test(rest)) {
        const outer = classifyStatement(`${t.slice(0, close + 1)} {`, opts);
        const inner = classifyStatement(rest.replace(/\{?\s*$/, ' {'), opts);
        if (outer.kind === 'loop' && inner.kind === 'loop') {
          return { ...outer, says: `${outer.says.replace(/:$/, '')}, and in each, ${inner.says.charAt(0).toLowerCase()}${inner.says.slice(1)}`, code: clip(t.replace(/\s+/g, ' '), 90), nestedLoop: true };
        }
      }
    }
  }
  // TypeScript: read the statement without its types; show the code as written.
  if (LANG === 'typescript' && /\sas\s|[\w$\])]!(?![=\w(])|^\s*(?:export\s+)?(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*:/.test(String(raw))) {
    const plain = stripTsTypes(raw);
    if (plain !== String(raw)) {
      const r = classifyStatement(plain, opts);
      if (r.kind !== 'other') return { ...r, code: clip(String(raw).replace(/\s+/g, ' ').trim(), 90) };
    }
  }
  // Rust `unsafe { f(x) }` (and `return unsafe { … }`) with one expression inside is that expression.
  const un = LANG === 'rust' ? String(raw).trim().match(/^(return\s+)?unsafe\s*\{\s*([^{};]+?)\s*;?\s*\}\s*;?$/s) : null;
  if (un) { const r = classifyStatement(`${un[1] ?? ''}${un[2]}`, opts); return { ...r, code: clip(String(raw).replace(/\s+/g, ' ').trim(), 90) }; }
  // Rust 2015 `try!(f(x))` is `f(x)?`: it stops here, passing on the error, when that fails.
  if (LANG === 'rust' && /(?<![\w#])try!\s*\(/.test(String(raw))) {
    const t = String(raw), at = t.search(/(?<![\w#])try!\s*\(/), o = t.indexOf('(', at), c = closeOf(t, o);
    if (c > 0) { const r = classifyStatement(`${t.slice(0, at)}${t.slice(o + 1, c)}?${t.slice(c + 1)}`, opts); const code = clip(t.replace(/\s+/g, ' ').trim(), 90); return r.kind === 'set' && !/stops here/.test(r.says) ? { kind: 'other', says: clip(code, 70), code } : { ...r, code, expr: codeExpr(t) }; }
  }
  let r = classifyWords(raw, opts);
  // Rust `f(x)?;` stops here when f fails.
  if (LANG === 'rust' && r.kind === 'call' && /\?\s*;?\s*$/.test(String(raw)) && !r.says.includes('stops here')) r = { ...r, says: `${r.says}, and stops here if that fails` };
  const nc = r.kind === 'call' && String(r.says || '').match(NOT_CALLED);
  if (nc && new RegExp(`^(?:#\\w+\\s+)?${nc[1]}\\b(?![.(?!])`).test(String(raw).trim().replace(/^#.*\n\s*/, ''))) r = { kind: 'other', says: clip(String(raw).trim(), 70), code: clip(String(raw).replace(/\s+/g, ' ').trim(), 90) };
  // Rust `let y = f(x)?;`: what `f(x)` would be, and the `?` said: it stops here (passing on the error) if that fails.
  let rq;
  if (LANG === 'rust' && r.kind === 'set' && /^Works out [\w ]+$/.test(String(r.says)) && (rq = /^(\s*let\s+(?:mut\s+)?\w+\s*(?::[^=]+)?=\s*)(.+?)\?\s*;?\s*$/.exec(String(raw))) && !/\?/.test(rq[2])) {
    const inner = classifyWords(`${rq[1]}${rq[2]};`, opts);
    if (inner.kind === 'set' && /^(?:Works out [\w ]+ from |Sets )/.test(String(inner.says)) && !/, /.test(String(inner.says))) r = { ...r, says: `${inner.says}, and stops here if that fails`, callee: inner.callee };
  }
  // `a?.b()`, `a?.x = 3`: it happens only when a has a value, and the words say so.
  if ((r.kind === 'call' || r.kind === 'set') && OPTIONAL_LANGS.test(LANG) && /\?\./.test(String(raw))) {
    const on = optionalReceiver(String(raw).trim());
    if (on === false) r = { kind: 'other', says: clip(String(raw).replace(/\s+/g, ' ').trim(), 70), code: clip(String(raw).replace(/\s+/g, ' ').trim(), 90), ...(r.expr ? { expr: r.expr } : {}) };
    else if (on) r = { ...r, says: `${r.says}, if ${/\./.test(on) ? possessiveWords(on) : words(on)} has a value`, code: clip(String(raw).replace(/\s+/g, ' ').trim(), 90) };
  }
  // A name that is only `_` has no words: the statement is shown as code, never "Works out  from lock".
  if (r.kind === 'set' && /^(?:Works out|Sets|Declares)\s\s|^(?:Works out|Declares)\s*$|\bas\s*$/.test(String(r.says))) r = { kind: 'other', says: clip(String(raw).replace(/\s+/g, ' ').trim(), 70), code: r.code, ...(r.expr ? { expr: r.expr } : {}) };
  // `file = self.file` / `const name = this.name`: "Sets file to self.file" (the owner kept, so the two are told apart).
  let so;
  if (r.kind === 'set' && (so = /^Sets (.+) to (.+)$/.exec(String(r.says))) && so[1] === so[2] && (so = /^\s*(?:(?:const|let|var)\s+)?([A-Za-z_$][\w$]*)\s*=\s*(self|this)\.([A-Za-z_$][\w$]*)\s*;?\s*$/.exec(String(raw))) && so[1] === so[3]) {
    r = { ...r, says: `Sets ${words(so[1])} to ${so[2]}.${so[3]}` };
  }
  if (!r.expr) r.expr = statementExpr(raw);
  return r;
}
/** The language of the function being read ('' outside one). */
export const readingLanguage = () => FN_CONTEXT?.language || '';
/** A statement's meaning tree, read in the language of the function around it. */
export function statementExpr(raw) {
  let text = String(raw ?? '').trim();
  // An annotation line (`@Override`) belongs to the declaration under it.
  if (/^@\w+/.test(text) && text.includes('\n')) text = text.replace(/^(?:@\w+(?:\([^)]*\))?[ \t]*\r?\n\s*)+/, '');
  return parseStatement(text, readingLanguage());
}
const codeExpr = (text) => ({ kind: 'code', text: String(text ?? '').replace(/\s+/g, ' ').trim() });

/**
 * A first line that opens an object as a call's argument, `fetch(url, {` / `post({`: the statement goes on to the
 * line that closes the call, so it is read whole. (A callback, `items.forEach((x) => {`, is a block: not this.)
 */
const callWithObject = (first) => /[(,]\s*\{\s*$/.test(first) && !/=>\s*\{\s*$/.test(first) && !bracketsClosed(first.replace(/\{\s*$/, ''));

function classifyWords(raw, { inner = 0 } = {}) {
  const text = String(raw).trim();
  // A condition written over several lines (`if (\n  a &&\n  b\n) {`) is read whole.
  let first = text.split('\n')[0].trim();
  if (/^(?:if|else\s+if|while|for|switch)\s*\($/.test(first.replace(/\s*\{$/, '')) || (/^(?:if|else\s+if|while)\s*\(/.test(first) && !balancedText(first.replace(/\{\s*$/, '')))) {
    const o = text.indexOf('('), c = closeOf(text, o);
    if (c > 0 && c < 2000) first = `${text.slice(0, c + 1)}${text.slice(c + 1).split('\n')[0]}`.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();
  }
  // Go and Rust write a condition with no brackets, which can go on over lines (`if a ||\n  b {`): read it whole.
  if (/^(?:if|else\s+if|for|switch|while)\b/.test(first) && !/\{\s*$/.test(first) && /(?:\|\||&&|[,(+\-*/<>=!])\s*$/.test(first) && text.includes('\n')) {
    const lines = text.split('\n');
    let acc = lines[0].trim();
    for (let j = 1; j < lines.length && j < 12 && !/\{\s*$/.test(acc); j++) acc += ` ${lines[j].trim()}`;
    if (/\{\s*$/.test(acc)) first = acc;
  }
  // A brace-less `if (x)` whose one statement is on the next line(s): `if (a)\n  throw new E(…);` is one step.
  if (/^(?:if|else\s+if)\s*\(/.test(text) && text.includes('\n')) {
    const o = text.indexOf('('), c = closeOf(text, o);
    const rest = c > 0 ? text.slice(c + 1).trim() : '';
    if (rest && !rest.startsWith('{') && !text.slice(c + 1).split('\n')[0].trim()) first = `${text.slice(0, c + 1).replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')')} ${rest.replace(/\s+/g, ' ')}`.trim();
  }
  // C#: `return Task.FromResult(x);` gives back x (as a finished task): read as `return x;`.
  if (LANG === 'csharp') first = first.replace(/^return\s+(?:Task|ValueTask)\.FromResult\((.*)\)\s*;?$/, 'return $1;');
  // `return (` with JSX on the next line: what is drawn on screen.
  if (/^return\s*\(\s*$/.test(first) && /^\s*</.test(text.split('\n')[1] || '')) first = `return (${text.split('\n')[1].trim()}`;
  // A statement written over several lines (`return a\n  && b`, `x =\n  cond ? y : z`, `return (\n  <div>…`) is read
  // whole, so a value is never cut to its first line.
  else if (text.includes('\n') && !/^(?:if|else|elif|elsif|for|foreach|while|until|switch|try|catch|finally|do|match|loop|when|case|default|unless|with|def|fn|fun|func|function|class|struct|interface|enum|impl|object|begin|select|using|lock)\b/.test(first) && (!/[{:]\s*$/.test(first) || /^(?:return|throw|yield)\s*[{[(]\s*$|^(?:const|let|var|val)\s*[{[]\s*$|^[^=(]*[^=!<>]=\s*[{[]\s*$/.test(first) || callWithObject(first)) && !/=>\s*\{?\s*$/.test(first) && text.length < 2000 && balancedText(text) && (!/\{\s*$/.test(text.split('\n')[0]) || /^(?:const|let|var|val)\s*[{[]\s*$/.test(first) || /^(?:return|throw|yield)\s*[{[(]\s*$|^[^=(]*[^=!<>]=\s*[{[]\s*$/.test(first) || callWithObject(first))) {
    const lines = text.split('\n');
    const joined = lines.map((l) => l.trim()).join(' ');
    if (!bracketsClosed(first) || /(?:[-+*/%&|^=<>?:.,(\[]|\b(?:and|or|not|in))\s*$/.test(first) || /^\s*(?:[-+*/%&|^=<>?:.)\]]|&&|\|\||\b(?:and|or)\b)/.test(lines[1] || '')) first = joined;
  }
  // An annotation line (`@Override`) belongs to the declaration under it.
  let jmp;
  // A bare `raise` (Python, Ruby) or `throw;` (C#, C++) passes on the error being handled: the function stops there,
  // it gives nothing back.
  // A name set to text written over several lines (`let haystack = "\` … `";`): its lines are text, not steps.
  const mls = text.match(/^(?:let(?:\s+mut)?|const|var|val)\s+([A-Za-z_]\w*)(?:\s*:[^=\n]+)?\s*=\s*(?:r#*)?("""|")/);
  if (mls && text.includes('\n') && !text.split('\n')[0].slice(mls[0].length).includes('"') && /"#*\s*;?$/.test(text)) return { kind: 'set', says: `Sets ${words(mls[1])} to a text written over several lines`, code: clip(text.split('\n')[0], 90) };
  if (!C_FAMILY.has(LANG) && /^(?:raise|throw)\s*;?$/.test(text)) return { kind: 'fail', says: 'Fails with the same error again (passes it on)', code: text, error: 'the same error' };
  if ((jmp = text.match(/^(continue|break)(?:\s+([A-Za-z_]\w*))?;?$/))) return { kind: 'call', says: jmp[1] === 'break' ? `Leaves the loop${jmp[2] ? ` (${jmp[2]})` : ''}` : `Skips to the next one${jmp[2] ? ` (${jmp[2]})` : ''}`, code: text, jump: jmp[1] };
  if (/^@\w+(?:\([^)]*\))?$/.test(first) && text.includes('\n')) first = text.split('\n').map((l) => l.trim()).find((l) => l && !/^@\w+(?:\([^)]*\))?$/.test(l)) ?? first;
  // TypeScript-only syntax that changes nothing for a reader: casts, non-null assertions, optional calls.
  // (PHP `foreach ($a as $k => $v)` is a loop, not a cast.)
  let head = CHANGES_NOTHING.test(first) ? outsideText(first, plainHead) : first;
  // Rust `static MSG: &str = "…";` / `const N: usize = 4;` inside a body names a fixed value; it calls nothing.
  if (LANG === 'rust') head = head.replace(/^(?:static|const)\s+(?:mut\s+)?([A-Za-z_]\w*)\s*:\s*[^=]+?=\s*/, 'let $1 = ');
  // (C, C++, and Swift show the code exactly as written: `window!.root` stays `window!.root`.)
  const code = clip(C_FAMILY.has(LANG) || LANG === 'swift' ? first : head, 90);
  let m;
  const innerNote = inner ? ` (${inner} step${inner === 1 ? '' : 's'} inside)` : '';
  const exact = C_FAMILY.has(LANG) || LANG === 'swift' ? sayExactly(first, head) : null;
  if (exact) return { ...exact, code };
  // A brace-less C loop: `for (…)\n    stmt;` is the loop with that one statement inside it (never the header alone).
  if (C_FAMILY.has(LANG) && /^(?:for|while)\s*\(/.test(text)) {
    const flat = text.replace(/\s+/g, ' ').trim();
    const close = closeOf(flat, flat.indexOf('('));
    const rest = close > 0 ? flat.slice(close + 1).trim() : '';
    if (rest && !/^[{;]/.test(rest)) {
      const loop = classifyStatement(flat.slice(0, close + 1));
      if (loop.kind === 'loop') return { ...loop, says: loop.says.replace(/ \(\d+ steps? inside\)$/, ''), code: clip(flat.slice(0, close + 1), 90), inline: rest };
      return { kind: 'other', says: clip(flat, 70), code: clip(flat, 90) };
    }
  }
  // The same in Java, C#, JavaScript, and TypeScript: `for (int x : a) t += x;`.
  if (/^(?:java|csharp|javascript|typescript)$/.test(LANG) && /^(?:for|foreach)\s*\(/.test(head)) {
    const flat = text.replace(/\s+/g, ' ').trim();
    const close = closeOf(flat, flat.indexOf('('));
    const rest = close > 0 ? flat.slice(close + 1).trim() : '';
    if (rest && !/^[{;]/.test(rest)) {
      const loop = classifyStatement(flat.slice(0, close + 1));
      if (loop.kind === 'loop') return { ...loop, says: loop.says.replace(/ \(\d+ steps? inside\)$/, ''), code: clip(flat.slice(0, close + 1), 90), inline: rest };
    }
  }
  // C and C++ read like the rest once `p->x` is `p.x`, C casts are dropped, and `Type *name = v` is `var name = v`.
  if (C_FAMILY.has(LANG)) head = cNormalize(head);
  // `if (x) [[unlikely]] {`: the attribute is a hint to the compiler, not part of the check or the block.
  if (C_FAMILY.has(LANG)) head = head.replace(/^((?:else\s+)?(?:if|while|for|switch)\s*\(.*\))\s*\[\[[^\[\]]*\]\]\s*(?=\{)/, '$1 ');
  // Swift marks a call that can fail with `try` (and one that waits with `await`): the step is the call itself.
  if (LANG === 'swift' && !/^do\b/.test(head)) head = head.replace(/^(return\s+)?(?:(?:try[?!]?|await)\s+)+/, '$1').replace(/(\w|\))\?(?=\()/g, '$1');
  if (LANG === 'swift' && /^self\.init\s*\(/.test(head)) return { kind: 'call', says: 'Sets up the way another init does', code };
  // Go, Rust, Swift: `if c == 'a' { return x }` on one line: the condition ends where the block opens.
  if (/^(?:go|rust|swift)$/.test(LANG) && /^(?:(?:else\s+)?if|while)\b/.test(head) && !/\{\s*$/.test(head)) { const b = oneLineBlock(head); if (b > 0 && /\s/.test(head[b - 1])) head = head.slice(0, b + 1); }
  let declType = null;
  const cdecl = C_FAMILY.has(LANG) ? cDeclaration(head) : null;
  if (cdecl) {
    if (cdecl.value == null) return { kind: 'set', says: `Declares ${words(cdecl.name)}`, code };
    if (cdecl.ctor) return { kind: 'set', says: `Creates a new ${words(cdecl.type.replace(/<.*$/, '').split('::').pop())} as ${words(cdecl.name)}`, code };
    // A C initializer: `Library lib = { .max_books = 3, .overflow = {0} }` names the facts it sets.
    if (/^\{/.test(cdecl.value.trim()) && !/^\{\s*\}$/.test(cdecl.value.trim())) {
      const keys = [...cdecl.value.matchAll(/(?:^|[{,])\s*\.(\w+)\s*=/g)].map((k) => words(k[1]));
      const what = words(cdecl.type.replace(/<.*$/, '').split('::').pop());
      return { kind: 'set', says: cdecl.array ? `Sets ${words(cdecl.name)} to a list of values` : keys.length ? `Sets ${words(cdecl.name)} to a new ${what} with ${listWords(keys.length > 4 ? [...keys.slice(0, 4), 'more'] : keys)}` : `Sets ${words(cdecl.name)} to a new ${what}`, code };
    }
    head = `var ${cdecl.name} = ${cdecl.value}`;
    declType = cdecl.type;
  }
  const cSays = C_FAMILY.has(LANG) ? sayCLibrary(head) : null;
  if (cSays) return { ...cSays, code };
  // The old JavaScript `with (a) { … }`: names inside may mean a's own, so nothing in it is put into words.
  if ((LANG === 'javascript' || LANG === 'typescript') && /^with\s*\(/.test(head)) return { kind: 'other', says: clip(head, 70), code };
  if (LANG === 'javascript' || LANG === 'typescript') head = head.replace(/^for\s+await\s*\(/, 'for (');
  // Rust `bail!(…)` and `ensure!(…)` can end the function; what they do is written in a macro, so it is not said.
  if (LANG === 'rust' && /^(?:bail|ensure|try_opt)!/.test(head)) return { kind: 'other', says: clip(head, 70), code };
  // Go `switch x := f(); x {` runs f first.
  if (LANG === 'go' && (m = head.match(/^switch\s+(.+?)\s*\{$/)) && /;/.test(m[1])) return { kind: 'branch', says: `Chooses by ${asCodeWords(m[1])}`, code };
  // C: checks made when the program is built, choices by type, and C++26 contract checks are shown as code.
  if (C_FAMILY.has(LANG)) {
    head = head.replace(/^((?:else\s+)?if)\s+constexpr\s*\(/, '$1 (');
    if (/^(?:_Static_assert|static_assert|contract_assert|\[\[\s*assume)\b/.test(head) || /^return\s+_Generic\b/.test(head) || /^(?:else\s+)?if\s+!?\s*consteval\b/.test(head)) return { kind: 'other', says: clip(first, 70), code };
    if ((m = head.match(/^((?:else\s+)?if)\s*\(/)) && /\bsizeof\b/.test(head)) { const c = closeOf(head, head.indexOf('(')); if (c > 0 && /^\s*\{?\s*$/.test(head.slice(c + 1))) { const cond = head.slice(head.indexOf('(') + 1, c); return { kind: 'branch', says: `If ${asCodeWords(cond)}${innerNote}`, cond, code }; } }
  }
  // Swift `fallthrough`, and a value chosen by `if` or `switch` (shown whole: its sides are the value).
  if (LANG === 'swift') {
    if (/^(?:return\s+)?fallthrough$/.test(head)) return { kind: 'call', says: 'Carries on into the next case too', code };
    if (/^(?:let|var)\s[^=]*=\s*(?:if|switch)\b/.test(head)) return { kind: 'other', says: clip(first, 70), code };
  }
  const native = sayNativeShape(head, text, innerNote);
  if (native) return { ...native, code };
  // Python `match`: `case _:` is what is left; a value, or values with `|`, is said. A guard (`if x > y`), a name that
  // catches anything, and a pattern that takes the value apart (`[x, y]`, `{"k": v}`) are shown as code.
  const pc = LANG === 'python' && /^case\s/.test(head) ? pyCase(head) : null;
  if (pc) {
    const { pattern, guard, rest } = pc;
    const plain = /^(?:None|True|False|-?\d[\w.]*|[A-Za-z_]\w*(?:\.\w+)+|"[^"\\]*"|'[^'\\]*'|[A-Za-z_][\w.]*\((?:\w+=(?:-?\d[\w.]*|"[^"]*"|'[^']*'))?\))(?:\s*\|\s*(?=\S)|$)/;
    const simple = pattern !== '_' && pattern.split(/\s*\|\s*(?=(?:[^"']|"[^"]*"|'[^']*')*$)/).every((x) => plain.test(x));
    const says = pattern === '_' && !guard ? 'Otherwise' : simple && !guard ? armSays(pattern) : asCodeWords(`case ${pattern}${guard ? ` if ${guard}` : ''}`);
    return { kind: 'check', says, code, caseLabel: true, ...(pattern === '_' && !guard ? { expr: { kind: 'case', default: true } } : {}), ...(rest ? { inline: rest } : {}) };
  }
  // Ruby `in PATTERN`, with what it does (`case … in`): a pattern is shown as code, never put into words.
  if (LANG === 'ruby' && (m = head.match(/^in\s+(.+?)(?:\s+then\s+(.+))?$/))) return { kind: 'check', says: asCodeWords(`in ${m[1]}`), code, caseLabel: true, ...(m[2] ? { inline: m[2] } : {}) };
  if (LANG === 'ruby') {
    if (/^(?:return\s+)?(?:redo|retry)$/.test(head)) return { kind: 'other', says: head.replace(/^return\s+/, ''), code };
    // `begin … end while x` runs its steps once, then again while x holds.
    if ((m = head.match(/^begin\s+end\s+(while|until)\s+(.+)$/))) return { kind: 'loop', says: `Repeats: ${asCodeWords(`begin … end ${m[1]} ${m[2]}`)}`, code };
    // `for i in 1..3` counts; a body on the same line is part of the statement.
    if ((m = head.match(/^for\s+.+?\s+in\s+(.+?)$/)) && (/\.\./.test(m[1]) || /\bdo\s+\S/.test(m[1]))) return /\bend$/.test(head) ? { kind: 'other', says: clip(head, 70), code } : { kind: 'loop', says: `Repeats: ${asCodeWords(head.replace(/\s+do$/, ''))}`, code };
  }
  // Ruby 1.8 `when 1: "one"` is `when 1 then "one"`.
  if (LANG === 'ruby' && (m = head.match(/^when\s+((?:[^:"']|"[^"]*"|'[^']*'|::?\w)+?)\s*:\s+(.+)$/))) return { kind: 'check', says: armSays(m[1]), code, caseLabel: true, inline: m[2] };
  // PHP: `die("x")` and `exit;` end the program; `echo a, b` writes both; `new B()->go()` (8.4) calls go, not B.
  if (LANG === 'php') {
    if (/^(?:die|exit)\s*(?:\(|;|$)/.test(head)) return { kind: 'fail', says: 'Stops the program', error: 'exit', code };
    if ((m = head.match(/^echo\s+([^]+?);?$/)) && splitTopArgs(m[1]).length > 1) return { kind: 'other', says: clip(head, 70), code };
    if (/^new\s+[\w\\]+\s*\(/.test(head) && /^\s*(?:\?)?\./.test(head.slice(closeOf(head, head.indexOf('(')) + 1))) return { kind: 'other', says: clip(head, 70), code };
  }
  // A loop's own exits, written after a check: `if (done) break;`.
  if (/^break\s*;?$/.test(head)) return { kind: 'call', says: 'Leaves the loop', code };
  if (/^continue\s*;?$/.test(head)) return { kind: 'call', says: 'Skips to the next round of the loop', code };
  // One-line ifs: `if (x) return y;` and Ruby/Perl modifiers `return unless running?`, `notify if late`.
  let inl;
  if ((inl = head.match(/^(if|else\s+if)\s*\(/))) {
    const c = closeOf(head, head.indexOf('('));
    const body = c > 0 ? head.slice(c + 1).trim() : '';
    // (`if (x) ++q;` has a statement after its condition: `++q` is not the condition going on.)
    if (body && !/^[{:]/.test(body) && !/^then\b/.test(body) && !/\belse\b/.test(body) && (!/^(?:&&|\|\||and\b|or\b|is\b|in\b|not\b|instanceof\b|[-+*/%<>=!?.])/.test(body) || /^(?:\+\+|--)[A-Za-z_][\w.]*\s*;?$/.test(body) || (C_FAMILY.has(LANG) && /^\*\s*[A-Za-z_][\w.]*(?:->\w+)*\s*=(?!=)/.test(body))) && !/:\s*$/.test(body)) {
      const cond = head.slice(head.indexOf('(') + 1, c);
      return { kind: 'branch', says: `If ${sayCodeCondition(cond)}`, cond, code, inline: body };
    }
  }
  const bare = LANG === 'ruby' ? (x) => withoutRubyLiterals(x) : (x) => x;
  if ((inl = head.match(/^(.+?)\s+(if|unless)\s+(.+)$/)) && !/\belse\b/.test(head) && bracketsClosed(bare(inl[1])) && balancedText(bare(inl[1])) && balancedText(bare(inl[3])) && !/^(?:if|unless|elsif|while|until|for|return\s+\S+\s+if\s+.+\s+else)\b/.test(head) && !/[=(]\s*$/.test(inl[1]) && !/\[[^\]]*\bfor\b/.test(head)) {
    const cond = sayCodeCondition(inl[3]);
    return { kind: 'branch', says: inl[2] === 'unless' ? `If not: ${cond}` : `If ${cond}`, cond: inl[3], negate: inl[2] === 'unless', code, inline: inl[1] };
  }
  // A name declared with no value yet: `let sizeError: Error | undefined;` -> "Starts with no size error yet".
  if ((inl = head.match(/^(?:let|var|const)\s+([A-Za-z_$][\w$]*)\s*(?::\s*[^=]+)?;?$/))) return { kind: 'set', says: `Starts with no ${words(inl[1])} yet`, code };
  // A function stored under a name: `ky.create = (opts) => ...` -> "Defines how ky's create works".
  if ((inl = head.match(/^([\w$.]+)\s*=\s*(?:async\s+)?(?:function\b|\([^()]*\)\s*(?::\s*[^=]+)?=>|[\w$]+\s*=>)/))) return { kind: 'set', says: `Defines how ${targetWords(inl[1])} works`, code };
  if ((inl = head.match(/^([\w$.]+)\s*:?=\s*func\s*\(/))) return { kind: 'set', says: `Defines how ${targetWords(inl[1])} works`, code };
  // JavaScript `delete registry[name]`: "Removes name from registry".
  if ((inl = head.match(/^delete\s+([\w$.]+)(?:\[\s*([^\]]+?)\s*\]|\.([\w$]+));?$/))) return { kind: 'call', says: `Removes ${words(String(inl[2] ?? inl[3]).replace(/["'`]/g, ''))} from ${targetWords(inl[1])}`, code };
  // Go `fallthrough` / C# `goto case`: this case carries on into the next one.
  if (/^fallthrough\b/.test(head)) return { kind: 'call', says: 'Carries on into the next case too', code };
  if ((inl = head.match(/^goto\s+case\s+(.+?);?$/))) return { kind: 'call', says: `Carries on into the case for ${words(plainEnums(inl[1]))}`, code };
  // do { … } while (cond): the steps run once, then again while the condition holds.
  if (/^do\s*\{?$/.test(head)) {
    const dw = text.match(/\}\s*while\s*\(([\s\S]*)\)\s*;?\s*$/);
    if (dw) return { kind: 'loop', says: `Runs once, then repeats while ${sayCodeCondition(dw[1].replace(/\s+/g, ' '))}${innerNote}`, code };
  }
  // Ruby `when x then y` inside a case: "When it is x".
  if ((inl = head.match(/^when\s+(.+?)(?:\s+then\s+(.+))?$/)) && !/[{]\s*$/.test(head) && !/^when\s*\(/.test(head)) {
    return { kind: 'check', says: armSays(inl[1]), code, caseLabel: true, ...(inl[2] ? { inline: inl[2] } : {}) };
  }
  // Kotlin `when (x) {` / `when {` read like a switch.
  if ((inl = head.match(/^when\s*(?:\((.+)\))?\s*\{$/))) return { kind: 'branch', says: inl[1] ? `Chooses by ${words(clip(inl[1], 40))}${innerNote}` : `Checks these cases in order${innerNote}`, code };
  // switch cases: `case X:` / `case X ->` read as "When it is X"; `default:` as "Otherwise".
  if ((m = head.match(/^case\s+(.+?)\s*(?::|->)\s*(.*)$/)) && /(?:[<>]=?|[!=]==?|&&|\|\|)/.test(m[1].replace(/<-|->/g, '')) && !/^["']/.test(m[1])) return { kind: 'check', says: `When ${sayCodeCondition(m[1])}`, code, caseLabel: true };
  // (Several values in one label, `case 1, 2:`, are any of them.)
  if ((m = head.match(/^case\s+(.+?)\s*(?::|->)\s*(.*)$/)) && /^(?:java|go|csharp|php|swift)$/.test(LANG) && splitTopArgs(m[1]).length > 1) return { kind: 'check', says: armSays(m[1]), code, caseLabel: true };
  if ((m = head.match(/^case\s+(.+?)\s*(?::|->)\s*(.*)$/))) return { kind: 'check', says: `When it is ${/^[A-Z][A-Z0-9_]+$/.test(m[1].replace(/^[A-Z]\w*\./, '')) ? words(m[1].replace(/^[A-Z]\w*\./, '')) : sayCodeCondition(plainEnums(m[1]))}`, code, caseLabel: true };
  if (/^default\s*(?::|->)/.test(head)) return { kind: 'check', says: 'Otherwise', code, caseLabel: true };
  // Failures
  if ((m = head.match(/^(?:throw|raise)\s+(?:new\s+)?([A-Za-z_][\w.]*(?:::[A-Za-z_]\w*)*)?/)) || /^(?:panic!?|unreachable!|todo!|unimplemented!)\s*\(/.test(head)) {
    const name = m?.[1] ? m[1].split(/\.|::/).pop() : null;
    // C++ error types are often lowercase (std::runtime_error): still a type, said in words.
    if (name && C_FAMILY.has(LANG) && /^[a-z]/.test(name)) {
      const msg = (head.match(/"([^"]{1,60})"/) || [])[1];
      return { kind: 'fail', says: `Fails with ${words(name)}${msg ? `: "${msg}"` : ''}`, code, error: name, ...(msg ? { message: msg } : {}) };
    }
    const msg = messageStart(head);
    const said = name && /^[a-z]/.test(name) ? `the error made by ${words(name)}` : name;
    return { kind: 'fail', says: `Fails${said ? ` with ${said}` : ''}${msg ? `: "${msg}"` : ''}`, code, ...(name ? { error: name } : {}), ...(msg ? { message: msg } : {}) };
  }
  // An HTTP error response (4xx/5xx) is a Stop: the request is refused, with a status and a message.
  // A Python import inside a function: "Loads the json module", "Loads a and b from the x.y module".
  if (LANG === 'python' && /^(?:from|import)\s/.test(head)) { const said = pythonImportSays(head); if (said) return { kind: 'set', says: said, code }; }
  // Loading code at run time: const { a } = await import('./x') -> "Loads a from ./x".
  let dyn;
  if ((dyn = head.match(/^(?:const|let|var)\s*(?:\{([^}]*)\}|([A-Za-z_$][\w$]*))\s*=\s*(?:await\s+)?(?:import|require)\(\s*['"`]([^'"`]+)['"`]\s*\)\s*;?$/))) {
    const names = dyn[1] ? dyn[1].split(',').map((x) => x.split(':').pop().trim()).filter(Boolean).map(words) : [words(dyn[2])];
    return { kind: 'set', says: `Loads ${listWords(names)} from ${dyn[3]}`, code };
  }
  // `res.status(500);` on its own only sets the status; what is sent (and the end of the request) comes after.
  let st0;
  if ((st0 = head.match(/^(?:res|reply|response|resp)\s*\.\s*(?:status|code)\s*\(\s*(\d{3})\s*\)\s*;?$/))) return { kind: 'set', says: `Sets the response status to ${st0[1]}${HTTP_STATUS[st0[1]] ? ` ${HTTP_STATUS[st0[1]]}` : ''}`, code };
  const httpFail = httpErrorOf(head);
  if (httpFail) return { ...httpFail, code };
  // A response sent back to the caller: "Returns user (201 Created)", not "Calls json".
  const sent = responseOf(head);
  if (sent) return { ...sent, code };
  // Common libraries read as what they do (an ORM, an HTTP client, a cache, tokens, payments): see libraries.mjs.
  const lib = libraryStep(head);
  if (lib) return { ...lib, code };
  // Middleware handing on: `next()` lets the request go on to the next step; `next(err)` passes an error on.
  let nx;
  const nk = nextKind();
  if (nk === 'pipeline' && (nx = head.match(/^(return\s+)?(?:await\s+)?next\s*\(\s*(.*?)\s*\)\s*;?$/))) {
    return nx[1] ? { kind: 'return', says: 'Returns the answer of the next handler in the pipeline', code, passes: true } : { kind: 'call', says: 'Runs the next handler in the pipeline', code };
  }
  if (nk === 'middleware' && (nx = head.match(/^(?:return\s+)?(?:await\s+)?next\s*\(\s*(.*?)\s*\)\s*;?$/))) {
    return nx[1] && !/^(undefined|null)$/.test(nx[1]) ? (/^['"]route['"]$/.test(nx[1]) ? { kind: 'return', says: 'Skips to the next route', code, passes: true } : { kind: 'fail', says: `Fails with ${/^new\s+(\w+)/.exec(nx[1])?.[1] ?? 'the error'}: passes it on`, error: /^new\s+(\w+)/.exec(nx[1])?.[1] ?? 'an error', code }) : { kind: 'return', says: 'Lets the request go on to the next step', code, passes: true };
  }
  // A redirect sends the person somewhere else: "Sends the person to the Google auth URL".
  const redirect = redirectOf(head);
  if (redirect) return { ...redirect, code };
  // Returns (Go/Rust error returns read as failures)
  if ((m = head.match(/^return\b\s*(.*)$/))) {
    const expr = stripTail(m[1]);
    if (!expr) return { kind: 'return', says: 'Stops here', code };
    // Kotlin `return run {`, `= coroutineScope {`, `= try {`: what comes back is what the block works out, not its name.
    if (LANG === 'kotlin' && /^(?:try|[a-z]\w*(?:\.\w+)*\s*(?:<[^<>]*>\s*)?(?:\([^{}]*\)\s*)?)\s*\{(?:\s*[\w, ]*->)?\s*$/.test(m[1])) return { kind: 'return', says: 'Returns a computed value', code, value: clip(m[1], 60) };
    const lastVal = expr.split(',').pop().trim();
    // Go `return nil, err` gives an error back; `return output, err` gives both back (err is often nil).
    const others = expr.split(',').slice(0, -1).map((x) => x.trim());
    const zero = others.every((x) => /^(?:nil|0|0\.0|""|false|None|\w+\{\}|\[\]\w+\{\}|-1)$/.test(x));
    if (/,/.test(expr) && zero && /^(?:err|error|e)$|^Err[A-Z]\w*$|^\w*Error$|^errors\.New\(|^fmt\.Errorf\(/.test(lastVal)) {
      const named = /^Err[A-Z]\w*$|^\w+Error$/.test(lastVal) ? `: ${lastVal}` : '';
      return { kind: 'fail', says: `Returns an error to the caller${named}`, code };
    }
    if (/^(Err|Error)\s*\(/.test(expr) || /\berrors\.New\(|fmt\.Errorf\(/.test(expr)) {
      const msg = firstText(expr);
      return { kind: 'fail', says: `Returns an error${msg ? `: "${msg}"` : ''}`, code };
    }
    // `return False, "Patient is allergic"` (Python, Ruby, Go, Lua, a tuple): a yes/no answer with its reason.
    const pair = /^\(?\s*(True|False|true|false)\s*,\s*("[^"\n]*"|'[^'\n]*')\s*\)?$/.exec(expr);
    if (pair) return { kind: 'return', says: `Returns ${/^t/i.test(pair[1]) ? 'yes' : 'no'}, with "${pair[2].slice(1, -1)}"`, code };
    // `return (@cache[:k] ||= {})` gives back what is stored there, set first when there is nothing yet.
    const memo = expr.replace(/^\((.*)\)$/, '$1').match(/^([@$]?[A-Za-z_][\w.@]*(?:\[[^\]]+\][\w.]*)*)\s*(\|\|=|\?\?=)\s*(.+)$/);
    if (memo && balancedText(memo[3])) { const v = sayValue(memo[3].trim()) ?? sayArithmetic(memo[3].trim()); return v ? { kind: 'return', says: `Returns ${targetWords(memo[1])}, first set to ${v} if it has no value yet`, code } : { kind: 'return', says: 'Returns a computed value', code, value: clip(expr, 60) }; }
    const terms = splitLogic(expr);
    // `return queue || []` gives back the queue (or a new list), not yes or no.
    if (terms && terms.terms.length > 1 && valueLogic(expr)) { const fb = fallbackWords(expr); return fb ? { kind: 'return', says: `Returns ${fb}`, code } : { kind: 'return', says: 'Returns a computed value', code, value: clip(expr, 60) }; }
    if (terms && terms.terms.length > 1) {
      // `return a && b`: every part is said, or the code is shown; never only the first part.
      const w = sayWhether(expr);
      return w ? { kind: 'return', says: `Returns ${w}`, code } : { kind: 'return', says: 'Returns a computed value', code, value: clip(expr, 60) };
    }
    const chain = sayChain(expr, text);
    if (chain) return { kind: 'return', says: `Returns ${chain}`, code };
    const py = sayPython(expr);
    if (py) return { kind: 'return', says: `Returns ${py}`, code };
    // (Python `{x for x in xs}` makes a set, `{k: v for …}` a dict: neither is an object with named parts.)
    if (LANG === 'python' && /^\(?\s*\{/.test(expr) && /\bfor\b/.test(expr.replace(/(["'])(?:\\.|(?!\1)[^\\])*\1/g, 'Q'))) return { kind: 'return', says: 'Returns a computed value', code, value: clip(expr, 60) };
    // (Kotlin, Swift, Java, C#, Rust: a `{ … }` given back is a function or a list, not an object with named parts.)
    if (/^(?:kotlin|swift|java|csharp|rust|go|c|cpp|php)$/.test(LANG) && /^\(?\s*\{/.test(expr)) return { kind: 'return', says: 'Returns a computed value', code, value: clip(expr, 60) };
    if (/^\(?\s*\{/.test(expr)) {
      // Name what is in it: { org, repos, avg: x } -> "Returns org, repos, and avg".
      const keys = objectKeys(expr);
      if (!keys) return { kind: 'return', says: 'Returns a computed value', code, value: clip(expr, 60) };
      return { kind: 'return', says: keys.length ? `Returns ${listWords(keys.map(words))}` : 'Returns an object', code, ...(keys.length ? { keys } : {}) };
    }
    if (/^\(?\s*</.test(expr)) return { kind: 'return', says: 'Returns what to show on screen', code };
    // (Arithmetic given back, "Returns balance minus amount": not Ruby's `/` (whole numbers round down), and not a
    // `+` in JavaScript or PHP, where a text on either side joins instead of adding.)
    const arith = (LANG === 'ruby' && /\//.test(expr)) || (/^(?:javascript|typescript|php)$/.test(LANG) && /\+/.test(expr)) ? null : sayArithmetic(expr);
    const v = sayValue(expr) || sayWhether(expr) || sayAverage(expr) || arith;
    // (Only when its parts are named: a count says less than the code.)
    const all = v ? null : builtFrom(expr, { named: true });
    const built = all === 'unsaid' ? null : all;
    return { kind: 'return', says: v ? `Returns ${v}` : built ? `Returns ${built}` : 'Returns a computed value', code, ...(v ? {} : { value: clip(expr, 60) }) };
  }
  // Loops
  // Counted loops: for i := 0; i < n; i++ (Go) and for (int i = 0; i < n; i++) (C-style): "Counts i from 0 while i is less than n".
  if ((m = head.match(/^for\b\s*\(?\s*(?:(?:var|let|const|int|long|size_t|auto|\$)\s*)?\$?(\w+)\s*:?=\s*([^;]+?)\s*;\s*([^;]*?)\s*;\s*[^)]*?\)?\s*\{?\s*$/))) {
    return { kind: 'loop', says: `Counts ${words(m[1])} from ${clip(m[2], 20)}${m[3] ? ` while ${sayCodeCondition(m[3])}` : ''}${innerNote}`, code };
  }
  // A C-style loop with no counter of its own: `for (; pos < limit; i++)` / `for (;;)`.
  if ((m = head.match(/^for\s*\(\s*[^;]*;\s*([^;]*?)\s*;[^)]*\)\s*\{?\s*$/))) return { kind: 'loop', says: m[1] ? `Repeats while ${sayCodeCondition(m[1])}${innerNote}` : `Repeats${innerNote}`, code };
  // Rust `for x in xs.iter() {` / `for (k, v) in map.iter()` / `for i in 0..n` / `for c in s.chars()`.
  if (LANG === 'rust' && (m = head.match(/^for\s+(\(\s*\w+\s*,\s*\w+\s*\)|\w+)\s+in\s+(.+?)\s*\{?\s*$/))) {
    const it = m[2].replace(/^&(?:mut\s+)?/, '');
    const pair = /^\(\s*(\w+)\s*,\s*(\w+)\s*\)$/.exec(m[1]);
    const who = pair ? `${words(pair[1])} and ${words(pair[2])}` : words(m[1]);
    let k;
    const r = !pair && rangeWords(it);
    if (r && m[1] !== '_') return { kind: 'loop', says: `Counts ${who} ${r.says}${innerNote}`, code };
    if ((k = it.match(/^([A-Za-z_][\w.]*?)(?:\.(?:iter|iter_mut|into_iter)\(\s*\))?$/)) && m[1] !== '_') return { kind: 'loop', says: `For each ${who} in ${possessiveWords(k[1])}${innerNote}`, code };
    if ((k = it.match(/^([A-Za-z_][\w.]*)\.(chars|lines|bytes|keys|values)\(\s*\)$/)) && m[1] !== '_') return { kind: 'loop', says: `For each ${who} in the ${{ __proto__: null, chars: 'characters', lines: 'lines', bytes: 'bytes', keys: 'keys', values: 'values' }[k[2]]} of ${possessiveWords(k[1])}${innerNote}`, code };
  }
  // Python counting loops: `for i in range(n)`, `range(a, b)`, `range(len(xs))`, and `for i, x in enumerate(xs)`.
  if (LANG === 'python' && (m = head.match(/^for\s+(\w+)\s+in\s+range\((.*)\)\s*:$/))) { const r = pythonRangeWords(m[1], m[2]); if (r) return { kind: 'loop', says: `${r}${innerNote}`, code }; }
  if (LANG === 'python' && (m = head.match(/^for\s+\(?\s*(\w+)\s*,\s*(\w+)\s*\)?\s+in\s+enumerate\(\s*([A-Za-z_][\w.]*)\s*\)\s*:$/)) && m[1] !== '_') {
    return { kind: 'loop', says: `For each ${words(m[2])} in ${possessiveWords(m[3])}, with its position ${words(m[1])} (from 0)${innerNote}`, code };
  }
  // Python `for x in <collection>:` where the collection is a call: what the call gives, never a cut-off "values(".
  if (LANG === 'python' && (m = head.match(/^for\s+(\w+)\s+in\s+(.+?)\s*:$/)) && !/^range\(|^enumerate\(/.test(m[2])) {
    const it = m[2];
    let w = null, k;
    if ((k = it.match(/^([A-Za-z_][\w.]*)\.(values|keys)\(\s*\)$/))) w = `the ${k[2]} of ${possessiveWords(k[1])}`;
    else if ((k = it.match(/^sorted\(\s*([A-Za-z_][\w.]*)\s*\)$/))) w = `${possessiveWords(k[1])}, sorted`;
    else if ((k = it.match(/^reversed\(\s*([A-Za-z_][\w.]*)\s*\)$/))) w = `${possessiveWords(k[1])}, in reverse order`;
    else if (/^[A-Za-z_]/.test(it) && /\)$/.test(it)) {
      // The outermost call: the last `name(` whose bracket closes at the very end (`text.lower().split()` is split).
      const last = [...it.matchAll(/([A-Za-z_]\w*)\(/g)].reverse().find((x) => closeOf(it, x.index + x[0].length - 1) === it.length - 1);
      if (last && !/^(?:zip|map|filter|iter|list|tuple|set)$/.test(last[1]) && (last.index === 0 || it[last.index - 1] === '.') && balancedText(it)) w = `the result of ${words(last[1])}`;
    }
    if (w) return { kind: 'loop', says: `For each ${words(m[1])} in ${w}${innerNote}`, code };
  }
  // Python names in groups: `for i, (a, b) in enumerate(pairs):`, `for (u, v), w in zip(roads, costs):`.
  if (LANG === 'python' && (m = head.match(/^for\s+([\w\s,()*]+?)\s+in\s+(.+?)\s*:$/)) && /\(/.test(m[1])) return { kind: 'loop', says: `For each ${m[1].match(/\w+/g).map(words).join(', ')} in ${words(stripTail(m[2]).split('.').pop().replace(/\(\)$/, ''))}${innerNote}`, code };
  // Kotlin ranges: `0..n` has n in it, `0..<n` and `0 until n` do not; others (downTo, step) are shown as code.
  if (LANG === 'kotlin' && (m = head.match(/^for\s*\(\s*(\w+)\s*(?::\s*\w+\s*)?in\s+(.+)\)\s*\{?$/)) && /\.\.|\b(?:until|downTo|step)\b/.test(m[2])) {
    const r = m[2].match(/^(-?\w+)\s*(\.\.<?|\buntil\b)\s*(-?\w+(?:\.\w+)*)$/);
    if (r && m[1] !== '_') return { kind: 'loop', says: r[2] === '..' ? `Counts ${words(m[1])} from ${r[1]} to ${/^-?\d+$/.test(r[3]) ? r[3] : possessiveWords(r[3])}${innerNote}` : `Counts ${words(m[1])} from ${r[1]} while ${words(m[1])} is less than ${/^-?\d+$/.test(r[3]) ? r[3] : possessiveWords(r[3])}${innerNote}`, code };
    return { kind: 'loop', says: `Repeats: ${asCodeWords(head.replace(/\s*\{$/, ''))}`, code };
  }
  // Pairs unpacked in a loop: for (const [key, value] of entries) / for key, value in items.items() / foreach ($a as $k => $v)
  if ((m = head.match(/^for\b\s*\(?\s*(?:(?:const|let|var|val)\s+)?&?[\[{(]?\s*([\w$]+)\s*,\s*([\w$]+)\s*[\]})]?\s+(?:of|in)\s+(.+?)\)?\s*(?:\{|:|do)?\s*$/))) {
    const src = stripTail(m[3]).replace(/\($/, '()').replace(/^Object\.entries\((.+)\)$/, '$1').replace(/\.(?:items|entries|enumerated)\(\)$/, '');
    return { kind: 'loop', says: `For each ${words(m[1])} and ${words(m[2])} in ${words(src.split('.').pop())}${innerNote}`, code };
  }
  if ((m = head.match(/^for\b\s*\(?\s*(?:const|let|var|val|final|auto|[\w<>\[\],? ]+?\s)?\s*\(?([\w$, _]+?)\)?\s+(?:of|in|:)\s+(.+?)\)?\s*(?:\{|:|do)?\s*$/))) {
    return { kind: 'loop', says: `For each ${words(m[1].split(',').pop().trim())} in ${words(stripTail(m[2]).split('.').pop().replace(/\(\)$/, ''))}${innerNote}`, code };
  }
  // Go 1.22 `for i := range 10` counts; it goes through no items. 1.23 `range s` with a function takes what s gives.
  if (LANG === 'go' && (m = head.match(/^for\s+(?:[\w, _]+\s*:?=\s*)?range\s+(.+?)\s*\{?$/))) {
    const over = stripTail(m[1]), given = contextPart('params')?.find((p) => p.name === over)?.type ?? '';
    const bare = !/^for\s+[\w, _]+\s*:?=/.test(head);
    if (bare && /^\d+$/.test(over)) return { kind: 'loop', says: `Repeats ${over} times${innerNote}`, code };
    if (bare && contextPart('numbers')?.has(over)) return { kind: 'loop', says: `Repeats ${words(over)} times${innerNote}`, code };
    if (bare || /^\d|[-+*/%()<>]/.test(over.replace(/^\[\][\w.*]+\{.*\}$/, '')) || contextPart('numbers')?.has(over) || /^func\b|^iter\.Seq/.test(given)) return { kind: 'loop', says: `Repeats: ${asCodeWords(head.replace(/\s*\{$/, ''))}`, code };
  }
  if ((m = head.match(/^for\s+[\w, _]+\s*:=\s*range\s+(.+?)\s*\{?$/))) return { kind: 'loop', says: `For each item in ${/^[A-Za-z_][\w.]*$/.test(stripTail(m[1])) ? targetWords(stripTail(m[1])) : words(stripTail(m[1]).split('.').pop())}${innerNote}`, code };
  if ((m = head.match(/^(?:await\s+)?foreach\s*\(\s*(?:var\s+|\w+\s+)?(\$?\w+)\s+in\s+(.+?)\)\s*\{?$/))) return { kind: 'loop', says: `For each ${words(m[1])} in ${words(m[2].split('.').pop())}${innerNote}`, code };
  if ((m = head.match(/^foreach\s*\(\s*(.+?)\s+as\s+(?:&?(\w+)\s*=>\s*)?&?(\w+)\s*\)\s*\{?$/))) return { kind: 'loop', says: `For each ${m[2] ? `${words(m[2])} and ` : ''}${words(m[3])} in ${words(m[1].split('.').pop())}${innerNote}`, code };
  // Ruby one-line blocks: `items.each { |e| e.save if e.dirty? }` is a loop whose step is the block's body.
  if ((m = head.match(/^([\w.@]+(?:\([^()]*\))?)\.each(?:_with_index)?\s*\{\s*\|([^|]*)\|\s*(.+?)\s*\}$/))) return { kind: 'loop', says: `For each ${m[2].split(',').map((x) => words(x.replace(/^[*&]+/, '').trim())).join(', ')} in ${words(m[1].replace(/\(.*$/, '').replace(/^@/, '').split('.').pop())}`, code, inline: m[3] };
  if ((m = head.match(/^@?([\w.]+(?:\([^()]*\))?)\.each(?:_with_index)?\s+do\s*\|(\w+)/))) return { kind: 'loop', says: `For each ${words(m[2])} in ${words(m[1].replace(/\(.*$/, '').split('.').pop())}${innerNote}`, code };
  if ((m = head.match(/^([\w.]+)\.(?:forEach|each|map|filter|for_each)\s*[({]/))) return { kind: 'loop', says: `For each item in ${words(m[1].split('.').pop())}${innerNote}`, code };
  // Go `for {` repeats until something inside leaves the loop (or the function).
  if (/^for\s*\{$/.test(head)) return { kind: 'loop', says: `Repeats until something inside leaves the loop${innerNote}`, code };
  if (LANG === 'rust' && /^loop\s*\{?\s*$/.test(head)) return { kind: 'loop', says: `Repeats until a step inside stops it${innerNote}`, code };
  // `while (a) { … }` and `while (a) b();` on one line: the condition is what is in its own brackets.
  if (/^while\s*\(/.test(head) && /^(?:javascript|typescript|java|csharp|php|kotlin)$/.test(LANG)) {
    const o = head.indexOf('('), c = closeOf(head, o), rest = c > 0 ? head.slice(c + 1).trim() : '';
    if (rest && rest !== '{') return { kind: 'loop', says: `Repeats while ${sayCodeCondition(head.slice(o + 1, c))}${innerNote}`, code: clip(head.slice(0, c + 1), 90), ...(/^[{;]/.test(rest) ? {} : { inline: rest }) };
  }
  // (Python: the whole condition, whose own brackets can be at either end: `while chunk := read():`.)
  if (LANG === 'python' && (m = head.match(/^while\b\s*(.+?)\s*:\s*$/)) && !balancedText(m[1].replace(/^\(|\)$/g, ''))) return { kind: 'loop', says: `Repeats while ${sayCodeCondition(m[1])}${innerNote}`, code };
  if ((m = head.match(/^(?:while|until|loop)\b\s*\(?(.*?)\)?\s*(?:\{|:|do)?\s*$/))) return { kind: 'loop', says: m[1] ? `Repeats while ${sayCodeCondition(m[1])}${innerNote}` : `Repeats${innerNote}`, code };
  // Branches
  // Go: `if err := open(); err != nil` -> "If open fails"; `if v, ok := m[k]; ok` -> "If k is in m".
  if ((m = head.match(/^(?:if|else\s+if)\s+(?:[\w]+\s*,\s*)?err\s*:?=\s*(.+?)(?:\.Error)?;\s*err\s*!=\s*nil\s*\{?\s*$/))) {
    const lib = sayLibraryCall(m[1]);
    const BASE = { __proto__: null, Finds: 'find', Saves: 'save', Sends: 'send', Removes: 'remove', Changes: 'change', Reads: 'read', Turns: 'turn', Makes: 'make', Checks: 'check', Keeps: 'keep', Creates: 'create', Adds: 'add', Counts: 'count', Writes: 'write', Starts: 'start' };
    if (lib && BASE[lib.says.split(' ')[0]]) return { kind: 'branch', says: `If it cannot ${BASE[lib.says.split(' ')[0]]} ${lib.says.split(' ').slice(1).join(' ')}${innerNote}`, code };
    const fn = (m[1].match(/^([\w.]+)\s*\(/) || [])[1];
    if (fn) return { kind: 'branch', says: `If ${lastWords(fn)} fails${innerNote}`, code };
  }
  if ((m = head.match(/^(?:if|else\s+if)\s+[^;{]*:=[^;{]*;\s*(.+?)\s*\{?\s*$/))) { const cond = sayCodeCondition(m[1]); return { kind: 'branch', says: `If ${cond}${innerNote}`, cond: m[1], code }; }
  // C/C++ `if (x) { y; }` on one line: the condition is what is inside the parentheses, not the block after it.
  if (C_FAMILY.has(LANG) && (m = head.match(/^(?:else\s+)?if\s*\(/))) {
    const close = closeOf(head, head.indexOf('('));
    if (close > 0 && /^\s*(?:\[\[[^\[\]]*\]\]\s*)?\{/.test(head.slice(close + 1))) { const cond = head.slice(head.indexOf('(') + 1, close); return { kind: 'branch', says: `If ${sayCodeCondition(cond)}${innerNote}`, cond, code }; }
  }
  // `if (x) { a(); }` on one line: the condition is what is in the brackets; the block is the step's children.
  if (/^(?:if|else\s+if)\s*\(/.test(head)) {
    const o = head.indexOf('('), c = closeOf(head, o);
    const after = c > 0 ? head.slice(c + 1).trim() : '';
    if (/^\{./.test(after)) { const cond = head.slice(o + 1, c); return { kind: 'branch', says: `If ${sayCodeCondition(cond)}${innerNote}`, cond, code }; }
  }
  if ((m = head.match(/^(?:if|elif|else\s+if|unless|when)\b\s*(.*?)\s*(?:\{|:|then)?\s*$/))) { const cond = sayCodeCondition(m[1]); return { kind: 'branch', says: `If ${/^unless\b/.test(head) ? 'not: ' : ''}${cond}${innerNote}`, cond: m[1].replace(/^\((.*)\)$/, '$1'), code, negate: /^unless\b/.test(head) }; }
  if (/^switch\s*(?:true\s*)?\{$/.test(head)) return { kind: 'branch', says: `Checks these cases in order${innerNote}`, code };
  // (`match = re.match(x)` / `select.x` use the word as a name: a statement word is never followed by = . , or ).)
  if ((m = head.match(/^(?:switch|match|case|select)\b(?!\s*(?:=(?!=)|\.|,|\)|\]|[-+*/%]=))\s*\(?(.*?)\)?\s*(?:\{|:)?\s*$/))) return { kind: 'branch', says: `Chooses by ${words(clip(m[1], 40)) || 'value'}${innerNote}`, code };
  if (/^(?:try|begin)\b/.test(head)) return { kind: 'try', says: `Tries the next steps and handles any error${innerNote}`, code };
  if ((m = head.match(/^assert\b\s*(.*?)\s*;?$/))) return { kind: 'check', says: `Checks that ${m[1] ? sayCodeCondition((LANG === 'java' ? m[1].replace(/\s+:\s+[^:?]*$/, (t) => (/\?/.test(m[1]) ? t : '')) : m[1]).replace(/,\s*["'].*$/, '')) : 'a condition holds'}`, code };
  if ((m = head.match(/^assert(?:_\w+|That|Equals|True|False|NotNull|Null)\b/))) return { kind: 'check', says: `Checks: ${clip(head, 60)}`, code };
  // Sinatra / Rack `halt`: the request stops here, with what follows sent back.
  if (/^halt\b/.test(head) && FN_CONTEXT?.language === 'ruby') return { kind: 'fail', says: `Fails with halt: the request stops here${/^halt\s*$/.test(head) ? '' : ', sending back what follows'}`, error: 'halt', code };
  // Kotlin `require(x) { "msg" }` / `requireNotNull(x)` / `check(x)`: stops with an error when it does not hold.
  if (FN_CONTEXT?.language === 'kotlin' && (m = head.match(/^(require|requireNotNull|check|checkNotNull)\s*\((.*)\)\s*(?:\{\s*(["'])(.*)\3\s*\})?\s*;?$/)) && balancedText(m[2])) {
    const cond = m[1].endsWith('NotNull') ? `${m[2].trim()} != null` : m[2].trim();
    const c = sayCodeCondition(cond);
    const err = m[1].startsWith('require') ? 'IllegalArgumentException' : 'IllegalStateException';
    return { kind: 'check', says: `Checks that ${c}; otherwise stops with ${err}${m[4] ? `: "${clip(m[4], 60)}"` : ''}`, code };
  }
  // Go tests: t.Fatal stops the test as failed; t.Error marks it failed and carries on.
  if ((m = head.match(/^t\.(Fatal|Fatalf|Error|Errorf|FailNow|Fail)\s*\(/))) {
    const msg = firstText(head);
    return /^Fa(?:tal|ilNow)/.test(m[1]) ? { kind: 'fail', says: `Fails the test${msg ? `: "${msg}"` : ''}`, error: 'the test fails', code, ...(msg ? { message: msg } : {}) } : { kind: 'call', says: `Marks the test as failed${msg ? `: "${msg}"` : ''}, and goes on`, code };
  }
  if ((m = head.match(/^(?:expect|t\.(?:Run)|require\.\w+|assert\.\w+)\b/))) return { kind: 'check', says: `Checks: ${clip(head, 60)}`, code };
  // (Several at once, `with open(a) as x, open(b) as y:`, is shown as code: the words name only one.)
  if (LANG === 'python' && (m = head.match(/^(?:async\s+)?with\s+(.+?):\s*$/)) && splitTopArgs(m[1].replace(/^\((.*)\)$/, '$1')).length > 1) return { kind: 'set', says: `Uses ${asCodeWords(m[1])}`, code };
  if ((m = head.match(/^(?:async\s+)?with\s+(.+?)\s+as\s+(.+?):\s*$/))) { const what = /^open\s*\(/.test(m[1]) ? 'a file' : words(clip(stripTail(m[1]).replace(/\(.*$/, ''), 40)); return { kind: 'set', says: `Opens ${what} as ${words(m[2].replace(/[()]/g, ''))}`, code }; }
  if ((m = head.match(/^(?:using|lock|synchronized)\s*\((.+?)\)/))) return { kind: 'set', says: `Uses ${clip(m[1], 50)}`, code };
  // Python `with self.lock:` (no `as`): the steps inside run while holding it. (It read "Calls with", and its steps
  // were dropped.)
  if ((m = head.match(/^(?:async\s+)?with\s+(.+?):\s*$/))) return { kind: 'set', says: `Uses ${clip(m[1], 50)}`, code };
  if (/^defer\b/.test(head)) return { kind: 'call', says: `At the end, ${clip(head.replace(/^defer\s+/, ''), 60)}`, code };
  if (/^super\b/.test(head)) return { kind: 'call', says: 'Runs the parent version', code };
  // yield: in C# (`yield return x`), Python, and JavaScript generators it hands back one more value; in Ruby, bare
  // `yield` runs the block the caller gave.
  let y;
  // (Java's `yield x` is the value of the switch it is in, not one of many values.)
  if (LANG === 'java' && /^yield\s/.test(head)) return { kind: 'other', says: clip(head, 70), code };
  if ((y = head.match(/^yield\s+return\s+(.+?);?$/)) || (y = head.match(/^yield\s+(?!break\b)(.+?);?$/)) && !/^\(|^\|/.test(y?.[1] ?? '')) {
    // (It hands back one value and goes on: it is not the function's ending.)
    return { kind: 'call', says: `Gives back, one at a time, ${payloadWords(y[1]) ?? 'a value'}`, code, yields: true };
  }
  if (/^yield\s+break\b/.test(head)) return { kind: 'return', says: 'Stops giving back values', code, yields: true };
  if (/^yield\b/.test(head)) return { kind: 'call', says: 'Hands control to the given block', code };
  if (((m = head.match(/^([A-Z]\w*)(?:::\w+)*\s*\{\s*$/)) || (m = head.match(/^([A-Z]\w*)\s*\{.*\}$/))) && !(closeOf(text, text.indexOf("{")) > 0 && text.slice(closeOf(text, text.indexOf("{")) + 1).trim())) return { kind: 'return', says: `Returns a new ${words(m[1])}`, code };
  if ((m = head.match(/^(?:[A-Z]\w*::)+([A-Z]\w*)$/))) return { kind: 'return', says: `Returns ${m[1]}`, code };
  if (/^vec!?\[/.test(head)) return { kind: 'return', says: 'Returns a list', code };
  // Rust: `loop {` repeats until a step inside stops it; a last `Ok(…)` / `Some(…)` is what the function gives back.
  if (LANG === 'rust' && /^loop\s*\{?\s*$/.test(head)) return { kind: 'loop', says: `Repeats until a step inside stops it${innerNote}`, code };
  if (LANG === 'rust' && /^(?:Ok|Some)\s*\(/.test(head) && closeOf(head, head.indexOf('(')) === head.length - 1) { const v = sayValue(head); if (v) return { kind: 'return', says: `Returns ${v}`, code }; }
  // A bare value as a statement is an implicit return (Ruby, Rust, Kotlin/Scala expression bodies).
  // Only where a last value is given back (Ruby, Rust, Kotlin, Scala, Elixir); in Python or JavaScript a bare
  // `self.content` only reads the value.
  if (FN_CONTEXT && !/^(?:ruby|rust|kotlin|scala|elixir)$/.test(FN_CONTEXT.language || '') && /^(?:self|this|[a-z_][\w]*)\.[\w.]+$/.test(head)) return { kind: 'call', says: `Reads ${targetWords(head)}`, code };
  if (/^(?:["'`].*["'`]|-?\d+(?:\.\d+)?|true|false|nil|null|None|self|[a-z_][\w.]*)$/.test(head) && !/^(?:else|end|break|next|redo|retry|pass)$/.test(head)) {
    const v = sayValue(head);
    return { kind: 'return', says: v ? `Returns ${v}` : 'Returns a value', code };
  }
  if ((m = head.match(/^(?:\+\+|--)?([@A-Za-z_$#][\w$#.]*)(\+\+|--)?;?$/)) && (/^(\+\+|--)/.test(head) || m[2])) return { kind: 'set', says: `${/\+\+/.test(head) ? 'Adds one to' : 'Subtracts one from'} ${targetWords(m[1].replace(/#/g, ''))}`, code };
  if ((m = head.match(/^(?:export\s+)?(?:abstract\s+)?(?:class|struct|interface|enum|record|object)\s+([A-Za-z_]\w*)/))) return { kind: 'set', says: `Defines ${words(m[1])}`, code };
  if ((m = head.match(/^(?:async\s+)?(?:function|def|fn|fun|func)\s+([A-Za-z_]\w*)/))) return { kind: 'set', says: `Defines a helper, ${words(m[1])}`, code };
  // Java/C# methods and local functions written inside a body: `public String translateName(Field f) {`,
  // `static bool IsBase64UrlChar(char c) =>`.
  if ((m = head.match(/^(?:(?:public|private|protected|internal|static|final|abstract|override|virtual|sealed|async|unsafe|synchronized|open)\s+)*([A-Za-z_][\w.]*(?:<[^()]*>)?(?:\[\])*\??)\s+([A-Za-z_]\w*)\s*\([^()]*\)\s*(?:throws\s+[\w., ]+)?\s*(=>.*|\{|\{[^]*\}|(?=$))\s*$/)) && (m[3] !== '' || /^[^\n]*\n\s*\{/.test(text)) && !/^(?:return|new|await|throw|yield|else|if|for|foreach|while|switch|catch|using|lock|case|when|function|def|fn|func|fun|class|do|try|go|defer|var|let|const|val|in|is|as|not|and|or)$/.test(m[1])) {
    return { kind: 'set', says: `Defines a helper, ${words(m[2])}`, code };
  }
  if ((m = head.match(/^(?:const|let|var|val)\s+([A-Za-z_$]\w*)\s*(?::\s*[^=]+)?=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$]\w*)\s*(?::\s*[^=]+)?=>/))) return { kind: 'set', says: `Defines a helper, ${words(m[1])}`, code };
  if ((m = head.match(/^(?:const|let|var|val)\s+([{[])\s*(.*?)\s*[}\]]\s*(?::\s*[^=]+)?=\s*(.+)$/))) {
    const names = m[2].split(',').map((x) => x.trim().split(/\s*[:=]\s*/)[0].replace(/^\.\.\./, '')).filter(Boolean).map(words);
    const value = stripTail(m[3]); const c = callee(value);
    const from = c ? callWords(c, value) : (sayValue(value) || words(value.split('.').pop()));
    return { kind: 'set', says: `Takes ${names.slice(0, 4).join(', ')}${names.length > 4 ? ', …' : ''} from ${from}`, code };
  }
  // n //= 10 and n %= 10 (in Python, % also fills in a text: only with a number after it).
  if ((m = head.match(/^([A-Za-z_]\w*)\s*(\/\/|%)=\s*(\d+|[A-Za-z_][\w.]*)$/)) && (m[2] === '%' ? /^\d/.test(m[3]) || !['python', 'ruby'].includes(LANG) : LANG === 'python')) {
    const by = /^\d/.test(m[3]) ? m[3] : possessiveWords(m[3]), target = words(m[1]);
    return { kind: 'set', says: m[2] === '%' ? `Sets ${target} to the remainder of ${target} divided by ${by}` : `Divides ${target} by ${by}, rounded down`, code };
  }
  if ((m = head.match(/^(?:var|const)\s*\($/))) return { kind: 'set', says: 'Declares some values', code };
  if ((m = head.match(/^(?:final\s+)?(?:int|long|double|float|boolean|bool|char|byte|short|string|String|decimal|[A-Z][\w.]*(?:<[^=;()]*>)?(?:\[\])*\??)\s+([a-z_]\w*(?:\s*,\s*[a-z_]\w*)*)\s*;$/))) return { kind: 'set', says: `Declares ${m[1].split(/\s*,\s*/).map(words).join(', ')}`, code };
  if ((m = head.match(/^var\s+([\w, ]+?)\s+[\w.*\[\]]+$/))) return { kind: 'set', says: `Declares ${m[1].split(/\s*,\s*/).map(words).join(', ')}`, code };
  // Typed declaration: Type name = value (Java, C#, C++); the value may continue on the next line.
  if ((m = head.match(/^(?:final\s+|static\s+|readonly\s+)*([A-Z][\w.]*(?:<[^=]*>)?(?:\[\])?|int|long|double|float|boolean|bool|char|byte|short|string|decimal|var|auto)\s+([a-zA-Z_$][\w$]*)\s*=(?!=)\s*(.*)$/))) {
    const value = stripTail(m[3]); const target = words(m[2]);
    const c = value ? callee(value) : null;
    const everyday = value ? sayPython(value) || sayCommon(value) : null;
    if (everyday) return { kind: 'set', says: `Sets ${target} to ${everyday}`, code };
    if (c && wholeValueCall(value)) {
      const known = sayCall(c, firstArgs(value));
      if (known) return { kind: 'call', says: `${known}, keeping the result as ${target}`, code, callee: c };
      // (C++: `Status s = FindTable(…)` calls FindTable; only `Foo f = Foo(…)` makes a new Foo.)
      if (/^new\s/.test(value) || (makesType(c) && (LANG !== 'cpp' || sameType(c, m[1])))) return { kind: 'set', says: `Creates a new ${c.split('.').pop()} as ${target}`, code };
      return { kind: 'set', says: `Works out ${target} from ${callWords(c, value)}`, code, callee: c };
    }
    const v = value ? sayValue(value) : null;
    return { kind: 'set', says: v ? `Sets ${target} to ${v}` : `Works out ${target}`, code };
  }
  // Assignment (not comparisons)
  if ((m = head.replace(/^(?:final\s+)?(?!return\b|throw\b|yield\b|await\b|new\b)[A-Z][\w.]*(?:<[^=;]*?>)?(?:\[\])*\??\s+(?=[a-z_]\w*\s*=[^=])/, '').match(/^(?:(?:const|let|var|val|final|auto|my|local)\s+)?(?:mut\s+)?([@A-Za-z_$#][\w$#.@]*(?:\[[^\]=]*\][\w$#.@]*)*(?:\s*,\s*[@A-Za-z_$#][\w$#.@]*)*)(?:\s*:\s*[\w<>\[\]?, .|]+)?\s*(:=|\+=|-=|\*=|\/=|\|\|=|\?\?=|\.=|%=|&&=|=)(?!=)\s*(.*)$/)) && !/^(?:if|for|while|return)\b/.test(head)) {
    // Go `_ = f()`: f runs, and what it gives back is not kept.
    if (LANG === 'go' && /^_(?:\s*,\s*_)*$/.test(m[1])) return callee(stripTail(m[3])) ? { ...classifyWords(stripTail(m[3])), code } : { kind: 'other', says: clip(head, 70), code };
    const target = m[1].split(/\s*,\s*/).filter((t) => t !== '_').map(targetWords).join(', ') || targetWords(m[1]);
    let value = stripTail(m[3]);
    // `a = b = x`: both names get x.
    let also = '';
    const chained = m[2] === '=' && value.match(/^([@$]?[A-Za-z_][\w$.]*)\s*=(?!=)\s*(.+)$/);
    if (chained) { also = ` (and as ${targetWords(chained[1])})`; value = chained[2]; }
    const valueWords = (v) => sayValue(v) ?? sayArithmetic(v);
    // A value with a fallback (`rel or url`, `options || null`, `a ?? b`): both parts, or the code.
    const fb = /[=!<>]=|\bnot\b|!(?!=)|\s[<>]\s|\bis\b/.test(value.replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, 'Q')) ? null : fallbackWords(value);
    if (fb === false) return { kind: 'other', says: clip(head, 70), code };
    if (fb && m[2] === '=' && !/\[/.test(m[1])) return { kind: 'set', says: `Sets ${target} to ${fb}${also}`, code };
    // A value stored under a key keeps the key: `headers[key] = v` -> "Stores v under key in headers", never
    // "Sets headers to ..." (that would say the whole container was replaced).
    // Go `xs = append(xs, v)`: v is added to the end of xs.
    const app = m[2] !== '+=' && value.match(/^append\(\s*([\w$.]+)\s*,\s*(.+)\)$/);
    if (app && app[1] === m[1].trim()) { const v = /,/.test(app[2].replace(/\([^()]*\)/g, '')) ? null : valueWords(app[2].trim()); return { kind: 'set', says: `Adds ${v ?? 'to the end of'}${v ? ' to the end of' : ''} ${target}`, code }; }
    if (/\[\s*\]$/.test(m[1]) && m[2] === '=') { const v = valueWords(value); return { kind: 'set', says: `Adds ${v ?? 'a value'} to the end of ${targetWords(m[1].replace(/\[\s*\]$/, ''))}`, code }; }
    const keyedAt = m[1].indexOf('[');
    if (keyedAt > 0 && /\]$/.test(m[1]) && !/,/.test(m[1])) {
      const container = targetWords(m[1].slice(0, keyedAt));
      const keys = [...m[1].slice(keyedAt).matchAll(/\[\s*([^\]]*?)\s*\]/g)].map((k) => k[1]);
      const keyWords = (k) => (/^\$\d/.test(k) ? `\`${k}\`` : /^["'`].*["'`]$/.test(k) ? `"${k.slice(1, -1)}"` : /^:\w+$/.test(k) && FN_CONTEXT?.language === 'ruby' ? `"${k.slice(1)}"` : /^[\w$.]+$/.test(k) ? possessiveWords(k) : `\`${k}\``);
      const v = value ? valueWords(value) : null;
      const what = v ?? 'a value';
      const where = keys.length === 1 ? `under ${keyWords(keys[0])} in ${container}` : `at ${keys.map(keyWords).join(', then ')} in ${container}`;
      if (m[2] === '=') return { kind: 'set', says: / if .*, otherwise /.test(what) ? `Stores ${where}${also}: ${what}` : `Stores ${what} ${where}${also}`, code };
      if (m[2] === '||=' || m[2] === '??=') return { kind: 'set', says: `Stores ${what} ${where}, if nothing is there yet`, code };
      if (m[2] === '+=' || m[2] === '.=') return { kind: 'set', says: `Adds ${what} to what is stored ${where}`, code };
      return { kind: 'other', says: clip(head, 70), code };
    }
    if (m[2] === '*=' || m[2] === '/=') { const v = valueWords(value) ?? null; return v ? { kind: 'set', says: `${m[2] === '*=' ? 'Multiplies' : 'Divides'} ${target} by ${v}`, code } : { kind: 'other', says: clip(head, 70), code }; }
    // (JavaScript `||=` also replaces 0, "" and false, so "no value yet" is said only of `??=` there.)
    if (m[2] === '||=' && (LANG === 'javascript' || LANG === 'typescript')) { const v = valueWords(value); return v ? { kind: 'set', says: `Sets ${target} to ${v}, if it is empty, zero, false, or has no value yet`, code } : { kind: 'other', says: clip(head, 70), code }; }
    if (m[2] === '||=' || m[2] === '??=') { const v = valueWords(value); return { kind: 'set', says: v ? `Sets ${target} to ${v}, if it has no value yet` : `Sets ${target}, if it has no value yet`, code }; }
    if (m[2] === '.=') { const v = valueWords(value); return { kind: 'set', says: v ? `Adds ${v} to the end of ${target}` : `Adds to the end of ${target}`, code }; }
    if (m[2] === '%=' || m[2] === '&&=') return { kind: 'other', says: clip(head, 70), code };
    // A yes/no value: `ok = proxy and scheme != "https"` -> "Works out ok: whether proxy and scheme is not https".
    if (m[2] === '=' && fb == null && !/^(?:if|unless|match|when|case)\b/.test(value) && !/[\w$\])>]\s*\(|\?|\bnew\s/.test(value.replace(/^\(|\)$/g, '')) && !valueLogic(value) && /(&&|\|\||\band\b|\bor\b|[!=]==?|(?<![-=])[<>]=?)/.test(topLevel(value.replace(/^\((.*)\)$/, '$1')).replace(/->|=>/g, '.')) && !/=>/.test(value) && !((C_FAMILY.has(LANG) || LANG === 'swift') && /<<|>>/.test(stripQuotedText(value)))) return { kind: 'set', says: `Works out ${target}: whether ${sayCodeCondition(value)}`, code };
    // self.max_books = max_books: the Thing keeps what it was given.
    if (m[2] === '=' && /^[A-Za-z_]\w*$/.test(value) && m[1].split('.').pop() === value && /^(self|this)\./.test(m[1])) {
      // Only an input is "given": a value made in this function is kept, not given (C, C++, Swift check the inputs).
      const given = !(C_FAMILY.has(LANG) || LANG === 'swift') || !contextPart('params') || FN_CONTEXT.params.some((p) => p.name === value);
      return { kind: 'set', says: given ? `Keeps the ${words(value)} it is given` : `Keeps ${words(value)} as its own ${words(value)}`, code };
    }
    // `bytesSent += chunk.length` adds to a running total: never "Sets bytes sent to …".
    if ((m[2] === '+=' || m[2] === '-=') && value) { const v = /^[A-Za-z_][\w.]*$/.test(value) ? value.split('.').filter((p) => !/^(self|this)$/.test(p)).slice(-2).map(words).join(' ') : valueWords(value) ?? sayCommon(value) ?? addedKind(value); const add = m[2] === '+='; return { kind: 'set', says: v ? `${add ? 'Adds' : 'Subtracts'} ${v} ${add ? 'to' : 'from'} ${target}` : `${add ? 'Adds to' : 'Subtracts from'} ${target}`, code }; }
    const chain = value ? (sayPython(value) || sayChain(value, text)) : null;
    if (chain) return { kind: 'set', says: `Works out ${target}: ${chain}`, code };
    const common = value ? sayCommon(m[3].trim().replace(/;$/, '')) || sayCommon(value) : null;
    if (common && (m[2] === '+=' || m[2] === '-=') && (C_FAMILY.has(LANG) || LANG === 'swift')) return { kind: 'set', says: `${m[2] === '+=' ? 'Adds' : 'Subtracts'} ${common} ${m[2] === '+=' ? 'to' : 'from'} ${target}`, code };
    if (common) return { kind: 'set', says: `Sets ${target} to ${common}`, code };
    const c = callee(value);
    if (c && wholeValueCall(value)) {
      const known = sayCall(c, firstArgs(value));
      if (known) return { kind: 'call', says: `${known}, keeping the result as ${target}`, code, callee: c };
      if (/^new\s/.test(value) || (makesType(c) && (LANG !== 'cpp' || sameType(c, declType)))) return { kind: 'set', says: `Creates a new ${c.split('.').pop()} as ${target}`, code };
      return { kind: 'set', says: `Works out ${target} from ${callWords(c, value)}`, code, callee: c };
    }
    // (`x = yield` waits for a value that is sent in.)
    if (value === 'yield') return { kind: 'other', says: clip(head, 70), code };
    // JavaScript `a = b, c = d;` is two assignments: the words would drop the second.
    if (/^(?:javascript|typescript|java|csharp|c|cpp|php)$/.test(LANG) && splitTopArgs(value).length > 1 && /=/.test(splitTopArgs(value).slice(1).join(' '))) return { kind: 'other', says: clip(head, 70), code };
    if (!value) return { kind: 'set', says: `Works out ${target}`, code };
    if (m[2] === '+=' || m[2] === '-=') { const what = /^[\w.]+$/.test(value) ? `${value.split('.').filter((p) => !/^(self|this)$/.test(p)).slice(-2).map(words).join(' ')} ` : /^-?\d+(\.\d+)?$/.test(value) ? `${value} ` : ''; return { kind: 'set', says: what ? `${m[2] === '+=' ? 'Adds' : 'Subtracts'} ${what}${m[2] === '+=' ? 'to' : 'from'} ${target}` : `${m[2] === '+=' ? 'Adds to' : 'Subtracts from'} ${target}`, code }; }
    const v = sayValue(value) ?? sayArithmetic(value);
    const built = v || m[2] !== '=' ? null : builtFrom(value);
    // (Parts that can't be named: the code says more than "Works out x".)
    if (built === 'unsaid') return { kind: 'other', says: clip(head, 70), code };
    return { kind: 'set', says: v ? `Sets ${target} to ${v}` : built ? `Works out ${target}: ${built}` : `Works out ${target}`, code };
  }
  // Calls
  if ((m = head.match(/^([\w$.]+)\.(?:set|Set|put|setdefault|Add)\(\s*["'`]([\w.\-: ]{1,40})["'`]\s*,/))) return { kind: 'call', says: `Sets "${m[2]}" on ${lastSeg(m[1])}`, code, callee: `${m[1]}.set` };
  if ((m = head.match(/^([\w$.]+)\.(?:remove|Remove|discard|delete|pop)\(\s*([\w$]+)\s*\)/)) && !/^(?:db|session|repo|conn|cursor)\b/.test(m[1])) {
    const owner = m[1].split('.').filter((p) => !/^(self|this)$/.test(p));
    const where = owner.length > 1 ? `${words(owner[owner.length - 2])}'s ${words(owner[owner.length - 1])}` : words(owner[0] || m[1]);
    // Python `pop(i)` takes out what is at a position or a key (`items.pop(0)` is not the value 0); Java's and Kotlin's
    // `remove(0)` with a number is a position too, and with a name it can be either.
    const pop = /\.pop\(/.test(head);
    if (pop || (/^\d+$/.test(m[2]) && /\.(?:remove|Remove)\(/.test(head) && LANG !== 'python')) return { kind: 'call', says: `Removes the item at ${words(m[2])} from ${where}`, code, callee: m[1] };
    if (/^(?:java|kotlin)$/.test(LANG) && /\.remove\(/.test(head)) return { kind: 'call', says: `Calls remove`, code, callee: `${m[1]}.remove` };
    return { kind: 'call', says: `Removes ${words(m[2])} from ${where}`, code, callee: m[1] };
  }
  if ((m = head.match(/^([\w$.]+)\.(?:append|push|add|Add|insert|appendleft|extend)\(\s*([\w$.]*)\s*\)?/)) && !/^(?:db|session|repo|conn|cursor)\b/.test(m[1])) {
    // "student.books.append(book)" -> "Adds book to student's books"
    const owner = m[1].split('.').filter((p) => !/^(self|this)$/.test(p));
    const where = owner.length > 1 ? `${words(owner[owner.length - 2])}'s ${words(owner[owner.length - 1])}` : words(owner[0] || m[1]);
    const added = /^new\s+([A-Z]\w*)/.exec(head.slice(head.indexOf('(') + 1))?.[1];
    // The arguments may run over several lines (`out.push({\n  kind: …,\n})`): read them from the whole statement.
    const whole = closeOf(head, head.indexOf('(')) > head.indexOf('(') ? head : text.replace(/\s+/g, ' ');
    const open0 = whole.indexOf('('), close0 = closeOf(whole, open0);
    const argText = close0 > open0 ? whole.slice(open0 + 1, close0) : '';
    const args = argText.trim() ? splitTopArgs(argText) : [];
    // What is added, in words: an entry and its fields, a text, a value's field, the result of a call, or a name.
    const addedWhat = (a) => {
      const t = String(a).trim();
      if (/^\{[\s\S]*\}$/.test(t)) {
        // (Its fields are listed only when the statement is short enough for the faithfulness check to see them all.)
        if (text.split('\n').length > 7) return 'an entry';
        const parts = splitTopArgs(t.slice(1, -1));
        const keys = parts.map((p) => (/^\.\.\./.test(p) ? null : (p.match(/^\s*['"]?([A-Za-z_$][\w$]*)['"]?\s*(?::|$|\()/) || [])[1])).filter(Boolean);
        if (!parts.length) return 'an empty entry';
        if (!keys.length) return null;
        return `an entry (${keys.slice(0, 4).map(words).join(', ')}${keys.length > 4 || keys.length < parts.length ? ', …' : ''})`;
      }
      if (/^(?:''|""|``)$/.test(t)) return '""';
      if (t.startsWith('`')) { const q = templateWithValues(t, 60); return q != null ? `"${q}"` : null; }
      if (/^["']/.test(t)) { const q = wholeText(t) ? wholeWords(firstText(t, 60)) : null; return q ? `"${q}"` : null; }
      if (/^new\s+[A-Z]\w*/.test(t)) return `a new ${t.match(/^new\s+([A-Z]\w*)/)[1]}`;
      if (/^[A-Za-z_$][\w$]*$/.test(t)) return words(t);
      if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/.test(t)) return possessiveWords(t);
      const c = callee(t);
      if (c && closeOf(t, t.indexOf('(')) === t.length - 1) return `the result of ${callWords(c, t)}`;
      return null;
    };
    // (Only `push`/`unshift` add every argument: `list.add(index, element)` and `insert(i, x)` put one value at a place.)
    if (args.length > 1 && !/\.(?:push|unshift)\(/.test(whole)) return { kind: 'call', says: `Adds to ${where}`, code, callee: m[1] };
    if (args.length > 1) {
      const ws = args.map(addedWhat);
      const said = ws.every(Boolean) && args.length <= 3 ? `${ws.slice(0, -1).join(', ')} and ${ws[ws.length - 1]}` : null;
      return { kind: 'call', says: said ? `Adds ${said} to ${where}` : `Adds several values to ${where}`, code, callee: m[1] };
    }
    const one = args.length === 1 ? addedWhat(args[0]) : null;
    // What can't be said in words is still named by its kind, never left out: texts joined together, the values of
    // another list (`push(...xs)`, `extend(…)`), or one value that is worked out.
    const unsaid = (a) => {
      const t = String(a ?? '').trim();
      if (!t) return null;
      // (It may add none, one, or many.)
      if (/^(?:\.\.\.|\*)/.test(t) || (/\.extend\(/.test(whole) && !/^[bfru]{0,2}["']/i.test(t))) return 'the values of a list';
      return joinedTexts(t) || /^[bru]{1,2}(?:"[^"]*"|'[^']*')$/i.test(t) ? 'a text' : 'a value';
    };
    const what = added ? `a new ${words(added)}` : one ?? (args.length === 1 ? unsaid(args[0]) : null);
    return { kind: 'call', says: what ? `Adds ${what} to ${where}` : `Adds to ${where}`, code, callee: m[1] };
  }
  const c = callee(head);
  if (c) {
    const known = sayCall(c, firstArgs(head));
    if (known) return { kind: 'call', says: known, code, callee: c };
    // One argument that can be named says what the call is given, so two calls to the same function differ:
    // `cmd.addCommand(rulesCommand())` -> "Calls add command (with the result of rules command)".
    const o = head.indexOf('('), cl = o >= 0 ? closeOf(head, o) : -1;
    const only = cl > o && /^\s*;?\s*$/.test(head.slice(cl + 1)) ? splitTopArgs(head.slice(o + 1, cl)) : [];
    if ((LANG === 'typescript' || LANG === 'javascript' || LANG === 'python') && only.length === 1 && !/^\s*(?:async\s*)?(?:\(|function\b|[A-Za-z_$][\w$]*\s*=>)/.test(only[0]) && !/^(?:exec|eval|compile|__import__|execfile|Function|setTimeout|setInterval)$/.test(c)) {
      const t = only[0].trim();
      // (`"x" + a`, `"x".repeat(3)`, `"x" % a` are not the text "x": only a text that is the whole argument is named.)
      const w = t.startsWith('`') ? (templateWithValues(t, 60) ? `"${templateWithValues(t, 60)}"` : null)
        : /^["']/.test(t) ? (wholeText(t) && wholeWords(firstText(t, 60)) ? `"${wholeWords(firstText(t, 60))}"` : null)
        : /^[A-Za-z_$][\w$]*$/.test(t) ? words(t)
        : /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/.test(t) ? possessiveWords(t)
        : callee(t) && closeOf(t, t.indexOf('(')) === t.length - 1 && !/^new\s/.test(t) ? `the result of ${callWords(callee(t), t)}` : null;
      if (w && !ENDS_ON_PREPOSITION.test(callWords(c, head))) return { kind: 'call', says: `Calls ${callWords(c, head)} (with ${w})`, code, callee: c };
    }
    return { kind: 'call', says: `Calls ${callWords(c, head)}`, code, callee: c };
  }
  if ((m = head.match(/^([a-z_][\w.]*[?!]?)\s+(?![=<>!+\-*/%]|and\b|or\b|if\b|unless\b)(.+)$/)) && !/^(?:if|for|while|return|else|elsif|when|case|def|class|module|end|not|const|let|var|val|new|await|typeof|delete|void|in|of|throw|import|export|from|as|is)$/.test(m[1])) {
    if (/^assert/.test(m[1])) return { kind: 'check', says: `Checks: ${clip(head, 60)}`, code };
    const known = sayCall(m[1], m[2]);
    const named = /^[:'"]([\w ]+)['"]?/.exec(m[2].trim())?.[1];
    return { kind: 'call', says: known || (named ? `Calls ${lastWords(m[1])}: ${words(named)}` : `Calls ${lastWords(m[1])}`), code, callee: m[1] };
  }
  return { kind: 'other', says: clip(head, 70), code };
}

/** Steps for a function body. `statements` are top-level [{ text, line, inner? }]. */
const spanOf = (s) => ({ startLine: s.line, endLine: s.endLine ?? s.line, ...(s.start != null && s.end != null ? { start: s.start, end: s.end } : {}) });

const BARE_CALL = /^[a-z_][\w.]*[?!]?$/;
const bracketsClosed = (x) => { let d = 0; for (const ch of x) { if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d--; } return d === 0; };
const balanced = (x) => { let d = 0; for (const ch of x) { if (ch === '(') d++; else if (ch === ')' && --d < 0) return false; } return d === 0; };
function asCall(list, i) {
  const st = list[i];
  if (st?.kind === 'return' && BARE_CALL.test(st.code || '') && !/^(?:self|nil|true|false|null|none)$/i.test(st.code)) {
    list[i] = { ...st, kind: 'call', says: `Calls ${lastWords(st.code)}`, callee: st.code };
  }
}

const CLAUSE = /^(?:elif\b|elsif\b|else\s+if\b|else\b|except\b|catch\b|rescue\b|finally\b|ensure\b)/;

/**
 * A catch clause as a tree: which errors it handles and the name it gives the error. `catch (e)`, `catch (IOException
 * | TimeoutException e)`, `except (A, B) as e`, `rescue Foo, Bar => e`. Anything else is kept as code.
 */
function catchExpr(head) {
  const h = String(head).trim().replace(/\s*[:{]\s*$/, '').replace(/\s+/g, ' ');
  const m = h.match(/^(?:catch|except|rescue)\b\s*(.*)$/);
  if (!m) return codeExpr(h);
  let rest = m[1].trim();
  if (rest.startsWith('(') && closeOf(rest, 0) === rest.length - 1) rest = rest.slice(1, -1).trim();
  if (!rest) return { kind: 'catch', errors: [] };
  let as = null;
  const named = rest.match(/^(.*?)\s*(?:\bas\b|=>)\s*([A-Za-z_$][\w$]*)$/);
  if (named) { rest = named[1].replace(/^\(\s*|\s*\)$/g, ''); as = named[2]; }
  else {
    const typed = rest.match(/^([\w.$:\\]+(?:\s*\|\s*[\w.$:\\]+)*)\s+([a-z_$][\w$]*)$/);
    if (typed) { rest = typed[1]; as = typed[2]; }
    else if (/^[a-z_$][\w$]*$/.test(rest)) return { kind: 'catch', errors: [], as: rest };
  }
  const errors = rest ? rest.split(/\s*[,|]\s*/) : [];
  if (!errors.every((x) => /^[\w.$:\\]+$/.test(x))) return codeExpr(h);
  return { kind: 'catch', errors, ...(as ? { as } : {}) };
}

/** Turn a clause (else, elif, except, catch, finally) into what it means for the step it belongs to. */
function attachClause(step, clause) {
  const kw = clause.kind;
  const kids = stepsFrom(clause.children || []).steps;
  // Chains: the next clause belongs to the innermost else-if.
  let target = step;
  while (target.otherwise?.length === 1 && target.otherwise[0].elseIf) target = target.otherwise[0];
  if (kw === 'elif') {
    const head = clause.head.replace(/^(?:elif|elsif|else\s+if)\b/, 'if');
    const branch = { ...classifyStatement(head), line: clause.line, span: { startLine: clause.line, endLine: clause.endLine ?? clause.line }, elseIf: true };
    if (kids.length) branch.children = kids;
    target.otherwise = [branch];
  } else if (kw === 'else') {
    target.otherwise = kids;
    target.otherwiseLine = clause.line;
  } else if (kw === 'catch') {
    // C++ `catch (const std::runtime_error& e)` and Swift `catch let e as DecodingError` / `catch is X` name the error
    // type in their own way; C++ `catch (...)` catches anything.
    let native = null, nm;
    if (C_FAMILY.has(LANG) && (nm = clause.head.match(/^catch\s*\(\s*(?:const\s+)?(?:\w+::)*(\w+)(?:<[^>]*>)?\s*[&*]*\s*\w*\s*\)/))) native = /^[a-z]/.test(nm[1]) ? words(nm[1]) : nm[1];
    if (LANG === 'swift' && (nm = clause.head.match(/^catch\s+(?:(?:let|var)\s+\w+\s+as\s+|is\s+)([\w.]+)/))) native = nm[1].split('.').pop();
    if (LANG === 'swift' && (nm = clause.head.match(/^catch\s+([A-Z]\w*)\.(\w+)/))) native = `${nm[1]} (${words(nm[2])})`;
    // C# `catch (X e) when (test)` and Swift `catch let e as X where test` handle the error only when the test holds.
    const brace = blockBrace(clause.head), catchHead = (brace < 0 ? clause.head : clause.head.slice(0, brace)).trim();
    const filter = LANG === 'csharp' ? catchHead.match(/^(catch\b\s*(?:\([^()]*\))?)\s*when\s*\(([^]*)\)\s*$/) : LANG === 'swift' ? catchHead.match(/^(catch\b.+?)\s+where\s+([^]+)$/) : null;
    if (filter) {
      const type = filter[1].match(/(?:\(\s*|\bas\s+|\bis\s+)([A-Z][\w.]*)/)?.[1];
      (step.handlers ||= []).push({ says: `If ${type ? `${type.split('.').pop()} goes wrong and ` : 'something goes wrong and '}${asCodeWords(filter[2])}`, line: clause.line, steps: kids, expr: codeExpr(catchHead) });
      return;
    }
    // Python `except* E` handles the E errors in a group; `except socket.error` names its error in lowercase.
    if (LANG === 'python' && (nm = clause.head.match(/^except\s*(\*?)\s*\(?\s*([A-Za-z_][\w.]*(?:\s*,\s*[A-Za-z_][\w.]*)*)\s*,?\s*\)?(?:\s+as\s+\w+)?$/)) && (nm[1] || (!/,/.test(nm[2]) && /^[a-z_]/.test(nm[2].split('.').pop())))) native = nm[2].split(/\s*,\s*/).map((x) => (/\.[a-z]\w*$/.test(x) ? x : x.split('.').pop())).join(' or ');
    if (native) { (step.handlers ||= []).push({ says: `If ${native} goes wrong`, line: clause.line, steps: kids }); return; }
    const what = (clause.head.replace(/\\/g, '.').replace(/\(\s*\./, '(').match(/^(?:except|catch|rescue)\s*\(?\s*(?:[\w.]+\s+)?\(?\.?([A-Z][\w.:]*(?:\s*[,|]\s*\.?[A-Z][\w.:]*)*)/) || [])[1]?.replace(/::/g, '.');
    (step.handlers ||= []).push({ says: what ? `If ${what.split(/\s*[,|]\s*/).map((x) => x.split('.').pop()).join(' or ')} goes wrong` : 'If anything goes wrong', line: clause.line, steps: kids, expr: catchExpr(clause.head) });
  } else if (kw === 'finally') {
    // Code that always runs at the end is never the value given back.
    for (let i = 0; i < kids.length; i++) asCall(kids, i);
    step.always = { line: clause.line, steps: kids };
  }
}

// ── Functions inside functions, values chosen by if / match / when, Go select ──────────────────────────────────

/** "a", "a or b", "a, b or c", "a, b, c or 2 other values" — names a reader can follow. */
function orList(names) {
  const n = [...new Set(names)];
  if (n.length <= 3) return n.length > 1 ? `${n.slice(0, -1).join(', ')} or ${n[n.length - 1]}` : n[0] || '';
  return `${n.slice(0, 3).join(', ')} or ${n.length - 3} other value${n.length - 3 === 1 ? '' : 's'}`;
}
/** The watched values after a hook's function: ", [a, b])" -> ['a', 'b']; ")" -> null (none); anything else -> 'unknown'. */
function depsOf(after) {
  const a = String(after || '');
  if (/^\s*\)/.test(a)) return null;
  const m = a.match(/^\s*,\s*\[([^\]]*)\]/);
  if (!m) return 'unknown';
  return m[1].split(',').map((x) => x.trim().replace(/\?\./g, '.').replace(/\(\)$/, '')).filter(Boolean).map((x) => words(x.split('.').pop()));
}
const changesWords = (deps) => `${orList(deps)} ${deps.length > 3 ? 'change' : 'changes'}`;
function effectSays(deps) {
  if (deps === null) return 'Every time this is drawn on screen';
  if (deps === 'unknown') return 'When this first shows on screen, and whenever what it watches changes';
  if (!deps.length) return 'When this first shows on screen';
  return `When this first shows on screen, and whenever ${changesWords(deps)}`;
}
const HOOK = /^(?:(?:const|let|var)\s+([\w$]+)(?:\s*:[^=]+?)?\s*=\s*)?(?:React\.)?(use[A-Z]\w*)\s*(?:<[^(]*?>)?\(/;
const TRAILING_LAMBDA = /^(?:(?:val|var)\s+[\w$]+(?:\s*:[^=]+)?\s*=\s*)?([a-z_$][\w$]*(?:\??\.[\w$]+)*)\s*(\([^{}]*\))?\s*\{\s*(?:\(?[\w$, ]+\)?\s*->)?\s*$/;
const RUBY_DO = /^(?:[@$]?[\w]+\s*=\s*)?([a-z_][\w.?!]*)(?:\(.*\)|\s+[^|]*?)?\s+do\s*(?:\|[^|]*\|)?\s*$/;
const NOT_A_CALL = /^(?:if|else|for|while|when|return|object|init|companion|class|interface|fun|try|catch|finally|do|loop|unsafe|match|switch|select|synchronized|lock|using|get|set)$/;

/** A promise's callback: `load(x).then((r) => {` -> "When load is done"; `.catch(` -> "If load goes wrong". */
function thenSays(text) {
  const m = String(text).match(/^(?:await\s+)?([^{};\n]*?)\.(then|catch)\(\s*(?:async\s+)?(?:function\b|\(|[\w$]+\s*=>)/);
  if (!m) return null;
  const recvText = m[1].trim().replace(/^\(\s*([\w$.]+)\s+as\s+[^()]*\)$/, '$1');
  const recv = recvText.match(/^([\w$.]+)\(.*\)$/s) || recvText.match(/^([\w$.]+)$/);
  const what = recv ? lastWords(recv[1]) : 'that';
  return m[2] === 'then' ? `When ${what} is done` : `If ${what} goes wrong`;
}

/** A function inside a function, read with its own steps. Null when the statement is not one. */
function nestedStep(s, base) {
  const text = String(s.text || '').trim();
  const head = text.split('\n')[0].trim();
  const kids = () => stepsFrom(s.children || []).steps;
  const own = (step, children) => (children.length ? { ...step, children, nested: true } : step);
  let m;
  // React hooks: what the function is for, and when it runs.
  if (s.fn && s.fn.depth === 1 && (m = text.match(HOOK))) {
    const [, name, hook] = m;
    const deps = depsOf(s.fn.after);
    if (/^use\w*Effect$/.test(hook)) {
      for (const c of s.children || []) if (c.fn && /^return\b/.test(c.text.trim())) c.cleanup = deps && deps !== 'unknown' && !deps.length ? 'When this is taken off the screen, cleans up' : 'Cleans up before it runs again, and when this is taken off the screen';
      return own({ kind: 'call', says: effectSays(deps), code: base.code, callee: hook }, kids());
    }
    if (hook === 'useMemo' && name) {
      let children = kids();
      if (s.fn.expr && children.length === 1) { const v = classifyStatement(`return ${s.children[0].text}`); children = [{ ...children[0], kind: v.kind, says: v.says }]; }
      const says = deps === null ? `Works out ${words(name)}` : Array.isArray(deps) && !deps.length ? `Works out ${words(name)} once and remembers it` : Array.isArray(deps) ? `Works out ${words(name)} and remembers it until ${changesWords(deps)}` : `Works out ${words(name)} and remembers it until what it watches changes`;
      return own({ kind: 'set', says, code: base.code, callee: hook }, children);
    }
    if (/^use\w*Callback$/.test(hook) && name) return own({ kind: 'set', says: `Defines how ${words(name)} works`, code: base.code, callee: hook }, kids());
  }
  // The function an effect gives back is what cleans up after it.
  if (s.cleanup) return own({ kind: 'call', says: s.cleanup, code: base.code }, kids());
  if (s.fn && !s.fn.expr) {
    if (s.fn.depth === 0 && /^go\s+func\b/.test(head)) return own({ kind: 'call', says: 'Starts these steps running alongside, without waiting for them', code: base.code }, kids());
    if (s.fn.depth === 0 && /^defer\s+func\b/.test(head)) return own({ kind: 'call', says: 'At the end, runs these steps', code: base.code }, kids());
    if (/^return\b/.test(head) || base.kind === 'return' || base.kind === 'other' || base.kind === 'branch' || base.kind === 'fail') return null;
    if (base.kind === 'loop') return null; // forEach and friends already read their body as a loop
    let said = base.says;
    if (base.kind !== 'call') { /* a value worked out with a function's help keeps its own wording */ }
    else if ((m = text.match(/^(?:window\.|globalThis\.)?(setTimeout|setInterval)\(/))) {
      const ms = (s.fn.after.match(/^\s*,\s*(\d+)\s*\)/) || [])[1];
      said = m[1] === 'setTimeout' ? (ms ? `After ${ms} milliseconds` : 'After a wait') : (ms ? `Every ${ms} milliseconds` : 'Again and again, with a wait in between');
    } else if ((m = (s.fn.before ?? text).match(/\.(addEventListener|on|once)\(\s*['"`]([\w:.-]+)['"`]\s*,/))) {
      said = m[1] === 'once' ? `The first time "${m[2]}" happens` : `Whenever "${m[2]}" happens`;
    } else if (thenSays(text)) {
      said = thenSays(text);
    } else if (/^Calls [\w ]+$/.test(said)) said = `${said} with these steps`;
    return own({ ...base, kind: base.kind === 'set' ? 'set' : 'call', says: said }, kids());
  }
  if (!s.children?.length) return null;
  // Kotlin trailing lambdas: `user?.let { … }` runs only when user is set; `scope.launch { … }` hands over steps.
  // Swift trailing closures name their parameters with `in`: `queue.async { [weak self] in`, `list.map { item in`.
  const raw = String(s.text || '').split('\n')[0].trim().replace(LANG === 'swift' ? /\{[^{}]*?(?<![\w$])in\s*$/ : /$^/, '{');
  // Swift trailing closures anywhere in a statement: `Task { … }`, `return withLogger(l) { _ in … }`,
  // `let total = items.reduce(0) { … }`. The closure's steps are its own sub-flow under the step.
  if (LANG === 'swift' && !s.fn && !/^(?:let|var)\s[^=]*=\s*(?:if|switch)\b/.test(raw) && /\{\s*$/.test(raw) && !BLOCK_HEAD.test(raw) && !/^(?:guard|repeat|defer|else|extension|protocol|actor|init|deinit|subscript|get|set|willSet|didSet)\b/.test(raw) && base.kind !== 'loop' && base.kind !== 'branch' && base.kind !== 'try') {
    const k = kids();
    if (k.length) {
      const says = /^Task(?:\.detached)?\s*(?:\(|\{)/.test(raw) ? 'Starts these steps running alongside, without waiting for them'
        : base.kind === 'call' && /^Calls [\w ]+$/.test(base.says) ? `${base.says} with these steps` : base.says;
      return own({ ...base, says }, k);
    }
  }
  if (!s.fn && (!BLOCK_HEAD.test(raw) || (LANG === 'kotlin' && /^with\s*\(/.test(raw))) && (m = raw.match(TRAILING_LAMBDA)) && !NOT_A_CALL.test(m[1])) {
    const safe = m[1].match(/^(.+?)\?\.(?:let|also|run|apply)$/);
    if (safe) return own({ kind: 'branch', says: `If ${words(safe[1].split(/\??\./).pop())} is set`, code: clip(raw, 90) }, kids());
    if ((m = raw.match(/^repeat\s*\(\s*(.+?)\s*\)\s*\{/))) return own({ kind: 'loop', says: `Repeats ${/^\d+$/.test(m[1]) ? m[1] : words(m[1])} times`, code: base.code }, kids());
    if (base.kind === 'loop') return null;
    if (base.kind === 'call' && /^Calls [\w ]+$/.test(base.says)) return own({ ...base, says: `${base.says} with these steps` }, kids());
    if (base.kind === 'set' || base.kind === 'call') return own(base, kids());
    return null;
  }
  // Ruby blocks: `transaction do … end`.
  if ((m = raw.match(RUBY_DO)) && base.kind !== 'loop' && !/^(?:if|unless|while|until|for|case|begin)\b/.test(raw)) {
    if (base.kind === 'call' && /^Calls [\w ]+$/.test(base.says)) return own({ ...base, says: `${base.says.replace(/: .*$/, '')} with these steps` }, kids());
    if (base.kind === 'call' || base.kind === 'set') return own(base, kids());
  }
  return null;
}

/** A Python `case PATTERN [if GUARD]: [statement]` as its parts; null when it is not one. */
function pyCase(head) {
  const t = head.replace(/^case\s+/, '');
  let depth = 0, guardAt = -1, colon = -1;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '"' || c === "'") { const e = textEnd(t, i); if (e < 0) return null; i = e; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (depth === 0 && c === ':' && t[i + 1] !== '=') { colon = i; break; }
    else if (depth === 0 && guardAt < 0 && /^\sif\b/.test(t.slice(i, i + 4))) guardAt = i;
  }
  if (colon < 0) return null;
  const pattern = t.slice(0, guardAt < 0 ? colon : guardAt).trim();
  if (!pattern) return null;
  return { pattern, guard: guardAt < 0 ? null : t.slice(guardAt + 3, colon).trim(), rest: t.slice(colon + 1).trim() };
}

/** "if", "match", "when", "case" or "switch" giving a value to a name (or to the caller): [target | null, rest]. */
function valueChoice(s) {
  const head = headLine(s.text || '');
  let m = head.match(/^(?:(?:const|let|var|val|my)\s+(?:mut\s+)?)?([@$]?[\w$.]+)(?:\s*:\s*[^=]+?)?\s*=\s*((?:if|unless|match|when|case)\b.*|[\w.]+\s+switch\s*\{\s*)$/);
  // C# with the type written: `string label = status switch {`.
  if (!m && LANG === 'csharp') m = head.match(/^(?:[A-Za-z_][\w.]*(?:<[^=;]*>)?(?:\[\])*\??\s+)([\w]+)\s*=\s*([\w.]+\s+switch\s*\{\s*)$/);
  // Java: `String label = switch (day) {`, `var x = switch (day) {`, `return switch (day) {`.
  if (!m && LANG === 'java' && JAVA_ARMS_HEAD.test(head)) {
    if ((m = head.match(/^return\s+(switch\b.*)$/))) return { target: null, rest: m[1] };
    m = head.match(/^(?:final\s+)?(?:[A-Za-z_][\w.]*(?:<[^=;]*>)?(?:\[\])*\s+)?([\w.]+)\s*=\s*(switch\b.*)$/);
  }
  if (m && !/^(?:if|for|while|return)$/.test(m[1])) return { target: targetWords(m[1]), rest: m[2] };
  if ((m = head.match(/^return\s+((?:if|match|when)\b.*|[\w.]+\s+switch\s*\{\s*)$/))) return { target: null, rest: m[1] };
  return null;
}
/** The subject of a match / when / switch: "match cmd {" -> "cmd"; "when {" -> null. */
function armsSubject(rest) {
  const r = rest.replace(/\{\s*$/, '').trim();
  if (LANG === 'php' && /^match\s*\(\s*true\s*\)$/.test(r)) return null;
  const m = (r.match(/^match\s*\((.+)\)$/) || r.match(/^match\s+(.+)$/)) || r.match(/^when\s*\((.+)\)$/) || r.match(/^([\w.]+)\s+switch$/) || (LANG === 'java' ? r.match(/^switch\s*\((.+)\)$/) : null);
  return m ? m[1].trim().replace(/^val\s+\w+\s*(?::[^=]+)?=\s*/, '') : null;
}
/** One arm's patterns as a tree: `A | B` -> case [A, B]; `_` / `else` -> otherwise; anything not understood -> code. */
function armExpr(pattern) {
  const p = String(pattern).trim();
  if (/^(?:_|else|default)$/.test(p)) return { kind: 'case', default: true };
  if (/^(?:else|default)\s+(?:if|when)\b/.test(p)) return codeExpr(p);
  if (LANG === 'java' && /^null\s*,\s*default$/.test(p)) return { kind: 'case', default: true };
  const lang = readingLanguage();
  let guard = null, body = p;
  const g = p.match(/^(.+?)\s+(?:if|when)\s+(.+)$/);
  if (g) { body = g[1]; guard = parseExpr(g[2], lang); if (!guard) return codeExpr(p); }
  const parts = [];
  let depth = 0, from = 0;
  for (let i = 0; i <= body.length; i++) {
    const c = body[i];
    if (c === '(' || c === '[' || c === '{') depth++; else if (c === ')' || c === ']' || c === '}') depth--;
    if (i === body.length || (depth === 0 && ((c === '|' && body[i + 1] !== '|' && body[i - 1] !== '|') || c === ','))) { parts.push(body.slice(from, i).trim()); from = i + 1; }
  }
  const patterns = parts.filter(Boolean).map((x) => parseExpr(x, lang));
  if (!patterns.length || patterns.some((x) => !x)) return codeExpr(p);
  return { kind: 'case', patterns, ...(guard ? { guard } : {}) };
}
/** One arm's pattern in words: `0..=49` -> "from 0 to 49", `Cmd::Start | Cmd::Go` -> "start or go", `_` -> otherwise. */
function armSays(pattern) {
  let p = String(pattern).trim();
  if (/^(?:_|else|default)$/.test(p)) return 'Otherwise';
  // Kotlin `else if x ->`: only when x holds. Java `case null, default ->`: everything left, null too.
  if (/^(?:else|default)\s+(?:if|when)\b/.test(p)) return asCodeWords(p);
  if (LANG === 'java' && /^null\s*,\s*default$/.test(p)) return 'Otherwise (null too)';
  // (Ruby `when ->(n) { n > 3 }`, `when /re/`: a test of its own, shown as code.)
  if (LANG === 'ruby' && /->|\/[^/]*\/|\blambda\b|\bproc\b/.test(p)) return asCodeWords(`when ${p}`);
  // (C# `string { Length: > 3 } s`, `[1, .., var y]`: a pattern that looks inside the value is shown as code.)
  if (LANG === 'csharp' && /[{}[\]]/.test(p.replace(/"(?:\\.|[^"\\])*"/g, '""'))) return asCodeWords(p);
  let guard = null;
  const g = p.match(/^(.+?)\s+(?:if|when|where)\s+(.+)$/);
  if (g) { p = g[1]; guard = g[2]; }
  if (LOGIC.test(p) && !/^(?:!?in|!?is)\s/.test(p) && !/\.\./.test(p) && !/\|/.test(p.replace(/\|\|/g, ''))) return `When ${sayCodeCondition(p)}`;
  const parts = [];
  let depth = 0, from = 0;
  for (let i = 0; i <= p.length; i++) {
    const c = p[i];
    if (c === '"' || c === "'" || c === '`') { i = Math.min(skipQuoted(p, i), p.length - 1); continue; } // `case ',':` is one value
    if (c === '(' || c === '[' || c === '{') depth++; else if (c === ')' || c === ']' || c === '}') depth--;
    if (i === p.length || (depth === 0 && ((c === '|' && p[i + 1] !== '|' && p[i - 1] !== '|') || c === ','))) { parts.push(p.slice(from, i).trim()); from = i + 1; }
  }
  const one = (x) => {
    let m;
    if ((m = x.match(/^(!?)in\s+(.+?)\.\.(=?)(.+)$/)) || (m = x.match(/^()(-?[\w.]+)\.\.(=)(-?[\w.]+)$/))) return `${m[1] ? 'not ' : ''}from ${m[2].trim()} to ${m[4].trim()}`;
    if ((m = x.match(/^(!?)is\s+([\w.<>?]+)$/))) return `${m[1] ? 'not ' : ''}a ${m[2].split('.').pop()}`;
    if ((m = x.match(/^(?:[A-Z]\w*(?:::|\.))+([A-Z]\w*)$/))) return words(m[1]);
    if (/^[A-Z][A-Z0-9_]+$/.test(x)) return words(x);
    // Swift enum cases: .onShelf, .failed(let error), let .failed(error), Status.onShelf.
    if ((m = x.match(/^(?:(?:let|var)\s+)?(?:[A-Z]\w*)?\.([a-z]\w*)(?:\s*\(.*\))?$/))) return words(m[1]);
    if (/\.\.<|\.\.\./.test(x) && (m = rangeWords(x))) return m.says;
    return x;
  };
  return `When it is ${orList(parts.filter(Boolean).map(one))}${guard ? `, and ${sayCodeCondition(guard)}` : ''}`;
}
/** The last thing each side of a value choice works out becomes "Sets <target> to …" (or "Returns …" for a return). */
function giveValue(list, target) {
  if (!list?.length) return;
  if (list.some((x) => x.caseLabel)) { for (const x of list) if (x.caseLabel) giveValue(x.children, target); return; }
  const i = list.length - 1;
  const last = list[i];
  if (last.kind === 'branch' && !Object.hasOwn(last, 'valueOf')) { giveValue(last.children, target); giveValue(last.otherwise, target); return; }
  if (last.kind === 'fail' || /^(?:return|break|continue|throw|raise)\b/.test(last.code || '')) return;
  const v = classifyStatement(`return ${String(last.code || '').replace(/,$/, '').replace(LANG === 'java' ? /^yield\s+/ : /$^/, '')}`);
  if (v.kind !== 'return') return;
  const said = v.says.replace(/^Returns /, '');
  list[i] = target ? { ...last, kind: 'set', says: v.value ? `Sets ${target} to a computed value` : `Sets ${target} to ${said}` } : { ...last, kind: 'return', says: v.says };
  delete list[i].callee;
  if (list[i].says && restates(list[i])) list[i].restates = true; else delete list[i].restates;
}

/** Go `select`: which channel is ready first. "case msg := <-ch:" -> "When msg arrives from ch". */
function selectCaseSays(code) {
  const c = String(code).trim();
  if (/^default\s*:/.test(c)) return 'If none is ready yet';
  let m = c.match(/^case\s+(?:([\w$]+)(?:\s*,\s*([\w$]+))?\s*:?=\s*)?<-\s*(.+?)\s*:\s*$/);
  if (m) {
    const [, name, ok, ch] = m;
    let d;
    if (/\.Done\(\)$/.test(ch)) return `When ${lastWords(ch.replace(/\.Done\(\)$/, ''))} is cancelled or times out`;
    if ((d = ch.match(/^time\.After\((.+)\)$/))) {
      const t = d[1].trim();
      const u = t.match(/^(\d+)\s*\*\s*time\.(Millisecond|Second|Minute|Hour)$/) || t.match(/^time\.(Millisecond|Second|Minute|Hour)$/);
      const dur = u ? (u.length === 3 ? `${u[1]} ${u[2].toLowerCase()}${u[1] === '1' ? '' : 's'}` : `1 ${u[1].toLowerCase()}`) : words(t.split('.').pop());
      return `When ${dur} ${/s$/.test(dur) && !/^1 /.test(dur) ? 'have' : 'has'} passed`;
    }
    if (/\.C$/.test(ch)) return `When ${lastWords(ch.replace(/\.C$/, ''))} ticks`;
    const from = lastWords(ch.replace(/\(\)$/, ''));
    return name && name !== '_' ? `When ${words(name)} arrives from ${from}${ok ? ` (or ${from} is closed)` : ''}` : `When something arrives from ${from}`;
  }
  if ((m = c.match(/^case\s+(.+?)\s*<-\s*(.+?)\s*:\s*$/))) return `When ${words(m[2].split('.').pop())} can be sent to ${lastWords(m[1])}`;
  return null;
}

/**
 * A C-like switch writes each case's steps after its label, not inside it: `case A: case B: x(); break;`. Put each
 * case's steps under its label (labels with no steps of their own share the next one's: "When it is A or B"), and
 * drop the `break` that only ends the case. Left as it is when steps come before the first label.
 */
function groupCases(kids) {
  if (!kids.length || !kids[0].caseLabel || kids.every((k) => k.caseLabel && k.children?.length)) return kids;
  const out = [];
  let cur = null;
  for (const k of kids) {
    if (k.caseLabel && !k.children?.length) {
      // (In Go an empty case does nothing: it never shares the next one's steps.)
      if (cur && !cur.children.length && !cur.closed && LANG !== 'go') {
        const a = cur.says, b = k.says;
        cur.says = /^When it is /.test(a) && /^When it is /.test(b) ? `${a} or ${b.slice(11)}` : b === 'Otherwise' ? 'Otherwise' : `${a}, or ${b.replace(/^When /, '')}`;
        cur.span = { ...cur.span, endLine: k.span?.endLine ?? cur.span?.endLine };
        // The tree keeps every label: `case A: case B:` is one case with both patterns (and `default` when it is one).
        const ea = cur.expr, eb = k.expr;
        if (ea?.kind === 'case' && eb?.kind === 'case') cur.expr = { kind: 'case', patterns: [...(ea.patterns || []), ...(eb.patterns || [])], ...(ea.default || eb.default ? { default: true } : {}) };
        else if (ea || eb) cur.expr = { kind: 'code', text: [cur.code, k.code].filter(Boolean).join(' ') };
        cur.code = [cur.code, k.code].filter(Boolean).join(' ');
        continue;
      }
      cur = { ...k, children: [] };
      out.push(cur);
      continue;
    }
    if (k.caseLabel) { cur = null; out.push(k); continue; }
    if (!cur) return kids;
    if (cur.closed) continue; // after a break, nothing in this case runs
    // (`break outer` leaves the loop around the switch: it is a step, not only the end of the case.)
    if (k.jump === 'break' && !/^break\s+[A-Za-z_]/.test(String(k.code ?? ''))) { cur.closed = true; continue; }
    cur.children.push(k);
  }
  // JavaScript, TypeScript, Java, PHP, and Dart: a case whose steps do not end carries on into the next case's steps.
  if (/^(?:javascript|typescript|java|php|dart)$/.test(LANG)) {
    for (let i = 0; i < out.length - 1; i++) {
      const c = out[i];
      if (c.caseLabel && c.children?.length && !c.closed && !pathEnds(c.children)) c.says = `${c.says}, then carries on into the next case`;
    }
  }
  for (const c of out) { delete c.closed; if (c.children && !c.children.length) delete c.children; }
  return out;
}
/** True when no path through these steps goes on past their end: each ends in a return, a failure, a break, or a continue. */
function pathEnds(list) {
  const last = list?.[list.length - 1];
  if (!last) return false;
  if (last.yields || last.nested) return false;
  if (last.jump) return true;
  if (last.kind === 'fail') return !SENDS_ERROR.test(String(last.code || ''));
  if (last.kind === 'return') return !last.response || /^return\b/.test(String(last.code || '').trim());
  if (last.kind === 'branch') {
    if (last.children?.length && last.children.every((k) => k.caseLabel)) return last.children.some((k) => /^Otherwise/.test(k.says)) && last.children.every((k) => pathEnds(k.children) && !leavesChoice(k.children));
    return !!last.otherwise?.length && pathEnds(last.children) && pathEnds(last.otherwise);
  }
  if (last.kind === 'try') return pathEnds(last.always?.steps) || (pathEnds(last.children) && (last.handlers || []).every((h) => pathEnds(h.steps)));
  // (A loop with no end of its own goes on past itself only through a break: not claimed either way.)
  if (last.kind === 'loop') return /^(?:while\s*\(\s*(?:true|1)\s*\)|for\s*\(\s*;\s*;)/.test(String(last.code || ''));
  // (A statement shown as code, or a call that ends the program.)
  return /(?:^|[;{}\s])(?:return\b[^;]*|throw\b[^;]*|break|continue)\s*;?\s*\}?\s*$|^(?:process\.exit|System\.exit|exit|die)\s*\(/.test(String(last.code || '').trim());
}
const leavesChoice = (list) => (list || []).some((k) => k.jump === 'break');

/** The one statement written after a condition or in a one-line block, read (with its own one-line body, if any). */
function inlineKid(text, s, depth = 0) {
  const kid = { ...classifyStatement(text), line: s.line, span: spanOf(s) };
  if (kid.inline && depth < 3) kid.children = [inlineKid(kid.inline, s, depth + 1)];
  delete kid.inline;
  return kid;
}

/** What handles a route registered in place: 'inline' (a function written there), a name, 'called' (a call that makes it), or null when the statement is not a route (an HTTP client's call). */
function routeHandler(st, statements) {
  const whole = String((statements || []).find((x) => x.line === st.line && /^\s*[A-Za-z_$][\w$]*\.\w+\(/.test(String(x.text)))?.text ?? st.code ?? '').trim();
  const open = whole.indexOf('('), close = closeOf(whole, open);
  const args = splitTopArgs(whole.slice(open + 1, close > open ? close : undefined));
  const owner = whole.slice(0, whole.indexOf('.'));
  const isClient = /^(?:axios|client|http|https|got|ky|fetch|request|superagent|agent|nock|\$http|\$)$|(?:[cC]lient|Http|Axios|Agent|Api|API|Fetch|Request)$/.test(owner);
  const last = args[args.length - 1] ?? '';
  if (args.slice(1).some((x) => /=>|^(?:async\s+)?function\b|^handle\w*\(/.test(x))) return isClient && !/\b(?:req|request|ctx|reply)\b/.test(whole) ? null : 'inline';
  if (isClient || !/^(?:app|router|routes?|server|fastify|api|express|hono|koa|r)$|(?:[rR]outer|[aA]pp|[sS]erver|[rR]outes?)$/.test(owner)) return null;
  if (args.length < 2 || /^[{["'`\d]/.test(last)) return null;
  if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(last)) return /(?:options|opts|config|params|headers|body|data|payload|query)$/i.test(last) ? null : last;
  return callee(last) ? 'called' : null;
}

/**
 * A Python line that holds more than one statement, as the lines it means: `if x: return 1` is the check with its step
 * inside, and `a = 1; b = 2` is two steps.
 */
function pythonLine(s) {
  const text = String(s.text ?? '').trim();
  if (!/[:;]/.test(text) || text.includes('\n') || s.arm != null || /^(?:@|#|case\b|match\b|class\b|def\b|async\s+def\b)/.test(text)) return [s];
  const cuts = [];
  let depth = 0, quote = null, colon = -1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === '\\') i++; else if (text.startsWith(quote, i)) { i += quote.length - 1; quote = null; } continue; }
    if (c === '"' || c === "'") { quote = text.startsWith(c.repeat(3), i) ? c.repeat(3) : c; i += quote.length - 1; continue; }
    if (c === '#') break;
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (depth === 0 && c === ';') cuts.push(i);
    else if (depth === 0 && c === ':' && colon < 0 && text[i + 1] !== '=' && !/\blambda\b[^:]*$/.test(text.slice(0, i))) colon = i;
  }
  const parts = (t, from) => { const out = []; let a = from; for (const c of [...cuts.filter((x) => x >= from), t.length]) { const one = t.slice(a, c).trim(); if (one && !one.startsWith('#')) out.push({ text: one, line: s.line, endLine: s.endLine ?? s.line }); a = c + 1; } return out; };
  if (/^(?:if|elif|else|for|while|with|try|except|finally)\b/.test(text) && colon > 0 && !s.children?.length) {
    const inside = parts(text, colon + 1);
    if (!inside.length) return [s];
    return [{ ...s, text: text.slice(0, colon + 1), children: inside, inner: inside.length }];
  }
  if (!cuts.length || s.children?.length || quote) return [s];
  const all = parts(text, 0);
  return all.length > 1 ? all.map((x) => ({ ...s, ...x })) : [s];
}

export function stepsFrom(statements) {
  if (LANG === 'python') statements = statements.flatMap(pythonLine);
  const steps = [];
  const skipped = [];
  // After a clause written without its own block (Ruby: a method-level `rescue` or `ensure`), the statements that
  // follow belong to that clause until the next clause.
  let into = null, intoAlways = false;
  for (const s of statements) {
    const t0 = (s.text || '').trim();
    // An arm of a match / when: "When it is …", with what that arm does inside it (`else ->` is an arm, not a clause).
    if (s.arm != null) {
      const arm = { kind: 'check', says: armSays(s.arm) + (s.fallsThrough ? ', then carries on into the next case' : ''), code: clip(t0.split('\n')[0].trim(), 90), expr: armExpr(s.arm), caseLabel: true, line: s.line, span: spanOf(s) };
      const kids = stepsFrom(s.children || []).steps;
      if (kids.length) arm.children = kids;
      steps.push(arm);
      continue;
    }
    if (into && !CLAUSE.test(t0) && t0 && !/^(?:end\b(?!\s*(?:(?:<<|>>>?|\*\*|\/\/|[-+*/%|&^@])?=(?!=)|\+\+|--|\(|\[|->|:(?!:)|,|\.\w+\())|#)/.test(t0)) {
      const st = stepsFrom([s]).steps;
      into.push(...st);
      // Earlier lines of a handler are calls; nothing in `ensure` is the value given back.
      for (let i = 0; i < into.length - (intoAlways ? 0 : 1); i++) asCall(into, i);
      continue;
    }
    // A clause belongs to the step before it (indent languages write it as a sibling line).
    if (CLAUSE.test(t0)) {
      const prev = steps[steps.length - 1];
      // Ruby `z = begin … rescue … end`: the handlers are part of working out z, not of the method. Shown whole.
      if (LANG === 'ruby' && prev && /=\s*begin$/.test(String(prev.code ?? '').trim())) {
        for (const k of ['children', 'otherwise', 'handlers', 'always']) delete prev[k];
        prev.kind = 'other';
        prev.span = { ...prev.span, endLine: Math.max(prev.span.endLine, s.endLine ?? s.line) };
        continue;
      }
      if (/^(?:rescue|ensure|except|finally)\b/.test(t0) && steps.length && !(prev && prev.kind === 'try')) {
        // Ruby: `def x ... rescue ... end` with no `begin`: everything before the rescue is what is tried.
        const tried = steps.splice(0, steps.length);
        for (let i = 0; i < tried.length - 1; i++) asCall(tried, i);
        steps.push({ kind: 'try', says: 'Tries these steps and handles any error', code: '(the whole method)', expr: { kind: 'try' }, line: tried[0].line, span: { startLine: tried[0].span.startLine, endLine: tried[tried.length - 1].span.endLine }, children: tried });
      }
      const prev2 = steps[steps.length - 1];
      // Inside a Ruby `case`, `else` is the last arm ("Otherwise"), with what it does.
      if (prev2?.caseLabel && /^else\b/.test(t0)) {
        const inlineElse = t0.match(/^else\s+(?!if\b)(.+)$/);
        const kids = inlineElse ? [inlineKid(inlineElse[1], s)] : stepsFrom(s.children || []).steps;
        steps.push({ kind: 'check', says: 'Otherwise', code: clip(t0, 90), expr: { kind: 'case', default: true }, caseLabel: true, line: s.line, span: spanOf(s), ...(kids.length ? { children: kids } : {}) });
        continue;
      }
      // Python `for … else:` / `while … else:` — steps for when the loop ran to its end without `break`.
      if (prev2 && (prev2.kind === 'branch' || prev2.kind === 'try' || (prev2.kind === 'loop' && /^else\s*:/.test(t0)))) {
        const prev = prev2;
        const kw = /^(?:elif|elsif|else\s+if)\b/.test(t0) ? 'elif' : /^else\b/.test(t0) ? 'else' : /^(?:finally|ensure)\b/.test(t0) ? 'finally' : 'catch';
        const inlineElse = kw === 'else' && t0.match(/^else\s+(?!if\b)([^{:\s].*)$/);
        let clauseKids = inlineElse ? [{ text: inlineElse[1], line: s.line, endLine: s.line }, ...(s.children || [])] : s.children || [];
        let clauseHead = t0.replace(/:\s*$/, '');
        // A brace-less `else if (x)\n  stmt;` (C, Java, JavaScript, …): the statement after the brackets is its side.
        const eo = kw === 'elif' && !s.children?.length ? t0.match(/^(?:\}\s*)?else\s+if\s*\(/) : null;
        if (eo) {
          const c = closeOf(t0, eo[0].length - 1);
          const rest = c > 0 ? t0.slice(c + 1).trim() : '';
          if (rest && !/^[{:]/.test(rest)) { clauseHead = t0.slice(0, c + 1).replace(/\s+/g, ' ').trim(); clauseKids = [{ text: rest, line: s.line + (t0.slice(0, t0.indexOf(rest)).match(/\n/g) || []).length, endLine: s.endLine ?? s.line }]; }
        }
        attachClause(prev, { kind: kw, head: clauseHead, line: s.line, endLine: s.endLine, children: clauseKids });
        // (The clauses written after this one's own block: `else if (b) { … } else c();`.)
        for (const c of s.clauses || []) attachClause(prev, c);
        intoAlways = kw === 'finally';
        // (A clause whose block opens and closes on its own line, `} catch {}`, `catch (e) { log(e); }`, has
        // nothing more: the statements after it are not part of it.)
        const closedHere = /\{[^{}]*\}\s*;?\s*$/.test(t0) && /^(?:\}\s*)?(?:catch|finally|else)\b[^{]*\{/.test(t0);
        into = s.children?.length || closedHere ? null : kw === 'catch' ? prev.handlers?.[prev.handlers.length - 1]?.steps ?? null : kw === 'finally' ? prev.always?.steps ?? null : null;
        prev.span = { ...prev.span, endLine: Math.max(prev.span.endLine, s.endLine ?? s.line) };
        continue;
      }
      skipped.push(spanOf(s));
      continue;
    }
    // Leaving a loop early is a step a reader must see: without it, "Yes: continue" would say the loop goes on.
    let jump;
    if ((jump = t0.match(/^(continue|break|next)(?:\s+([A-Za-z_]\w*))?;?$/)) && !(jump[1] === 'next' && jump[2])) {
      const label = jump[2] && jump[2] !== 'if' ? ` (${jump[2]})` : '';
      steps.push({ kind: 'call', says: jump[1] === 'break' ? `Leaves the loop${label}` : `Skips to the next one${label}`, code: t0, expr: { kind: 'jump', jump: jump[1] === 'break' ? 'break' : 'continue', ...(jump[2] ? { label: jump[2] } : {}) }, line: s.line, span: spanOf(s), jump: jump[1] === 'break' ? 'break' : 'continue' });
      continue;
    }
    if (!C_FAMILY.has(LANG) && /^[A-Za-z_]\w*:$/.test(t0) && !/^(?:default|else|try|finally|begin|ensure|rescue)$/.test(t0.slice(0, -1))) { skipped.push(spanOf(s)); continue; }
    if (!t0 || /^(?:end\b(?!\s*(?:(?:<<|>>>?|\*\*|\/\/|[-+*/%|&^@])?=(?!=)|\+\+|--|\(|\[|->|:(?!:)|,|\.\w+\())|\}|pass$|#)/.test(t0)) { if (t0 && !/^#/.test(t0)) skipped.push(spanOf(s)); continue; }
    if (/^(?:"""|'''|r"""|\/\*\*|\*(?![\w(*]))/.test(t0)) { skipped.push(spanOf(s)); continue; } // docstrings and doc comments (not C's `*out = n`)
    // C/C++ `(void)x;` and `static_cast<void>(x);` only tell the compiler x is unused on purpose: nothing happens.
    if (C_FAMILY.has(LANG) && /^(?:\(\s*void\s*\)|static_cast\s*<\s*void\s*>)\s*\(?\s*[\w.]+\s*\)?\s*;?$/.test(t0)) { skipped.push(spanOf(s)); continue; }
    // C++ `using traits = …;`, `using namespace detail;`, `using std::get;` only name things for the code below: no step.
    if (LANG === 'cpp' && /^using\s+(?:namespace\s+)?[\w:]+(?:\s*=[^;{]*)?;?$/.test(t0.replace(/<[^;{}]*>/g, ''))) { skipped.push(spanOf(s)); continue; }
    if (/^[)\]}]+[):;,]*$/.test(t0) || /^\.\.\.$/.test(t0) || /^\.[A-Za-z_]/.test(t0) || /^@\w+(?:\(.*\))?$/.test(t0) || /^#?\[[\w:]+(?:\(.*\))?\]$/.test(t0) || /^:(?:param|rtype|return|raises|type)\b/.test(t0)) { skipped.push(spanOf(s)); continue; }
    const head0 = headLine(s.text);
    // A bare block `{ … }` (a case's own scope) adds nothing to read: its statements are read in its place.
    if (/^\{/.test(t0) && s.children?.length) { steps.push(...stepsFrom(s.children).steps); continue; }
    const choice = s.children?.length || s.clauses || s.arms ? valueChoice(s) : null;
    if (s.arms) {
      const subject = armsSubject(choice ? choice.rest : head0);
      const kids = stepsFrom(s.children || []).steps;
      // With no subject (`when {`, `switch {`), each arm is a condition of its own: "When x is a string", not
      // "When it is isString(x)".
      if (!subject) {
        const pats = (s.children || []).filter((c) => c.arm != null).map((c) => String(c.arm).trim());
        const arms = kids.filter((k) => k.caseLabel);
        if (pats.length === arms.length) arms.forEach((k, i) => { if (!/^(?:_|else|default)$/.test(pats[i])) k.says = `When ${splitTopArgs(pats[i]).map(sayCodeCondition).join(' or ')}`; });
      }
      const chooser = { kind: 'branch', says: subject ? `Chooses by ${words(clip(subject, 40))}` : 'Checks these cases in order', code: clip(head0, 90), expr: { kind: 'switch', ...(subject ? { subject: parseExpr(subject, readingLanguage()) ?? codeExpr(subject) } : {}) }, line: s.line, span: spanOf(s), ...(kids.length ? { children: kids } : {}), ...(choice ? { valueOf: choice.target } : {}) };
      steps.push(chooser);
      continue;
    }
    // Kotlin `val m = call() ?: return null`: the value, then the early way out when there is none.
    const elvis = !s.children?.length && String(s.text).includes('?:') && String(s.text).replace(/\s+/g, ' ').trim().match(/^((?:val|var|let)\s+([A-Za-z_]\w*)(?:\s*:\s*[^=]+)?\s*=\s*.+?)\s*\?:\s*((?:return|throw)\b.*)$/);
    if (elvis && balancedText(elvis[1]) && balancedText(elvis[3])) {
      steps.push({ ...classifyStatement(elvis[1]), line: s.line, span: spanOf(s) });
      const out = classifyStatement(elvis[3]);
      steps.push({ kind: 'branch', says: `If ${words(elvis[2])} is null`, cond: `${elvis[2]} == null`, expr: { kind: 'if', test: { kind: 'compare', op: '==', left: { kind: 'name', name: elvis[2] }, right: { kind: 'literal', type: 'null', value: null, raw: 'null' } }, elvis: true }, code: clip(String(s.text).replace(/\s+/g, ' '), 90), line: s.line, span: spanOf(s), children: [{ ...out, line: s.line, span: spanOf(s) }] });
      continue;
    }
    let step = { ...classifyStatement(s.implicitReturn ? `return ${s.text}` : s.text, { inner: s.inner || 0 }), line: s.line, span: spanOf(s) };
    if (s.implicitReturn) step.code = clip(LANG === 'rust' && !s.children?.length ? String(s.text).replace(/\s+/g, ' ').trim() : headLine(s.text), 90);
    // A Swift body that is one call with a trailing closure gives back what the last call makes, with the closure's
    // steps under it: `parseDirectives(…).compactMap { … }` -> "Returns the result of compact map".
    const closureHead = !s.implicitReturn ? '' : headLine(s.text).replace(/\{[^{}]*?(?<![\w$])in\s*$/, '{');
    if (s.implicitReturn && s.children?.length && /\{\s*$/.test(closureHead)) {
      const last = closureHead.replace(/\{\s*$/, '').trim().replace(/\([^()]*\)\s*$/, '').match(/([A-Za-z_]\w*)\s*$/);
      if (last) {
        const kids = stepsFrom(s.children).steps;
        if (kids.length) steps.push({ kind: 'call', says: `Calls ${words(last[1])} with these steps`, code: step.code, line: s.line, span: spanOf(s), children: kids, nested: true });
        steps.push({ ...step, kind: 'return', says: `Returns the result of ${words(last[1])}` });
        delete steps[steps.length - 1].value;
        continue;
      }
    }
    // `val label = if (user == null) { … } else { … }` over several lines reads as the question it asks, each side
    // ending in "Sets label to …".
    if (choice && /^(?:if|unless|case)\b/.test(choice.rest) && (s.endLine ?? s.line) > s.line) {
      step = { ...classifyStatement(choice.rest, { inner: s.inner || 0 }), code: step.code, line: s.line, span: spanOf(s), valueOf: choice.target };
    } else {
      const nest = nestedStep(s, step);
      // `return new Promise((resolve) => { … })`, `return load().then((x) => { … })`: the function's steps, then the return.
      if (!nest && step.kind === 'return' && s.fn && s.fn.depth === 0 && s.children?.length) {
        // `return function () { … }` / `return () => …`: the caller gets a new function; its steps run later.
        const kids = stepsFrom(s.children).steps;
        if (kids.length) {
          steps.push({ kind: 'set', says: 'Makes a new function that does these steps', code: step.code, expr: step.expr, line: s.line, span: spanOf(s), children: kids, nested: true });
          step = { ...step, says: 'Returns that function' };
          delete step.value; delete step.restates;
        }
      } else if (!nest && step.kind === 'return' && s.fn && !s.fn.expr && s.fn.depth >= 1 && s.children?.length) {
        const kids = stepsFrom(s.children).steps;
        if (kids.length) {
          let m;
          const body = s.text.trim().replace(/^return\s+/, '');
          const said = (m = body.match(/^new\s+([A-Z]\w*)/)) ? `Makes a new ${m[1]} with these steps`
            : thenSays(body) ? thenSays(body)
            : callee(body) ? `Calls ${lastWords(callee(body))} with these steps` : null;
          if (said) steps.push({ kind: 'call', says: said, code: step.code, expr: step.expr, line: s.line, span: spanOf(s), children: kids, nested: true });
        }
      }
      if (nest) {
        step = { ...nest, line: s.line, span: spanOf(s), expr: nest.expr ?? step.expr };
        for (const c of s.clauses || []) attachClause(step, c);
        steps.push(step);
        continue;
      }
    }
    // A one-line `if (x) return reply.code(400).send({ error: 'bad' })` is one statement: its braces belong to the
    // object being sent, not to a block, so read the statement after the condition instead of the braces' inside.
    if (step.inline && !/^\{/.test(step.inline.trim())) { step.children = [inlineKid(step.inline, s)]; delete step.inline; }
    else if (s.children?.length && (['branch', 'loop', 'try'].includes(step.kind) || (step.kind === 'check' && step.caseLabel) || /^(?:Defines a helper|Defines how|Opens |Uses |At the end, runs )/.test(step.says))) {
      let kids = stepsFrom(s.children).steps;
      if (step.kind === 'branch' && /^(?:Chooses by|Checks these cases)/.test(step.says)) { kids = groupCases(kids); if (/^switch\b/.test(head0)) caseBreaks(kids); }
      if (kids.length) { step.children = kids; step.says = step.says.replace(/ \(\d+ steps? inside\)$/, ''); if (/^Defines/.test(step.says)) step.nested = true; }
      // Go select: whichever channel is ready first (or, with a default, whichever is ready now).
      if (/^select\s*\{/.test(head0) && step.children) {
        for (const k of step.children) if (k.caseLabel) k.says = selectCaseSays(k.code) ?? k.says;
        step.says = step.children.some((k) => /^default\b/.test(k.code || '')) ? 'Checks which of these is ready, without waiting' : 'Waits for whichever of these is ready first';
      }
    }
    if (step.inline && !step.children) { step.children = [inlineKid(step.inline, s)]; delete step.inline; }
    else delete step.inline;
    // A block with code in it that gave no step was not read: say so, never "Yes: continue" / an empty "For each".
    if ((step.kind === 'branch' || step.kind === 'loop') && !step.children?.length && (s.inner > 0 || s.children?.length) && !(s.children || []).every((c) => /^(?:pass|\}|end)\b/.test(String(c.text || '').trim()))) step.unread = true;
    // An else belongs to a question; on a value already said in one line (`let x = if a { 1 } else { 2 }`) it is part of it.
    if (step.kind === 'branch' || step.kind === 'try') for (const c of s.clauses || []) attachClause(step, c);
    steps.push(step);
  }
  // "Handles any error" only when something catches any error: `try … finally` catches nothing (the error goes on to
  // the caller after the steps at the end), and a Swift `do { … }` with no `catch` is only a scope for its names.
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    if (st.kind !== 'try' || !/handles any error/.test(st.says || '')) continue;
    const hs = st.handlers || [];
    if (!hs.length && !st.always && LANG === 'swift' && /^do\b/.test(String(st.code || ''))) { const kids = st.children || []; steps.splice(i, 1, ...kids); i += kids.length - 1; continue; }
    if (!hs.length) st.says = st.says.replace(/^Tries (the next|these) steps and handles any error/, st.always ? 'Runs $1 steps, then always the steps at the end (an error is not caught here: it still goes on to the caller)' : 'Runs $1 steps (an error is not caught here)');
    else if (!hs.some((h) => /^If anything goes wrong/.test(h.says || ''))) st.says = st.says.replace(/^Tries (the next|these) steps and handles any error/, 'Tries $1 steps and handles the errors named below');
  }
  // A bare word is only a returned value when it is the last statement; before that it is a call (Ruby: `rollback`).
  // (The last thing before the next case is that case's value.)
  for (let i = 0; i < steps.length - 1; i++) if (!steps[i + 1].caseLabel) asCall(steps, i);
  // A value chosen by if / match / when: each side's last value is what the name is set to (or what is returned).
  for (const st of steps) if (Object.hasOwn(st, 'valueOf')) { const t = st.valueOf; delete st.valueOf; giveValue(st.children, t); giveValue(st.otherwise, t); }
  // A web route registered in place (`fastify.post('/orders', handle(async (request) => { … }))`) is its own action,
  // read separately ("When someone calls POST /orders"); here it is one line, not its steps a second time.
  if (LANG === 'typescript' || LANG === 'javascript') {
    for (const st of steps) {
      const r = /^\s*[A-Za-z_$][\w$]*\.(get|post|put|patch|delete|all)\(\s*['"`]([^'"`]+)['"`]\s*,/.exec(String(st.code ?? ''));
      if (!r || !/^\//.test(r[2])) continue;
      // (`client.get('/users', options)` sends a request: it is a route only when a function handles it.)
      const handler = routeHandler(st, statements);
      if (!handler) continue;
      st.kind = 'call';
      st.says = `Handles ${r[1] === 'all' ? 'every request to' : r[1].toUpperCase()} ${r[2]}${handler === 'inline' ? ' (its steps are in that action)' : handler === 'called' ? '' : ` with ${words(handler.split('.').pop())}`}`;
      delete st.children; delete st.nested; delete st.restates; delete st.value;
      st.route = { method: r[1].toUpperCase(), path: r[2] };
    }
  }
  // "Calls X with these steps", said by what the call is for (JavaScript, TypeScript): a command-line command
  // (`program.command('check')…`), a database transaction, progress shown while it works, or the name it registers.
  if (LANG === 'typescript' || LANG === 'javascript') {
    for (const st of steps) {
      const said = /^Calls ([\w ]+) with these steps$/.exec(String(st.says ?? ''));
      if (!said) continue;
      const code = String(st.code ?? '');
      let m;
      if ((m = /\.command\(\s*(['"`])([\w:.\-]+)(?:\s[^'"`]*)?\1\s*\)/.exec(code))) st.says = `Defines the command "${m[2]}"; when it runs, it does these steps`;
      else if (/\.transaction\(\s*(?:async\s*)?\(/.test(code)) st.says = 'Does these steps in one database transaction';
      else if (/\.withProgress\(/.test(code)) st.says = 'Shows progress while it does these steps';
      else if ((m = /^\s*(?:await\s+)?[\w$.]+\(\s*(['"`])([^'"`$]{1,60})\1\s*,/.exec(code))) st.says = `Calls ${said[1]} ("${m[2]}") with these steps`;
    }
  }
  // Every step is kept (anchoring needs all of them); `more` tells a view how many to fold away.
  const more = Math.max(0, steps.length - MAX_STEPS);
  for (const st of steps) if (restates(st)) st.restates = true;
  return { steps, more, skipped, readable: readableShare(steps) };
}

/**
 * A response sent without `return` (`res.json(a)`, `c.JSON(400, …)`, `ctx.body = a`) ends the function only when nothing
 * runs after it. When steps follow, in its own list or after the question or loop it is in, it is one step among them:
 * "Sends back a", never the ending that hides what comes next. `followed`: more runs after this list.
 */
export function settleResponses(steps, followed = false) {
  const bareReturn = (st) => st.kind === 'return' && /^return\s*;?$/.test(String(st.code || '').trim());
  // The next step that is not a `break`, and the next that is neither a `break` nor a case, for each step: found in one
  // pass from the end, so a switch with thousands of cases is read in linear time.
  const list = steps || [];
  const nextStep = new Array(list.length), nextNonCase = new Array(list.length);
  for (let i = list.length - 1, a, b; i >= 0; i--) {
    nextStep[i] = a; nextNonCase[i] = b;
    const x = list[i];
    if (x.jump !== 'break') { a = x; if (!x.caseLabel) b = x; }
  }
  list.forEach((st, i) => {
    // (Cases stand side by side: the next case does not run after this one, unless this one carries on into it.)
    const after = st.caseLabel ? nextNonCase[i] : nextStep[i];
    const goesOn = st.caseLabel && /carries on into the next case$/.test(st.says) ? true : after ? !bareReturn(after) : followed;
    const sent = st.response || st.redirect || (st.kind === 'fail' && st.status);
    if (goesOn && sent && (st.kind === 'return' || st.kind === 'fail') && !/^(?:return|throw|raise|abort|halt)\b/.test(String(st.code || '').trim())) {
      if (st.kind === 'fail') { if (!SENDS_ERROR.test(String(st.code || ''))) return; st.says = st.says.replace(/^Fails with /, 'Sends back '); st.kind = 'call'; st.sendsBack = true; }
      else if (/^ctx\.body\s*=/.test(String(st.code || ''))) { st.kind = 'set'; st.says = st.says.replace(/^Returns /, 'Sets what is sent back to '); st.sendsBack = true; }
      else { st.kind = 'call'; st.says = st.says.replace(/^Returns /, 'Sends back '); st.sendsBack = true; }
    }
    const inner = st.kind === 'loop' || (st.kind === 'try' && st.always?.steps?.length) ? true : goesOn;
    const own = st.nested ? false : inner;
    if (st.children) settleResponses(st.children, own);
    if (st.otherwise) settleResponses(st.otherwise, st.nested ? false : goesOn);
    for (const h of st.handlers || []) settleResponses(h.steps, goesOn);
    if (st.always) settleResponses(st.always.steps, goesOn);
  });
  return steps;
}
/** An error response that is sent by a call (not returned or thrown): the steps after it still run. */
const SENDS_ERROR = /^(?:await\s+)?(?:reply|res|response|resp|ctx\.response|c)\s*\.\s*\w+\s*\(/;

/**
 * In a switch (C, C++, Java, C#, JavaScript, PHP, Go, Swift), `break` ends the case and goes on after the switch: it
 * does not leave a loop around it. (Not inside a loop or a switch of its own, where `break` is theirs.)
 */
function caseBreaks(kids) {
  const walk = (list) => {
    for (const k of list || []) {
      if (k.jump === 'break' && !/\(/.test(k.says) && /^break\b/.test(String(k.code || '').trim())) { k.says = 'Leaves the choice (goes on after it)'; if (k.expr?.kind === 'jump') k.expr = { ...k.expr, of: 'switch' }; continue; }
      if (k.kind === 'loop' || (k.kind === 'branch' && /^(?:Chooses by|Checks these cases)/.test(k.says || ''))) continue;
      walk(k.children); walk(k.otherwise); for (const h of k.handlers || []) walk(h.steps); walk(k.always?.steps);
    }
  };
  for (const c of kids) if (c.caseLabel) walk(c.children);
}

/**
 * A step that only puts the code's syntax into English ("Works out actives", "Returns the result of any") tells a
 * reader nothing the code did not. It is kept, but marked `restates` and not counted as read.
 */
const GENERIC_CALLS = /^(?:get|set|run|do|call|apply|handle|process|execute|exec|make|build|create|new|init|load|fetch|parse|convert|to|from|str|int|float|bool|list|dict|set|tuple|len|any|all|map|filter|next|iter|super|format|join|split|strip|copy|update|value|values|items|keys)$/;
function restates(st) {
  const s = st.says || '';
  if (st.kind === 'other') return false;
  if (/^Works out [^:]+$/.test(s) && !/ from | remembers it/.test(s)) return true;
  const same = s.match(/^Works out (.+) from (.+)$/);
  if (same && same[1].trim() === same[2].trim()) return true; // "Works out licence from licence"
  if (/^(Returns a computed value|Returns a value|Sets .+ to a computed value)$/.test(s)) return true;
  const via = s.match(/(?:the result of|from|^Calls) ([\w ]+?)$/);
  if (via && GENERIC_CALLS.test(via[1].trim())) return true;
  return false;
}
/** How much of the steps is read: every step counts, the ones inside a question, a loop, or a handler too. */
function readableShare(steps) {
  let all = 0, read = 0;
  const walk = (list) => { for (const x of list || []) { all++; if (x.kind !== 'other' && !x.restates && !x.unread) read++; walk(x.children); walk(x.otherwise); for (const h of x.handlers || []) walk(h.steps); walk(x.always?.steps); } };
  walk(steps);
  return all ? read / all : 0;
}

const blockEnd = (text, open) => {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') { i = skipQuoted(text, i); continue; }
    if (c === '{') depth++; else if (c === '}' && --depth === 0) return i;
  }
  return -1;
};

/** A statement's first line, joined with the next when it ends in a dangling `=` (`valid =\n  when (x) {`). */
const headLine = (text) => {
  const t = String(text).trim(), nl = t.indexOf('\n');
  if (nl < 0) return t;
  const line = t.slice(0, nl).trim();
  return line.endsWith('=') || line.endsWith('switch') ? joinedHead(t) : line;
};
/** The first line, with what goes on after `=` or `switch` on the next line. */
const joinedHead = (text) => String(text).trim().replace(/^([^\n]*?=)[ \t]*\r?\n\s*/, '$1 ').replace(/^([^\n]*\bswitch)[ \t]*\r?\n\s*\{/, '$1 {').split('\n')[0].trim();
const skipQuoted = (text, i) => { const q = text[i]; if (q === '`') { const e = templateEnd(text, i); return e < 0 ? text.length : e; } for (i++; i < text.length && text[i] !== q; i++) if (text[i] === '\\') i++; return i; };
/** Statements whose first brace is their own block (never a function written inside them). */
const BLOCK_HEAD = /^(?:if|else|for|foreach|while|until|switch|try|catch|finally|do|match|loop|unsafe|select|using|lock|synchronized|when|case|default|elif|with|class|struct|interface|enum|impl|fn|fun|func|def)\b/;

/**
 * The first function written inside a statement, outside any object literal: an arrow `(x) => {` or `x => expr`, a
 * `function (x) {`, a Go `func(x) T {`, a Java lambda in a call `x -> {`, a Rust closure `|x| {`.
 * Gives { open, close, depth } for a body in braces or { expr: [from, to], depth } for an expression body, where
 * depth is how many brackets it sits inside (0: the statement itself is the function, `go func() {…}()`). Null when
 * there is none. Linear in the statement's length.
 */
export function fnLiteral(text) {
  let depth = 0;
  const bodyAt = (j, d) => {
    while (j < text.length && /\s/.test(text[j])) j++;
    if (text[j] !== '{') return null;
    const close = blockEnd(text, j);
    return close < 0 ? null : { open: j, close, depth: d };
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') { i = skipQuoted(text, i); continue; }
    // A C++ lambda: [captures](params) { … }, passed to a call or kept in a name.
    if (c === '[' && LANG === 'cpp' && /(?:^|[(,={]|\breturn)\s*$/.test(text.slice(Math.max(0, i - 12), i))) {
      const lm = text.slice(i, i + 400).match(/^\[[^[\]]*\]\s*(?:\((?:[^()]|\([^()]*\))*\))?\s*(?:mutable\s*)?(?:constexpr\s*)?(?:noexcept\s*)?(?:->\s*[\w:<>*&]+(?:\s+[\w:<>*&]+)*\s*)?(?=\{)/);
      if (lm) { const body = bodyAt(i + lm[0].length, depth); if (body) return body; }
    }
    if (c === '(' || c === '[') { depth++; continue; }
    if (c === ')' || c === ']') { depth--; continue; }
    // Object literals, destructured parameters, struct literals: not functions; read past them.
    if (c === '{') { const e = blockEnd(text, i); if (e < 0) return null; i = e; continue; }
    if (c === '=' && text[i + 1] === '>') {
      const before = text.slice(Math.max(0, i - 80), i).trimEnd();
      // A lambda's parameters come right before its arrow: `(a, b) =>`, `x =>`, `async () =>` (not PHP `'key' =>`).
      if (!/(?:\)|[A-Za-z_$][\w$]*)(?:\s*:\s*[^=()]+)?$/.test(before) || /["']$/.test(before)) { i++; continue; }
      const body = bodyAt(i + 2, depth);
      if (body) return body;
      if (depth < 1) { i++; continue; }
      // Expression body: up to the next comma or closing bracket at the arrow's own depth.
      let j = i + 2, d = 0;
      for (; j < text.length; j++) {
        const ch = text[j];
        if (ch === '"' || ch === "'" || ch === '`') { j = skipQuoted(text, j); continue; }
        if (ch === '(' || ch === '[' || ch === '{') d++;
        else if (ch === ')' || ch === ']' || ch === '}') { if (--d < 0) break; }
        else if (ch === ',' && d === 0) break;
      }
      return { expr: [i + 2, j], depth };
    }
    if (c === '-' && text[i + 1] === '>' && depth >= 1) { const body = bodyAt(i + 2, depth); if (body) return body; i++; continue; }
    if ((c === 'f' && /\b(?:function|func)\b/y.test(text.slice(i, i + 9)) && !/[\w$.]/.test(text[i - 1] || ''))) {
      const m = text.slice(i, i + 120).match(/^(?:function\s*\*?\s*[\w$]*|func)\s*\(/);
      if (!m) continue;
      let p = i + m[0].length - 1, pd = 0;
      for (; p < text.length; p++) { if (text[p] === '(') pd++; else if (text[p] === ')' && --pd === 0) break; }
      // PHP `use (...)`, a return type (`: string`, Go `(int, error)` or `bool`), skipping Go `interface{}`/`struct{}`.
      let j = p + 1;
      const use = text.slice(j, j + 24).match(/^\s*use\s*\(/);
      if (use) { j += use[0].length - 1; for (let ud = 0; j < text.length; j++) { if (text[j] === '(') ud++; else if (text[j] === ')' && --ud === 0) { j++; break; } } }
      for (; j < text.length && j < p + 200; j++) {
        if (text[j] === '{') { if (/(?:interface|struct)\s*$/.test(text.slice(Math.max(0, j - 12), j))) { j = blockEnd(text, j); continue; } break; }
        if (text[j] === '\n' && /^\s*$/.test(text.slice(p + 1, j))) break;
      }
      const body = text[j] === '{' ? bodyAt(j, depth) : null;
      if (body) return body;
      continue;
    }
    if (c === '|' && depth >= 1 && /[(,]\s*(?:move\s+)?$/.test(text.slice(Math.max(0, i - 8), i))) {
      const m = text.slice(i, i + 200).match(/^\|[^|]*\|\s*(?:->\s*[\w<>&' ]+?\s*)?(?=\{)/);
      if (m) { const body = bodyAt(i + m[0].length, depth); if (body) return body; }
    }
  }
  return null;
}

/** Swift closure parameters at the start of a block: `{ req in`, `{ (a, b) -> Bool in`, `{ [weak self] x in`. One line. */
export const SWIFT_CLOSURE_PARAMS = /^\s*?[ \t]*(?:\[[^\]\n]*\][ \t]*)?(?:(?:\([^()\n]*\)|[\w$]+(?:[ \t]*,[ \t]*[\w$]+)*)[ \t]*)?(?:async[ \t]+)?(?:throws[ \t]+)?(?:->[ \t]*[^\s{}]+[ \t]*)?(?<![\w$])in\b/;
/** The text of a statement's own lambda parameters at the start of a Kotlin block: `{ item ->` gives "item ->". */
const LAMBDA_PARAMS = /^\s*(?:\(?[\w$]+(?:\s*:\s*[\w<>?.]+)?(?:\s*,\s*[\w$]+(?:\s*:\s*[\w<>?.]+)?)*\)?|_)\s*->(?![^\n]*->)/;

/**
 * The arms of a Rust `match`, a Kotlin `when` or a C# `switch` expression: `pattern => value,` / `pattern -> value`.
 * Gives [{ pattern, body, bodyAt, at, end }] (offsets into `body`), or null when the block is not a list of arms.
 */
export function armsOf(body) {
  const arms = [];
  let i = 0;
  while (i < body.length) {
    while (i < body.length && /[\s,;]/.test(body[i])) i++;
    if (i >= body.length) break;
    const at = i;
    let depth = 0, arrow = -1, end = -1;
    for (; i < body.length; i++) {
      const c = body[i];
      if (c === '"' || c === "'" || c === '`') { i = skipQuoted(body, i); continue; }
      if (c === '(' || c === '[' || c === '{') { depth++; continue; }
      if (c === ')' || c === ']' || c === '}') {
        depth--;
        // A block arm `X => { ... }` may end without a comma.
        if (depth === 0 && c === '}' && arrow >= 0 && /^\{/.test(body.slice(arrow + 2).trimStart())) { i++; end = i; break; }
        continue;
      }
      if (depth !== 0) continue;
      if (arrow < 0 && (c === '=' || c === '-') && body[i + 1] === '>') { arrow = i; i++; continue; }
      if (arrow >= 0 && (c === ',' || c === ';')) { end = i; break; }
      if (arrow >= 0 && c === '\n') {
        const before = body.slice(arrow + 2, i).trim();
        let j = i + 1;
        while (j < body.length && /\s/.test(body[j])) j++;
        const nl = body.indexOf('\n', j);
        const after = body.slice(j, Math.min(j + 200, nl < 0 ? body.length : nl));
        if (before && !/[,(\[{+\-*/%&|^=<>?:.!]$/.test(before) && !/^[.)\]}+\-*/%&|^=<>?:,]/.test(after) && !/^else\b(?!\s*->|\s+if\b.*->)/.test(after)) { end = i; break; }
      }
    }
    if (end < 0) end = i;
    if (arrow < 0) return null;
    const pattern = body.slice(at, arrow).trim();
    let bodyAt = arrow + 2;
    while (bodyAt < end && /\s/.test(body[bodyAt])) bodyAt++;
    if (!pattern) return null;
    arms.push({ pattern, at, end, bodyAt, body: body.slice(bodyAt, end).trim() });
    i = end + 1;
  }
  return arms.length ? arms : null;
}
/** A match/when/switch-expression header: `match x {`, `when (x) {`, `when {`, `let y = match x {`, `x switch {`. */
const ARMS_HEAD = /(?:^|=\s*|return\s+)(?:[\w.]+\s+(?=switch))?(?:match\b\s*[^{\s][^{]*|when\s*(?:\([^{]*\))?|switch)\s*\{\s*$/;

/**
 * Statements of a brace body, each with its whole block read (every depth), and every clause that follows the first
 * block: else if, else, catch, finally. Nothing is summarized away. A function written inside a statement
 * (`useEffect(() => { … })`, `go func() { … }()`) has its own body read as the statement's children, and the arms of
 * a match/when are read one by one.
 */
/** A Java switch whose cases are `case X -> …`, as a statement or as a value. */
const JAVA_ARMS_HEAD = /(?:^|=\s*|\breturn\s+|\byield\s+)switch\s*\([^{]*\)\s*\{\s*$/;
/** True when the first label of a Java switch body is followed by `->`, not `:`. */
function javaArrows(body) {
  let depth = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '"' || c === "'") { i = skipQuoted(body, i); continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (depth === 0 && c === '-' && body[i + 1] === '>') return true;
    else if (depth === 0 && c === ':' && body[i + 1] !== ':' && body[i - 1] !== ':') return false;
  }
  return false;
}

/**
 * Where a statement's own block starts. For `if (…)`, `for (…)`, `while (…)`: the brace right after the header's
 * parentheses, or none (a brace-less body, whose braces belong to its one statement: `if (x) throw new E($"{a}")`).
 * Otherwise the first brace outside quotes.
 */
function blockOpen(text, head0) {
  if (/^(?:if|else\s+if|for|foreach|while|using|lock|fixed|switch|catch)\s*\(/.test(head0)) {
    const o = text.indexOf('(');
    const c = closeOf(text, o);
    if (c < 0) return text.indexOf('{');
    let j = c + 1;
    while (j < text.length && /\s/.test(text[j])) j++;
    if (text[j] === '{') return j;
    // The header goes on past its parentheses on the same line (`for (a, b) in xs {`, `if (a) && b {`): the brace
    // that ends that line opens the block.
    const nl = text.indexOf('\n', c);
    const line = text.slice(c + 1, nl < 0 ? text.length : nl);
    if (/^\s*(?:in|of|&&|\|\||and|or|[-+*/%<>=!])/.test(line) && /\{\s*$/.test(line)) return c + 1 + line.lastIndexOf('{');
    if (/^(?:if|else\s+if|for|foreach|while|using|lock|fixed)\s*\(/.test(head0)) return -1;
    return text.indexOf('{', j);
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'") { const nl = text.indexOf('\n', i); const e = text.indexOf("'", i + 1); if (e < 0 || (nl >= 0 && e > nl)) continue; }
    if (ch === '"' || ch === "'" || ch === '`') { i = skipQuoted(text, i); continue; }
    // Go composite literals in a header (`range []string{"a", "b"} {`) are values, not the block.
    if (ch === '{' && /(?:\[\d*\][\w.*]+|map\[[^\]]+\][\w.*[\]]+)\s*$/.test(text.slice(Math.max(0, i - 60), i))) { const c = closeOf(text, i); if (c > 0) { i = c; continue; } }
    if (ch === '{') return i;
  }
  return -1;
}

export function braceStatements(stmts, split = null) {
  return stmts.map((s) => {
    const text = s.text;
    const head0 = headLine(text);
    const lit = BLOCK_HEAD.test(head0) && !/^func\s*\(/.test(head0) ? null : fnLiteral(text);
    // The block is the first brace outside brackets: in Swift and C++ a condition can hold a closure or lambda
    // (`if let i = list.firstIndex(where: { $0 > 1 }) {`). (Other headers: see blockOpen.)
    let open = lit?.open ?? (LANG === 'swift' || (C_FAMILY.has(LANG) && !/^(?:if|else\s+if|for|while|switch|catch)\s*\(/.test(head0)) ? blockBrace(text) : C_FAMILY.has(LANG) ? cBlockOpen(text, head0) : blockOpen(text, head0));
    const lineAtPos = (pos) => { let n = s.line; for (let k = text.indexOf('\n'); k >= 0 && k < pos; k = text.indexOf('\n', k + 1)) n++; return n; };
    const read = (o, e) => {
      let from = o + 1;
      // Kotlin lambda parameters (`{ item ->`) name the item; they are not a step.
      // Swift closure parameters (`{ req in`, `{ (a, b) -> Bool in`) name what the closure is given; not a step.
      // (C and C++ have no such parameters: `{ prev->next = cur;` starts with a field, not a lambda's `prev ->`.)
      const params = C_FAMILY.has(LANG) ? null : text.slice(from, e).match(LANG === 'swift' ? SWIFT_CLOSURE_PARAMS : LAMBDA_PARAMS);
      if (params && !ARMS_HEAD.test(head0)) from += params[0].length;
      const body = e > from ? text.slice(from, e) : '';
      const base = s.start != null ? s.start + from : null;
      if (!body || !split) return [];
      const kids = split(body, lineAtPos(from)).map((c) => ({ text: c.text, line: c.line, endLine: c.endLine, ...(base != null && c.start != null ? { start: base + c.start, end: base + c.end } : {}) }));
      return braceStatements(kids, split);
    };
    // The arms of a match / when: each its own statement, with its value or block read inside it.
    const readArms = (o, e) => {
      const body = e > o ? text.slice(o + 1, e) : '';
      const arms = body ? armsOf(body) : null;
      if (!arms || !split) return null;
      return arms.map((a) => {
        const at = o + 1 + a.at, bodyAt = o + 1 + a.bodyAt, end = o + 1 + a.end;
        const pos = (p) => (s.start != null ? { start: s.start + p } : {});
        let kids = [];
        if (a.body.startsWith('{')) kids = read(bodyAt, blockEnd(text, bodyAt));
        else if (a.body) kids = braceStatements([{ text: a.body.replace(/,$/, ''), line: lineAtPos(bodyAt), endLine: lineAtPos(Math.max(bodyAt, end - 1)), ...(s.start != null ? { start: s.start + bodyAt, end: s.start + bodyAt + a.body.replace(/,$/, '').length } : {}) }], split);
        return { text: text.slice(at, end).trim(), arm: LANG === 'java' ? a.pattern.replace(/^case\s+/, '') : a.pattern, line: lineAtPos(at), endLine: lineAtPos(Math.max(at, end - 1)), ...pos(at), ...(s.start != null ? { end: s.start + end } : {}), inner: kids.length, children: kids };
      });
    };
    let children = [], inner = 0;
    const clauses = [];
    if (lit?.expr) {
      // An expression body (`useMemo(() => a * b, [a, b])`): the expression is the one thing it does.
      const [f, t] = lit.expr;
      const raw = text.slice(f, t);
      const lead = raw.length - raw.trimStart().length;
      const expr = raw.trim();
      if (expr) children = braceStatements([{ text: expr, line: lineAtPos(f + lead), endLine: lineAtPos(f + lead + expr.length - 1), ...(s.start != null ? { start: s.start + f + lead, end: s.start + f + lead + expr.length } : {}) }], split);
      inner = children.length;
      return { text, line: s.line, endLine: s.endLine, start: s.start, end: s.end, inner, children, fn: { depth: lit.depth, expr: true, after: text.slice(t) } };
    }
    if (open >= 0) {
      const end = blockEnd(text, open);
      if (!lit && (ARMS_HEAD.test(head0) || (LANG === 'java' && JAVA_ARMS_HEAD.test(head0) && /^\s*(?:case\b|default\b)/.test(text.slice(open + 1)) && javaArrows(text.slice(open + 1, end))))) {
        const arms = readArms(open, end);
        if (arms) return { text, line: s.line, endLine: s.endLine, start: s.start, end: s.end, inner: arms.length, children: arms, arms: true };
      }
      const body = end > open ? text.slice(open + 1, end) : '';
      inner = body ? body.split(/;|\n/).filter((l) => l.trim() && !/^[{}]$/.test(l.trim())).length : 0;
      children = read(open, end);
      // A classic switch: each `case X:` with the statements under it, so the switch is one question with one side
      // per case (consecutive labels share a side: `case 1: case 2:` is "When it is 1 or 2").
      // (C, C++, and Swift; the older readers keep a classic switch as a list of steps.)
      if (/^switch\b/.test(head0) && split && (C_FAMILY.has(LANG) || LANG === 'swift')) children = groupClassicCases(children, split);
      // `case 1: return go(a);` on one line: the label, then the statement it holds (never the label alone).
      else if (/^switch\b/.test(head0) && split) children = children.flatMap((k) => labelAndRest(k, split));
      let pos = end + 1;
      while (end >= 0) {
        const rest = text.slice(pos);
        const m = rest.match(/^\s*(else\s+if\b|elseif\b|elsif\b|else\b|catch\b|rescue\b|finally\b|ensure\b)/);
        if (!m) break;
        const kw = m[1].replace(/\s+/g, ' ');
        // A clause written without braces (`} else if (x)\n  y += 1;`, `} else return z;`): its one statement is
        // the rest of this statement. (Looking for the next `{` would take some later block for it, or drop it.)
        const kwEnd = pos + m[0].length;
        let hdrEnd = kwEnd, parenHead = false;
        if (/^(?:else if|elseif|elsif|catch)$/.test(kw)) { const po = kwEnd + text.slice(kwEnd).search(/\S/); if (text[po] === '(') { const pc = closeOf(text, po); if (pc > 0) { hdrEnd = pc + 1; parenHead = true; } } }
        const nb = text.slice(hdrEnd).search(/\S/);
        // (Only where braces are optional: Go, Rust, and Swift always write them, and their conditions have no brackets.)
        if (!/^(?:go|rust|swift)$/.test(LANG) && (kw === 'else' || parenHead) && nb >= 0 && text[hdrEnd + nb] !== '{' && kw !== 'catch' && !(kw === 'else' && /^if\b/.test(text.slice(hdrEnd + nb)))) {
          const at = hdrEnd + nb;
          const body = text.slice(at).replace(/[\s;]+$/, '');
          const head = text.slice(pos + m[0].length - m[1].length, hdrEnd).trim();
          const kids = split && body ? braceStatements([{ text: body, line: lineAtPos(at), endLine: lineAtPos(at + body.length - 1), ...(s.start != null ? { start: s.start + at, end: s.start + at + body.length } : {}) }], split) : [];
          clauses.push({ kind: /^(else if|elseif|elsif)$/.test(kw) ? 'elif' : kw === 'else' ? 'else' : kw === 'finally' || kw === 'ensure' ? 'finally' : 'catch', head, line: lineAtPos(pos + rest.indexOf(m[1])), children: kids });
          break;
        }
        const o = text.indexOf('{', pos + m[0].length);
        if (o < 0) break;
        const e = blockEnd(text, o);
        const clauseHead = text.slice(pos + m[0].length - m[1].length, o).trim();
        clauses.push({ kind: /^(else if|elseif|elsif)$/.test(kw) ? 'elif' : kw === 'else' ? 'else' : kw === 'finally' || kw === 'ensure' ? 'finally' : 'catch', head: clauseHead, line: lineAtPos(pos + rest.indexOf(m[1])), children: read(o, e) });
        if (e < 0) break;
        pos = e + 1;
      }
    }
    return { text, line: s.line, endLine: s.endLine, start: s.start, end: s.end, inner, children, ...(clauses.length ? { clauses } : {}), ...(lit ? { fn: { depth: lit.depth, after: text.slice(lit.close + 1), before: text.slice(0, lit.open) } } : {}) };
  });
}

/** blockOpen, with C++ attributes between the header and its block skipped: `if (x) [[unlikely]] {`. */
function cBlockOpen(text, head0) {
  const o = text.indexOf('(');
  const c = o >= 0 ? closeOf(text, o) : -1;
  const attr = c > 0 ? text.slice(c + 1).match(/^\s*\[\[[^\[\]]*\]\]\s*\{/) : null;
  return attr ? c + attr[0].length : blockOpen(text, head0);
}
/** The first `{` that is not inside parentheses or brackets (strings skipped), or -1. */
function blockBrace(text) {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') { i = skipQuoted(text, i); continue; }
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === '{' && depth <= 0) return i;
  }
  return text.indexOf('{');
}

/** A switch label and the statement after it on its own line, as two statements; anything else as it is. */
function labelAndRest(k, split) {
  const lab = k.arm == null ? caseLabelOf(k.text) : null;
  if (!lab || lab.restAt < 0) return [k];
  const rest = k.text.slice(lab.restAt).trim();
  const line = k.line + (k.text.slice(0, lab.restAt).match(/\n/g) || []).length;
  const label = k.text.slice(0, lab.restAt).trim();
  const at = (from, text) => (k.start != null ? { start: k.start + from, end: k.start + from + text.length } : {});
  return [{ text: label, line: k.line, endLine: k.line, ...at(0, label), inner: 0, children: [] },
    ...braceStatements([{ text: rest, line, endLine: k.endLine ?? line, ...at(lab.restAt, rest) }], split).flatMap((x) => labelAndRest(x, split))];
}

/** A `case X:` / `default:` label at the start of a statement: { pattern, restAt } (restAt: where code after it starts). */
function caseLabelOf(text) {
  const t = String(text);
  const lead = t.match(/^\s*(?:@unknown\s+)?(case\b|default\b)/); // (Swift `@unknown default:`)
  if (!lead) return null;
  let depth = 0;
  for (let i = lead[0].length; i < t.length; i++) {
    const c = t[i];
    if (c === '"' || c === "'" || c === '`') { i = skipQuoted(t, i); continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ':' && depth === 0) {
      if (t[i + 1] === ':' || t[i - 1] === ':' || t[i + 1] === '=') { i++; continue; } // (Go `case v := <-ch:`)
      if (lead[1] === 'default' && t.slice(lead[0].length, i).trim()) return null;
      let r = i + 1;
      while (r < t.length && /\s/.test(t[r])) r++;
      return { pattern: lead[1] === 'default' ? 'default' : t.slice(lead[0].length, i).trim(), restAt: r < t.length ? r : -1 };
    } else if (c === '-' && t[i + 1] === '>' && depth === 0) return null; // Java `case X ->` arms are read elsewhere
    else if (c === '\n' && depth === 0 && lead[1] === 'default') return null;
  }
  return null;
}

/** The statements of a switch body grouped under their case labels (see braceStatements). */
function groupClassicCases(kids, split) {
  if (!kids.some((k) => caseLabelOf(k.text))) return kids;
  const out = [];
  let cur = null;
  for (const k of kids) {
    const lab = caseLabelOf(k.text);
    if (!lab) {
      if (cur) { cur.children.push(k); cur.endLine = k.endLine ?? k.line; if (k.end != null) cur.end = k.end; } else out.push(k);
      continue;
    }
    // Code on the label's own line (`case 1: return "a";`) is the first statement of that case.
    let rest = null;
    if (lab.restAt >= 0) {
      const restText = k.text.slice(lab.restAt).trim();
      const line = k.line + (k.text.slice(0, lab.restAt).match(/\n/g) || []).length;
      rest = braceStatements([{ text: restText, line, endLine: k.endLine ?? line, ...(k.start != null ? { start: k.start + lab.restAt, end: k.start + lab.restAt + restText.length } : {}) }], split)[0];
    }
    const labelText = lab.restAt >= 0 ? k.text.slice(0, lab.restAt).trim() : k.text.trim();
    if (cur && !cur.children.length) {
      cur.patterns.push(lab.pattern);
      cur.text += `\n${labelText}`;
    } else {
      cur = { text: labelText, patterns: [lab.pattern], line: k.line, endLine: k.line, ...(k.start != null ? { start: k.start, end: k.start + labelText.length } : {}), children: [] };
      out.push(cur);
    }
    if (rest) { cur.children.push(rest); cur.endLine = k.endLine ?? k.line; if (k.end != null) cur.end = k.end; }
  }
  // C and C++: a case whose steps do not end in break, return, goto, continue, or throw carries on into the next one.
  if (C_FAMILY.has(LANG)) {
    const cases = out.filter((c) => c.patterns);
    for (let i = 0; i < cases.length - 1; i++) {
      const last = cases[i].children[cases[i].children.length - 1];
      if (last && !/(?:^|[;{}\s])(?:break|return\b[^;]*|goto\s+\w+|continue|throw\b[^;]*|(?:std::)?(?:exit|abort|_exit)\([^)]*\)|\[\[fallthrough\]\])\s*;?\s*\}?\s*$/.test(last.text.trim())) cases[i].fallsThrough = true;
    }
  }
  for (const c of out) {
    if (!c.patterns) continue;
    c.arm = c.patterns.includes('default') ? 'default' : c.patterns.join(', ');
    c.inner = c.children.length;
    delete c.patterns;
  }
  return out;
}

/** Top-level statements for an indentation body (Python) or depth body (Ruby). */
/** A Ruby pattern (`/\(/`, `%r{…}`), list (`%w[…]`), or character (`?(`) that starts at `i`: its last index, or -1. */
function rubyLiteralEnd(t, i) {
  if (t[i] !== '/' && t[i] !== '%' && t[i] !== '?') return -1;
  let b = i; // (where the spaces before it start)
  while (b > 0 && /\s/.test(t[b - 1])) b--;
  const starts = b === 0 || /[(,=~!|&{[;:?<>+*%-]/.test(t[b - 1]) || (b < i && /\b(?:if|unless|when|and|or|not|return|while|until|elsif|then|in|puts|yield)$/.test(t.slice(Math.max(0, b - 12), b)));
  if (t[i] === '/') {
    // (`split /x/`: a space before it and none after, following a name, is a pattern; `a / b` divides.)
    if (!starts && !((b < i && b > 0 && /[\w)\]]/.test(t[b - 1])) && /\S/.test(t[i + 1] || '') && t[i + 1] !== '=')) return -1;
    let set = false;
    for (let j = i + 1; j < t.length; j++) {
      if (t[j] === '\\') { j++; continue; }
      if (t[j] === '[') set = true; else if (t[j] === ']') set = false;
      else if (t[j] === '/' && !set) return j;
    }
    return -1;
  }
  let m;
  if (t[i] === '%' && starts && (m = /^%[rwWiIqQxs]?([([{<|!/])/.exec(t.slice(i)))) {
    const o = m[1], c = { __proto__: null, '(': ')', '[': ']', '{': '}', '<': '>' }[o] || o;
    let d = 1;
    for (let j = i + m[0].length; j < t.length; j++) {
      if (t[j] === '\\') { j++; continue; }
      if (t[j] === c && (c === o || --d === 0)) return j;
      if (t[j] === o && c !== o) d++;
    }
    return -1;
  }
  if (t[i] === '?' && starts && /^\?[^\s\w](?!\S)/.test(t.slice(i))) return i + 1;
  return -1;
}
/** Ruby code with the inside of each pattern, word list, and character blanked: their brackets and quotes are text. */
function withoutRubyLiterals(code) {
  const t = String(code);
  let out = '';
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '"' || c === "'") { const e = textEnd(t, i); if (e > 0) { out += t.slice(i, e + 1); i = e; continue; } }
    const e = rubyLiteralEnd(t, i);
    if (e > i) { out += '_'.repeat(e - i + 1); i = e; continue; }
    out += c;
  }
  return out;
}
/** The names of the Ruby texts a line opens (`<<~SQL`, `<<-'EOS'`, `<<RUBY`), in order. */
const heredocsIn = (line) => [...mapTexts(line, (q) => (/<<[~-]?$/.test(line.slice(0, line.indexOf(q))) ? q : q[0] + q[0])).matchAll(/(?:^|[\s(=,[])<<(?:[~-](["'`]?)([A-Za-z_]\w*)\1|(["'`]?)([A-Z_]\w*)\3)/g)].map((m) => m[2] ?? m[4]);
/** The triple quote a Python line leaves open (`s = """abc`), starting inside `open` when a line before left one; or null. */
export function tripleLeftOpen(text, open = null) {
  for (let i = 0; i < text.length; i++) {
    if (open) { const e = text.indexOf(open, i); if (e < 0) return open; i = e + 2; open = null; continue; }
    const c = text[i];
    if (c === '#') return null;
    if (c !== '"' && c !== "'") continue;
    if (text.startsWith(c.repeat(3), i)) { open = c.repeat(3); i += 2; continue; }
    for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++;
  }
  return open;
}

/**
 * Python lines that continue a statement (inside open brackets, or after a `\`) belong to the line that opened it:
 * `elif (\n  a\n  and b\n):` is one condition, not a question with "Calls and" inside it.
 */
function joinContinued(lines, { braces = true } = {}) {
  const out = [];
  let open = null, depth = 0, triple = null;
  for (const l of lines) {
    const t = String(l.text);
    if (l.doc && !open) { out.push(l); continue; } // a docstring, already one entry
    if (open) { open.text += `\n${t}`; open.endLine = l.endLine ?? l.line; }
    else { open = { ...l }; depth = 0; }
    let back = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      // Inside a text written over several lines ("""…"""): nothing counts until it closes.
      if (triple) { const e = t.indexOf(triple, i); if (e < 0) break; i = e + 2; triple = null; continue; }
      if (c === '#' && (braces || i === 0 || /\s/.test(t[i - 1]))) break;
      if (braces && (c === '"' || c === "'") && t.startsWith(c.repeat(3), i)) { triple = c.repeat(3); i += 2; continue; }
      if (!braces) { const e = rubyLiteralEnd(t, i); if (e > i) { i = e; continue; } }
      if (c === '"' || c === "'") { const q = c; for (i++; i < t.length && t[i] !== q; i++) if (t[i] === '\\') i++; continue; }
      if (c === '(' || c === '[' || (braces && c === '{')) depth++;
      else if (c === ')' || c === ']' || (braces && c === '}')) depth = Math.max(0, depth - 1);
    }
    back = /\\\s*$/.test(t);
    if (depth === 0 && !back && !triple) { out.push(open); open = null; }
  }
  if (open) out.push(open);
  return out;
}

export function indentStatements(body, { depthKey = 'indent' } = {}) {
  if (!body?.length) return [];
  // Drop multi-line docstrings first: everything between an opening and closing triple quote.
  const kept = [];
  let inDoc = null, docEntry = null, inText = null;
  for (let k = 0; k < body.length; k++) {
    const l = body[k];
    const t = l.text.trim();
    // A line of a text that a statement opened (`s = """abc`) is that text, never a docstring or a step.
    if (inText) { kept.push(l); inText = tripleLeftOpen(t, inText); continue; }
    if (inDoc) { docEntry.endLine = l.line; if (t.includes(inDoc)) inDoc = null; continue; }
    const q = (t.match(/^[rbuf]{0,2}("""|''')/) || [])[1];
    // Docstrings are kept as one entry so they count as read (skipped as documentation, not dropped).
    if (q) { const doc = { ...l, text: q, endLine: l.line, doc: true }; kept.push(doc); if (t.slice(t.indexOf(q) + 3).includes(q) === false) { inDoc = q; docEntry = doc; } continue; }
    kept.push(l);
    // Ruby `sql = <<~SQL` … `SQL`: the lines up to its name are that text, never steps.
    if (depthKey !== 'indent') for (const id of heredocsIn(t)) { const e = body.findIndex((x, n) => n > k && x.text.trim() === id); if (e > 0) { kept[kept.length - 1] = { ...l, endLine: body[e].line }; k = e; } }
    if (depthKey === 'indent') inText = tripleLeftOpen(t);
  }
  // (Ruby: a call written over lines, `Body.new(\n  a,\n  b\n)`, is one statement; its blocks are read by depth.)
  body = depthKey === 'indent' ? joinContinued(kept) : joinContinued(kept, { braces: false });
  if (!body.length) return [];
  const base = Math.min(...body.map((l) => l[depthKey] ?? 0));
  const out = [];
  for (let i = 0; i < body.length; i++) {
    const l = body[i];
    if ((l[depthKey] ?? 0) !== base) continue;
    let k = i + 1;
    while (k < body.length && (body[k][depthKey] ?? 0) > base) k++;
    const block = body.slice(i + 1, k);
    // Every depth is kept: the block's own statements, each with its own block (no level is folded away).
    const children = block.length ? indentStatements(block, { depthKey }) : [];
    out.push({ text: l.text, line: l.line, endLine: block.length ? block[block.length - 1].line : (l.endLine ?? l.line), inner: block.length, children });
  }
  return out;
}

