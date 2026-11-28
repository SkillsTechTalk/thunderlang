// Guards for how fast Thunder starts (scripts/speed.mjs measures it). Each guards a cost that was measured and removed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { byText } from '../src/text-order.mjs';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const all = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? all(p) : p.endsWith('.mjs') ? [p] : []; });

test('no localeCompare in the compiler: its order depends on the machine, and its first call costs ~250 ms', () => {
  const uses = all(SRC).filter((f) => !f.endsWith('text-order.mjs')).filter((f) => /\.localeCompare\(/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(uses, [], 'use byText from src/text-order.mjs');
  assert.deepEqual(['b', 'B', 'a', 'é', 'A', '10', '9'].sort(byText), ['10', '9', 'A', 'B', 'a', 'b', 'é']);
});

test('the thunder command turns on Node\'s compile cache before the CLI loads', () => {
  const entry = readFileSync(join(SRC, 'cli.mjs'), 'utf8');
  assert.match(entry, /module\.enableCompileCache\?\.\(\)/);
  assert.match(entry, /await import\('\.\/cli-main\.mjs'\)/);
  // Nothing heavy may be imported statically before the cache is on.
  assert.deepEqual([...entry.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]), ['node:module']);
  const r = spawnSync(process.execPath, [join(SRC, 'cli.mjs'), '--version'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^thunder \d+\.\d+\.\d+/);
});

test('cli-main.mjs loads each module only for the commands that use it, and its table is up to date', (t) => {
  // scripts/lazy-cli.mjs works out which modules each command can reach; --check fails if cli-main.mjs changed since.
  // It reads the code with the TypeScript parser, a dev dependency: where it is not installed (the compiler's own test
  // job installs nothing), this is skipped, and the CI workflow's own step runs the check.
  try { createRequire(import.meta.url).resolve('typescript'); } catch { t.skip('typescript is not installed here'); return; }
  const r = spawnSync(process.execPath, [join(SRC, '..', 'scripts', 'lazy-cli.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, `${r.stderr}\nRun: node compiler/scripts/lazy-cli.mjs`);
});

test('--version and a mission check load a small part of the compiler, not all of it', () => {
  // Counts the files Node loads (Thunder's own), with a module hook. Before #lazy-cli every command loaded ~190.
  const count = (...cmd) => {
    const hook = `import { registerHooks } from 'node:module'; let n = 0;
      registerHooks({ load(u, c, next) { if (u.startsWith('file:') && u.includes('/src/')) n++; return next(u, c); } });
      process.on('exit', () => process.stderr.write('\\nLOADED ' + n + '\\n'));`;
    const r = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(hook)}`, join(SRC, 'cli.mjs'), ...cmd], { encoding: 'utf8', cwd: join(SRC, '..', '..') });
    const m = /LOADED (\d+)/.exec(r.stderr);
    return m ? Number(m[1]) : null;
  };
  const all = count('nonsense-command-that-loads-everything');
  if (all == null) return; // module hooks need Node 22.15+; the table check above still runs everywhere
  const version = count('--version');
  const check = count('check', 'examples/BillingService.thunder');
  assert.ok(version < all / 4, `--version loaded ${version} of ${all} files`);
  assert.ok(check < all / 2, `check loaded ${check} of ${all} files`);
});

test('cli-main.mjs sends exactly Core\'s own commands to Thunder Core', async () => {
  const { CORE_COMMANDS } = await import('../src/core/cli.mjs');
  const m = /if \((\[[^\]]*\])\.includes\(cmd\)\) \{\n\s*const coreCode = coreMain/.exec(readFileSync(join(SRC, 'cli-main.mjs'), 'utf8'));
  assert.ok(m, 'cli-main.mjs calls coreMain behind a list of commands');
  assert.deepEqual(JSON.parse(m[1].replace(/'/g, '"')).sort(), [...CORE_COMMANDS].sort());
});
