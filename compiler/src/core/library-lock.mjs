// The lock file of a program's packages (Go and Rust; Java's jars have their own, in java-run.mjs).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The exact versions of everything a program's packages need, kept next to the program (the build folder can be deleted):
 * put back before a build (`restoreLock`), saved after one that worked (`saveLock`). `of` names the packages asked for, so
 * several programs can share a folder. The last of `files` is the one a build folder has only once its packages are settled.
 */
const lockAt = (base, target) => join(base, `thunder-${target}.lock.json`);
const readLock = (base, target) => { try { return JSON.parse(readFileSync(lockAt(base, target), 'utf8')).packages ?? {}; } catch { return {}; } };
export function restoreLock(base, target, of, outDir, files) {
  const was = readLock(base, target)[of]; if (!was || existsSync(join(outDir, files[files.length - 1]))) return; // (its own is newer)
  mkdirSync(outDir, { recursive: true });
  for (const f of files) if (typeof was[f] === 'string') writeFileSync(join(outDir, f), was[f]);
}
export function saveLock(base, target, of, outDir, files) {
  const all = readLock(base, target), now = Object.fromEntries(files.filter((f) => existsSync(join(outDir, f))).map((f) => [f, readFileSync(join(outDir, f), 'utf8')]));
  if (JSON.stringify(all[of]) === JSON.stringify(now)) return;
  all[of] = now;
  writeFileSync(lockAt(base, target), `${JSON.stringify({ schema: 'thunder-lock-v1', packages: Object.fromEntries(Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1))) }, null, 2)}\n`);
}
