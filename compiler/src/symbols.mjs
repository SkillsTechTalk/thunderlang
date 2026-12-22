// Names in Thunder files, where each is defined and used: go to definition, find references, and rename (roadmap
// 2.4). Browser-safe: it reads nothing itself; give it the files ([{ path, source }]).
//
// Thunder Core programs (names can be several words: "decide refund", "review limit"):
//   functions        To decide refund:            used as  decide refund with order and $10
//   data types       A Refund is one of: / A Customer has:   as Refund, a Customer with …, list of Customers
//   alternatives     Approved with … (in a data type)          a approved Refund, Approved:, refund is approved
//   values           Keep review limit at $100, Store orders as …, a Set at the top of a file
//   inputs, locals   Receive order as Order, Set left to …, For each item in …   (only inside their function)
// A project's tests/ files see its src/ files, as in thunder test, so a function's references include its tests.
// Fields are not covered yet: a field is written without its data type ("with amount $5"), so renaming one safely
// needs the checker's types. Endpoints are named by their route and are not renamed.
//
// Missions (names are single identifiers): decisions, lifecycles, data, services, events and the other named blocks,
// rules inside a decision, and the fields listed under input, output, and data. A name is used wherever the same
// identifier stands as a whole word outside text and comments in that file.
//
// Every position here is 1-based (line, col), like the compiler's diagnostics. A rename is refused, with the reason,
// when the new name is not a valid name, is already used, or would make any file have more problems than before.

import { compileFiles } from './core/files.mjs';
import { compileCore, parseCore, seedFrom } from './core/index.mjs';
import { RESERVED } from './core/parser.mjs';
import { fileKind } from './core/kind.mjs';

const isTestPath = (p) => /(^|\/)tests\//.test(p);
const projectOf = (p) => { const m = /^(.*?)(?:^|\/)(?:src|tests)\//.exec(p); return m ? m[1] : ''; };
const isCore = (f) => /\.thunder$/i.test(f.path) && fileKind(f.source).kind === 'program';
const KIND_WORDS = { __proto__: null, function: 'function', type: 'data type', alternative: 'alternative', value: 'value', local: 'value', input: 'input' };

// ------------------------------------------------------------------ spans

/** The length of the name written at `col` on `text` (its words, any spacing, any case), or null if it is not there. */
function spanAt(text, col, name, plural = false) {
  const words = String(name).trim().split(/\s+/);
  let i = col - 1;
  if (i < 0) return null;
  for (let w = 0; w < words.length; w++) {
    if (w > 0) { const sp = /^\s+/.exec(text.slice(i)); if (!sp) return null; i += sp[0].length; }
    const word = words[w];
    if (text.slice(i, i + word.length).toLowerCase() !== word.toLowerCase()) return null;
    i += word.length;
  }
  let isPlural = false;
  if (plural && /^s(?![\p{L}\p{N}_])/u.test(text.slice(i))) { i += 1; isPlural = true; }
  if (/^[\p{L}\p{N}_]/u.test(text.slice(i))) return null;
  return { length: i - (col - 1), plural: isPlural };
}

// ------------------------------------------------------------------ Thunder Core

function compileProject(coreFiles) {
  const results = [];
  // The checker rewrites parts of the tree (Depending on becomes an If chain), so names are read from a tree
  // straight from the parser (`parsed`); the compiled result gives the diagnostics.
  for (const r of compileFiles(coreFiles.filter((x) => !isTestPath(x.path)).map((f) => ({ path: f.path, source: f.source, kind: 'src' })), (f) => ({ file: f.path }))) results.push({ ...r, parsed: parseCore(r.source, r.uses.length ? { seed: seedFrom(r.uses) } : {}) });
  for (const f of coreFiles.filter((x) => isTestPath(x.path))) {
    const root = projectOf(f.path);
    const seen = results.filter((r) => r.kind === 'src' && projectOf(r.path) === root);
    results.push({ ...compileCore(f.source, { file: f.path, imported: seen }), parsed: parseCore(f.source, { seed: seedFrom(seen) }), path: f.path, source: f.source, kind: 'test' });
  }
  return results;
}

/** Names a function sets or receives: its locals. */
function localsOf(fn) {
  const out = new Set(fn.params.map((p) => p.name));
  const walk = (n) => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!n || typeof n !== 'object') return;
    if (n.k === 'set' && n.target?.k === 'name') out.add(n.target.name);
    if (n.k === 'each') for (const v of n.vars ?? []) out.add(v.name);
    if ((n.k === 'range' || n.k === 'openFile') && n.v) out.add(n.v.name);
    for (const v of Object.values(n)) if (v && typeof v === 'object') walk(v);
  };
  walk(fn.body);
  return out;
}

function coreOccurrences(coreFiles) {
  const results = compileProject(coreFiles);
  const occ = [];
  // Global names, across the files (a project's names are shared, as in thunder build).
  const values = new Set();
  const altRecords = new Map(); // alternative -> [data types]
  for (const r of results) for (const s of r.parsed?.body ?? []) {
    if (s.k === 'keep' || s.k === 'store') values.add(s.name);
    if (s.k === 'set' && s.target?.k === 'name') values.add(s.target.name);
    if (s.k === 'each') for (const v of s.vars ?? []) values.add(v.name);
    if (s.k === 'range' && s.v) values.add(s.v.name);
    if (s.k === 'record' && s.alts) for (const a of s.alts) altRecords.set(a.name, [...(altRecords.get(a.name) ?? []), s.name]);
  }
  for (const r of results) {
    const lines = r.source.replace(/\r\n?/g, '\n').split('\n');
    const add = (o) => {
      if (o.col == null || o.line == null || !o.text) return;
      const sp = spanAt(lines[o.line - 1] ?? '', o.col, o.text, o.kind === 'type');
      if (!sp) return;
      const dup = occ.find((x) => x.id === o.id && x.path === r.path && x.line === o.line && x.col === o.col);
      if (dup) { dup.def = dup.def || o.def; return; }
      occ.push({ ...o, path: r.path, length: sp.length, plural: sp.plural, written: (lines[o.line - 1] ?? '').substr(o.col - 1, sp.length) });
    };
    const altOf = (alt, record) => {
      const recs = record ? [record] : altRecords.get(alt) ?? [];
      return recs.length === 1 ? recs[0] : null;
    };
    const walk = (n, ctx) => {
      if (Array.isArray(n)) { n.forEach((x) => walk(x, ctx)); return; }
      if (!n || typeof n !== 'object') return;
      const skip = new Set();
      const nameRef = (node, def) => {
        const local = ctx.locals?.has(node.name);
        if (local) add({ id: `local:${r.path}:${ctx.fn.name}:${node.name}`, kind: ctx.params?.has(node.name) ? 'input' : 'local', name: node.name, text: node.text, line: node.line, col: node.col, def, ...(ctx.fn.endpoint && ctx.params?.has(node.name) ? { endpoint: ctx.fn.text } : {}) });
        else if (values.has(node.name)) add({ id: `value:${node.name}`, kind: 'value', name: node.name, text: node.text, line: node.line, col: node.col, def });
      };
      switch (n.k) {
        case 'func': {
          if (!n.endpoint) add({ id: `function:${n.name}`, kind: 'function', name: n.name, text: n.text, line: n.line, col: n.col, def: true });
          const locals = localsOf(n);
          const inner = { fn: n, locals, params: new Set(n.params.map((p) => p.name)) };
          for (const p of n.params) {
            add({ id: `local:${r.path}:${n.name}:${p.name}`, kind: 'input', name: p.name, text: p.text, line: p.line, col: p.col, def: true, ...(n.endpoint ? { endpoint: n.text } : {}) });
            walk(p.type, inner); walk(p.dflt, inner);
          }
          walk(n.body, inner);
          return;
        }
        case 'record':
          if (Array.isArray(n.fields)) {
            add({ id: `type:${n.name}`, kind: 'type', name: n.name, text: n.text, line: n.line, col: n.col, def: true });
            for (const a of n.alts ?? []) {
              add({ id: `alternative:${n.name}:${a.name}`, kind: 'alternative', name: a.name, text: a.text, line: a.line, col: a.col, def: true });
              for (const f of a.fields) walk(f.type, ctx);
            }
            for (const f of n.fields) if (!f.hidden && !n.alts) walk(f.type, ctx);
            walk(n.rules, ctx);
            return;
          }
          add({ id: `type:${n.name}`, kind: 'type', name: n.name, text: n.name, line: n.line, col: n.col, def: false });
          return;
        case 'new':
          if (n.recordCol) add({ id: `type:${n.record}`, kind: 'type', name: n.record, text: n.record, line: n.line, col: n.recordCol, def: false });
          if (n.alt && n.altCol) add({ id: `alternative:${n.record}:${n.alt}`, kind: 'alternative', name: n.alt, text: n.altText ?? n.alt, line: n.line, col: n.altCol, def: false });
          for (const f of n.fields ?? []) walk(f.e, ctx);
          return;
        case 'isAlt': {
          const rec = altOf(n.alt);
          if (rec) add({ id: `alternative:${rec}:${n.alt}`, kind: 'alternative', name: n.alt, text: n.text, line: n.line, col: n.col, def: false });
          walk(n.e, ctx);
          return;
        }
        case 'depending':
          walk(n.subject, ctx);
          for (const c of n.cases) {
            const rec = altOf(c.alt);
            if (rec) add({ id: `alternative:${rec}:${c.alt}`, kind: 'alternative', name: c.alt, text: c.text, line: c.line, col: c.col, def: false });
            walk(c.body, ctx);
          }
          walk(n.otherwise, ctx);
          return;
        case 'set':
          if (n.target?.k === 'name') { nameRef(n.target, true); skip.add('target'); }
          break;
        case 'keep': case 'store':
          add({ id: `value:${n.name}`, kind: 'value', name: n.name, text: n.text, line: n.line, col: n.col, def: true, ...(n.k === 'store' ? { store: true } : {}) });
          break;
        case 'each':
          for (const v of n.vars ?? []) nameRef({ ...v, line: n.line }, true);
          skip.add('vars');
          break;
        case 'range': case 'openFile':
          if (n.v) nameRef({ ...n.v, line: n.line }, true);
          skip.add('v');
          break;
        case 'name':
          nameRef(n, false);
          return;
        case 'call':
          add({ id: `function:${n.name}`, kind: 'function', name: n.name, text: n.text, line: n.line, col: n.col, def: false });
          break;
        default:
      }
      for (const [k, v] of Object.entries(n)) if (!skip.has(k) && v && typeof v === 'object') walk(v, ctx);
    };
    walk(r.parsed?.body ?? [], {});
  }
  return { occ, results };
}

// ------------------------------------------------------------------ missions

const MISSION_BLOCKS = /^(decision|lifecycle|data|service|event|api|scenario|property|capability|component|interface|command|database|artifact|evaluation|metric|outcome|persona|experience|pattern|release|result|learning)\s+([A-Za-z_][\w]*)\s*$/;
const FIELD_BLOCKS = new Set(['input', 'output', 'data']);
const PROSE_BLOCKS = new Set(['goal', 'why', 'note', 'guarantee', 'guarantees', 'never', 'verify', 'target', 'style', 'use', 'for', 'assumptions', 'risks', 'problem', 'evidence', 'scope', 'non_goal', 'question', 'unknown', 'assumption', 'title', 'customer', 'persona', 'owner']);

// Blocks of sentences that can also hold a condition ("amount >= 0") or a name on its own line: only those are uses.
const MIXED_BLOCKS = new Set(['constraints', 'requires', 'outcome', 'invariant', 'always', 'eventually', 'until', 'demonstrates']);
const isCondition = (text) => /[<>]=?|[!=]=/.test(text) || /^\s*-?\s*[A-Za-z_]\w*\s*$/.test(text);
/** Words a mission's lines are written with: a name that is one of them would change what the line says. */
const MISSION_WORDS = new Set(['and', 'or', 'not', 'in', 'is', 'true', 'false', 'null', 'when', 'return', 'default', 'otherwise', 'rule', 'inputs', 'given', 'expect', 'events', 'case', 'scenario', 'because', 'verify', 'mission']);

/** A mission line with its text and comments blanked out, so only code words remain (columns kept). */
const codeOnly = (line) => {
  let out = '', q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { out += ' '; if (c === q) q = null; continue; }
    if (c === '"' || c === '`') { q = c; out += ' '; continue; }
    if (c === '#') { out += ' '.repeat(line.length - i); break; }
    out += c;
  }
  return out;
};

function missionOccurrences(file) {
  const lines = file.source.replace(/\r\n?/g, '\n').split('\n');
  const decls = new Map(); // name -> { line, col, kind }
  const ruleLines = []; // every "rule X": { name, line, col, decision }
  let block = null, decision = null;
  lines.forEach((raw, i) => {
    const text = codeOnly(raw);
    if (!text.trim()) return;
    const top = !/^\s/.test(raw);
    if (top) {
      const head = text.trim();
      const word = head.split(/\s+/)[0];
      block = FIELD_BLOCKS.has(head) ? head : MISSION_BLOCKS.test(head) ? word : word;
      const m = MISSION_BLOCKS.exec(head);
      decision = word === 'decision' && m ? m[2] : null;
      if (m && !decls.has(m[2])) decls.set(m[2], { line: i + 1, col: raw.indexOf(m[2], raw.indexOf(m[1]) + m[1].length) + 1, kind: m[1] });
      if (word === 'data' && m) block = 'data';
      return;
    }
    const rule = /^\s+rule\s+([A-Za-z_]\w*)\s*$/.exec(text);
    if (rule && block === 'decision') {
      const col = text.indexOf(rule[1], text.indexOf('rule') + 4) + 1;
      ruleLines.push({ name: rule[1], line: i + 1, col, decision });
      if (!decls.has(rule[1])) decls.set(rule[1], { line: i + 1, col, kind: 'rule' });
    }
    const field = /^\s+([A-Za-z_]\w*)\s*:/.exec(text);
    if (field && FIELD_BLOCKS.has(block) && !decls.has(field[1])) decls.set(field[1], { line: i + 1, col: text.indexOf(field[1]) + 1, kind: `${block} field` });
  });
  // A rule's name that several decisions use belongs to each decision on its own.
  const shared = new Set(ruleLines.filter((r) => decls.get(r.name)?.kind === 'rule' && ruleLines.some((x) => x.name === r.name && x.decision !== r.decision)).map((r) => r.name));
  const occ = [];
  const used = new Set(); // every name written in the mission's code, declared or not (a decision's bare inputs, answers)
  let prose = false;
  block = null;
  lines.forEach((raw, i) => {
    const text = codeOnly(raw);
    const top = !/^\s/.test(raw) && text.trim();
    if (top) { block = text.trim().split(/\s+/)[0]; prose = PROSE_BLOCKS.has(block); }
    // Prose: a block of sentences, a "because" or "verify" line, and a case or scenario's own title.
    const named = /^\s*(?:verify\s+)?(?:test|property|decision|lifecycle|evaluation)\s+[A-Za-z_]\w*\s*$/.test(text); // "verify test FlagDecision" names it
    if (!named && (top ? !MISSION_BLOCKS.test(text.trim()) && prose : prose || /^\s*(?:because|verify|case|scenario)\b/.test(text))) return;
    if (!named && !top && MIXED_BLOCKS.has(block) && !isCondition(text)) return;
    for (const m of text.matchAll(/[A-Za-z_]\w*/g)) {
      used.add(m[0]);
      const d = decls.get(m[0]);
      if (!d) continue;
      const col = m.index + 1;
      if (shared.has(m[0])) {
        const r = ruleLines.find((x) => x.name === m[0] && x.line === i + 1 && x.col === col);
        if (r) occ.push({ id: `mission:${file.path}:${r.decision}.${m[0]}`, kind: 'mission', what: 'rule', name: m[0], text: m[0], path: file.path, line: i + 1, col, length: m[0].length, def: true, written: m[0], used });
        continue;
      }
      occ.push({ id: `mission:${file.path}:${m[0]}`, kind: 'mission', what: d.kind, name: m[0], text: m[0], path: file.path, line: i + 1, col, length: m[0].length, def: d.line === i + 1 && d.col === col, written: m[0], used });
    }
  });
  return occ;
}

// ------------------------------------------------------------------ the index

/** Every name occurrence in the files: { occurrences, results } (results: the compiled Core files). */
export function symbolIndex(files) {
  const list = (files ?? []).filter((f) => f && typeof f.source === 'string');
  const core = list.filter(isCore);
  const { occ, results } = core.length ? coreOccurrences(core) : { occ: [], results: [] };
  for (const f of list.filter((x) => !isCore(x))) occ.push(...missionOccurrences(f));
  return { occurrences: occ, results };
}

/** The name at a position (1-based line and col), with every place it occurs, or null. */
export function symbolAt(files, path, { line, col }, index = symbolIndex(files)) {
  const here = index.occurrences.find((o) => o.path === path && o.line === line && col >= o.col && col < o.col + o.length)
    ?? index.occurrences.find((o) => o.path === path && o.line === line && col === o.col + o.length);
  if (!here) return null;
  const all = index.occurrences.filter((o) => o.id === here.id).sort((a, b) => (a.path === b.path ? a.line - b.line || a.col - b.col : a.path < b.path ? -1 : 1));
  const defs = all.filter((o) => o.def);
  // A value set more than once is defined where it is first set.
  const definitions = here.kind === 'local' || here.kind === 'value' ? defs.slice(0, 1) : defs;
  return { id: here.id, kind: here.kind, what: KIND_WORDS[here.kind] ?? here.what, name: here.name, at: here, definitions, references: all };
}

/** Why a stored list is not renamed: its saved items are kept under its name. */
export const STORED = (name) => `${name} is a stored list: its items are saved in the data folder under that name, so renaming it here would leave them behind. Go to definition and find references still work.`;

const article = (w) => `${/^[aeiou]/i.test(w) ? 'an' : 'a'} ${w}`;
const loc = (o) => ({ path: o.path, line: o.line, col: o.col, length: o.length });

/** Where the name at a position is defined: [{ path, line, col, length }] (empty when it is not a name Thunder knows). */
export function definitionsAt(files, path, pos) {
  const s = symbolAt(files, path, pos);
  return s ? s.definitions.map(loc) : [];
}

/** Every place the name at a position is used, its definition included unless { declaration: false }. */
export function referencesAt(files, path, pos, { declaration = true } = {}) {
  const s = symbolAt(files, path, pos);
  if (!s) return [];
  return s.references.filter((o) => declaration || !o.def).map(loc);
}

const problems = (files) => {
  const out = new Map();
  const { results } = symbolIndex(files);
  for (const r of results) out.set(r.path, (r.diagnostics ?? []).filter((d) => d.severity !== 'warning' && d.code !== 'TC120').length);
  return out;
};

/** Keep the first letter's case of what was written: "Approved:" stays capitalised, "a approved Refund" does not. */
function cased(newName, written) {
  const first = written[0] ?? '';
  if (first && first === first.toUpperCase() && first !== first.toLowerCase()) return newName[0].toUpperCase() + newName.slice(1);
  if (first && first === first.toLowerCase() && first !== first.toUpperCase()) return newName[0].toLowerCase() + newName.slice(1);
  return newName;
}

/**
 * Rename the name at a position everywhere it is used. Returns { ok: true, symbol, edits: [{ path, line, col, length,
 * newText }] } or { ok: false, problem } with why it was refused. Nothing is changed: the caller applies the edits.
 */
export function renameAt(files, path, pos, newName) {
  const index = symbolIndex(files);
  const s = symbolAt(files, path, pos, index);
  if (!s) return { ok: false, problem: 'There is no name here that Thunder can rename: put the cursor on a function, data type, alternative, value, or input (in a mission: a decision, rule, field, or other named block).' };
  const endpoint = s.references.find((o) => o.endpoint)?.endpoint;
  if (endpoint) return { ok: false, problem: `${s.at.written} is what callers send to ${endpoint}, so renaming it here would change the API. Go to definition and find references still work.` };
  const stored = s.references.find((o) => o.store);
  if (stored) return { ok: false, problem: STORED(stored.written) };
  const wanted = String(newName ?? '').trim().replace(/\s+/g, ' ');
  if (s.kind === 'mission') {
    if (!/^[A-Za-z_]\w*$/.test(wanted)) return { ok: false, problem: `"${wanted}" can't be a name in a mission: use one word of letters, digits, and _ (like ${s.name}).` };
    if (MISSION_WORDS.has(wanted)) return { ok: false, problem: `A name can't be the word "${wanted}", because it belongs to Thunder.` };
  } else {
    if (!/^[\p{L}_][\p{L}\p{N}_]*(?: [\p{L}_][\p{L}\p{N}_]*)*$/u.test(wanted)) return { ok: false, problem: `"${wanted}" can't be a name: use words of letters and digits, separated by spaces.` };
    if (/^(?:a|an|the) /i.test(wanted)) return { ok: false, problem: `Thunder skips "a", "an", and "the" at the start of a name, so "${wanted}" would not be the name you see.` };
    const reserved = wanted.split(' ').find((w) => RESERVED.has(w.toLowerCase()));
    if (reserved) return { ok: false, problem: `A name can't contain the word "${reserved}", because it belongs to Thunder.` };
  }
  const key = s.kind === 'mission' ? wanted : wanted.toLowerCase();
  if (key === s.name) return { ok: false, problem: `It is already called ${s.at.written}.` };
  // A value may have a data type's name ("Receive order as Order").
  const apart = (a, b) => (a === 'type') !== (b === 'type') && [a, b].some((k) => ['value', 'local', 'input'].includes(k));
  // Already used? Global names clash with every global name; an input or local value with its function's names.
  const scopeOf = (o) => (o.kind === 'local' || o.kind === 'input' ? o.id.split(':').slice(0, 3).join(':') : o.kind === 'mission' ? `mission:${o.path}` : 'global');
  const clash = index.occurrences.find((o) => o.name === key && o.def && (o.kind === 'mission' ? scopeOf(o) === scopeOf(s.at) : s.kind === 'mission' || apart(o.kind, s.kind) ? false : scopeOf(o) === 'global' || scopeOf(o) === scopeOf(s.at)));
  if (!clash && s.kind === 'mission' && s.at.used.has(key)) return { ok: false, problem: `"${wanted}" is already used in ${s.at.path}. Choose another name.` };
  if (clash) return { ok: false, problem: `"${wanted}" is already the name of ${article(KIND_WORDS[clash.kind] ?? clash.what)} (${clash.path}, line ${clash.line}). Choose another name.` };

  const edits = s.references.map((o) => ({ ...loc(o), newText: s.kind === 'mission' ? wanted : cased(wanted, o.written) + (o.plural ? 's' : '') }));
  // Check: the renamed files must not have more problems than before.
  if (s.kind !== 'mission') {
    const before = problems(files);
    const after = problems(applyRename(files, edits));
    for (const [p, n] of after) {
      if (n > (before.get(p) ?? 0)) return { ok: false, problem: `Renaming to "${wanted}" would give ${p} a problem it does not have now, so nothing was renamed. Choose another name.` };
    }
  }
  return { ok: true, symbol: { id: s.id, kind: s.kind, what: s.what, name: s.name }, edits };
}

/** Apply edits (from renameAt) to files, returning new files. Edits on one line are applied right to left. */
export function applyRename(files, edits) {
  return files.map((f) => {
    const mine = edits.filter((e) => e.path === f.path);
    if (!mine.length) return f;
    const lines = f.source.split('\n');
    for (const e of [...mine].sort((a, b) => b.line - a.line || b.col - a.col)) {
      const t = lines[e.line - 1];
      lines[e.line - 1] = t.slice(0, e.col - 1) + e.newText + t.slice(e.col - 1 + e.length);
    }
    return { ...f, source: lines.join('\n') };
  });
}
