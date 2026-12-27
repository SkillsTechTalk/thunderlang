#!/usr/bin/env node
// ThunderBench fair comparison: the workloads in five versions (Thunder engine, Python and Rust from Thunder,
// handwritten Python and Rust), under the frozen rules in manifest.json. One command runs it all:
//
//   node thunderbench/workloads/fair.mjs --out-dir <dir>   check the manifest, build every version, check every
//                                                          answer, time 3 sessions x 10 paired rounds at the small
//                                                          and realistic sizes, and write raw.json, report.json and
//                                                          report.txt to <dir>
//   node thunderbench/workloads/fair.mjs --check           correctness only (cheap): every version against the
//                                                          frozen expected answers; nothing is timed
//   node thunderbench/workloads/fair.mjs report <raw.json> [<raw.json> ...]
//                                                          the report again from saved raw results (several files
//                                                          from separate launches are more sessions)
//   node thunderbench/workloads/fair.mjs --freeze          after a deliberate change to manifest.json (with a new
//                                                          version): fill in missing expected answers from the
//                                                          references and store the new sha256
// Options:
//   --sizes small,realistic    size classes to time (small, realistic, large; default small,realistic)
//   --sessions 3 --pairs 10    sessions, and paired rounds in each (the rule needs >= 30 pairs over >= 3 sessions)
//   --only engine,rust-hand    only these versions      --workloads fees,groups   only these workloads
//   --split tuning|holdout     only that part of the workloads (default: both)
//   --label "<text>"           what the numbers are, shown on the report (default: "one machine, <date>")
//   --warmups 5                warm-up batches each process runs before its rounds (default from the manifest)
//   --strict                   exit 2 when a version could not run here (unavailable or unsupported)
//   --json                     the report object as JSON on stdout
//   --manifest <file>          use this manifest instead of manifest.json (it is checked the same way)
//
// Exit: 0 every answer was right (whether or not a timing rule was met: timings never change the exit code);
// 1 a wrong answer, a failed build or process, or a timeout; 2 bad options, a changed manifest, a reference that no
// longer agrees with the manifest, or (with --strict) a version that could not run.
import { readFileSync, writeFileSync, mkdtempSync, rmSync, copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir, cpus, platform, release, arch, totalmem, loadavg } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { checkManifest, manifestHash, makeReport, renderReport, rng, sameAnswer, RAW_SCHEMA, RAW_SCHEMA_VERSION } from './fair-report.mjs';
import { WORKLOADS } from './reference.mjs';
import { ADDED } from './reference-added.mjs';
import { HOLDOUT } from './reference-holdout.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const argManifest = process.argv.indexOf('--manifest');
const MANIFEST_FILE = argManifest > 0 && process.argv[argManifest + 1] ? resolve(process.argv[argManifest + 1]) : join(HERE, 'manifest.json');
const REFERENCES = { ...Object.fromEntries(Object.entries(WORKLOADS).map(([k, v]) => [k, v.expected])), ...Object.fromEntries(Object.entries({ ...ADDED, ...HOLDOUT }).map(([k, v]) => [k, v.expected])) };
const MEASURED = ['engine', 'python-generated', 'rust-generated', 'python-hand', 'rust-hand'];

const die = (msg, code = 2) => { console.error(msg); process.exit(code); };
const readManifest = () => JSON.parse(readFileSync(MANIFEST_FILE, 'utf8'));

// ── options ─────────────────────────────────────────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
if (args[0] === 'report') {
  const files = args.slice(1).filter((a, i, xs) => a !== '--json' && a !== '--manifest' && xs[i - 1] !== '--manifest');
  if (!files.length) die('fair.mjs report needs one or more raw.json files.');
  const manifest = readManifest(), m = checkManifest(manifest);
  if (!m.ok) die(`fair.mjs: ${m.problem}.`);
  let rep;
  try { rep = makeReport(manifest, files.map((f) => JSON.parse(readFileSync(f, 'utf8')))); } catch (e) { die(`fair.mjs report: ${e.message}.`); }
  console.log(args.includes('--json') ? JSON.stringify(rep, null, 2) : renderReport(rep, manifest));
  process.exit(0);
}
const FLAGS = new Set(['--check', '--json', '--strict', '--freeze']), VALUES = new Set(['--sizes', '--sessions', '--pairs', '--only', '--workloads', '--split', '--label', '--warmups', '--out-dir', '--manifest']);
for (let i = 0; i < args.length; i++) {
  if (FLAGS.has(args[i])) continue;
  if (VALUES.has(args[i]) && i + 1 < args.length) { i++; continue; }
  die(`fair.mjs does not know ${args[i]}${VALUES.has(args[i]) ? ' without a value' : ''}. See the top of thunderbench/workloads/fair.mjs.`);
}
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const list = (n, d, all) => { const v = opt(n, null); if (v === null) return d; const xs = v.split(',').map((s) => s.trim()).filter(Boolean); const bad = xs.find((x) => !all.includes(x)); if (bad) die(`${n}: "${bad}" is not one of ${all.join(', ')}.`); return xs; };
const whole = (n, d, min) => { const v = Number(opt(n, d)); if (!Number.isInteger(v) || v < min) die(`${n} needs a whole number of at least ${min}.`); return v; };

// ── the manifest ────────────────────────────────────────────────────────────────────────────────────────────────
let manifest = readManifest();
if (args.includes('--freeze')) {
  for (const w of manifest.workloads) {
    const ref = REFERENCES[w.id];
    if (!ref) die(`--freeze: no reference for the workload ${w.id}.`);
    const sizes = [...new Set([...manifest.checkSizes, ...Object.values(manifest.sizeClasses)])].sort((a, b) => a - b);
    for (const size of sizes) {
      const got = ref(manifest.generator.seed, size);
      const have = w.expected[String(size)];
      if (have && JSON.stringify(have) !== JSON.stringify(got.error ? { stops: got.error } : got)) die(`--freeze: the reference for ${w.id} at ${size} items no longer gives the frozen answer. That is a different benchmark: change the expected answer by hand, with a new version, if the change is meant.`);
      w.expected[String(size)] = got.error ? { stops: got.error } : { result: got.result };
    }
  }
  manifest.sha256 = manifestHash(manifest);
  writeFileSync(MANIFEST_FILE, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`manifest ${manifest.version} frozen: sha256 ${manifest.sha256}`);
  process.exit(0);
}
const mcheck = checkManifest(manifest);
if (!mcheck.ok) die(`fair.mjs: ${mcheck.problem}.`);

const CHECK = args.includes('--check'), STRICT = args.includes('--strict'), JSON_OUT = args.includes('--json');
const SPLIT = opt('--split', null);
if (SPLIT && !['tuning', 'holdout'].includes(SPLIT)) die('--split is tuning or holdout.');
const ALL_W = manifest.workloads.map((w) => w.id);
const WORK = list('--workloads', ALL_W, ALL_W).filter((id) => !SPLIT || manifest.workloads.find((w) => w.id === id).split === SPLIT);
const ONLY = list('--only', MEASURED, MEASURED);
const CLASSES = list('--sizes', ['small', 'realistic'], Object.keys(manifest.sizeClasses));
const SESSIONS = whole('--sessions', manifest.statistics.defaultSessions, 1), PAIRS = whole('--pairs', manifest.statistics.defaultPairsPerSession, 1);
const WARMUPS = whole('--warmups', manifest.statistics.warmups, 0);
const OUT_DIR = opt('--out-dir', null) ? resolve(opt('--out-dir')) : null;
const SEED = manifest.generator.seed;
const W = Object.fromEntries(manifest.workloads.map((w) => [w.id, w]));
const TIMED = CHECK ? [] : CLASSES.map((c) => ({ sizeClass: c, size: manifest.sizeClasses[c] }));
const CHECK_SIZES = [...new Set([...manifest.checkSizes, ...TIMED.map((t) => t.size)])].sort((a, b) => a - b);

// The references must still give the frozen answers (a changed reference is a different benchmark).
for (const id of WORK) for (const size of CHECK_SIZES) {
  const got = REFERENCES[id](SEED, size), want = W[id].expected[String(size)];
  if (!want) die(`fair.mjs: the manifest has no expected answer for ${id} at ${size} items.`);
  if (JSON.stringify(got.error ? { stops: got.error } : { result: got.result }) !== JSON.stringify(want)) die(`fair.mjs: ${W[id].reference} no longer gives the answer frozen in the manifest for ${size} items (${JSON.stringify(want)}).`);
}

// ── the machine and the tools ───────────────────────────────────────────────────────────────────────────────────
const sh = (cmd, a, o = {}) => spawnSync(cmd, a, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...o });
const firstLine = (r) => (r.error || r.status !== 0 ? null : `${r.stdout}${r.stderr}`.trim().split('\n')[0]);
const { findPython } = await import('../../compiler/src/core/project.mjs');
const PY = findPython();
const rustc = firstLine(sh('rustc', ['--version'])), cargo = firstLine(sh('cargo', ['--version']));
const TIME = platform() === 'darwin' && existsSync('/usr/bin/time') ? ['/usr/bin/time', '-l'] : existsSync('/usr/bin/time') && sh('/usr/bin/time', ['-v', 'true']).status === 0 ? ['/usr/bin/time', '-v'] : null;
const CLI = join(ROOT, 'compiler', 'src', 'cli.mjs');
const date = new Date().toISOString();
const environment = {
  date,
  os: platform() === 'darwin' ? `macOS ${firstLine(sh('sw_vers', ['-productVersion'])) ?? release()}` : `${platform()} ${release()}`,
  arch: arch(), cpu: cpus()[0]?.model ?? null, cores: cpus().length, memoryGB: Math.round(totalmem() / 2 ** 30),
  node: process.versions.node, python: PY.version ?? null, rustc, cargo, rustflags: process.env.RUSTFLAGS ?? null,
  compiler: firstLine(sh(process.execPath, [CLI, '--version'])),
  revision: firstLine(sh('git', ['rev-parse', 'HEAD'], { cwd: ROOT })),
  changed: !!sh('git', ['status', '--porcelain', '--', 'compiler/src', 'thunderbench'], { cwd: ROOT }).stdout?.trim(),
  memoryTool: TIME ? TIME.join(' ') : null,
  loadAtStart: loadavg().map((x) => Math.round(x * 100) / 100),
};

const raw = {
  schema: RAW_SCHEMA, schemaVersion: RAW_SCHEMA_VERSION,
  manifest: { version: manifest.version, sha256: manifest.sha256 },
  label: opt('--label', `one machine, ${date.slice(0, 10)}`),
  date, mode: CHECK ? 'check' : 'full', environment,
  settings: { workloads: WORK, versions: ONLY, checkSizes: CHECK_SIZES, timed: TIMED, sessions: SESSIONS, pairsPerSession: PAIRS, warmups: WARMUPS, seed: SEED },
  versions: {}, correctness: [], sessions: [],
};

// ── building each version, once per program ─────────────────────────────────────────────────────────────────────
const BUILD = mkdtempSync(join(tmpdir(), 'thunderbench-fair-'));
const programs = [...new Set(WORK.map((id) => W[id].program))];
const runners = {}; // `${version} ${program}` -> (workload, size, warmups) => [exe, args]
const timed = (f) => { const t0 = performance.now(); const r = f(); return [r, Math.round(performance.now() - t0)]; };
const tail = (r, n = 3) => `${r.stdout ?? ''}${r.stderr ?? ''}`.trim().split('\n').slice(-n).join(' ');
const cargoBuild = (manifestPath, target) => sh('cargo', ['build', '--release', '--offline', '--quiet', '-j', '2', '--manifest-path', manifestPath, '--target-dir', target], { timeout: manifest.budgets.buildMs });

function build(id, program) {
  const wl = manifest.workloads.find((w) => w.program === program);
  const mod = wl.module, inProgram = manifest.workloads.filter((w) => w.program === program);
  if (id.startsWith('python') && PY.error) return { status: 'unavailable', reason: PY.error };
  if (id.startsWith('rust') && (!rustc || !cargo)) return { status: 'unavailable', reason: 'Rust (rustc and cargo) is not installed here' };
  const gen = (target) => {
    const dir = join(BUILD, id, mod);
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(HERE, program), join(dir, program));
    const [r, ms] = timed(() => sh(process.execPath, [CLI, 'build', '--core', ...(target ? ['--target', target] : []), program], { cwd: dir, env: { ...process.env, NO_COLOR: '1' }, timeout: manifest.budgets.buildMs }));
    if (r.status !== 0) {
      // A refusal names a Thunder diagnostic code; anything else is a failure of the compiler itself.
      const out = `${r.stdout}${r.stderr}`;
      return { fail: /\[TC\d+\]/.test(out) ? { status: 'unsupported', reason: `thunder build${target ? ` --target ${target}` : ''} refused it: ${tail(r)}` } : { status: 'failed', reason: `thunder build failed: ${tail(r)}` } };
    }
    return { dir, ms };
  };
  if (id === 'engine') {
    runners[`${id} ${program}`] = (w, size, warm) => [process.execPath, [join(HERE, 'harness', 'fair_engine.mjs'), join(HERE, program), W[w].make, W[w].work, SEED, size, warm]];
    return { status: 'ready', build: { note: 'no build step: the engine compiles the program when each process starts' } };
  }
  if (id === 'python-hand') {
    runners[`${id} ${program}`] = (w, size, warm) => [PY.cmd, [join(HERE, 'harness', 'fair_python.py'), join(HERE, 'hand'), W[w].hand.python.replace(/^hand\/|\.py$/g, ''), W[w].make, W[w].work, SEED, size, warm]];
    return { status: 'ready', build: { note: 'no build step' } };
  }
  if (id === 'python-generated') {
    const g = gen(null); if (g.fail) return g.fail;
    runners[`${id} ${program}`] = (w, size, warm) => [PY.cmd, [join(HERE, 'harness', 'fair_python.py'), join(g.dir, 'generated', 'python'), mod, W[w].make, W[w].work, SEED, size, warm]];
    return { status: 'ready', build: { thunderMs: g.ms } };
  }
  if (id === 'rust-hand') {
    const src = join(HERE, wl.hand.rust), dir = join(BUILD, id, mod);
    mkdirSync(dir, { recursive: true });
    for (const f of ['Cargo.toml', 'main.rs', 'serve.rs']) copyFileSync(join(src, f), join(dir, f));
    const [r, ms] = timed(() => cargoBuild(join(dir, 'Cargo.toml'), join(dir, 'target')));
    if (r.status !== 0) return { status: 'failed', reason: `cargo build failed: ${tail(r, 5)}` };
    runners[`${id} ${program}`] = (w, size, warm) => [join(dir, 'target', 'release', 'program'), ['--serve', w, SEED, size, warm]];
    return { status: 'ready', build: { cargoMs: ms } };
  }
  if (id === 'rust-generated') {
    const g = gen('rust'); if (g.fail) return g.fail;
    const out = join(g.dir, 'generated', 'rust'), m = `m_${mod}`;
    // The harness takes the place of the generated main.rs; the generated module and runtime are used as they are.
    const table = inProgram.map((w) => `            "${w.id}" => (${m}::${w.make}, ${m}::${w.work}),`).join('\n');
    writeFileSync(join(out, 'main.rs'), readFileSync(join(HERE, 'harness', 'fair_generated_main.rs'), 'utf8').replaceAll('__MODULE__', m).replace('__TABLE__', table));
    const [r, ms] = timed(() => cargoBuild(join(out, 'Cargo.toml'), join(g.dir, 'target')));
    if (r.status !== 0) return { status: 'failed', reason: `cargo build failed: ${tail(r, 5)}` };
    runners[`${id} ${program}`] = (w, size, warm) => [join(g.dir, 'target', 'release', 'program'), ['--serve', w, SEED, size, warm]];
    return { status: 'ready', build: { thunderMs: g.ms, cargoMs: ms } };
  }
  return { status: 'unavailable', reason: 'unknown version' };
}

// ── a worker: one process that serves batches ───────────────────────────────────────────────────────────────────
function startWorker([exe, a]) {
  const argv = a.map(String);
  const child = TIME ? spawn(TIME[0], [TIME[1], exe, ...argv], { stdio: ['pipe', 'pipe', 'pipe'], detached: true }) : spawn(exe, argv, { stdio: ['pipe', 'pipe', 'pipe'], detached: true });
  let stderr = '', waiting = null, timedOut = false, closed = false;
  const lines = [];
  child.stderr.on('data', (d) => { stderr += d; });
  child.stdin.on('error', () => {});
  createInterface({ input: child.stdout }).on('line', (line) => { if (waiting) { const w = waiting; waiting = null; w.resolve(line); } else lines.push(line); });
  const exited = new Promise((res) => child.on('close', (code) => { closed = true; if (waiting) { const w = waiting; waiting = null; w.resolve(null); } res(code); }));
  const kill = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } };
  const next = (ms) => (lines.length ? Promise.resolve(lines.shift()) : closed ? Promise.resolve(null) : new Promise((resolve) => {
    const t = setTimeout(() => { timedOut = true; waiting = null; kill(); resolve(null); }, ms);
    waiting = { resolve: (v) => { clearTimeout(t); resolve(v); } };
  }));
  const parse = (line) => { try { return JSON.parse(line); } catch { return null; } };
  const finish = async () => {
    const code = await exited;
    let err = stderr, rss = null;
    if (TIME) {
      const mac = /^\s*(\d+)\s+maximum resident set size/m.exec(err), gnu = /Maximum resident set size \(kbytes\): (\d+)/.exec(err);
      rss = mac ? Number(mac[1]) : gnu ? Number(gnu[1]) * 1024 : null;
      const cut = err.search(TIME[1] === '-l' ? /^\s*[\d.]+ real\s/m : /^\s*Command (being timed|exited)/m);
      if (cut >= 0) err = err.slice(0, cut);
    }
    // GNU time reports the program's own exit status in its text; macOS time exits with it.
    return { code, timedOut, rss, error: err.trim().split('\n').pop() || null };
  };
  return {
    ready: async () => parse(await next(manifest.budgets.readyMs)),
    run: async () => { if (closed) return null; child.stdin.write('run\n'); return parse(await next(manifest.budgets.batchMs)); },
    end: async () => { try { child.stdin.end('end\n'); } catch { /* closed */ } return finish(); },
  };
}

/** One batch in a new process: the answer, or the stop (exit 1) with its message. */
async function once(cmd) {
  const wk = startWorker(cmd);
  const ready = await wk.ready();
  const got = ready ? await wk.run() : null;
  const end = await wk.end();
  if (end.timedOut) return { stops: 'timed out', status: 'timeout' };
  if (got && 'result' in got && end.code === 0) return { result: got.result };
  return { stops: end.error ?? `exit ${end.code}`, status: end.code };
}

const shuffle = (xs, rand) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const say = (s) => { if (!JSON_OUT) process.stderr.write(`${s}\n`); };

// ── run ─────────────────────────────────────────────────────────────────────────────────────────────────────────
let exit = 0;
try {
  for (const id of ONLY) {
    raw.versions[id] = { programs: {} };
    for (const p of programs) { say(`building ${id} for ${p}`); const b = build(id, p); raw.versions[id].programs[p] = b; }
  }
  const ready = (id, w) => raw.versions[id].programs[W[w].program].status === 'ready';
  const wrong = new Set();

  // 1. Correctness: one batch in a new process at every check size, against the frozen answer.
  for (const w of WORK) for (const size of CHECK_SIZES) for (const id of ONLY) {
    if (!ready(id, w)) continue;
    const got = await once(runners[`${id} ${W[w].program}`](w, size, 0));
    const ok = sameAnswer(W[w].expected[String(size)], got);
    if (!ok) wrong.add(`${id} ${w}`);
    raw.correctness.push({ version: id, workload: w, size, got, ok });
  }
  say(`correctness: ${raw.correctness.filter((c) => c.ok).length} of ${raw.correctness.length} right`);

  // 2. Sessions of paired rounds. Each session starts every process again.
  for (let s = 1; s <= SESSIONS && TIMED.length; s++) {
    const session = { session: s, startedAt: new Date().toISOString(), cases: [] };
    raw.sessions.push(session);
    let caseNo = 0;
    for (const w of WORK) for (const { size, sizeClass } of TIMED) {
      caseNo++;
      const c = { workload: w, size, sizeClass, workers: {}, rounds: [] };
      session.cases.push(c);
      const ids = ONLY.filter((id) => ready(id, w) && !wrong.has(`${id} ${w}`));
      const live = {};
      // Start one at a time, so no start-up overlaps another process's batches.
      for (const id of ids) {
        const wk = startWorker(runners[`${id} ${W[w].program}`](w, size, WARMUPS));
        const r = await wk.ready();
        if (r?.ready) { live[id] = wk; c.workers[id] = { status: 'ok', makeNs: r.make_ns }; continue; }
        const end = await wk.end();
        c.workers[id] = { status: end.timedOut ? 'timeout' : 'failed', reason: end.timedOut ? `not ready within ${manifest.budgets.readyMs} ms` : end.error ?? `exit ${end.code}`, peakRssBytes: end.rss };
      }
      const rand = rng(manifest.statistics.orderSeed + s * 1000 + caseNo);
      for (let k = 0; k < PAIRS; k++) {
        const order = shuffle(Object.keys(live), rand), round = { order, ns: {}, results: {} };
        for (const id of order) {
          const got = await live[id].run();
          if (got && typeof got.ns === 'number') { round.ns[id] = got.ns; round.results[id] = got.result; continue; }
          const end = await live[id].end(); delete live[id];
          c.workers[id] = { ...c.workers[id], status: end.timedOut ? 'timeout' : 'failed', reason: end.timedOut ? `a batch took longer than ${manifest.budgets.batchMs} ms` : end.error ?? `exit ${end.code}`, peakRssBytes: end.rss };
        }
        c.rounds.push(round);
      }
      for (const [id, wk] of Object.entries(live)) {
        const end = await wk.end();
        c.workers[id].peakRssBytes = end.rss;
        if (end.code !== 0) Object.assign(c.workers[id], { status: 'failed', reason: end.error ?? `exit ${end.code}` });
      }
      say(`session ${s}: ${w} at ${size} items, ${c.rounds.length} rounds`);
    }
  }
  environment.loadAtEnd = loadavg().map((x) => Math.round(x * 100) / 100);
} finally {
  rmSync(BUILD, { recursive: true, force: true });
}

// ── report ──────────────────────────────────────────────────────────────────────────────────────────────────────
const rep = makeReport(manifest, raw);
const text = renderReport(rep, manifest);
const lines = ['Correctness (one batch in a new process, against the answers frozen in the manifest):'];
for (const c of raw.correctness) if (!c.ok) lines.push(`  WRONG  ${c.version}, ${c.workload}, ${c.size} items: expected ${JSON.stringify(W[c.workload].expected[String(c.size)])}, got ${JSON.stringify(c.got)}`);
lines.push(`  ${raw.correctness.filter((c) => c.ok).length} of ${raw.correctness.length} answers right (${WORK.length} workloads at ${CHECK_SIZES.join(', ')} items).`);
for (const [id, v] of Object.entries(raw.versions)) for (const [p, b] of Object.entries(v.programs)) if (b.status !== 'ready') lines.push(`  ${b.status.toUpperCase()}  ${id} for ${p}: ${b.reason}`);
const full = `${text}\n\n${lines.join('\n')}`;
if (OUT_DIR) {
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, 'raw.json'), `${JSON.stringify(raw, null, 2)}\n`);
  writeFileSync(join(OUT_DIR, 'report.json'), `${JSON.stringify(rep, null, 2)}\n`);
  writeFileSync(join(OUT_DIR, 'report.txt'), `${full}\n`);
}
const builds = Object.values(raw.versions).flatMap((v) => Object.values(v.programs));
if (raw.correctness.some((c) => !c.ok) || builds.some((b) => b.status === 'failed') || raw.sessions.some((s) => s.cases.some((c) => Object.values(c.workers).some((w) => w.status !== 'ok')))) exit = 1;
else if (STRICT && builds.some((b) => b.status !== 'ready')) exit = 2;
if (JSON_OUT) { process.stdout.write(`${JSON.stringify({ report: rep, raw }, null, 2)}\n`, () => process.exit(exit)); await new Promise(() => {}); }
console.log(full);
if (OUT_DIR) console.log(`\nSaved raw.json, report.json and report.txt in ${OUT_DIR}`);
process.exit(exit);
