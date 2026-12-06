// Missions written in Thunder's sentences: one language for programs and missions.
//
// A mission used to be its own syntax (lowercase blocks: `mission X`, `input`, `guarantee …`, `decision`, `test`).
// It is now written the way every Thunder program is: each line starts with a capitalised word, a line that opens a
// block ends with a colon, inputs are received (`Receive order as an Order`), answers are given (`Give an Invoice`),
// a decision is a function (`To invoice for key:` … `Give Reject when not order approved`), and an example is a test
// (`Test "…":` … `Expect … to be …`). The promise words are the only words a mission adds: Mission, Goal, Why, Needs,
// Guarantee, Never, because, and Checked by.
//
// Both forms are accepted forever (spec-2 §3.7). The compiler reads a sentence-style mission by translating each line
// into the rows the mission parser already reads (src/parse.mjs), keeping every line number, so every check, proof,
// review and generator sees exactly the same mission. `upgradeMission` writes an older mission in sentences and
// keeps a block in the older form only when its sentence form would not mean exactly the same thing.

import { MISSION_KEYWORDS } from './core/kind.mjs';
import { parseIntent } from './parse.mjs';

const ROLES = ['product', 'experience', 'security', 'legal', 'operations', 'analytics', 'engineering', 'accessibility', 'business', 'design', 'qa', 'ux'];

// Words that open a line inside a mission block (the parser's own list, src/parse.mjs).
const CHILD_WORDS = 'accessibility accessibility_target accessible actor applies_to approved_by asked_of at attribution audience baseline basis because before between blocks by choose classification confidence consumedBy consumes covers database dataset date decide decision default delivery description direction enter errors events eventually exclude expect expires explanation follows forAll forall from given goal guarantees guardrails id idempotency_key implements include input inputs invalid journey kind may_modify measures method metric must_not_modify never options ordered_by outcome output owner owns path payload priority provides publishedBy publishes purpose reason ref require requires resolution resolve resolve_by responsive retention retry return rule scope severity slo source state statement status surface surfaces target terminal then timeout to token transition url valid validate value variant verify version when where window within case scenario note with offer preserve support compensate notify reviewed'.split(' ');

const WORDS = new Set([...MISSION_KEYWORDS, ...ROLES, ...CHILD_WORDS]);

// Blocks whose lines are things (names, sentences, fields), not keywords: their lines are never re-cased.
const DATA = new Set(['goal', 'why', 'requires', 'constraints', 'assumptions', 'risks', 'target', 'style', 'architecture',
  'selection', 'problem', 'outcome', 'non_goal', 'guarantees', 'errors', 'examples', 'inputs', 'owns', 'consumes',
  'publishes', 'publishedBy', 'consumedBy', 'payload', 'journey', 'enter', 'responsive', 'applies_to', 'audience',
  'surfaces', 'variant', 'implements', 'provides', 'given', 'then', 'eventually', 'expect', 'forAll', 'forall',
  'demonstrates', 'method', 'path', 'description', 'statement', 'always', 'until', 'must_not_modify', 'may_modify',
  'input', 'output', 'verify', 'approval', 'inferred', 'maps_to', 'needs_review', 'source', 'confidence', 'never']);

/** The promise words a sentence-style mission adds to Thunder (docs/language.md). */
export const MISSION_WORDS = ['Mission', 'Goal', 'Why', 'Needs', 'Guarantee', 'Never', 'because', 'Checked by'];

// ── words <-> names ──────────────────────────────────────────────────────────────────────────────────────────────

const CAMEL = /^[a-z][a-z0-9]*(?:[A-Z][a-z0-9]+)+$/;
const PASCAL = /^(?:[A-Z][a-z0-9]+){2,}$/;
/** "keySeen" -> "key seen"; a name that would not come back exactly stays as it is. */
export function nameWords(name) {
  if (!CAMEL.test(name)) return name;
  return name.replace(/([A-Z])/g, ' $1').toLowerCase();
}
/** "key seen" -> "keySeen"; one word stays as it is. */
export function wordsName(words) {
  const w = String(words).trim().split(/\s+/);
  if (w.length === 1) return w[0];
  if (!w.every((x) => /^[a-z][a-z0-9]*$/.test(x))) return null;
  return w[0] + w.slice(1).map((x) => x[0].toUpperCase() + x.slice(1)).join('');
}
/** "DuplicateInvoicePrevention" -> "Duplicate invoice prevention". */
export function titleWords(name) {
  if (!PASCAL.test(name)) return name;
  const w = name.replace(/([A-Z])/g, ' $1').trim().toLowerCase();
  return w[0].toUpperCase() + w.slice(1);
}
/** "Duplicate invoice prevention" (or "invoice for key") -> "DuplicateInvoicePrevention". */
export function wordsTitle(words) {
  const w = String(words).trim().split(/\s+/);
  if (w.length === 1) return w[0];
  if (!w.every((x) => /^[A-Za-z][a-z0-9]*$/.test(x))) return null;
  return w.map((x) => x[0].toUpperCase() + x.slice(1)).join('');
}

const article = (type) => (/^[a-z]/.test(type) ? '' : /^(?:[AEIO]|U[nm])/.test(type) ? 'an ' : 'a ');
// Thunder's own words for kinds, the same as in programs: "as yes/no", "as a whole number".
const KIND_WORDS = { 'yes/no': 'Boolean', 'yes or no': 'Boolean', 'whole number': 'Int' };
const WORD_FOR_KIND = { Boolean: 'yes/no', Int: 'whole number' };
const dropArticle = (s) => { const t = s.replace(/^an?\s+/, ''); return KIND_WORDS[t] ?? t; };
const lcFirst = (s) => s[0].toLowerCase() + s.slice(1);
const ucFirst = (s) => s[0].toUpperCase() + s.slice(1);

/** Split "a, b, and c" / "a and b" at the top level (not inside <>, (), [] or quotes). */
function splitList(text) {
  const parts = [];
  let depth = 0; let quote = false; let cur = '';
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') quote = !quote;
    if (!quote) {
      if ('<([{'.includes(c)) depth++;
      else if ('>)]}'.includes(c)) depth--;
      if (depth === 0) {
        const m = /^(?:,\s+and\s+|,\s*|\s+and\s+)/.exec(s.slice(i));
        if (m) { parts.push(cur.trim()); cur = ''; i += m[0].length - 1; continue; }
      }
    }
    cur += c;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}
const joinList = (items) => (items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')}, and ${items.at(-1)}`);

/** Apply `fn` to the parts of `text` outside "double quotes". */
const outsideQuotes = (text, fn) => String(text).split(/("(?:[^"\\]|\\.)*")/).map((p, i) => (i % 2 ? p : fn(p))).join('');

// ── reading the source ──────────────────────────────────────────────────────────────────────────────────────────

/** The same rows the mission parser reads: comments dropped, blank lines dropped, indentation and line kept. */
function rowsOf(source) {
  const rows = [];
  const lines = String(source).replace(/^﻿/, '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].replace(/^\s*#.*$/, '');
    line = line.replace(/\s+#\s.*$/, '');
    if (!line.trim()) continue;
    rows.push({ indent: line.length - line.trimStart().length, text: line.trim(), line: i + 1 });
  }
  return rows;
}
function treeOf(rows) {
  const root = { text: '', line: 0, children: [] };
  const stack = [{ indent: -1, node: root }];
  for (const row of rows) {
    const node = { text: row.text, line: row.line, children: [] };
    while (stack.length > 1 && row.indent <= stack[stack.length - 1].indent) stack.pop();
    stack[stack.length - 1].node.children.push(node);
    stack.push({ indent: row.indent, node });
  }
  return root.children;
}

/** True when this .thunder file is a mission written in sentences: its first line is `Mission: …`. */
export function isSentenceMission(source) {
  for (const raw of String(source ?? '').replace(/^﻿/, '').split(/\r?\n/)) {
    const t = raw.trim();
    if (!t || t.startsWith('#')) continue;
    return /^Mission:\s*\S/.test(t) && !/^\s/.test(raw);
  }
  return false;
}

// ── sentences -> the parser's rows ─────────────────────────────────────────────────────────────────────────────

const first = (t) => t.split(/\s+/)[0];
const after = (t) => t.split(/\s+/).slice(1).join(' ').trim();

// Keywords of more than one word, written as words: "outcome_contract" is "Outcome contract", "publishedBy" is
// "Published by". (forAll stays one word: "For all" would read as the start of "For all customers".)
const phraseOf = (w) => (w === 'forAll' ? w : w.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase());
const BY_PHRASE = new Map([...WORDS].map((w) => [phraseOf(w), w]).filter(([p, w]) => p !== w && p.includes(' ')));

/** A line in a sentence mission, re-cased for the parser: `Lifecycle Invoice:` -> `lifecycle Invoice`. */
function plainLine(text, hasChildren, parentWord) {
  if (parentWord && DATA.has(parentWord) && !/^Note\s+\w+\s*:/.test(text)) return text;
  if (!/^[A-Z]/.test(text)) return text;
  const words = text.split(/\s+/);
  let word = null; let used = 0;
  for (const n of [3, 2]) {
    if (words.length < n) continue;
    const phrase = lcFirst(words.slice(0, n).join(' ').replace(/:$/, ''));
    if (BY_PHRASE.has(phrase)) { word = BY_PHRASE.get(phrase); used = n; break; }
  }
  if (!word) {
    const lower = lcFirst(words[0].replace(/:$/, ''));
    if (!WORDS.has(lower)) return text;
    word = lower; used = 1;
  }
  const colon = words[used - 1].endsWith(':');
  const restText = words.slice(used).join(' ');
  if (word === 'note') return `note ${restText}${colon && !restText ? ':' : ''}`.replace(/\s+$/, '').replace(/^note$/, 'note');
  if (colon && restText) return `${word} ${restText}`;
  let t = restText ? `${word} ${restText}` : word;
  if (!hasChildren && colon) t += ':';
  if (hasChildren && t.endsWith(':')) t = t.slice(0, -1).trimEnd();
  return t;
}

function fieldRow(item) {
  const as = /^(.+?)\s+as\s+(.+)$/.exec(item);
  if (as) { const name = wordsName(as[1]); return name && `${name}: ${dropArticle(as[2].trim())}`; }
  const typeOnly = /^an?\s+([A-Z][\w.]*)$/.exec(item);
  if (typeOnly) return `${lcFirst(typeOnly[1])}: ${typeOnly[1]}`;
  return wordsName(item);
}

/** A decision's input phrases ("key seen") and their names ("keySeen"), longest first. */
const phrasesOf = (inputs) => inputs.map((n) => ({ words: nameWords(n), name: n })).filter((p) => p.words !== p.name).sort((a, b) => b.words.length - a.words.length);
const phraseRe = (p) => new RegExp(`(?<![\\w])${p.words.replace(/ /g, '\\s+')}(?![\\w])`, 'g');

const OPS_TO = [[/\bis\s+at\s+least\b/g, '>='], [/\bis\s+at\s+most\b/g, '<='], [/\bis\s+more\s+than\b/g, '>'], [/\bis\s+less\s+than\b/g, '<'], [/\bis\s+not\b/g, '!='], [/\bis\b/g, '==']];
const OPS_FROM = [[/\s*>=\s*/g, ' is at least '], [/\s*<=\s*/g, ' is at most '], [/\s*!=\s*/g, ' is not '], [/\s*==\s*/g, ' is '], [/\s*>\s*/g, ' is more than '], [/\s*<\s*/g, ' is less than ']];

/** "key seen is true and total is at least 50" -> "keySeen == true and total >= 50". */
export function conditionToExpr(text, inputs) {
  return outsideQuotes(text, (part) => {
    let s = part;
    for (const p of phrasesOf(inputs)) s = s.replace(phraseRe(p), p.name);
    for (const [re, op] of OPS_TO) s = s.replace(re, op);
    return s;
  });
}
/** "keySeen == true" -> "key seen is true". */
export function exprToCondition(expr, inputs) {
  return outsideQuotes(expr, (part) => {
    let s = part;
    for (const [re, words] of OPS_FROM) s = s.replace(re, words);
    for (const n of inputs) { const w = nameWords(n); if (w !== n) s = s.replace(new RegExp(`(?<![\\w.])${n}(?![\\w])`, 'g'), w); }
    return s;
  });
}

/** The decisions a sentence mission defines (`To invoice for key:` + `Receive …`), for its tests. */
function sentenceDecisions(tree) {
  const out = [];
  for (const n of tree) {
    const m = /^To\s+(.+?)\s*:$/.exec(n.text);
    if (!m) continue;
    const name = wordsTitle(m[1]) && ucFirst(wordsTitle(m[1]));
    if (!name) continue;
    const rec = n.children.find((c) => /^Receive\b/.test(c.text));
    const inputs = rec ? splitList(after(rec.text)).map(wordsName).filter(Boolean) : [];
    out.push({ words: m[1].trim(), name, inputs });
  }
  return out.sort((a, b) => b.words.length - a.words.length);
}

/**
 * The rows the mission parser reads, from a mission written in sentences, each with the line it came from; and the
 * sentences that could not be read, as problems: { rows, problems }.
 */
export function sentenceRows(source) {
  const tree = treeOf(rowsOf(source));
  const decisions = sentenceDecisions(tree);
  const rows = [];
  const problems = [];
  const push = (indent, text, line) => rows.push({ indent, text, line });
  const plain = (node, indent, parentWord) => {
    const text = plainLine(node.text, node.children.length > 0, parentWord);
    push(indent, text, node.line);
    const word = first(text);
    for (const c of node.children) plain(c, indent + 2, DATA.has(parentWord) ? parentWord : word);
  };
  const promiseChildren = (node, indent) => {
    for (const c of node.children) {
      const t = c.text;
      let m;
      if ((m = /^[Bb]ecause\s+(.*)$/.exec(t))) push(indent, `because ${m[1]}`, c.line);
      else if ((m = /^Checked\s+by\s+(.*)$/.exec(t))) {
        const w = first(m[1]).toLowerCase();
        push(indent, ['assertion', 'static', 'runtime', 'evidence', 'tool', 'approval', 'formal'].includes(w) ? `verify by ${m[1]}` : `verify ${m[1]}`, c.line);
        for (const d of c.children) plain(d, indent + 2, 'verify');
        continue;
      } else if ((m = /^Checked(?::\s*(.*))?$/.exec(t))) push(indent, `verify${m[1] ? ` ${m[1]}` : ''}`, c.line);
      else { plain(c, indent, 'guarantee'); continue; }
      for (const d of c.children) plain(d, indent + 2, 'because');
    }
  };
  const fields = (word, node) => {
    push(0, word, node.line);
    const inline = after(node.text).replace(/:$/, '').trim();
    if (inline) {
      for (const item of splitList(inline)) {
        const f = fieldRow(item);
        if (f) push(2, f, node.line); else problems.push({ line: node.line, message: `I can't read "${item}" as an input: write a name, then "as" and its kind, like "order as an Order".` });
      }
    }
    for (const c of node.children) {
      const f = fieldRow(c.text.replace(/:$/, ''));
      if (!f) { problems.push({ line: c.line, message: `I can't read "${c.text}" as an input: write a name, then "as" and its kind, like "order as an Order".` }); continue; }
      push(2, f, c.line);
      for (const d of c.children) plain(d, 4, 'field');
    }
  };
  const decision = (node, name) => {
    push(0, `decision ${name}`, node.line);
    const rec = node.children.find((c) => /^Receive\b/.test(c.text));
    const inputs = rec ? splitList(after(rec.text)).map(wordsName) : [];
    for (const c of node.children) {
      let m;
      if (c === rec) {
        push(2, 'inputs', c.line);
        for (const n of inputs) if (n) push(4, n, c.line);
        if (inputs.some((n) => !n)) problems.push({ line: c.line, message: 'Each input of a decision is a name of plain words, like "key seen".' });
      } else if ((m = /^Give\s+(.+?)\s+when\s+(.+)$/.exec(c.text))) {
        // A rule's name, when it has one, is in brackets at the end: "Give Reject when … (unapproved)".
        const named = /^(.*?)\s+\(([A-Za-z_][\w -]*)\)$/.exec(m[2]);
        const label = named && !/\b(?:and|or|not|is|in)\b/.test(named[2]) ? named[2].trim() : null;
        push(2, label ? `rule ${label}` : 'rule', c.line);
        push(4, `when ${conditionToExpr(label ? named[1] : m[2], inputs.filter(Boolean))}`, c.line);
        push(4, `return ${m[1]}`, c.line);
      } else if ((m = /^Give\s+(.+)$/.exec(c.text))) {
        push(2, 'default', c.line);
        push(4, `return ${m[1]}`, c.line);
      } else if (/^[A-Z]/.test(c.text) && WORDS.has(lcFirst(first(c.text).replace(/:$/, '')))) plain(c, 2, 'decision');
      else problems.push({ line: c.line, message: `A mission's "To" says what it decides: "Give <answer> when <condition>", then "Give <answer>" for everything else. "${c.text}" is not one of those.` });
    }
  };
  let test = null; // the classic `test` block the last `Test "…":` added a case to
  for (let i = 0; i < tree.length; i++) {
    const node = tree[i];
    const t = node.text;
    let m;
    if (!/^Test\s+"/.test(t)) test = null;
    if ((m = /^Mission:\s*(.+)$/.exec(t))) push(0, `mission ${wordsTitle(m[1]) ?? m[1].trim()}`, node.line);
    else if ((m = /^(Goal|Why|Problem):\s*(.*)$/.exec(t))) {
      push(0, m[1].toLowerCase(), node.line);
      if (m[2]) push(2, m[2], node.line);
      for (const c of node.children) plain(c, 2, m[1].toLowerCase());
    } else if (/^Receive\b/.test(t)) fields('input', node);
    else if (/^Give\b/.test(t)) fields('output', node);
    else if (/^Needs\b/.test(t)) {
      push(0, 'requires', node.line);
      const inline = after(t).replace(/:$/, '').trim();
      if (inline) for (const item of splitList(inline)) push(2, item, node.line);
      for (const c of node.children) plain(c, 2, 'requires');
    } else if ((m = /^(Guarantee|Never)\s+(.+)$/.exec(t)) && !/:$/.test(t)) {
      push(0, `${m[1].toLowerCase()} ${m[2]}`, node.line);
      promiseChildren(node, 2);
    } else if ((m = /^To\s+(.+?)\s*:$/.exec(t))) {
      const name = wordsTitle(m[1]) && ucFirst(wordsTitle(m[1]));
      if (name) decision(node, name);
      else problems.push({ line: node.line, message: `Name a decision in plain words, like "To invoice for key:".` });
    } else if ((m = /^Test\s+"([^"]*)"\s*:$/.exec(t))) {
      const ex = node.children.length === 1 && /^Expect\s+(.+?)\s+to\s+be\s+(.+)$/.exec(node.children[0].text);
      const call = ex && ex[1];
      const dec = call && decisions.find((d) => call === d.words || call.startsWith(`${d.words} with `));
      if (!dec) {
        const known = decisions.map((d) => `"${d.words}"`).join(', ');
        problems.push({ line: node.line, message: `A mission's test checks one of its decisions: "Expect <decision> with <inputs> to be <answer>"${known ? `, where the decision is ${known}` : ''}.` });
        test = null; continue;
      }
      const given = call === dec.words ? '' : call.slice(dec.words.length + 6);
      const phrases = dec.inputs.map((n) => ({ n, w: nameWords(n) })).sort((a, b) => b.w.length - a.w.length);
      const alt = phrases.map((p) => p.w.replace(/ /g, '\\s+')).join('|');
      const pairs = given ? given.split(new RegExp(`(?:,\\s*|\\s+and\\s+)(?=(?:${alt})\\s)`)) : [];
      const givenText = pairs.map((p) => { const ph = phrases.find((x) => new RegExp(`^${x.w.replace(/ /g, '\\s+')}\\s`).test(p)); return ph ? `${ph.n} ${p.slice(p.match(new RegExp(`^${ph.w.replace(/ /g, '\\s+')}`))[0].length).trim()}` : p; }).join(', ');
      if (!test || test.name !== dec.name) { push(0, `test ${dec.name}`, node.line); test = { name: dec.name }; }
      push(2, `case ${m[1]}`, node.line);
      if (givenText) push(4, `given ${givenText}`, node.children[0].line);
      push(4, `expect ${ex[2]}`, node.children[0].line);
    } else plain(node, 0, null);
  }
  return { rows, problems };
}

// ── older missions -> sentences (thunder upgrade) ──────────────────────────────────────────────────────────────


function lineInfo(source) {
  return String(source).replace(/^﻿/, '').split(/\r?\n/).map((raw, i) => {
    const full = /^\s*#/.test(raw);
    const code = full ? '' : raw.replace(/\s+#\s.*$/, '');
    return { raw, i, indent: raw.length - raw.trimStart().length, code: code.trim(), comment: full ? '' : raw.slice(code.length) };
  });
}

/** A classic block (its node and its lines) written in sentences, or null when there is no exact sentence form. */
function sentenceBlock(node, decisions) {
  const kw = first(node.text);
  const arg = after(node.text);
  const kids = node.children;
  const leaf = kids.every((c) => !c.children.length);
  if (kw === 'mission' && !kids.length) return [`Mission: ${titleWords(arg)}`];
  if (kw === 'title' && arg && !kids.length) return [`Title: ${arg.replace(/^"(.*)"$/, '$1')}`];
  if ((kw === 'goal' || kw === 'why' || kw === 'problem') && !arg && kids.length && leaf) {
    return [`${ucFirst(kw)}: ${kids[0].text}`, ...kids.slice(1).map((c) => `  ${c.text}`)];
  }
  if ((kw === 'input' || kw === 'output') && !arg && kids.length) {
    const word = kw === 'input' ? 'Receive' : 'Give';
    const items = kids.map((c) => {
      const m = /^([A-Za-z_]\w*)\s*:\s*(.+)$/.exec(c.text);
      if (!m) return /^[A-Za-z_]\w*$/.test(c.text) ? nameWords(c.text) : null;
      const [, name, type] = m;
      if (/,|\s(?:and|as)\s/.test(type)) return null;
      if (name === lcFirst(type) && /^[A-Z]\w*$/.test(type)) return `${article(type)}${type}`;
      if (WORD_FOR_KIND[type]) return `${nameWords(name)} as ${type === 'Int' ? 'a ' : ''}${WORD_FOR_KIND[type]}`;
      return `${nameWords(name)} as ${article(type)}${type}`;
    });
    if (items.some((x) => !x)) return null;
    const inline = `${word} ${joinList(items)}`;
    if (leaf && inline.length <= 96) return [inline];
    const out = [`${word}:`];
    kids.forEach((c, i) => { out.push(`  ${items[i]}`); for (const d of c.children) out.push(...upgradeLines(d, 4, 'field')); });
    return out;
  }
  if ((kw === 'guarantees' || kw === 'never') && !arg && kids.length && leaf) return kids.map((c) => `${kw === 'never' ? 'Never' : 'Guarantee'} ${c.text}`);
  if (kw === 'requires' && !arg && kids.length && leaf && kids.every((c) => /^[A-Z][\w.<>]*$/.test(c.text))) return [`Needs ${joinList(kids.map((c) => c.text))}`];
  if ((kw === 'guarantee' || kw === 'never') && arg) {
    const out = [`${ucFirst(kw)} ${arg}`];
    for (const c of kids) {
      const w = first(c.text); const a = after(c.text);
      if (w === 'because') { out.push(`  because ${a}`); for (const d of c.children) out.push(...upgradeLines(d, 4, 'because')); }
      else if (w === 'verify') {
        const byKind = /^by\s+(\w+)/.exec(a);
        const kinds = ['assertion', 'static', 'runtime', 'evidence', 'tool', 'approval', 'formal'];
        if (byKind && kinds.includes(byKind[1].toLowerCase())) out.push(`  Checked ${a}`);
        else if (!a) out.push('  Checked:');
        else if (/^by\s/.test(a) || kinds.includes(first(a).toLowerCase())) out.push(`  Checked: ${a}`);
        else out.push(`  Checked by ${a}`);
        for (const d of c.children) out.push(...upgradeLines(d, 4, 'verify'));
      } else out.push(...upgradeLines(c, 2, kw));
    }
    return out;
  }
  if (kw === 'decision' && arg) {
    const words = titleWords(arg);
    if (ucFirst(wordsTitle(words) ?? '') !== arg) return null;
    const inputsNode = kids.find((c) => c.text === 'inputs');
    const inputs = inputsNode ? inputsNode.children.map((c) => c.text) : [];
    if (!inputs.every((n) => /^[A-Za-z_]\w*$/.test(n) && wordsName(nameWords(n)) === n)) return null;
    const out = [`To ${lcFirst(words)}:`];
    if (inputsNode) out.push(`  Receive ${joinList(inputs.map(nameWords))}`);
    for (const c of kids) {
      if (c === inputsNode) continue;
      const w = first(c.text);
      const kv = Object.fromEntries(c.children.map((x) => [first(x.text), after(x.text)]));
      if (w === 'rule') {
        if (c.children.some((x) => x.children.length) || Object.keys(kv).sort().join() !== 'return,when' || c.children.length !== 2) return null;
        const name = after(c.text);
        if (name && (!/^[A-Za-z_][\w -]*$/.test(name) || /\b(?:and|or|not|is|in)\b/.test(name))) return null;
        out.push(`  Give ${kv.return} when ${exprToCondition(kv.when, inputs)}${name ? ` (${name})` : ''}`);
      } else if (w === 'default') {
        const inline = after(c.text);
        if (inline && !c.children.length) out.push(`  Give ${inline}`);
        else if (!inline && c.children.length === 1 && kv.return) out.push(`  Give ${kv.return}`);
        else return null;
      } else out.push(...upgradeLines(c, 2, 'decision'));
    }
    decisions.set(arg, { words: lcFirst(words), inputs });
    return out;
  }
  if (kw === 'test' && arg && decisions.has(arg)) {
    const dec = decisions.get(arg);
    const out = [];
    for (const c of kids) {
      const cname = after(c.text);
      if (first(c.text) !== 'case' || !cname || cname.includes('"')) return null;
      const g = c.children.find((x) => first(x.text) === 'given');
      const e = c.children.find((x) => first(x.text) === 'expect');
      if (!e || c.children.length !== (g ? 2 : 1) || c.children.some((x) => x.children.length)) return null;
      const pairs = g ? after(g.text).split(',').map((p) => p.trim().split(/\s+/)) : [];
      if (pairs.some((p) => !dec.inputs.includes(p[0]) || /\sand\s/.test(p.slice(1).join(' ')))) return null;
      const given = pairs.map((p) => `${nameWords(p[0])} ${p.slice(1).join(' ')}`.trim());
      if (out.length) out.push('');
      out.push(`Test "${cname}":`, `  Expect ${dec.words}${given.length ? ` with ${given.join(' and ')}` : ''} to be ${after(e.text)}`);
    }
    return out.length ? out : null;
  }
  return null;
}

/** A classic node and its children, re-cased and with colons, as sentence lines. */
function upgradeLines(node, indent, parentWord) {
  const pad = ' '.repeat(indent);
  let text = node.text;
  const w = first(text);
  if (!(parentWord && DATA.has(parentWord)) || w === 'note') {
    if (WORDS.has(w) && /^[a-z]/.test(w)) {
      text = ucFirst(phraseOf(w)) + text.slice(w.length);
      if (node.children.length && !text.endsWith(':')) text += ':';
    }
  }
  const word = first(node.text);
  const out = [pad + text];
  for (const c of node.children) out.push(...upgradeLines(c, indent + 2, DATA.has(parentWord) ? parentWord : word));
  return out;
}

/** The mission model of a text, without line numbers (for checking that an upgrade means the same). */
const model = (text) => JSON.stringify(parseIntent(text), (k, v) => (k === 'line' || k === 'sourceSpan' ? undefined : v));

/**
 * An older (lowercase-block) mission written in Thunder's sentences, with its comments and blank lines kept:
 * { source, changed, kept } where `kept` lists the blocks left in the older form because no sentence form means
 * exactly the same (they still work: both forms can be mixed in one file).
 */
export function upgradeMission(source) {
  const text = String(source ?? '');
  if (isSentenceMission(text)) return { source: text, changed: false, kept: [] };
  const lines = lineInfo(text);
  const rows = rowsOf(text);
  const tree = treeOf(rows);
  if (!tree.length || first(tree[0].text) !== 'mission') return { source: text, changed: false, kept: [], notMission: true };
  const lastLine = (n) => (n.children.length ? lastLine(n.children.at(-1)) : n.line);
  const out = [];
  const kept = [];
  const decisions = new Map();
  const context = { classic: [], sentence: [] }; // the decisions so far, for blocks that use them (tests)
  const means = (node, classic, sentence) => (first(node.text) === 'mission'
    ? model(classic.join('\n')) === model(sentence.join('\n'))
    : model(['mission Check', ...context.classic, ...classic].join('\n')) === model(['Mission: Check', ...context.sentence, ...sentence].join('\n')));
  let at = 0; // next source line index to copy
  for (const node of tree) {
    const start = node.line - 1; const end = lastLine(node) - 1;
    while (at < start) out.push(lines[at++].raw);
    const inside = lines.slice(start, end + 1);
    const classic = inside.map((l) => l.raw);
    const tidy = inside.every((l) => l.code && !l.comment);
    const flat = [];
    (function walk(n) { flat.push(n); for (const c of n.children) walk(c); })(node);
    let block = sentenceBlock(node, decisions);
    // With comments or blank lines inside, a sentence form that keeps one line per line keeps them too.
    if (block && !tidy) {
      if (block.length !== flat.length) block = null;
      else {
        const byLine = new Map(flat.map((n, k) => [n.line - 1, block[k]]));
        block = inside.map((l) => (byLine.has(l.i) ? byLine.get(l.i) + l.comment : l.raw));
      }
    }
    if (block && !means(node, classic, block)) { if (first(node.text) === 'decision') decisions.delete(after(node.text)); block = null; }
    if (!block) {
      // Re-case line by line, keeping each line's comment and the blank and comment lines between them.
      const generic = upgradeLines(node, 0, null);
      const byLine = new Map(flat.map((n, k) => [n.line - 1, generic[k].trim()]));
      block = inside.map((l) => (byLine.has(l.i) ? l.raw.slice(0, l.indent) + byLine.get(l.i) + l.comment : l.raw));
      if (first(node.text) === 'mission') block = [`Mission: ${titleWords(after(node.text))}${lines[start].comment}`];
      if (!means(node, classic, block)) { block = classic; kept.push(`${first(node.text)}${after(node.text) ? ` ${after(node.text)}` : ''} (line ${node.line})`); }
    }
    out.push(...block);
    if (first(node.text) === 'decision') { context.classic.push(...classic); context.sentence.push(...block); }
    at = end + 1;
  }
  while (at < lines.length) out.push(lines[at++].raw);
  const result = out.join('\n');
  return { source: result, changed: result !== text, kept };
}
