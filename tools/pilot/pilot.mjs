#!/usr/bin/env node
// Compare a rule an app has today with the same rule in Thunder, beside the app and never inside it.
//   node tools/pilot/pilot.mjs <folder with pilot.mjs> [--random 2000] [--seed 1] [--json report.json] [--fast]
//
// The folder's pilot.mjs exports:
//   rule      the .thunder file            old(input)            the app's own answer, from the app's own code
//   ask       ({ rule, runtime }) => (input) => answer          the Thunder rule's generated TypeScript, behind a thin mapping
//   cases     [{ id, why, input, expected }]                    expected comes from the written rule, not from running the old code
//   thunder   (input, expected) => lines of a Thunder test      the same case, for the engine and all six languages
//   random    (pick) => input      smaller (input) => inputs    made-up inputs, and ways to make a failing one smaller
//   defect, harmless   { find, replace, why }                   two edits of a copy of the rule: one must be caught, one must not
//   undecided          optional { why, when(input) }            a difference with a known cause, for a person to decide. Never "ready"
// Exit code 0: ready for a person to review. 1: an answer is wrong or different, or a defect was missed. 2: something could not be checked.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { cpus, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildProject } from '../../compiler/src/core/project.mjs';
import { testEverywhere } from '../../compiler/src/core/everywhere.mjs';
import { COMPILER_VERSION } from '../../compiler/src/emit.mjs';

/** "@/lib/x" in an app's code, by the app's own tsconfig.json: the folders it can mean. */
const shortcuts = new Map();
function shortcut(name, from) {
  if (!from?.startsWith('file:') || from.includes('/node_modules/')) return [];
  for (let dir = dirname(fileURLToPath(from)); dir !== dirname(dir); dir = dirname(dir)) {
    const file = join(dir, 'tsconfig.json'); if (!shortcuts.has(file)) shortcuts.set(file, existsSync(file) ? parse(readFileSync(file, 'utf8')).compilerOptions ?? {} : null);
    const c = shortcuts.get(file); if (!c) continue;
    for (const [pattern, to] of Object.entries(c.paths ?? {})) { const [a, b] = pattern.split('*'); if (b === undefined ? name === pattern : name.startsWith(a) && name.endsWith(b)) return to.map((t) => pathToFileURL(resolve(dir, c.baseUrl ?? '.', t.replace('*', name.slice(a.length, name.length - (b?.length ?? 0))))).href); }
    return [];
  }
  return [];
}
/** tsconfig.json may have comments and a comma after the last item. */
const parse = (text) => JSON.parse(text.replace(/("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g, '$1').replace(/,(\s*[}\]])/g, '$1'));
const ENDS = ['', '.ts', '.tsx', '/index.ts'];

// An app's own TypeScript is written for its bundler: imports without ".ts", and shortcuts. Nothing else about loading changes.
registerHooks({ resolve(name, context, next) {
  try { return next(name, context); } catch (e) {
    for (const at of /^\.{1,2}\//.test(name) ? [name] : shortcut(name, context.parentURL)) for (const end of ENDS) try { return next(at + end, context); } catch { /* the next one */ }
    throw e;
  }
}, load(url, context, next) {
  // A .tsx file (a rule's file can import one) is turned into JavaScript by the app's own TypeScript.
  if (url.startsWith('file:') && url.endsWith('.tsx')) { const ts = createRequire(url)('typescript'); return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), { fileName: 'app.tsx', compilerOptions: { module: 99, target: 9, jsx: 4 } }).outputText }; }
  return url.startsWith('file:') && url.endsWith('.json') && !url.includes('/node_modules/') ? { format: 'module', shortCircuit: true, source: `export default ${readFileSync(fileURLToPath(url), 'utf8')};` } : next(url, context);
} });

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), show = (x) => JSON.stringify(x);
// Node says how it guessed an app file's module kind. That is about Node, not about the rule.
const warn = process.emitWarning; process.emitWarning = (w, ...more) => (/MODULE_TYPELESS|ExperimentalWarning/.test(`${more[0]?.code ?? more[1] ?? ''} ${more[0]?.type ?? more[0] ?? ''}`) ? undefined : warn.call(process, w, ...more));

/** The same numbers every time for a seed. */
export function picker(seed) {
  let s = seed >>> 0; const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { whole: (from, to) => from + Math.floor(next() * (to - from + 1)), one: (list) => list[Math.floor(next() * list.length)] };
}
const answer = (f, input) => { try { return f(structuredClone(input)); } catch (e) { return { stops: String(e.message ?? e).split('\n')[0] }; } };

let copies = 0;
/** The rule, changed or not, built in a folder of its own outside the app. */
async function candidate(p, dir, edit = null) {
  const at = join(dir, `copy-${++copies}`); cpSync(dirname(p.path), at, { recursive: true, filter: (f) => f === dirname(p.path) || f === p.path });
  const file = join(at, basename(p.path)); let text = readFileSync(file, 'utf8');
  if (edit) { if (text.split(edit.find).length !== 2) throw new Error(`"${edit.find}" must be in the rule exactly once`); text = text.replace(edit.find, edit.replace); writeFileSync(file, text); }
  const b = buildProject({ root: null, single: file, target: 'typescript' });
  if (!b.ok) throw new Error(b.results.flatMap((r) => r.diagnostics).map((d) => `line ${d.line}: ${d.message}`).join('\n'));
  const [rule, runtime] = await Promise.all([`${b.entryModule}.ts`, 'thunder_runtime.mjs'].map((f) => import(pathToFileURL(join(b.outDir, f)).href)));
  return { ask: p.ask({ rule, runtime }), file, text };
}

/** The smallest input (by the pilot's own steps) that still gives two different answers. */
function smallest(p, input, differs) { for (let again = true; again;) { again = false; for (const s of p.smaller?.(input) ?? []) if (differs(s)) { input = s; again = true; break; } } return input; }

export async function runPilot(folder, { random = 2000, seed = 1, fast = false } = {}) {
  const p = { ...(await import(pathToFileURL(join(folder, 'pilot.mjs')).href)) }; p.path = resolve(folder, p.rule);
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'thunder-pilot-')));
  try {
    const now = await candidate(p, dir), pick = picker(seed), inputs = Array.from({ length: random }, () => p.random(pick));
    const wrong = (f) => p.cases.map((c) => ({ id: c.id, why: c.why, input: c.input, expected: c.expected, got: answer(f, c.input) })).filter((c) => !same(c.got, c.expected));
    const old = (x) => answer(p.old, x), known = (x) => Boolean(p.undecided?.when(x)), apart = (ask) => (x) => !known(x) && !same(old(x), answer(ask, x)), differ = (ask) => inputs.filter(apart(ask));
    const caught = (ask) => { const cases = wrong(ask), others = differ(ask), from = cases[0]?.input ?? others[0]; if (from === undefined) return null;
      const least = smallest(p, from, apart(ask)); return { cases: cases.map((c) => c.id), random: others.length, smallest: { input: least, expected: old(least), got: answer(ask, least) } }; };
    const r = { schema: 'thunder-pilot-v1', app: p.app, rule: { file: p.rule, sha256: createHash('sha256').update(now.text).digest('hex') }, thunder: COMPILER_VERSION,
      cases: { total: p.cases.length, oldWrong: wrong(p.old), thunderWrong: wrong(now.ask) }, random: { total: random, seed, different: differ(now.ask).slice(0, 5).map((x) => { const s = smallest(p, x, apart(now.ask)); return { input: s, old: old(s), thunder: answer(now.ask, s) }; }) } };
    if (p.undecided) { const held = inputs.filter(known); r.random.undecided = { why: p.undecided.why, notCompared: held.length, different: held.filter((x) => !same(old(x), answer(now.ask, x))).length }; }
    // A defect put into a copy must be caught, and a rewording that changes nothing must not.
    const bad = await candidate(p, dir, p.defect), good = await candidate(p, dir, p.harmless), line = now.text.slice(0, now.text.indexOf(p.defect.find)).split('\n').length;
    r.defect = { ...p.defect, line, caught: caught(bad.ask) }; r.repaired = !caught((await candidate(p, dir)).ask); r.harmless = { ...p.harmless, flagged: caught(good.ask) };
    // The same cases on the engine and in six languages.
    if (!fast) { const file = join(dir, 'cases', basename(p.path)); cpSync(p.path, file); writeFileSync(file, `${now.text.trimEnd()}\n\n${p.cases.map((c) => `Test "${c.id}":\n${p.thunder(c.input, c.expected).map((l) => `  ${l}`).join('\n')}`).join('\n\n')}\n`);
      const e = testEverywhere({ root: null, single: file, cwd: dirname(file) }); if (e.problems) throw new Error(e.problems.map((d) => `line ${d.line}: ${d.message}`).join('\n'));
      r.languages = { tests: e.tests, complete: e.complete, agree: e.agree, each: e.targets.map(({ name, version, state, ran, why, differences }) => ({ name, version, state, ran, ...(why ? { why } : {}), ...(differences ? { differences } : {}) })) }; }
    // How long one answer takes, each on its own, after a warm-up.
    const time = (f) => { for (const x of inputs) answer(f, x); const t = inputs.map((x) => { const s = process.hrtime.bigint(); answer(f, x); return Number(process.hrtime.bigint() - s) / 1000; }).sort((a, b) => a - b); return { p50: +t[t.length >> 1].toFixed(2), p95: +t[Math.floor(t.length * 0.95)].toFixed(2) }; };
    r.microseconds = { old: time(p.old), thunder: time(now.ask), samples: random, node: process.versions.node, computer: cpus()[0]?.model };
    // Without Thunder: the old code answers as it did before any of this.
    const answers = () => createHash('sha256').update(show(inputs.map(old))).digest('hex'); const before = answers(); rmSync(dir, { recursive: true, force: true }); r.rollback = { oldAnswersUnchanged: before === answers() };
    const failed = r.cases.thunderWrong.length || r.random.different.length || !r.defect.caught || !r.repaired || r.harmless.flagged || !r.rollback.oldAnswersUnchanged || r.languages?.agree === false || r.languages?.tests.failed.length;
    r.status = failed ? 'not ready' : r.cases.oldWrong.length || r.random.undecided ? 'a person must decide: the app and the written rule differ' : r.languages?.complete ? 'ready for review' : 'incomplete';
    return r;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

export function renderPilot(r) {
  const L = [`${r.app}: ${r.rule.file}`, '', `Written cases   ${r.cases.total}: the app ${r.cases.total - r.cases.oldWrong.length} right, Thunder ${r.cases.total - r.cases.thunderWrong.length} right`];
  for (const [who, list] of [['the app', r.cases.oldWrong], ['Thunder', r.cases.thunderWrong]]) for (const c of list) L.push(`  ${c.id} (${c.why}): ${who} gives ${show(c.got)}, the rule says ${show(c.expected)}`);
  L.push(`Made-up inputs  ${(r.random.total - (r.random.undecided?.notCompared ?? 0)).toLocaleString('en-US')} (seed ${r.random.seed}): ${r.random.different.length ? 'DIFFERENT' : 'the same answer every time'}`);
  for (const d of r.random.different) L.push(`  ${show(d.input)}: app ${show(d.old)}, Thunder ${show(d.thunder)}`);
  if (r.random.undecided) { const u = r.random.undecided; L.push(`  Left for a person: ${u.notCompared} more, where the two differ ${u.different} time${u.different === 1 ? '' : 's'}. ${u.why}`); }
  const c = r.defect.caught; L.push(`Defect put in   line ${r.defect.line}, ${r.defect.why}: ${c ? `caught by ${c.cases.length} written cases and ${c.random} made-up inputs` : 'MISSED'}`);
  if (c) L.push(`  Smallest: ${show(c.smallest.input)}`, `  should be ${show(c.smallest.expected)}, was ${show(c.smallest.got)}`, `  Put right: ${r.repaired ? 'the same checks pass again' : 'STILL WRONG'}`);
  L.push(`Harmless change ${r.harmless.why}: ${r.harmless.flagged ? 'FLAGGED' : 'not flagged'}`);
  if (r.languages) { L.push(`Languages       engine: ${r.languages.tests.passed} of ${r.languages.tests.total}`); for (const t of r.languages.each) L.push(`  ${`${t.name} ${t.version ?? ''}`.trim().padEnd(26)} ${t.state}${t.ran ? ` (${t.ran})` : ''}`); }
  L.push(`Time per answer app ${r.microseconds.old.p50} µs (p95 ${r.microseconds.old.p95}), Thunder ${r.microseconds.thunder.p50} µs (p95 ${r.microseconds.thunder.p95})`, `Without Thunder the app's answers are ${r.rollback.oldAnswersUnchanged ? 'unchanged' : 'CHANGED'}`, '', `Status: ${r.status}`);
  return L.join('\n');
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), opt = (n, d) => { const i = a.indexOf(n); return i < 0 ? d : a.splice(i, 2)[1]; }, json = opt('--json'), random = Number(opt('--random', 2000)), seed = Number(opt('--seed', 1)), fast = a.includes('--fast');
  try { const r = await runPilot(resolve(a.find((x) => !x.startsWith('--')) ?? '.'), { random, seed, fast }); console.log(renderPilot(r)); if (json) writeFileSync(json, `${JSON.stringify(r, null, 2)}\n`); process.exitCode = r.status === 'ready for review' ? 0 : r.status === 'incomplete' ? 2 : 1; }
  catch (e) { console.error(`pilot: ${e.message}`); process.exitCode = 2; }
}
