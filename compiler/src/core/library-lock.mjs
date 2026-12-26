// The lock file of a program's packages (Go and Rust here; Java's jars use readLockFile and updateLockFile in java-run.mjs).
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/**
 * The exact versions of everything a program's packages need, kept next to the program (the build folder can be deleted):
 * put back before a build (`restoreLock`), saved after one that worked (`saveLock`). `of` names the packages asked for, so
 * several programs can share a folder. The lock is what counts: a build folder whose files differ is given the lock's.
 *
 * A lock that is there but cannot be read as one (cut short, edited, another schema, a folder, no permission) is never
 * taken for a new project: the run stops and says why, and the file is left exactly as it is.
 */
const lockAt = (base, target) => join(base, `thunder-${target}.lock.json`);
const SCHEMA = 'thunder-lock-v1';
const isFiles = (_, v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => typeof x === 'string');

/**
 * Read a lock file: { entries } (with `fresh: true` when there is none yet, a first install), or { damaged: why }.
 * `valid(key, value)` says whether one entry is in the form Thunder writes.
 */
export function readLockFile(path, schema, key, valid) {
  let text;
  try { text = readFileSync(path, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return { entries: {}, fresh: true };
    return { damaged: e.code === 'EISDIR' ? 'it is a folder, not a file' : `it could not be read (${e.code === 'EACCES' || e.code === 'EPERM' ? 'no permission' : e.code ?? e.message})` };
  }
  if (!text.trim()) return { damaged: 'it is empty' };
  let data; try { data = JSON.parse(text); } catch { return { damaged: 'it is not valid JSON (it may have been cut short, or edited by hand)' }; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { damaged: `it is not a lock file (Thunder writes {"schema": "${schema}", …})` };
  if (data.schema !== schema) return { damaged: typeof data.schema === 'string' ? `its schema is "${data.schema}", and this Thunder reads "${schema}"` : `it has no "schema": "${schema}"` };
  const entries = data[key];
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return { damaged: `its "${key}" is not the list of entries Thunder writes` };
  const bad = Object.entries(entries).find(([k, v]) => !valid(k, v));
  if (bad) return { damaged: `its entry "${bad[0]}" is not in the form Thunder writes` };
  return { entries };
}

/** What to say about a damaged lock: why, that it was kept, and the two ways to go on, both on purpose. */
export function damagedLockText(path, why) {
  const name = basename(path), win = process.platform === 'win32';
  return `${name} (the lock file next to your program) is damaged: ${why}. Nothing was built, and the file was left exactly as it is.\n`
    + `  If it is kept in version control, put it back:  git checkout -- "${path}"\n`
    + `  Or start a new lock on purpose: rename it (${win ? `ren "${path}" "${name}.damaged"` : `mv "${path}" "${path}.damaged"`}) and run again. The next run that works writes a new one from the packages on this computer.`;
}

/** Write a file in one step: to a temporary file beside it, then renamed over it, so a reader never sees half of one. */
function writeWhole(path, text) {
  const tmp = `${path}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  try { writeFileSync(tmp, text); renameSync(tmp, path); } finally { rmSync(tmp, { force: true }); }
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/**
 * Change a lock file under a guard (`<lock>.writing`), so programs saving at the same time each keep their entry.
 * `change(entries)` gives the new entries, or null for no change. { error } for a damaged lock (which is not touched);
 * when the guard stays taken for 10 seconds, nothing is saved ({ skipped }): the next run that works saves it.
 */
export function updateLockFile(path, schema, key, valid, change) {
  const guard = `${path}.writing`; let fd = null;
  for (let waited = 0; fd === null; waited += 20) {
    try { fd = openSync(guard, 'wx'); } catch (e) {
      if (e.code !== 'EEXIST') return { skipped: e.code };
      try { if (Date.now() - statSync(guard).mtimeMs > 30000) { rmSync(guard, { force: true }); continue; } } catch { continue; } // left by a run that was stopped
      if (waited > 10000) return { skipped: 'busy' };
      pause(20);
    }
  }
  try {
    const was = readLockFile(path, schema, key, valid);
    if (was.damaged) return { error: damagedLockText(path, was.damaged) };
    const now = change(was.entries); if (!now) return {};
    writeWhole(path, `${JSON.stringify({ schema, [key]: Object.fromEntries(Object.entries(now).sort(([a], [b]) => (a < b ? -1 : 1))) }, null, 2)}\n`);
    return { written: true };
  } finally { closeSync(fd); rmSync(guard, { force: true }); }
}

/** Put the locked files of `of` into the build folder before a build. null, or { error } when the lock is damaged. */
export function restoreLock(base, target, of, outDir, files) {
  const at = lockAt(base, target), lock = readLockFile(at, SCHEMA, 'packages', isFiles);
  if (lock.damaged) return { error: damagedLockText(at, lock.damaged) };
  const was = lock.entries[of]; if (!was) return null;
  mkdirSync(outDir, { recursive: true });
  for (const f of files) {
    if (typeof was[f] !== 'string') continue; const p = join(outDir, f);
    if (!existsSync(p) || readFileSync(p, 'utf8') !== was[f]) writeWhole(p, was[f]);
  }
  return null;
}

/** Save the build folder's files for `of` after a build that worked. A damaged lock is never written over: { error }. */
export function saveLock(base, target, of, outDir, files) {
  const now = Object.fromEntries(files.filter((f) => existsSync(join(outDir, f))).map((f) => [f, readFileSync(join(outDir, f), 'utf8')]));
  return updateLockFile(lockAt(base, target), SCHEMA, 'packages', isFiles, (all) => (JSON.stringify(all[of]) === JSON.stringify(now) ? null : { ...all, [of]: now }));
}
