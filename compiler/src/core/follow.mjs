// From an answer that came out wrong back to the line it came from, in the generated code and in the Thunder file.
//
//   Transfer.thunder, line 9  ──▶  transfer.cs, line 29  // thunder:9
//                                        ▲
//   what Thunder writes now  ──compare──┘  a line that is not what Thunder writes was changed after it was made
//
// Every statement Thunder writes ends with the line it came from (`thunder:9`), in every language. A folder that was
// built before is used only when its thunder-build.json says it was made from this very source. Node only.
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { buildProject } from './project.mjs';
import { COMPILER_VERSION } from '../emit.mjs';

const TAG = /(?:\/\/|#) thunder:(\d+)\s*$/;
const CODE = /\.(?:py|ts|mjs|cs|java|go|rs)$/;
const lines = (text) => text.replaceAll('\r\n', '\n').split('\n');
/** The Thunder line a generated line says it came from, or null. */
export const thunderLineOf = (line) => { const m = TAG.exec(line ?? ''); return m ? Number(m[1]) : null; };

/** The code files under a folder (the build's own folders, such as bin and target, are left out). */
export function codeFiles(dir, under = '') {
  return readdirSync(join(dir, under), { withFileTypes: true }).flatMap((e) => { const p = under ? `${under}/${e.name}` : e.name; return e.isDirectory() ? (/^(?:bin|obj|target|node_modules|__pycache__|\..*)$/.test(e.name) ? [] : codeFiles(dir, p)) : CODE.test(e.name) ? [p] : []; });
}

/** Which lines of `a` and `b` are the same, in order: pairs of indexes. */
function matches(a, b) {
  let s = 0, ea = a.length, eb = b.length; const out = [];
  while (s < ea && s < eb && a[s] === b[s]) out.push([s, s++]);
  const tail = []; while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) tail.unshift([--ea, --eb]);
  const n = ea - s, m = eb - s; if (n * m > 4e6) return null; // (far too different to be one small change)
  const t = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = a[s + i] === b[s + j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  for (let i = 0, j = 0; i < n && j < m;) { if (a[s + i] === b[s + j]) out.push([s + i++, s + j++]); else if (t[i + 1][j] >= t[i][j + 1]) i++; else j++; }
  return [...out, ...tail];
}

/** The places where `b` is not `a`: [{ from, to, now: [line], line }] (from and to count lines of `a`, line is 1-based in `b`). */
export function changedLines(a, b) {
  const same = matches(a, b); if (!same) return null;
  const out = []; let i = 0, j = 0;
  for (const [x, y] of [...same, [a.length, b.length]]) { if (x > i || y > j) out.push({ from: i, to: x, was: a.slice(i, x), now: b.slice(j, y), line: j + 1 }); i = x + 1; j = y + 1; }
  return out;
}

/** Make the changes that turn `fresh` into `built` in `target` too (the same code with tests added). null when it can't be done. */
export function carry(fresh, built, target) {
  const edits = changedLines(fresh, built), same = matches(fresh, target); if (!edits || !same) return null;
  const at = new Map(same), out = [...target];
  for (const e of [...edits].reverse()) {
    const want = Array.from({ length: e.to - e.from }, (_, k) => at.get(e.from + k));
    const start = e.to > e.from ? want[0] : e.from ? (at.get(e.from - 1) ?? NaN) + 1 : 0;
    if (Number.isNaN(start) || want.some((x, k) => x !== start + k)) return null;
    out.splice(start, want.length, ...e.now);
  }
  return out;
}

/** The languages a folder holds built code for: { csharp: folder }. The folder is one build, or has one for each language. */
export function builtIn(folder) {
  const read = (d) => { try { return JSON.parse(readFileSync(join(d, 'thunder-build.json'), 'utf8')); } catch { return null; } };
  const dirs = [folder, ...(existsSync(folder) ? readdirSync(folder, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(folder, e.name)) : [])];
  return dirs.flatMap((dir) => { const record = read(dir); return record?.schema === 'thunder-build-v1' ? [{ dir, target: record.target, record }] : []; });
}

/** The program as it was before Test blocks were added at its end (the code made from it is the same without them). */
function withoutLastTests(text) {
  const out = []; let at = text;
  for (let m; (m = /(^|\n)Test "[^\n]*:\n(?:(?:[ \t]+[^\n]*)?(?:\n|$))*$/.exec(at));) { at = at.slice(0, m.index + m[1].length); out.push(at, at.replace(/\n$/, ''), at.trimEnd(), `${at.trimEnd()}\n`); }
  return out;
}

/**
 * Compare a folder built before with what Thunder writes for the same file now. Gives { ok: true, files: [{ file, fresh,
 * built, edits: [{ line, was, now, thunder }] }] } or { ok: false, reason } (made from another source: its line marks
 * would point at the wrong lines). With `code`, also `code`: { file: what Thunder writes } and `extra`: code files it does not.
 */
export function compareBuilt({ dir, target, record }, source, { code = false } = {}) {
  const hash = (t) => createHash('sha256').update(t).digest('hex'), text = readFileSync(source, 'utf8');
  if (record.sources?.length !== 1) return { ok: false, reason: 'It was built from a project, and this checks code built from one file.' };
  const was = [text, ...withoutLastTests(text)].find((t) => hash(t) === record.sources[0].sha256);
  if (was === undefined) return { ok: false, reason: `It was made from another version of ${record.sources[0].file}, so its line marks may be wrong. Build it again: thunder build ${record.sources[0].file} --target ${target}` };
  const tmp = mkdtempSync(join(tmpdir(), 'thunder-follow-'));
  try {
    const at = join(tmp, basename(source)), out = join(tmp, 'out'); writeFileSync(at, was);
    const b = buildProject({ root: null, single: at, includeTests: true, target, out });
    if (!b.ok) return { ok: false, reason: b.results.flatMap((r) => r.diagnostics)[0]?.message ?? 'The program does not compile.' };
    const files = [], all = {};
    for (const file of codeFiles(out)) {
      const at = join(dir, file); if (!existsSync(at)) return { ok: false, reason: `${file} is missing from ${dir}. Build it again.` };
      all[file] = readFileSync(join(out, file), 'utf8');
      const fresh = lines(all[file]), built = lines(readFileSync(at, 'utf8')), edits = changedLines(fresh, built);
      if (!edits) return { ok: false, reason: `${file} is not the code Thunder writes any more.` };
      if (edits.length && record.thunder !== COMPILER_VERSION) return { ok: false, reason: `It was made by Thunder ${record.thunder}, and this is ${COMPILER_VERSION}. Build it again with this one.` };
      const say = (l) => l.filter((x) => x.trim()).map((x) => x.replace(TAG, '').trim());
      if (edits.length) files.push({ file, fresh, built, edits: edits.map((e) => ({ line: e.line, was: say(e.was), now: say(e.now), thunder: e.was.map(thunderLineOf).find((n) => n) ?? e.now.map(thunderLineOf).find((n) => n) ?? null })) });
    }
    return { ok: true, files, ...(code ? { code: all, extra: codeFiles(dir).filter((f) => !(f in all)) } : {}) };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

/** Put the changes found by compareBuilt into a fresh build that has tests. Gives null, or why it could not be done. */
export function useBuilt(compared, outDir) {
  for (const f of compared.files) {
    const at = join(outDir, f.file), text = existsSync(at) ? carry(f.fresh, f.built, lines(readFileSync(at, 'utf8'))) : null;
    if (!text) return `${f.file} was changed in a place where Thunder has to add the tests, so it was not run.`;
    writeFileSync(at, text.join('\n'));
  }
  return null;
}

/** Where a Thunder line is in generated code: [{ file, line, text }]. */
export function generatedFrom(dir, thunderLine) {
  return codeFiles(dir).flatMap((file) => lines(readFileSync(join(dir, file), 'utf8')).flatMap((t, i) => (thunderLineOf(t) === thunderLine ? [{ file, line: i + 1, text: t.replace(TAG, '').trim() }] : [])));
}
