// Where a Thunder Core project starts: the nearest thunder.toml. Its own small file so the thunder command can
// find a project (for example to word a "no such file" message) without loading the whole of Thunder Core.
import { existsSync, statSync, readFileSync } from 'node:fs';
import { join, dirname, resolve, relative, sep } from 'node:path';
import { LANGUAGE_VERSION } from './kind.mjs';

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

/** A tiny TOML subset: [sections], key = "text" | number | true | false, and # comments. */
export function parseToml(text) {
  const out = {};
  let section = out;
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/(^|\s)#.*$/, '').trim();
    if (!line) return;
    const sec = line.match(/^\[([A-Za-z0-9_.-]+)\]$/);
    if (sec) { section = out[sec[1]] ??= {}; return; }
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*=\s*(.+)$/);
    if (!kv) throw new Error(`thunder.toml, line ${i + 1}: I can't read "${raw.trim()}". Write key = "value".`);
    const v = kv[2].trim();
    section[kv[1]] = /^".*"$/.test(v) ? JSON.parse(v) : v === 'true' ? true : v === 'false' ? false : /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;
  });
  return out;
}

/**
 * The language a project is written in, from thunder.toml ([project] language = "2"). A project without it is read as
 * the current language. A newer major version is refused with what to do, never read as something else.
 */
export function projectLanguage(value, where = 'thunder.toml') {
  if (value == null || value === '') return LANGUAGE_VERSION;
  const text = String(value).trim();
  const m = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!m) throw new Error(`${where}: language = "${text}" is not a language version. Write language = "${LANGUAGE_VERSION}".`);
  const major = Number(m[1]);
  if (major > Number(LANGUAGE_VERSION)) throw new Error(`${where}: this project is written in Thunder language ${text}, and this compiler speaks language ${LANGUAGE_VERSION}. Install a newer ThunderLang: npm install -g @skillstech/thunderlang`);
  if (major < Number(LANGUAGE_VERSION)) throw new Error(`${where}: language = "${text}" is older than any version Thunder keeps. Programs written before 2.0 are read as language ${LANGUAGE_VERSION}: write language = "${LANGUAGE_VERSION}".`);
  return text;
}

/** A file in a project of another language version is never read or changed as this one: refused with what to do. */
export function checkLanguage(path) {
  const root = findProjectRoot(path);
  if (root) projectLanguage(parseToml(readFileSync(join(root, PROJECT_FILE), 'utf8')).project?.language);
}
