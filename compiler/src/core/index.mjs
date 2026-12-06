// Thunder Core: the part of Thunder a person can write and the compiler turns into a running program.
// Public API (pure; no file system): parse, check, and generate Python from Thunder Core source.
//
//   compileCore(source, { file }) -> { ok, diagnostics, python, program, info }
//
// The design and the grammar are in docs/core.md.

import { parseCore } from './parser.mjs';
import { checkCore } from './check.mjs';
import { toPython } from './target-python.mjs';
import { diag, formatDiagnostic } from './diagnostics.mjs';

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

function compileProgram(source, { file = 'main.thunder', imported = [], srcModules = [] } = {}) {
  const seed = seedFrom(imported);
  const program = parseCore(source, { seed });
  const { diagnostics, info } = checkCore(program, { imported: imported.map((r) => r.info) });
  const ok = diagnostics.length === 0;
  const python = ok ? toPython(program, info, { source: file, imports: srcModules }) : null;
  // A draft: holes (TC120) are its only problems. It never runs or builds, but nothing in it is wrong yet.
  const holes = diagnostics.filter((d) => d.code === 'TC120');
  const draft = holes.length > 0 && holes.length === diagnostics.length;
  return { ok, diagnostics, python, program, info, file, holes, draft };
}

export function diagnosticsText(result) {
  return result.diagnostics.map((d) => formatDiagnostic(d, result.file)).join('\n');
}
