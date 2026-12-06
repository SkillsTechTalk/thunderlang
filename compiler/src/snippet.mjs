// Read a pasted snippet for a person: what kind of text it is, which language, what is wrong with it, what it decides,
// and what it does step by step. This is what the paste box on the site runs (in a worker, so a hostile paste can
// never freeze the page).
//
// The reader (readCode) is built for files and functions. People paste scripts and fragments too: two lines of
// Python with an input() and an if, a loop, a switch on its own. When the code has statements outside any function,
// it is read again wrapped in one (`snippet`), and every line number is moved back to the line that was pasted.
//
// Browser-safe and deterministic.
import { readCode, detectLanguage, READ_LANGUAGES } from './read.mjs';
import { guessLanguage, textKind, codeFromMarkdown, fenceLanguage, MAX_SCAN } from './guess-language.mjs';
import { codeProblems } from './code-problems.mjs';

/** Longer pastes are not read here: the full reader (/read, or `thunder read`) takes whole files. */
export const MAX_SNIPPET = 30000;

/** Languages a snippet can be read as, in the order a picker shows them. */
export const SNIPPET_LANGUAGES = ['python', 'javascript', 'typescript', 'java', 'csharp', 'go', 'rust', 'ruby', 'php', 'kotlin', 'swift', 'c', 'cpp', 'sql', 'shell'];

/**
 * The language to read the code as: { language, sure, how, alternatives }.
 * `how` is 'chosen' (the person picked it), 'fence' (a ```python fence said so), or 'guessed'.
 * @param {string} code
 * @param {{ language?: string | null, hint?: string | null }} [opts]
 */
export function pickLanguage(code, { language = null, hint = null } = {}) {
  if (language) return { language, sure: true, how: 'chosen', alternatives: [] };
  if (hint) return { language: hint, sure: true, how: 'fence', alternatives: [] };
  const g = guessLanguage(code);
  const alternatives = g.ranked.filter((l) => l !== g.language).slice(0, 3);
  if (g.sure) return { language: g.language, sure: true, how: 'guessed', alternatives };
  const COMMON = ['javascript', 'python', 'java', 'csharp', 'typescript'];
  // Not sure: the declaration-based detector knows whole files; trust it when it names something specific.
  const d = detectLanguage(code);
  const language2 = d !== 'javascript' ? d : g.language ?? 'javascript';
  return { language: language2, sure: false, how: 'guessed', alternatives: [...new Set([g.language, ...alternatives, ...COMMON])].filter((l) => l && l !== language2).slice(0, 3) };
}

// Top-level statements wrapped in one function, and how many lines the wrapper adds above them.
function wrap(code, language) {
  const lines = code.split('\n');
  const indent = (n) => lines.map((l) => (l ? ' '.repeat(n) + l : l)).join('\n');
  switch (language) {
    case 'python': return { src: `def snippet():\n${indent(4)}\n    pass\n`, offset: 1 };
    case 'ruby': return { src: `def snippet\n${indent(2)}\nend\n`, offset: 1 };
    case 'java': return { src: `class Snippet { void snippet() {\n${code}\n}}\n`, offset: 1 };
    case 'csharp': return { src: `class Snippet { void SnippetCode() {\n${code}\n}}\n`, offset: 1 };
    case 'go': return { src: `func snippet() {\n${code}\n}\n`, offset: 1 };
    case 'rust': return { src: `fn snippet() {\n${code}\n}\n`, offset: 1 };
    case 'swift': return { src: `func snippet() {\n${code}\n}\n`, offset: 1 };
    case 'kotlin': return { src: `fun snippet() {\n${code}\n}\n`, offset: 1 };
    case 'php': return { src: `<?php function snippet() {\n${code.replace(/^\s*<\?php\b/, '     ')}\n}\n`, offset: 1 };
    case 'c': case 'cpp': return { src: `void snippet(void) {\n${code}\n}\n`, offset: 1 };
    case 'javascript': case 'typescript': return { src: `function snippet() {\n${code}\n}\n`, offset: 1 };
    default: return null;
  }
}

// Does the code have statements outside any function or class? (Then wrapping it reads them.)
function hasTopLevelStatements(code, language) {
  const lines = code.split('\n').filter((l) => l.trim() && !/^\s*(?:#|\/\/|\/\*|\*|--|@)/.test(l));
  if (!lines.length) return false;
  if (language === 'python' || language === 'ruby') return lines.some((l) => /^\S/.test(l) && !/^(?:def|class|async\s+def|import|from|module|require|end\b|@)/.test(l));
  // Brace languages: something at depth 0 that is not a declaration.
  let depth = 0;
  for (const l of code.split('\n')) {
    const t = l.trim();
    if (depth === 0 && /^(?:if|for|foreach|while|switch|match|when|return|try|do|else|case|loop|select|let|var|const|val|echo|print|console|System|Console|fmt)\b/.test(t)) return true;
    if (depth === 0 && t && !/^(?:\/\/|\/\*|\*|#|@|import\b|package\b|using\b|use\b|namespace\b|export\s+(?:default\s+)?(?:function|class|interface|type|const\s+\w+\s*=\s*\(|enum)|(?:public|private|protected|internal|static|abstract|final|sealed|async|pub|fn|func|fun|function|class|interface|struct|enum|impl|trait|type|record|object|data|<\?php|\}|\)|;))/.test(t) && !/^(?:[\w<>[\],.?* ]+\s+)?\w+\s*\([^;]*\)\s*(?:->\s*[^{]+|:\s*[^{=]+|throws\s+[\w, ]+)?\s*\{?\s*$/.test(t)) return true;
    for (const ch of t.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '')) { if (ch === '{') depth++; else if (ch === '}') depth = Math.max(0, depth - 1); }
  }
  return false;
}

// Move every `line` (and span) in a reading back by `offset`, and call the wrapper "this code".
function unwrap(value, offset) {
  if (Array.isArray(value)) return value.map((v) => unwrap(v, offset));
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if ((k === 'line' || k === 'startLine' || k === 'endLine' || k === 'otherwiseLine') && typeof v === 'number') out[k] = Math.max(1, v - offset);
    else if (k === 'expr') out[k] = v;
    else out[k] = unwrap(v, offset);
  }
  return out;
}

// Plain words for a type name, as the reader says them.
const TYPE_WORDS = { string: 'text', String: 'text', str: 'text', '&str': 'text', number: 'number', int: 'whole number', Int: 'whole number', i32: 'whole number', i64: 'whole number', u32: 'whole number', long: 'whole number', Long: 'whole number', Integer: 'whole number', float: 'number', double: 'number', Double: 'number', f64: 'number', decimal: 'number', boolean: 'yes or no', bool: 'yes or no', Boolean: 'yes or no' };
const typeWords = (t) => { const x = t.trim().replace(/[?;,]$/, ''); return TYPE_WORDS[x] ?? (/\[\]$|^(?:List|Array|Vec)</.test(x) ? `list of ${typeWords(x.replace(/\[\]$/, '').replace(/^(?:List|Array|Vec)<(.*)>$/, '$1'))}` : x); };
const lineAt = (code, index) => code.slice(0, index).split('\n').length;

/**
 * What a snippet declares without running anything: records and their fields, and named sets of choices.
 * [{ name, line, kind: 'record' | 'choices', fields?: [{ name, type }], choices?: [string] }]
 */
export function declarations(code, language) {
  const out = [];
  const fieldsFrom = (body, re) => [...body.matchAll(re)].map((m) => ({ name: m[1], type: typeWords(m[2]) }));
  if (language === 'typescript' || language === 'javascript') {
    for (const m of code.matchAll(/\binterface\s+(\w+)[^{]*\{([^}]*)\}/g)) out.push({ name: m[1], line: lineAt(code, m.index), kind: 'record', fields: fieldsFrom(m[2], /(\w+)\??\s*:\s*([^;\n]+)/g) });
    for (const m of code.matchAll(/\btype\s+(\w+)\s*=\s*((?:\s*\|?\s*(?:"[^"]*"|'[^']*'))+)\s*;?/g)) out.push({ name: m[1], line: lineAt(code, m.index), kind: 'choices', choices: [...m[2].matchAll(/"([^"]*)"|'([^']*)'/g)].map((c) => c[1] ?? c[2]) });
    for (const m of code.matchAll(/\btype\s+(\w+)\s*=\s*\{([^}]*)\}/g)) out.push({ name: m[1], line: lineAt(code, m.index), kind: 'record', fields: fieldsFrom(m[2], /(\w+)\??\s*:\s*([^;,\n]+)/g) });
  }
  if (language === 'kotlin') for (const m of code.matchAll(/\bdata\s+class\s+(\w+)\s*\(([^)]*)\)/g)) out.push({ name: m[1], line: lineAt(code, m.index), kind: 'record', fields: fieldsFrom(m[2], /(?:val|var)\s+(\w+)\s*:\s*([\w<>?]+)/g) });
  if (language === 'java' || language === 'csharp') for (const m of code.matchAll(/\brecord\s+(\w+)\s*\(([^)]*)\)/g)) out.push({ name: m[1], line: lineAt(code, m.index), kind: 'record', fields: fieldsFrom(m[2], /([\w<>[\]?]+)\s+(\w+)/g).map((f) => ({ name: f.type, type: typeWords(f.name) })) });
  if (language === 'c' || language === 'cpp' || language === 'go' || language === 'rust' || language === 'swift') {
    for (const m of code.matchAll(/\b(?:type\s+(\w+)\s+struct|struct\s+(\w+))\s*\{([^}]*)\}/g)) {
      const body = m[3];
      const fields = language === 'go' ? fieldsFrom(body, /^\s*(\w+)\s+([\w.*[\]]+)/gm)
        : language === 'rust' ? fieldsFrom(body, /(?:pub\s+)?(\w+)\s*:\s*([^,\n]+)/g)
        : language === 'swift' ? fieldsFrom(body, /(?:let|var)\s+(\w+)\s*:\s*([^\n=]+)/g)
        : [...body.matchAll(/([\w\s*]+?)\s+\**(\w+)\s*(?:\[[^\]]*\])?\s*;/g)].map((f) => ({ name: f[2], type: typeWords(f[1].replace(/\b(?:const|unsigned)\s+/g, '')) }));
      out.push({ name: m[1] ?? m[2], line: lineAt(code, m.index), kind: 'record', fields });
    }
  }
  if (language === 'python') for (const m of code.matchAll(/^class\s+(\w+)[^:\n]*:\n((?:[ \t]+\w+\s*:\s*[^\n]+\n?)+)/gm)) out.push({ name: m[1], line: lineAt(code, m.index), kind: 'record', fields: fieldsFrom(m[2], /^[ \t]+(\w+)\s*:\s*([^=\n]+)/gm) });
  return out.filter((d) => (d.fields?.length ?? 0) + (d.choices?.length ?? 0) > 0);
}

/** One SQL statement in plain words, with its line, or null. Reads SELECT, UPDATE, DELETE and INSERT. */
export function sqlInWords(code) {
  const out = [];
  const plain = (cond) => cond.replace(/\s+/g, ' ').trim().replace(/\s*>=\s*/g, ' is at least ').replace(/\s*<=\s*/g, ' is at most ').replace(/\s*<>\s*|\s*!=\s*/g, ' is not ').replace(/\s*>\s*/g, ' is more than ').replace(/\s*<\s*/g, ' is less than ').replace(/\s*=\s*/g, ' is ').replace(/\bAND\b/gi, 'and').replace(/\bOR\b/gi, 'or').replace(/\bIS NOT NULL\b/gi, 'is set').replace(/\bIS NULL\b/gi, 'is not set').replace(/\bLIKE\b/gi, 'looks like');
  for (const m of code.matchAll(/\b(SELECT|UPDATE|DELETE\s+FROM|INSERT\s+INTO)\b([\s\S]*?)(?:;|$(?![\s\S]))/gi)) {
    const verb = m[1].toUpperCase().split(/\s+/)[0];
    const body = m[2];
    const where = body.match(/\bWHERE\b([\s\S]*?)(?=\bGROUP\s+BY\b|\bORDER\s+BY\b|\bLIMIT\b|\bRETURNING\b|$)/i)?.[1];
    const line = lineAt(code, m.index);
    let says = null;
    if (verb === 'SELECT') {
      const cols = body.match(/^([\s\S]*?)\bFROM\b/i)?.[1]?.replace(/\s+/g, ' ').trim();
      const from = body.match(/\bFROM\s+([\w.]+)/i)?.[1];
      const joins = [...body.matchAll(/\bJOIN\s+([\w.]+)/gi)].map((j) => j[1]);
      if (!from) continue;
      const what = !cols || cols === '*' ? 'every column' : /\bCASE\b/i.test(cols) ? 'values chosen case by case' : cols.split(/\s*,\s*/).map((c) => c.replace(/^.*\bAS\s+/i, '')).join(', ');
      says = `Reads ${what} from ${from}${joins.length ? ` joined with ${joins.join(' and ')}` : ''}${where ? `, only where ${plain(where)}` : ''}`;
      const order = body.match(/\bORDER\s+BY\s+([\w.]+)(\s+DESC)?/i);
      if (order) says += `, sorted by ${order[1]}${order[2] ? ', largest first' : ''}`;
      const limit = body.match(/\bLIMIT\s+(\d+)/i);
      if (limit) says += `, at most ${limit[1]} rows`;
    } else if (verb === 'UPDATE') {
      const t = body.match(/^\s*([\w.]+)/)?.[1];
      const set = body.match(/\bSET\b([\s\S]*?)(?=\bWHERE\b|$)/i)?.[1]?.replace(/\s+/g, ' ').trim();
      says = `Changes ${t}: sets ${set?.replace(/\s*=\s*/g, ' to ')}${where ? `, only where ${plain(where)}` : ', on every row'}`;
    } else if (verb === 'DELETE') {
      const t = body.match(/^\s*([\w.]+)/)?.[1];
      says = `Deletes rows from ${t}${where ? ` where ${plain(where)}` : ' (every row: there is no WHERE)'}`;
    } else {
      const t = body.match(/^\s*([\w.]+)/)?.[1];
      says = `Adds a row to ${t}`;
    }
    if (says) out.push({ line, says });
  }
  return out;
}

// Output to the screen says "Shows", not "Writes a log or message": a script's print() is what its person sees.
const PRINTS = /^(?:print|println|printf|puts|echo|console\.log|System\.out\.print(?:ln)?|Console\.Write(?:Line)?|fmt\.Print(?:ln|f)?|cout)$/;
function shows(steps) {
  return steps.map((st) => {
    const next = { ...st };
    if (st.kind === 'call' && PRINTS.test(String(st.callee ?? '')) && /^Writes a log or message/.test(st.says)) {
      next.says = st.says.replace(/^Writes a log or message(?: to [^:]+)?:? ?/, 'Shows ').trim();
      // Nothing after "Shows": say what is shown from the call itself (print(this) shows this).
      if (next.says === 'Shows') { const arg = String(st.code ?? '').match(/\(([^()]*)\)/)?.[1]?.trim(); next.says = arg ? `Shows ${arg}` : 'Shows an empty line'; }
    }
    // "use strict" (JavaScript) turns on strict mode: it is a setting, not a step to leave unread.
    if (/^\s*["']use strict["'];?\s*$/.test(String(st.code ?? ''))) { next.kind = 'set'; next.says = 'Turns on strict mode, so silent mistakes stop the code with an error'; next.explained = true; }
    for (const k of ['children', 'otherwise']) if (Array.isArray(st[k])) next[k] = shows(st[k]);
    return next;
  });
}

const decisionsOf = (reading) => reading.items.filter((i) => i.kind === 'decision');
// How much a reading says: decisions first, then readable steps.
const worth = (reading) => decisionsOf(reading).length * 1000 + stepCount(reading);
const stepCount = (reading) => reading.items.reduce((n, i) => n + (i.steps?.length ?? 0), 0);

/**
 * Everything the paste box shows, as data:
 *   { kind, code, language, sure, how, alternatives, fromMarkdown, problems, decisions, functions, wrapped, tooLong }
 * kind is 'code' or what the text is instead ('empty', 'prose', 'json', 'html', 'yaml', 'binary'); only 'code' is read.
 * Never throws: a reader failure becomes `failed` with the reason.
 * @param {string} text
 * @param {{ language?: string | null }} [opts]
 */
export function readSnippet(text, { language = null } = {}) {
  const raw = String(text ?? '').replace(/\r\n?/g, '\n');
  const tooLong = raw.length > MAX_SNIPPET;
  const md = codeFromMarkdown(raw.slice(0, MAX_SCAN * 5));
  const code = (md ? md.code : raw).slice(0, MAX_SNIPPET);
  const kind = language ? (code.trim() ? 'code' : 'empty') : textKind(code);
  const base = { kind, code, fromMarkdown: md ? md.blocks : 0, tooLong, problems: [], decisions: [], functions: [], declares: [], statements: [], wrapped: false };
  if (kind !== 'code') return { ...base, language: null, sure: false, how: null, alternatives: [] };
  const pick = pickLanguage(code, { language, hint: fenceLanguage(md?.hint) });
  const lang = READ_LANGUAGES.includes(pick.language) ? pick.language : 'javascript';
  const out = { ...base, ...pick, language: lang };
  try { out.problems = codeProblems(code, lang); } catch (e) { out.problems = []; }
  let reading;
  try { reading = readCode(code, { language: lang }); } catch (e) { return { ...out, failed: e instanceof Error ? e.message : 'This code could not be read.' }; }
  // Scripts and fragments: read the top-level statements as one function.
  const w = hasTopLevelStatements(code, lang) ? wrap(code, lang) : null;
  if (w) {
    try {
      const again = readCode(w.src, { language: lang });
      if (worth(again) > worth(reading)) { reading = unwrap(again, w.offset); out.wrapped = true; }
    } catch { /* keep the first reading */ }
  }
  reading = { ...reading, items: reading.items.map((it) => (it.steps ? { ...it, steps: shows(it.steps) } : it)) };
  out.decisions = decisionsOf(reading);
  out.functions = reading.items.filter((i) => i.kind === 'function' && (i.steps?.length ?? 0) > 0).map((f) => (f.name === 'snippet' || f.name === 'SnippetCode' ? { ...f, name: 'this code', label: 'This code', top: true } : f));
  out.decisions = out.decisions.map((d) => (d.name === 'snippet' || d.name === 'SnippetCode' ? { ...d, name: 'this code', label: 'This code' } : d));
  try { out.declares = declarations(code, lang); } catch { out.declares = []; }
  if (lang === 'sql') { try { out.statements = sqlInWords(code); } catch { out.statements = []; } }
  out.reading = reading;
  return out;
}
