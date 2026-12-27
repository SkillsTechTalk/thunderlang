#!/usr/bin/env node
// ThunderBench, Rattle track (optional): the same small tasks, checked three ways.
//
//   handwritten Rattle   ──Rattle (pinned)──▶  proved / not proved / incomplete
//   Thunder              ──thunder prove────▶  proven / violated / unverified, for the scope it prints
//   Thunder → Rattle     ──Rattle (pinned)──▶  interoperability only: a Rattle check of what Thunder wrote, never a Thunder proof
//
// Without the pinned Rattle (it needs x86-64 Linux, Bazel, and a compiler built from source), every Rattle path is
// "incomplete", with the reason. Incomplete is never a loss for Rattle and never a win for Thunder.
//
//   node thunderbench/rattle/run.mjs [--json] [--out <dir>] [--repeat <n>] [--timeout <seconds>]
//
// RATTLE_HOME is the `rattle/` folder of a checkout of the pinned revision, with `build/rattle` built in it.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, cpSync, rmSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '../../compiler/src/cli.mjs');

export const PIN = Object.freeze({ repo: 'https://github.com/anthropics/rattle', commit: '3237c1496bb7566637d2bacf51c67d8c984d4e56' });

// Frozen on 2026-12-26, before anything was counted. Changing it starts a new series of results.
export const COUNTING = Object.freeze({
  frozen: '2026-12-26',
  annotation: 'One statement the author writes that a checker reads and the program does not run. Thunder: each Needs line, and each Promise (one per promise, also when its condition goes on under it); in a claims file each given line, claim, and loops keeps/shrinks entry. Rattle: each requires or ensures clause; each #[total], #![total] or #[never_panics]; each ghost field; each invariant or measure field in proofs/Invariants.antt; each definition in specs/ (with its equations, as one).',
  proofStep: 'One non-blank, non-comment line of a proof the author writes for a particular goal (proofs/*.antt other than Invariants.antt, or a prove! line). Goals the default tactic closes count 0. Imports, mod lines, and the default-tactic line count 0.',
  when: 'Counted only on a path whose checker gave a status. An unchecked draft is "not measured": it may lack what the checker needs.',
});

// Frozen with COUNTING: one point for each, 0 to 5.
export const COUNTEREXAMPLE_RUBRIC = Object.freeze(['a value for every input', 'names the broken promise, and the line of the rule that gave the answer', 'shows what the program gave', 'confirmed by running the program again', 'gives a test to keep']);

export const TASKS = Object.freeze([
  { id: 'threshold', crate: 'threshold', thunder: 'tasks/threshold/threshold.thunder', property: 'approve(amount, limit) is true exactly when amount ≤ limit, for whole numbers ≥ 0', bug: 'at most → below (amount < limit)' },
  { id: 'bounded-sum', crate: 'bounded_sum', thunder: 'tasks/bounded-sum/bounded-sum.thunder', property: 'the sum of up to 8 prices, each 0 to 100, is ≥ 0, ≤ 100 × the count, and equals the sum', bug: 'each price counted one too high (price + 1)' },
  { id: 'word-step', crate: 'word_step', thunder: 'tasks/word-step/word-step.thunder', property: 'one step of a 64-bit evaluator (add, sub, mul wrap at 2^64), as in Rattle\'s examples/exprc; the answer is a 64-bit word and equals each operation mod 2^64', bug: 'sub with its two sides swapped (y - x)' },
]);

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const round = (x) => (x == null ? null : Math.round(x * 1000) / 1000);
function timed(cmd, args, opts = {}) {
  const t = process.hrtime.bigint();
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 << 20, ...opts });
  return { status: r.status, signal: r.signal, error: r.error?.code ?? null, stdout: r.stdout ?? '', stderr: r.stderr ?? '', seconds: Number(process.hrtime.bigint() - t) / 1e9 };
}

/** Is the pinned Rattle here? Never guesses: anything missing is a reason, and the paths that need it are incomplete. */
export function findRattle(env = process.env, host = { platform: process.platform, arch: process.arch }) {
  const home = env.RATTLE_HOME ? resolve(env.RATTLE_HOME) : null;
  const no = (reason) => ({ available: false, home, revision: null, reason: `tool unavailable: ${reason}` });
  if (!home) return no('RATTLE_HOME is not set (see thunderbench/rattle/README.md)');
  if (host.platform !== 'linux' || host.arch !== 'x64') return no(`Rattle runs only on x86-64 Linux, and this is ${host.platform}/${host.arch}`);
  if (!existsSync(join(home, 'build/rattle'))) return no(`${join(home, 'build/rattle')} is not there: build the compiler first (rattle/README.md, "Building from source")`);
  const rev = spawnSync('git', ['-C', home, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  const revision = rev.status === 0 ? rev.stdout.trim() : null;
  if (revision !== PIN.commit) return { ...no(`the checkout is at ${revision ?? 'an unknown revision'}, not the pinned ${PIN.commit}`), revision };
  const bazel = spawnSync('bazel', ['--version'], { encoding: 'utf8' });
  if (bazel.status !== 0) return { ...no('bazel (Bazelisk) is not on PATH'), revision };
  return { available: true, home, revision, reason: null };
}

function z3() {
  const r = spawnSync(process.env.THUNDER_Z3 || 'z3', ['--version'], { encoding: 'utf8' });
  return r.status === 0 ? { available: true, version: r.stdout.trim() } : { available: false, version: null };
}

export function countThunder(source) {
  const lines = source.split('\n');
  return { annotations: lines.filter((l) => /^\s+(Needs|Promise)\b/.test(l)).length, proofSteps: 0 };
}

function quality(example, claim) {
  if (!example) return null;
  const marks = [example.values && Object.keys(example.values).length > 0, Boolean(claim?.id) && Number.isInteger(example.line), example.answer !== undefined, Boolean(example.replayed), Boolean(claim?.test?.text)];
  return { score: marks.filter(Boolean).length, of: COUNTEREXAMPLE_RUBRIC.length, marks: Object.fromEntries(COUNTEREXAMPLE_RUBRIC.map((k, i) => [k, marks[i]])) };
}

function prove(file, { repeat, solver, complete = false, timeoutSeconds }) {
  const args = [CLI, 'prove', file, '--json', ...(complete ? ['--complete'] : []), ...(solver ? ['--solver', 'z3'] : [])];
  const runs = []; let last;
  for (let i = 0; i < repeat; i++) { last = timed(process.execPath, args, { timeout: timeoutSeconds * 1000 }); runs.push(last.seconds); if (last.error === 'ETIMEDOUT' || last.signal) break; }
  if (last.error === 'ETIMEDOUT' || last.signal) return { exit: null, report: null, timedOut: true, text: `timed out after ${timeoutSeconds} s`, seconds: { median: null, min: null, max: null, runs: 0 } };
  let report = null; try { report = JSON.parse(last.stdout); } catch { /* not JSON: the problems are in stdout */ }
  return { exit: last.status, report, text: report ? null : (last.stdout + last.stderr).trim().slice(0, 2000), seconds: { median: round(median(runs)), min: round(Math.min(...runs)), max: round(Math.max(...runs)), runs: runs.length } };
}

function thunderPath(task, { repeat, solver, timeoutSeconds }) {
  const file = join(HERE, task.thunder), bugFile = join(dirname(file), 'bug.thunder');
  const p = prove(file, { repeat, solver, timeoutSeconds });
  const claims = (p.report?.claims ?? []).map((c) => ({ id: c.id, says: c.says, status: c.evidenceLevel, reason: c.reason ?? null, scope: c.scope ?? null }));
  const c = prove(file, { repeat: 1, solver, complete: true, timeoutSeconds });
  // thunder test writes generated code beside the file: test a copy, so the task folder stays as it is.
  const scratch = mkdtempSync(join(tmpdir(), 'tb-rattle-test-')), copy = join(scratch, task.thunder.split('/').pop());
  writeFileSync(copy, readFileSync(file, 'utf8'));
  const t = timed(process.execPath, [CLI, 'test', copy], { timeout: timeoutSeconds * 1000, cwd: scratch });
  rmSync(scratch, { recursive: true, force: true });
  const b = prove(bugFile, { repeat: 1, solver, timeoutSeconds });
  const broken = (b.report?.claims ?? []).filter((x) => x.evidenceLevel === 'violated');
  return {
    checker: `thunder prove (compiler ${p.report?.compiler ?? 'unknown'})${solver ? `, ${solver}` : ', no solver: edge cases only'}`,
    status: p.report?.status ?? 'incomplete', exit: p.exit, ...(p.timedOut ? { reason: p.text } : {}), claims, scope: p.report?.lists?.length ? claims.map((x) => x.scope).find(Boolean) : 'every input the Needs lines allow',
    notes: p.report?.notes ?? [], problems: p.text,
    complete: { status: c.report?.status ?? 'incomplete', exit: c.exit, reason: c.report?.results?.map((x) => x.reason ?? x.why ?? null).find(Boolean) ?? c.text ?? null },
    editToChecked: p.seconds, test: { exit: t.status, seconds: round(t.seconds), summary: t.stdout.split('\n').find((l) => /^\d+ tests?:/.test(l)) ?? '' },
    counts: countThunder(readFileSync(file, 'utf8')),
    bug: { injected: task.bug, status: b.report?.status ?? 'incomplete', exit: b.exit, ...(b.timedOut ? { reason: b.text } : {}), seconds: b.seconds.median,
      counterexamples: broken.map((x) => ({ claim: x.id, says: x.example?.says ?? null, answer: x.example?.answer ?? null, quality: quality(x.example, x) })),
      unverified: (b.report?.claims ?? []).filter((x) => x.evidenceLevel !== 'violated' && x.evidenceLevel !== 'proven').map((x) => ({ claim: x.id, reason: x.reason })) },
  };
}

/** A crate checked by the pinned Rattle, in a module of its own made for this run. */
function rattleCheck(rattle, crate, files, timeoutSeconds) {
  if (!rattle.available) return { status: 'incomplete', reason: rattle.reason };
  const dir = mkdtempSync(join(tmpdir(), 'tb-rattle-'));
  try {
    writeFileSync(join(dir, 'MODULE.bazel'), `bazel_dep(name = "rattle")\nlocal_path_override(module_name = "rattle", path = ${JSON.stringify(rattle.home)})\n`);
    cpSync(join(rattle.home, 'tests/outside/.bazelversion'), join(dir, '.bazelversion'));
    for (const [to, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, crate, to)), { recursive: true }); writeFileSync(join(dir, crate, to), text); }
    const r = timed('bazel', ['build', `//${crate}:${crate}`], { cwd: dir, timeout: timeoutSeconds * 1000 });
    if (r.error === 'ETIMEDOUT' || r.signal) return { status: 'incomplete', reason: `timed out after ${timeoutSeconds} s`, seconds: round(r.seconds) };
    return { status: r.status === 0 ? 'proved' : 'not proved', exit: r.status, seconds: round(r.seconds), output: (r.stderr + r.stdout).trim().slice(-4000) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const readTree = (root) => { const out = {}; const walk = (d, p) => { for (const e of readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) { if (e.name !== 'bug') walk(join(d, e.name), `${p}${e.name}/`); } else out[`${p}${e.name}`] = readFileSync(join(d, e.name), 'utf8'); } }; walk(root, ''); return out; };

async function exportPath(task, rattle, timeoutSeconds, outDir) {
  const { coreToRattle } = await import(pathToFileURL(join(HERE, '../../compiler/src/core/to-rattle.mjs')).href);
  const file = join(HERE, task.thunder);
  const r = coreToRattle(readFileSync(file, 'utf8'), { file: task.thunder.split('/').pop() });
  const fns = r.functions.map((f) => ({ name: f.name, written: f.written, why: f.why ?? null, left: (f.left ?? []).map((l) => `${l.from}: ${l.why}`) }));
  if (outDir && r.rattle) writeFileSync(join(outDir, `${task.crate}.export.rt`), r.rattle);
  const base = { meaning: 'interoperability only: whether Rattle accepts what Thunder wrote; never a Thunder proof', written: Boolean(r.rattle), complete: r.ok, functions: fns };
  if (!r.rattle) return { ...base, rattle: { status: 'incomplete', reason: `Thunder wrote no Rattle: ${fns.map((f) => f.why).filter(Boolean).join('; ')}` } };
  const hand = readTree(join(HERE, 'hand', task.crate));
  return { ...base, rattle: rattleCheck(rattle, task.crate, { 'BUILD.bazel': hand['BUILD.bazel'], 'proofs/Lib.antt': hand['proofs/Lib.antt'], 'src/lib.rt': r.rattle }, timeoutSeconds) };
}

function handPath(task, rattle, timeoutSeconds) {
  const root = join(HERE, 'hand', task.crate), files = readTree(root);
  const checked = rattleCheck(rattle, task.crate, files, timeoutSeconds);
  const bug = rattle.available ? rattleCheck(rattle, task.crate, { ...files, 'src/lib.rt': readFileSync(join(root, 'bug/lib.rt'), 'utf8') }, timeoutSeconds) : { status: 'incomplete', reason: rattle.reason };
  return { files: Object.keys(files), ...checked, counts: checked.status === 'incomplete' ? 'not measured' : 'count by hand with COUNTING, from the files listed', editToChecked: checked.seconds ?? 'not measured', bug: { injected: task.bug, ...bug } };
}

export async function runRattleBench({ repeat = 3, timeoutSeconds = 1800, thunderTimeoutSeconds = 300, outDir = null, env = process.env, host } = {}) {
  const rattle = findRattle(env, host), solver = z3();
  if (outDir) mkdirSync(outDir, { recursive: true });
  const tasks = [];
  for (const task of TASKS) {
    tasks.push({ id: task.id, property: task.property, thunder: thunderPath(task, { repeat, solver: solver.available ? `Z3 ${solver.version}` : null, timeoutSeconds: thunderTimeoutSeconds }),
      export: await exportPath(task, rattle, timeoutSeconds, outDir), rattle: handPath(task, rattle, timeoutSeconds) });
  }
  return { schema: 'thunderbench-rattle-v1', when: new Date().toISOString(), pin: PIN, host: { platform: process.platform, arch: process.arch, node: process.version }, rattle, z3: solver, counting: COUNTING, rubric: COUNTEREXAMPLE_RUBRIC, tasks };
}

function table(r) {
  const out = [`Rattle: ${r.rattle.available ? `pinned ${r.rattle.revision}` : r.rattle.reason}`, `Z3: ${r.z3.available ? r.z3.version : 'not found'}`, '',
    '| Task | Handwritten Rattle | Thunder prove | Thunder --complete | Thunder → Rattle (interop only) | Thunder edit-to-checked (median s) | Thunder annotations / proof steps | Injected bug, Thunder |',
    '|---|---|---|---|---|---|---|---|'];
  for (const t of r.tasks) {
    const th = t.thunder, ex = t.export;
    const bug = th.bug.counterexamples.length ? th.bug.counterexamples.map((c) => `${c.claim}: ${c.says} gives ${c.answer} (${c.quality.score}/${c.quality.of})`).join('; ') : `${th.bug.status}${th.bug.unverified.length ? `: ${th.bug.unverified[0].reason}` : ''}`;
    out.push(`| ${t.id} | ${t.rattle.status} | ${th.status} (${th.claims.map((c) => `${c.id} ${c.status}`).join(', ')}) | ${th.complete.status} | ${ex.written ? (ex.complete ? 'written in full' : 'written in part') : 'not written'}; Rattle: ${ex.rattle.status} | ${th.editToChecked.median} | ${th.counts.annotations} / ${th.counts.proofSteps} | ${bug} |`);
  }
  return out.join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2), opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
  const r = await runRattleBench({ repeat: Number(opt('--repeat') ?? 3), timeoutSeconds: Number(opt('--timeout') ?? 1800), outDir: opt('--out') });
  if (opt('--out')) writeFileSync(join(opt('--out'), 'results.json'), `${JSON.stringify(r, null, 2)}\n`);
  console.log(argv.includes('--json') ? JSON.stringify(r, null, 2) : table(r));
  // 0: ran, every Rattle path had the tool; 2: something was incomplete (not a failure of either side).
  process.exitCode = r.tasks.some((t) => t.rattle.status === 'incomplete' || t.export.rattle.status === 'incomplete') ? 2 : 0;
}
