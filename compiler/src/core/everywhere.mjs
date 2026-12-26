// thunder test <file|dir> --all-targets: the same tests on the Thunder engine and in every language Thunder writes, and
// what each one answered. Nothing is written to the project: the generated code goes to a temporary folder.
//
// Every target ends in exactly one state, so a check that did not happen is never counted as one that passed:
//   agrees         ran every test, with the same results as the Thunder engine
//   differs        ran, and at least one result is not the engine's (each is listed with both answers)
//   refused        this program uses something the target can't do; the compiler says what
//   not built      the generated code did not compile
//   stopped        it ran, and ended before it reported every test
//   took too long  stopped after the time limit
//   not installed  the language's tools are not on this computer; nothing was checked
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { buildProject, findPython, missingPythonModules, pythonStart } from './project.mjs';
import { testWithEngine } from './engine.mjs';
import { runTypeScript, typescriptRunner } from './typescript-run.mjs';
import { runCSharp, findDotnet } from './csharp-run.mjs';
import { runJava, findJava } from './java-run.mjs';
import { runGo, goToolchain } from './go-run.mjs';
import { runRust, rustToolchain } from './rust-run.mjs';
import { COMPILER_VERSION } from '../emit.mjs';
import { checkAtOnce, sharedEffects } from './targets-at-once.mjs';

export const EVERYWHERE_SCHEMA = 'thunder-targets-v1';
export const PORTABLE = { __proto__: null, python: 'Python', typescript: 'TypeScript', csharp: 'C#', java: 'Java', go: 'Go', rust: 'Rust' };

const sources = (dir, ext, under = '') => readdirSync(join(dir, under), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(dir, ext, join(under, e.name)) : e.name.endsWith(ext) ? [join(under, e.name)] : []));
// How each language's tools are found, and its tests run. `version` is what the report names.
const TOOLS = {
  python: { find: findPython, run: (dir, { near, ...o }) => spawnSync(findPython().cmd, pythonStart(dir, 'run_tests.py', near ? o.cwd : null), { ...o, encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' } }) },
  typescript: { find: () => { const r = typescriptRunner(); return r.error ? r : { version: `Node ${process.versions.node}` }; }, run: (dir, o) => runTypeScript(dir, 'run_tests.ts', o) },
  csharp: { find: findDotnet, run: (dir, o) => runCSharp(dir, { tests: true, ...o }) },
  java: { find: () => { const j = findJava(); if (j.error) return j; const v = spawnSync(j.java, ['-version'], { encoding: 'utf8' }); return { ...j, version: /version "([^"]+)"/.exec(`${v.stderr}${v.stdout}`)?.[1] ?? '' }; }, run: (dir, o) => runJava(dir, sources(dir, '.java'), 'RunTests', o) },
  go: { find: goToolchain, run: (dir, o) => runGo(dir, { tests: true, ...o }) },
  rust: { find: () => { const r = rustToolchain(); return r.error ? r : { version: /\d+\.\d+\.\d+/.exec(r.version)?.[0] ?? r.version }; }, run: (dir, o) => runRust(dir, { tests: true, ...o }) },
};

/** What a run said about each test: [{ title, passed, said }] (the same two lines on every target). */
function results(stdout) {
  const out = [], lines = String(stdout ?? '').replaceAll('\r\n', '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^(PASS|FAIL) {2}(.+) \((.+), line (\d+)\)$/.exec(lines[i]);
    if (!m) continue;
    const said = []; while (m[1] === 'FAIL' && /^ {6}\S/.test(lines[i + 1] ?? '')) said.push(lines[++i].trim());
    out.push({ title: m[2], file: m[3], line: Number(m[4]), passed: m[1] === 'PASS', said: said.join(' ') });
  }
  return out;
}

/**
 * Check one language: build its code into ctx.dir/<target>, run its tests, and compare each answer with the Thunder
 * engine's (ctx.expected). Plain data in and out, so a job in another process can run it (targets-at-once.mjs).
 */
export function checkTarget(ctx, target, change = null) {
  const { root, single, dir, timeout, expected, total, path } = ctx;
  const at = { target, name: PORTABLE[target], command: `thunder test ${path} --target ${target}` };
  const tool = TOOLS[target].find();
  if (tool.error) return { ...at, state: 'not installed', why: tool.error };
  Object.assign(at, { version: tool.version });
  let build;
  try { build = buildProject({ root, single, includeTests: true, target, out: join(dir, target) }); } catch (e) { return { ...at, state: 'refused', why: e.message }; }
  if (!build.ok) { const d = build.results.flatMap((r) => r.diagnostics)[0]; return { ...at, state: 'refused', why: `${d.message}  [${d.code}]` }; }
  let near = false;
  if (target === 'python') { const gone = missingPythonModules(tool, build.results, build.outDir, build.base); if (gone.length) return { ...at, state: 'not installed', why: `The Python module "${gone[0].module}" is not installed.` }; near = !!gone.near; }
  change?.(target, build.outDir);
  const r = TOOLS[target].run(build.outDir, { cwd: build.base, timeout, ...(near ? { near } : {}) });
  const said = `${r.stderr ?? ''}`.trim();
  if (r.error?.code === 'ETIMEDOUT' || r.signal === 'SIGTERM') return { ...at, state: 'took too long', why: `Stopped after ${timeout / 1000} seconds.` };
  const got = results(r.stdout);
  if (!got.length && total) return { ...at, state: r.buildFailed || typeof r.error === 'string' ? 'not built' : 'stopped', why: said.split('\n').slice(0, 12).join('\n') || `Ended with status ${r.status} and no results.` };
  const differences = expected.map((e) => ({ e, g: got.find((x) => x.file === e.file && x.line === e.line && x.title === e.title) })).filter(({ e, g }) => !g || g.passed !== e.passed || g.said !== e.said)
    .map(({ e, g }) => ({ test: e.title, file: e.file, line: e.line, thunder: e.passed ? 'passes' : e.said, here: !g ? 'no result' : g.passed ? 'passes' : g.said || /^.*(?:Error|Exception|panic)\b.*$/m.exec(said)?.[0].trim() || 'stopped with no answer' }));
  if (got.length < total) return { ...at, state: 'stopped', why: said || `Only ${got.length} of ${total} tests reported a result.`, differences };
  // A library of this language runs only here, so the Thunder engine had no answer to compare with. That is not agreement.
  if (expected.length < total) return { ...at, state: 'not compared', ran: got.length, why: `${got.filter((g) => g.passed).length} of ${total} test${total === 1 ? '' : 's'} pass here. The Thunder engine could not run this program, so there is no second answer to compare with.` };
  return { ...at, state: differences.length ? 'differs' : 'agrees', ran: got.length, ...(differences.length ? { differences } : {}) };
}

/**
 * Run the tests of a file or a project everywhere. `targets` limits the languages; `timeout` is per language, in
 * milliseconds; `change(target, dir)` may alter the generated code before it runs (how Thunder's own tests check that a
 * wrong target is caught). `jobs` (thunder test --jobs): check up to that many languages at the same time.
 * Gives { schema, thunder, program, engine, targets, tests, agree, complete }, and `jobs` when it was given.
 */
export function testEverywhere({ root, single = null, targets = Object.keys(PORTABLE), timeout = 120000, change = null, cwd = process.cwd(), jobs = null, buildTime = undefined }) {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-targets-'));
  try {
    const here = buildProject({ root, single, includeTests: true, write: false, engine: 'thunder' });
    if (!here.ok) return { schema: EVERYWHERE_SCHEMA, thunder: COMPILER_VERSION, problems: here.results.flatMap((r) => r.diagnostics.map((d) => ({ ...d, file: relative(cwd, r.path) }))), targets: [], agree: false, complete: false };
    const program = here.results.map((r) => ({ file: relative(here.base, r.path), sha256: createHash('sha256').update(readFileSync(r.path)).digest('hex') }));
    const ran = testWithEngine({ results: here.results, cwd: here.base });
    const expected = results(ran.stdout);
    const total = here.results.reduce((n, r) => n + r.info.tests.length, 0);
    const path = relative(cwd, single ?? root) || '.';
    const ctx = { root, single, dir, timeout, expected, total, path, names: { ...PORTABLE } };
    // --jobs: the languages at the same time, each in a process of its own (targets-at-once.mjs). Never with `change`,
    // a function that can't be sent to another process, and never when the program reaches something every language shares.
    const shared = jobs > 1 ? sharedEffects(here.results, here.base) : [];
    const atOnce = jobs > 1 && !change && !shared.length && targets.length > 1;
    const did = atOnce ? checkAtOnce(ctx, targets, jobs, { buildTime }) : null;
    const report = did ? did.targets : targets.map((target) => checkTarget(ctx, target, change));
    return {
      schema: EVERYWHERE_SCHEMA, thunder: COMPILER_VERSION, program,
      tests: { total, passed: expected.filter((t) => t.passed).length, failed: expected.filter((t) => !t.passed) },
      targets: report,
      // agree: no language answered differently. complete: every language was really checked.
      agree: !report.some((t) => ['differs', 'not built', 'stopped', 'took too long'].includes(t.state)), complete: report.every((t) => t.state === 'agrees'),
      // Only with --jobs: how the languages were run, and why not at once. (Without it the report is as it always was.)
      ...(jobs != null ? { jobs: { asked: jobs, atOnce, ...(shared.length ? { shared } : {}), ...(change && jobs > 1 ? { why: 'a change to the generated code is made in this process' } : {}), ...(did ? { timing: did.timing } : {}) } } : {}),
    };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** One answer that came out wrong, followed from the input to the line it came from. The rest are counted. */
function followed(t) {
  const d = t.differences.find((x) => x.where), w = d.where, more = t.differences.length - 1, L = [];
  L.push(`  When ${d.input}:`, `    Thunder: ${d.moves?.thunder ?? d.thunder}`, `    ${`${t.name}:`.padEnd(8)} ${d.moves?.here ?? d.here}`);
  if (d.moves) L.push(`    ${t.name} gives ${d.here}`);
  for (const c of d.breaks) L.push(`    Breaks ${c.id}: ${c.says}`);
  const at = (x) => `${x.file}, line ${x.line}`, code = (x, sign) => x.map((l) => `      ${sign} ${l}`);
  if (w.by === 'edit') {
    L.push(`  Where it comes from: the ${t.name} was changed after Thunder wrote it. The rule is not the problem.`);
    for (const e of w.edits) { L.push(`    ${at(e)}`, ...code(e.was, '-'), ...code(e.now, '+')); if (e.thunder) L.push(`    made from ${at(e.thunder)}`, `        ${e.thunder.text}`); }
    L.push('  What to do: build it again. If the change was meant, make it in the Thunder file, where the claims check it.');
  } else {
    L.push(w.by === 'generator' ? `  Where it comes from: Thunder wrote ${t.name} that answers differently. This is a fault in Thunder, not in your rule: please report it.` : `  Where it comes from: not settled. The ${t.name} was changed, and the code Thunder writes could not be run to compare.`);
    if (w.thunder) L.push(`    ${at(w.thunder)}`, `        ${w.thunder.text}`);
    for (const c of w.code.slice(0, 3)) L.push(`    becomes ${at(c)}`, ...code([c.text], ' '));
  }
  if (more) L.push(`  ${more} more input${more === 1 ? '' : 's'} answer${more === 1 ? 's' : ''} differently.`);
  return L;
}

/** The report in words, one line per language. */
export function renderEverywhere(r) {
  const L = [], n = r.tests.total, s = (k) => (k === 1 ? '' : 's');
  L.push(r.tests.passed + r.tests.failed.length < n ? 'Thunder engine   could not run this program' : `Thunder engine   ${r.tests.passed} of ${n} test${s(n)} pass${r.tests.passed === 1 && n === 1 ? 'es' : ''}`);
  for (const t of r.tests.failed) L.push(`  FAIL  ${t.title} (${t.file}, line ${t.line}): ${t.said}`);
  for (const t of r.targets) {
    if (t.built) L.push(`${t.name}, the code in ${t.built}`);
    L.push(`${`${t.name}${t.version ? ` ${t.version.replace(/^Node /, '(Node ')}${/^Node /.test(t.version) ? ')' : ''}` : ''}`.padEnd(26)} ${t.state}${t.state === 'agrees' ? ` (${t.ran} test${s(t.ran)} ran)` : ''}`);
    if (t.why) L.push(...t.why.split('\n').slice(0, 6).map((x) => `  ${x}`));
    if (t.proof?.evidenceLevel === 'proven') L.push(`  Proven: ${t.proof.file} answers as the rule does, for every input.`);
    else if (t.proof?.reason && !t.why) L.push(`  Not proved for every input: ${t.proof.reason}${t.proof.file ? ` (${t.proof.file}${t.proof.line ? `, line ${t.proof.line}` : ''})` : ''}`);
    if (t.differences?.some((d) => d.where)) { L.push(...followed(t)); continue; }
    for (const d of t.differences ?? []) L.push(`  ${d.test} (${d.file}, line ${d.line})`, `    Thunder: ${d.thunder}`, `    ${t.name}: ${d.here}`);
    if (t.differences?.length && t.command) L.push(`  See it: ${t.command}`);
  }
  const agrees = r.targets.filter((t) => t.state === 'agrees').length, unchecked = r.targets.filter((t) => ['not installed', 'refused', 'out of date', 'not compared'].includes(t.state)).length;
  L.push('', r.complete ? `${agrees === 1 ? `${r.targets[0].name}` : `All ${agrees} languages`} gave the Thunder engine's answer on every test.`
    : `${agrees} of ${r.targets.length} languages gave the Thunder engine's answer on every test${r.agree ? '' : '; at least one did not'}${unchecked ? `; ${unchecked} not checked` : ''}.`,
  r.targets.length && r.targets.every((t) => t.proof?.evidenceLevel === 'proven') ? 'Proven covers every input above. It relies on the small runtime next to the code, and on the language itself.'
    : r.targets.some((t) => t.proof) ? 'Where it does not say Proven, this covers the inputs that ran, not every possible input.' : 'This covers the tests that ran, not every possible input (for that: thunder prove).');
  if (r.jobs) L.push(...jobsWords(r.jobs, r.targets.length));
  return L.join('\n');
}

/** What --jobs did, in words: which languages were checked at the same time, or why they were checked one at a time. */
export function jobsWords(j, n) {
  if (j.atOnce) return [`--jobs ${j.asked}: the ${n} languages were checked at the same time, up to ${Math.min(j.asked, n)} at once, each in a process of its own. The program itself still ran one step at a time.`];
  if (j.shared?.length) return [`--jobs ${j.asked}: the languages were checked one at a time. Every language runs in the same folder, and this program could reach the same thing from two of them:`,
    ...j.shared.map((x) => `  it ${x.what} (${x.file}${x.line ? `, line ${x.line}` : ''})`)];
  return [`--jobs ${j.asked}: the languages were checked one at a time${j.why ? `: ${j.why}` : n < 2 ? ', as there is only one' : ''}.`];
}
