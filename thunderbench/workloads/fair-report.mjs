// The fair comparison's report (thunderbench-fair-report v1): made only from the frozen manifest and the raw
// sessions fair.mjs saved, so it can be made again later from the same files (`fair.mjs report <raw.json> ...`).
//
// It is written so that it cannot give Thunder a false win:
//   - It checks every answer itself, against the expected answers frozen in the manifest. A version that gave one
//     wrong answer anywhere in a workload (in the correctness run or in any timed batch) makes every row of that
//     workload that uses it "invalid", and its times are never used.
//   - A version that could not run (a missing tool: "unavailable"; a target that refused the program: "unsupported";
//     a build or process that failed: "failed"; one that ran too long: "timeout") gives that status to the row,
//     never "met". An entry the manifest lists as not run (Rattle, a native path) is "not run".
//   - "met" needs at least the manifest's pairs and sessions, measured memory on both sides, the upper end of the
//     95% interval of subject time / baseline time at or below the time threshold, and the memory ratio at or below
//     the memory threshold. Anything less is "inconclusive"; a subject that is slower, or uses more memory, is "missed".
// Nothing here imports the compiler or runs anything.
import { createHash } from 'node:crypto';

export const REPORT_SCHEMA = 'thunderbench-fair-report';
export const REPORT_SCHEMA_VERSION = 1;
export const RAW_SCHEMA = 'thunderbench-fair-raw';
export const RAW_SCHEMA_VERSION = 1;

// ── the manifest's hash ─────────────────────────────────────────────────────────────────────────────────────────

/** JSON with every object's keys in sorted order, so the same manifest always gives the same text. */
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

/** The sha256 of the manifest without its own `sha256` field. */
export function manifestHash(manifest) {
  const { sha256: _, ...rest } = manifest;
  return createHash('sha256').update(canonical(rest)).digest('hex');
}

/** Whether the manifest is still the one that was frozen: its stored hash matches its content. */
export function checkManifest(manifest) {
  const actual = manifestHash(manifest);
  if (manifest.schema !== 'thunderbench-fair-manifest') return { ok: false, actual, problem: `this is not a fair-comparison manifest (schema ${JSON.stringify(manifest.schema)})` };
  if (!manifest.sha256) return { ok: false, actual, problem: 'the manifest has no sha256: it was never frozen' };
  if (manifest.sha256 !== actual) return { ok: false, actual, problem: `the manifest changed since it was frozen (stored sha256 ${manifest.sha256.slice(0, 12)}, content ${actual.slice(0, 12)}). Give it a new version and freeze it again (fair.mjs --freeze); results from different manifests are never compared` };
  return { ok: true, actual };
}

// ── statistics ──────────────────────────────────────────────────────────────────────────────────────────────────

/** A small seeded random number generator (mulberry32), so a report made twice from the same raw files is the same. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const quantile = (sorted, q) => { const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); };
const median = (xs) => quantile([...xs].sort((a, b) => a - b), 0.5);

/**
 * The ratio sum(subject) / sum(baseline) over paired batches, with a percentile bootstrap interval that keeps each
 * pair together and resamples within each session (so every resample has as many pairs from each session as the
 * data). pairs: [{ session, subject, baseline }] (ns).
 */
export function pairedRatio(pairs, { resamples = 2000, confidence = 0.95, seed = 1 } = {}) {
  const ratio = sum(pairs.map((p) => p.subject)) / sum(pairs.map((p) => p.baseline));
  const bySession = new Map();
  for (const p of pairs) { if (!bySession.has(p.session)) bySession.set(p.session, []); bySession.get(p.session).push(p); }
  const groups = [...bySession.values()];
  const rand = rng(seed), out = [];
  for (let b = 0; b < resamples; b++) {
    let s = 0, t = 0;
    for (const g of groups) for (let i = 0; i < g.length; i++) { const p = g[Math.floor(rand() * g.length)]; s += p.subject; t += p.baseline; }
    out.push(s / t);
  }
  out.sort((a, b) => a - b);
  const tail = (1 - confidence) / 2;
  return { ratio, lower: quantile(out, tail), upper: quantile(out, 1 - tail), pairs: pairs.length, sessions: groups.length, medianSubjectNs: median(pairs.map((p) => p.subject)), medianBaselineNs: median(pairs.map((p) => p.baseline)) };
}

// ── the report ──────────────────────────────────────────────────────────────────────────────────────────────────

/** Does a run's answer match the expected one? An expected stop must be a stop (exit 1), and nothing else. */
export function sameAnswer(expected, got) {
  if (!expected || !got) return false;
  if ('stops' in expected) return 'stops' in got && got.status === 1;
  return 'result' in got && got.result === expected.result;
}

/** One raw file, or several from separate launches (more sessions), as one: all must come from the same manifest. */
export function mergeRaws(raws) {
  if (!raws.length) throw new Error('no raw results to report');
  for (const r of raws) {
    if (r.schema !== RAW_SCHEMA) throw new Error(`not a fair-comparison raw result (schema ${JSON.stringify(r.schema)})`);
    if (r.manifest?.sha256 !== raws[0].manifest?.sha256) throw new Error(`these raw results come from different manifests (${raws[0].manifest?.sha256?.slice(0, 12)} and ${r.manifest?.sha256?.slice(0, 12)}): they are never compared`);
  }
  let n = 0;
  return {
    manifest: raws[0].manifest,
    labels: [...new Set(raws.map((r) => r.label).filter(Boolean))],
    dates: raws.map((r) => r.date),
    environments: raws.map((r) => r.environment),
    modes: [...new Set(raws.map((r) => r.mode))],
    builds: raws.map((r) => r.versions ?? {}),
    correctness: raws.flatMap((r) => r.correctness ?? []),
    // Sessions are numbered again across files, so two files' session 1 stay two sessions.
    sessions: raws.flatMap((r) => (r.sessions ?? []).map((s) => ({ ...s, session: ++n }))),
  };
}

const STATUS_ORDER = ['not run', 'unavailable', 'unsupported', 'failed', 'timeout', 'invalid'];

/** The rows: one per comparison, workload, and size class that was asked for. */
export function makeReport(manifest, rawOrRaws) {
  const raw = mergeRaws(Array.isArray(rawOrRaws) ? rawOrRaws : [rawOrRaws]);
  const m = checkManifest(manifest);
  if (!m.ok) throw new Error(m.problem);
  if (raw.manifest.sha256 !== manifest.sha256) throw new Error(`the raw results come from manifest ${raw.manifest.sha256?.slice(0, 12)}, not ${manifest.sha256.slice(0, 12)}: they are never compared`);
  const entries = Object.fromEntries(manifest.entries.map((e) => [e.id, e]));
  const workloads = Object.fromEntries(manifest.workloads.map((w) => [w.id, w]));
  const st = manifest.statistics, rule = manifest.decision;
  const expected = (w, size) => workloads[w].expected[String(size)];

  // Which workloads and sizes were measured (or asked for) in these files.
  const asked = new Map(); // `${w} ${size}` -> { workload, size, sizeClass }
  for (const s of raw.sessions) for (const c of s.cases) asked.set(`${c.workload} ${c.size}`, { workload: c.workload, size: c.size, sizeClass: c.sizeClass });
  // With no sessions (correctness only), a row for each size class that was checked.
  if (!raw.sessions.length) for (const r of raw.correctness) if (!asked.has(`${r.workload} ${r.size}`) && Object.values(manifest.sizeClasses).includes(r.size)) asked.set(`${r.workload} ${r.size}`, { workload: r.workload, size: r.size, sizeClass: Object.keys(manifest.sizeClasses).find((k) => manifest.sizeClasses[k] === r.size) });

  // A version's build status for a program, over every file: unsupported or failed anywhere wins over ready.
  const buildOf = (id, program) => {
    const seen = raw.builds.map((b) => b[id]?.programs?.[program] ?? (b[id] ? { status: b[id].status, reason: b[id].reason } : null)).filter(Boolean);
    for (const want of ['unsupported', 'failed']) { const x = seen.find((s) => s.status === want); if (x) return x; }
    if (seen.some((s) => s.status === 'ready')) return { status: 'ready' };
    return seen[0] ?? { status: 'unavailable', reason: 'it did not run here' };
  };

  // Every wrong answer, worked out here from the manifest, not taken from the raw file's own judgement.
  const wrong = new Map(); // `${id} ${w}` -> first reason
  const note = (id, w, why) => { if (!wrong.has(`${id} ${w}`)) wrong.set(`${id} ${w}`, why); };
  for (const r of raw.correctness) {
    const want = expected(r.workload, r.size);
    if (!want) { note(r.version, r.workload, `${r.size} items: the manifest has no expected answer for this size`); continue; }
    if (!sameAnswer(want, r.got)) note(r.version, r.workload, `${r.size} items: expected ${JSON.stringify(want)}, got ${JSON.stringify(r.got)}`);
  }
  for (const s of raw.sessions) for (const c of s.cases) for (const round of c.rounds ?? []) for (const [id, got] of Object.entries(round.results ?? {})) {
    const want = expected(c.workload, c.size);
    if (!want || want.result !== got) note(id, c.workload, `${c.size} items, session ${s.session} (timed batch): expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
  }

  const rows = [];
  for (const cmp of manifest.comparisons) for (const { workload: w, size, sizeClass } of [...asked.values()].sort((a, b) => a.workload.localeCompare(b.workload) || a.size - b.size)) {
    const wl = workloads[w];
    const row = { comparison: cmp.id, subject: cmp.subject, baseline: cmp.baseline, goal: !!cmp.goal, workload: w, split: wl.split, size, sizeClass, status: null, reason: null, time: null, memory: null };
    rows.push(row);
    const sides = [cmp.subject, cmp.baseline];
    // 1. Entries the manifest lists as not run here.
    const notRun = sides.map((id) => entries[id]).find((e) => !e || e.status === 'not run');
    if (notRun) { row.status = 'not run'; row.reason = notRun ? `${notRun.label}: ${notRun.reason}` : 'an entry that is not in the manifest'; continue; }
    // 2. Builds: a missing tool, a refused program, a failed build.
    const builds = sides.map((id) => [id, buildOf(id, wl.program)]);
    const bad = builds.filter(([, b]) => b.status !== 'ready').sort((a, b) => STATUS_ORDER.indexOf(a[1].status) - STATUS_ORDER.indexOf(b[1].status))[0];
    if (bad) { row.status = bad[1].status; row.reason = `${entries[bad[0]].label}: ${bad[1].reason ?? bad[1].status}`; continue; }
    // 3. A wrong answer anywhere in this workload invalidates its times.
    const wrongSide = sides.find((id) => wrong.has(`${id} ${w}`));
    if (wrongSide) { row.status = 'invalid'; row.reason = `${entries[wrongSide].label} gave a wrong answer (${wrong.get(`${wrongSide} ${w}`)}): its times are not used`; continue; }
    // 4. Processes that failed or ran out of time while being timed.
    const cases = raw.sessions.map((s) => ({ s, c: s.cases.find((c) => c.workload === w && c.size === size) })).filter((x) => x.c);
    const broken = cases.flatMap(({ s, c }) => sides.map((id) => [id, c.workers?.[id], s.session])).find(([, wk]) => wk && wk.status !== 'ok');
    if (broken) { row.status = broken[1].status === 'timeout' ? 'timeout' : 'failed'; row.reason = `${entries[broken[0]].label}, session ${broken[2]}: ${broken[1].reason ?? broken[1].status}`; continue; }
    // 5. The pairs: the same round, both sides measured.
    const pairs = cases.flatMap(({ s, c }) => (c.rounds ?? []).filter((r) => r.ns?.[cmp.subject] != null && r.ns?.[cmp.baseline] != null).map((r) => ({ session: s.session, subject: r.ns[cmp.subject], baseline: r.ns[cmp.baseline] })));
    if (!pairs.length) {
      const missing = sides.find((id) => !cases.some(({ c }) => c.workers?.[id]));
      row.status = missing && cases.length ? 'unavailable' : 'not run';
      row.reason = missing && cases.length ? `${entries[missing].label} was not measured in any session` : raw.modes.includes('full') ? 'no timed pairs for this case' : 'correctness only (--check): nothing was timed';
      continue;
    }
    row.time = pairedRatio(pairs, { resamples: st.bootstrap.resamples, confidence: st.bootstrap.confidence, seed: st.bootstrap.seed });
    const rss = (id) => { const xs = cases.map(({ c }) => c.workers?.[id]?.peakRssBytes).filter((x) => x != null && x > 0); return xs.length === cases.length && xs.length ? Math.max(...xs) : null; };
    const [rs, rb] = [rss(cmp.subject), rss(cmp.baseline)];
    row.memory = { subjectPeakRssBytes: rs, baselinePeakRssBytes: rb, ratio: rs != null && rb != null ? rs / rb : null };
    const enough = row.time.pairs >= st.minPairs && row.time.sessions >= st.minSessions;
    const timeMissed = row.time.upper > rule.timeRatioUpper95;
    const memMissed = row.memory.ratio != null && row.memory.ratio > rule.memoryRatio;
    if (!enough) { row.status = 'inconclusive'; row.reason = `${row.time.pairs} pairs over ${row.time.sessions} sessions; the rule needs at least ${st.minPairs} pairs over ${st.minSessions} sessions`; continue; }
    if (timeMissed || memMissed) {
      row.status = 'missed';
      row.reason = [timeMissed ? `time: the upper end of the 95% interval is ${row.time.upper.toFixed(3)}, above ${rule.timeRatioUpper95.toFixed(2)}` : null, memMissed ? `memory: ${row.memory.ratio.toFixed(2)}x, above ${rule.memoryRatio.toFixed(2)}x` : null].filter(Boolean).join('; ');
      continue;
    }
    if (row.memory.ratio == null) { row.status = 'inconclusive'; row.reason = 'time is within the rule, but peak memory was not measured on both sides in every session'; continue; }
    row.status = 'met';
    row.reason = `time: upper end ${row.time.upper.toFixed(3)} <= ${rule.timeRatioUpper95.toFixed(2)}; memory ${row.memory.ratio.toFixed(2)}x <= ${rule.memoryRatio.toFixed(2)}x`;
  }

  const counts = {};
  for (const r of rows) counts[r.status] = (counts[r.status] ?? 0) + 1;
  const complete = rows.length > 0 && rows.every((r) => r.status === 'met' || r.status === 'missed');
  return {
    schema: REPORT_SCHEMA, schemaVersion: REPORT_SCHEMA_VERSION,
    manifest: { version: manifest.version, sha256: manifest.sha256 },
    labels: raw.labels, dates: raw.dates, environments: raw.environments, sessions: raw.sessions.length,
    rule: { timeRatioUpper95: rule.timeRatioUpper95, memoryRatio: rule.memoryRatio, minPairs: st.minPairs, minSessions: st.minSessions },
    rows,
    wrongAnswers: [...wrong.entries()].map(([k, why]) => { const [id, w] = k.split(' '); return { version: id, workload: w, why }; }),
    verdict: { status: complete ? 'complete' : 'incomplete', counts, met: rows.filter((r) => r.status === 'met').map((r) => `${r.comparison}, ${r.workload}, ${r.size}`) },
  };
}

// ── the text ────────────────────────────────────────────────────────────────────────────────────────────────────

const ns = (x) => (x == null ? 'n/a' : x >= 1e8 ? `${(x / 1e6).toFixed(0)} ms` : x >= 1e6 ? `${(x / 1e6).toFixed(2)} ms` : x >= 1e3 ? `${(x / 1e3).toFixed(1)} µs` : `${x} ns`);

/** The readable report, made only from the report object. */
export function renderReport(rep, manifest) {
  const label = (id) => manifest.entries.find((e) => e.id === id)?.label ?? id;
  const L = [];
  L.push(`ThunderBench fair comparison: ${rep.labels.join('; ') || 'no label'}`);
  L.push(`manifest ${rep.manifest.version}, sha256 ${rep.manifest.sha256}`);
  for (const e of rep.environments) L.push(`  ${e.date ?? ''} ${e.os}, ${e.cpu}, ${e.cores} cores, ${e.memoryGB} GB; Node ${e.node}; Python ${e.python ?? 'not found'}; ${e.rustc ?? 'rustc not found'}; compiler ${e.compiler ?? '?'}; revision ${e.revision?.slice(0, 12) ?? '?'}${e.changed ? ' (with uncommitted changes)' : ''}; load ${e.loadAtStart?.join(' ')} -> ${e.loadAtEnd?.join(' ') ?? '?'}`);
  L.push(`Rule (frozen in the manifest): "met" needs the upper end of the 95% interval of subject time / baseline time <= ${rep.rule.timeRatioUpper95.toFixed(2)}, peak memory <= ${rep.rule.memoryRatio.toFixed(2)}x, and at least ${rep.rule.minPairs} pairs over ${rep.rule.minSessions} sessions. ${rep.sessions} sessions here.`);
  L.push('');
  let last = null;
  for (const r of rep.rows) {
    const mine = rep.rows.filter((x) => x.comparison === r.comparison);
    const same = mine.length > 1 && mine.every((x) => x.status === r.status && x.reason === r.reason && !x.time);
    if (same) {
      if (r.comparison !== last) { last = r.comparison; L.push(`${label(r.subject)} / ${label(r.baseline)}: all ${mine.length} rows ${r.status.toUpperCase()}: ${r.reason}`); }
      continue;
    }
    if (r.comparison !== last) { last = r.comparison; const c = manifest.comparisons.find((x) => x.id === r.comparison); L.push(`${label(r.subject)} / ${label(r.baseline)}${c?.goal ? '  (the brief\'s goal)' : ''}`); L.push(`  ${'workload'.padEnd(13)} ${'split'.padEnd(8)} ${'items'.padStart(7)} ${'status'.padEnd(13)} ${'ratio'.padStart(7)} ${'95% interval'.padStart(15)} ${'pairs'.padStart(6)} ${'median subject'.padStart(15)} ${'median base'.padStart(12)} ${'memory'.padStart(7)}`); }
    const t = r.time;
    L.push(`  ${r.workload.padEnd(13)} ${r.split.padEnd(8)} ${String(r.size).padStart(7)} ${r.status.toUpperCase().padEnd(13)} ${(t ? t.ratio.toFixed(3) : '-').padStart(7)} ${(t ? `${t.lower.toFixed(3)}-${t.upper.toFixed(3)}` : '-').padStart(15)} ${(t ? `${t.pairs}/${t.sessions}s` : '-').padStart(6)} ${(t ? ns(t.medianSubjectNs) : '-').padStart(15)} ${(t ? ns(t.medianBaselineNs) : '-').padStart(12)} ${(r.memory?.ratio != null ? `${r.memory.ratio.toFixed(2)}x` : '-').padStart(7)}`);
    if (r.status !== 'met' && r.status !== 'missed') L.push(`      ${r.reason}`);
  }
  L.push('');
  if (rep.wrongAnswers.length) { L.push('Wrong answers (their times are not used):'); for (const x of rep.wrongAnswers) L.push(`  ${label(x.version)}, ${x.workload}: ${x.why}`); L.push(''); }
  const c = rep.verdict.counts;
  L.push(`Rows: ${Object.entries(c).map(([k, v]) => `${v} ${k}`).join(', ')}.`);
  L.push(rep.verdict.status === 'complete' ? 'Every row was decided (met or missed).' : 'Incomplete: not every row could be decided; a row that is not "met" is never a Thunder win.');
  L.push(rep.verdict.met.length ? `Met: ${rep.verdict.met.join('; ')}.` : 'No row met the rule.');
  L.push('Ratio = total subject time / total baseline time over paired batches (below 1 means the subject took less time). Memory = largest peak resident size of the subject\'s process over the sessions / the baseline\'s. These numbers describe this machine at this time; they are not a ranking of languages.');
  return L.join('\n');
}

