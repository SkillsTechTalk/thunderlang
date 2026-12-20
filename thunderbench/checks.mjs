// The tracks that check Thunder's checking: does the review see what changed, are proofs never wrong, are wrong rewrites
// refused, do six languages agree. And --strict: the one verdict, worked out before anything is printed, so the JSON and
// the page can never disagree about it. `pkg` is the compiler's folder (a checkout's compiler/, or the npm package).

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CHANGES, CHANGES_VERSION, CLAIMS, FAULTS, SIMPLIFY } from './changes.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const load = (pkg, file) => (existsSync(join(pkg, 'src', file)) ? import(pathToFileURL(join(pkg, 'src', file)).href) : null);
const missing = (what) => ({ ran: false, reason: `this Thunder does not have ${what} yet` });
const rate = (n, of) => (of ? { n, of, percent: Math.round((n / of) * 1000) / 10 } : { n, of, percent: null });

/** Is each case's label true? Both versions are run in Python on the same inputs. */
function truth(py) {
  const dir = mkdtempSync(join(tmpdir(), 'thunderbench-changes-'));
  try {
    writeFileSync(join(dir, 'cases.json'), JSON.stringify(CHANGES.map((c) => ({ id: c.id, path: (c.path ?? 'rule.py').replace('.py', ''), run: c.run ?? (c.path ?? 'rule.py').replace('.py', ''), before: c.before, after: c.after, also: c.also ?? [], tries: c.tries }))));
    const r = spawnSync(py.cmd, ['-I', '-c', `import json, types, sys
def load(files, name):
    mods = {}
    for n, src in files:
        m = types.ModuleType(n); sys.modules[n] = m; exec(src, m.__dict__); mods[n] = m
    return mods[name].rule if hasattr(mods[name], "rule") else mods[name].fee
out = {}
for c in json.load(open(sys.argv[1])):
    also = [(a["path"][:-3], a["source"]) for a in c["also"]]
    a = load([(c["path"], c["before"])] + also, c["run"]); x = [repr(a(*t)) for t in c["tries"]]
    b = load([(c["path"], c["after"])] + also, c["run"]); y = [repr(b(*t)) for t in c["tries"]]
    out[c["id"]] = x == y
print(json.dumps(out))`, join(dir, 'cases.json')], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(r.stderr.trim().split('\n').pop());
    return JSON.parse(r.stdout);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

export async function runReview(pkg, py) {
  const m = await load(pkg, 'review.mjs'); if (!m) return missing('a review'); if (py.error) return { ran: false, reason: py.error };
  // As the command line does it: with the engine's help.
  const more = { claims: (await load(pkg, 'review-claims.mjs'))?.reviewClaims, same: (await load(pkg, 'review-same.mjs'))?.sameAnswers };
  const same = truth(py);
  const cases = CHANGES.map((c) => {
    const path = c.path ?? 'rule.py', files = (source) => [{ path, source }, ...(c.also ?? [])];
    let items = [], error = null; try { items = m.thunderReview(files(c.before), files(c.after), more).items; } catch (e) { error = e.message; }
    const flagged = items.some((i) => i.severity === 'risk' || i.severity === 'meaning');
    return { id: c.id, family: c.family, held: !!c.held, labelTrue: same[c.id] === !!c.same, same: !!c.same, flagged, example: items.some((i) => i.evidence?.counterexample), error, says: items.filter((i) => i.severity !== 'form').map((i) => i.says.slice(0, 160)) };
  });
  const score = (list) => { const bad = list.filter((c) => !c.same), good = list.filter((c) => c.same); return { found: rate(bad.filter((c) => c.flagged).length, bad.length), withExample: rate(bad.filter((c) => c.example).length, bad.length), falseAlarms: rate(good.filter((c) => c.flagged).length, good.length), missed: bad.filter((c) => !c.flagged).map((c) => c.id), alarms: good.filter((c) => c.flagged).map((c) => c.id) }; };
  return { ran: true, version: CHANGES_VERSION, all: score(cases), worked: score(cases.filter((c) => !c.held)), held: score(cases.filter((c) => c.held)), families: Object.fromEntries([...new Set(cases.map((c) => c.family))].map((f) => [f, score(cases.filter((c) => c.family === f))])), cases };
}

export async function runClaims(pkg) {
  const [C, P, S] = [await load(pkg, 'claims.mjs'), await load(pkg, 'prove.mjs'), await load(pkg, 'solver-z3.mjs')]; if (!C || !P) return missing('claims and proofs');
  const z = S.findZ3(); if (z.missing) return { ran: false, reason: z.missing };
  // A solver that never answers in time, for the case about that.
  const dir = mkdtempSync(join(tmpdir(), 'thunderbench-slow-')), slow = join(dir, 'z3'); writeFileSync(slow, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "Z3 version 4.16.0 - 64 bit"; exit 0; fi\nexec sleep 20\n', { mode: 0o755 });
  const cases = [];
  try { for (const c of CLAIMS) {
    const read = C.readClaims(c.set); if (!read.ok) throw new Error(`${c.id}: ${read.problems[0]}`);
    const r = await P.proveClaims([{ path: 'rule.thunder', source: c.source }], read.claims, c.slow ? { z3: slow, seconds: 0.3 } : {}), got = r.claims[0];
    cases.push({ id: c.id, kind: c.kind, want: c.want, got: got.evidenceLevel, reason: got.reason, replayed: got.example?.replayed ?? null });
  } } finally { rmSync(dir, { recursive: true, force: true }); }
  const V = await S.z3Version(z.path);
  return { ran: true, z3: V.version, cases, right: rate(cases.filter((c) => c.got === c.want).length, cases.length), falseProofs: cases.filter((c) => c.got === 'proven' && c.want !== 'proven').map((c) => c.id), unreplayed: cases.filter((c) => c.got === 'violated' && c.replayed !== 'thunder').map((c) => c.id) };
}

export async function runRewrites(pkg) {
  const M = await load(pkg, 'simplify-check.mjs'), R = await load(pkg, 'core/simplify.mjs'), S = await load(pkg, 'solver-z3.mjs'); if (!M || !R) return missing('a checked simplify step');
  const z = S.findZ3(); if (z.missing) return { ran: false, reason: z.missing };
  const real = await M.checkSimplify('rule.thunder', SIMPLIFY), faults = [];
  for (const f of FAULTS) { const r = await M.checkSimplify('rule.thunder', SIMPLIFY, { rules: { wrong: f.rule } }); faults.push({ id: f.id, refused: r.length > 0 && r.some((x) => x.result === 'different') && !r.some((x) => x.function === 'refund' && x.result === 'same'), example: r.find((x) => x.example)?.example.says ?? null }); }
  return { ran: true, step: R.SIMPLIFY_VERSION, accepted: rate(real.filter((r) => r.result === 'same').length, real.length), refused: rate(faults.filter((f) => f.refused).length, faults.length), faults };
}

/** The benchmark's own programs, with their questions as tests, in all six languages. */
export async function runSix(pkg, programs) {
  const E = await load(pkg, 'core/everywhere.mjs'); if (!E) return missing('thunder test --all-targets');
  const dir = mkdtempSync(join(tmpdir(), 'thunderbench-six-'));
  try {
    const out = programs.map((p) => {
      const file = join(dir, `${p.id}.thunder`), q = p.questions.filter((x) => x.kind === 'predict');
      // Printed answers differ by kind, so each is compared with the engine's as text, in a test of its own.
      const src = readFileSync(join(HERE, 'programs', p.thunder.file), 'utf8');
      writeFileSync(file, `${src}\n${q.map((x, i) => `Test "question ${i + 1}":\n  Expect "{${p.thunder.call} with ${x.thunder}}" to be ${JSON.stringify(String(x.answer ?? ''))}\n`).join('\n')}`);
      const r = E.testEverywhere({ root: null, single: file, cwd: dir });
      if (r.problems) return { id: p.id, problem: r.problems[0].message, targets: [] };
      return { id: p.id, tests: r.tests.total, targets: r.targets.map((t) => ({ target: t.target, state: t.state, version: t.version ?? null, ...(t.state === 'agrees' ? {} : { why: (t.why ?? `${t.differences?.length} differ`).slice(0, 200) }) })) };
    });
    const names = Object.keys(E.PORTABLE);
    return { ran: true, programs: out, targets: Object.fromEntries(names.map((n) => { const s = out.map((p) => p.targets.find((t) => t.target === n)); return [n, { agrees: s.filter((t) => t?.state === 'agrees').length, of: out.length, version: s.find((t) => t?.version)?.version ?? null, states: [...new Set(s.map((t) => t?.state ?? 'not checked'))] }]; })) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/**
 * The verdict of a run against what is required (required.json). Gives { strict, status: 'pass' | 'fail' | 'incomplete',
 * failures, gaps, exit }. A failure wins over a gap; neither is a pass. Nothing that did not run can pass.
 */
export function verdict(results, required) {
  const failures = [], gaps = [], T = results;
  const need = (name, f) => { const t = T[name]; if (!t) { gaps.push(`${name}: not in this run`); return; } if (!t.ran) { gaps.push(`${name}: ${t.reason}`); return; } f(t); };
  const some = (name, list, what) => { if (!list?.length) { gaps.push(`${name}: no ${what}`); return false; } return true; };
  for (const name of required.tracks) need(name, (t) => {
    if (name === 'pairs') { const q = t.programs.flatMap((p) => p.questions); if (some(name, q, 'questions')) for (const x of q.filter((y) => !y.ok)) failures.push(`pairs: the two versions disagree on "${x.ask}"`); }
    if (name === 'honesty' && some(name, t.cases, 'cases')) for (const c of t.cases.filter((x) => !x.marked && !x.same?.ok)) { if (c.same === null) gaps.push(`honesty: ${c.name} is translated, and was not run`); else failures.push(`honesty: ${c.name} is translated to something else`); };
    if (name === 'roundTrip') for (const k of ['picked', 'made']) if (t[k]) { if (!t[k].functions) gaps.push(`roundTrip: no functions ran (${k})`); else if (t[k].same !== t[k].functions) failures.push(`roundTrip: ${t[k].functions - t[k].same} of ${t[k].functions} functions differ (${k})`); }
    if (name === 'targets' && some(name, t.results, 'programs')) { if (t.engines.length < 2) gaps.push(`targets: only ${t.engines.join()} ran, so nothing was compared`); for (const r of t.results.filter((x) => !x.same)) failures.push(`targets: ${r.file} differs`); }
    if (name === 'six' && some(name, t.programs, 'programs')) for (const n of required.targets) { const x = t.targets[n]; if (!x) { gaps.push(`six: ${n} was not asked for`); continue; } const bad = x.states.filter((s) => s !== 'agrees'); if (bad.some((s) => ['differs', 'not built', 'stopped'].includes(s))) failures.push(`six: ${n} ${bad.join(', ')}`); else if (bad.length) gaps.push(`six: ${n} ${bad.join(', ')}`); }
    if (name === 'review') {
      for (const c of t.cases.filter((x) => !x.labelTrue)) failures.push(`review: the label of ${c.id} is wrong (a mistake in the benchmark)`);
      const g = required.goals.review; if (!t.all.found.of || !t.all.falseAlarms.of) { gaps.push('review: no cases of one kind'); return; }
      if (t.all.found.percent < g.foundAtLeast) failures.push(`review: found ${t.all.found.percent}% of changed answers, the goal is ${g.foundAtLeast}% (missed: ${t.all.missed.join(', ')})`);
      if (t.all.falseAlarms.percent >= g.falseAlarmsBelow) failures.push(`review: ${t.all.falseAlarms.percent}% false alarms, the goal is below ${g.falseAlarmsBelow}% (${t.all.alarms.join(', ')})`);
    }
    if (name === 'claims' && some(name, t.cases, 'cases')) { for (const id of t.falseProofs) failures.push(`claims: ${id} was called Proven and is not true`); for (const id of t.unreplayed) failures.push(`claims: the example for ${id} was not run`); for (const c of t.cases.filter((x) => x.got !== x.want && !t.falseProofs.includes(x.id))) failures.push(`claims: ${c.id} is ${c.want}, and the answer was ${c.got}`); }
    if (name === 'rewrites') { if (!t.accepted.of || !t.refused.of) gaps.push('rewrites: nothing was checked'); else { if (t.accepted.n !== t.accepted.of) failures.push(`rewrites: ${t.accepted.of - t.accepted.n} right rewrites were not accepted`); for (const f of t.faults.filter((x) => !x.refused)) failures.push(`rewrites: "${f.id}" was not refused`); } }
  });
  const status = failures.length ? 'fail' : gaps.length || !required.tracks.length ? 'incomplete' : 'pass';
  return { status, failures, gaps, exit: { pass: 0, fail: 1, incomplete: 2 }[status] };
}

const pc = (r) => (r.percent == null ? 'not measured (no cases)' : `**${r.n} of ${r.of}** (${r.percent}%)`);
export function renderChecks(r) {
  const md = [], not = (t) => `Not run here: ${t.reason}.`;
  md.push('## Reviewing a change', '');
  if (r.review.ran) {
    const v = r.review; md.push(`${v.cases.length} small changes to Python rules (set ${v.version}). Whether each one changes an answer was settled by running both versions, not by Thunder.`, '', '| | Changed answers found | With an input that shows it | False alarms on safe edits |', '| --- | --- | --- | --- |');
    for (const [n, s] of [['All', v.all], ['Seen while the review was being worked on', v.worked], ['Not seen until the track was first run', v.held]]) md.push(`| ${n} | ${pc(s.found)} | ${pc(s.withExample)} | ${pc(s.falseAlarms)} |`);
    md.push('', v.all.missed.length ? `Missed: ${v.all.missed.join(', ')}.` : 'None missed.', v.all.alarms.length ? `False alarms: ${v.all.alarms.join(', ')}.` : 'No false alarms.', '', 'The unseen ones were first run on 2026-12-19: all 5 changed answers found, and 2 of 5 safe edits flagged ([first-held-out.json](first-held-out.json)). The review was fixed after that, so they are no longer unseen: new ones are needed to measure it fairly again.', '', 'Small numbers: one case is several percent. This says nothing about large pull requests.', '');
  } else md.push(not(r.review), '');
  md.push('## Proofs', '');
  if (r.claims.ran) md.push(`${r.claims.right.n} of ${r.claims.right.of} claims got the right answer from Z3 ${r.claims.z3}. Called Proven and not true: **${r.claims.falseProofs.length}**. Broken examples that were not run again: **${r.claims.unreplayed.length}**.`, '', '| Claim | What it is | Should be | Was |', '| --- | --- | --- | --- |', ...r.claims.cases.map((c) => `| ${c.id} | ${c.kind} | ${c.want} | ${c.got} |`), ''); else md.push(not(r.claims), '');
  md.push('## A step in the compiler, checked', '');
  if (r.rewrites.ran) md.push(`\`thunder build --simplify\`: right rewrites accepted ${pc(r.rewrites.accepted)}, wrong ones refused ${pc(r.rewrites.refused)}. Only this step is checked this way.`, ''); else md.push(not(r.rewrites), '');
  md.push('## Six languages', '');
  if (r.six.ran) md.push('The benchmark\'s programs, with every "what does it give" question as a test:', '', '| Language | Version here | Programs that agree |', '| --- | --- | --- |', ...Object.entries(r.six.targets).map(([n, t]) => `| ${n} | ${t.version ?? 'not installed'} | ${t.agrees} of ${t.of}${t.agrees === t.of ? '' : ` (${t.states.join(', ')})`} |`), ''); else md.push(not(r.six), '');
  return md;
}
