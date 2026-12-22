// Files of a project that use each other: Use "rules.thunder" (the path is from the file that says it).
//
// A file sees the records, functions, and kept values of the files it uses, and of the files those use. Its own main
// part and tests are its own: using a file never runs it. The files are compiled in the order they need each other.
import { compileCore } from './index.mjs';
import { diag } from './diagnostics.mjs';

const USE = /^use[ \t]+"([^"\n]+\.thunder)"[ \t]*(?:#.*)?$/gim;

/** The files a source uses: [{ name, line }], as written. */
export function filesUsed(source) {
  if (!/\.thunder"/i.test(source)) return [];
  return [...source.matchAll(USE)].map((m) => ({ name: m[1], line: source.slice(0, m.index).split('\n').length }));
}

/** The path `name` means, said in the file at `from` ("/"-separated), or null when it leaves the top folder. */
export function besides(from, name) {
  if (/^[/~]|^[a-z]:|\\/i.test(name)) return null;
  const top = from.startsWith('/'), parts = from.split('/').slice(0, -1);
  for (const p of name.split('/')) {
    if (p === '..') { if (!parts.length || parts.at(-1) === '') return null; parts.pop(); } else if (p && p !== '.') parts.push(p);
  }
  return `${top && parts[0] !== '' ? '/' : ''}${parts.join('/')}`;
}

/**
 * Compile files that may use each other. `files`: [{ path, source, module?, ... }] with "/" in each path; `options`:
 * (file) => compileCore's options. Gives a result for each file, a used file before the files that use it, each with
 * the file's own properties and `uses`: the results it sees, in order. Files that use nothing keep their order.
 */
export function compileFiles(files, options = () => ({})) {
  const byPath = new Map(files.map((f) => [f.path, f])), done = new Map(), out = [];
  const compile = (f, via) => {
    if (done.has(f.path)) return done.get(f.path);
    const uses = [], problems = [];
    for (const u of filesUsed(f.source)) {
      const path = besides(f.path, u.name), other = path && byPath.get(path);
      if (!other) { problems.push(diag('TC414', u.line, `I can't find "${u.name}" from here.`, 'The path is from this file: Use "rules.thunder" is a file next to it, and Use "shared/rules.thunder" is in a folder next to it.')); continue; }
      if (other === f || via.includes(other.path)) { problems.push(diag('TC414', u.line, other === f ? 'A file can\'t use itself.' : `"${u.name}" uses this file already, so each would need the other one first.`, other === f ? undefined : 'Move what both need into a third file, and use that one in both.')); continue; }
      const r = compile(other, [...via, f.path]);
      if (!r.ok) problems.push(diag('TC414', u.line, `"${u.name}" has problems, so what it gives can't be used yet.`, 'Fix that file first.'));
      for (const x of [...r.uses, r]) if (!uses.includes(x)) uses.push(x);
    }
    const twice = sameName(uses);
    if (twice) problems.push(diag('TC414', filesUsed(f.source)[0].line, `"${twice.text}" is in two of the files this one uses (${twice.files.join(' and ')}), so it could mean either.`, 'Give one of them another name.'));
    const r = { ...compileCore(f.source, { ...options(f), imported: uses, srcModules: uses.map((x) => x.module), files: 'given' }), ...f, uses };
    // What a missing file would have given is unknown here, so those problems would only repeat this one.
    if (problems.length) { r.ok = false; r.python = null; r.diagnostics = problems; }
    done.set(f.path, r); out.push(r);
    return r;
  };
  for (const f of files) compile(f, []);
  return out;
}

function sameName(uses) {
  const seen = new Map();
  for (const r of uses) for (const s of [...r.info.records, ...r.info.funcs, ...r.info.consts]) {
    if (r.info.imported?.has(s) || s.nested) continue;
    const was = seen.get(s.name);
    if (was && was !== r) return { text: s.text ?? s.name, files: [was.path, r.path].map((p) => p.split('/').pop()) };
    seen.set(s.name, r);
  }
  return null;
}

/** A program's own files: the entry and what it uses, in order. */
export const programOf = (entry) => [...(entry.uses ?? []), entry];
