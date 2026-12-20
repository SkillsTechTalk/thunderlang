// thunder-model-v1: the one meaning that every Thunder view is drawn from. Things (classes), Data (records and
// choices), and members (actions, rules, steps, setup) with their flow as a graph, links between them, source lines,
// and everything Thunder could not read. Thunder pictures and Thunder Text are projections of this model; nothing in
// them may say more than the model does. Browser-safe: takes [{ path, source }].
import { contractText, RATTLE_NOTE } from './rattle.mjs';
import { sameNamespace } from './infra-k8s.mjs';
import { readScreens, screenText } from './screens.mjs';
import { readCode, INFRA_LANGUAGES } from './read.mjs';
import { readableLanguage, readingOf } from './read-repo.mjs';
import { plainFromReading, explainPlain } from './plain-contract.mjs';
import { visualFor, LEVELS, DOES } from './visual.mjs';
import { makeThingReaders } from './things-langs.mjs';
import { sqlThings } from './sql.mjs';
import { rThings } from './rlang.mjs';
import { psThings } from './powershell.mjs';
import { splitLogic, closeOf, isCodeWords, balancedText } from './faithful.mjs';
import { detailParts } from './meaning.mjs';
import { linkSystem, callsSummary } from './system.mjs';
import { accessFlow, ownershipWords } from './flow/access.mjs';

export const MODEL_SCHEMA = 'thunder-model-v1';
/**
 * Languages whose classes, records, and choices are read today. Others still get every function. Shell is not here
 * because it has no classes: a shell file is its functions and its top-level script.
 */
export const THING_LANGUAGES = ['python', 'typescript', 'javascript', 'java', 'csharp', 'kotlin', 'php', 'go', 'rust', 'rattle', 'ruby', 'sql', 'c', 'cpp', 'swift', 'r', 'powershell'];

/** Which part of the whole application a file describes (spec section 12). */
const CATEGORY = { __proto__: null, dockerfile: 'infrastructure', 'github-actions': 'delivery', terraform: 'infrastructure', bicep: 'infrastructure', kubernetes: 'infrastructure', 'docker-compose': 'infrastructure' };
const categoryOf = (language) => CATEGORY[language] ?? 'application';

const words = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase().trim();
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const stripQuotes = (v) => v.replace(/^[rbuf]*(["'`])(.*)\1$/s, '$2');

/** How a starting value reads: "3 unless told otherwise", "empty at first", "on shelf at first". */
function startValue(expr, params = {}) {
  const e = String(expr ?? '').trim();
  if (!e) return null;
  if (e in params) return params[e] != null ? `${startValue(params[e])?.replace(/ at first$/, '')} unless told otherwise` : 'given when it starts';
  if (/^(\[\]|\{\}|list\(\)|dict\(\)|set\(\)|new (Map|Set|Array)\(\)|\[\]\s*as\s+.+|array\(\)|new \w*(?:List|Map|Set|Dictionary|HashMap|HashSet|ArrayList|LinkedList)(?:<[^>]*>)?\(\)|(?:mutable)?(?:List|Map|Set|listOf|mapOf|setOf|mutableListOf|mutableMapOf|mutableSetOf|emptyList|emptyMap|arrayListOf)(?:<[^>]*>)?\(\)|(?:List|Set|Map)\.of\(\)|Vec::new\(\)|vec!\[\]|HashMap::new\(\)|String::new\(\)|\[\]\w+\{\}|make\(\[\][^)]*\)|new\(\)|Hash\.new|\{\s*\})$/.test(e)) return 'empty at first';
  if (/^\[\s*:\s*\]$/.test(e)) return 'empty at first'; // Swift: an empty lookup table
  if (/^(None|null|undefined|nil|NULL|nullptr|Option::None)$/.test(e)) return 'nothing at first';
  if (/^(True|true)$/.test(e)) return 'yes at first';
  if (/^(False|false)$/.test(e)) return 'no at first';
  if (/^-?\d+(\.\d+)?$/.test(e)) return `${e} at first`;
  // A typed number (C# 0.08m, Java 10L, 2.5f): the number, without its type letter.
  if (/^-?\d+(\.\d+)?(?:[mMfFdDlL]|[uU][lL]?|[lL][uU])$/.test(e)) return `${e.replace(/[a-zA-Z]+$/, '')} at first`;
  if (/^[rbuf]*["'`].*["'`]$/.test(e)) return `"${stripQuotes(e)}" at first`;
  const en = e.match(/^[A-Z]\w*(?:\.|::)([A-Z][A-Z0-9_]+|[A-Z][a-z]\w*)$/) || e.match(/^(?:[A-Z]\w*)?\.([a-z]\w*)$/); // Swift: .onShelf
  if (en) return `${words(en[1])} at first`;
  return 'worked out when it starts';
}

const KIND_WORDS = [
  [/^(int|float|number|double|long|short|decimal|Decimal|bigint|BigDecimal|BigInteger|Integer|Int|Long|Double|Float|Short|Byte|byte|uint|usize|isize|[iuf](?:8|16|32|64|128)|int(?:8|16|32|64)|uint(?:8|16|32|64)|float(?:32|64)|Number|U?Int(?:8|16|32|64)|UInt|CGFloat|Float(?:16|32|64|80))$/, 'a number'],
  [/^(str|string|String|text|&str|&'static str|char|Char|Character|rune)$/, 'words'],
  [/^(bool|boolean|Boolean|Bool)$/, 'yes or no'],
  [/^(date|datetime|Date|LocalDate|LocalDateTime|Instant|DateTime|DateTimeOffset|ZonedDateTime|time\.Time|NaiveDate|NaiveDateTime|DateTimeImmutable)$/, 'a date'],
];
function kindWords(type) {
  const t = String(type ?? '').trim();
  if (!t) return null;
  for (const [re, w] of KIND_WORDS) if (re.test(t)) return w;
  const list = t.match(/^(?:list|List|Array|Sequence|Iterable)\[(.+)\]$|^(?:Array|List|ArrayList|LinkedList|Vec|VecDeque|IList|IEnumerable|ICollection|IReadOnlyList|Collection|Set|HashSet|MutableList|MutableSet|Sequence|Iterable)<(.+)>$|^(.+)\[\]$|^\[\](.+)$/);
  if (list) { const inner = (list[1] || list[2] || list[3] || list[4]).trim(); return `a list of ${kindWords(inner)?.replace(/^an? /, '') ?? inner}s`.replace(/wordss$/, 'words').replace(/ys$/, 'ies').replace(/(yes or no)s$/, '$1 answers'); }
  const opt = t.match(/^Optional\[(.+)\]$|^(.+?)\s*\|\s*None$|^(.+?)\s*\|\s*(null|undefined)$|^(?:Option|Optional|Nullable)<(.+)>$|^(.+)\?$|^\*(\w+)$/);
  if (opt) { const inner = opt[1] || opt[2] || opt[3] || opt[5] || opt[6] || opt[7]; return `${kindWords(inner) ?? withArticle(inner)}, or nothing`; }
  const map = t.match(/^(?:Map|HashMap|Dictionary|IDictionary|MutableMap|BTreeMap|dict|Dict|Record)[<\[]/) || /^map\[/.test(t);
  if (map) return 'a lookup table';
  return /^[A-Z]/.test(t) ? withArticle(t) : null;
}

/** "a" or "an" by the sound of the word: an AgentCheckResult, an Order, a User, an Unknown, a Euro. */
export function withArticle(w) {
  const t = String(w);
  const an = /^(?:[AEIOaeio]|U(?:n|m|nd|tt|pp)|u(?:n|m)|[FHLMNRSX][A-Z0-9]|[fhlmnrsx](?=[A-Z0-9]))/.test(t) && !/^(?:Eu|eu|Uni|uni|Use|use|Usu|One|one|Ur)/.test(t);
  return `${an ? 'an' : 'a'} ${t}`;
}

/** C: a function belongs to a struct it takes first (`library_late_fee(const Library *lib, …)`) or is named after. */
const snakeOf = (t) => words(t.name).replace(/ /g, '_');
function cOwns(t, item) {
  const first = String(item.inputs?.[0]?.type ?? '').replace(/\s+/g, '');
  const names = [t.name, t.tag].filter(Boolean);
  if (names.some((n) => first === n || first === `${n}*`)) return true;
  return [snakeOf(t), t.tag].filter(Boolean).some((n) => String(item.name).toLowerCase().startsWith(`${String(n).toLowerCase()}_`));
}
function cShortName(t, name) {
  for (const n of [snakeOf(t), t.tag].filter(Boolean)) if (String(name).toLowerCase().startsWith(`${String(n).toLowerCase()}_`) && name.length > n.length + 1) return name.slice(n.length + 1);
  return name;
}

const THING_HELPERS = { words: (x) => words(x), kindWords: (x) => kindWords(x), startValue: (x, p) => startValue(x, p) };
const thingsFor = makeThingReaders(THING_HELPERS);

// ── Things: classes, records, and choices ───────────────────────────────────────────────────────────

function pythonThings(src, file) {
  const lines = src.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)class\s+(\w+)\s*(?:\(([^)]*)\))?\s*:/);
    if (!m) continue;
    const indent = m[1].length;
    const decorators = [];
    for (let k = i - 1; k >= 0 && /^\s*@/.test(lines[k]); k--) decorators.unshift(lines[k].trim());
    let end = i;
    for (let j = i + 1; j < lines.length; j++) {
      if (!lines[j].trim() || /^\s*#/.test(lines[j])) continue;
      if (lines[j].match(/^\s*/)[0].length <= indent) break;
      end = j;
    }
    const body = lines.slice(i + 1, end + 1);
    const bodyIndent = (body.find((l) => l.trim()) || '').match(/^\s*/)[0].length;
    const top = body.map((l, k) => ({ text: l, line: i + 2 + k })).filter((l) => l.text.trim() && l.text.match(/^\s*/)[0].length === bodyIndent);
    const bases = (m[3] || '').split(',').map((b) => b.trim());
    const isEnum = bases.some((b) => /(^|\.)(Enum|IntEnum|StrEnum|Flag)$/.test(b));
    const isRecord = !isEnum && (decorators.some((d) => /@(dataclasses\.)?dataclass\b|@attr\.s\b|@define\b/.test(d)) || bases.some((b) => /(BaseModel|NamedTuple|TypedDict|Schema)$/.test(b)));
    const docLine = top[0] && top[0].text.trim().match(/^[rRuU]?("""|'''|"|')(.*?)(\1)?$/);
    const doc = docLine ? (docLine[3] ? docLine[2].trim() : docLine[2].trim()) || null : null;
    const thing = { kind: isEnum ? 'choices' : isRecord ? 'record' : 'thing', name: m[2], file, lines: [i + 1, end + 1], indent, ...(doc ? { doc } : {}), knows: [], choices: [] };
    for (const l of top) {
      const t = l.text.trim();
      if (/^(def|async def|class|@|"""|'''|#)/.test(t)) continue;
      let f;
      if (isEnum && (f = t.match(/^([A-Z][A-Z0-9_]*)\s*=\s*(.+)$/))) thing.choices.push(/^[rbuf]*["']/.test(f[2]) ? stripQuotes(f[2].trim()) : words(f[1]));
      else if ((f = t.match(/^(\w+)\s*:\s*([^=]+?)(?:\s*=\s*(.+))?$/))) thing.knows.push({ name: f[1], label: words(f[1]), kind: kindWords(f[2]), start: f[3] ? startValue(f[3]) : null, line: l.line });
    }
    // Facts set when a Thing starts: self.x = ... inside __init__.
    const init = body.findIndex((l) => /^\s*def\s+__init__\s*\(/.test(l));
    if (init >= 0) {
      const sig = body.slice(init).join('\n').match(/def\s+__init__\s*\(([^)]*)\)/s);
      const params = {};
      for (const p of (sig?.[1] || '').split(',').map((x) => x.trim()).filter((x) => x && x !== 'self')) {
        const pm = p.match(/^(\w+)(?:\s*:\s*[^=]+)?(?:\s*=\s*(.+))?$/);
        if (pm) params[pm[1]] = pm[2] ?? null;
      }
      const initIndent = body[init].match(/^\s*/)[0].length;
      for (let k = init + 1; k < body.length; k++) {
        const ln = body[k];
        if (ln.trim() && ln.match(/^\s*/)[0].length <= initIndent) break;
        const a = ln.trim().match(/^self\.(\w+)\s*(?::\s*([^=]+))?=\s*(.+)$/);
        if (a && !thing.knows.some((x) => x.name === a[1])) {
          // The parameter's declared type, when the value is a plain parameter name (never code in a pattern).
          const pType = /^\w+$/.test(a[3].trim()) ? (sig?.[1] || '').match(new RegExp(`\\b${a[3].trim()}\\s*:\\s*([\\w\\[\\]. |]+)`))?.[1] : undefined;
          thing.knows.push({ name: a[1], label: words(a[1]), kind: kindWords(a[2] || pType) ?? (/^\[/.test(a[3]) ? 'a list' : null), start: startValue(a[3], params), line: i + 2 + k });
        }
      }
    }
    out.push(thing);
  }
  return out;
}

function braceEnd(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    // Comments are skipped: an apostrophe in `// it's` is not the start of a string.
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); if (e < 0) return -1; i = e; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); if (e < 0) return -1; i = e + 1; continue; }
    if (c === '"' || c === "'" || c === '`') { const q = c; for (i++; i < src.length && src[i] !== q && (q === '`' || src[i] !== '\n'); i++) if (src[i] === '\\') i++; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return -1;
}
const lineOf = (src, idx) => src.slice(0, idx).split('\n').length;

function tsThings(src, file) {
  const out = [];
  const re = /(?:^|\n)[ \t]*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(class|interface|enum)\s+(\w+)[^{]*\{/g;
  let m;
  while ((m = re.exec(src))) {
    const open = m.index + m[0].length - 1;
    const close = braceEnd(src, open);
    if (close < 0) continue;
    const body = src.slice(open + 1, close);
    const startLine = lineOf(src, m.index + (m[0].startsWith('\n') ? 1 : 0));
    const before = src.slice(0, m.index).split('\n').slice(-4).join('\n');
    const docm = before.match(/\/\*\*([\s\S]*?)\*\/\s*$/);
    const doc = docm ? docm[1].split('\n').map((l) => l.replace(/^\s*\*\s?/, '').trim()).filter((l) => l && !l.startsWith('@')).join(' ') || null : null;
    const thing = { kind: m[1] === 'enum' ? 'choices' : m[1] === 'interface' ? 'record' : 'thing', name: m[2], file, lines: [startLine, lineOf(src, close)], ...(doc ? { doc } : {}), knows: [], choices: [] };
    if (m[1] === 'enum') {
      for (const part of body.split(',')) { const e = part.trim().match(/^(\w+)(?:\s*=\s*(.+))?$/s); if (e) thing.choices.push(e[2] && /^["'`]/.test(e[2].trim()) ? stripQuotes(e[2].trim()) : words(e[1])); }
    } else {
      // Only the class's own lines, not the bodies of its methods.
      let depth = 0, own = '';
      for (const c of body) { if (c === '{') depth++; if (depth === 0) own += c; if (c === '}') depth--; }
      const ownLines = own.split(/[;\n]/).map((l) => l.trim()).filter(Boolean);
      for (const l of ownLines) {
        const f = l.match(/^(?:(?:public|private|protected|readonly|static|declare)\s+)*(\w+)(\?)?\s*:\s*([^=]+?)(?:\s*=\s*(.+))?$/) || l.match(/^(?:(?:public|private|protected|readonly|static)\s+)*(\w+)()\s*=\s*(.+)$/);
        if (!f || /\(/.test(f[1])) continue;
        const hasType = f.length > 4 && f[3] && !l.match(/^(?:(?:public|private|protected|readonly|static)\s+)*\w+\s*=/);
        thing.knows.push({ name: f[1], label: words(f[1]), kind: hasType ? kindWords(f[3]) : null, start: hasType ? (f[4] ? startValue(f[4]) : null) : startValue(f[3]), line: null });
      }
      const ctor = body.match(/constructor\s*\(([^)]*)\)\s*\{/);
      if (ctor) {
        const params = {};
        for (const p of ctor[1].split(',').map((x) => x.trim()).filter(Boolean)) { const pm = p.match(/^(?:(?:public|private|protected|readonly)\s+)*(\w+)\??(?:\s*:\s*[^=]+)?(?:\s*=\s*(.+))?$/); if (pm) params[pm[1]] = pm[2] ?? null; }
        const cOpen = body.indexOf('{', ctor.index + ctor[0].length - 1);
        const cBody = body.slice(cOpen + 1, braceEnd(body, cOpen));
        for (const a of cBody.matchAll(/this\.(\w+)\s*=\s*([^;\n]+)/g)) {
          if (!thing.knows.some((x) => x.name === a[1])) thing.knows.push({ name: a[1], label: words(a[1]), kind: null, start: startValue(a[2], params), line: null });
          else { const k = thing.knows.find((x) => x.name === a[1]); if (!k.start) k.start = startValue(a[2], params); }
        }
      }
    }
    out.push(thing);
  }
  return out;
}

/**
 * JavaScript Things made by assignment rather than `class`: `Foo.prototype.bar = function` (with `function Foo()` as
 * how a new Foo starts) and an object given two or more methods (`res.json = function`, `res.send = function` for
 * `var res = Object.create(…)`). `exports`, `module`, `window`, and `this` are not Things.
 */
function jsAssignedThings(items, src, file, existing) {
  const groups = new Map();
  for (const it of items) {
    const a = String(it.assignedTo || '').match(/^([A-Za-z_$][\w$]*)\.(?:prototype\.)?([A-Za-z_$][\w$]*)$/);
    if (!a || /^(exports|module|window|global|globalThis|this|self|document|console|process)$/.test(a[1])) continue;
    const g = groups.get(a[1]) ?? { proto: false, items: [] };
    g.proto ||= /\.prototype\./.test(it.assignedTo);
    g.items.push(it);
    groups.set(a[1], g);
  }
  const out = [];
  for (const [name, g] of groups) {
    if (existing.some((t) => t.name === name)) continue;
    const ctor = g.proto && items.find((it) => it.name === name && !it.assignedTo && !it.callback && (it.kind === 'function' || it.kind === 'decision'));
    const declared = new RegExp(`(?:^|[^\\w$.])(?:var|let|const)\\s+${name.replace(/\$/g, '\\$')}\\s*=`).test(src);
    if (!(g.proto ? true : g.items.length >= 2 && declared)) continue;
    const lines = g.items.map((it) => it.line);
    const from = ctor?.line ?? Math.min(...lines);
    const thing = { kind: 'thing', name, file, lines: [from, Math.max(from, ...g.items.map((it) => it.anchor?.bodyLines?.[1] ?? it.line))], knows: [], choices: [], assigned: g.items.map((it) => `${it.name}:${it.line}`), spans: [...g.items, ...(ctor ? [ctor] : [])].map((it) => [it.line, it.anchor?.bodyLines?.[1] ?? it.line]), ...(ctor ? { ctor: `${ctor.name}:${ctor.line}` } : {}) };
    // What a new one knows: `this.x = …` in the constructor function.
    if (ctor?.anchor?.bodyLines) {
      const body = src.split('\n').slice(ctor.anchor.bodyLines[0] - 1, ctor.anchor.bodyLines[1]).join('\n');
      const params = Object.fromEntries((ctor.inputs || []).map((p) => [p.name, null]));
      for (const a of body.matchAll(/\bthis\.([A-Za-z_$][\w$]*)\s*=(?!=)\s*([^;\n]+)/g)) if (!thing.knows.some((k) => k.name === a[1])) thing.knows.push({ name: a[1], label: words(a[1]), kind: null, start: startValue(a[2].trim(), params), line: null });
    }
    out.push(thing);
  }
  return out;
}

// ── Flow: steps as a graph a person can follow ─────────────────────────────────────────────────────────

/**
 * What kind of step this is, in a kid's words: find, keep-only, check, calculate, save, send, ask, repeat, answer,
 * stop, or code (Thunder could not explain it). Shapes and colors key off this.
 */
export function stepDoes(step) {
  const s = step.says || '', c = step.callee || '';
  if (step.library && step.does) return step.does === 'calculate' ? 'calculate' : step.does === 'check' ? 'check' : step.does;
  if (step.restates || step.kind === 'other') return 'code';
  if (step.kind === 'fail') return 'stop';
  if (step.redirect) return 'redirect';
  if (step.kind === 'loop') return 'repeat';
  if (step.kind === 'return') return 'answer';
  if (step.kind === 'check') return 'check';
  if (step.kind === 'branch') return 'decide';
  if (/^Writes to the database|^(Records|Stores|Adds to|Removes)/.test(s)) return 'save';
  if (/^(Sends an email|Announces an event|Writes a log|Writes a message|Writes an error message|Shows a message|Warns:)/.test(s)) return 'send';
  if (/^(Calls another service|Calls Stripe|Sends an? (?:GET|POST|PUT|PATCH|DELETE|HEAD) request)/.test(s)) return 'ask';
  if (/\b(filter|where|select|query|find|get|fetch|load|read|search|lookup|scalars|all)\b/i.test(c) || /the items in .* where|the first item in|the .* entry in|the .* with /.test(s)) return /\b(filter|where)\b/i.test(c) || / where /.test(s) ? 'keep-only' : 'find';
  if (step.kind === 'set') return 'calculate';
  return 'do';
}

/**
 * Quoted text ("…"), code (`…`), and placeholders («…») kept exactly as they are, while `fn` rewrites the words
 * between them.
 */
const outsideQuotes = (text, fn) => String(text).split(/("(?:\\.|[^"\\])*"|`[^`]*`|«[^»]*»)/).map((part, i) => (i % 2 ? part : fn(part))).join('');
/** "the book's status" for book.status; plain words for everything else. Quoted text is never rewritten. */
const possessive = (text) => outsideQuotes(text, possessiveWords);
const possessiveWords = (text) => String(text)
  .replace(/\b([a-z_][\w]*)\.([a-z_][\w]*)\b(?!\s*\()/gi, (m, a, b) => (/^(self|this)$/.test(a) ? `the ${words(b)}` : `the ${words(a)}'s ${words(b)}`))
  .replace(/\b([a-z]+(?:_[a-z0-9]+)+|[a-z]+(?:[A-Z][a-z0-9]*)+)\b/g, (m) => words(m)); // days_late, daysLate -> days late
/** An answer as words: NoFee -> "No fee", true -> "Yes". */
// (Quoted text is an answer as written: its case, signs, and spaces are kept.)
// (A short name that would split into one-letter pieces, such as NaN, is kept as written: "Na n" is not a word.)
const answerWords = (r) => (/^true$/i.test(r) ? 'Yes' : /^false$/i.test(r) ? 'No' : /^(["'`]).*\1$/s.test(String(r).trim()) ? String(r).trim() : /^[A-Za-z]{2,4}$/.test(String(r).trim()) && /[a-z][A-Z]|[A-Z][a-z]+[A-Z]/.test(String(r)) ? String(r).trim() : cap(words(r)));

/**
 * A branch as a question a kid can answer with yes or no, asked the positive way round. "If book.status is not on
 * shelf" becomes "Is the book's status on shelf?" with the Stop on the No side (flip). A call to a known rule is
 * asked by the rule's own name: "Can borrow?".
 */
export function askAsQuestion(step, ruleLabel) {
  // " is " inside quoted text or code is not the question's verb: those parts are held aside while the question is
  // shaped, then put back exactly as written.
  // "Running x works?": a command's success is the question; words inside it ("nvm is merged …") are not its verb.
  const run = String(step.says).match(/^If (not: )?([A-Z]?[a-z]+ing\b[^]* (?:works|fails))$/);
  if (run && !ruleLabel) return { text: `${cap(run[2])}?`, flip: !!run[1] };
  const held = [];
  const says = String(step.says).replace(/"(?:\\.|[^"\\])*"|`[^`]*`|«[^»]*»/g, (m) => (isCodeWords(String(step.says).replace(/^If (?:not: )?/, '')) ? m : `\u0001${held.push(m) - 1}\u0002`));
  const r = askWords({ ...step, says }, ruleLabel);
  // (Every text made from the held words gets them back: the question and both sides of `holds`, which a review quotes.)
  const back = (t) => String(t).replace(/\u0001(\d+)\u0002/g, (m, k) => held[Number(k)]);
  return { ...r, text: back(r.text), ...(r.holds ? { holds: { yes: back(r.holds.yes), no: back(r.holds.no) } } : {}) };
}
function askWords(step, ruleLabel) {
  let c = String(step.says).replace(/^If /, '').replace(/ \(\d+ steps? inside\)$/, '').trim();
  let flip = false;
  if (/^not: /.test(c)) { c = c.slice(5); flip = true; }
  // A step that is already worded as a question (infrastructure readers ask their own) is asked as it is.
  if (/\?$/.test(c) && !ruleLabel) return { text: c, flip };
  // The faithfulness gate gave the code back: ask the code itself, Yes when it is true.
  if (isCodeWords(c)) return { text: `${c}?`, flip, code: true };
  if (ruleLabel) {
    const negated = /^not\b|^!/.test(String(step.code || '').replace(/^\s*(?:if|guard|unless|elsif)\s*\(?\s*/, '')) || /\bnot\s+(self|this)\./.test(step.code || '') || /!\s*(this|self)\./.test(step.code || '');
    // The negation is read from the code alone; the step's wording may already say "not" for the same reason.
    // (Swift `guard x else { return }` and Ruby `unless x` take their steps when x does not hold.)
    const outer = /^\s*(?:guard|unless)\b/.test(String(step.code || '')) || (/\bunless\b/.test(String(step.code || '')) && /^If not: /.test(String(step.says || '')));
    return { text: `${ruleLabel.replace(/\?$/, '')}?`, flip: negated !== outer };
  }
  let m;
  // A compound condition (a and b, a or not b) is asked as written: turning one part positive would flip the
  // whole question and put the Stop on the wrong side.
  if (compoundWords(c)) return { text: `${cap(possessive(c))}?`, flip, holds: { yes: possessive(c), no: `it is not true that ${possessive(c)}` } };
  if ((m = c.match(/^not \((.+)\)$/)) && closeOf(c, 4) === c.length - 1) return { text: `${cap(possessive(m[1]))}?`, flip: !flip };
  if ((m = c.match(/^not (.+)$/))) { c = m[1]; flip = !flip; }
  if (compoundWords(c)) return { text: `Not ${possessive(c)}?`, flip: !flip };
  // `holds`: what is true on each side, as a statement ("the x header is not the KEY setting"), for sentences such
  // as a review's "Now stops with 403 when …". Only where the question splits cleanly into a subject and the rest.
  const is = (a, b) => ({ yes: `${possessive(a)} is ${possessive(b)}`, no: `${possessive(a)} is not ${possessive(b)}` });
  const has = (a, b) => ({ yes: `${possessive(a)} has ${b}`, no: `${possessive(a)} has no ${b}` });
  // (The subject of "is" must be whole: in `(a is not 0) is not (b is not 0)` the first "is not" is inside brackets,
  // and turning that round would flip the question. A comparison of comparisons is asked as written.)
  if (/[()]/.test(c) && !balancedText(c.split(/ is | has /)[0])) return { text: `${cap(possessive(c))}?`, flip };
  if ((m = c.match(/^(.+?) is not (.+)$/))) return { text: `Is ${possessive(m[1])} ${possessive(m[2])}?`, flip: !flip, holds: is(m[1], m[2]) };
  if ((m = c.match(/^(.+?) has no (.+)$/))) return { text: `Does ${possessive(m[1])} have ${m[2]}?`, flip: !flip, holds: has(m[1], m[2]) };
  if ((m = c.match(/^(.+?) is (.+)$/))) return { text: `Is ${possessive(m[1])} ${possessive(m[2])}?`, flip, holds: is(m[1], m[2]) };
  if ((m = c.match(/^(.+?) has (.+)$/))) return { text: `Does ${possessive(m[1])} have ${m[2]}?`, flip, holds: has(m[1], m[2]) };
  return { text: `${cap(possessive(c))}?`, flip };
}

/** True when words join two or more conditions with and / or outside brackets. */
function compoundWords(c) {
  const parts = splitLogic(String(c).replace(/`[^`]*`/g, 'Q').replace(/"[^"]*"/g, 'Q').replace(/'/g, ''));
  return !parts || parts.terms.length > 1;
}

/** A rule's own picture: each rule asked in order, the first Yes gives its answer, otherwise the fallback. */
export function ruleFlow(item, start) {
  const nodes = [], edges = [];
  let n = 0;
  const node = (kind, text, extra = {}) => { const id = `n${n++}`; nodes.push({ id, kind, text, row: nodes.length, explained: true, ...extra }); return id; };
  let prev = node('start', start, { lane: 0, does: 'start' });
  let label;
  for (const r of item.rules || []) {
    const d = node('decision', `${cap(possessive(r.says ?? r.when))}?`, { lane: 0, line: r.line, does: 'decide' });
    edges.push({ from: prev, to: d, ...(label ? { label } : {}) });
    const out = node('end', answerWords(r.result), { lane: 1, line: r.line, does: 'answer', answer: true, value: r.result });
    edges.push({ from: d, to: out, label: 'yes' });
    prev = d; label = 'no';
  }
  if (item.otherwise) {
    const o = node('end', answerWords(item.otherwise.result), { lane: 0, line: item.otherwise.line, does: 'answer', answer: true, otherwise: true, value: item.otherwise.result });
    edges.push({ from: prev, to: o, ...(label ? { label } : {}) });
  }
  // As a tree: each question's Yes gives its answer, its No asks the next question (or gives the fallback).
  const decisions = nodes.filter((x) => x.kind === 'decision');
  const answers = nodes.filter((x) => x.answer && !x.otherwise);
  const fallback = nodes.find((x) => x.otherwise);
  const chain = (i) => (i < decisions.length ? [{ id: decisions[i].id, yes: [{ id: answers[i].id }], no: chain(i + 1) }] : fallback ? [{ id: fallback.id }] : []);
  return { nodes, edges, blocks: chain(0) };
}

// A node's `detail` (what the short words leave out) is worked out the first time it is read — by Details, the full
// Thunder Text, or a serializer — not for every node of every flow. It is an ordinary enumerable field once read.
const DETAIL_OF = Symbol('detail of');
function lazyDetail(nd, step) {
  Object.defineProperty(nd, 'detail', {
    enumerable: true, configurable: true,
    get() {
      const parts = detailParts(step);
      const value = parts.length ? parts.map((x) => `${x.label}: ${x.text}`).join('; ') : undefined;
      Object.defineProperty(nd, 'detail', { value, enumerable: value !== undefined, writable: true, configurable: true });
      return value;
    },
  });
}

/** The ids of every node inside an inner function (a callback, a closure): its endings are its own. */
function nestedIds(blocks) {
  const ids = new Set();
  const walk = (list, inside) => {
    for (const b of list || []) {
      if (inside) ids.add(b.id);
      walk(b.yes, inside); walk(b.no, inside); walk(b.each, inside); walk(b.body, inside || !!b.nested);
      for (const c of b.cases || []) walk(c.blocks, inside);
      for (const h of b.handlers || []) walk(h.blocks, inside);
      walk(b.always?.blocks, inside);
    }
  };
  walk(blocks, false);
  return ids;
}

/** Turn steps into nodes and edges. Deterministic; nothing is added that the steps do not say. */
export function flowOf(steps, { start = 'Start', memberIndex = new Map(), memberLabel = new Map(), takes = [] } = {}) {
  const nodes = [], edges = [];
  let n = 0;
  const node = (kind, text, extra = {}) => {
    const id = `n${n++}`;
    const { [DETAIL_OF]: of, ...rest } = extra;
    const nd = { id, kind, text, ...rest };
    // `explained`: false for every node shown as code ("code, not explained"), with `notExplainedWhy` when known.
    nd.explained = !(kind === 'code' || nd.code || rest.explained === false);
    if (nd.explained) delete nd.notExplainedWhy;
    else if (!nd.notExplainedWhy) nd.notExplainedWhy = 'the reader did not recognize this form';
    if (of) lazyDetail(nd, of);
    nodes.push(nd);
    return id;
  };
  const connect = (open, to) => { for (const o of open) edges.push({ from: o.id, to, ...(o.label ? { label: o.label } : {}), ...(o.text ? { text: o.text } : {}) }); };
  // The first call in the step to another member of this file: self.can_borrow(...), delivery_fee(...), this.lateFee(...).
  // A method called on some other object (`console.error(…)`, `other.fillBuffer(…)`) is not this file's member.
  const usesOf = (st) => {
    for (const c of String(st.code || '').matchAll(/(?:\b(?:self|this)\.|(?<![\w$.]))([A-Za-z_]\w*)\s*\(/g)) {
      // (A name it is given, `save` in `go(save)`, is not the member with that name.)
      if (takes.includes(c[1]) && !/^(?:self|this)\./.test(c[0])) continue;
      const id = memberIndex.get(c[1].toLowerCase());
      if (id) return id;
    }
    // Shell and PowerShell call a function without parentheses: the step names it as its callee.
    if (st.callee && /^[\w-]+$/.test(st.callee) && !takes.includes(st.callee)) return memberIndex.get(String(st.callee).toLowerCase()) ?? null;
    return null;
  };
  // A question is asked by a rule's own name only when the condition is that call and nothing else
  // (`if (!canBorrow(x))`), never when the call is one part of a bigger condition.
  const askedByRule = (st) => {
    const cond = String(st.cond ?? '').trim().replace(/^\((.*)\)$/, '$1');
    const m = cond.match(/^(?:!\s*|not\s+)?(?:(?:self|this)\.)?[A-Za-z_]\w*\s*\(/);
    return !!m && closeOf(cond, m[0].length - 1) === cond.length - 1;
  };
  // walk returns { open, blocks }: open = edges still waiting for the next node; blocks = the same nodes as a tree
  // (each question with its yes and no sides, loops with their body, try with its handlers and always), which is
  // what the picture and Thunder Text are drawn from. The edges are the same flow as a graph, for other tools.
  const walk = (list, open, lane) => {
    const blocks = [];
    for (const st of list) {
      const does = stepDoes(st);
      // Every node keeps its step's meaning tree (`expr`) and, when the short words leave something out, `detail`:
      // the rest, one level down ("with: order, { validate: false }"). Details and the full Thunder Text show it.
      const base = { line: st.line, lane, does, ...(st.explained === false ? { explained: false, ...(st.notExplainedWhy ? { notExplainedWhy: st.notExplainedWhy } : {}) } : {}), ...(st.codeWords ? { code: true } : {}), ...(st.sendsBack ? { sendsBack: true } : {}), ...(usesOf(st) ? { uses: usesOf(st) } : {}), ...(st.expr ? { expr: st.expr, [DETAIL_OF]: { says: st.says, kind: st.kind, code: st.code, restates: st.restates, expr: st.expr } } : {}) };
      // A choice among several cases (switch, when, match, select): one question with one side per case.
      const arms = st.kind === 'branch' && st.children?.length && st.children.every((c) => c.kind === 'check' && c.caseLabel) ? st.children : null;
      if (arms) {
        const d = node('decision', st.says.replace(/\?$/, ''), { ...base, cases: true });
        connect(open, d);
        const cases = [];
        let after = [];
        for (const arm of arms) {
          const label = arm.says;
          const w = walk(arm.children || [], [{ id: d, label: 'case', text: label }], lane + 1);
          cases.push({ label, line: arm.line, blocks: w.blocks });
          after = [...after, ...w.open];
        }
        // An else after the cases (Ruby `case … else`) is the last case.
        if (st.otherwise?.length) {
          const w = walk(st.otherwise, [{ id: d, label: 'case', text: 'Otherwise' }], lane + 1);
          cases.push({ label: 'Otherwise', line: st.otherwiseLine ?? st.otherwise[0].line, blocks: w.blocks });
          after = [...after, ...w.open];
        }
        // With no "Otherwise", a value that matches no case carries straight on.
        if (!st.otherwise?.length && !arms.some((a) => /^(Otherwise|If none is ready yet|Default)\b/i.test(a.says))) after.push({ id: d, label: 'case', text: 'None of these' });
        blocks.push({ id: d, cases });
        open = after;
        continue;
      }
      if (st.kind === 'branch') {
        const { text, flip, code, holds } = askAsQuestion(st, base.uses && askedByRule(st) && memberLabel.get(base.uses));
        const [into, past] = flip ? ['no', 'yes'] : ['yes', 'no'];
        // whenTrue: the side the code takes when its condition holds (No when the question is asked the positive way
        // round of a negated condition). Proof by running checks each side against what a run actually did.
        const d = node('decision', text, { ...base, whenTrue: into, ...(code || st.unread ? { code: true } : {}), ...(holds && !code && !st.unread ? { holds } : {}) });
        connect(open, d);
        const inside = walk(st.children || [], [{ id: d, label: into }], lane + 1);
        // The other side of the question: its else (or else-if chain) when the code has one.
        const other = st.otherwise?.length ? walk(st.otherwise, [{ id: d, label: past }], lane + 1) : { open: [{ id: d, label: past }], blocks: [] };
        blocks.push({ id: d, [into]: inside.blocks, [past]: other.blocks });
        open = [...other.open, ...inside.open];
      } else if (st.kind === 'loop' && !st.children?.length) {
        // A loop whose body was not read is shown as its code, not as an empty "For each".
        const k = node('code', st.code ?? st.says, { ...base, does: 'code' });
        connect(open, k);
        open = [{ id: k }];
        blocks.push({ id: k });
      } else if (st.kind === 'loop') {
        const l = node('loop', st.says, base);
        connect(open, l);
        const body = walk(st.children || [], [{ id: l, label: 'each' }], lane + 1);
        for (const b of body.open) edges.push({ from: b.id, to: l, label: 'next' });
        blocks.push({ id: l, each: body.blocks });
        open = [{ id: l, label: 'done' }];
        if (st.otherwise?.length) {
          // Python `for … else:` / `while … else:` runs only when the loop was not left early.
          const e = node('step', 'If it did not leave the loop early', { line: st.otherwiseLine ?? st.otherwise[0].line, lane, does: 'do' });
          connect(open, e);
          const w = walk(st.otherwise, [{ id: e }], lane + 1);
          blocks.push({ id: e, body: w.blocks });
          open = w.open;
        }
      } else if (st.kind === 'fail') {
        const sn = node('stop', st.says.replace(/^Fails with /, 'Stop: '), base);
        connect(open, sn);
        blocks.push({ id: sn });
        open = [];
      } else if (st.kind === 'return' && !open.length && /^Stops here$/.test(st.says)) {
        // `res.status(403).json(...); return` — the bare return only ends the path the Stop already ended.
        continue;
      } else if (st.kind === 'return') {
        const e = node('end', st.restates ? st.code : st.says.replace(/^Returns /, 'Gives back '), { ...base, ...(st.restates ? { code: true } : {}) });
        connect(open, e);
        blocks.push({ id: e });
        open = [];
      } else if (st.kind === 'try') {
        // Try: the normal path; each "If X goes wrong" handler beside it; "Always, at the end" after both.
        const t = node('step', st.says, base);
        connect(open, t);
        const body = walk(st.children || [], [{ id: t }], lane);
        let after = body.open;
        if (st.otherwise?.length) {
          // Python `try … else:` — steps that run only when nothing went wrong in the tried steps (their own errors
          // are not handled here). Drawn at the end of the tried steps, on the path where nothing failed.
          const e = node('step', 'If nothing went wrong', { line: st.otherwiseLine ?? st.otherwise[0].line, lane, does: 'do' });
          connect(after, e);
          const w = walk(st.otherwise, [{ id: e }], lane + 1);
          body.blocks.push({ id: e, body: w.blocks });
          after = w.open;
        }
        const handlers = [];
        for (const h of st.handlers || []) {
          const hn = node('decision', `${h.says}?`, { line: h.line, lane: lane + 1, does: 'decide', handler: true, ...(h.expr ? { expr: h.expr } : {}) });
          edges.push({ from: t, to: hn, label: 'error' });
          const hw = walk(h.steps, [{ id: hn, label: 'yes' }], lane + 1);
          handlers.push({ id: hn, blocks: hw.blocks });
          after = [...after, ...hw.open];
        }
        let always = null;
        if (st.always) {
          const an = node('step', 'Always, at the end', { line: st.always.line, lane, does: 'do', always: true });
          connect(after, an);
          const aw = walk(st.always.steps, [{ id: an }], lane);
          always = { id: an, blocks: aw.blocks };
          after = aw.open;
        }
        blocks.push({ id: t, body: body.blocks, ...(handlers.length ? { handlers } : {}), ...(always ? { always } : {}) });
        open = after;
      } else {
        const k = node(does === 'code' ? 'code' : 'step', does === 'code' ? st.code ?? st.says : st.says, base);
        connect(open, k);
        open = st.jump ? [] : [{ id: k }];
        if (st.jump) nodes[nodes.length - 1].jump = st.jump;
        if (st.children?.length && st.nested) {
          // An inner function (a hook, a callback, go/defer, a closure) runs on its own: its steps are its own
          // sub-flow, and a return or stop inside it ends only that function. The outer flow carries on from here.
          const inner = walk(st.children, [{ id: k, label: 'nested' }], lane + 1);
          blocks.push({ id: k, body: inner.blocks, nested: true });
        } else if (st.children?.length) {
          const inner = walk(st.children, open, lane + 1);
          blocks.push({ id: k, body: inner.blocks });
          open = inner.open;
        } else blocks.push({ id: k });
      }
    }
    return { open, blocks };
  };
  const s0 = node('start', start, { lane: 0, does: 'start' });
  const { open, blocks } = walk(steps || [], [{ id: s0 }], 0);
  if (open.length) connect(open, node('end', 'Done', { lane: 0, does: 'answer' }));
  // Rows: order of first appearance, so the picture reads top to bottom like the code.
  nodes.forEach((x, i) => { x.row = i; });
  return { nodes, edges, blocks };
}

// ── The model ──────────────────────────────────────────────────────────────────────────────────────────

const idOf = (...parts) => parts.join('#').replace(/\s+/g, '');
/** Gives each id once: a second member with the same name on the same line gets ~2, so a link reaches the one it names. */
const onceEach = () => { const seen = new Map(); return (id) => { const n = (seen.get(id) ?? 0) + 1; seen.set(id, n); return n === 1 ? id : `${id}~${n}`; }; };

/**
 * Read files into the one Thunder model. Things come from classes in THING_LANGUAGES; every function in every
 * readable language becomes a member with its flow. Unknowns list what could not be read, so no view hides a gap.
 */
/**
 * What a person gives an action or function: its inputs, without framework plumbing (self, the request, a database
 * session), plus the facts a handler unpacks from the request: `const { slug, name } = request.body`,
 * `const { id } = req.params`, `{ email } = await request.json()`.
 */
function inputKindsOf(item) {
  const kinds = {};
  for (const p of item.inputs || []) {
    if (/^(self|this|cls)$/.test(p.name) || p.plumbing || !p.type) continue;
    const k = kindWords(p.type) ?? (/^[A-Z]\w*$/.test(String(p.type).trim()) ? `a ${String(p.type).trim()}` : null);
    if (k) kinds[words(p.name)] = k;
  }
  return Object.keys(kinds).length ? kinds : null;
}

/** The names a destructuring pattern takes: `{ a, b: { c, d }, ...rest }: T` -> a, c, d, rest. */
function destructuredNames(text) {
  const open = text.indexOf('{');
  const close = closeOf(text, open);
  if (close < 0) return [];
  const inner = text.slice(open + 1, close);
  const out = [];
  let d = 0, from = 0;
  const part = (x) => {
    const t = x.trim();
    if (!t) return;
    // `...props`: everything else it is given, under one name.
    if (/^\.\.\.[A-Za-z_$][\w$]*$/.test(t)) { out.push(t.slice(3)); return; }
    const m = t.match(/^([A-Za-z_$][\w$]*)\s*:\s*(\{[\s\S]*\})\s*(?:=.*)?$/);
    if (m) { out.push(...destructuredNames(m[2])); return; }
    const n = t.split(/[:=]/)[0].trim();
    if (/^[A-Za-z_$][\w$]*$/.test(n)) out.push(n);
  };
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if ('{[('.includes(c)) d++; else if ('}])'.includes(c)) d--;
    else if (c === ',' && d === 0) { part(inner.slice(from, i)); from = i + 1; }
  }
  part(inner.slice(from));
  return out;
}

function youGiveOf(item) {
  const given = (item.inputs || []).filter((p) => !/^(self|this|cls)$/.test(p.name) && !p.plumbing)
    // Destructured parameters (React props `{ userId, name }`) give each name.
    // Destructured parameters (React props `{ userId, name }`, `{ route: { href }, onClick }: Props`) give each name.
    .flatMap((p) => (/^\{/.test(String(p.name).trim()) ? destructuredNames(String(p.name).trim()) : /^\[/.test(String(p.name).trim()) ? destructuredNames(`{${String(p.name).trim().slice(1, -1)}}`) : [String(p.name).replace(/^\.\.\./, '')]))
    .map((n) => words(n)).filter(Boolean); // (`_`, a value the code ignores, is not something you give it)
  const codes = [];
  const walk = (steps) => { for (const s of steps || []) { if (s.code) codes.push(s.code); walk(s.children); walk(s.otherwise); } };
  walk(item.steps);
  for (const c of codes) {
    // Values read straight from the request: a header, a value in the address, or a field it was sent.
    for (const r of c.matchAll(/\b(?:req|request|ctx\.request|c\.req)\s*\.\s*headers\s*(?:\[\s*['"`]([^'"`]+)['"`]\s*\]|\.\s*get\(\s*['"`]([^'"`]+)['"`]\s*\))/g)) { const h = `the ${r[1] || r[2]} header`; if (!given.includes(h)) given.push(h); }
    // (Only in a web handler, where the request is plumbing; `request.body.locked` on a fetch Request is not a field.)
    if ((item.inputs || []).some((p) => !p.plumbing && /^(?:req|request)$/.test(p.name))) continue;
    for (const r of c.matchAll(/\b(?:req|request|ctx\.request|ctx|c\.req)\s*\.\s*(query|params|body)\s*(?:\.\s*([A-Za-z_][\w]*)|\[\s*['"`]([^'"`]+)['"`]\s*\])/g)) { const n = `${words(r[2] || r[3])} ${r[1] === 'body' ? '(sent in the request)' : '(in the address)'}`; if (!given.includes(n)) given.push(n); }
    const m = c.match(/^(?:const|let|var)\s*\{([^}]+)\}\s*=\s*\(?\s*(?:await\s+)?(?:req|request|ctx\.request|c\.req|event)\s*\.\s*(body|query|params|json\(\))/);
    const where = m ? (/^(query|params)$/.test(m[2]) ? ' (in the address)' : ' (sent in the request)') : '';
    if (!m) continue;
    for (const part of m[1].split(',')) {
      const name = part.split(/[:=]/)[0].replace(/^\.\.\./, '').trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name) && !given.includes(words(name) + where)) given.push(words(name) + where);
    }
  }
  return given;
}

/** The names one input brings in: `x`, or each name a pattern takes apart (`{ save, b: c, d = 1 }` -> save, c, d). */
const inputNames = (name) => {
  const t = String(name ?? '').trim();
  if (!/^[{[]/.test(t)) return [t.replace(/^[.*&$]+/, '')].filter(Boolean);
  return t.slice(1).replace(/[}\]]\s*$/, '').split(',').map((p) => /([\w$]+)\s*[}\]]*$/.exec(p.replace(/=.*$/s, '').trim())?.[1]).filter(Boolean);
};
/** The type a Go method is written for, from its first line: `func (a *Acc) Add(` -> "Acc". */
const goReceiver = (src, line) => (/^func\s*\(\s*\w*\s*\*?\s*(\w+)(?:\[[^\]]*\])?\s*\)/.exec(src.split('\n', line)[line - 1] ?? '') || [])[1] ?? null;
const dirOf = (p) => (String(p).includes('/') ? String(p).slice(0, String(p).lastIndexOf('/')) : '');

/**
 * Links whose other end is in another file, drawn once every file is read. Only exact matches: a Terraform address in
 * the same folder; a Dockerfile's image by its path; a Kubernetes address (in the same folder first, else the one
 * resource in the repository with it); a Kubernetes selector against the workloads whose pods carry those labels.
 * When more than one folder could be meant, nothing is drawn.
 */
function resolveAcrossFiles(pending, things, links, linkKeys) {
  const add = (p, to) => {
    const key = `${p.from}>${to}>${p.l.kind}>${p.l.line}`;
    if (to && to !== p.from && !linkKeys.has(key)) { linkKeys.add(key); links.push({ from: p.from, to, kind: p.l.kind, file: p.l.file, line: p.l.line }); }
  };
  const resources = things.filter((t) => t.kind === 'resource' && t.address);
  const byDirAddr = new Map(resources.map((t) => [`${dirOf(t.file)}|${t.address}`, t.id]));
  const byAddr = new Map();
  for (const t of resources) byAddr.set(t.address, [...(byAddr.get(t.address) ?? []), t]);
  const oneDir = (hits, dir) => {
    const here = hits.filter((t) => dirOf(t.file) === dir);
    if (here.length) return here;
    return new Set(hits.map((t) => dirOf(t.file))).size === 1 ? hits : [];
  };
  for (const p of pending) {
    const to = p.l.to;
    if (p.language === 'terraform') { add(p, byDirAddr.get(`${p.dir}|${to}`)); continue; }
    if (typeof to === 'string' && to.startsWith('image:')) { const hit = byAddr.get(to); if (hit?.length === 1) add(p, hit[0].id); continue; }
    if (p.l.selector) {
      const hits = resources.filter((t) => t.podLabels && sameNamespace(t.podLabels.ns, p.l.namespace) && Object.entries(p.l.selector).every(([k, v]) => t.podLabels.labels[k] === v));
      for (const t of oneDir(hits, p.dir)) add(p, t.id);
      continue;
    }
    const hits = p.l.sameFolder ? (byAddr.get(to) ?? []).filter((t) => dirOf(t.file) === p.dir) : oneDir(byAddr.get(to) ?? [], p.dir);
    if (hits.length === 1) add(p, hits[0].id);
  }
}

export function thunderModel(files, { name = 'app', keepItems = false } = {}) {
  const ownId = onceEach();
  const things = [], members = [], links = [], unknowns = [], fileInfo = [], permissions = [], settings = [], facts = [];
  const linkKeys = new Set(), pending = [];
  for (const f of files) {
    const language = readableLanguage(f.path, f.source);
    if (!language || !f.source) continue;
    let reading;
    try { reading = readingOf(f, language); } catch (e) { unknowns.push({ file: f.path, line: 1, why: `Could not read this file: ${e.message}` }); fileInfo.push({ path: f.path, language, category: categoryOf(language), skipped: `Could not read this file: ${e.message}` }); continue; }
    if (reading.skipped) { unknowns.push({ file: f.path, line: 1, why: reading.skipped }); fileInfo.push({ path: f.path, language, category: categoryOf(language), skipped: reading.skipped }); continue; }
    const infra = INFRA_LANGUAGES.includes(language) ? reading.infra : null;
    let fileThings = [];
    try { fileThings = infra ? infra.things.map((t) => ({ ...t, knows: t.knows.map((k) => ({ ...k })) })) : language === 'python' ? pythonThings(f.source, f.path) : language === 'typescript' || language === 'javascript' ? tsThings(f.source, f.path) : language === 'sql' ? sqlThings(f.source, f.path) : language === 'r' ? rThings(f.source, f.path, THING_HELPERS) : language === 'powershell' ? psThings(f.source, f.path, THING_HELPERS) : thingsFor(language, f.source, f.path); }
    catch (e) { unknowns.push({ file: f.path, line: 1, why: `Classes in this file could not be drawn as Things: ${e.message}` }); } // one file never stops the whole app
    if (language === 'typescript' || language === 'javascript') fileThings.push(...jsAssignedThings(reading.items, f.source, f.path, fileThings));
    // Shell has no classes at all, so a word like "class Foo" in a shell file is text, not a gap.
    if (!infra && !THING_LANGUAGES.includes(language) && language !== 'shell' && /\b(class|struct|record|enum|interface|data class)\s+[A-Z]/.test(f.source)) {
      unknowns.push({ file: f.path, line: 1, why: `Classes, records, and choices in ${language} are not drawn as Things yet; their functions are read.` });
    }
    for (const t of fileThings) { t.id = idOf(f.path, t.name); t.label = infra && t.label ? t.label : cap(words(t.name)); t.can = []; things.push(t); }
    const moduleDoc = language === 'python' ? (f.source.match(/^\s*(?:#.*\n|\s*\n)*[rRuU]?("""|''')([\s\S]*?)\1/)?.[2] ?? '').trim().split(/\n\s*\n/)[0].replace(/\s+/g, ' ') : '';
    const purpose = moduleDoc || reading.purpose || '';
    fileInfo.push({ path: f.path, language, category: categoryOf(language), ...(purpose ? { purpose } : {}) });
    if (infra) {
      permissions.push(...infra.permissions.map((x) => ({ ...x })));
      settings.push(...infra.settings.map((x) => ({ ...x })));
      facts.push(...infra.facts.map((x) => ({ ...x })));
      unknowns.push(...(infra.unknowns ?? []).map((x) => ({ ...x })));
    }

    const fns = reading.items.filter((i) => i.kind === 'function' || i.kind === 'decision');
    const declaredThing = (item) => fileThings.some((t) => !t.assigned && t.name === item.name && t.lines[0] === item.line);
    const fileMembers = fns.filter((item) => !declaredThing(item)).map((item) => {
      // The Thing a member belongs to: the type it is written in (or a Go/Rust/C++/Swift block of its methods), the
      // type it names (C++ Library::lateFee, Swift extension Library), or in C, the struct it takes or is named after.
      const inside = infra ? undefined : fileThings.filter((t) => !t.assigned && ((item.line > t.lines[0] && item.line <= t.lines[1]) || (t.memberRanges || []).some(([a, b]) => item.line >= a && item.line <= b))).sort((a, b) => b.lines[0] - a.lines[0])[0]
        ?? (item.qualifier ? fileThings.find((t) => !t.assigned && t.name === item.qualifier && t.kind !== 'choices') : undefined)
        ?? (language === 'c' ? fileThings.find((t) => !t.assigned && t.kind !== 'choices' && cOwns(t, item)) : undefined);
      // A JavaScript method given to a Thing by assignment (`Foo.prototype.bar = function`) belongs to it; its id stays
      // the one it had before it had an owner, so links and saved places still find it.
      const key = `${item.name}:${item.line}`;
      // (A callback or function written inside such a method belongs to the same Thing, as it would inside a class.)
      const owner = infra ? undefined : inside ?? fileThings.find((t) => t.assigned && (t.assigned.includes(key) || t.ctor === key || (!item.assignedTo && t.spans.some(([a, b]) => item.line > a && item.line <= b))));
      // C names a struct's functions after it (library_late_fee): the Thing's own name is left out of the label.
      const own = language === 'c' && owner ? cShortName(owner, item.name) : item.name;
      if (language === 'c' && owner && owner.kind === 'record') owner.kind = 'thing';
      const v = visualFor(item);
      const setup = (/^(__init__|constructor|init|New|__construct|initialize|new)$/.test(own) || (language === 'c' && /^(?:create|make|alloc)$/.test(own)) || (owner && item.name === owner.name)) && owner;
      const kind = language === 'github-actions' ? 'pipeline' : language === 'dockerfile' ? 'image-build' : setup ? 'setup' : v.element === 'action' ? 'action' : v.element === 'decision' ? 'rule' : v.element === 'not-read' ? 'not-read' : 'steps';
      const bodyEnd = item.endLine ?? item.anchor?.bodyLines?.[1] ?? Math.max(item.line, ...(item.rules || []).map((r) => r.line || 0), item.otherwise?.line || 0);
      let rule = null;
      if (kind === 'rule') { try { rule = plainFromReading(item); } catch { rule = null; } }
      const m = {
        id: ownId(idOf(f.path, inside?.name ?? '', item.name, item.line)), kind, name: item.name,
        label: setup ? `A new ${owner.label} starts with` : infra && item.label ? item.label : item.route?.path && item.name === `${item.route.method} ${item.route.path}` ? item.name /* a route keeps its address exactly: it is typed and searched as written */ : /^~/.test(item.name) ? 'Clean up' : cap(words(own.replace(/^__|__$/g, ''))),
        ...(owner ? { owner: owner.id } : {}), file: f.path, language, lines: [item.line, bodyEnd],
        ...(item.contract ? { contract: item.contract } : {}),
        ...(item.doc ? { doc: item.doc } : {}), ...(item.route ? { route: `${item.route.method} ${item.route.path}`.trim() } : {}), ...(item.when ? { when: item.when } : {}),
        ...(item.assignedTo ? { assignedTo: item.assignedTo } : {}), ...(item.callback ? { callback: true, ...(item.passedTo ? { passedTo: item.passedTo } : {}) } : {}),
        youGive: youGiveOf(item),
        // Each input's kind in words, when the code says it (days late: a number; request: a PingResource).
        ...(inputKindsOf(item) ? { inputKinds: inputKindsOf(item) } : {}),
        ...(item.returns && kind !== 'rule' ? { youGetBack: kindWords(item.returns) ?? item.returns } : {}),
        ...(rule ? { rule, question: rule.question } : {}),
        // A yes/no rule is named as a question ("Can borrow?"); a rule with named answers is not ("Late fee").
        ...(kind === 'rule' ? { yesNo: [...(item.rules || []).map((r) => r.result), item.otherwise?.result].every((r) => r == null || /^(true|false)$/i.test(r)) } : {}),
        // How sure: of the steps Thunder read, how many it put into words (the rest are shown as code, not explained).
        ...(item.totalSteps != null ? { explainedSteps: item.explainedSteps, totalSteps: item.totalSteps } : {}),
        _steps: item.steps || [], _item: item, ...(item.qualifier && !owner ? { _qualifier: item.qualifier } : {}), ...(language === 'go' && !owner ? { _receiver: goReceiver(f.source, item.line) } : {}),
      };
      if (owner) owner.can.push(m.id);
      // How many values it takes (not shown; used to tell overloads apart when a call is linked across files).
      Object.defineProperty(m, 'arity', { value: (item.inputs || []).filter((p) => !/^(self|this|cls)$/.test(p.name)).length, enumerable: false });
      // The names it takes (not shown; a name it takes is not the import or the instance of the same name).
      Object.defineProperty(m, 'takes', { value: (item.inputs || []).flatMap((p) => inputNames(p.name)), enumerable: false });
      Object.defineProperty(m, 'takesTypes', { value: new Map((item.inputs || []).filter((p) => /^[A-Z][\w$]*$/.test(p.type ?? '')).map((p) => [p.name, p.type])), enumerable: false });
      if (kind === 'not-read') unknowns.push({ id: m.id, file: f.path, line: item.line, why: 'Thunder cannot explain this function yet; its code is shown instead.' });
      return m;
    });
    // Flows need every member's name in the file, so a step can link to the rule or member it uses.
    const byName = new Map(fileMembers.map((m) => [m.name.toLowerCase(), m.id]));
    const labels = new Map(fileMembers.map((m) => [m.id, m.label]));
    for (const m of fileMembers) {
      const start = m.when ?? (m.youGive.length ? `You give it: ${m.youGive.join(', ')}` : 'Start');
      m.flow = m.kind === 'rule' || (m._item.kind === 'decision' && m._item.rules?.length) ? ruleFlow(m._item, start) : flowOf(m._steps, { start, memberIndex: byName, memberLabel: labels, takes: m.takes });
      if (m.when) { const s0 = m.flow.nodes.find((nd) => nd.kind === 'start'); if (s0) s0.does = 'when'; }
      for (const nd of m.flow.nodes) if (nd.uses && nd.uses !== m.id) links.push({ from: m.id, to: nd.uses, kind: 'uses', node: nd.id });
      if (keepItems) Object.defineProperty(m, 'item', { value: m._item, enumerable: false }); // (the reading it came from, for review)
      delete m._steps; delete m._item;
      // An action's "You get back": every way it ends, from its flow (what it sends back, and the statuses it can stop
      // with), rather than only a declared return type a web handler rarely has.
      if (m.route && m.kind !== 'setup') {
        // (An ending shown as code is not a value in words: it is not listed here, so code never poses as an answer.)
        // (A value an inner function gives back — `items.map((i) => …)` — is not what the caller gets.)
        const inner = nestedIds(m.flow.blocks);
        const ends = [...new Set(m.flow.nodes.filter((nd) => ((nd.kind === 'end' && !nd.code && !/^(?:Stops here|Done)$/.test(nd.text)) || nd.sendsBack) && !inner.has(nd.id)).map((nd) => nd.text.replace(/^(?:(?:Gives|Sends) back|Sets what is sent back to) /, '')))];
        const stopsWith = [...new Set(m.flow.nodes.filter((nd) => nd.kind === 'stop' && !inner.has(nd.id)).map((nd) => (nd.text.match(/^Stop:\s*(\d{3})\b/) || [])[1] ?? nd.text.replace(/^Stop:\s*/, '').split(':')[0].trim()))];
        const parts = [ends.length ? ends.join(', or ') : null, stopsWith.length ? `it stops with ${stopsWith.join(' or ')}` : null].filter(Boolean);
        if (parts.length) m.youGetBack = parts.join('; or ');
      }
      members.push(m);
    }
    // Links the file states (a stage that starts from another, a job that needs another), by member id.
    if (infra) {
      const byItem = new Map(fileMembers.map((m) => [`${m.name}:${m.lines[0]}`, m.id]));
      const byThing = new Map(fileThings.map((t) => [t.name, t.id]));
      for (const l of infra.links) {
        const from = byItem.get(l.from) ?? byThing.get(l.from), to = byItem.get(l.to) ?? byThing.get(l.to);
        const key = `${from}>${to}>${l.kind}>${l.line}`;
        if (from && to && !linkKeys.has(key)) { linkKeys.add(key); links.push({ from, to, kind: l.kind, file: l.file, line: l.line }); }
        // A Terraform module is a folder: a reference to a resource in another file of it is drawn once all are read.
        // Kubernetes and Compose resources (and the Dockerfile a Compose service builds) can be in other files too.
        else if (from && !to && (language === 'terraform' || language === 'kubernetes' || language === 'docker-compose')) pending.push({ dir: dirOf(f.path), from, l, language });
      }
    }
  }
  if (pending.length) resolveAcrossFiles(pending, things, links, linkKeys);
  // A Kubernetes workload whose image has exactly the name of the folder a Dockerfile in the repository is in uses
  // that image (`image: gcr.io/shop/cart:1.2` and `cart/Dockerfile`). Exact names only, and only one such folder.
  const dockerImages = things.filter((t) => t.resourceType === 'docker-image');
  for (const t of things) for (const im of t.images ?? []) {
    const hits = dockerImages.filter((d) => dirOf(d.address.slice('image:'.length)).split('/').pop() === im.name);
    const key = hits.length === 1 && `${t.id}>${hits[0].id}>uses>${im.line}`;
    if (key && !linkKeys.has(key)) { linkKeys.add(key); links.push({ from: t.id, to: hits[0].id, kind: 'uses', file: t.file, line: im.line }); }
  }
  // A method written in another file (Library::lateFee in library.cpp, extension Library in Library+Fees.swift)
  // belongs to the one Thing with that name, wherever it is declared.
  const thingsNamed = new Map();
  for (const t of things) if (t.kind !== 'choices') thingsNamed.set(t.name, [...(thingsNamed.get(t.name) || []), t]);
  for (const mem of members) {
    const q = mem._qualifier;
    const r = mem._receiver;
    delete mem._qualifier;
    delete mem._receiver;
    // (A Go method may be in any file of its package: the same folder.)
    const found = mem.owner ? null : q ? thingsNamed.get(q) : r ? (thingsNamed.get(r) ?? []).filter((t) => /\.go$/.test(t.file) && dirOf(t.file) === dirOf(mem.file)) : null;
    if (!found || found.length !== 1) continue;
    const t = found[0];
    mem.owner = t.id;
    t.can.push(mem.id);
    if (mem.name === t.name || /^(?:init|__init__)$/.test(mem.name)) { mem.kind = 'setup'; mem.label = `A new ${t.label} starts with`; }
    if (t.kind === 'record') t.kind = 'thing';
  }
  for (const t of things) { delete t.memberRanges; delete t.images; delete t.podLabels; delete t.selects; delete t.assigned; delete t.ctor; delete t.spans; } // only used while the model is made
  // An empty class (no facts, nothing it can do) is not a Thing a person needs to see: an error type is already shown
  // where it stops a path, and any other empty class is a named record with no facts.
  const owners = new Set(members.map((x) => x.owner).filter(Boolean));
  for (let i = things.length - 1; i >= 0; i--) {
    const t = things[i];
    if (t.kind !== 'thing' || t.knows.length || owners.has(t.id)) continue;
    if (/(Exception|Error)$/.test(t.name)) things.splice(i, 1); else t.kind = 'record';
  }
  // How sure, for the whole app: steps put into words, of all steps read.
  const totalSteps = members.reduce((n, m) => n + (m.totalSteps ?? 0), 0);
  const explainedSteps = members.reduce((n, m) => n + (m.explainedSteps ?? 0), 0);
  const model = { schema: MODEL_SCHEMA, name, files: fileInfo, things, members, links, unknowns, permissions, settings, facts, explainedSteps, totalSteps };
  // The whole system: calls that go to another file, HTTP requests to this repo's routes, events to listeners.
  try { linkSystem(model, files); } catch (e) { model.notLinked = [{ file: fileInfo[0]?.path ?? null, line: 1, why: `Calls across files could not be linked: ${e.message}` }]; }
  // Screens: React and Angular components read as what a person sees and does (src/screens.mjs). Listed only when
  // there are some; the function or class behind each one points to it.
  try {
    const screens = readScreens(files, { members });
    if (screens.length) {
      model.screens = screens;
      for (const sc of screens) {
        const m = members.find((x) => x.file === sc.file && x.name === sc.name);
        if (m) { m.screen = sc.id; sc.member = m.id; }
        const t = things.find((x) => x.file === sc.file && x.name === sc.name);
        if (t) { t.screen = sc.id; sc.thing = t.id; }
      }
    }
  } catch (e) { unknowns.push({ file: fileInfo[0]?.path ?? null, line: 1, why: `Screens could not be read: ${e.message}` }); }
  // Ownership on web routes (src/flow/access.mjs): does a record chosen by the request get limited to the caller?
  // Only for TypeScript/JavaScript routes; each route's member says its verdict in words.
  const routeMembers = members.filter((m) => m.route && /^(typescript|javascript)$/i.test(m.language ?? ''));
  if (routeMembers.length) {
    try {
      const access = accessFlow(files.filter((f) => /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i.test(f.path)));
      for (const r of access.routes) {
        if (!r.verdict) continue;
        const m = routeMembers.find((x) => x.file === r.file && x.route === `${r.method} ${r.path}`)
          ?? routeMembers.find((x) => x.file === r.file && Math.abs((x.lines?.[0] ?? 0) - r.line) <= 2);
        if (m) m.ownership = { verdict: r.verdict, says: ownershipWords(r), why: r.why, paths: r.paths };
      }
      model.access = { schema: access.schema, summary: access.summary };
    } catch (e) { unknowns.push({ file: fileInfo[0]?.path ?? null, line: 1, why: `Ownership on routes could not be checked: ${e.message}` }); }
  }
  return model;
}

// ── Thunder Text, projected from the model (the picture is projected from the same nodes) ──────────────

/** Thunder Text lines from a flow's blocks: the same tree the picture is drawn from. `full`: every detail too. */
function flowLines(flow, depth = 1, note = null, full = false) {
  const byId = new Map(flow.nodes.map((n) => [n.id, n]));
  const out = [];
  const pad = (d) => '  '.repeat(d);
  // `note` (optional) adds words after a node: the running system's counts (running.mjs).
  const at = (n) => `${n.line ? `  (line ${n.line})` : ''}${(note && note(n)) || ''}`;
  // (A value given back that could not be put into words still says it is given back: the ending is never hidden.)
  // (A restated ending that is not a value — `exit 0`, `exec prog`, `die` — is shown as its code, never as "Gives back".)
  const say = (n) => (n.kind === 'end' && n.code && !/^(?:return|yield|exit|exec|die|abort|quit|halt|throw|raise|panic|break|continue|Exit|Throw|Write-Error)\b/.test(String(n.text).trim()) ? `Gives back \`${n.text}\` (code, not explained)` : n.kind === 'code' || (n.kind === 'end' && n.code) ? `\`${n.text}\` (code, not explained)` : (n.kind === 'loop' || n.kind === 'stop' || n.kind === 'step') && n.code ? `${n.text} (code, not explained)` : n.kind === 'decision' && n.cases ? `${n.text}${n.code ? ' (code, not explained)' : ''}` : n.kind === 'decision' ? `Ask: ${n.text}${n.code ? ' (code, not explained)' : ''}` : n.kind === 'end' && n.answer ? `Answer: ${n.text}` : n.text);
  const go = (blocks, d) => {
    for (const b of blocks || []) {
      const n = byId.get(b.id);
      out.push(`${pad(d)}- ${say(n)}${full && n.detail ? ` — ${n.detail}` : ''}${at(n)}`);
      if (n.kind === 'decision') {
        for (const side of ['yes', 'no']) {
          if (!(side in b)) continue;
          if (b[side].length) { out.push(`${pad(d + 1)}${side === 'yes' ? 'Yes' : 'No'}:`); go(b[side], d + 2); }
          else out.push(`${pad(d + 1)}${side === 'yes' ? 'Yes' : 'No'}: continue`);
        }
      }
      for (const c of b.cases || []) {
        if (c.blocks.length) { out.push(`${pad(d + 1)}${c.label}:`); go(c.blocks, d + 2); }
        else out.push(`${pad(d + 1)}${c.label}: nothing`);
      }
      if (b.each) { out.push(`${pad(d + 1)}For each:`); go(b.each, d + 2); }
      if (b.body) go(b.body, d + 1);
      for (const h of b.handlers || []) { const t = byId.get(h.id).text.replace(/\?$/, ''); if (h.blocks.length) { out.push(`${pad(d + 1)}${t}:`); go(h.blocks, d + 2); } else out.push(`${pad(d + 1)}${t}: nothing (the error is ignored)`); }
      if (b.always) { out.push(`${pad(d + 1)}Always, at the end:`); go(b.always.blocks, d + 2); }
    }
  };
  go(flow.blocks, depth);
  return out;
}

/**
 * Thunder Text for a Thing or a member, made from the same model nodes the picture is drawn from, so the two
 * cannot disagree. Pass the model and an id.
 */
export function modelText(model, id, { note = null, full = false } = {}) {
  const sc = (model.screens ?? []).find((x) => x.id === id);
  if (sc) return screenText(sc);
  const t = model.things.find((x) => x.id === id);
  if (t) {
    const lines = [t.kind === 'resource' ? `Resource ${t.label} (${t.resourceType})` : `${t.kind === 'thing' ? 'Thing' : t.kind === 'record' ? 'Record' : 'Choices'} ${t.label}`];
    if (t.doc) lines.push(`  Author's note: ${t.doc}`);
    if (t.choices.length) lines.push(`  One of: ${t.choices.join(', ')}`);
    if (t.knows.length) { lines.push('  It knows'); for (const k of t.knows) lines.push(`    ${k.label}: ${[k.kind, k.start].filter(Boolean).join(', ') || 'a value'}`); }
    for (const a of t.always ?? []) lines.push(`  Always true: ${a}`);
    const can = t.can.map((c) => model.members.find((m) => m.id === c)).filter((m) => m && !m.callback);
    if (can.length) { lines.push('  It can'); for (const m of can) lines.push(`    ${m.label}`); }
    return `${lines.join('\n')}\n`;
  }
  const m = model.members.find((x) => x.id === id);
  if (!m) throw new Error(`Nothing in the model has id ${id}.`);
  const owner = m.owner && model.things.find((x) => x.id === m.owner);
  const lines = [`${m.label}${owner && m.kind !== 'setup' ? ` (${owner.label})` : ''}${m.kind === 'rule' ? ': a rule' : ''}`];
  if (m.when) lines.push(`  ${m.when}`);
  else if (m.route) lines.push(`  When someone calls ${m.route}`);
  if (m.ownership) lines.push(`  ${m.ownership.says}`);
  if (m.doc) lines.push(`  Author's note: ${m.doc}`);
  if (m.youGive.length) lines.push(`  You give it: ${m.youGive.join(', ')}`);
  if (m.youGetBack) lines.push(`  You get back: ${m.youGetBack}`);
  for (const c of m.contract ?? []) lines.push(`  ${contractText(c)}`);
  lines.push(...flowLines(m.flow, 1, note, full));
  return `${lines.join('\n')}\n`;
}

// ── The five reading levels: what each one shows, decided here so every product shows the same thing ─────────

const SYMBOL_OF = { __proto__: null, screen: 'screen', action: 'action', rule: 'rule', steps: 'steps', setup: 'setup', 'not-read': 'not-read', thing: 'thing', record: 'record', choices: 'choices', pipeline: 'action', 'image-build': 'steps', resource: 'resource' };

const SETTING_WORDS = { __proto__: null, parameter: 'given when it starts or is built', variable: 'a variable kept outside the file', secret: 'a secret (only its name is shown)', literal: 'written in the file', computed: 'worked out when it runs' };
const APPLIED_WORDS = { __proto__: null, parameter: 'given when it is applied', computed: 'worked out when it is applied' };
/** A setting in words: where it comes from, its default when the file writes one, and whether it is a secret. */
function settingWords(x, model) {
  const lang = model.files.find((f) => f.path === x.file)?.language;
  const applied = lang === 'terraform' || lang === 'bicep';
  if (x.output) return `given back once it is applied${x.from?.length ? `, from ${x.from.join(', ')}` : ''}${x.secret ? ' (a secret: only its name is shown)' : ''}`;
  const base = (applied && APPLIED_WORDS[x.source]) || (SETTING_WORDS[x.source] ?? x.source);
  if (x.secret && x.source !== 'secret') return `${base}, a secret (only its name is shown)`;
  return `${base}${x.default != null && x.source === 'parameter' ? ` (${x.default} unless told otherwise)` : ''}`;
}

/** Every step of a flow in reading order, with how deep it sits and which path it is on (Yes, No, For each, …). */
function detailSteps(flow) {
  const byId = new Map(flow.nodes.map((n) => [n.id, n]));
  const out = [];
  const push = (n, depth, via, text = n.text) => out.push({ id: n.id, text, does: n.does, mark: DOES[n.does]?.mark ?? '·', line: n.line ?? null, depth, ...(via ? { via } : {}), ...(n.kind === 'code' || n.code ? { notExplained: true } : {}),
    // One level down: the full meaning, and what the short words leave out.
    ...(n.expr ? { expr: n.expr } : {}), ...(n.detail ? { detail: n.detail, full: `${text} — ${n.detail}` } : {}) });
  // `via` (Yes, No, For each) labels only the first step of each path, the way Thunder Text writes "Yes:" once.
  const walk = (blocks, depth, via) => {
    for (const b of blocks || []) {
      const n = byId.get(b.id);
      if (n && n.kind !== 'start') { push(n, depth, via); via = null; }
      walk(b.yes, depth + 1, 'Yes');
      walk(b.no, depth + 1, 'No');
      walk(b.each, depth + 1, 'For each');
      for (const c of b.cases || []) walk(c.blocks, depth + 1, c.label);
      walk(b.body, depth + 1, null);
      for (const h of b.handlers || []) { const hn = byId.get(h.id); if (hn) push(hn, depth, null, hn.text.replace(/\?$/, '')); walk(h.blocks, depth + 1, null); }
      if (b.always) { const an = byId.get(b.always.id); if (an) push(an, depth, null); walk(b.always.blocks, depth + 1, null); }
    }
  };
  walk(flow.blocks, 0, null);
  return out;
}


// ── Details: what you need to check before you trust or change an action or rule ─────────────────────────

const CHANGES = /^(Sets|Adds|Removes|Subtracts|Clears|Marks|Saves|Deletes|Updates|Appends|Increases|Decreases|Sends|Records|Stores|Writes)\b/;

/**
 * Each step with the answers that lead to it: [{ node, when: [{ question, answer, says? }] }] from the top of the flow.
 * `inner`: also the steps of inner functions (callbacks, closures), each marked `nested`: what they change is changed,
 * but their endings are their own.
 */
export function pathsOf(flow, { inner = false } = {}) {
  const byId = new Map(flow.nodes.map((n) => [n.id, n]));
  const out = [];
  // "It did not already end": one entry for a path that can end inside a question, a loop, or a handler. Its lines say where.
  const notEnded = (lines) => {
    const at = [...new Set(lines.filter((l) => l != null))].sort((a, b) => a - b);
    const where = at.length ? ` on line ${at.join(' or ')}` : '';
    return { question: `Did it already end${where}?`, answer: 'No', says: `it did not already end${where}` };
  };
  // Walks one list. Gives back { over, when, ends }: over = 'ended' (nothing after this list on its path runs), 'left' (a
  // break or continue), or null; when = the answers that hold after it; ends = the lines where a path inside it ended.
  const walk = (blocks, when, nested = false) => {
    const ends = [];
    const start = when;
    let over = null;
    for (const b of blocks || []) {
      const n = byId.get(b.id);
      // After an ending, only a place a jump leads to (a C label) is reached again.
      if (over) {
        if (!/^The "\w+" part starts here$/.test(n?.text ?? '')) continue;
        over = null;
        when = [...start, { question: 'Does a jump lead here?', answer: 'Yes', says: 'a jump leads here' }];
      }
      if (n && n.kind !== 'start') out.push({ node: n, when, ...(nested ? { nested: true } : {}) });
      // Nothing after a Stop or an answer on the same path can happen: those steps are not endings.
      if (n && (n.kind === 'stop' || n.kind === 'end')) { over = 'ended'; ends.push(n.line ?? null); continue; }
      if (n?.jump) { over = 'left'; ends.push(n.line ?? null); continue; }
      const q = n?.text ?? '';
      const yes = { question: q, answer: 'Yes', ...(n?.holds ? { says: n.holds.yes } : {}) };
      const no = { question: q, answer: 'No', ...(n?.holds ? { says: n.holds.no } : {}) };
      if (n?.kind === 'decision' && (b.yes || b.no)) {
        // A question whose one side ends the path guards everything after it: what follows only happens on the other
        // side. "Gives back org" happens when "Is org set?" is Yes, not always.
        const y = walk(b.yes, [...when, yes], nested), o = walk(b.no, [...when, no], nested);
        ends.push(...y.ends, ...o.ends);
        if (y.over && o.over) over = y.over === 'ended' && o.over === 'ended' ? 'ended' : 'left';
        else if (y.over) when = o.when;
        else if (o.over) when = y.when;
        else if (y.ends.length || o.ends.length) when = [...when, notEnded([...y.ends, ...o.ends])];
        continue;
      }
      // Several ways on from here (cases, a handler): what follows runs on every way that did not end.
      const ways = [];
      if (b.cases) {
        for (const c of b.cases) ways.push(walk(c.blocks, [...when, { question: q, answer: c.label }], nested));
        // (With no "Otherwise", a value that matches no case carries on.)
        if (!b.cases.some((c) => /^(Otherwise|If none is ready yet|Default)\b/i.test(c.label))) ways.push({ over: null, when, ends: [], rest: true });
      }
      if (b.each) {
        // A break or continue leaves only the loop; a Stop or an answer inside it ends the whole path.
        const e = walk(b.each, [...when, { question: q, answer: 'For each' }], nested);
        const hard = e.ends.filter((l) => l != null && endingLines(b.each).has(l));
        ends.push(...hard);
        if (hard.length) when = [...when, notEnded(hard)];
      }
      if (b.body) {
        // An inner function's steps end only that function: not one of this action's endings.
        if (b.nested) { if (inner) walk(b.body, [...when, { question: q, answer: 'When it runs', says: 'the inner function runs' }], true); }
        else ways.push({ ...walk(b.body, when, nested), body: true });
      }
      for (const h of b.handlers || []) { const hn = byId.get(h.id); ways.push(walk(h.blocks, [...when, { question: (hn?.text ?? '').replace(/\?$/, ''), answer: 'Yes' }], nested)); }
      const always = b.always ? walk(b.always.blocks, when, nested) : null;
      if (always) ends.push(...always.ends);
      if (ways.length) {
        const inside = ways.flatMap((w) => w.ends);
        ends.push(...inside);
        const on = ways.filter((w) => !w.over);
        if (!on.length) over = ways.every((w) => w.over === 'ended') ? 'ended' : 'left';
        else if (on.length === 1 && ways.length > 1 && !on[0].rest) when = on[0].body ? [...on[0].when, notEnded(ways.filter((w) => w.over).flatMap((w) => w.ends))] : on[0].when;
        else if (ways.length === 1) when = on[0].when;
        else if (inside.length) when = [...when, notEnded(inside)];
      }
      if (always?.over) over = always.over;
    }
    return { over, when, ends };
  };
  const endingLines = (blocks) => {
    const lines = new Set();
    const go = (list) => {
      for (const b of list || []) {
        const n = byId.get(b.id);
        if (n && (n.kind === 'stop' || n.kind === 'end')) lines.add(n.line ?? null);
        go(b.yes); go(b.no); go(b.each); if (!b.nested) go(b.body);
        for (const c of b.cases || []) go(c.blocks);
        for (const h of b.handlers || []) go(h.blocks);
        go(b.always?.blocks);
      }
    };
    go(blocks);
    return lines;
  };
  walk(flow.blocks, []);
  return out;
}

/** A rule's answers in words: [{ answer, when }] in order, then the otherwise answer. */
function ruleAnswers(rule) {
  const zero = Object.fromEntries(rule.inputs.map((i) => [i.id, i.kind === 'yesno' ? true : 0]));
  let explained;
  try { explained = explainPlain(rule, zero); } catch { return null; }
  const answers = explained.rules.map((r) => ({ answer: answerWords(r.outcome), when: r.checks.map((c) => c.text).join(r.join === 'any' ? ' or ' : ' and ') }));
  if (rule.otherwise) answers.push({ answer: answerWords(rule.otherwise), when: 'otherwise' });
  return answers;
}

/**
 * The exact limits of a rule with one number fact, found by running it at each limit and the whole number on each side of it
 * (between two limits the answer cannot change):
 * [{ from, to, answer }] where from/to are null for "or less" / "or more". Only when every limit is a whole number,
 * so the ranges are exact rather than approximate.
 */
function ruleRanges(rule) {
  if (rule.inputs.length !== 1 || rule.inputs[0].kind === 'yesno') return null;
  const id = rule.inputs[0].id;
  const limits = rule.rules.flatMap((r) => r.conditions).filter((c) => c.input === id && typeof c.value === 'number').map((c) => c.value);
  if (!limits.length || !limits.every((x) => Number.isSafeInteger(x - 1) && Number.isSafeInteger(x + 1))) return null;
  const points = [...new Set(limits.flatMap((x) => [x - 1, x, x + 1]))].sort((a, b) => a - b);
  const ranges = [];
  for (const v of points) {
    let outcome;
    try { outcome = answerWords(explainPlain(rule, { [id]: v }).outcome); } catch { return null; }
    const last = ranges.at(-1);
    if (last && last.answer === outcome) last.to = v; else ranges.push({ from: v, to: v, answer: outcome });
  }
  ranges[0].from = null;
  ranges.at(-1).to = null;
  return { fact: rule.inputs[0].label.replace(/^the /, ''), ranges };
}

/**
 * Each of those ranges in words that are true for every number, not only whole ones ("7 or less", "more than 7"):
 * the rule is run halfway between two ranges, to see which of them a number in between belongs to.
 */
function rangeWords(rule, limits) {
  const id = rule.inputs[0].id, rs = limits.ranges;
  const upTo = rs.slice(0, -1).map((r) => {
    let mid = null;
    try { mid = answerWords(explainPlain(rule, { [id]: r.to + 0.5 }).outcome); } catch { /* said as a whole number */ }
    return { at: r.to, isLess: mid === r.answer }; // isLess: the numbers just above r.to have r's answer too
  });
  return rs.map((r, i) => {
    const before = upTo[i - 1], after = upTo[i];
    const from = before && (before.isLess ? `${before.at + 1} or more` : `more than ${before.at}`);
    const to = after && (after.isLess ? `less than ${after.at + 1}` : `${after.at} or less`);
    if (!from || !to) return from ?? to ?? 'any';
    if (r.from === r.to && before.isLess && !after.isLess) return `exactly ${r.from}`;
    return before.isLess && !after.isLess ? `${before.at + 1} to ${after.at}` : `${from}, and ${to}`;
  });
}

/** What a link adds to the member it points at: another file, or the request or event it sends. */
function linkFacts(l, other, member) {
  const out = {};
  if (l.kind !== 'uses') out.kind = l.kind;
  if (other && other.file !== member.file) { out.file = other.file; out.crossFile = true; }
  if (l.line != null && l.crossFile) out.line = l.line;
  if (l.kind === 'sends-to') out.service = l.method ? `${l.method} ${l.path}` : l.event ? `event ${l.event}` : l.task ? `task ${l.task}` : 'a message';
  if (l.route) out.route = l.route;
  return out;
}

function detailsFacts(model, member) {
  // (What an inner function changes is changed too; only its endings are its own.)
  const everyPath = pathsOf(member.flow, { inner: true });
  const paths = everyPath.filter((p) => !p.nested);
  const memberOf = (id) => model.members.find((m) => m.id === id);
  const inputs = member.youGive.map((label) => {
    // (Where a value came from — "(in the address)", "the … header" — is not part of its name.)
    const name = words(label.replace(/ \((?:in the address|sent in the request)\)$/, '').replace(/^the (.+) header$/, '$1').replace(/^\*+/, ''));
    const re = new RegExp(`(?<![\\w$])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$])`, 'i');
    const lines = [...new Set(everyPath.filter((p) => p.node.line && [p.node.text, words(p.node.text), p.node.detail ? words(p.node.detail) : ''].some((t) => re.test(t))).map((p) => p.node.line))];
    return { label, lines, ...(member.inputKinds?.[label] ? { kind: member.inputKinds[label] } : {}) };
  });
  const changes = everyPath.filter((p) => p.node.kind !== 'decision' && p.node.kind !== 'stop' && p.node.kind !== 'end' && (p.node.does === 'save' || p.node.does === 'send' || (CHANGES.test(p.node.text) && /'s\b|\bto\b|\bfrom\b/.test(p.node.text))))
    .map((p) => ({ text: p.node.text, line: p.node.line ?? null, does: p.node.does, when: p.when }));
  const stops = paths.filter((p) => p.node.kind === 'stop').map((p) => {
    // `Stop: Error: "the code's message"`, or `Stop: Refused by the database: why` (a reason Thunder words itself,
    // never quoted, since the code holds no such message).
    const m = p.node.text.match(/^Stop:\s*([^:]+?)(?::\s*"(.*)")?$/) ?? p.node.text.match(/^Stop:\s*(Refused by the database):\s*(.+)$/);
    return { error: m ? m[1].trim() : p.node.text, ...(m?.[2] ? { message: m[2] } : {}), line: p.node.line ?? null, when: p.when };
  });
  const givesBack = paths.filter((p) => p.node.kind === 'end' || p.node.answer).map((p) => ({ text: p.node.answer ? answerWords(p.node.text) : p.node.text, line: p.node.line ?? null, when: p.node.otherwise ? [{ question: 'none of the above', answer: 'Otherwise' }] : p.when }));
  // Each link once per member and kind; a call to another file says which file, a request or event says what it sends.
  const relied = new Map();
  for (const l of model.links) if (l.from === member.id && !relied.has(`${l.to}|${l.kind}`)) relied.set(`${l.to}|${l.kind}`, l);
  const reliesOn = [...relied.values()].map((l) => [l, memberOf(l.to)]).filter(([, t]) => t).map(([l, t]) => {
    const answers = t.rule ? ruleAnswers(t.rule) : null;
    const flowAnswers = [...new Set(t.flow.nodes.filter((n) => n.answer).map((n) => n.text))];
    const list = answers ? answers.map((a) => a.answer) : flowAnswers;
    const says = list.length ? `Answers ${list.join(', ').replace(/, ([^,]*)$/, list.length > 2 ? ', or $1' : ' or $1')}.`
      : t.youGetBack ? `Gives back ${t.youGetBack}.` : t.flow.nodes.some((n) => n.kind === 'stop') ? `Can stop with ${t.flow.nodes.filter((n) => n.kind === 'stop').map((n) => n.text.replace(/^Stop:\s*/, '').split(':')[0]).join(', ')}.` : `${t.flow.nodes.filter((n) => n.kind !== 'start').length} steps.`;
    return { id: t.id, label: t.label + (t.yesNo ? '?' : ''), symbol: SYMBOL_OF[t.kind], says, ...linkFacts(l, t, member) };
  });
  const answers = member.rule ? ruleAnswers(member.rule) : null;
  const limits = member.rule ? ruleRanges(member.rule) : null;
  const openQuestions = (member.rule?.needsReview ?? []).filter((q) => !/^No examples yet/.test(q));
  return { inputs, changes, stops, givesBack, reliesOn, ...(answers ? { answers } : {}), ...(limits ? { limits, limitWords: rangeWords(member.rule, limits) } : {}), openQuestions };
}

/** One reading level of a screen (a React or Angular component): the same five levels as any member. */
function screenLevel(lv, sc, model) {
  const base = { level: lv.id, name: lv.name, question: lv.question };
  const about = { scope: 'screen', id: sc.id, title: sc.label, symbol: 'screen', file: sc.file, lines: sc.lines, framework: sc.framework, ...(sc.selector ? { selector: sc.selector } : {}) };
  if (lv.id === 'big-picture') return { ...base, ...about, inputs: sc.inputs, state: sc.state, outputs: sc.outputs, ...(sc.services ? { services: sc.services } : {}), uses: sc.uses, usedBy: sc.usedBy ?? [], events: sc.events.length, notRead: sc.notRead.length };
  if (lv.id === 'flow') return { ...base, ...about, shows: sc.shows, ...(sc.early ? { early: sc.early } : {}) };
  if (lv.id === 'details') return { ...base, ...about, inputs: sc.inputs, state: sc.state, events: sc.events, effects: sc.effects, outputs: sc.outputs, notRead: sc.notRead, source: 'Read from code by the Thunder compiler, with no AI.' };
  if (lv.id === 'text') return { ...base, ...about, text: screenText(sc) };
  return { ...base, ...about, language: model.files.find((f) => f.path === sc.file)?.language ?? null, ...(sc.template ? { template: sc.template } : {}) };
}

/** What a function's code claims (Rattle), and that Thunder does not check the proofs. */
const contractOf = (m) => (m.contract ? { contract: m.contract, contractNote: RATTLE_NOTE } : {});

/**
 * What one reading level shows: `level` is a LEVELS id (big-picture, flow, details, text, original); `focus` is a
 * Thing or member id, or nothing for the whole model. Flow and Details need an action or rule; without one they
 * give back `needsFocus` and the list to choose from. Deterministic; built only from the model.
 */
export function readLevel(model, level, focus, { full = false } = {}) {
  const lv = LEVELS.find((l) => l.id === level);
  if (!lv) throw new Error(`Unknown reading level "${level}". Use one of: ${LEVELS.map((l) => l.id).join(', ')}.`);
  const screen = focus ? (model.screens ?? []).find((x) => x.id === focus) : undefined;
  if (screen) return screenLevel(lv, screen, model);
  const member = focus ? model.members.find((m) => m.id === focus) : undefined;
  const thing = focus && !member ? model.things.find((t) => t.id === focus) : undefined;
  if (focus && !member && !thing) throw new Error(`Nothing in this model has the id "${focus}".`);
  const owner = member?.owner ? model.things.find((t) => t.id === member.owner) : undefined;
  const labelOf = (id) => model.members.find((m) => m.id === id)?.label ?? id;
  const short = (m) => ({ id: m.id, label: m.label + (m.yesNo ? '?' : ''), symbol: SYMBOL_OF[m.kind], ...(m.route ? { route: m.route } : {}) });
  const base = { level: lv.id, name: lv.name, question: lv.question };
  const about = member
    ? { scope: 'member', id: member.id, title: member.label + (member.yesNo ? '?' : ''), symbol: SYMBOL_OF[member.kind], file: member.file, lines: member.lines }
    : thing ? { scope: 'thing', id: thing.id, title: thing.label, symbol: SYMBOL_OF[thing.kind], file: thing.file, lines: thing.lines }
    : { scope: 'app', id: null, title: model.name, symbol: 'app', file: model.files[0]?.path ?? null, lines: null };
  const memberById = (id) => model.members.find((m) => m.id === id);
  const once = (ls, key) => { const seen = new Set(); return ls.filter((l) => { const k = `${l[key]}|${l.kind}`; if (seen.has(k)) return false; seen.add(k); return true; }); };
  const uses = member ? once(model.links.filter((l) => l.from === member.id), 'to').map((l) => ({ id: l.to, label: labelOf(l.to), ...linkFacts(l, memberById(l.to), member) })) : [];
  const usedBy = member ? once(model.links.filter((l) => l.to === member.id), 'from').map((l) => ({ id: l.from, label: labelOf(l.from), ...linkFacts(l, memberById(l.from), member) })) : [];

  if (!member && (lv.id === 'flow' || lv.id === 'details')) {
    const inScope = model.members.filter((m) => m.kind !== 'setup' && (!thing || m.owner === thing.id));
    const screens = thing ? [] : (model.screens ?? []).map((x) => ({ id: x.id, label: x.label, symbol: 'screen' }));
    return { ...base, ...about, needsFocus: true, says: `${lv.name} shows one ${screens.length ? 'screen, action, or rule' : 'action or rule'}. Choose one.`, choose: [...screens, ...inScope.filter((m) => !m.screen).map(short)] };
  }
  if (lv.id === 'big-picture') {
    if (member) {
      return { ...base, ...about, ...(member.route ? { route: member.route } : {}), ...(member.doc ? { doc: member.doc } : {}),
        ...(owner ? { owner: { id: owner.id, label: owner.label } } : {}), youGive: member.youGive, ...(member.youGetBack ? { youGetBack: member.youGetBack } : {}), ...contractOf(member), uses, usedBy };
    }
    // (A screen's function or class is listed once, as the screen.)
    const inScope = (m) => m.kind !== 'setup' && (thing ? m.owner === thing.id : !m.screen);
    const resourceCard = (t) => ({ id: t.id, label: t.label, symbol: 'resource', resourceType: t.resourceType, address: t.address, file: t.file,
      knows: t.knows.map((k) => ({ label: k.label, value: k.kind, ...(k.computed ? { computed: true } : {}), ...(k.secret ? { secret: true } : {}), line: k.line })),
      links: (model.links || []).filter((l) => l.from === t.id || l.to === t.id).map((l) => ({ from: l.from, to: l.to, kind: l.kind, ...(l.line ? { line: l.line } : {}) })) });
    const resource = thing?.kind === 'resource' ? thing : null;
    const thingCard = (t) => ({ id: t.id, label: t.label, ...(t.doc ? { doc: t.doc } : {}), knows: t.knows.map((k) => ({ label: k.label, ...(k.start ? { start: k.start } : {}) })), can: model.members.filter((m) => m.owner === t.id && m.kind !== 'setup' && !m.callback).map(short) });
    return { ...base, ...about,
      // (A file's own description describes that file: the whole app takes one only when it is one file.)
      ...((() => { const p = thing ? (thing.doc ?? model.files.find((f) => f.path === thing.file)?.purpose) : model.files.length === 1 ? model.files[0]?.purpose : null; return p ? { purpose: p } : {}; })()),
      things: (resource ? [] : thing ? [thing] : model.things.filter((t) => t.kind === 'thing' && !t.screen)).map(thingCard),
      resources: (resource ? [resource] : thing ? [] : model.things.filter((t) => t.kind === 'resource')).map(resourceCard),
      ...(thing ? {} : { permissions: model.permissions ?? [], settings: model.settings ?? [], facts: model.facts ?? [] }),
      data: thing ? [] : model.things.filter((t) => t.kind !== 'thing' && t.kind !== 'resource').map((t) => ({ id: t.id, label: t.label, symbol: SYMBOL_OF[t.kind], ...(t.choices.length ? { choices: t.choices } : {}), knows: t.knows.map((k) => k.label) })),
      actions: model.members.filter((m) => inScope(m) && m.kind === 'action').map(short),
      rules: model.members.filter((m) => inScope(m) && m.kind === 'rule').map(short),
      // (A callback is reached from the step that passes it, not listed on its own.)
      loose: thing ? [] : model.members.filter((m) => !m.owner && !m.callback && !m.screen && m.kind !== 'setup' && m.kind !== 'action' && m.kind !== 'rule').map(short),
      unknowns: thing ? [] : model.unknowns,
      // The app's screens (React and Angular components), and the screens and components each one shows.
      ...(!thing && model.screens?.length ? { screens: [...model.screens].sort((x, y) => ['page', 'top', 'part'].indexOf(x.role) - ['page', 'top', 'part'].indexOf(y.role)).map((x) => ({ id: x.id, label: x.label, framework: x.framework, file: x.file, ...(x.selector ? { selector: x.selector } : {}), ...(x.role ? { role: x.role } : {}), uses: x.uses.map((u) => u.label) })) } : {}),
      // The app's map: which areas (folders) call which, and send requests or events to which.
      ...(thing ? {} : { calls: callsSummary(model), notLinked: model.notLinked ?? [] }) };
  }
  if (lv.id === 'flow') return { ...base, ...about, flow: member.flow };
  if (lv.id === 'details') {
    const steps = detailSteps(member.flow);
    return { ...base, ...about, youGive: member.youGive, ...(member.youGetBack ? { youGetBack: member.youGetBack } : {}), ...(member.doc ? { doc: member.doc } : {}), ...contractOf(member),
      ...detailsFacts(model, member), steps,
      // Calls and requests worth linking that could not be, with the reason (never guessed).
      notLinked: (model.notLinked ?? []).filter((x) => x.from === member.id),
      notExplained: steps.filter((s) => s.notExplained).length, uses, usedBy, tryable: !!member.rule, ...(member.rule ? { rule: member.rule } : {}),
      ...(member.ownership ? { ownership: member.ownership } : {}),
      source: 'Read from code by the Thunder compiler, with no AI.' };
  }
  if (lv.id === 'text') {
    const extra = [];
    if (!focus && model.permissions?.length) extra.push(`Permissions\n${model.permissions.map((p) => `  ${p.says ?? `${p.who} can ${p.can} ${p.on}`}${p.wide && !/\(wide\)/.test(p.says ?? '') ? ' (wide)' : ''}  (line ${p.line})`).join('\n')}\n`);
    if (!focus && model.settings?.length) extra.push(`Settings\n${model.settings.map((x) => `  Setting ${x.name}: ${settingWords(x, model)}  (line ${x.line})`).join('\n')}\n`);
    // The whole app: its screens first (as screens, not as the classes behind them), then everything else.
    const text = focus ? modelText(model, focus, { full }) : [...(model.screens ?? []).map((sc) => screenText(sc)), ...model.things.filter((t) => !t.screen).map((t) => modelText(model, t.id)), ...model.members.filter((m) => !m.owner && m.kind !== 'setup' && !m.screen).map((m) => modelText(model, m.id, { full })), ...extra].join('\n');
    return { ...base, ...about, text };
  }
  return { ...base, ...about, language: (member ?? thing) ? (member?.language ?? model.files.find((f) => f.path === thing.file)?.language ?? null) : (model.files[0]?.language ?? null) };
}
