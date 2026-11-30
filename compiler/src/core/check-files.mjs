// The problems in many Thunder Core programs at once, for `thunder check <folder>`: a program in a project (a folder
// with thunder.toml) is checked with its project, as thunder check does there; any other file is checked on its own.
import { resolve } from 'node:path';
import { buildProject } from './project.mjs';
import { findProjectRoot } from './project-root.mjs';

/** { path -> diagnostics } for each of `paths` (absolute or relative to the current folder). Nothing is written. */
export function checkPrograms(paths) {
  const out = new Map();
  const projects = new Map(); // project root -> { path -> diagnostics }, or the problem with the project itself
  const of = (build) => new Map(build.results.map((r) => [resolve(r.path), r.diagnostics ?? []]));
  const attempt = (fn) => { try { return fn(); } catch (e) { return { problem: [{ severity: 'error', code: 'project', line: null, message: e.message }] }; } };
  for (const path of paths) {
    const full = resolve(path);
    const root = findProjectRoot(full);
    if (root && !projects.has(root)) projects.set(root, attempt(() => of(buildProject({ root, includeTests: true, write: false }))));
    const project = root ? projects.get(root) : null;
    const found = project?.problem ?? project?.get(full);
    if (found) { out.set(path, found); continue; }
    const single = attempt(() => of(buildProject({ root, single: full, write: false })));
    out.set(path, single.problem ?? single.get(full) ?? []);
  }
  return out;
}
