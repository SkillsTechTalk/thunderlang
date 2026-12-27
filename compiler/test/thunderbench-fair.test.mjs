// The fair comparison (thunderbench/workloads/fair.mjs): the manifest is frozen and a change to it is found, its
// expected answers agree with the references and with the Thunder programs, the holdout is kept apart, and the
// report generator cannot give Thunder a false win: a wrong answer invalidates the row, a missing competitor is
// unavailable (never a win), a slower Thunder is missed, and too little data is inconclusive. Timing is never
// checked here; the report tests use made-up times.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { checkManifest, manifestHash, makeReport, renderReport, mergeRaws, pairedRatio, sameAnswer, RAW_SCHEMA } from '../../thunderbench/workloads/fair-report.mjs';
import { WORKLOADS } from '../../thunderbench/workloads/reference.mjs';
import { ADDED, feeCents } from '../../thunderbench/workloads/reference-added.mjs';
import { HOLDOUT } from '../../thunderbench/workloads/reference-holdout.mjs';
import { compileCore, runInProcess } from '../src/program.mjs';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '../../thunderbench/workloads');
const MANIFEST = JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8'));
const fair = (...a) => spawnSync(process.execPath, [join(DIR, 'fair.mjs'), ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const clone = (x) => JSON.parse(JSON.stringify(x));

test('the manifest is frozen, and any change to it is found', () => {
  assert.equal(MANIFEST.schema, 'thunderbench-fair-manifest');
  assert.equal(MANIFEST.schemaVersion, 1);
  assert.deepEqual(checkManifest(MANIFEST), { ok: true, actual: MANIFEST.sha256 });
  assert.equal(manifestHash(MANIFEST), MANIFEST.sha256);
  // The decision rule from the brief.
  assert.equal(MANIFEST.decision.timeRatioUpper95, 1.0);
  assert.equal(MANIFEST.decision.memoryRatio, 1.1);
  assert.ok(MANIFEST.statistics.minPairs >= 30 && MANIFEST.statistics.minSessions >= 3);
  for (const change of [(m) => { m.decision.timeRatioUpper95 = 1.5; }, (m) => { m.workloads[0].expected['100'].result = 'x'; }, (m) => { m.statistics.minPairs = 3; }, (m) => { m.workloads.pop(); }]) {
    const m = clone(MANIFEST); change(m);
    const c = checkManifest(m);
    assert.equal(c.ok, false);
    assert.match(c.problem, /changed since it was frozen/);
  }
  // Key order does not matter: the hash is of the content.
  const reordered = Object.fromEntries(Object.entries(MANIFEST).reverse());
  assert.equal(checkManifest(reordered).ok, true);
});

test('fair.mjs refuses a changed manifest (exit 2) before it builds or runs anything', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tb-fair-manifest-'));
  try {
    const m = clone(MANIFEST); m.decision.timeRatioUpper95 = 2;
    writeFileSync(join(dir, 'm.json'), JSON.stringify(m));
    const r = fair('--check', '--manifest', join(dir, 'm.json'));
    assert.equal(r.status, 2);
    assert.match(r.stderr, /the manifest changed since it was frozen/);
    assert.equal(fair('--nonsense').status, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('workloads: the brief\'s list that fits today\'s language, a tuning part and a holdout part, every entry listed', () => {
  const ids = MANIFEST.workloads.map((w) => w.id);
  for (const id of ['refunds', 'invoices', 'orders', 'fees', 'groups', 'search']) assert.equal(MANIFEST.workloads.find((w) => w.id === id)?.split, 'tuning', id);
  const holdout = MANIFEST.workloads.filter((w) => w.split === 'holdout');
  assert.ok(holdout.length >= 2);
  for (const w of holdout) { assert.match(w.firstLook, /^\d{4}-\d{2}-\d{2}$/); assert.match(w.program, /holdout/); }
  // The holdout programs and references are separate files from the tuning ones.
  assert.ok(!MANIFEST.workloads.some((w) => w.split === 'tuning' && w.program === holdout[0].program));
  assert.deepEqual(Object.keys(MANIFEST.sizeClasses), ['small', 'realistic', 'large']);
  for (const w of MANIFEST.workloads) for (const key of ['program', 'make', 'work', 'rule', 'domain', 'reference']) assert.ok(w[key], `${w.id} ${key}`);
  const entries = Object.fromEntries(MANIFEST.entries.map((e) => [e.id, e]));
  assert.equal(entries.rattle.status, 'not run');
  assert.equal(entries.native.status, 'not run');
  for (const id of ['engine', 'python-generated', 'rust-generated', 'python-hand', 'rust-hand']) assert.equal(entries[id].status, 'measured');
  assert.equal(MANIFEST.comparisons.filter((c) => c.goal).map((c) => c.id).join(), 'rust-generated/rust-hand');
  assert.equal(ids.length, new Set(ids).size);
});

test('the frozen expected answers agree with the references, at every size', () => {
  const refs = { ...WORKLOADS, ...ADDED, ...HOLDOUT };
  for (const w of MANIFEST.workloads) for (const [size, want] of Object.entries(w.expected)) {
    const got = refs[w.id].expected(MANIFEST.generator.seed, Number(size));
    assert.deepEqual(got.error ? { stops: got.error } : { result: got.result }, want, `${w.id} ${size}`);
  }
  // A fee worked out by hand: $1,500.00 is 30c + $2.90 + $18.00 + $5.00 = $26.20; $0.01 is 30.029c -> 30c.
  assert.equal(feeCents(150000n), 2620n);
  assert.equal(feeCents(1n), 30n);
  // $100.00 exactly: 30c + $2.90, nothing from the second part.
  assert.equal(feeCents(10000n), 320n);
});

test('the added and holdout Thunder programs give the frozen answers on the engine', () => {
  for (const file of ['added.thunder', 'holdout.thunder']) {
    const program = readFileSync(join(DIR, file), 'utf8');
    for (const w of MANIFEST.workloads.filter((x) => x.program === file)) for (const size of [0, 1, 100]) {
      const entry = compileCore(`${program}\nsay ${w.work.replace(/_/g, ' ')}(${w.make.replace(/_/g, ' ')}(${MANIFEST.generator.seed}, ${size}))\n`, { file });
      assert.equal(entry.ok, true, JSON.stringify(entry.diagnostics));
      const out = runInProcess({ entry, cwd: '.', steps: null });
      assert.equal(out.status, 0, `${w.id} ${size}: ${out.stderr}`);
      // An empty answer (no sales) is an empty last line.
      const lines = out.stdout.replace(/\n$/, '').split('\n');
      assert.equal(lines[lines.length - 1], w.expected[String(size)].result, `${w.id} ${size}`);
    }
  }
});

// ── the report generator, on made-up raw results ────────────────────────────────────────────────────────────────

const IDS = ['engine', 'python-generated', 'rust-generated', 'python-hand', 'rust-hand'];
/** A raw result for one workload at one size: every answer right; `ns(id, session, round)` gives the times. */
function fakeRaw({ workload = 'fees', sizeClass = 'small', sessions = 3, pairs = 10, ns = () => 1000, rss = () => 10 * 2 ** 20, builds = {}, only = IDS, sha = MANIFEST.sha256 } = {}) {
  const w = MANIFEST.workloads.find((x) => x.id === workload), size = MANIFEST.sizeClasses[sizeClass], want = w.expected[String(size)];
  const versions = Object.fromEntries(only.map((id) => [id, { programs: { [w.program]: builds[id] ?? { status: 'ready' } } }]));
  const ready = only.filter((id) => (builds[id]?.status ?? 'ready') === 'ready');
  return {
    schema: RAW_SCHEMA, schemaVersion: 1, manifest: { version: MANIFEST.version, sha256: sha }, label: 'made up for a test', date: '2026-12-26', mode: 'full',
    environment: { os: 'test', cpu: 'test', cores: 1, memoryGB: 1, node: process.versions.node },
    versions,
    correctness: ready.flatMap((id) => MANIFEST.checkSizes.map((s) => ({ version: id, workload, size: s, got: w.expected[String(s)], ok: true }))),
    sessions: Array.from({ length: sessions }, (_, s) => ({
      session: s + 1,
      cases: [{ workload, size, sizeClass, workers: Object.fromEntries(ready.map((id) => [id, { status: 'ok', peakRssBytes: rss(id, s + 1) }])),
        rounds: Array.from({ length: pairs }, (_, k) => ({ order: ready, ns: Object.fromEntries(ready.map((id) => [id, ns(id, s + 1, k)])), results: Object.fromEntries(ready.map((id) => [id, want.result])) })) }],
    })),
  };
}
const row = (rep, cmp = 'rust-generated/rust-hand') => rep.rows.find((r) => r.comparison === cmp);
const jitter = (k) => 1 + ((k * 7) % 5) / 100; // small, fixed noise
const faster = (id, s, k) => (id === 'rust-generated' ? 900 : 1000) * jitter(k);

test('report: a faster subject with enough data and memory in the rule is met (so "met" is reachable at all)', () => {
  const rep = makeReport(MANIFEST, fakeRaw({ ns: faster }));
  const r = row(rep);
  assert.equal(r.status, 'met', r.reason);
  assert.ok(r.time.upper <= 1 && r.time.pairs === 30 && r.time.sessions === 3);
  assert.equal(r.memory.ratio, 1);
  assert.deepEqual(rep.verdict.met.filter((x) => x.startsWith('rust-generated/rust-hand')), ['rust-generated/rust-hand, fees, 100']);
  // Rattle and the native path are not run: never met, never missed.
  assert.equal(row(rep, 'rust-generated/rattle').status, 'not run');
  assert.equal(row(rep, 'native/rust-hand').status, 'not run');
  assert.equal(rep.verdict.status, 'incomplete');
  assert.match(renderReport(rep, MANIFEST), new RegExp(`sha256 ${MANIFEST.sha256}`));
});

test('report: a slower Thunder is missed, never met', () => {
  const slow = (id, s, k) => (id === 'rust-generated' ? 1100 : 1000) * jitter(k);
  const r = row(makeReport(MANIFEST, fakeRaw({ ns: slow })));
  assert.equal(r.status, 'missed');
  assert.ok(r.time.ratio > 1);
  assert.match(r.reason, /upper end of the 95% interval is 1\.\d+, above 1\.00/);
  // Equal on average, with noise: the upper end is above 1, so it is missed too (a tie is not a win).
  const tie = (id, s, k) => 1000 * (id === 'rust-generated' ? jitter(k) : jitter(k + 1));
  assert.equal(row(makeReport(MANIFEST, fakeRaw({ ns: tie }))).status, 'missed');
  // Faster, but more than 10% more memory: missed.
  const big = (id) => (id === 'rust-generated' ? 12 : 10) * 2 ** 20;
  const m = row(makeReport(MANIFEST, fakeRaw({ ns: faster, rss: big })));
  assert.equal(m.status, 'missed');
  assert.match(m.reason, /memory: 1\.20x, above 1\.10x/);
});

test('report: a wrong answer invalidates the row\'s timing, wherever it is, and the report checks answers itself', () => {
  // One wrong timed batch from the subject, in the last session.
  const raw = fakeRaw({ ns: faster });
  raw.sessions[2].cases[0].rounds[9].results['rust-generated'] = '0 above $20, $0.00 in fees';
  const r = row(makeReport(MANIFEST, raw));
  assert.equal(r.status, 'invalid');
  assert.equal(r.time, null, 'the times of a wrong version are not used');
  assert.match(r.reason, /Rust \(from Thunder\) gave a wrong answer \(100 items, session 3 \(timed batch\)/);
  // A wrong answer in the correctness run at another size, even with a raw file that claims it was right.
  const raw2 = fakeRaw({ ns: faster });
  Object.assign(raw2.correctness.find((c) => c.version === 'rust-generated' && c.size === 0), { got: { result: 'not it' }, ok: true });
  assert.equal(row(makeReport(MANIFEST, raw2)).status, 'invalid');
  // The baseline being wrong is no win for Thunder either.
  const raw3 = fakeRaw({ ns: faster });
  raw3.correctness.find((c) => c.version === 'rust-hand' && c.size === 1).got = { stops: 'crashed', status: 101 };
  const r3 = row(makeReport(MANIFEST, raw3));
  assert.equal(r3.status, 'invalid');
  assert.match(r3.reason, /Rust \(by hand\) gave a wrong answer/);
  // An expected stop must be a stop with exit 1.
  assert.equal(sameAnswer({ stops: 'x' }, { stops: 'y', status: 1 }), true);
  assert.equal(sameAnswer({ stops: 'x' }, { stops: 'y', status: 134 }), false);
  assert.equal(sameAnswer({ stops: 'x' }, { result: '0 kept' }), false);
  assert.equal(sameAnswer({ result: 'a' }, { stops: 'a', status: 1 }), false);
});

test('report: a missing competitor is unavailable or not run, never a Thunder win', () => {
  // Rust is not installed: both Rust versions unavailable.
  const noRust = fakeRaw({ ns: faster, builds: { 'rust-hand': { status: 'unavailable', reason: 'Rust (rustc and cargo) is not installed here' }, 'rust-generated': { status: 'unavailable', reason: 'Rust (rustc and cargo) is not installed here' } } });
  const rep = makeReport(MANIFEST, noRust);
  const r = row(rep);
  assert.equal(r.status, 'unavailable');
  assert.match(r.reason, /not installed/);
  assert.equal(row(rep, 'engine/rust-hand').status, 'unavailable');
  // Only the baseline missing, with a subject that would be very fast.
  const noBase = fakeRaw({ ns: (id) => (id === 'rust-generated' ? 1 : 1000), only: IDS.filter((id) => id !== 'rust-hand') });
  const rb = row(makeReport(MANIFEST, noBase));
  assert.equal(rb.status, 'unavailable');
  assert.equal(rb.time, null);
  // Not measured in the sessions although it built (left out with --only, or its process never started).
  const raw = fakeRaw({ ns: faster });
  for (const s of raw.sessions) { delete s.cases[0].workers['rust-hand']; for (const k of s.cases[0].rounds) delete k.ns['rust-hand']; }
  assert.equal(row(makeReport(MANIFEST, raw)).status, 'unavailable');
  // A target that refuses the program: unsupported, with the refusal.
  const refused = fakeRaw({ ns: faster, builds: { 'rust-generated': { status: 'unsupported', reason: 'thunder build --target rust refused it: line 3: ... [TC412]' } } });
  const ru = row(makeReport(MANIFEST, refused));
  assert.equal(ru.status, 'unsupported');
  assert.match(ru.reason, /TC412/);
  // A process that failed or timed out while timed.
  const crashed = fakeRaw({ ns: faster });
  crashed.sessions[1].cases[0].workers['rust-hand'] = { status: 'timeout', reason: 'a batch took longer than 120000 ms' };
  assert.equal(row(makeReport(MANIFEST, crashed)).status, 'timeout');
  // Rattle: the manifest says not run, so every Rattle row is not run whatever the data says.
  assert.ok(makeReport(MANIFEST, fakeRaw({ ns: faster })).rows.filter((x) => x.baseline === 'rattle').every((x) => x.status === 'not run'));
});

test('report: too few pairs or sessions, or memory not measured, is inconclusive even when faster', () => {
  assert.equal(row(makeReport(MANIFEST, fakeRaw({ ns: faster, sessions: 2, pairs: 20 }))).status, 'inconclusive');
  assert.equal(row(makeReport(MANIFEST, fakeRaw({ ns: faster, sessions: 3, pairs: 9 }))).status, 'inconclusive');
  const noMem = row(makeReport(MANIFEST, fakeRaw({ ns: faster, rss: () => null })));
  assert.equal(noMem.status, 'inconclusive');
  assert.match(noMem.reason, /memory was not measured/);
  // Correctness only: nothing timed, nothing decided.
  const check = fakeRaw({ sessions: 0 }); check.mode = 'check';
  const rep = makeReport(MANIFEST, check);
  assert.ok(rep.rows.length > 0 && rep.rows.every((x) => x.status === 'not run'));
  assert.equal(rep.verdict.met.length, 0);
});

test('report: sessions from separate launches merge, but never across manifests', () => {
  const one = (s) => { const r = fakeRaw({ ns: faster, sessions: 1 }); r.sessions[0].session = 1; return r; };
  const merged = makeReport(MANIFEST, [one(), one(), one()]);
  assert.equal(merged.sessions, 3);
  assert.equal(row(merged).status, 'met');
  assert.equal(row(merged).time.sessions, 3);
  assert.equal(row(makeReport(MANIFEST, [one(), one()])).status, 'inconclusive');
  assert.throws(() => mergeRaws([one(), fakeRaw({ sha: 'f'.repeat(64) })]), /different manifests/);
  assert.throws(() => makeReport(MANIFEST, fakeRaw({ sha: 'f'.repeat(64) })), /never compared/);
  const changed = clone(MANIFEST); changed.decision.memoryRatio = 5;
  assert.throws(() => makeReport(changed, fakeRaw()), /changed since it was frozen/);
});

test('pairedRatio: the same answer every time, an interval around the ratio, and pairs kept together', () => {
  const pairs = Array.from({ length: 30 }, (_, k) => ({ session: (k % 3) + 1, subject: 900 + k, baseline: 1000 + k }));
  const a = pairedRatio(pairs), b = pairedRatio(pairs);
  assert.deepEqual(a, b);
  assert.ok(a.lower <= a.ratio && a.ratio <= a.upper);
  assert.equal(a.pairs, 30); assert.equal(a.sessions, 3);
  // Each pair moves together: when every subject is exactly 0.9 of its baseline, every resample gives 0.9, however
  // much the baselines differ from pair to pair. (Resampling the two sides apart would give a wide interval.)
  const locked = Array.from({ length: 30 }, (_, k) => ({ session: (k % 3) + 1, subject: 0.9 * (k + 1) ** 3, baseline: (k + 1) ** 3 }));
  const l = pairedRatio(locked);
  assert.ok(Math.abs(l.lower - 0.9) < 1e-12 && Math.abs(l.upper - 0.9) < 1e-12);
});

test('fair.mjs --check on the engine and handwritten Python: right answers, nothing timed, nothing claimed', { timeout: 300000 }, () => {
  const r = fair('--check', '--only', 'engine,python-hand', '--workloads', 'fees,reservations', '--json');
  assert.equal(r.status, 0, r.stderr);
  const { report, raw } = JSON.parse(r.stdout);
  assert.equal(raw.mode, 'check');
  assert.equal(raw.manifest.sha256, MANIFEST.sha256);
  assert.deepEqual(raw.sessions, []);
  const ran = raw.correctness.filter((c) => c.version === 'engine');
  assert.equal(ran.length, 2 * MANIFEST.checkSizes.length);
  assert.ok(raw.correctness.every((c) => c.ok), JSON.stringify(raw.correctness.filter((c) => !c.ok)));
  assert.ok(report.rows.every((x) => x.status !== 'met' && x.status !== 'missed'));
  assert.equal(report.verdict.status, 'incomplete');
});
