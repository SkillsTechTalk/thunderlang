// Python → Thunder Core: the reader's meaning tree printed as Core a person can edit and compile again.
// Browser-safe (no Node APIs).
//
// Reading and writing are the same language. The reader parses Python into a meaning tree (read.mjs: each step has
// an `expr`); this file prints that tree as Thunder Core (docs/core.md). It works from the tree, never from the
// reader's English, so what it prints means what the code means.
//
// Never a guess. A step Core cannot say with the same meaning is NOT rewritten into something close: it becomes
//     # Not translated (line 7): sorted(items) sorts plain values, which Core cannot say yet
//     Stop with "Line 7 of the Python was not translated: sorted(items)"
// so running it fails loudly at that point instead of skipping it, and the function is marked not safely editable.
// Assumptions that keep the meaning only for some inputs are written next to the line (`# assumes …`), never hidden:
// a Python value used as a condition is read as yes/no, and Core checks that it is when the program runs.


import { withConditions, withInherited, assumesLine } from './assume-words.mjs';
import { marked, unmarked, movedMarks, withComments } from './comments.mjs';
import { readCode } from '../read.mjs';
import { parseExpr } from '../meaning.mjs';
import { compileCore } from './index.mjs';
import { coreText, NotTranslated, coreName, methodName, finishCore, forgetEntries } from './core-printer.mjs';
import { PyPrinter } from './py-printer.mjs';
import { nameLambdas } from './py-lambdas.mjs';
import { inferKinds, ownNames, isInner } from './py-kinds.mjs';
import { freshStarts, ownCopy } from './py-split.mjs';
import { provenGenerators } from './py-generators.mjs';

export { NotTranslated, nt, coreName, methodName, coreText, isBoolish, isName, lit, paren, finishCore, FunctionPrinter, calleePath } from './core-printer.mjs';

/**
 * Print Python source as Thunder Core.
 * Gives back { core, functions: [{ name, coreName, line, exact, notTranslated: [{ line, code, why }], assumptions }] }.
 * `exact` means every step was printed with its meaning; only then is the function safe to edit and compile back.
 */
export function pythonToCore(source, { from = null, marks = false } = {}) {
  // (A file of another language comes here as Python, with helpers of Thunder's own (js_finishes) whose assumptions
  // are theirs alone: what a function inherits from the ones it calls is said for Python files.)
  const p = printed(source, from), top = topLinesSaid(p.module, source);
  const { functions, module } = from ? { functions: withConditions(p.functions), module: top } : withInherited(withConditions(p.functions), top, p.core);
  const r = { ...p, functions, module, complete: wholeFile({ functions, module }) };
  return marks ? r : { ...r, core: withComments(r.core, source, 'python') };
}
/**
 * Is the whole file in Core? Only when every function is exact and nothing that runs at the top level was left out:
 * a file whose functions all translate, but whose own lines (the ones that call them) are missing, is not complete.
 */
export function wholeFile(r) {
  return r.functions.every((f) => f.exact) && !(r.module?.notTranslated?.length);
}
/**
 * A second look at the top level, apart from the translation: when the file has lines that run when it is loaded, and
 * they are neither in the Core as steps nor named as left out, they are named here, so the file is never called complete.
 */
function topLinesSaid(module, source) {
  if (module.steps || module.notTranslated.length) return module;
  const src = String(source).replace(/\r\n?/g, '\n').split('\n'), { inText } = moduleBindings(src);
  const runs = topStatements(src, inText).filter(({ code }) => !/^sys\.setrecursionlimit\(/.test(code) && !TYPE_LINE.test(code) && !/^[A-Za-z_]\w*\s*(?::[^=]+)?=(?!=)/.test(code));
  return runs.length ? { ...module, notTranslated: runs.map((s) => ({ ...s, why: 'a line that runs when the file is loaded was not translated' })) } : module;
}
/** The same, with each line of the Core telling which line of the source it is from (comments.mjs). */
function printed(source, from) {
  // A fixed value in a class's body (MAX_LEVEL = 8) is first written as a value of the file, and each lambda that Core
  // has no words for gets a name of its own (the lines are told as they were written).
  let text = String(source).replace(/\r\n?/g, '\n');
  const maps = [], assumed = []; let markers = new Set(), data = new Set(), generators = new Map();
  const back = (l, upTo = maps.length) => { for (let i = upTo - 1; i >= 0 && l != null; i--) l = maps[i][l - 1] ?? l; return l; };
  for (const pass of [inputStream, dataClasses, classValues, markerObjects, inlineGuardedGenerators, drainOnce, generatorLists]) {
    const p = pass(text); if (!p) continue;
    if (p.markers) markers = p.markers;
    if (p.dataclasses) data = p.dataclasses;
    if (p.refused) generators = p.refused;
    for (const a of p.assumed ?? []) assumed.push({ ...a, line: back(a.line) });
    text = p.source; maps.push(p.lines);
  }
  const n = nameLambdas(text, valuesApart);
  if (!n && !maps.length) return translate(source, from);
  if (n) { text = n.source; maps.push(n.lines); }
  const at = (l) => back(l);
  const src = String(source).split(/\r\n?|\n/), r = (() => { const was = [MARKERS, DATA_CLASSES]; MARKERS = markers; DATA_CLASSES = data; try { return translate(text, from); } finally { [MARKERS, DATA_CLASSES] = was; } })();
  const codeAt = (l) => (src[l - 1] ?? '').trim();
  const miss = (m) => ({ ...m, line: at(m.line), code: m.line ? codeAt(at(m.line)) : m.code });
  const told = (a) => ({ ...a, line: at(a.line) });
  const core = r.core.split('\n').map((l) => (/^\s*(?:#\s*)?Stop with "Line \d+ of the /.test(l)
    ? l.replace(/^(\s*(?:#\s*)?)Stop with "Line (\d+) of the .*$/, (_, sp, k) => `${sp}Stop with ${coreText(`Line ${at(Number(k))} of the Python was not translated: ${codeAt(at(Number(k)))}`)}`)
    : /^\s*#/.test(l) ? l.replace(/\(line (\d+)\)/g, (_, k) => `(line ${at(Number(k))})`) : l)).join('\n');
  // What reading self.MAX_LEVEL as the class's own value assumes, said with each function that reads it.
  // A generator that stays one says why it could not be written as a list, in place of "no step for a yield".
  const NO_YIELD = 'Core has no step for a Python yield yet', lazy = new Map();
  const stays = (f, m) => (m.why === NO_YIELD && generators.has(f.name) ? { ...m, why: `${f.name} gives its values one at a time (yield), which Core does not have, and it is not the same when they are all worked out first: ${generators.get(f.name)}` } : m);
  const fns = r.functions.map((f) => ({ ...f, line: at(f.line), notTranslated: f.notTranslated.map(miss).map((m) => { const n = stays(f, m); if (n !== m) lazy.set(m.line, n.why); return n; }), assumptions: f.assumptions.map(told) }));
  for (const a of assumed) { const f = fns.filter((x) => x.line <= a.line).sort((x, y) => y.line - x.line)[0]; if (f && !f.assumptions.some((x) => x.says === a.says)) f.assumptions.push({ line: a.line, says: a.says }); }
  return { ...r, core: movedMarks(lazy.size ? core.split('\n').map((l) => { const m = /^(\s*# Not translated \(line (\d+)\): )(.*)$/.exec(l); return m && m[3] === NO_YIELD && lazy.has(Number(m[2])) ? m[1] + lazy.get(Number(m[2])) : l; }).join('\n') : core, at), functions: fns,
    module: { ...r.module, notTranslated: r.module.notTranslated.map(miss), ...(r.module.assumptions ? { assumptions: r.module.assumptions.map(told) } : {}) } };
}
/** The file's classes written with @dataclass: two of them are equal when their fields are (Core's "is"). */
let DATA_CLASSES = new Set();
/**
 * @dataclass
 * class Order:
 *     id: str
 *     total: int = 0
 * is a class whose __init__ takes each field in turn and keeps it, which is what Python writes for it: it is written
 * out that way here, and Core has it as a record. Only the plain @dataclass, without a parent, with fields that are
 * given or start as a number, a text, True, False or None, and no method that Python itself calls (__post_init__).
 * Null when the file has none.
 */
function dataClasses(source) {
  const src = source.split('\n'), { inText } = moduleBindings(src);
  if (!src.some((t) => /^@(?:dataclasses\.)?dataclass\s*(#.*)?$/.test(t))) return null;
  const found = new Set(), edits = new Map(); // line -> the lines written in its place
  src.forEach((t, i) => {
    if (inText(i) || !/^@(?:dataclasses\.)?dataclass\s*(#.*)?$/.test(t) || /^@/.test(src[i - 1] ?? '')) return;
    const m = /^class\s+([A-Za-z_]\w*)\s*(?:\(\s*\))?\s*:\s*(#.*)?$/.exec(src[i + 1] ?? ''); if (!m) return;
    const fields = []; let indent = null, ok = true, seenDef = false, end = i + 2;
    for (; end < src.length; end++) {
      const l = src[end];
      if (inText(end) || !l.trim() || /^\s*#/.test(l)) continue;
      const ind = /^\s*/.exec(l)[0].length; if (!ind) break;
      indent ??= ind;
      if (ind !== indent) continue;
      if (/^\s*[rRuU]?("""|'''|"|')/.test(l)) continue; // (a docstring)
      const def = /^\s*def\s+(\w+)/.exec(l);
      if (def) { seenDef = true; if (/^__\w+__$/.test(def[1])) ok = false; continue; }
      const f = /^\s*([A-Za-z_]\w*)\s*:\s*([^=#]+?)\s*(?:=\s*(-?\d[\d_]*(?:\.\d+)?|"[^"\\\n]*"|'[^'\\\n]*'|True|False|None))?\s*(#.*)?$/.exec(l);
      if (!f || seenDef || /\b(?:ClassVar|InitVar|KW_ONLY|field)\b/.test(f[2]) || f[1] === 'self' || fields.some((x) => x.name === f[1])) { ok = false; continue; }
      fields.push({ at: end, name: f[1], type: f[2], dflt: f[3], note: f[4] ?? '' });
    }
    if (!ok || !fields.length || fields.some((f, k) => !f.dflt && fields.slice(0, k).some((x) => x.dflt))) return;
    const pad = ' '.repeat(indent);
    edits.set(i, []);
    fields.forEach((f, k) => edits.set(f.at, [...(k === 0 ? [`${pad}def __init__(self, ${fields.map((x) => `${x.name}: ${x.type}${x.dflt ? ` = ${x.dflt}` : ''}`).join(', ')}):`] : []), `${pad}    self.${f.name} = ${f.name}${f.note ? `  ${f.note}` : ''}`]));
    found.add(m[1]);
  });
  if (!found.size) return null;
  const lines = [], text = [];
  src.forEach((t, i) => { for (const l of edits.get(i) ?? [t]) { text.push(l); lines.push(i + 1); } if (edits.has(i) && !edits.get(i).length) { text.push(''); lines.push(i + 1); } });
  return { source: text.join('\n'), lines, dataclasses: found };
}
/** The classes that stand for a marker (TOMB = object()) in the file being translated. */
let MARKERS = new Set();
/** A file's lines without their texts and comments. */
const bareLines = (src, inText) => src.map((t, i) => (inText(i) ? '' : t.replace(/("""|''')(?:.*?\1|.*$)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""').replace(/#.*$/, '')));
/**
 * TOMB = object() at the top of a file: a value that is only ever itself. It is written as the one object of a small
 * class (TOMB = Marker("TOMB")), which Core has as a record: "is" asks whether a value is that very one. Only a name
 * the file gives a value once. Null when there is none.
 */
function markerObjects(source) {
  const src = source.split('\n'), { inText } = moduleBindings(src);
  const made = [];
  src.forEach((t, i) => { const m = !inText(i) && /^([A-Za-z_]\w*)\s*=\s*object\(\s*\)\s*(#.*)?$/.exec(t); if (m) made.push({ at: i, name: m[1], note: m[2] ?? '' }); });
  if (!made.length || /(?<![\w.])object\s*=(?!=)|\b(?:def|class)\s+object\b|\bimport\b.*\bobject\b/.test(source)) return null;
  const bare = bareLines(src, inText);
  const sets = (n) => bare.filter((t) => new RegExp(`(?<![\\w.])${n}\\s*(?:=(?!=)|[-+*/%|&^@]=|//=|<<=|>>=|\\*\\*=|:=)|\\b(?:global|nonlocal|for|as|def|class|import|del)\\b.*\\b${n}\\b|[(,]\\s*${n}\\s*(?:[,:]|=(?!=)|\\)\\s*(?:->[^:]*)?:)`).test(t)).length;
  const ok = made.filter((m) => sets(m.name) === 1);
  if (!ok.length) return null;
  const words = new Set(source.match(/[A-Za-z_]\w*/g) ?? []);
  let cls = 'Marker'; for (let k = 2; words.has(cls); k++) cls = `Marker${k}`;
  const first = ok[0].at, lines = [], text = [];
  src.forEach((t, i) => {
    if (i === first) for (const l of [`class ${cls}:`, '    def __init__(self, name):', '        self.name = name']) { text.push(l); lines.push(i + 1); }
    const m = ok.find((x) => x.at === i);
    text.push(m ? `${m.name} = ${cls}(${JSON.stringify(m.name)})${m.note ? `  ${m.note}` : ''}` : t); lines.push(i + 1);
  });
  return { source: text.join('\n'), lines, markers: new Set([cls]) };
}
/** Where the code of a Python line ends and its comment starts. */
function commentAt(t) { let q = null; for (let c = 0; c < t.length; c++) { const ch = t[c]; if (q) { if (ch === '\\') c++; else if (ch === q) q = null; } else if (ch === '"' || ch === "'") q = ch; else if (ch === '#') return c; } return t.length; }
// A literal StringIO assigned to standard input supplies a finite stream.
// Read one line per call. Real console input and additional stream users
// are not simulated, and quoted "input()" is never a read.
function inputStream(source) {
  if (!source.includes('StringIO')) return null;
  const src = source.split('\n'), { inText } = moduleBindings(src);
  const bare = src.map((t, i) => inText(i) ? '' : t.slice(0, commentAt(t)).trimEnd());
  const line = bare.findIndex((t) => /^sys\.stdin\s*=\s*io\.StringIO\(/.test(t));
  if (line < 0 || !['io', 'sys'].every((n) => bare.slice(0, line).some((t) => t.startsWith('import ') && t.slice(7).split(',').some((m) => m.trim() === n)))) return null;
  const stream = parseExpr(bare[line].slice(bare[line].indexOf('=') + 1).trim(), 'python');
  if (stream?.kind !== 'call' || stream.callee?.property !== 'StringIO' || stream.args.length !== 1 ||
      stream.args[0].type !== 'text' || stream.args[0].kind !== 'literal') return null;
  const value = stream.args[0].value;
  const data = value ? value.split('\n') : [];
  if (value.endsWith('\n')) data.pop();
  let name = 'input_lines';
  while (source.includes(name)) name += '_';
  const text = [...src], lines = src.map((_, k) => k + 1);
  for (let i = 0; i < src.length; i++) {
    if (line === i) continue;
    const t = bare[i];
    if (/\bstdin\b|\b(?:sys|io)\s*=/.test(t) || /\binput\b/.test(t) && (i < line || /^\s/.test(t) ||
        !/^\w+(?:,\s*\w+)*\s*=\s*[^"'#]*\binput\(\)[^"'#]*$/.test(t) || /\binput\b/.test(t.replace(/\binput\(\)/, '')))) return null;
    if (/\binput\(\)/.test(t)) text[i] = t.replace(/\binput\(\)/, `${name}.popleft()`) + src[i].slice(t.length);
  }
  text.splice(line, 1, `from collections import deque as ${name}_queue`, `${name} = ${name}_queue(${JSON.stringify(data)})`);
  lines.splice(line, 1, line + 1, line + 1);
  return { source: text.join('\n'), lines };
}

// A generator consumed immediately and exclusively by list() is exhausted
// after its first use. Do not reuse a materialized list for subsequent reads.
function drainOnce(source) {
  if (!source.includes('yield') || /^\s*(?:(?:def|class)\s+(?:list|print)\b|(?:list|print)\s*=)/m.test(source)) return null;
  const src = source.split('\n'), { inText } = moduleBindings(src);
  const lines = src.map((_, k) => k + 1);
  let changed = false;
  for (let i = 0; i + 1 < src.length; i++) {
    const m = /^(\w+)\s*=\s*((\w+)\(.*\))$/.exec(src[i].slice(0, commentAt(src[i])).trimEnd());
    if (!m || inText(i) || !src[i + 1].startsWith('print(')) continue;
    const [, name, call, fn] = m;
    const start = src.findIndex((t, k) => !inText(k) && t.startsWith(`def ${fn}(`));
    if (start < 0 || start >= i || src[start - 1]?.startsWith('@')) continue;
    let j = start + 1;
    while (j < i && (!src[j].trim() || /^\s/.test(src[j]))) j++;
    if (!src.slice(start + 1, j).some((t, k) => !inText(start + 1 + k) && /^    +yield /.test(t)) ||
        src.slice(start + 1, j).some((t) => /^\s*(?:def |class |return\s+\S)/.test(t))) continue;
    const reads = new RegExp(`\\b${name}\\b`);
    if (src.some((t, k) => k !== i && k !== i + 1 && reads.test(t.slice(0, commentAt(t))))) continue;
    const line = src[i + 1], cut = commentAt(line);
    if (!new RegExp(`^print\\(list\\(${name}\\)(,\\s*list\\(${name}\\))+\\)\\s*$`).test(line.slice(0, cut))) continue;
    src[i] = `${name} = list(${call})`;
    let first = true;
    src[i + 1] = line.slice(0, cut).replace(/list\(\w+\)/g, () => { const value = first ? name : '[]'; first = false; return value; }) + line.slice(cut);
    changed = true;
  }
  return changed ? { source: src.join('\n'), lines } : null;
}

/**
 * A finite loop with a single guarded, terminal yield can run in the
 * consumer's loop. The consumer can return or continue before the next
 * iteration indexes a list. Gathering all the results up front isn't safe.
 * Limit the rewrite to one-line expressions over local names, with a
 * literal sequence of candidates, and fresh bindings at each call site.
 */
function inlineGuardedGenerators(source) {
  if (!source.includes('yield')) return null;
  const src = source.split('\n'), { inText } = moduleBindings(src);
  const clean = (line) => line.slice(0, commentAt(line)).trimEnd();
  const edits = new Map(), taken = new Set(source.match(/\w+/g));
  const fresh = (n) => { let v = `candidate_${n}`; while (taken.has(v)) v += '_'; taken.add(v); return v; };
  for (let i = 0; i < src.length; i++) {
    const head = /^def (\w+)\((\w+)(?:\s*:\s*str)?\):$/.exec(clean(src[i]));
    if (!head || inText(i) || /^@/.test(src[i - 1] ?? '')) continue;
    const [, name, param] = head;
    let end = i + 1;
    while (end < src.length && (!clean(src[end]) || /^\s/.test(src[end]))) end++;
    const body = src.slice(i + 1, end).map(clean);
    while (body.length && !body.at(-1)) body.pop();
    const loop = body.findIndex((t) => /^    for /.test(t));
    const pair = /^    for (\w+),\s*(\w+) in \(\(.+\)\):$/.exec(body[loop]);
    if (body.some((_, j) => inText(i + j + 1)) || !pair || body[loop + 1] !== `        if ${pair[2]}:` || !/^            yield .+/.test(body.at(-1))) continue;
    if (!body.every((t, k) => k === loop || k === loop + 1 || k === body.length - 1 ||
        (k < loop ? /^    \w+ = / : /^            \w+(?:\[.*?\])?(?:,\s*\w+\[.*?\])? = /).test(t))) continue;
    const locals = new Set([param, pair[1], pair[2]]);
    for (const t of body) { const m = /^\s*(\w+) = /.exec(t); if (m) locals.add(m[1]); }
    const keywords = new Set(['for', 'in', 'if', 'yield', 'list', 'len', 'True', 'False']);
    const tokenize = (t, fn) => t.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[a-zA-Z_]\w*/g, (word, at) =>
      /^["']/.test(word) || t[at - 1] === '.' ? word : fn(word));
    let safe = true;
    for (const t of body) {
      if (/[;\\]|:=|\byield from\b|[frb]["']/i.test(t) || (t.includes('yield') && t !== body.at(-1))) safe = false;
      tokenize(t, (n) => { if (!locals.has(n) && !keywords.has(n)) safe = false; return n; });
    }
    if (!safe || [...locals].some((n) => keywords.has(n)) ||
        /(?:\b(?:list|len)\s*=(?!=)|(?:def|class)\s+(?:list|len)\b|def\s+\w+\((?:[^)]*,)?\s*(?:list|len)\s*[,):])/.test(source)) continue;
    const call = new RegExp(`^( +)for (\\w+) in ${name}\\((\\w+)\\):$`);
    const uses = src.flatMap((t, k) => k !== i && new RegExp(`\\b${name}\\b`).test(clean(t)) ? [k] : []);
    if (!uses.length || uses.some((k) => !call.test(clean(src[k])) || k < end || inText(k))) continue;
    for (const k of uses) {
      const [, pad, output, arg] = call.exec(clean(src[k]));
      let last = k + 1;
      while (last < src.length && (!clean(src[last]) || src[last].startsWith(pad + ' '))) last++;
      if (last === k + 1 || src[last]?.startsWith(pad + 'else:') || edits.has(k) ||
          src.slice(k + 1, last).some((t) => /\b(?:list|len)\s*=/.test(t) || /"""|'''/.test(t))) continue;
      const names = new Map([...locals].map((n) => [n, fresh(n)]));
      const lines = [{ text: `${pad}${names.get(param)} = ${arg}`, line: k + 1 }];
      body.forEach((t, j) => lines.push({
        text: pad + tokenize(t.slice(4), (n) => names.get(n) ?? n).replace(/^(\s*)yield /, `$1${output} = `),
        line: i + j + 2,
      }));
      for (let j = k + 1; j < last; j++) lines.push({ text: src[j].trim() ? '    ' + src[j] : '', line: j + 1 });
      edits.set(k, { lines, last });
    }
  }
  if (!edits.size) return null;
  const out = [];
  for (let i = 0; i < src.length;) {
    const e = edits.get(i);
    if (e) { out.push(...e.lines); i = e.last; }
    else { out.push({ text: src[i], line: i + 1 }); i++; }
  }
  return { source: out.map((s) => s.text).join('\n'), lines: out.map((s) => s.line) };
}

/**
 * A function that gives its values one at a time (yield) is written as one that gathers them in a list and gives the
 * list: the same values in the same order. Python works each one out only when it is asked for, so this is done only
 * where the file shows that working them all out first is the same program (py-generators.mjs): every value is taken
 * at once (list(successors(b)), sum(…), ", ".join(…)), or they are taken one at a time and a later value cannot fail,
 * run forever, or change anything, and the loop changes nothing the generator still reads. Any other generator stays
 * as it is and is not translated, and `refused` says why (name -> reason). A generator nothing in the file calls is
 * written as a list too, and that is said as what it assumes of its callers.
 * Null when the file has no generator.
 */
function generatorLists(source) {
  const src = source.split('\n'), { inText } = moduleBindings(src);
  const bare = src.map((t, i) => (inText(i) ? '' : t.replace(/("""|''')(?:.*?\1|.*$)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""').replace(/#.*$/, '')));
  if (!bare.some((t) => /^\s*yield\b/.test(t))) return null;
  const indent = (t) => /^\s*/.exec(t)[0].length;
  // Each def: its lines, and the lines of the defs inside it (theirs, not its own).
  const defs = [];
  bare.forEach((t, i) => {
    const m = /^(\s*)(async\s+)?def\s+([A-Za-z_]\w*)\s*\(/.exec(t); if (!m) return;
    let end = i + 1; for (; end < bare.length; end++) if (bare[end].trim() && indent(bare[end]) <= m[1].length && !/^\s*[)\]}]/.test(bare[end])) break;
    let head = i, depth = 0; for (; head < end; head++) { for (const c of bare[head]) { if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--; } if (depth <= 0 && /:\s*$/.test(bare[head])) break; }
    defs.push({ name: m[3], at: i, head, end, ind: m[1].length, async: !!m[2], decorated: /^\s*@/.test(bare[i - 1] ?? ''), oneLine: head === i && !/:\s*$/.test(bare[i]) });
  });
  const owner = (k) => defs.filter((d) => k > d.head && k < d.end).sort((a, b) => b.at - a.at)[0];
  const ALL = /(?:\bin\s+|\b(?:list|tuple|sorted|set|frozenset|sum|max|min|any|all|enumerate|reversed)\(\s*|\.(?:join|extend)\(\s*|^\s*yield\s+from\s+)$/;
  const out = src.slice(), extra = new Map(), assumed = [];
  const taken = new Set(bare.join('\n').match(/[A-Za-z_]\w*/g) ?? []);
  const fresh = ['out', 'gathered', 'given', 'gathered_values'].find((w) => !taken.has(w));
  if (!fresh) return null;
  const able = [], refused = new Map();
  for (const d of defs) {
    const own = []; for (let k = d.head + 1; k < d.end; k++) if (owner(k) === d) own.push(k);
    const yields = own.filter((k) => /^\s*yield\b/.test(bare[k]));
    if (!yields.length) continue;
    const body = own.map((k) => bare[k]);
    refused.set(d.name, 'its values are asked for in a way Core has no words for (it is kept, handed on, or more than a plain "yield value" on a line of its own)');
    if (d.async || d.decorated || d.oneLine || defs.filter((x) => x.name === d.name).length > 1) continue;
    // Not one whose values are asked for in another way: x = yield, a value given back at its end, a part that must
    // run when the caller stops early (try, with), or one that never ends.
    if (body.some((t) => /\byield\b/.test(t.replace(/^\s*yield\b/, '')) || /^\s*return\s+\S/.test(t) || /^\s*(?:try\s*:|with\s|async\s|await\s)/.test(t) || /\bawait\b/.test(t))) continue;
    if (body.some((t) => /^\s*while\s+(?:True|1)\s*:/.test(t)) && !body.some((t) => /^\s*(?:return|break)\b/.test(t) || /\braise\b/.test(t))) continue;
    // Every statement that yields is on lines of its own with its brackets closed.
    const ends = new Map(); let ok = true;
    for (const k of yields) { let depth = 0, e = k; for (; e < d.end; e++) { for (const c of bare[e]) { if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--; } if (depth <= 0 && !/\\\s*$/.test(bare[e])) break; } if (e >= d.end || depth !== 0 || /;/.test(bare.slice(k, e + 1).join(''))) { ok = false; break; } ends.set(k, e); }
    if (!ok) continue;
    // Every other place the file names it takes all its values at once.
    const word = new RegExp(`(?<![\\w])${d.name}\\b`, 'g');
    bare.forEach((t, k) => { if (!ok || k === d.at) return; for (const m of t.matchAll(word)) { const pre = t.slice(0, m.index).replace(/(?:\b(?:self|cls)\.)$/, ''), post = t.slice(m.index + d.name.length); if (!/^\s*\(/.test(post) || !ALL.test(pre) || /\.$/.test(pre) && !/\b(?:self|cls)\.$/.test(t.slice(0, m.index))) ok = false; } });
    if (!ok) continue;
    able.push({ d, own, yields, ends });
  }
  if (!refused.size) return null;
  // Which of them the file shows to be the same when all their values are worked out first.
  const whole = withTopSteps(source)?.source ?? source;
  const items = readCode(whole, { language: 'python', allSteps: true, sayEverything: true }).items.filter((i) => (i.kind === 'function' || i.kind === 'decision') && Array.isArray(i.steps));
  const modules = new Set(src.map((t) => /^\s*import\s+(heapq|math)\s*(?:#.*)?$/.exec(t)?.[1]).filter(Boolean));
  const verdict = provenGenerators(items, new Set(able.map((a) => a.d.name)), modules);
  for (const { d, own, yields, ends } of able) {
    const why = verdict.get(d.name);
    if (why) { refused.set(d.name, why); continue; }
    refused.delete(d.name);
    for (const k of yields) {
      const e = ends.get(k), first = out[k], cut = k === e ? commentAt(first) : first.length;
      const m = /^(\s*)yield\b\s*(from\b\s*)?/.exec(first), rest = first.slice(m[0].length, cut), tail = first.slice(cut);
      const open = m[2] ? `${fresh}.extend(` : `${fresh}.append((`, close = m[2] ? ')' : '))';
      const value = !m[2] && !rest.trim() && k === e ? 'None' : rest;
      if (k === e) out[k] = `${m[1]}${open}${value.trimEnd()}${close}${tail ? `  ${tail}` : ''}`;
      else { out[k] = `${m[1]}${open}${value}`; const c = commentAt(out[e]); out[e] = `${out[e].slice(0, c).trimEnd()}${close}${out[e].slice(c) ? `  ${out[e].slice(c)}` : ''}`; }
    }
    for (const k of own) if (/^\s*return\s*$/.test(bare[k])) { const c = commentAt(out[k]); out[k] = `${out[k].slice(0, c).replace(/return\s*$/, `return ${fresh}`)}${out[k].slice(c) ? `  ${out[k].slice(c)}` : ''}`; }
    // The list starts after the def line (and its docstring); it is given at the end.
    let start = d.head + 1; while (start < d.end && !src[start].trim()) start++;
    if (/^\s*[rRuU]?("""|'''|"|')/.test(src[start] ?? '')) { start++; while (start < d.end && inText(start)) start++; }
    const pad = ' '.repeat(indent(bare[own.find((k) => bare[k].trim())] ?? src[start] ?? '') || d.ind + 4);
    let last = d.end - 1; while (last > d.head && !src[last].trim()) last--;
    (extra.get(start) ?? extra.set(start, []).get(start)).push({ text: `${pad}${fresh} = []`, line: d.at + 1 });
    (extra.get(last + 1) ?? extra.set(last + 1, []).get(last + 1)).push({ text: `${pad}return ${fresh}`, line: last + 1 });
    // (Nothing in the file calls it: what its callers do with the values cannot be seen from here.)
    if (!new RegExp(`(?<![\\w])${d.name}\\s*\\(`).test(bare.filter((_, k) => k !== d.at).join('\n'))) assumed.push({ line: d.at + 1, says: `${d.name} works out all its values before the first is used (Python works out each one when it is asked for, so they differ only when a caller stops early and a later value would fail, or changes what ${d.name} reads between two values); nothing in this file calls it` });
  }
  const lines = [], text = [];
  for (let i = 0; i <= out.length; i++) { for (const b of extra.get(i) ?? []) { text.push(b.text); lines.push(b.line); } if (i < out.length) { text.push(out[i]); lines.push(i + 1); } }
  return { source: text.join('\n'), lines, assumed, refused };
}
/**
 * MAX_LEVEL = 8 in the body of a class, read as self.MAX_LEVEL or SkipList.MAX_LEVEL and never set again: the same as a
 * value of the file, written just before the class. Only a number, a text, True or False (a value nothing can change),
 * in a class without a parent, and only when the file has no other MAX_LEVEL. Null when there is none to move.
 */
function classValues(source) {
  const src = source.split('\n'), { inText } = moduleBindings(src);
  if (/\b(?:setattr|getattr|delattr|vars|__dict__|__class__|type)\b/.test(source)) return null;
  const bare = src.map((t, i) => (inText(i) ? '' : t.replace(/("""|''')(?:.*?\1|.*$)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""').replace(/#.*$/, '')));
  const moves = [];
  src.forEach((text, i) => {
    const m = !inText(i) && /^class\s+([A-Za-z_]\w*)\s*(?:\(\s*(?:object)?\s*\))?\s*:\s*(?:#.*)?$/.exec(text);
    if (!m || /^\s*@/.test(src[i - 1] ?? '') || new RegExp(`^\\s*class\\s+\\w+\\s*\\([^)]*\\b${m[1]}\\b`, 'm').test(bare.join('\n'))) return;
    let end = i + 1, indent = null;
    for (; end < src.length; end++) { const t = src[end]; if (inText(end) || !t.trim() || /^\s*#/.test(t)) continue; const ind = /^\s*/.exec(t)[0].length; if (!ind) break; indent ??= ind; }
    for (let j = i + 1; j < end; j++) {
      const v = !inText(j) && /^(\s+)([A-Za-z]\w*|_[A-Za-z0-9]\w*)\s*=\s*(-?\d[\d_]*(?:\.\d+)?|"[^"\\\n{}]*"|'[^'\\\n{}]*'|True|False|object\(\s*\))\s*(#.*)?$/.exec(src[j]);
      if (v && v[1].length === indent) moves.push({ cls: m[1], from: i, end, line: j, name: v[2], value: v[3], note: v[4] ?? '' });
    }
  });
  const out = src.slice(), before = new Map(), assumed = [];
  for (const mv of moves) {
    const { cls, name } = mv, word = new RegExp(`(?<![\\w.])${name}\\b`), dotted = new RegExp(`\\.\\s*${name}\\b`, 'g');
    const own = new RegExp(`(?<![\\w.])(self|${cls})\\.${name}\\b(?!\\s*(?:=(?!=)|[-+*/%|&^@]=|//=|<<=|>>=|\\*\\*=|\\())`, 'g');
    // Not when the file has another MAX_LEVEL, sets it, or reads it from anything but self (inside the class) or the class.
    let ok = !moves.some((x) => x !== mv && x.name === name);
    const edits = [];
    const times = (t) => (t.match(own) ?? []).length;
    bare.forEach((t, k) => {
      if (!ok || k === mv.line) return;
      if (word.test(t)) { ok = false; return; }
      // (Written inside a text, as in f"{self.SIZE}" or a docstring: left alone, and so is the value.)
      if (times(inText(k) ? src[k] : src[k].slice(0, commentAt(src[k]))) !== times(t)) { ok = false; return; }
      const inClass = k > mv.from && k < mv.end;
      const left = t.replace(own, (all, who) => (who === cls || inClass ? '' : all));
      if (dotted.test(left)) { ok = false; return; }
      dotted.lastIndex = 0;
      if (left !== t) edits.push(k);
    });
    // (self is the method's own object only when no method of the class names another input self, and none sets self.)
    if (ok && edits.some((k) => /\bself\./.test(bare[k])) && bare.slice(mv.from, mv.end).some((t) => /^\s*def\s+\w+\s*\(\s*(?!self\b)/.test(t) && /\bself\b/.test(t) || /(?<![\w.])self\s*=(?!=)/.test(t))) ok = false;
    if (!ok) continue;
    for (const k of edits) {
      const inClass = k > mv.from && k < mv.end;
      // (Only the code is rewritten: the same words inside a text or a comment stay.)
      let code = '', rest = out[k];
      const cutAt = (() => { let q = null; for (let c = 0; c < rest.length; c++) { const ch = rest[c]; if (q) { if (ch === '\\') c++; else if (ch === q) q = null; } else if (ch === '"' || ch === "'") q = ch; else if (ch === '#') return c; } return rest.length; })();
      code = rest.slice(0, cutAt); rest = rest.slice(cutAt);
      if (/\bself\./.test(bare[k]) && inClass && new RegExp(`(?<![\\w.])self\\.${name}\\b`).test(bare[k])) assumed.push({ line: k + 1, says: `self.${name} is ${cls}'s own ${name} (a subclass, or a line that sets ${name} on one object, would give its own)` });
      out[k] = code.replace(own, (all, who) => (who === cls || inClass ? name : all)) + rest;
    }
    own.lastIndex = 0;
    if (!ok) return null;
    out[mv.line] = '';
    if (!before.has(mv.from)) before.set(mv.from, []);
    before.get(mv.from).push({ text: `${name} = ${mv.value}${mv.note ? `  ${mv.note}` : ''}`, line: mv.line + 1 });
  }
  if (!before.size) return null;
  const lines = [], text = [];
  out.forEach((t, i) => { for (const b of before.get(i) ?? []) { text.push(b.text); lines.push(b.line); } text.push(t); lines.push(i + 1); });
  return { source: text.join('\n'), lines, assumed };
}
/** WHITE, GRAY = 0, 1 at the top of a file whose functions read one of them: a line for each, so each is a value of the file. */
function valuesApart(source) {
  const src = source.split('\n'), out = [], lines = [], inside = src.filter((t) => /^\s/.test(t)).join('\n');
  const one = '(?:-?\\d[\\d_.]*|"[^"\\\\]*"|\'[^\'\\\\]*\'|True|False)', whole = new RegExp(`^([A-Za-z_]\\w*(?:\\s*,\\s*[A-Za-z_]\\w*)+)\\s*=\\s*(${one}(?:\\s*,\\s*${one})+)\\s*(#.*)?$`);
  const { inText } = moduleBindings(src);
  src.forEach((t, i) => {
    const m = !inText(i) && whole.exec(t), names = m && m[1].split(/\s*,\s*/), values = m && m[2].match(new RegExp(one, 'g'));
    if (!m || names.length !== values.length || new Set(names).size !== names.length || !names.some((n) => new RegExp(`\\b${n}\\b`).test(inside))) { out.push(t); lines.push(i + 1); return; }
    names.forEach((n, k) => { out.push(`${n} = ${values[k]}${k === 0 && m[3] ? `  ${m[3]}` : ''}`); lines.push(i + 1); });
  });
  return out.length === src.length ? null : { source: out.join('\n'), lines };
}
function translate(source, from) {
  // What the file does when it runs (print(total([1, 2]))) is steps in Core too, after the functions. It is printed as
  // one function first; only when every line of it has a Core form are its steps put at the top level.
  const whole = withTopSteps(String(source));
  const moved = whole && pythonFile(whole.source, from), steps = moved && topSteps(moved, whole);
  if (steps && !steps.module.notTranslated.length) return steps;
  const plain = pythonFile(source, from), f = moved?.functions.find((x) => x.name === TOP && !x.inside);
  if (f && !f.exact && !steps) {
    // Why each of those lines could not be printed, instead of only that it was not.
    const why = new Map(f.notTranslated.filter((m) => m.line).map((m) => [whole.lines.get(m.line) ?? m.line, m.why]));
    const general = new RegExp('^(?:a line that runs when the file is loaded was not translated|what runs when the file is run on its own was not translated|other lines at the top level use \\w+ and may change what is in it)$');
    for (const m of plain.module.notTranslated) if (why.has(m.line) && general.test(m.why)) { plain.core = plain.core.replace(`# Not translated (line ${m.line}): ${m.why}`, () => `# Not translated (line ${m.line}): ${why.get(m.line)}`); m.why = why.get(m.line); why.delete(m.line); }
    for (const [line, w] of why) { plain.module.notTranslated.push({ line, code: (String(source).split('\n')[line - 1] ?? '').trim(), why: w }); plain.core = `# Not translated (line ${line}): ${w}\n${plain.core}`; }
  }
  return steps && steps.module.notTranslated.length < plain.module.notTranslated.length ? steps : plain;
}

const TOP = 'steps_at_the_top_level';
/** The file with its top-level steps moved into a function at the end, and which line each of those lines was. */
function withTopSteps(source) {
  const src = source.split('\n'), uses = moduleBindings(src), starts = topStatements(src, uses.inText);
  if (!starts.length || source.includes(TOP)) return null;
  const first = new Set(starts.map((s) => s.line - 1)), blocks = [];
  let depth = 0, at = null, inDef = false; const defText = [];
  src.forEach((text, i) => {
    const plain = !uses.inText(i) && depth === 0 && /^[^\s#]/.test(text);
    if (plain) {
      if (first.has(i)) { at = { from: i, to: i }; blocks.push(at); inDef = false; }
      else if (/^(?:elif|else|except|finally)\b/.test(text) && at) at.to = i;
      else if (!/^[)\]}]/.test(text)) { at = null; inDef = true; }
    } else if (at && text.trim() && !/^#/.test(text)) at.to = i;
    if (inDef) defText.push(uses.inText(i) ? '' : text);
    const bare = uses.inText(i) ? '' : text.replace(/("""|''')(?:.*?\1|.*$)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""').replace(/#.*$/, '');
    for (const c of bare) { if ('([{'.includes(c)) depth++; else if (')]}'.includes(c) && depth) depth--; }
  });
  // A value the functions read stays a value of the file ("Keep LIMIT at 3"), and so does what it is made from.
  const read = readOutside(defText);
  const valueOf = (b) => (TYPE_LINE.test(src[b.from]) ? '' : /^([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)/.exec(src[b.from])?.[1]);
  const textOf = (b) => src.slice(b.from, b.to + 1).join('\n');
  for (let more = true; more;) { more = false; for (const b of blocks) { const n = valueOf(b); if (b.keep || n === undefined || !(n === '' || read.has(n))) continue; b.keep = true; more = true; for (const w of textOf(b).match(/[A-Za-z_]\w*/g) ?? []) read.add(w); } }
  const move = blocks.filter((b) => !b.keep && !/^sys\.setrecursionlimit\(/.test(src[b.from]));
  if (!move.length) return null;
  const out = src.slice(), lines = new Map(), end = [`def ${TOP}():`];
  for (const b of move) {
    const main = /^if\s+__name__\s*==.*:\s*$/.test(src[b.from]); // (its steps run when the file does)
    const cut = main ? /^\s*/.exec(src.slice(b.from + 1, b.to + 1).find((t) => t.trim()) ?? '')[0].length : 0;
    for (let i = b.from; i <= b.to; i++) {
      out[i] = '';
      if (main && i === b.from) continue;
      lines.set(src.length + 1 + end.length, i + 1); end.push(uses.inText(i) ? src[i] : `    ${src[i].slice(cut)}`);
    }
  }
  lines.set(src.length + 1, move[0].from + 1);
  return { source: [...out, ...end].join('\n'), lines };
}
/** The names the functions of a file use that are not their own inputs or values (def f(root): … is another root). */
function readOutside(text) {
  const read = new Set(), open = [];
  const indent = (t) => /^\s*/.exec(t)[0].length;
  text.forEach((raw, i) => {
    // (Words inside a text are not names: """A heap kept in a list.""" reads no a. A text that fills itself in, f"{a}", is kept whole.)
    const t = raw.replace(/([A-Za-z]{0,2})(?:("""|''')(?:.*?\2|.*$)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|#.*$/g, (all, pre) => (all[0] === '#' ? '' : /f/i.test(pre ?? '') ? all : '""')); if (!t.trim()) return;
    while (open.length && indent(t) <= open.at(-1).at && !/^\s*[)\]}]/.test(t)) open.pop();
    const def = /^(\s*)(?:async\s+)?def\s+\w+\s*\(/.exec(t);
    if (def) {
      // Its inputs, and the names its own lines give a value (without global).
      const own = new Set(), shared = new Set(); let head = '';
      for (let j = i; j < text.length && j < i + 30; j++) { head += ` ${text[j].replace(/#.*$/, '')}`; if (/:\s*$/.test(head) || /\)[^()]*:/.test(head)) break; }
      for (const m of head.slice(head.indexOf('(') + 1).matchAll(/(?:^|,)\s*\*{0,2}([A-Za-z_]\w*)\s*(?=[:,=)])/g)) own.add(m[1]);
      for (let j = i + 1; j < text.length && (!text[j].trim() || indent(text[j]) > def[1].length); j++) {
        for (const n of /^\s*(?:global|nonlocal)\s+(.*)$/.exec(text[j])?.[1].match(/\w+/g) ?? []) shared.add(n);
        const set = /^\s*([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)/.exec(text[j]); if (set) own.add(set[1]);
      }
      for (const n of shared) own.delete(n);
      open.push({ at: def[1].length, own });
    }
    for (const m of t.matchAll(/(?<![\w.])[A-Za-z_]\w*/g)) if (!open.some((o) => o.own.has(m[0]))) read.add(m[0]);
  });
  return read;
}
/** The reading with the steps of that function at the top level, or null when they are not all in Core. */
function topSteps(r, { lines }) {
  const f = r.functions.find((x) => x.name === TOP && !x.inside);
  if (!f?.coreName) return null;
  const all = r.core.split('\n'), from = all.findIndex((l) => unmarked(l)[0] === `To ${f.coreName}:`);
  if (from < 0) return null;
  let to = from + 1; while (to < all.length && /^ {2}/.test(all[to])) to++;
  const at = (n) => lines.get(n) ?? n;
  const body = all.slice(from + 1, to).map((l) => l.slice(2).replace(/^(\s*# Not translated \(line |\s*Stop with "Line )(\d+)/, (_, t, n) => `${t}${at(Number(n))}`));
  // What the file's own lines assume is said above them, as a function says it under its first line.
  if (f.exact !== false && f.assumptions?.length && !body.some((l) => l.startsWith('# assumes:'))) body.unshift(...assumesLine(f.assumptions, ''));
  // (All of it shown as comments: nothing of it runs, so each line is named as left out instead.)
  if (f.notTranslated.some((m) => !m.line)) return null;
  const core = movedMarks(`${[...all.slice(0, from), ...all.slice(to)].join('\n').replace(/\n+$/, '')}\n\n${body.join('\n')}\n`.replace(/^\n+/, ''), at);
  if (!compileCore(core).ok) return null;
  return { core, functions: r.functions.filter((x) => x !== f), module: { notTranslated: [...r.module.notTranslated, ...f.notTranslated].map((m) => ({ ...m, line: at(m.line) })), assumptions: f.assumptions.map((a) => ({ ...a, line: at(a.line) })), steps: true } };
}

/**
 * A value keeps its name beside a record of that name (node beside Node), which Core tells apart by where they stand.
 * It is checked here, on what was printed: every place Core reads as that record must be written as the record is
 * (Node), never as the value (node). If one is not, the file is printed again with the value renamed (node2).
 * readAsRecord(core, names in lower case) says whether one is not.
 */
function pythonFile(source, from) {
  const beside = new Set(), r = pythonFileNamed(source, from, beside);
  if (!beside.size) return r;
  // (Also when something printed did not compile: the shared name may be why, so the older naming is tried.)
  const failed = [...r.functions.flatMap((f) => f.notTranslated ?? []), ...r.module.notTranslated].some((m) => /did not compile/.test(m.why ?? '')) || /^# Thunder could not print this file/.test(r.core);
  return failed || readAsRecord(r.core, beside) ? pythonFileNamed(source, from, null) : r;
}
export function readAsRecord(core, beside) {
  const c = compileCore(core);
  if (!c.ok) return true;
  const lines = core.split('\n'), text = new Map(), seen = new Set();
  for (const s of c.program.body) if (s.k === 'record') text.set(s.name, s.text);
  let wrong = false;
  const walk = (v) => {
    if (wrong || !v || typeof v !== 'object' || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) { for (const x of v) walk(x); return; }
    if (v.k === 'new' && beside.has(v.record)) {
      const col = v.recordCol, as = text.get(v.record), line = lines[(v.line ?? 0) - 1] ?? '';
      if (!col || !as || line.slice(col - 1, col - 1 + as.length) !== as) { wrong = true; return; }
    }
    for (const x of Object.values(v)) walk(x);
  };
  walk(c.program.body);
  return wrong;
}
function pythonFileNamed(source, from, beside) {
  const reading = readCode(source, { language: 'python', allSteps: true, sayEverything: true });
  const srcLines = String(source).split('\n');
  // (A copy: the reader keeps its reading, and names are changed here.)
  const all = ownCopy(reading.items.filter((i) => (i.kind === 'function' || i.kind === 'decision') && Array.isArray(i.steps)));
  // A method of a top-level class becomes a Core function that receives the object first (Core has functions, not
  // methods): Account.deposit(self, amount) → "To Account deposit:" with "Receive self and amount". An inner function,
  // or a method of a nested class, is not translated: it is listed as a comment.
  const indentOf = (t) => /^\s*/.exec(t)[0].length;
  const classOf = (item) => {
    const own = indentOf(srcLines[item.line - 1] ?? '');
    for (let i = item.line - 2; i >= 0; i--) {
      const t = srcLines[i];
      if (!t.trim() || /^\s*(#|@)/.test(t) || indentOf(t) >= own) continue;
      const m = /^class\s+([A-Za-z_]\w*)\s*(?:\(([^)]*)\))?\s*:/.exec(t);
      return m ? { name: m[1], bases: (m[2] ?? '').split(',').map((b) => b.trim()).filter((b) => b && b !== 'object') } : null;
    }
    return null;
  };
  const methodsByClass = new Map();
  const nested = [];
  const fns = [];
  for (const item of all) {
    if (!/^\s/.test(srcLines[item.line - 1] ?? '')) { fns.push(item); continue; }
    const cls = classOf(item);
    const decorators = [];
    for (let i = item.line - 2; i >= 0 && /^\s*(@|#)/.test(srcLines[i]); i--) if (/^\s*@/.test(srcLines[i])) decorators.push(srcLines[i].trim());
    // A static method has no self, and Account.fee(x) means the same as a plain function: it is printed as one.
    const isStatic = decorators.includes('@staticmethod');
    const self = isStatic ? null : /\bdef\s+\w+\s*\(\s*([A-Za-z_]\w*)/.exec(srcLines[item.line - 1] ?? '')?.[1];
    if (!cls || (!self && !isStatic)) { nested.push(item); continue; }
    // (The reader leaves the object out when it is a bare self or cls, and lists it when it is annotated.)
    const rest = (item.inputs || []).filter((p, i) => !(i === 0 && p.name === self));
    const m = { ...item, inputs: [...(self ? [{ name: self, type: null }] : []), ...rest], method: { cls: cls.name, bases: cls.bases, self, name: item.name, isStatic, isProperty: decorators.length === 1 && decorators[0] === '@property', decorated: decorators.some((x) => x !== '@staticmethod' && !(decorators.length === 1 && x === '@property')) } };
    (methodsByClass.get(cls.name) ?? methodsByClass.set(cls.name, new Map()).get(cls.name)).set(item.name, m);
    fns.push(m);
  }
  // A class whose fields are set in __init__ is a record in Core, and its methods functions that receive it. A class
  // that builds on another one, or has more in its body than methods, keeps the older reading (its methods only).
  const imports = importedNames(srcLines);
  const { classes, classNotes, skip } = readClasses(srcLines, methodsByClass, !from);
  for (let i = fns.length - 1; i >= 0; i--) if (fns[i].method && skip.has(fns[i].method.cls)) fns.splice(i, 1);
  const moduleUses = moduleBindings(srcLines);
  const moduleValues = new Map();
  srcLines.forEach((text, i) => { const m = /^([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)\s*(.+?)\s*$/.exec(text); if (m && !moduleUses.inText(i)) { const v = parseExpr(m[2], 'python'); if (v) moduleValues.set(m[1], v); } });
  const infer = () => inferKinds(fns, { src: srcLines, classes: new Map([...classes.keys()].map((c) => [c, new Map()])), moduleValues, imports, markers: MARKERS });
  let kinds = infer();
  // A name that holds one kind of value and later another: the later use gets a name of its own, when that is safe.
  const holdsMixed = (k, deep = 0) => { const a = k?.at; return !!a && (a.k === 'mixed' || (deep < 3 && ((['list', 'set', 'map'].includes(a.k) && holdsMixed(a.of, deep + 1)) || (a.k === 'tuple' && a.items.some((i) => holdsMixed(i, deep + 1)))))); };
  const mixed = () => [...kinds.scopes].flatMap(([f, sc]) => [...sc.vars].filter(([, k]) => holdsMixed(k)).map(([n]) => ({ f, n })));
  for (let round = 0, bad = mixed(); bad.length && round < 12; round++) {
    let best = null;
    for (const { f, n } of bad.slice(0, 12)) {
      const was = f.steps, count = freshStarts(was, n).length;
      for (let i = 0; i < count; i++) {
        f.steps = ownCopy(was);
        const names = new Set([...ownNames(f.steps).locals, ...(f.inputs ?? []).map((p) => p.name), ...moduleValues.keys()]);
        let to = `${n}2`; for (let k = 3; names.has(to); k++) to = `${n}${k}`;
        freshStarts(f.steps, n)[i](to);
        kinds = infer();
        const left = mixed().length;
        if (left < bad.length && (!best || left < best.left)) best = { f, steps: f.steps, left };
      }
      f.steps = was;
    }
    if (!best) { kinds = infer(); break; }
    best.f.steps = best.steps;
    kinds = infer();
    bad = mixed();
  }
  // Functions and values share one set of names in Core. A function whose name is also a value somewhere in the file
  // (an input, a variable, a module value) is renamed "<name> function", and every call to it follows. Core names
  // ignore case (MARKET and market are one name), so every comparison here is in lower case.
  const lc = (n) => coreName(n).toLowerCase();
  const valueNames = new Set();
  // The names each function has of its own, and all the names in it (those of the functions and lists inside it too).
  const localsOf = new Map(), deepNames = new Set();
  const deep = (steps, inputs) => {
    const own1 = ownNames(steps);
    for (const n of [...inputs, ...own1.locals]) deepNames.add(n);
    for (const s of own1.inner) deep(s.children, s.expr.params.map((p) => (typeof p === 'string' ? p : p.name)));
    const visit = (e) => { if (!e || typeof e !== 'object') return; if (Array.isArray(e)) { e.forEach(visit); return; } if (e.kind === 'comprehension') for (const c of e.clauses ?? []) for (const t of c.targets ?? []) for (const n of t.kind === 'name' ? [t] : t.items ?? []) if (n.kind === 'name') deepNames.add(n.name); for (const v of Object.values(e)) if (v && typeof v === 'object') visit(v); };
    const all = (ss) => { for (const st of ss ?? []) { if (isInner(st)) continue; visit(st.expr); all(st.children); all(st.otherwise); } };
    all(steps);
    return own1.locals;
  };
  for (const f of fns) { const ps = (f.inputs || []).map((p) => p.name); localsOf.set(f, new Set([...ps, ...deep(f.steps, ps)])); }
  for (const n of deepNames) valueNames.add(lc(n));
  for (const text of String(source).split('\n')) { const m = /^([A-Za-z_]\w*)\s*=/.exec(text); if (m) valueNames.add(lc(m[1])); }
  // A module value that a function also uses as its own input or variable is renamed "<name>_module" (Python lets the
  // local hide the module value; Core keeps names distinct). Each function reads the module value by that name only
  // where it has no local of the same name.
  const allLocals = new Set([...deepNames].map(lc));
  const moduleNames = new Map();
  srcLines.forEach((text, i) => { if (moduleUses.inText(i) || TYPE_LINE.test(text)) return; const m = /^([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)/.exec(text); if (m && !moduleNames.has(m[1])) moduleNames.set(m[1], allLocals.has(lc(m[1])) ? `${m[1]}_module` : m[1]); });
  const own = new Map();
  const taken = new Set([...classes.values()].map((c) => c.core.toLowerCase()));
  const spell = (n) => n.toLowerCase().replace(/[ _]+/g, '_'), spelled = new Set();
  // (A method the class keeps to itself is named after the others, so `find` keeps its name beside `_find`.)
  const toItself = (f) => !!f.method && /^_/.test(f.name) && f.name !== '__init__';
  for (const f of [...fns.filter((f) => !toItself(f)), ...fns.filter(toItself)]) {
    let n = f.method ? methodName(f.method.cls.replace(/^_+/, ''), f.name) : coreName(f.name);
    // (_grow reads as "DynArray grow", unless another function has that name.)
    const bare = f.method ? methodName(f.method.cls.replace(/^_+/, ''), f.name, methodsByClass.get(f.method.cls)) : n;
    if (bare !== n && !taken.has(bare.toLowerCase()) && !spelled.has(spell(bare)) && !valueNames.has(bare.toLowerCase()) && !fns.some((g) => !g.method && spell(coreName(g.name)) === spell(bare))) n = bare;
    if (f.method && f.name === '__init__' && classes.has(f.method.cls)) { f.ctor = true; n = `make ${classes.get(f.method.cls).core}`; }
    if (valueNames.has(n.toLowerCase())) n = /^[A-Za-z]+( [A-Za-z]+)*$/.test(n) ? `${n} function` : `${n}_function`;
    // Python lets a later def replace an earlier one; in Core each gets its own name.
    // (Also one that differs only by "_" for a space, Bag_find and Bag find: the languages Thunder writes spell both bag_find.)
    for (let k = 2; taken.has(n.toLowerCase()) || spelled.has(spell(n)); k++) n = `${n.replace(/_\d+$/, '')}_${k}`;
    taken.add(n.toLowerCase()); spelled.add(spell(n));
    if (!f.method) own.set(f.name, n); // (a call means the last one, which replaced the others)
    f.coreName = n;
    if (f.ctor) { const c = classes.get(f.method.cls); c.make = n; c.init = f; }
  }
  const globalNames = new Set([...taken, ...[...moduleNames.values()].map((n) => coreName(n).toLowerCase())]);
  // (Not a record whose name is a module value's too: that one stays as it was.)
  const moduleLower = new Set([...moduleNames.values()].map((n) => coreName(n).toLowerCase()));
  const recordNames = beside ? new Map([...classes.values()].filter((c) => !moduleLower.has(c.core.toLowerCase())).map((c) => [c.core.toLowerCase(), c.core])) : null;
  const shared = { kinds, classes, imports, helpers: new Map(), globalNames, from, recordNames, beside: beside ?? new Set() };
  for (const [name, c] of classes) if (!c.stateless) nameFields(name, c, kinds);
  for (const c of classes.values()) c.lines = c.lines.map((l) => l.replace(/optional \u0000(\w+)/, (_, k) => `${/^[AEIOU]/i.test(classes.get(k).core) ? 'an' : 'a'} ${classes.get(k).core} or nothing`));
  const lines = String(source).split('\n');
  const out = [];
  const functions = [];
  // Module-level values (TAX = 0.07): "Keep TAX at 0.07". Anything else at the top level is listed, never dropped quietly.
  const kept = [];
  const unread = new Set(); // module values whose value Thunder cannot say: a function that reads one is not translated
  const top = new PyPrinter({ name: '(module)', steps: [], inputs: [] }, own, lines, { moduleNames, moduleUses, unread, ...shared });
  for (const n of moduleNames.keys()) {
    const clash = [...moduleNames.keys()].some((o) => o !== n && lc(moduleNames.get(o)) === lc(moduleNames.get(n)));
    const why = clash ? `another module value differs from ${n} only in how it is written, and Core names ignore that` : moduleUses.changed(n);
    if (!why) continue;
    unread.add(n);
    const at = lines.findIndex((t) => new RegExp(`^${n}\\s*=`).test(t));
    kept.push(`# Not translated (line ${at + 1}): ${why}`);
    top.notTranslated.push({ line: at + 1, code: (lines[at] ?? '').trim(), why });
  }
  lines.forEach((text, i) => {
    if (moduleUses.inText(i)) return;
    const m = /^([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)\s*(.+?)\s*$/.exec(text);
    if (!m || TYPE_LINE.test(text) || /^\s/.test(text) || unread.has(m[1])) return;
    try { kept.push(marked(`Keep ${coreName(moduleNames.get(m[1]) ?? m[1])} at ${top.value(moduleValues.get(m[1]) ?? null)}`, i + 1)); }
    catch (e) {
      if (!(e instanceof NotTranslated)) throw e;
      unread.add(m[1]);
      kept.push(`# Not translated (line ${i + 1}): ${e.message}`);
      top.notTranslated.push({ line: i + 1, code: text.trim(), why: e.message });
    }
  });
  // Everything else the file does at its top level (a call, a loop, an if, a changed value) is named, not dropped.
  for (const { line, code } of topStatements(srcLines, moduleUses.inText)) {
    if (/^sys\.setrecursionlimit\(\s*[\d_*]+\s*\)\s*(?:#.*)?$/.test(code)) continue; // (how deep Python may go, not what the program means)
    if (TYPE_LINE.test(code)) continue; // (only Python's type checker reads it)
    const plain = /^([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)/.exec(code);
    if (plain && moduleNames.has(plain[1])) continue; // kept, or said above
    const said = from && /^__not_read__\((".*")\)$/.exec(code);
    const why = said ? JSON.parse(said[1]) : /^if\s+__name__\s*==/.test(code)
      ? 'what runs when the file is run on its own was not translated'
      : 'a line that runs when the file is loaded was not translated';
    kept.push(`# Not translated (line ${line}): ${why}`);
    top.notTranslated.push({ line, code, why });
  }
  for (const n of classNotes) { kept.push(`# Not translated (line ${n.line}): ${n.why}`); top.notTranslated.push(n); }
  if (kept.length) out.push(...kept, '');
  for (const c of classes.values()) if (c.fields.size) out.push(...c.lines, '');
  forgetEntries();
  const printed = fns.filter((f) => !(f.ctor && classes.get(f.method.cls).simple)).map((f) => new PyPrinter(f, own, lines, { moduleNames, moduleUses, unread, locals: localsOf.get(f), classMethods: f.method ? methodsByClass.get(f.method.cls) : null, ...shared }).print());
  // The printed Core must compile, whatever the Python looked like. A function that does not (a name set only by a
  // line that was not translated, say) keeps what was printed as comments, so a reader still sees it, and its body
  // becomes one Stop line; it is reported as not translated, never as exact.
  for (const helper of shared.helpers.values()) { if (helper.startsWith('Use ')) out.unshift(helper, ''); else out.push(...helper.split('\n'), ''); }
  let core = finishCore(out, printed, top, 'Python');
  const inner = new Set(printed.flatMap((p) => (p.info.inner ?? []).map((x) => x.line)));
  for (let i = nested.length - 1; i >= 0; i--) if (inner.has(nested[i].line)) nested.splice(i, 1);
  if (nested.length) {
    core += `${core.endsWith('\n') || !core ? '' : '\n'}\n# Not translated: ${nested.length} inner function${nested.length === 1 ? '' : 's'} or method${nested.length === 1 ? '' : 's'} of a nested class:\n`
      + nested.map((f) => `#   line ${f.line}: ${f.name}`).join('\n') + '\n';
  }
  // A class that only fills in its fields needs no function: "a Node with val 3 and next nothing" makes one.
  for (const f of fns) if (f.ctor && classes.get(f.method.cls).simple) functions.push({ name: f.name, coreName: classes.get(f.method.cls).core, line: f.line, exact: true, notTranslated: [], assumptions: [], record: true });
  for (const p of printed) { for (const x of p.info.inner ?? []) functions.push({ ...x, exact: x.exact && (p.info.exact || x.exact) }); delete p.info.inner; }
  for (const p of printed) functions.push(p.info);
  for (const f of nested) functions.push({ name: f.name, coreName: null, line: f.line, exact: false, notTranslated: [{ line: f.line, code: (srcLines[f.line - 1] ?? '').trim(), why: 'a function inside a part that was not translated, or a method of a nested class' }], assumptions: [] });
  functions.sort((a, b) => a.line - b.line);
  return { core, functions, module: { notTranslated: top.notTranslated } };
}


// Lines only Python's type checker uses: T = TypeVar("T"), Pair = Tuple[int, int].
const TYPE_LINE = /^[A-Za-z_]\w*\s*(?::\s*TypeAlias\s*)?=\s*(?:typing\.)?(?:TypeVar|NewType|ParamSpec)\(|^[A-Za-z_]\w*\s*=\s*(?:Optional|Union|List|Dict|Tuple|Set|Callable)\[/;

/** What a file imports that Core has its own words for: name here -> "deque", "heappush", or a module ("heapq", "math"). */
function importedNames(src) {
  const out = new Map();
  for (const t of src) {
    const modules = /^\s*import\s+([^#]+)/.exec(t);
    if (modules) {
      for (const item of modules[1].split(',')) {
        const m = /^\s*(heapq|math|collections|bisect|copy|functools|itertools|sys)(?:\s+as\s+(\w+))?\s*$/.exec(item);
        if (m) out.set(m[2] ?? m[1], m[1]);
      }
      continue;
    }
    const from = /^\s*from\s+(heapq|math|collections|bisect|copy|functools)\s+import\s+\(?([^#)]*)\)?/.exec(t);
    if (from) for (const p of from[2].split(',')) { const m = /^\s*(\w+)(?:\s+as\s+(\w+))?\s*$/.exec(p); if (m) out.set(m[2] ?? m[1], ['math', 'bisect', 'copy', 'functools'].includes(from[1]) ? `${from[1]}.${m[1]}` : m[1]); }
  }
  return out;
}

/** The file's classes that become records. skip: classes only a type checker reads (a Protocol). */
function readClasses(src, methodsByClass, said = false) {
  const classes = new Map(), classNotes = [], skip = new Set(), cores = new Set();
  const interfaces = new Map();
  src.forEach((text, i) => {
    const m = /^class\s+([A-Za-z_]\w*)\s*(?:\(([^)]*)\))?\s*:/.exec(text);
    if (!m) return;
    const bases = (m[2] ?? '').replace(/\[[^\]]*\]/g, '').split(',').map((b) => b.trim()).filter((b) => b && b !== 'object' && b !== 'Generic');
    if (bases.length === 1 && bases[0] === 'Protocol') { skip.add(m[1]); return; }
    const methods = methodsByClass.get(m[1]) ?? new Map();
    // An abstract interface containing only method signatures has no
    // inherited implementation. Require every concrete method at the use.
    if (bases.length === 1 && bases[0] === 'ABC' && methods.size && !/^\s*@/.test(src[i - 1] ?? '') &&
        src.some((t) => new RegExp(`^class\\s+\\w+\\(${m[1]}(?:\\[\\w+\\])?\\):`).test(t)) &&
        src.some((s) => /^from abc import .*\babstractmethod\b/.test(s)) &&
        [...methods.values()].every((f) => src[f.line - 2]?.trim() === '@abstractmethod' &&
          /:\s*\.\.\.\s*$/.test(src[f.line - 1]))) {
      let j = i + 1;
      while (j < src.length && (!src[j].trim() || /^\s/.test(src[j]))) j++;
      if (src.slice(i + 1, j).every((t) => /^\s*(?:#.*|@abstractmethod|def\s+\w+.*:\s*\.\.\.|""".*"""|)$/.test(t))) {
        interfaces.set(m[1], methods);
        skip.add(m[1]);
        return;
      }
    }
    if (bases.length === 1 && interfaces.has(bases[0]) && [...interfaces.get(bases[0]).keys()].every((name) =>
        methods.has(name) && !methods.get(name).method.decorated)) bases.pop();
    // Only a direct temporary, C().method(...), can omit construction
    // when none of the methods reads the receiver. A bare class definition
    // still has no way to build a value in Core.
    const stateless = !bases.length && !methods.has('__init__') && methods.size &&
      src.some((t) => new RegExp(`\\b${m[1]}\\(\\)\\.\\w+\\(`).test(t.slice(0, commentAt(t)))) &&
      [...methods.values()].every((f) =>
        !f.method.decorated && f.method.self && !/^__/.test(f.name) && f.steps.length &&
        !f.steps.some((step) => new RegExp(`\\b${f.method.self}\\b`).test(src[step.line - 1])) &&
        f.steps.every((step) => !step.children?.length && !step.otherwise?.length));
    if (bases.length || (!stateless && !methods.has('__init__')) || /^\s*@/.test(src[i - 1] ?? '')) {
      // Its methods are printed as functions that receive the object, but nothing in the Core can make one: the class
      // is not a record. That is said, so a file with such a class is never called complete.
      if (said && [...methods.values()].some((f) => f.method?.self)) {
        const why = bases.length ? `it builds on ${bases.join(' and ')}` : /^\s*@/.test(src[i - 1] ?? '') ? 'it has a decorator Core does not read' : 'it has no __init__ that sets its fields';
        classNotes.push({ line: i + 1, code: text.trim(), why: `the class ${m[1]} is not a record in Core (${why}), so nothing here can make one: its methods are translated, the class is not` });
      }
      return;
    }
    // Anything in the class body besides methods, a docstring, and type notes is a value all its objects share.
    let quote = null, indent = null;
    for (let j = i + 1; j < src.length; j++) {
      const t = src[j];
      if (quote) { if (t.includes(quote)) quote = null; continue; }
      if (!t.trim() || /^\s*#/.test(t)) continue;
      const ind = /^\s*/.exec(t)[0].length;
      if (!ind) break;
      indent ??= ind;
      const q = /^\s*[rRuU]?("""|\'\'\')/.exec(t);
      if (q) { if (!t.slice(t.indexOf(q[1]) + 3).includes(q[1])) quote = q[1]; continue; }
      if (ind !== indent || /^\s*(?:def|async|@|__slots__|pass\b|\.\.\.|["\'\])}]|[A-Za-z_]\w*\s*:[^=]*$)/.test(t)) continue;
      classNotes.push({ line: j + 1, code: t.trim(), why: `a value in the body of the class ${m[1]}, which all its objects share, has no Core form` });
      return;
    }
    let core = coreName(m[1].replace(/^_+/, '')); const base = core;
    for (let k = 2; cores.has(core.toLowerCase()); k++) core = `${base}${k}`;
    cores.add(core.toLowerCase());
    classes.set(m[1], { core, methods, stateless, fields: new Map(), simple: null, make: null, init: null, lines: [], byContent: DATA_CLASSES.has(m[1]) });
  });
  return { classes, classNotes, skip };
}

/** A class's fields, with their kinds, and whether making one only fills them in. */
function nameFields(name, c, kinds) {
  const self = c.init.method.self;
  const used = new Set();
  const set = [];
  const visit = (e) => { if (!e || typeof e !== 'object') return; if (Array.isArray(e)) { e.forEach(visit); return; } if (e.kind === 'assign') { const ts = e.target.kind === 'array' ? e.target.items : [e.target]; for (const t of ts) if (t.kind === 'member' && t.object.kind === 'name' && t.object.name === self) set.push(t.property); } for (const [k, v] of Object.entries(e)) if (k !== 'scope' && v && typeof v === 'object') visit(v); };
  const walk = (ss) => { for (const s of ss ?? []) { visit(s.expr); walk(s.children); walk(s.otherwise); } };
  walk(c.init.steps);
  for (const f of new Set(set)) {
    let n = coreName(f.replace(/^_+/, '') || f);
    // (A field called a: "a Heap with a []" would read "a" as the word, so it keeps an underscore, as "at_" does.)
    if (/^a$/i.test(n)) n = `${n}_`;
    const base = n;
    for (let k = 2; used.has(n.toLowerCase()); k++) n = `${base}${k}`;
    used.add(n.toLowerCase());
    c.fields.set(f, n);
  }
  // (A field first given a value somewhere else: it is nothing until then.)
  const elsewhere = [...(kinds.fields.get(name)?.keys() ?? [])].filter((f) => !c.fields.has(f) && !c.methods.has(f) && kinds.written.has(`${name}.${f}`));
  for (const f of elsewhere) { let n = coreName(f.replace(/^_+/, '') || f); const base = n; for (let k = 2; used.has(n.toLowerCase()); k++) n = `${base}${k}`; used.add(n.toLowerCase()); c.fields.set(f, n); }
  c.late = new Set(elsewhere);
  // self.val = val, self.next = None, self.items = []: each input kept once, the rest fixed values.
  const steps = c.init.steps.filter((s) => !(s.expr?.kind === 'literal'));
  const inputs = (c.init.inputs ?? []).slice(1).map((p) => p.name), seen = new Set();
  const fixed = (v) => (v.kind === 'literal' && v.type !== 'code') || (v.kind === 'array' && !v.items.length) || (v.kind === 'object' && !v.entries?.length);
  const flat = steps.map((s) => s.expr).filter(Boolean);
  const ok = flat.length === steps.length && flat.every((e) => e.kind === 'assign' && e.op === '=' && e.target.kind === 'member' && e.target.object.kind === 'name' && e.target.object.name === self && (fixed(e.value) || (e.value.kind === 'name' && inputs.includes(e.value.name) && !seen.has(e.value.name) && seen.add(e.value.name))));
  if (ok && seen.size === inputs.length && new Set(flat.map((e) => e.target.property)).size === flat.length) c.simple = [...flat.map((e) => ({ core: c.fields.get(e.target.property), value: e.value })), ...elsewhere.map((f) => ({ core: c.fields.get(f), value: { kind: 'literal', type: 'null', value: null } }))];
  // (A field that holds a deque is a queue; where a class of the file is called Queue, that word is the class's.)
  const queueTaken = [name, ...kinds.fields.keys()].some((n) => /^queue$/i.test(String(n)));
  const words = (k, top = true) => {
    const a = k?.at;
    const w = !a?.k ? 'anything' : a.k === 'num' ? (a.dec ? 'number' : 'whole number') : a.k === 'text' ? 'text' : a.k === 'bool' ? 'yes/no' : a.k === 'list' && a.queue ? (a.plain || queueTaken ? 'anything' : top ? `queue of ${words(a.of, false)}`.replace(/ of anything$/, '') : 'queue') : a.k === 'list' ? (top ? `list of ${words(a.of, false)}`.replace(/ of anything$/, '') : 'list') : a.k === 'map' ? 'map' : a.k === 'func' ? 'a function' : 'anything';
    return a?.opt && w !== 'anything' ? (top ? `${w} or nothing` : 'anything') : w;
  };
  const late = c.simple ? c.late : new Set(c.fields.keys());
  c.lines = [`${/^[AEIOU]/i.test(c.core) ? 'An' : 'A'} ${c.core} has:`, ...[...c.fields].map(([f, core]) => {
    const k = kinds.fields.get(name)?.get(f)?.at;
    if (k?.k === 'record' && kinds.fields.has(k.cls)) return `  ${core} is optional ${'\u0000' + k.cls}`;
    const w = words(k);
    return `  ${core} is ${w}${late.has(f) && w !== 'anything' && !/ or nothing$/.test(w) && !firstSteps(c, self, f) ? ' or nothing' : ''}`;
  })];
  void name;
}
/** Is this field given its value straight away, at the start of __init__? */
function firstSteps(c, self, f) { return c.init.steps.some((s) => s.expr?.kind === 'assign' && s.expr.target.kind === 'member' && s.expr.target.object.name === self && s.expr.target.property === f); }

/**
 * The statements at a file's top level that do something: not a def, a class, a decorator, an import, pass, or a text
 * that stands alone (a docstring). A block (if, for, try) is one statement, by its first line.
 */
function topStatements(src, inText) {
  const found = [];
  let depth = 0, joined = false; // inside brackets, or after a line that ends in a backslash
  src.forEach((text, i) => {
    const starts = !inText(i) && depth === 0 && !joined && /^[^\s#]/.test(text);
    const code = inText(i) ? text.replace(/^.*?("""|''')/, '') : text;
    const bare = (inText(i) && code === text) ? '' : code
      .replace(/("""|''')(?:.*?\1|.*$)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""').replace(/#.*$/, '');
    for (const c of bare) { if ('([{'.includes(c)) depth++; else if (')]}'.includes(c) && depth) depth--; }
    joined = /\\\s*$/.test(bare);
    if (!starts) return;
    if (/^(?:(?:async\s+)?def|class|import|from|elif|else|except|finally)\b|^@|^pass\s*(?:#.*)?$/.test(text)) return;
    if (/^[rRuU]?""\s*$/.test(bare)) return;
    found.push({ line: i + 1, code: text.trim() });
  });
  return found;
}

/**
 * What a file's top level gives each name, read from its lines: which names it binds (so a built-in of that name is
 * not Python's own there), which lines are inside a triple-quoted text, and why a module value is not one fixed value.
 */
function moduleBindings(src) {
  const inside = new Set(); // line numbers that start inside a triple-quoted text
  let open = null;
  src.forEach((text, i) => {
    if (open) inside.add(i);
    for (let k = 0; k < text.length; k++) {
      if (open) { if (text.startsWith(open, k) && text[k - 1] !== '\\') { k += 2; open = null; } continue; }
      if (text[k] === '#') break;
      const q = text[k];
      if (q !== '"' && q !== "'") continue;
      if (text.startsWith(q.repeat(3), k)) { open = q.repeat(3); k += 2; continue; }
      for (k++; k < text.length && text[k] !== q; k++) if (text[k] === '\\') k++;
    }
  });
  const times = new Map(); // name -> how many places at the top level give it a value
  const bind = (n) => times.set(n, (times.get(n) ?? 0) + 1);
  const other = []; // the top level's other lines (not a def, a class, an import, or a plain "name = value")
  const globals = new Set();
  let skip = false, main = false, star = false;
  let importing = false; // inside "from x import ("
  src.forEach((text, i) => {
    if (inside.has(i) || !text.trim() || /^\s*#/.test(text)) return;
    if (importing) { for (const m of text.replace(/#.*/, '').matchAll(/([A-Za-z_]\w*)\s*(?=,|\)|$)/g)) bind(m[1]); if (text.includes(')')) importing = false; return; }
    const g = /^\s+(?:global|nonlocal)\s+(.+?)\s*(?:#.*)?$/.exec(text);
    if (g) for (const n of g[1].split(',')) globals.add(n.trim());
    if (!/^\s/.test(text) && !/^[)\]}]/.test(text)) {
      const def = /^(?:async\s+)?(def|class)\s+([A-Za-z_]\w*)/.exec(text);
      skip = !!def;
      main = /^if\s+__name__\s*==/.test(text);
      if (def) { bind(def[2]); return; }
      if (/^@/.test(text)) return;
    }
    if (skip || main) return;
    const imp = /^\s*(?:from\s+\S+\s+)?import\s+(.+?)\s*(?:#.*)?$/.exec(text);
    if (imp) {
      if (/^\(?\s*\*/.test(imp[1])) star = true;
      if (imp[1].startsWith('(') && !imp[1].includes(')')) importing = true;
      if (/^import\s+json\s*$/.test(text)) return;
      for (const part of imp[1].replace(/[()]/g, '').split(',')) { const n = /(?:\bas\s+)?([A-Za-z_]\w*)\s*$/.exec(part.trim().replace(/\..*$/, (t) => (/\sas\s/.test(t) ? t : ''))); if (n) bind(n[1]); }
      return;
    }
    const plain = /^\s*([A-Za-z_]\w*)\s*(?::[^=]*)?=(?!=)\s*(.*)$/.exec(text);
    if (plain) { bind(plain[1]); if (/^\s/.test(text)) bind(plain[1]); other.push(plain[2]); return; }
    for (const n of /^\s*([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)+)\s*,?\s*=(?!=)/.exec(text)?.[1].split(',') ?? []) bind(n.trim());
    for (const n of /^\s*(?:async\s+)?for\s+(.+?)\s+in\b/.exec(text)?.[1].match(/[A-Za-z_]\w*/g) ?? []) bind(n);
    for (const m of text.matchAll(/\bas\s+([A-Za-z_]\w*)/g)) bind(m[1]);
    for (const m of text.matchAll(/([A-Za-z_]\w*)\s*:=/g)) bind(m[1]);
    const aug = /^\s*([A-Za-z_]\w*)\s*(?:\*\*|\/\/|>>|<<|[-+*/%@&|^])=/.exec(text);
    if (aug) bind(aug[1]);
    for (const n of /^\s*del\s+(.+)$/.exec(text)?.[1].match(/[A-Za-z_]\w*/g) ?? []) bind(n);
    other.push(text);
  });
  return {
    star,
    inText: (i) => inside.has(i),
    binds: (n) => times.has(n) || globals.has(n),
    /** Why a module value is not one fixed value, or null when nothing in the file changes it. */
    changed(n) {
      if (globals.has(n)) return `a function changes ${n} (global), so it is not one fixed value`;
      if ((times.get(n) ?? 0) > 1) return `${n} is given a value in more than one place, so it is not one fixed value`;
      const at = src.findIndex((t, i) => !inside.has(i) && new RegExp(`^${n}\\s*=(?!=)`).test(t));
      const value = (src[at] ?? '').replace(/^[^=]*=\s*/, '');
      if (/^[-\w.'"]/.test(value) && !/[[({]/.test(value.replace(/(['"]).*?\1/g, ''))) return null; // one number, text, or name: nothing can change inside it
      // (A call, a(), does not change which value a holds: only another use can change what is in it.)
      const used = new RegExp(`(^|[^\\w.'"])${n}\\b(?!['"]|\\s*\\()`);
      return other.some((t) => used.test(t)) ? `other lines at the top level use ${n} and may change what is in it` : null;
    },
  };
}

