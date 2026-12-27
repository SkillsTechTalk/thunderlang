#!/usr/bin/env node
// ThunderBench workloads: how long real batches of work take, and how much memory they use, in five versions of the
// same three programs. Separate from the command timings in thunderbench/run.mjs (which stay as they are).
//
//   node thunderbench/workloads/run.mjs --check          correctness only, small sizes (the CI run): every version
//                                                        that can run here must give the expected answer
//   node thunderbench/workloads/run.mjs                  the full run: correctness first, then build time, cold
//                                                        start, and warm batches (30 measured samples each)
//   --json                     the result object as JSON on stdout (the table is made from the same object)
//   --out <file.json>          also write the result object to a file
//   --strict                   exit 2 when a version could not run here (a missing toolchain); without it a missing
//                              version is shown as "not run" and does not change the exit code
//   --only engine,rust-hand    only these versions (engine, python-hand, python-generated, rust-hand, rust-generated)
//   --workloads refunds,orders only these workloads (refunds, invoices, orders)
//   --sizes 1000,10000         batch sizes for the warm run (default 1000,10000,100000)
//   --samples 30 --warmups 5   measured and unmeasured batches per process (a p95 is given only with 30 or more)
//   --cold 10                  how many new processes to start for the cold-start time
//   --seed 7                   the seed the inputs are made from
//   --program <file.thunder>   use this Thunder program instead of workloads.thunder (for the engine and the two
//                              generated versions; the expected answers stay the same)
//   --compiler <cli.mjs>       compile with this Thunder compiler instead of the one in this checkout
//   --keep                     keep the build folder (its path is in the result)
//
// Exit: 0 every version that ran gave the expected answer; 1 a version gave a different answer, or stopped where it
// should not, or a build failed; 2 (--strict only) a version could not run here. Timings never change the exit code.
//
// The expected answers come from reference.mjs, which does not use the compiler. A version whose answer differs is
// reported and never timed. Nothing is compared with an earlier run: every number is from this run.

import { readFileSync, writeFileSync, mkdtempSync, rmSync, copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve, basename } from 'node:path';
import { tmpdir, cpus, platform, release, arch, totalmem, loadavg } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WORKLOADS } from './reference.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const VERSIONS = ['engine', 'python-hand', 'python-generated', 'rust-hand', 'rust-generated'];
const LABELS = { engine: 'Thunder engine', 'python-hand': 'Python (by hand)', 'python-generated': 'Python (from Thunder)', 'rust-hand': 'Rust (by hand)', 'rust-generated': 'Rust (from Thunder)' };

// ── options ─────────────────────────────────────────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const FLAGS = new Set(['--check', '--json', '--strict', '--keep']), VALUES = new Set(['--out', '--only', '--workloads', '--sizes', '--samples', '--warmups', '--cold', '--seed', '--program', '--compiler']);
for (let i = 0; i < args.length; i++) {
  if (FLAGS.has(args[i])) continue;
  if (VALUES.has(args[i]) && i + 1 < args.length) { i++; continue; }
  console.error(`thunderbench workloads does not know ${args[i]}${VALUES.has(args[i]) ? ' without a value' : ''}. See the top of thunderbench/workloads/run.mjs.`);
  process.exit(2);
}
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const list = (n, d, all) => { const v = opt(n, null); if (v === null) return d; const xs = v.split(',').map((s) => s.trim()).filter(Boolean); const bad = all && xs.find((x) => !all.includes(x)); if (bad) { console.error(`${n}: "${bad}" is not one of ${all.join(', ')}.`); process.exit(2); } return xs; };
const whole = (n, d, min = 0) => { const v = Number(opt(n, d)); if (!Number.isInteger(v) || v < min) { console.error(`${n} needs a whole number of at least ${min}.`); process.exit(2); } return v; };
const CHECK = args.includes('--check'), JSON_OUT = args.includes('--json'), STRICT = args.includes('--strict'), KEEP = args.includes('--keep');
const ONLY = list('--only', VERSIONS, VERSIONS), WORK = list('--workloads', Object.keys(WORKLOADS), Object.keys(WORKLOADS));
const SIZES = list('--sizes', CHECK ? [] : ['1000', '10000', '100000']).map((s) => { const n = Number(s); if (!Number.isInteger(n) || n < 0) { console.error(`--sizes: "${s}" is not a whole number.`); process.exit(2); } return n; });
const SAMPLES = whole('--samples', 30, 1), WARMUPS = whole('--warmups', 5), COLD = whole('--cold', CHECK ? 0 : 10), SEED = whole('--seed', 7);
const PROGRAM = resolve(opt('--program', join(HERE, 'workloads.thunder')));
const CLI = resolve(opt('--compiler', join(ROOT, 'compiler', 'src', 'cli.mjs')));
// Correctness is checked at these sizes in every run (0 checks that "the largest of no orders" stops), then at each
// warm size before it is timed.
const CHECK_SIZES = [...new Set([0, 1, 100, 1000, 10000, ...SIZES])].sort((a, b) => a - b);
const COLD_SIZE = 100;

// ── the machine and the tools ───────────────────────────────────────────────────────────────────────────────────
const sh = (cmd, a, o = {}) => spawnSync(cmd, a, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...o });
const firstLine = (r) => (r.error || r.status !== 0 ? null : `${r.stdout}${r.stderr}`.trim().split('\n')[0]);
const { findPython } = await import('../../compiler/src/core/project.mjs');
const PY = findPython();
const rustc = firstLine(sh('rustc', ['--version'])), cargo = firstLine(sh('cargo', ['--version']));
const TIME = platform() === 'darwin' && existsSync('/usr/bin/time') ? ['/usr/bin/time', '-l'] : existsSync('/usr/bin/time') && sh('/usr/bin/time', ['-v', 'true']).status === 0 ? ['/usr/bin/time', '-v'] : null;
const osName = platform() === 'darwin' ? `macOS ${firstLine(sh('sw_vers', ['-productVersion'])) ?? release()}` : `${platform()} ${release()}`;
const git = (a) => firstLine(sh('git', a, { cwd: ROOT }));

const result = {
  schema: 'thunderbench-workloads-v1',
  date: new Date().toISOString(),
  mode: CHECK ? 'check' : 'full',
  revision: git(['rev-parse', 'HEAD']),
  changed: !!sh('git', ['status', '--porcelain', '--', 'compiler/src', 'thunderbench'], { cwd: ROOT }).stdout?.trim(),
  compiler: { cli: CLI === join(ROOT, 'compiler', 'src', 'cli.mjs') ? 'this checkout' : CLI, version: firstLine(sh(process.execPath, [CLI, '--version'])) },
  program: PROGRAM === join(HERE, 'workloads.thunder') ? 'thunderbench/workloads/workloads.thunder' : PROGRAM,
  environment: {
    os: osName, arch: arch(), cpu: cpus()[0]?.model ?? null, cores: cpus().length, memoryGB: Math.round(totalmem() / 2 ** 30),
    node: process.versions.node, python: PY.version ?? null, rustc, cargo,
    rustBuild: 'cargo build --release, Cargo\'s default release profile for both Rust versions (neither Cargo.toml has a [profile.release])',
    rustflags: process.env.RUSTFLAGS ?? null, cargoJobs: 2,
    loadAtStart: loadavg().map((x) => Math.round(x * 100) / 100),
    memoryTool: TIME ? TIME.join(' ') : null,
    note: 'Timings are from one machine at one moment. Other programs running at the same time change them; the load averages show how busy the machine was. Compare numbers only within one run.',
  },
  settings: { seed: SEED, checkSizes: CHECK_SIZES, sizes: SIZES, samples: SAMPLES, warmups: WARMUPS, cold: COLD, coldSize: COLD_SIZE },
  workloads: Object.fromEntries(WORK.map((w) => [w, WORKLOADS[w].about])),
  versions: {},
  correctness: [],
  cold: [],
  warm: [],
};

// ── building each version ───────────────────────────────────────────────────────────────────────────────────────
const BUILD = mkdtempSync(join(tmpdir(), 'thunderbench-workloads-'));
const timed = (f) => { const t0 = performance.now(); const r = f(); return [r, Math.round(performance.now() - t0)]; };
const cargoBuild = (manifest, target) => sh('cargo', ['build', '--release', '--offline', '--quiet', '-j', '2', '--manifest-path', manifest, '--target-dir', target]);

function prepare(id) {
  const v = { label: LABELS[id], ran: false };
  result.versions[id] = v;
  const needPy = id.startsWith('python') && PY.error, needRust = id.startsWith('rust') && (!rustc || !cargo);
  if (needPy) { v.reason = PY.error; return null; }
  if (needRust) { v.reason = 'Rust (rustc and cargo) is not installed here'; return null; }
  const gen = (target) => {
    const dir = join(BUILD, id);
    mkdirSync(dir, { recursive: true });
    copyFileSync(PROGRAM, join(dir, 'workloads.thunder'));
    const [r, ms] = timed(() => sh(process.execPath, [CLI, 'build', '--core', ...(target ? ['--target', target] : []), 'workloads.thunder'], { cwd: dir, env: { ...process.env, NO_COLOR: '1' } }));
    if (r.status !== 0) { v.reason = `thunder build failed: ${`${r.stdout}${r.stderr}`.trim().split('\n').slice(-3).join(' ')}`; v.failed = true; return null; }
    return [dir, ms];
  };
  if (id === 'engine') {
    v.build = { note: 'no build step: the engine compiles the program when it starts (part of the cold start)' };
    v.ran = true;
    return (w, size, warm, n) => [process.execPath, [join(HERE, 'harness', 'engine.mjs'), PROGRAM, w, SEED, size, warm, n]];
  }
  if (id === 'python-hand') {
    v.build = { note: 'no build step' };
    v.ran = true;
    return (w, size, warm, n) => [PY.cmd, [join(HERE, 'harness', 'python.py'), join(HERE, 'hand'), w, SEED, size, warm, n]];
  }
  if (id === 'python-generated') {
    const g = gen(null); if (!g) return null;
    v.build = { thunderMs: g[1], note: 'thunder build (Thunder to Python); Python itself has no build step' };
    v.ran = true;
    return (w, size, warm, n) => [PY.cmd, [join(HERE, 'harness', 'python.py'), join(g[0], 'generated', 'python'), w, SEED, size, warm, n]];
  }
  if (id === 'rust-hand') {
    const dir = join(BUILD, id);
    mkdirSync(dir, { recursive: true });
    for (const f of ['Cargo.toml', 'main.rs', 'serve.rs']) copyFileSync(join(HERE, 'hand', 'rust', f), join(dir, f));
    const [r, ms] = timed(() => cargoBuild(join(dir, 'Cargo.toml'), join(dir, 'target')));
    if (r.status !== 0) { v.reason = `cargo build failed: ${r.stderr.trim().split('\n').slice(0, 5).join(' ')}`; v.failed = true; return null; }
    v.build = { compileMs: ms, note: 'cargo build --release from a clean target folder' };
    v.ran = true;
    return (w, size, warm, n) => [join(dir, 'target', 'release', 'program'), [w, SEED, size, warm, n]];
  }
  if (id === 'rust-generated') {
    const g = gen('rust'); if (!g) return null;
    const out = join(g[0], 'generated', 'rust');
    // The harness takes the place of the generated main.rs; the generated module and runtime are used as they are.
    copyFileSync(join(HERE, 'harness', 'generated_main.rs'), join(out, 'main.rs'));
    const [r, ms] = timed(() => cargoBuild(join(out, 'Cargo.toml'), join(g[0], 'target')));
    if (r.status !== 0) { v.reason = `cargo build failed: ${r.stderr.trim().split('\n').slice(0, 5).join(' ')}`; v.failed = true; return null; }
    v.build = { thunderMs: g[1], compileMs: ms, note: 'thunder build --target rust, then cargo build --release from a clean target folder (the runtime crate included)' };
    v.ran = true;
    return (w, size, warm, n) => [join(g[0], 'target', 'release', 'program'), [w, SEED, size, warm, n]];
  }
  return null;
}

/** Run one harness process: its JSON line, its wall time, its peak resident memory (bytes), or its error. */
function runOnce(cmd, timeout = 30 * 60 * 1000) {
  const [exe, a] = cmd, argv = a.map(String);
  const t0 = performance.now();
  const r = TIME ? sh(TIME[0], [TIME[1], exe, ...argv], { timeout }) : sh(exe, argv, { timeout });
  const wallMs = performance.now() - t0;
  let err = r.stderr ?? '', rss = null;
  if (TIME) {
    const mac = /^\s*(\d+)\s+maximum resident set size/m.exec(err), gnu = /Maximum resident set size \(kbytes\): (\d+)/.exec(err);
    rss = mac ? Number(mac[1]) : gnu ? Number(gnu[1]) * 1024 : null;
    // What time adds to stderr is not the program's: keep only the lines before it.
    const cut = err.search(TIME[1] === '-l' ? /^\s*[\d.]+ real\s/m : /^\s*Command (being timed|exited)/m);
    if (cut >= 0) err = err.slice(0, cut);
  }
  err = err.trim();
  if (r.error?.code === 'ETIMEDOUT') return { wallMs, rss, error: `timed out after ${timeout / 1000} s` };
  if (r.status !== 0) return { wallMs, rss, error: err.split('\n').pop() || `exit ${r.status}`, status: r.status };
  try { return { wallMs, rss, ...JSON.parse(r.stdout.trim().split('\n').pop()) }; } catch { return { wallMs, rss, error: `no result line: ${r.stdout.slice(0, 200)}` }; }
}

const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b), n = s.length, at = (q) => s[Math.min(n - 1, Math.ceil(q * n) - 1)];
  const mean = s.reduce((a, b) => a + b, 0) / n;
  return { n, min: s[0], median: n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2, mean, p95: n >= 30 ? at(0.95) : null, max: s[n - 1], stdev: Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, n - 1)) };
};

// ── run ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const runners = {};
try {
  for (const id of ONLY) runners[id] = prepare(id);
  const ready = ONLY.filter((id) => runners[id]);
  const wrong = new Set(); // `${id} ${workload} ${size}` that gave a different answer

  // 1. Correctness: one batch in a new process, against the expected answer. Nothing wrong is ever timed.
  for (const w of WORK) for (const size of CHECK_SIZES) {
    const want = WORKLOADS[w].expected(SEED, size);
    for (const id of ready) {
      const got = runOnce(runners[id](w, size, 0, 1));
      const ok = want.error ? !!got.error && got.status === 1 : !got.error && got.result === want.result;
      if (!ok) wrong.add(`${id} ${w} ${size}`);
      result.correctness.push({ version: id, workload: w, size, ok, expected: want.error ? { stops: want.error } : want.result, got: got.error ? { stops: got.error } : got.result });
    }
  }

  if (!CHECK) {
    // 2. Cold start: a new process that makes 100 inputs and runs one batch (start-up, loading, and compiling included).
    for (const w of WORK) for (const id of ready) {
      if (wrong.has(`${id} ${w} ${COLD_SIZE}`) || COLD === 0) continue;
      const runs = Array.from({ length: COLD }, () => runOnce(runners[id](w, COLD_SIZE, 0, 1)));
      const bad = runs.find((r) => r.error || r.result !== WORKLOADS[w].expected(SEED, COLD_SIZE).result);
      if (bad) { wrong.add(`${id} ${w} ${COLD_SIZE}`); result.correctness.push({ version: id, workload: w, size: COLD_SIZE, ok: false, expected: WORKLOADS[w].expected(SEED, COLD_SIZE).result, got: bad.error ? { stops: bad.error } : bad.result, during: 'cold start' }); continue; }
      result.cold.push({ version: id, workload: w, size: COLD_SIZE, ms: stats(runs.map((r) => r.wallMs)), samplesMs: runs.map((r) => Math.round(r.wallMs * 100) / 100), peakRssBytes: Math.max(...runs.map((r) => r.rss ?? 0)) || null });
    }
    // 3. Warm work: one process per version, workload, and size; warm-up batches, then measured batches.
    for (const w of WORK) for (const size of SIZES) for (const id of ready) {
      if (wrong.has(`${id} ${w} ${size}`)) { result.warm.push({ version: id, workload: w, size, skipped: 'gave a different answer' }); continue; }
      const r = runOnce(runners[id](w, size, WARMUPS, SAMPLES));
      if (r.error || r.result !== WORKLOADS[w].expected(SEED, size).result) { wrong.add(`${id} ${w} ${size}`); result.warm.push({ version: id, workload: w, size, skipped: r.error ? `stopped: ${r.error}` : `gave ${r.result}` }); continue; }
      const st = stats(r.samples_ns.map((ns) => ns / 1e6));
      result.warm.push({ version: id, workload: w, size, batchMs: st, itemsPerSecond: st.median > 0 ? Math.round(size / (st.median / 1000)) : null, makeInputsMs: r.make_ns / 1e6, peakRssBytes: r.rss, samplesNs: r.samples_ns });
    }
  }

  result.environment.loadAtEnd = loadavg().map((x) => Math.round(x * 100) / 100);
  const missing = ONLY.filter((id) => !result.versions[id].ran && !result.versions[id].failed);
  const failedBuilds = ONLY.filter((id) => result.versions[id].failed);
  result.verdict = {
    wrong: result.correctness.filter((c) => !c.ok).map((c) => `${LABELS[c.version]}, ${c.workload}, ${c.size} items: expected ${JSON.stringify(c.expected)}, got ${JSON.stringify(c.got)}`).concat(result.warm.filter((x) => x.skipped && x.skipped !== 'gave a different answer').map((x) => `${LABELS[x.version]}, ${x.workload}, ${x.size} items (warm run): ${x.skipped}`)),
    failedBuilds: failedBuilds.map((id) => `${LABELS[id]}: ${result.versions[id].reason}`),
    notRun: missing.map((id) => `${LABELS[id]}: ${result.versions[id].reason}`),
  };
  result.verdict.exit = result.verdict.wrong.length || failedBuilds.length ? 1 : STRICT && missing.length ? 2 : 0;
  result.verdict.status = result.verdict.exit === 1 ? 'fail' : missing.length ? 'incomplete' : 'pass';
  if (KEEP) result.buildFolder = BUILD;
} finally {
  if (!KEEP) rmSync(BUILD, { recursive: true, force: true });
}

// ── report ──────────────────────────────────────────────────────────────────────────────────────────────────────
const out = opt('--out', null);
if (out) writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
if (JSON_OUT) { process.stdout.write(`${JSON.stringify(result, null, 2)}\n`, () => process.exit(result.verdict.exit)); await new Promise(() => {}); }
console.log(renderTable(result));
process.exitCode = result.verdict.exit;

/** The readable table, made only from the result object (so it always says what the JSON says). */
function renderTable(r) {
  const L = (id) => LABELS[id] ?? id, ms = (x) => (x == null ? 'n/a' : x >= 100 ? `${x.toFixed(0)} ms` : x >= 1 ? `${x.toFixed(2)} ms` : `${(x * 1000).toFixed(1)} µs`), mb = (b) => (b ? `${(b / 2 ** 20).toFixed(1)} MB` : 'n/a');
  const e = r.environment, lines = [];
  lines.push(`ThunderBench workloads (${r.mode === 'check' ? 'correctness only' : 'full run'}), ${r.date}`);
  lines.push(`compiler ${r.compiler.version ?? '?'} (${r.compiler.cli}), revision ${r.revision?.slice(0, 12) ?? '?'}${r.changed ? ' with uncommitted changes' : ''}; program ${r.program}`);
  lines.push(`${e.os} ${e.arch}, ${e.cpu}, ${e.cores} cores, ${e.memoryGB} GB; Node ${e.node}, Python ${e.python ?? 'not found'}, ${e.rustc ?? 'rustc not found'}, ${e.cargo ?? 'cargo not found'}`);
  lines.push(`Rust: ${e.rustBuild}${e.rustflags ? `, RUSTFLAGS=${e.rustflags}` : ''}. Load average at start ${e.loadAtStart.join(' ')}, at end ${e.loadAtEnd?.join(' ') ?? '?'}. Memory: ${e.memoryTool ?? 'not measurable here (no /usr/bin/time)'}.`);
  lines.push(`Seed ${r.settings.seed}. ${e.note}`, '');
  lines.push('Versions:');
  for (const [id, v] of Object.entries(r.versions)) lines.push(`  ${L(id).padEnd(22)} ${v.ran ? 'ran' : v.failed ? `FAILED TO BUILD: ${v.reason}` : `not run: ${v.reason}`}`);
  lines.push('', 'Correctness (one batch in a new process, against answers worked out without Thunder):');
  const ids = Object.keys(r.versions).filter((id) => r.versions[id].ran);
  const byKey = new Map(r.correctness.map((c) => [`${c.version} ${c.workload} ${c.size}`, c]));
  const W = 24;
  lines.push(`  ${'workload'.padEnd(10)} ${'items'.padStart(7)}  ${ids.map((id) => L(id).padEnd(W)).join('')}`);
  for (const w of Object.keys(r.workloads)) for (const size of r.settings.checkSizes) {
    const cells = ids.map((id) => { const c = byKey.get(`${id} ${w} ${size}`); return (!c ? '-' : c.ok ? (c.expected?.stops ? 'stops, as expected' : 'same') : 'WRONG').padEnd(W); });
    lines.push(`  ${w.padEnd(10)} ${String(size).padStart(7)}  ${cells.join('')}`);
  }
  for (const x of r.verdict.wrong) lines.push(`  WRONG: ${x}`);
  if (r.mode === 'full') {
    lines.push('', 'Build time (one build each, from a clean folder):');
    for (const [id, v] of Object.entries(r.versions)) if (v.ran) lines.push(`  ${L(id).padEnd(22)} ${v.build.thunderMs != null ? `thunder build ${v.build.thunderMs} ms` : ''}${v.build.thunderMs != null && v.build.compileMs != null ? ', ' : ''}${v.build.compileMs != null ? `cargo ${v.build.compileMs} ms` : ''}${v.build.thunderMs == null && v.build.compileMs == null ? v.build.note : ''}`);
    lines.push('', `Cold start (a new process makes ${r.settings.coldSize} inputs and runs one batch; wall time, ${r.settings.cold} processes):`);
    lines.push(`  ${'workload'.padEnd(10)} ${'version'.padEnd(22)} ${'median'.padStart(10)} ${'min'.padStart(10)} ${'max'.padStart(10)} ${'peak memory'.padStart(12)}`);
    for (const c of r.cold) lines.push(`  ${c.workload.padEnd(10)} ${L(c.version).padEnd(22)} ${ms(c.ms.median).padStart(10)} ${ms(c.ms.min).padStart(10)} ${ms(c.ms.max).padStart(10)} ${mb(c.peakRssBytes).padStart(12)}`);
    lines.push('', `Warm work (one process each: ${r.settings.warmups} warm-up batches, then ${r.settings.samples} measured; time per batch):`);
    lines.push(`  ${'workload'.padEnd(10)} ${'items'.padStart(7)} ${'version'.padEnd(22)} ${'median'.padStart(10)} ${'p95'.padStart(10)} ${'min'.padStart(10)} ${'max'.padStart(10)} ${'items/s'.padStart(12)} ${'peak memory'.padStart(12)}`);
    for (const x of r.warm) {
      if (x.skipped) { lines.push(`  ${x.workload.padEnd(10)} ${String(x.size).padStart(7)} ${L(x.version).padEnd(22)} not timed: ${x.skipped}`); continue; }
      const b = x.batchMs;
      lines.push(`  ${x.workload.padEnd(10)} ${String(x.size).padStart(7)} ${L(x.version).padEnd(22)} ${ms(b.median).padStart(10)} ${(b.p95 == null ? 'n/a' : ms(b.p95)).padStart(10)} ${ms(b.min).padStart(10)} ${ms(b.max).padStart(10)} ${(x.itemsPerSecond == null ? 'n/a' : x.itemsPerSecond.toLocaleString('en-US')).padStart(12)} ${mb(x.peakRssBytes).padStart(12)}`);
    }
    lines.push('', 'Peak memory is the whole process at its largest (the inputs, the runtime, and for the engine, Node and the compiler).');
    lines.push('A p95 is given only with 30 or more measured batches. These numbers describe this run on this machine; they are not a ranking of languages.');
  }
  lines.push('', `Result: ${{ pass: 'every version gave the expected answer', fail: 'something was wrong', incomplete: 'every version that ran gave the expected answer, but not every version ran' }[r.verdict.status]}.`);
  for (const x of r.verdict.failedBuilds) lines.push(`  BUILD FAILED  ${x}`);
  for (const x of r.verdict.notRun) lines.push(`  NOT RUN       ${x}`);
  return lines.join('\n');
}
