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


import { withConditions } from './assume-words.mjs';
import { marked, unmarked, movedMarks, withComments } from './comments.mjs';
import { readCode } from '../read.mjs';
import { parseExpr } from '../meaning.mjs';
import { compileCore } from './index.mjs';
import { coreText, NotTranslated, coreName, methodName, finishCore } from './core-printer.mjs';
import { PyPrinter } from './py-printer.mjs';
import { nameLambdas } from './py-lambdas.mjs';
import { inferKinds, ownNames, isInner } from './py-kinds.mjs';
import { freshStarts, ownCopy } from './py-split.mjs';

export { NotTranslated, nt, coreName, methodName, coreText, isBoolish, isName, lit, paren, finishCore, FunctionPrinter, calleePath } from './core-printer.mjs';

/**
 * Print Python source as Thunder Core.
 * Gives back { core, functions: [{ name, coreName, line, exact, notTranslated: [{ line, code, why }], assumptions }] }.
 * `exact` means every step was printed with its meaning; only then is the function safe to edit and compile back.
 */
export function pythonToCore(source, { from = null, marks = false } = {}) {
  const p = printed(source, from), r = { ...p, functions: withConditions(p.functions) };
  return marks ? r : { ...r, core: withComments(r.core, source, 'python') };
}
/** The same, with each line of the Core telling which line of the source it is from (comments.mjs). */
function printed(source, from) {
  // Each lambda that Core has no words for gets a name of its own first (the lines are told as they were written).
  const n = nameLambdas(String(source).replace(/\r\n?/g, '\n'), valuesApart);
  if (!n) return translate(source, from);
  const at = (l) => (l == null ? l : n.lines[l - 1] ?? l), src = String(source).split(/\r\n?|\n/), r = translate(n.source, from);
  const codeAt = (l) => (src[l - 1] ?? '').trim();
  const miss = (m) => ({ ...m, line: at(m.line), code: m.line ? codeAt(at(m.line)) : m.code });
  const told = (a) => ({ ...a, line: at(a.line) });
  const core = r.core.split('\n').map((l) => (/^\s*(?:#\s*)?Stop with "Line \d+ of the /.test(l)
    ? l.replace(/^(\s*(?:#\s*)?)Stop with "Line (\d+) of the .*$/, (_, sp, k) => `${sp}Stop with ${coreText(`Line ${at(Number(k))} of the Python was not translated: ${codeAt(at(Number(k)))}`)}`)
    : /^\s*#/.test(l) ? l.replace(/\(line (\d+)\)/g, (_, k) => `(line ${at(Number(k))})`) : l)).join('\n');
  return { ...r, core: movedMarks(core, at), functions: r.functions.map((f) => ({ ...f, line: at(f.line), notTranslated: f.notTranslated.map(miss), assumptions: f.assumptions.map(told) })),
    module: { ...r.module, notTranslated: r.module.notTranslated.map(miss), ...(r.module.assumptions ? { assumptions: r.module.assumptions.map(told) } : {}) } };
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
    const t = raw.replace(/#.*$/, ''); if (!t.trim()) return;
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
  // (All of it shown as comments: nothing of it runs, so each line is named as left out instead.)
  if (f.notTranslated.some((m) => !m.line)) return null;
  const core = movedMarks(`${[...all.slice(0, from), ...all.slice(to)].join('\n').replace(/\n+$/, '')}\n\n${body.join('\n')}\n`.replace(/^\n+/, ''), at);
  if (!compileCore(core).ok) return null;
  return { core, functions: r.functions.filter((x) => x !== f), module: { notTranslated: [...r.module.notTranslated, ...f.notTranslated].map((m) => ({ ...m, line: at(m.line) })), assumptions: f.assumptions.map((a) => ({ ...a, line: at(a.line) })), steps: true } };
}

function pythonFile(source, from) {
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
  const { classes, classNotes, skip } = readClasses(srcLines, methodsByClass);
  for (let i = fns.length - 1; i >= 0; i--) if (fns[i].method && skip.has(fns[i].method.cls)) fns.splice(i, 1);
  const moduleUses = moduleBindings(srcLines);
  const moduleValues = new Map();
  srcLines.forEach((text, i) => { const m = /^([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)\s*(.+?)\s*$/.exec(text); if (m && !moduleUses.inText(i)) { const v = parseExpr(m[2], 'python'); if (v) moduleValues.set(m[1], v); } });
  const infer = () => inferKinds(fns, { src: srcLines, classes: new Map([...classes.keys()].map((c) => [c, new Map()])), moduleValues, imports });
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
  for (const f of fns) {
    let n = f.method ? methodName(f.method.cls.replace(/^_+/, ''), f.name) : coreName(f.name);
    if (f.method && f.name === '__init__' && classes.has(f.method.cls)) { f.ctor = true; n = `make ${classes.get(f.method.cls).core}`; }
    if (valueNames.has(n.toLowerCase())) n = /^[A-Za-z]+( [A-Za-z]+)*$/.test(n) ? `${n} function` : `${n}_function`;
    // Python lets a later def replace an earlier one; in Core each gets its own name.
    for (let k = 2; taken.has(n.toLowerCase()); k++) n = `${n.replace(/_\d+$/, '')}_${k}`;
    taken.add(n.toLowerCase());
    if (!f.method) own.set(f.name, n); // (a call means the last one, which replaced the others)
    f.coreName = n;
    if (f.ctor) { const c = classes.get(f.method.cls); c.make = n; c.init = f; }
  }
  const globalNames = new Set([...taken, ...[...moduleNames.values()].map((n) => coreName(n).toLowerCase())]);
  const shared = { kinds, classes, imports, globalNames, from };
  for (const [name, c] of classes) nameFields(name, c, kinds);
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
  const printed = fns.filter((f) => !(f.ctor && classes.get(f.method.cls).simple)).map((f) => new PyPrinter(f, own, lines, { moduleNames, moduleUses, unread, locals: localsOf.get(f), classMethods: f.method ? methodsByClass.get(f.method.cls) : null, ...shared }).print());
  // The printed Core must compile, whatever the Python looked like. A function that does not (a name set only by a
  // line that was not translated, say) keeps what was printed as comments, so a reader still sees it, and its body
  // becomes one Stop line; it is reported as not translated, never as exact.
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
    const whole = /^\s*import\s+(heapq|math|collections|bisect)(?:\s+as\s+(\w+))?\s*(?:#.*)?$/.exec(t);
    if (whole) { out.set(whole[2] ?? whole[1], whole[1]); continue; }
    const from = /^\s*from\s+(heapq|math|collections|bisect)\s+import\s+\(?([^#)]*)\)?/.exec(t);
    if (from) for (const p of from[2].split(',')) { const m = /^\s*(\w+)(?:\s+as\s+(\w+))?\s*$/.exec(p); if (m) out.set(m[2] ?? m[1], ['math', 'bisect'].includes(from[1]) ? `${from[1]}.${m[1]}` : m[1]); }
  }
  return out;
}

/** The file's classes that become records. skip: classes only a type checker reads (a Protocol). */
function readClasses(src, methodsByClass) {
  const classes = new Map(), classNotes = [], skip = new Set(), cores = new Set();
  src.forEach((text, i) => {
    const m = /^class\s+([A-Za-z_]\w*)\s*(?:\(([^)]*)\))?\s*:/.exec(text);
    if (!m) return;
    const bases = (m[2] ?? '').replace(/\[[^\]]*\]/g, '').split(',').map((b) => b.trim()).filter((b) => b && b !== 'object' && b !== 'Generic');
    if (bases.length === 1 && bases[0] === 'Protocol') { skip.add(m[1]); return; }
    const methods = methodsByClass.get(m[1]) ?? new Map();
    if (bases.length || !methods.has('__init__') || /^\s*@/.test(src[i - 1] ?? '')) return;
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
    classes.set(m[1], { core, methods, fields: new Map(), simple: null, make: null, init: null, lines: [] });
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
    let n = coreName(f.replace(/^_+/, '') || f); const base = n;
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
  const words = (k, top = true) => {
    const a = k?.at;
    const w = !a?.k ? 'anything' : a.k === 'num' ? (a.dec ? 'number' : 'whole number') : a.k === 'text' ? 'text' : a.k === 'bool' ? 'yes/no' : a.k === 'list' ? (top ? `list of ${words(a.of, false)}`.replace(/ of anything$/, '') : 'list') : a.k === 'map' ? 'map' : a.k === 'func' ? 'a function' : 'anything';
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
      const used = new RegExp(`(^|[^\\w.'"])${n}\\b(?!['"])`);
      return other.some((t) => used.test(t)) ? `other lines at the top level use ${n} and may change what is in it` : null;
    },
  };
}

