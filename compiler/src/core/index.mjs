// Thunder Core: the part of Thunder a person can write and the compiler turns into a running program.
// Public API (pure; no file system): parse, check, and generate Python from Thunder Core source.
//
//   compileCore(source, { file }) -> { ok, diagnostics, python, program, info }
//
// The design and the grammar are in docs/core.md.

import { parseCore } from './parser.mjs';
import { simplifyFunction } from './simplify.mjs';
import { checkCore, typeWords } from './check.mjs';
import { toPython } from './target-python.mjs';
import { diag, formatDiagnostic } from './diagnostics.mjs';
import { checkInlineClaims, claimedFunctions } from './inline-claims.mjs';

export { parseCore } from './parser.mjs';
export { checkCore } from './check.mjs';
export { toPython } from './target-python.mjs';
export { toTypeScript, pythonOnlyUses } from './target-typescript.mjs';
export { PYTHON_RUNTIME, RUNTIME_VERSION } from './runtime-python.mjs';
export { CODES, formatDiagnostic } from './diagnostics.mjs';
export { formatCore } from './format.mjs';

export const CORE_VERSION = '0.1.0';

/**
 * Compile one Thunder Core file. `imported` is a list of earlier results whose records, functions, and kept
 * values this file may use (test files see the project's src files); `srcModules` are the Python modules to
 * import them from.
 */
/** The names other files give a file that uses them (a project's tests see its src/ files), for parseCore's seed. */
export function seedFrom(imported = []) {
  return imported.length ? { known: imported.flatMap((r) => [...r.program.names.known].filter(([, kind]) => kind !== 'var')), fields: imported.flatMap((r) => [...r.program.names.fields]), records: imported.flatMap((r) => [...r.program.names.records]),
    recordFields: imported.flatMap((r) => [...(r.program.names.recordFields ?? [])]), funcInputs: imported.flatMap((r) => [...(r.program.names.funcInputs ?? [])]),
    alts: imported.flatMap((r) => [...(r.program.names.alts ?? [])]), altsOf: imported.flatMap((r) => [...(r.program.names.altsOf ?? [])]) } : null;
}

/** The line (from 1) with the most brackets open inside each other, else the most indented, else the longest. */
export function deepestLine(source) {
  const lines = source.split('\n');
  let best = 0, bestScore = [-1, -1, -1];
  lines.forEach((l, i) => {
    let depth = 0, most = 0, q = false;
    for (const ch of l) {
      if (ch === '"') q = !q;
      else if (!q && (ch === '(' || ch === '[' || ch === '{')) most = Math.max(most, ++depth);
      else if (!q && (ch === ')' || ch === ']' || ch === '}')) depth--;
    }
    const score = [most, l.length - l.trimStart().length, l.length];
    for (let k = 0; k < 3; k++) { if (score[k] > bestScore[k]) { best = i; bestScore = score; break; } if (score[k] < bestScore[k]) break; }
  });
  return best + 1;
}

export function compileCore(source, opts = {}) {
  try { return compileProgram(source, opts); } catch (e) {
    if (!(e instanceof RangeError && /call stack/i.test(e.message))) throw e;
    // A value with thousands of parts, or thousands of brackets inside each other: say so, at the line that nests
    // deepest (brackets, then indentation), or else the longest one.
    const line = deepestLine(String(source));
    const d = diag('TC105', line, 'This line has too many parts inside each other for Thunder to read.', 'Split it into several lines, with a name for each part.');
    return { ...compileProgram('', { file: opts.file }), ok: false, diagnostics: [d], python: null };
  }
}

/**
 * A function whose inputs name no kind works with every kind its steps allow ("To larger: Receive one, two"). For each
 * call, the function is checked again with the kinds that call gives; a problem that only then appears is told at the
 * call. Calls inside it are followed the same way. Only for thunder check --strict: it checks once per kind of use.
 */
function usesThatDoNotFit(source, info, checkWith) {
  const found = [], seen = new Set(), own = (f) => !info.imported?.has(f);
  const known = (t) => t && t.k !== 'unknown', open = (f) => f.params.some((p) => !known(p.type)) && !f.endpoint && !f.nested;
  const todo = info.uses.filter((u) => own(u.f) && open(u.f)).map((u) => ({ ...u, top: u.line }));
  while (todo.length && seen.size < 200) {
    const u = todo.shift(), types = u.f.params.map((p, i) => (known(p.type) ? null : known(u.types[i]) ? u.types[i] : null));
    const key = `${u.f.name}|${types.map((t) => (t ? typeWords(t) : '')).join('|')}|${u.top}`;
    if (!types.some(Boolean) || seen.has(key)) continue; seen.add(key);
    const r = checkWith(new Map([[u.f.name, types]])), it = r.program.body.find((s) => s.k === 'func' && s.name === u.f.name);
    // Only what is wrong inside this function: other calls, with other kinds, are checked in their own turn.
    const after = Math.min(...r.program.body.filter((s) => s.line > it.line).map((s) => s.line));
    const d = r.diagnostics.find((x) => x.code !== 'TC120' && x.line >= it.line && x.line < after);
    if (d) { found.push({ code: 'TC604', severity: 'warning', line: u.top, message: `"${u.f.text}" can't work with ${types.map((t, i) => (t ? typeWords(t) : u.f.params[i].text)).join(' and ')}. ${d.message}`, hint: `Its inputs name no kind, so any kind can be given; line ${d.line} then stops. Give it kinds that work together, or say the kind: Receive ${u.f.params[0].text} as …`, related: [{ line: d.line, message: 'this line can\'t do that with those kinds' }] }); continue; }
    for (const v of r.info.uses) if (v.from === it && own(v.f) && open(v.f)) todo.push({ ...v, top: u.top });
  }
  return found;
}

/**
 * A method written as in Python or JavaScript (xs.count(1)) is said in Thunder words: the diagnostic gets the exact
 * place it is written (span: columns from 1, end not included) and a fix that replaces just that, from the source text
 * as written. No fix when the place is not on one line, or the value given is not one plain value.
 */
function withRewrites(diagnostics, source) {
  let lines = null;
  for (const d of diagnostics) {
    const r = d.rewrite; delete d.rewrite;
    if (!r?.span || r.span.line !== d.line) continue;
    lines ??= String(source).replace(/\r\n?/g, '\n').split('\n');
    const text = lines[d.line - 1] ?? '', { col, dot, open, end } = r.span, cut = (a, b) => text.slice(a - 1, b - 1).trim();
    const o = cut(col, dot), a = open ? cut(open + 1, end - 1) : '';
    if (!o || (r.form.includes('{a}') && (!a || hasTopComma(a)))) continue;
    // A value of more than one word or sign keeps its brackets, so the words around it read as before.
    const plain = (x) => /^(?:[A-Za-z_][\w]*|"[^"{}]*"|-?\d+(?:\.\d+)?)$/.test(x);
    const part = (x) => (plain(x) || /^\(.*\)$/.test(x) ? x : `(${x})`);
    let said = r.form.replace('{o}', part(o)).replace('{a}', part(a));
    const before = text.slice(0, col - 1), after = text.slice(end - 1);
    // Add … to … is a step of its own: replaced only when the line is just that call.
    if (r.step) { if (before.trim() || after.trim()) { d.hint = `Adding is a step of its own line: ${said}`; continue; } }
    else if (!(/^\s*(?:say|give|(?:otherwise )?when|while|set .+? to)?\s*$/i.test(before) && /^\s*:?\s*(?:#.*)?$/.test(after))) said = `(${said})`;
    d.span = { col, end };
    d.hint = `Write: ${said}`;
    d.fix = { title: `Write ${said}`, replace: { line: d.line, col, end, text: said } };
  }
}
const hasTopComma = (x) => { let depth = 0, quoted = false; for (const c of x) { if (c === '"') quoted = !quoted; else if (!quoted && '([{'.includes(c)) depth++; else if (!quoted && ')]}'.includes(c)) depth--; else if (!quoted && !depth && c === ',') return true; } return false; };

function compileProgram(source, { file = 'main.thunder', imported = [], srcModules = [], strict = false, simplify = null, files = null, claims = true } = {}) {
  const seed = seedFrom(imported);
  const program = parseCore(source, { seed });
  const { diagnostics, info, looseEnds } = checkCore(program, { imported: imported.map((r) => r.info) });
  // Needs and Promise lines: each condition must read (claims: false when the program is only read to check one).
  if (claims && !diagnostics.length && claimedFunctions(program).length) diagnostics.push(...checkInlineClaims(program, info, compileCore));
  // Use "rules.thunder" needs the project's other files (core/files.mjs gives them); one file alone can't see them.
  if (!files && program.files?.length) diagnostics.splice(0, diagnostics.length, diag('TC414', program.files[0].line, `"${program.files[0].name}" is another file, and only this one was given here.`, 'Check the file where it is saved: thunder check <file>.'));
  withRewrites(diagnostics, source);
  const ok = diagnostics.length === 0;
  if (strict && ok) looseEnds.push(...usesThatDoNotFit(source, info, (types) => {
    const again = parseCore(source, { seed });
    for (const s of again.body) if (s.k === 'func' && types.has(s.name)) s.params.forEach((p, i) => { p.type ??= types.get(s.name)[i]; });
    return checkCore(again, { imported: imported.map((r) => r.info) });
  }));
  // Only functions someone proved are still the same (simplify: (name) => yes or no). See simplify-check.mjs.
  const simplified = ok && simplify ? [...new Set([...program.body.filter((b) => b.k === 'func'), ...info.funcs])].filter((f) => !info.imported?.has(f) && simplify(f.text ?? f.name)).map((f) => ({ name: f.text ?? f.name, rewrites: simplifyFunction(f, simplify.rules, simplify.stepRules) })) : [];
  const python = ok ? toPython(program, info, { source: file, imports: srcModules }) : null;
  // A draft: holes (TC120) are its only problems. It never runs or builds, but nothing in it is wrong yet.
  const holes = diagnostics.filter((d) => d.code === 'TC120');
  const draft = holes.length > 0 && holes.length === diagnostics.length;
  return { ok, diagnostics, python, program, info, file, holes, draft, looseEnds, ...(simplify ? { simplified } : {}) };
}

export function diagnosticsText(result) {
  return result.diagnostics.map((d) => formatDiagnostic(d, result.file)).join('\n');
}
