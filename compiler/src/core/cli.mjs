// The Thunder Core commands: thunder new | run | build | test | check | format.
//
// When does a command mean Thunder Core (and not a mission .thunder file)? Deterministically, never by guessing:
//   - thunder new <dir>                       always creates a Thunder Core project (missions: thunder init <Name>)
//   - no file given, and a thunder.toml is in this folder or above it
//   - the file is a folder that holds a thunder.toml, or a .thunder file under one
//   - --core is given (a single file with no project)
//   - --mission is given: never Core
//   - otherwise, a .thunder file whose first line cannot start a mission (fileKind in kind.mjs)
// Everything else falls through to the mission commands, unchanged.

import { sharing, renderSharing } from './sharing.mjs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { resolve, relative, join, basename, dirname } from 'node:path';
import { checkLanguage } from './project-root.mjs';
import { findProjectRoot, buildProject, findPython, runPython, missingPythonModules, missingPythonModuleText, newProject, loadProject, TARGETS, TARGET_NAMES } from './project.mjs';
import { leftOver } from './stale-files.mjs';
import { runTypeScript, missingPackages } from './typescript-run.mjs';
import { runCSharp, csharpFile } from './csharp-run.mjs';
import { runRust, releaseRust, rustModule } from './rust-run.mjs';
import { runGo, goFile } from './go-run.mjs';
import { runJava } from './java-run.mjs';
import { javaClassName } from './target-java.mjs';
import { formatDiagnostic } from './diagnostics.mjs';
import { formatCore } from './format.mjs';
import { parseCore } from './parser.mjs';
import { seedFrom } from './index.mjs';
import { filesUsed } from './files.mjs';
import { paint, paintThunder, useColor } from '../term.mjs';
import { runWithEngine, testWithEngine, serveWithEngine, recordWithEngine, ENGINES } from './engine.mjs';
import { screenApp, screenOutline, runInProcess } from './engine-core.mjs';
import { testWithClaims, hasClaims, renderWatched } from './claims-watch.mjs';
import { hasScreens } from './target-react.mjs';
import { reactStart } from './react-run.mjs';
import { testEverywhere, renderEverywhere } from './everywhere.mjs';
import { defaultJobs } from './targets-at-once.mjs';
import { COMPILER_VERSION } from '../emit.mjs';
import { fileKind, firstCodeLine, LANGUAGE_VERSION } from './kind.mjs';

/** The format of a Time Machine recording (thunder run --record, thunder replay). */
export const TIME_MACHINE_SCHEMA = 'thunder-time-machine-v1';

export const CORE_COMMANDS = new Set(['new', 'run', 'build', 'test', 'check', 'format', 'fmt']);

function parse(argv) {
  const a = { _: [], core: false, json: false, write: false, check: false, force: false, mission: false, engine: null, target: null };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === '--target') a.target = argv[++i] ?? '';
    else if (x.startsWith('--target=')) a.target = x.slice('--target='.length);
    else if (x === '--engine') a.engine = argv[++i] ?? '';
    else if (x === '--port') a.port = argv[++i] ?? '';
    else if (x.startsWith('--port=')) a.port = x.slice('--port='.length);
    else if (x === '--record') a.record = argv[++i] ?? '';
    else if (x.startsWith('--record=')) a.record = x.slice('--record='.length);
    else if (x.startsWith('--engine=')) a.engine = x.slice('--engine='.length);
    else if (x === '--core') a.core = true;
    else if (x === '--json') a.json = true;
    else if (x === '--write' || x === '-w') a.write = true;
    else if (x === '--check') a.check = true;
    else if (x === '--strict') a.strict = true;
    else if (x === '--all-targets') a.everywhere = true;
    else if (x === '--jobs') a.jobs = /^\d+$/.test(argv[i + 1] ?? '') ? argv[++i] : '';
    else if (x.startsWith('--jobs=')) a.jobs = x.slice('--jobs='.length);
    else if (x === '--simplify') a.simplify = true;
    else if (x === '--sharing') a.sharing = true;
    else if (x === '--force') a.force = true;
    else if (x === '--mission') a.mission = true;
    else if (x === '--run') a.run = true;
    else if (x === '--release') a.release = true;
    else if (x === '--out') a.out = argv[++i] ?? '';
    else if (x.startsWith('--out=')) a.out = x.slice('--out='.length);
    else if (x.startsWith('--')) { a.other = true; a.unknown ??= x; }
    else a._.push(x);
  }
  return a;
}

/** Does the program answer requests (When someone calls …)? Then thunder run keeps it running until stopped. */
const answersRequests = (build) => !!build.entry && (build.entry.info.endpoints ?? []).some((f) => !build.entry.info.imported?.has(f));

/** The known option closest to a mistyped one (one or two letters off), or null. */
function closestOption(said, known) {
  const dist = (x, y) => { const d = Array.from({ length: y.length + 1 }, (_, j) => j); for (let i = 1; i <= x.length; i++) { let prev = d[0]; d[0] = i; for (let j = 1; j <= y.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (x[i - 1] === y[j - 1] ? 0 : 1)); prev = t; } } return d[y.length]; };
  let best = null, bestD = 3;
  for (const k of known) { const dd = dist(said, k); if (dd < bestD) { bestD = dd; best = k; } }
  return best;
}

/** The folders a project keeps its programs and tests in, as thunder.toml names them. */
function sourceFolders(root) { try { const c = loadProject(root); return [c.src, c.tests].map((d) => relative(root, resolve(root, d))); } catch { return ['src', 'tests']; } }

/** Decide whether this invocation is a Thunder Core one: { root, file } or null. */
export function coreTarget(cmd, argv, cwd = process.cwd()) {
  if (!CORE_COMMANDS.has(cmd)) return null;
  const a = parse(argv);
  if (cmd === 'new') return a.mission || a._.length === 0 || a.other ? null : { new: a._[0] };
  // After an option Thunder doesn't know, the first word may be that option's value: the file is the one that ends in .thunder.
  const file = (a.other && a._.find((x) => x.endsWith('.thunder'))) || a._[0];
  if (!file) { const root = findProjectRoot(cwd); return root && !a.other ? { root, file: null } : null; }
  const p = resolve(cwd, file);
  // Inside a project, its own name means the project: in hello/, `thunder run hello` runs hello.
  if (!existsSync(p)) {
    const here = findProjectRoot(cwd);
    if (here && !a.other && file === basename(here)) return { root: here, file: null };
  }
  // "." in a project, or in its src/ or tests/, is the project. (A folder beside them may hold missions: those commands read it.)
  if (file === '.' && !a.other) {
    const here = findProjectRoot(cwd);
    if (here && (cmd === 'run' || ['', ...sourceFolders(here)].includes(relative(here, cwd)))) return { root: here, file: null };
  }
  if (existsSync(p) && statSync(p).isDirectory()) { const root = existsSync(join(p, 'thunder.toml')) ? p : null; return root ? { root, file: null } : null; }
  if (!file.endsWith('.thunder')) return null;
  const root = findProjectRoot(p);
  if (root || a.core) return { root, file: p };
  if (a.mission) return null;
  // No project and no flag: the file itself says. A mission always starts with a mission keyword.
  // A file with no steps yet (empty, or only notes) runs as an empty program: a mission needs its subject line.
  try { const src = readFileSync(p, 'utf8'); if (fileKind(src).kind === 'program' || !firstCodeLine(src)) return { root: null, file: p }; } catch { /* unreadable: the mission commands say so */ }
  return null;
}

const say = (s = '') => process.stdout.write(`${paint(s)}\n`);
const warn = (s = '') => process.stderr.write(`${s}\n`);

/** Holes (TC120) are not mistakes: a draft is counted and named apart from the problems to fix. */
const holeCount = (build) => build.results.reduce((k, r) => k + r.diagnostics.filter((d) => d.code === 'TC120').length, 0);
function problemWords(n, holes) {
  const fix = n - holes;
  const p = `${fix} problem${fix === 1 ? '' : 's'}`;
  return holes ? `${p} and ${holes} hole${holes === 1 ? '' : 's'}` : p;
}

/** Which functions have a simpler form that Z3 proved the same (simplify-check.mjs, in a process of its own). */
function provedSimpler(t) {
  const files = buildProject({ root: t.root, single: t.file, write: false }).results.filter((r) => r.kind === 'src' && r.ok).map((r) => r.path);
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('../simplify-check.mjs', import.meta.url)), t.root ?? dirname(t.file), ...files], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  let said = {}; try { said = JSON.parse(r.stdout); } catch { throw new Error(`--simplify could not check the functions: ${(r.stderr || 'it ended without an answer').trim().split('\n').at(-1)}`); }
  const checks = Object.entries(said).flatMap(([file, list]) => list.map((c) => ({ file, ...c })));
  return { checks, accepted: new Map(files.map((f) => [f, new Set(checks.filter((c) => c.file === f && c.result === 'same').map((c) => c.function))])) };
}
function simplerWords(checks) {
  if (!checks.length) return ['--simplify: nothing to simplify.'];
  return checks.map((c) => (c.result === 'same' ? `--simplify: ${c.function} is simpler (${c.rewrites} change${c.rewrites === 1 ? '' : 's'}). Proven: it answers the same for every input.`
    : `--simplify: ${c.function} was built as written. ${c.result === 'different' ? `The simpler form answers differently when ${c.example.says}. This is a problem in Thunder: please report it.` : c.reason}`));
}

/**
 * thunder-build.json, next to the generated code: what it was made from and with. The same source, compiler, and target
 * give the same file, byte for byte (no times, no folders), so it can be compared or kept.
 */
function writeRecord(build, checks = null) {
  const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
  const uses = build.results.flatMap((r) => (r.info.modules ?? []).map((m) => ({ from: m.ecosystem ?? 'python', name: m.package ?? m.module, ...(m.version ? { version: m.version } : {}) })));
  const record = {
    schema: 'thunder-build-v1', thunder: COMPILER_VERSION, language: build.config?.language ?? LANGUAGE_VERSION, target: build.target,
    entry: build.entry ? relative(build.base, build.entry.path).split('\\').join('/') : null,
    sources: build.results.map((r) => ({ file: relative(build.base, r.path).split('\\').join('/'), sha256: hash(r.path) })).sort((a, b) => (a.file < b.file ? -1 : 1)),
    libraries: [...new Map(uses.map((u) => [JSON.stringify(u), u])).values()],
    ...(checks ? { simplified: checks.map(({ file, ...c }) => ({ file: relative(build.base, file).split('\\').join('/'), ...c })) } : {}),
  };
  writeFileSync(join(build.outDir, 'thunder-build.json'), `${JSON.stringify(record, null, 2)}\n`);
}

function report(build, cwd) {
  let n = 0;
  for (const r of build.results) for (const d of r.diagnostics) { warn(formatDiagnostic(d, relative(cwd, r.path) || r.rel)); n++; }
  return n;
}

/**
 * After thunder test: the same tests once more on the Thunder engine, with every Needs and Promise checked on each call
 * they make (claims-watch.mjs). A broken one is a failure of its own. What the tests decided stays as it was.
 */
let tested = null;
/** The claim check itself: null when there is nothing to check, else { watched } or { reason }. */
function claimCheck(build) {
  if (!hasClaims(build.results) || !build.results.some((r) => r.info.tests.length)) return null;
  const r = testWithClaims({ results: build.results, cwd: build.base, readText: (p, dir) => readFileSync(resolve(dir, p), 'utf8') });
  if (!r.watched) return { reason: String(r.stderr ?? '').trim() || (r.needsDeeperStack ? 'the calls go too deep for this check' : 'the tests could not run on the Thunder engine') };
  return { watched: r.watched };
}
function withClaimChecks(status, { build }) {
  const c = claimCheck(build);
  if (!c) return status;
  if (!c.watched) { warn(`Needs and promises were not checked on the calls the tests make: ${c.reason}.`); return status; }
  say(renderWatched(c.watched));
  return c.watched.broken.length ? Math.max(status, 1) : status;
}

/** Run a Thunder Core command. Returns the process exit code, or null when it is not a Core invocation. */
export function coreMain(cmd, argv, cwd = process.cwd()) {
  if (cmd !== 'test') return coreCommand(cmd, argv, cwd);
  tested = null;
  const status = coreCommand(cmd, argv, cwd);
  const was = tested; tested = null;
  return status == null || !was ? status : withClaimChecks(status, was);
}

function coreCommand(cmd, argv, cwd) {
  const t = coreTarget(cmd, argv, cwd);
  if (!t) return null;
  const a = parse(argv);
  // An option Thunder doesn't know is refused, never ignored: "--core --target go" written as one word would otherwise
  // run the default target and look like it worked.
  if (a.unknown && cmd !== 'new') {
    const known = ['--core', '--engine', '--target', '--port', '--record', '--json', '--write', '--check', '--force', '--strict', '--all-targets', '--jobs', '--simplify', '--sharing', '--release', '--out'];
    const said = a.unknown.split(/\s+/)[0].split('=')[0];
    const near = known.find((k) => k === said) ? null : closestOption(said, known);
    warn(`thunder ${cmd}: I don't know the option "${a.unknown}".${a.unknown.includes(' ') ? ' Options are separate words: --core --target go.' : near ? ` Did you mean ${near}?` : ''} Options for Thunder programs: ${known.join(', ')}.`);
    return 2;
  }
  // --port: where a program with endpoints answers (every engine and target reads THUNDER_PORT).
  if (a.port != null) {
    if (cmd !== 'run') { warn(`thunder ${cmd}: --port is for thunder run, for a program that answers requests.`); return 2; }
    if (!/^\d+$/.test(a.port) || Number(a.port) < 1 || Number(a.port) > 65535) { warn(`thunder run: --port takes a number from 1 to 65535, for example --port 8080.`); return 2; }
    process.env.THUNDER_PORT = a.port;
  }
  try {
    if (cmd === 'new') {
      const root = newProject(resolve(cwd, t.new), { force: a.force });
      const rel = relative(cwd, root) || '.';
      say(`Created ${rel}, a new Thunder program.`);
      say('');
      say('Run it:');
      say(`  thunder run ${rel}`);
      say('');
      say(`Then change ${join(rel, 'src', 'main.thunder')} and run it again. Check it works with: thunder test ${rel}`);
      say(`(Wanted a mission file instead? thunder init ${t.new})`);
      if (!a.run) return 0;
      say('');
      return coreMain('run', [root], cwd);
    }
    if (cmd === 'format' || cmd === 'fmt') return format(t, a, cwd);
    if (a.engine !== null && !ENGINES.includes(a.engine)) { warn(`thunder ${cmd}: there is no engine "${a.engine}". Use --engine python (the default) or --engine thunder.`); return 2; }
    if (a.engine !== null && cmd !== 'run' && cmd !== 'test') { warn(`thunder ${cmd}: --engine is for thunder run and thunder test.`); return 2; }
    if (a.target !== null && !TARGETS.includes(a.target)) { warn(`thunder ${cmd}: there is no target "${a.target}". Use --target python (the default)${TARGETS.filter((x) => x !== 'python').map((x) => `, --target ${x}`).join('')}.`); return 2; }
    // --jobs [N]: check the languages of --all-targets at the same time (targets-at-once.mjs). Nothing else changes.
    if (a.jobs != null && (cmd !== 'test' || !a.everywhere)) { warn(`thunder ${cmd}: --jobs is for thunder test --all-targets: it checks the languages at the same time.`); return 2; }
    if (a.jobs != null && !/^(?:[1-9]\d{0,2})?$/.test(a.jobs)) { warn(`thunder test: --jobs takes a whole number from 1 to 999, like --jobs 4 (or --jobs alone, for ${defaultJobs()} on this computer).`); return 2; }
    if (a.everywhere) {
      if (cmd !== 'test' || a.target !== null || a.engine !== null) { warn(`thunder ${cmd}: --all-targets is for thunder test, on its own: it runs the tests on the Thunder engine and in every language.`); return 2; }
      const r = testEverywhere({ root: t.root, single: t.file, cwd, ...(a.jobs != null ? { jobs: a.jobs ? Number(a.jobs) : defaultJobs() } : {}) });
      // Needs and Promise lines: checked on the Thunder engine, as a second pass, exactly as plain thunder test does.
      const claimBuild = !r.problems && r.tests.total ? buildProject({ root: t.root, single: t.file, includeTests: true, write: false }) : null;
      const claims = claimBuild?.ok ? claimCheck(claimBuild) : null;
      if (claims && !claims.watched) warn(`Needs and promises were not checked on the calls the tests make: ${claims.reason}.`);
      if (a.json) { process.stdout.write(`${JSON.stringify(claims?.watched ? { ...r, claims: claims.watched } : r, null, 2)}\n`); } else if (r.problems) { for (const d of r.problems) warn(formatDiagnostic(d, d.file)); } else if (!r.tests.total) { say('thunder test: no Test blocks found. Write one: Test "what it checks": then Expect … lines.'); return 0; } else { say(renderEverywhere(r)); if (claims?.watched) say(renderWatched(claims.watched)); }
      // 0: every language agrees and every test passes. 1: a test fails, a language answers differently, or a Need or
      // Promise was broken. 2: some language was not checked.
      return r.problems || r.tests.failed.length || !r.agree || claims?.watched?.broken.length ? 1 : r.complete ? 0 : 2;
    }
    if (a.record != null) {
      if (cmd !== 'run') { warn(`thunder ${cmd}: --record is for thunder run.`); return 2; }
      if (!a.record) { warn('thunder run: --record needs a file to save the recording in, like --record run.trace.json'); return 2; }
      if ((a.engine && a.engine !== 'thunder') || (a.target && a.target !== 'python')) { warn('thunder run: a recording is made on the Thunder engine; leave out --engine and --target.'); return 2; }
    }
    if (a.target !== null && a.target !== 'python' && a.engine === 'thunder') { warn(`thunder ${cmd}: choose one: --target ${a.target} runs compiled ${TARGET_NAMES[a.target] ?? a.target}, --engine thunder runs Thunder directly.`); return 2; }
    if (a.target === 'react' && cmd === 'test') { warn('thunder test: tests run on Python (the default) or on the Thunder engine (--engine thunder). --target react builds the app: thunder build --target react.'); return 2; }
    if (a.sharing && cmd !== 'check') { warn(`thunder ${cmd}: --sharing is for thunder check.`); return 2; }
    if (a.simplify && cmd !== 'build') { warn(`thunder ${cmd}: --simplify is for thunder build.`); return 2; }
    // --release: one optimized program file that runs on its own (Rust only, for now). --out: where that file goes.
    if (a.release && (cmd !== 'build' || a.target !== 'rust')) { warn(`thunder ${cmd}: --release makes one program file that runs on its own, from the Rust target: thunder build --target rust --release${cmd === 'build' && a.target && a.target !== 'rust' ? ` (not yet for --target ${a.target})` : ''}.`); return 2; }
    // Up to 2.9.0 --out was unknown here, and it still is everywhere but the Rust release build.
    if (a.out != null && !a.release) { warn(a.target === 'rust' && cmd === 'build' ? `thunder ${cmd}: --out says where thunder build --target rust --release puts the program file.` : `thunder ${cmd}: I don't know the option "--out" here: it is for thunder build --target rust --release.`); return 2; }
    if (a.out === '') { warn('thunder build: --out needs the path for the program file, like --out dist/hello'); return 2; }
    const simpler = a.simplify ? provedSimpler(t) : null;
    const build = buildProject({ ...(simpler ? { simplify: simpler.accepted } : {}), root: t.root, single: t.file, includeTests: cmd === 'test' || cmd === 'check', write: cmd !== 'check' && !(cmd === 'run' && a.target === 'react'), target: a.target, engine: a.engine, refuseScreens: cmd === 'build', strict: cmd === 'check' && !!a.strict });
    if (cmd === 'check') {
      // --strict: also what can stop the program with nothing said about it (TC601 to TC603). Off by default, so a
      // program that was fine stays fine.
      const loose = a.strict ? build.results.flatMap((r) => (r.looseEnds ?? []).map((d) => ({ ...d, file: relative(cwd, r.path) }))) : [], good = build.ok && !loose.length;
      if (a.json) { process.stdout.write(`${JSON.stringify({ ok: good, files: build.results.map((r) => ({ file: relative(cwd, r.path), diagnostics: [...r.diagnostics, ...(a.strict ? r.looseEnds ?? [] : [])], ...(a.sharing && r.ok ? { sharing: sharing({ ...r, file: relative(cwd, r.path) }) } : {}) })) }, null, 2)}\n`); return good ? 0 : 1; }
      const n = report(build, cwd);
      const holes = holeCount(build);
      if (n && holes === n) { warn(`thunder check: a draft with ${holes} hole${holes === 1 ? '' : 's'} to fill in, and nothing else to fix.`); return 1; }
      if (n) { warn(`thunder check: ${problemWords(n, holes)} in ${build.results.filter((r) => !r.ok).length} of ${build.results.length} file${build.results.length === 1 ? '' : 's'}.`); return 1; }
      if (loose.length) {
        for (const d of loose) warn(formatDiagnostic(d, d.file));
        warn(`thunder check --strict: ${loose.length} place${loose.length === 1 ? '' : 's'} where the program can stop and nothing says what to do then.`);
        return 1;
      }
      if (a.sharing) for (const r of build.results.filter((x) => x.kind !== 'test')) say(renderSharing(sharing({ ...r, file: relative(cwd, r.path) })));
      say(`thunder check: no problems in ${build.results.length} Thunder Core file${build.results.length === 1 ? '' : 's'}.`);
      return 0;
    }
    if (!build.ok) {
      const n = report(build, cwd);
      const holes = holeCount(build);
      const done = `nothing was ${cmd === 'build' ? 'built' : 'run'}`;
      warn(n === holes ? `thunder ${cmd}: this is a draft with ${holes} hole${holes === 1 ? '' : 's'} to fill in; ${done}.` : `thunder ${cmd}: ${problemWords(n, holes)}; ${done}.`);
      return 1;
    }
    if (cmd === 'test') tested = { build };
    const out = relative(cwd, build.outDir) || '.';
    if (cmd === 'build') { writeRecord(build, simpler?.checks); for (const x of leftOver(build.outDir, build.base)) warn(`${relative(cwd, join(build.outDir, x.file))} was made from ${x.from}, which is gone, so it was not updated. Delete it if you no longer use it.`); }
    if (simpler) for (const l of simplerWords(simpler.checks)) say(l);
    if (cmd === 'run' && a.record == null && build.entry && hasScreens(build.entry.info)) return showScreens(build, warn);
    if (cmd === 'build' && build.target === 'react') {
      const shown = build.results.filter((r) => r.kind !== 'test' && hasScreens(r.info));
      say(`thunder build: ${shown.length} file${shown.length === 1 ? '' : 's'} with screens -> ${out}/ (React)`);
      for (const r of shown) say(`  ${relative(cwd, r.path)}  ->  ${out}/${r.module}.tsx`);
      say(`  ${out}/${reactStart(build.results)}.tsx and index.html (the app starts on "${build.entry.info.screens[0].text}"), thunder_runtime.mjs (the small runtime it uses), thunder.css, package.json`);
      say(`  run it: cd ${out} && npm install && npm run dev   (Node 18 or newer; check the types with: npm run typecheck)`);
      return 0;
    }
    // A program that names a package with a version: the run command gets the package (Thunder itself never downloads).
    const fetches = (eco) => build.results.some((r) => (r.info.modules ?? []).some((m) => eco.includes(m.ecosystem) && m.version));
    if (cmd === 'build' && build.target === 'rust') {
      say(`thunder build: ${build.results.length} file${build.results.length === 1 ? '' : 's'} -> ${out}/ (Rust)`);
      for (const r of build.results) say(`  ${relative(cwd, r.path)}  ->  ${out}/${rustModule(r.module)}.rs`);
      say(`  ${out}/thunder_runtime.rs (the small runtime the generated code uses, standard library only), main.rs, and Cargo.toml`);
      if (a.release) return releaseProgram(build, a.out, cwd, warn, say);
      say(`  run it without Thunder: cd ${build.base === cwd ? '.' : relative(cwd, build.base)} && cargo run${fetches(['cargo']) ? '' : ' --offline'} --manifest-path ${relative(build.base, build.outDir) || '.'}/Cargo.toml   (add -- --tests for the tests)`);
      return 0;
    }
    if (cmd === 'build' && build.target === 'typescript') {
      say(`thunder build: ${build.results.length} file${build.results.length === 1 ? '' : 's'} -> ${out}/ (TypeScript)`);
      for (const r of build.results) say(`  ${relative(cwd, r.path)}  ->  ${out}/${r.module}.ts`);
      say(`  ${out}/thunder_runtime.mjs (the small runtime the generated code uses), with its types and a tsconfig.json`);
      say(`  run it without Thunder: node ${out}/${build.entryModule}.ts   (Node 22.6 or newer; check the types with: tsc -p ${out})`);
      return 0;
    }
    if (cmd === 'build' && build.target === 'csharp') {
      say(`thunder build: ${build.results.length} file${build.results.length === 1 ? '' : 's'} -> ${out}/ (C#)`);
      for (const r of build.results) say(`  ${relative(cwd, r.path)}  ->  ${out}/${csharpFile(r.module)}`);
      say(`  ${out}/ThunderRuntime.cs (the small runtime the generated code uses), Program.cs, and ThunderProgram.csproj`);
      say(`  run it without Thunder: dotnet run --project ${out}   (.NET 8 or newer; add -- test to run the tests)`);
      return 0;
    }
    if (cmd === 'build' && build.target === 'go') {
      say(`thunder build: ${build.results.length} file${build.results.length === 1 ? '' : 's'} -> ${out}/ (Go)`);
      for (const r of build.results) say(`  ${relative(cwd, r.path)}  ->  ${out}/${goFile(r.module)}`);
      say(`  ${out}/thunder/thunder_runtime.go (the small runtime the generated code uses), with go.mod`);
      const mod = fetches(['go']) ? ' -mod=mod' : '';
      say(`  run it without Thunder: cd ${out} && go run${mod} .   (Go 1.21 or newer; its tests: go run${mod} -tags thundertests .)`);
      return 0;
    }
    if (cmd === 'build' && build.target === 'java') {
      say(`thunder build: ${build.results.length} file${build.results.length === 1 ? '' : 's'} -> ${out}/ (Java 17+)`);
      for (const r of build.results) say(`  ${relative(cwd, r.path)}  ->  ${out}/app/${javaClassName(r.module)}.java`);
      say(`  ${out}/thunder/ThunderRuntime.java and T.java (the small runtime the generated code uses)`);
      if (fetches(['maven'])) {
        say(`  ${out}/pom.xml lists the Maven packages. Running this program needs Maven on your PATH.`);
        say(`  run it without Thunder (macOS or Linux): cd ${out} && mvn -q dependency:copy-dependencies -DoutputDirectory=lib && javac -d classes -cp "lib/*" $(find app thunder -name '*.java') && java -cp "classes:lib/*" app.${javaClassName(build.entryModule ?? 'main')}`);
        return 0;
      }
      say(`  run it without Thunder: javac -d ${out}/classes $(find ${out}/app ${out}/thunder -name '*.java') && java -cp ${out}/classes app.${javaClassName(build.entryModule ?? 'main')}`);
      return 0;
    }
    if (cmd === 'build') {
      say(`thunder build: ${build.results.length} file${build.results.length === 1 ? '' : 's'} -> ${out}/ (Python 3.10+)`);
      for (const r of build.results) say(`  ${relative(cwd, r.path)}  ->  ${out}/${r.module}.py`);
      say(`  ${out}/thunder_runtime.py (the small runtime the generated code uses)`);
      say(`  run it without Thunder: cd ${build.base === cwd ? '.' : relative(cwd, build.base)} && ${build.results.some((r) => r.info.modules?.length) && missingPythonModules(findPython(), build.results, build.outDir, build.base).near ? 'PYTHONPATH=. ' : ''}python3 ${relative(build.base, build.outDir)}/${build.entryModule}.py`);
      return 0;
    }
    if (a.record != null) return recordRun(build, a.record, cwd, warn);
    if (a.engine === 'thunder') return runOnEngine(cmd, build, warn, say);
    if (build.target === 'typescript') return runCompiledTypeScript(cmd, build, warn, say);
    if (build.target === 'csharp') return runCompiledCSharp(cmd, build, warn, say);
    if (build.target === 'rust') return runCompiledRust(cmd, build, warn, say);
    if (build.target === 'go') return runCompiledGo(cmd, build, warn, say);
    if (build.target === 'java') return runCompiledJava(cmd, build, warn, say);
    const python = findPython();
    if (python.error) { warn(`thunder ${cmd}: ${python.error}${['run', 'test'].includes(cmd) ? `\nOr run it without Python, on the Thunder engine: thunder ${cmd} ${argv.filter((x) => !x.startsWith('--engine')).join(' ')}${argv.length ? ' ' : ''}--engine thunder`.replace(/  +/g, ' ') : ''}`); return 2; }
    let near = false;
    if (cmd === 'run' || cmd === 'test') {
      const gone = missingPythonModules(python, build.results, build.outDir, build.base);
      if (gone.length) { for (const m of gone) warn(missingPythonModuleText(m)); return 1; }
      near = !!gone.near;
    }
    if (cmd === 'run') {
      if (!build.entryModule) { warn('thunder run: there is no program to run (no .thunder files in src/).'); return 1; }
      const r = runPython(python, build.outDir, `${build.entryModule}.py`, build.base, { serving: answersRequests(build), near });
      return r.status ?? 1;
    }
    if (cmd === 'test') {
      const tests = build.results.reduce((n, r) => n + r.info.tests.length, 0);
      if (!tests) { say('thunder test: no Test blocks found. Write one: Test "what it checks": then Expect … lines.'); return 0; }
      const r = runPython(python, build.outDir, 'run_tests.py', build.base, { near });
      return r.status ?? 1;
    }
  } catch (e) {
    warn(`thunder ${cmd}: ${e.message}`);
    return 2;
  }
  return null;
}

/**
 * thunder run on a program with screens: its steps (if any) run on the Thunder engine, then its first screen is shown
 * as an outline. A screen needs someone to press its buttons, so the outline is the screen as it first appears.
 */
function showScreens(build, warn) {
  const main = build.entry.program.main ?? [];
  if (main.length) {
    const r = runInProcess({ entry: build.entry, cwd: build.base, readText: (p, dir) => readFileSync(resolve(dir, p), 'utf8') });
    if (r.refused) { warn(`thunder run: ${r.stderr.trim()}`); return 2; }
    if (r.stdout) process.stdout.write(r.stdout);
    if (r.stderr) { process.stderr.write(r.stderr); return r.status; }
  }
  const app = screenApp({ entry: build.entry, cwd: build.base, readText: (p, dir) => readFileSync(resolve(dir, p), 'utf8') });
  const tree = app.render();
  process.stdout.write(`${screenOutline(tree)}\n`);
  if (tree.k === 'failed') return 1;
  warn(paint(`(The app starts on this screen. Build it as a React app: thunder build --target react)`, useColor(process.stderr)));
  return 0;
}

/** thunder run / test with the TypeScript target: the compiled TypeScript runs on Node. */
function runCompiledTypeScript(cmd, build, warn, say) {
  if (cmd === 'run' && !build.entryModule) { warn('thunder run: there is no program to run (no .thunder files in src/).'); return 1; }
  if (cmd === 'test' && !build.results.reduce((n, r) => n + r.info.tests.length, 0)) { say('thunder test: no Test blocks found. Write one: Test "what it checks": then Expect … lines.'); return 0; }
  const missing = missingPackages(build.results, build.outDir);
  if (missing.length) { for (const m of missing) warn(`${m.file}, line ${m.line}: The npm package "${m.package}" is not installed. Install it with: npm install ${m.package}  [TC508]`); return 1; }
  const r = runTypeScript(build.outDir, cmd === 'run' ? `${build.entryModule}.ts` : 'run_tests.ts', { cwd: build.base, stdio: 'inherit', serving: cmd === 'run' && answersRequests(build) });
  if (r.error && typeof r.error === 'string') { warn(`thunder ${cmd}: ${r.error}`); return 2; }
  return r.status ?? 1;
}

/** thunder run --record <file>: run on the Thunder engine and save a step-by-step recording (the Time Machine). */
function recordRun(build, file, cwd, warn) {
  if (!build.entry) { warn('thunder run: there is no program to run (no .thunder files in src/).'); return 1; }
  const r = recordWithEngine({ entry: build.entry, cwd: build.base });
  if (r.refused) { warn(`thunder run: ${r.stderr.trim()}`); return 2; }
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  const files = {};
  for (const x of build.results) { try { files[x.rel ?? relative(build.base, x.path)] = readFileSync(x.path, 'utf8'); } catch { /* not readable */ } }
  const trace = { schema: TIME_MACHINE_SCHEMA, thunder: COMPILER_VERSION, engine: 'thunder', program: build.entry.file, status: r.status, stdout: r.stdout, stderr: r.stderr, truncated: r.truncated, files, steps: r.steps };
  writeFileSync(resolve(cwd, file), `${JSON.stringify(trace, null, 1)}\n`);
  warn(paint(`Recorded ${r.steps.length} step${r.steps.length === 1 ? '' : 's'}${r.truncated ? ' (the recording stopped at its limit; the program ran to the end)' : ''} in ${file}.\nStep through it: thunder replay ${file}`, useColor(process.stderr)));
  return r.status;
}

/** thunder run / test with the C# target: the compiled C# is built with the .NET SDK and run. */
function runCompiledCSharp(cmd, build, warn, say) {
  if (cmd === 'run' && !build.entryModule) { warn('thunder run: there is no program to run (no .thunder files in src/).'); return 1; }
  if (cmd === 'test' && !build.results.reduce((n, r) => n + r.info.tests.length, 0)) { say('thunder test: no Test blocks found. Write one: Test "what it checks": then Expect … lines.'); return 0; }
  const r = runCSharp(build.outDir, { tests: cmd === 'test', cwd: build.base, stdio: 'inherit' });
  if (r.error && typeof r.error === 'string') { warn(`thunder ${cmd}: ${r.error}`); return 2; }
  return r.status ?? 1;
}

/** thunder run / test with the Rust target: cargo builds the compiled Rust (offline), then it runs. */
function runCompiledRust(cmd, build, warn, say) {
  if (cmd === 'run' && !build.entryModule) { warn('thunder run: there is no program to run (no .thunder files in src/).'); return 1; }
  if (cmd === 'test' && !build.results.reduce((n, r) => n + r.info.tests.length, 0)) { say('thunder test: no Test blocks found. Write one: Test "what it checks": then Expect … lines.'); return 0; }
  const r = runRust(build.outDir, { tests: cmd === 'test', cwd: build.base, stdio: 'inherit' });
  if (r.error && typeof r.error === 'string') { warn(`thunder ${cmd}: ${r.stderr.trimEnd()}`); return 2; }
  return r.status ?? 1;
}

/**
 * thunder build --target rust --release: the Cargo project built with its release profile, and the program copied to
 * one file (the entry's name in the project folder, or --out). That file needs nothing else to run.
 */
function releaseProgram(build, out, cwd, warn, say) {
  if (!build.entryModule) { warn('thunder build: there is no program to build (no .thunder files in src/).'); return 1; }
  const file = resolve(cwd, out ?? join(build.base, `${build.entryModule}${process.platform === 'win32' ? '.exe' : ''}`));
  if (existsSync(file) && statSync(file).isDirectory()) { warn(`thunder build: ${relative(cwd, file) || '.'} is a folder; --out needs a path for the program file, like --out ${join(relative(cwd, file) || '.', build.entryModule)}`); return 2; }
  const r = releaseRust(build.outDir, file, { cwd: build.base });
  if (!r.ok) { warn(`thunder build: ${r.stderr.trimEnd()}`); return 2; }
  const shown = relative(cwd, file);
  say(`  release program: ${shown.startsWith('..') || !shown ? file : shown} (optimized; runs on its own, with no Thunder, Node, Python, or Rust where it runs)`);
  say(`  run it: ${shown.startsWith('..') || !shown ? file : shown.includes('/') || shown.includes('\\') ? shown : `./${shown}`}`);
  return 0;
}

/** thunder run / test with the Go target: the compiled Go is built and run with the go toolchain. */
function runCompiledGo(cmd, build, warn, say) {
  if (cmd === 'run' && !build.entryModule) { warn('thunder run: there is no program to run (no .thunder files in src/).'); return 1; }
  if (cmd === 'test' && !build.results.reduce((n, r) => n + r.info.tests.length, 0)) { say('thunder test: no Test blocks found. Write one: Test "what it checks": then Expect … lines.'); return 0; }
  const r = runGo(build.outDir, { tests: cmd === 'test', cwd: build.base, stdio: 'inherit' });
  if (r.error && typeof r.error === 'string') { warn(`thunder ${cmd}: ${r.error}`); return 2; }
  if (r.buildFailed) { warn(`thunder ${cmd}: ${r.stderr}`); return 2; }
  return r.status ?? 1;
}

/** thunder run / test with the Java target: javac compiles the generated Java, and java runs it. */
function runCompiledJava(cmd, build, warn, say) {
  if (cmd === 'run' && !build.entryModule) { warn('thunder run: there is no program to run (no .thunder files in src/).'); return 1; }
  if (cmd === 'test' && !build.results.reduce((n, r) => n + r.info.tests.length, 0)) { say('thunder test: no Test blocks found. Write one: Test "what it checks": then Expect … lines.'); return 0; }
  const files = [...readdirDeep(build.outDir, 'app'), ...readdirDeep(build.outDir, 'thunder')];
  const r = runJava(build.outDir, files, cmd === 'run' ? build.entryModule : 'RunTests', { cwd: build.base, stdio: 'inherit' });
  if (r.error && typeof r.error === 'string') { warn(`thunder ${cmd}: ${r.stderr.trimEnd()}`); return 2; }
  return r.status ?? 1;
}
const readdirDeep = (root, dir) => { try { return readdirSync(join(root, dir)).filter((f) => f.endsWith('.java')).map((f) => `${dir}/${f}`); } catch { return []; } };

/** thunder run / test --engine thunder: the program runs on the Thunder engine, with no Python. */
function runOnEngine(cmd, build, warn, say) {
  if (cmd === 'run') {
    if (!build.entry) { warn('thunder run: there is no program to run (no .thunder files in src/).'); return 1; }
    if (answersRequests(build)) {
      // A program with endpoints keeps answering requests until stopped; it reports here only if it can't start.
      const r = serveWithEngine({ entry: build.entry, cwd: build.base });
      if (!r) return 0; // answering requests now; the process stays alive until Ctrl+C
      if (r.stdout) process.stdout.write(r.stdout);
      if (r.stderr) process.stderr.write(r.stderr);
      return r.status;
    }
    const r = runWithEngine({ entry: build.entry, cwd: build.base });
    if (r.stdout) process.stdout.write(r.stdout);
    if (r.stderr) process.stderr.write(r.stderr.startsWith('This program uses') ? `thunder run: ${r.stderr}` : r.stderr);
    return r.status;
  }
  const tests = build.results.reduce((n, r) => n + r.info.tests.length, 0);
  if (!tests) { say('thunder test: no Test blocks found. Write one: Test "what it checks": then Expect … lines.'); return 0; }
  const r = testWithEngine({ results: build.results, cwd: build.base });
  if (r.stdout) process.stdout.write(r.stdout);
  for (const t of r.tests ?? []) if (t.boundary) say(`  Test “${t.title}” — ${t.boundary.message}`);
  if (r.stderr) process.stderr.write(`thunder test: ${r.stderr}`);
  return r.status;
}

/** Text, not a binary file: no NUL, and few characters that are neither printable nor whitespace. */
function looksLikeText(src) {
  const head = src.slice(0, 8192);
  if (head.includes('\0')) return false;
  let odd = 0;
  for (const ch of head) if (ch === '\uFFFD' || (ch < ' ' && ch !== '\n' && ch !== '\r' && ch !== '\t')) odd++;
  return odd <= head.length / 20;
}

function format(t, a, cwd) {
  const b = t.file && !filesUsed(readFileSync(t.file, 'utf8')).length ? null : buildProject({ root: t.root, single: t.file ?? null, includeTests: !t.file, write: false });
  const files = t.file ? [t.file] : b.results.map((r) => r.path);
  // The names other files give this one (Use "rules.thunder"; a project's tests see src/), so its lines read the same.
  const seedOf = (f) => { const r = b?.results.find((x) => x.path === resolve(f)); return r ? seedFrom(r.kind === 'test' ? b.results.filter((x) => x.kind !== 'test') : r.uses) : null; };
  for (const f of files) checkLanguage(f);
  let changed = 0, refused = 0;
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    // Not text (a binary file named .thunder), or a line Thunder can't read: nothing in the file is changed, and the
    // command fails (with --check too), so a broken file never passes a formatting check unnoticed.
    if (!looksLikeText(src)) { warn(`thunder format: ${relative(cwd, f)} is not a text file, so it was not formatted.`); refused++; continue; }
    const seed = seedOf(f);
    const broken = parseCore(src, { seed }).diagnostics.filter((d) => /^TC1/.test(d.code) && d.code !== 'TC120');
    if (broken.length) {
      for (const d of broken.slice(0, 5)) warn(formatDiagnostic(d, relative(cwd, f)));
      warn(`thunder format: ${relative(cwd, f)} was not formatted: fix ${broken.length === 1 ? 'the problem' : 'the problems'} above first.`);
      refused++;
      continue;
    }
    const out = formatCore(src, { seed });
    if (out === src) continue;
    changed++;
    if (a.write) { writeFileSync(f, out); say(`formatted ${relative(cwd, f)}`); }
    else if (a.check) warn(`would format ${relative(cwd, f)}`);
    else process.stdout.write(paintThunder(out));
  }
  if (refused) return 1;
  if (a.check) return changed ? 1 : 0;
  if (a.write && !changed) say('thunder format: nothing to change.');
  return 0;
}
