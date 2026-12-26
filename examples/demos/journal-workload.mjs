#!/usr/bin/env node
// A longer run of the expense journal: a journal of many entries, run again and again with the languages taking
// turns, then a clean restart. Every run is checked (its answer to the cent, and the saved file byte for byte), and
// timed, with the peak memory of the largest process in the run.
//
//   node examples/demos/journal-workload.mjs                                  10,000 entries, 100 runs, every installed language
//   node examples/demos/journal-workload.mjs --entries 500 --runs 10 --targets engine,typescript
//   node examples/demos/journal-workload.mjs --json results.json              also save every number
//
// The clean restart throws away every build the runs made, then each language starts once from the saved file. Last,
// each language runs once more on its own copy of that file, and the copies must come out byte for byte the same.
// Times depend on the computer and what else it is doing: they are a record of one run, not a benchmark.
// Exit code 0: no run failed. 1: a run failed or gave a different answer or file (each is listed).
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, tmpdir, totalmem } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLI, JOURNAL_WAYS, has, journalRun, thunder, whichThunder } from './thunder.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const opt = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const ENTRIES = Number(opt('entries', 10000)), RUNS = Number(opt('runs', 100)), JSON_OUT = opt('json', null);
const asked = opt('targets', 'python,typescript,go,rust,engine').split(',');
for (const t of asked) if (!JOURNAL_WAYS[t]) { console.error(`Unknown target "${t}". Use: ${Object.keys(JOURNAL_WAYS).join(', ')}.`); process.exit(2); }
const targets = asked.filter((t) => JOURNAL_WAYS[t].here()), missing = asked.filter((t) => !targets.includes(t));

// The peak memory of a run comes from the system's `time` command, when it has one.
const TIME = existsSync('/usr/bin/time') ? { mac: platform() === 'darwin' } : null;
function timedRun(args, cwd) {
  const viaNode = /\.[cm]?js$/.test(CLI), cmd = viaNode ? [process.execPath, CLI, ...args] : [CLI, ...args];
  const full = TIME ? ['/usr/bin/time', TIME.mac ? '-l' : '-v', ...cmd] : cmd;
  const start = process.hrtime.bigint(), r = spawnSync(full[0], full.slice(1), { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  let rss = null, err = r.stderr ?? '';
  if (TIME) {
    const m = TIME.mac ? err.match(/(\d+)\s+maximum resident set size/) : err.match(/Maximum resident set size \(kbytes\): (\d+)/);
    if (m) rss = TIME.mac ? Number(m[1]) : Number(m[1]) * 1024;
    err = TIME.mac ? err.replace(/^\s+[\d.]+ real[\s\S]*$/m, '') : err.replace(/\tCommand being timed[\s\S]*$/, '');
  }
  return { status: r.status, out: r.stdout, err: err.trim(), ms, rss };
}

/** A journal of n expenses, the same every time: four categories, amounts from $0.01 to $250.00, a note on every third. */
function seed(n) {
  const cats = ['food', 'travel', 'home', 'books'], names = ['Coffee', 'Train ticket', 'Lamp', 'Novel', 'Café crème', '東京 bus', 'Groceries — weekly', 'Ünïcode test'];
  return Array.from({ length: n }, (_, i) => {
    const cents = ((i * 7919) % 25000) + 1, day = new Date(Date.UTC(2020, 0, 1) + (i % 2500) * 86400000).toISOString().slice(0, 10);
    return { description: `${names[i % names.length]} ${i + 1}`, amount: `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`, spent_on: day, category: cats[i % cats.length], note: i % 3 === 1 ? `note ${i + 1}` : null };
  });
}

const dir = mkdtempSync(join(tmpdir(), 'thunder-journal-workload-')), file = join(dir, 'data', 'expenses.json');
const copyJournal = (to) => cpSync(join(HERE, '../expense-journal'), to, { recursive: true, filter: (f) => !/[\\/](data|generated)([\\/]|$)/.test(f) });
const runs = [], failures = [];
function oneRun(phase, way, cwd = dir, at = join(cwd, 'data', 'expenses.json')) {
  const before = readFileSync(at, 'utf8'), want = journalRun(JSON.parse(before));
  const r = timedRun(['run', 'journal.thunder', ...JOURNAL_WAYS[way].args], cwd), after = readFileSync(at, 'utf8');
  const problems = [];
  if (r.status !== 0) problems.push(`exit code ${r.status}: ${r.err.split('\n')[0]}`);
  else if (r.out !== want.says) problems.push(`printed ${JSON.stringify(r.out)}, expected ${JSON.stringify(want.says)}`);
  if (after !== want.bytes) problems.push(after === before ? 'the file was not saved' : 'the saved file differs from the expected journal');
  const row = { phase, way, ms: Math.round(r.ms), rss: r.rss, entries: want.after.length, ok: !problems.length };
  runs.push(row);
  if (problems.length) failures.push({ ...row, problems });
  return { row, after };
}

const started = Date.now();
let finalBytes = 0, finalEntries = 0;
try {
  console.log(`Using ${whichThunder()}`);
  console.log(`Targets: ${targets.map((t) => JOURNAL_WAYS[t].name).join(', ')}${missing.length ? ` (not available here, so not run: ${missing.join(', ')})` : ''}`);
  if (!targets.length) throw new Error('No target can run here.');
  copyJournal(dir); mkdirSync(join(dir, 'data'));
  writeFileSync(file, `${JSON.stringify(seed(ENTRIES), null, 2)}\n`);
  console.log(`Seeded data/expenses.json with ${ENTRIES.toLocaleString('en-US')} expenses (${(statSync(file).size / 1e6).toFixed(2)} MB).`);

  for (let i = 0; i < RUNS; i++) {
    const { row } = oneRun('repeated', targets[i % targets.length]);
    if (!row.ok || (i + 1) % 20 === 0 || i === RUNS - 1) console.log(`  run ${i + 1}/${RUNS} ${JOURNAL_WAYS[row.way].name}: ${row.ok ? 'ok' : 'FAILED'}, ${row.ms} ms, ${row.entries} entries`);
  }

  console.log('Clean restart: every build thrown away, then each language starts from the saved file.');
  rmSync(join(dir, 'generated'), { recursive: true, force: true });
  for (const way of targets) oneRun('restart', way);

  console.log('Each language once more, each on its own copy of the file: the copies must match byte for byte.');
  const saved = readFileSync(file, 'utf8'), outs = {};
  for (const way of targets) {
    const own = join(dir, `copy-${way}`); copyJournal(own); mkdirSync(join(own, 'data')); writeFileSync(join(own, 'data', 'expenses.json'), saved);
    outs[way] = oneRun('copies', way, own).after;
  }
  const differ = targets.filter((w) => outs[w] !== outs[targets[0]]);
  if (differ.length) failures.push({ phase: 'copies', way: differ.join(','), problems: [`saved different bytes from ${targets[0]}`] });
  finalBytes = statSync(file).size; finalEntries = JSON.parse(saved).length;
} finally { rmSync(dir, { recursive: true, force: true }); }

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const p95 = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)] : null; };
const mb = (b) => (b == null ? 'not measured' : `${(b / 1048576).toFixed(0)} MB`);
const byTarget = Object.fromEntries(targets.map((w) => {
  const mine = runs.filter((r) => r.way === w), rep = mine.filter((r) => r.phase === 'repeated'), steady = rep.slice(1), ms = steady.map((r) => r.ms);
  return [w, {
    runs: mine.length, failed: mine.filter((r) => !r.ok).length, firstRunMs: rep[0]?.ms ?? null, medianMs: median(ms), p95Ms: p95(ms), maxMs: ms.length ? Math.max(...ms) : null,
    restartMs: mine.find((r) => r.phase === 'restart')?.ms ?? null, peakRss: Math.max(...steady.map((r) => r.rss ?? 0)) || null, peakRssWithBuild: Math.max(...mine.map((r) => r.rss ?? 0)) || null,
  }];
}));
const version = (cmd, ...a) => { const r = spawnSync(cmd, a, { encoding: 'utf8' }); return r.error ? 'not installed' : `${r.stdout}${r.stderr}`.trim().split('\n')[0]; };
const result = {
  schema: 'thunder-journal-workload-v1', date: new Date().toISOString(), thunder: thunder(['--version']).out.split('\n')[0], cli: CLI,
  machine: { platform: `${platform()} ${release()}`, cpu: cpus()[0]?.model, cores: cpus().length, memoryGB: Math.round(totalmem() / 1073741824) },
  tools: { node: process.version, python: version('python3', '--version'), go: version('go', 'version'), rust: version('rustc', '--version') },
  seeded: ENTRIES, repeatedRuns: RUNS, totalRuns: runs.length, finalEntries, finalFileBytes: finalBytes, wallSeconds: Math.round((Date.now() - started) / 100) / 10,
  failures, notRun: missing, memoryNote: TIME ? 'peak resident memory of the largest process in each run (the system time command)' : 'not measured: no /usr/bin/time', byTarget, runs,
};
if (JSON_OUT) writeFileSync(JSON_OUT, `${JSON.stringify(result, null, 2)}\n`);

console.log(`\n${runs.length} runs (${RUNS} repeated, ${targets.length} after the clean restart, ${targets.length} on copies) in ${result.wallSeconds} s; ${failures.length} failed.`);
console.log(`The journal ended with ${finalEntries.toLocaleString('en-US')} expenses, ${(finalBytes / 1e6).toFixed(2)} MB.`);
console.log('\nTarget               runs  failed  first run  median   p95      max      restart  peak memory  (with build)');
for (const [w, s] of Object.entries(byTarget)) {
  const f = (v) => (v == null ? '-' : `${v} ms`).padEnd(9);
  console.log(`${JOURNAL_WAYS[w].name.padEnd(20)} ${String(s.runs).padEnd(5)} ${String(s.failed).padEnd(7)} ${f(s.firstRunMs)}  ${f(s.medianMs)}${f(s.p95Ms)}${f(s.maxMs)}${f(s.restartMs)}${mb(s.peakRss).padEnd(13)}${mb(s.peakRssWithBuild)}`);
}
console.log('\n"first run" includes building the program; median, p95 and max are the later repeated runs. One run on this computer, not a benchmark.');
for (const f of failures) console.log(`✘ ${f.phase} ${f.way}: ${f.problems.join('; ')}`);
process.exit(failures.length ? 1 : 0);
