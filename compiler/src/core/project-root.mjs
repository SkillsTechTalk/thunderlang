// Where a Thunder Core project starts: the nearest thunder.toml. Its own small file so the thunder command can
// find a project (for example to word a "no such file" message) without loading the whole of Thunder Core.
import { existsSync, statSync } from 'node:fs';
import { join, dirname, resolve, relative, sep } from 'node:path';

export const PROJECT_FILE = 'thunder.toml';

/** The nearest folder at or above `start` that holds a thunder.toml, or null. */
export function findProjectRoot(start) {
  let dir = resolve(start);
  if (existsSync(dir) && !statSync(dir).isDirectory()) dir = dirname(dir);
  for (;;) {
    if (existsSync(join(dir, PROJECT_FILE))) return dir;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/** Is this file in a project's src/ or tests/? Then it is a program, whatever its first line is. */
export function inProjectSource(path) {
  const full = resolve(path);
  const root = findProjectRoot(full);
  return !!root && ['src', 'tests'].includes(relative(root, full).split(sep)[0]) && relative(root, full).includes(sep);
}
