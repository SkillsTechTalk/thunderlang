// thunder test --all-targets --jobs N: the languages checked at the same time, each in a process of its own.
//
//   thunder test (this process)          the Thunder engine runs the tests first: its answers are the ones to compare with
//     └─ pool (one process, spawnSync)   at most N language jobs at once; the rest wait in order
//          ├─ job: python    build + run, in <dir>/python
//          ├─ job: typescript             in <dir>/typescript
//          └─ …                           one folder and one process per language, nothing shared
//
// Only the work of checking the languages overlaps. A Thunder program still runs exactly as before, one step after another:
// nothing here makes a program itself run in parallel. The report keeps the languages in their usual order, whichever
// finishes first. A program that keeps a store, reads or writes files, calls over the network, answers requests or uses a
// library is checked one language at a time instead (sharedEffects), because every language runs in the same project folder
// and could reach the same thing outside it.
import { spawn, spawnSync } from 'node:child_process';
import * as os from 'node:os';
import { rmSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(import.meta.url);
/** How long a job may take beyond the language's own time limit, for building its code (ms). */
export const BUILD_TIME = 300000;

/** The number of languages at once when --jobs is given without a number: at most 4, and no more than the computer has. */
// (os.availableParallelism is Node 18.14 and later; the package supports Node 18.)
export const defaultJobs = () => Math.max(1, Math.min(4, typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length));

/**
 * What in the program could be reached by two languages at once: [{ file, line, what }], first one of each kind per file.
 * Empty: nothing found, and the languages may run at the same time. Anything unknown counts as shared.
 */
export function sharedEffects(results, base) {
  const KIND = { __proto__: null, store: 'keeps a store', httpCall: 'calls over the network', callEndpoint: 'calls over the network', readFile: 'reads or writes files', writeTo: 'reads or writes files' };
  const found = [];
  for (const r of results) {
    const file = base ? relative(base, r.path) : r.rel, seen = new Set(), had = new Set();
    const add = (what, line) => { if (!had.has(what)) { had.add(what); found.push({ file, line: line ?? null, what }); } };
    const walk = (n) => {
      if (n === null || typeof n !== 'object' || seen.has(n)) return;
      seen.add(n);
      if (Array.isArray(n)) { for (const x of n) walk(x); return; }
      if (typeof n.k === 'string') {
        if (n.k === 'openFile') add(n.lib ? 'uses a library' : 'reads or writes files', n.line);
        else if (KIND[n.k]) add(KIND[n.k], n.line);
      }
      for (const [key, v] of Object.entries(n)) if (key !== 'type' && key !== 'ref') walk(v);
    };
    walk(r.program?.body);
    for (const m of r.info?.modules ?? []) add('uses a library', m.line);
    if ((r.info?.endpoints ?? []).length) add('answers requests', null);
  }
  return found.sort((a, b) => (a.file === b.file ? (a.line ?? 0) - (b.line ?? 0) : a.file < b.file ? -1 : 1));
}

/**
 * Run `items` with at most `limit` started and not yet finished. `start(item, i)` gives a promise. Results come back in the
 * order of `items`, not the order they finished. `stopped()` true: nothing more is started.
 */
export async function runPool(items, limit, start, stopped = () => false) {
  const out = new Array(items.length);
  let next = 0;
  const lane = async () => { while (next < items.length && !stopped()) { const i = next++; out[i] = await start(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, lane));
  return out;
}

/**
 * Check `targets` with at most `jobs` languages at once. `ctx` is what each job needs to check one language (plain data:
 * it is sent to another process). Gives { targets: [...in the order given], timing: [{ target, start, end }] } (ms).
 * Throws when the pool itself could not run; a stop by Ctrl-C ends this process with 130, as the shell expects.
 */
export function checkAtOnce(ctx, targets, jobs, { buildTime = BUILD_TIME } = {}) {
  const r = spawnSync(process.execPath, [HERE, '--pool', ctx.dir], { input: JSON.stringify({ ctx, targets, jobs, buildTime }), encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.signal === 'SIGINT' || r.status === 130) process.exit(130);
  let said = null; try { said = JSON.parse(r.stdout); } catch { /* below */ }
  if (!said?.targets) throw new Error(`the languages could not be checked at the same time: ${(r.stderr || r.error?.message || `it ended with status ${r.status}`).trim().split('\n').slice(-3).join(' ')}. Leave out --jobs to check them one at a time.`);
  return said;
}

// ---- the pool and the jobs: this file run as a script ----
const readAll = async () => { let s = ''; for await (const c of process.stdin) s += c; return JSON.parse(s); };

async function pool() {
  const { ctx, targets, jobs, buildTime } = await readAll();
  const t0 = performance.now(), running = new Set(), timing = [];
  let stopping = false;
  const killAll = (sig) => { for (const p of running) { try { process.kill(-p.pid, sig); } catch { /* already gone */ } } };
  const stop = () => {
    if (stopping) return; stopping = true;
    killAll('SIGTERM');
    const hard = setTimeout(() => killAll('SIGKILL'), 2000); hard.unref();
    const done = () => { if (running.size) return setTimeout(done, 50); try { rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* nothing to remove */ } process.exit(130); };
    done();
  };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  const job = (target) => new Promise((resolveJob) => {
    const start = performance.now() - t0;
    // A process group of its own, so a stop or a time limit ends the job and the tools it started (a compiler, a test run).
    const p = spawn(process.execPath, [HERE, '--job', ctx.dir], { stdio: ['pipe', 'pipe', 'pipe'], detached: true });
    running.add(p);
    let out = '', err = '', late = false;
    p.stdout.on('data', (c) => { out += c; }); p.stderr.on('data', (c) => { err += c; });
    const limit = setTimeout(() => { late = true; try { process.kill(-p.pid, 'SIGKILL'); } catch { /* gone */ } }, ctx.timeout + buildTime);
    p.on('close', (status) => {
      clearTimeout(limit); running.delete(p);
      timing.push({ target, start: Math.round(start), end: Math.round(performance.now() - t0) });
      if (late) return resolveJob({ target, name: ctx.names[target], command: `thunder test ${ctx.path} --target ${target}`, state: 'took too long', why: `Stopped after ${(ctx.timeout + buildTime) / 1000} seconds, building and running.` });
      try { resolveJob(JSON.parse(out)); } catch { resolveJob({ target, name: ctx.names[target], command: `thunder test ${ctx.path} --target ${target}`, state: 'stopped', why: (err.trim().split('\n').slice(-6).join('\n')) || `The check ended with status ${status} and no result.` }); }
    });
    p.stdin.end(JSON.stringify({ ctx, target }));
  });
  const report = await runPool(targets, jobs, job, () => stopping);
  if (stopping) return;
  process.stdout.write(JSON.stringify({ targets: report, timing: timing.sort((a, b) => a.start - b.start || (a.target < b.target ? -1 : 1)) }));
}

async function oneJob() {
  const { ctx, target } = await readAll();
  const { checkTarget } = await import('./everywhere.mjs');
  process.stdout.write(JSON.stringify(checkTarget(ctx, target)));
}

if (process.argv[1] === HERE) {
  const mode = process.argv[2];
  (mode === '--pool' ? pool() : mode === '--job' ? oneJob() : Promise.reject(new Error('use --pool or --job'))).catch((e) => { process.stderr.write(`${e?.stack ?? e}\n`); process.exit(1); });
}
