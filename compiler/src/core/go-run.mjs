// Writing compiled Go to disk, and running it.
//
// The output is one Go module: go.mod, thunder/thunder_runtime.go (the runtime, a package of its own so Go's build
// cache keeps it compiled), one <module>.go per Thunder file (package main), and two entry files picked by a build tag:
// thunder_main.go runs the program, run_tests.go (-tags thundertests) runs every Test block.
// Running needs the go toolchain (https://go.dev/dl/). Standard library only: nothing is downloaded.
import { programOf } from './files.mjs';
import { existsSync, writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { toGo, pythonOnlyUses, id, goStr, goNamespaces as namespaces } from './target-go.mjs';
import { npmRefusals, dotnetRefusals, httpRefusals } from './target-typescript.mjs';
import { diag } from './diagnostics.mjs';
import { libraryRefusals, librariesOf } from './libraries.mjs';
import { restoreLock, saveLock } from './library-lock.mjs';
import { removeStale } from './stale-files.mjs';

export const GO_RUNTIME = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'runtime-go', 'thunder_runtime.go'), 'utf8');

/** The boundary to Go packages, written next to the program only when it uses one. */
export const GO_LIBRARIES = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'runtime-go', 'thunder_libraries.go'), 'utf8');

/** go.mod. One that Go has completed for the same modules (go mod tidy) is kept, with what those modules need themselves. */
function writeGoMod(outDir, libraries) {
  const at = join(outDir, 'go.mod'), wanted = [...new Map(libraries.filter((m) => m.version).map((m) => [m.package ?? goModule(m.module), m.version]))].sort(([a], [b]) => (a < b ? -1 : 1)), said = wanted.length ? `// Thunder: ${wanted.map((w) => w.join(' ')).join(', ')}\n` : '';
  const was = existsSync(at) ? readFileSync(at, 'utf8') : '';
  if (said && was.startsWith(said)) return;
  writeFileSync(at, `${said}module thunderprogram\n\ngo 1.21\n${wanted.map(([m, v]) => `\nrequire ${m} ${v}\n`).join('')}`);
  if (was && !was.startsWith(said || 'module')) rmSync(join(outDir, 'go.sum'), { force: true });
}
/** The module a package path is in: the host and two names on the sites that work so; else the path itself. */
const goModule = (path) => { const p = path.split('/'); if (!/^(?:github\.com|gitlab\.com|bitbucket\.org|golang\.org|google\.golang\.org)$/.test(p[0])) return path; const n = p[0].includes('golang.org') ? (p[0] === 'golang.org' ? 3 : 2) : 3; return p.slice(0, /^v\d+$/.test(p[n] ?? '') ? n + 1 : n).join('/'); };
const modulesOf = (outDir) => { try { return /^\/\/ Thunder: (.+)$/m.exec(readFileSync(join(outDir, 'go.mod'), 'utf8'))?.[1] ?? null; } catch { return null; } };

/** What Go said about a library, at the Thunder line it is about; or null when it is about something else. */
function libraryProblem(outDir, text) {
  const at = /^(?:\.[\\/])?([\w.-]+\.go):(\d+)(?::\d+)?: (.+)$/m.exec(text);
  if (/no required module provides package|missing go\.sum entry|module lookup disabled|cannot find module|updates to go\.mod needed|not in std|is not in GOROOT|dial tcp|no such host/.test(text)) return modulesOf(outDir) ? `This program uses Go modules that are not downloaded yet (${modulesOf(outDir)}), or a version that does not exist. It was not fetched (THUNDER_OFFLINE=1 is set, or the download failed). Get them with Go:\n  cd "${outDir}" && go mod tidy` : `Go has no package by that name: ${text.trim().split('\n').find((l) => /package|not in/.test(l)) ?? text.trim()}`;
  if (!at) return null;
  const rows = readFileSync(join(outDir, at[1]), 'utf8').split('\n'), row = rows[Number(at[2]) - 1] ?? '', line = /\/\/ thunder:(\d+)\s*$/.exec(row)?.[1], name = /^\s*"(\w+)": lib_\w+\./.exec(row)?.[1]; if (!name || !line) return null;
  const source = /^const file_\w+ = "(.+)"$/m.exec(rows.join('\n'))?.[1] ?? at[1], of = /NewLibrary\("(.+?)"/.exec(rows.slice(0, Number(at[2])).reverse().find((l) => l.includes('NewLibrary(')) ?? '')?.[1];
  const why = /undefined/.test(at[3]) ? `The Go package "${of}" has nothing named "${name}" that other code can use.` : /is not an expression/.test(at[3]) ? `"${of}.${name}" is a Go type, not a function or a value. Use a function of the package that gives one.` : /without instantiation/.test(at[3]) ? `"${of}.${name}" works for any type, and Go must be told which one, so Thunder cannot call it.` : /not exported/.test(at[3]) ? `"${name}" is the Go package's own: names other code can use start with a capital letter.` : `Go cannot use "${of}.${name}" as a value: ${at[3]}`;
  return `${source}, line ${line}: ${why}  [TC508]`;
}

/** TC405 for every Use in a file: Python modules exist only for the Python target. */
export function goDiagnostics(result) {
  return [...libraryRefusals(result.info, 'go', 'Go'), ...npmRefusals(result.info, 'Go', diag), ...dotnetRefusals(result.info, 'Go', diag), ...httpRefusals(result.info, 'Go', diag), ...pythonOnlyUses(result.info).map((u) => diag('TC405', u.line,
    `"${u.module}" is a Python module, and this program is compiled to Go, which cannot use it.`,
    'Build for Python (target = "python") to use Python modules. Thunder never swaps in a different library.'))];
}


// Go leaves some files out of a build by their names alone: _x.go, x_test.go, and x_linux.go or x_arm64.go elsewhere.
const GO_PLATFORMS = 'aix android darwin dragonfly freebsd hurd illumos ios js linux nacl netbsd openbsd plan9 solaris wasip1 windows zos '
  + '386 amd64 amd64p32 arm armbe arm64 arm64be loong64 mips mipsle mips64 mips64le mips64p32 mips64p32le ppc ppc64 ppc64le riscv riscv64 s390 s390x sparc sparc64 wasm';
const GO_LEFT_OUT = new RegExp(`^_|_(test|${GO_PLATFORMS.split(' ').join('|')})$`);
/** The file a module's Go is written to: one Go always builds, and never one the build itself writes. */
export const goFile = (module) => (GO_LEFT_OUT.test(module) || ['thunder_main', 'run_tests'].includes(module) ? `m_${module}_thunder.go` : `${module}.go`);

/** Compile checked results to Go: { [file]: text } for the module files. */
export function compileGo(results) {
  const ns = namespaces(results);
  const files = {};
  for (const r of results) files[goFile(r.module)] = toGo(r.program, r.info, { source: r.file, module: r.module, ns: ns.get(r.module), uses: results });
  return files;
}

/**
 * Write the Go module for `results` into outDir. `entry` is the module `thunder run` runs (its kept values are worked
 * out first, as Python's import of it does); the tests entry works out every file's kept values, in order.
 */
export function writeGo(results, outDir, { entry = null } = {}) {
  mkdirSync(join(outDir, 'thunder'), { recursive: true });
  const files = compileGo(results);
  for (const [f, text] of Object.entries(files)) writeFileSync(join(outDir, f), text);
  removeStale(outDir, '.go', Object.keys(files));
  writeGoMod(outDir, librariesOf(results, 'go'));
  if (librariesOf(results, 'go').length) writeFileSync(join(outDir, 'thunder', 'thunder_libraries.go'), GO_LIBRARIES); else rmSync(join(outDir, 'thunder', 'thunder_libraries.go'), { force: true });
  writeFileSync(join(outDir, 'thunder', 'thunder_runtime.go'), GO_RUNTIME);
  const main = entry ?? results.find((r) => r.kind !== 'test')?.module ?? results[0]?.module;
  writeFileSync(join(outDir, 'thunder_main.go'), [
    '//go:build !thundertests',
    '',
    '// Generated by the Thunder compiler: runs the program. Build it with: go build -o program .',
    'package main',
    '',
    'import T "thunderprogram/thunder"',
    '',
    'func main() {',
    ...(main ? [...programOf(results.find((r) => r.module === main) ?? { module: main }).map((r) => `\tkeep_${r.module}()`), `\tT.Run(main_${main})`] : ['\tT.Run(func() {})']),
    '}',
    '',
  ].join('\n'));
  writeFileSync(join(outDir, 'run_tests.go'), [
    '//go:build thundertests',
    '',
    '// Generated by the Thunder compiler: runs every Test block in this project. Run it with: go run -tags thundertests .',
    'package main',
    '',
    'import T "thunderprogram/thunder"',
    '',
    'func main() {',
    ...results.map((r) => `\tkeep_${r.module}()`),
    `\tT.RunTests([]T.Suite{${results.map((r) => `{File: ${goStr(r.file)}, Tests: tests_${r.module}}`).join(', ')}})`,
    '}',
    '',
  ].join('\n'));
  return Object.keys(files);
}

/** The go toolchain here: { cmd, version } or { error }. */
export function goToolchain() {
  const cmd = process.env.THUNDER_GO || 'go';
  const r = spawnSync(cmd, ['version'], { encoding: 'utf8' });
  if (r.status === 0 && /go version go\d/.test(r.stdout)) return { cmd, version: r.stdout.match(/go(\d+\.\d+(?:\.\d+)?)/)[1] };
  return { error: 'Running Go needs the Go toolchain, version 1.21 or newer (https://go.dev/dl/), or set THUNDER_GO to its path. "thunder build --target go" works without it.' };
}

// A program that names modules is built from what is here (go mod tidy gets it), so a build never goes to the network.
// THUNDER_OFFLINE=1 turns the module proxy off for every program, so Go never reaches the network then.
const goEnv = (outDir) => ({ ...process.env, GOTOOLCHAIN: 'local', ...(modulesOf(outDir) ? { GOFLAGS: '-mod=readonly', GOPROXY: 'off' } : { GOFLAGS: '-mod=mod', ...(process.env.THUNDER_OFFLINE === '1' ? { GOPROXY: 'off' } : {}) }), GO111MODULE: 'on', CGO_ENABLED: '0' });

/**
 * Build the Go module in outDir (the program, or with `tests` its Test blocks) and run it in the folder `cwd`.
 * Returns spawnSync's result ({ status, stdout, stderr }), or { status: 2, stderr } when Go can't run here.
 */
export function runGo(outDir, { tests = false, cwd = outDir, stdio = 'pipe', timeout } = {}) {
  const go = goToolchain();
  if (go.error) return { status: 2, stdout: '', stderr: `${go.error}\n`, error: go.error };
  const bin = join(outDir, '.run', process.platform === 'win32' ? 'program.exe' : 'program');
  rmSync(dirname(bin), { recursive: true, force: true });
  const modules = modulesOf(outDir), lock = modules ? restoreLock(cwd, 'go', modules, outDir, ['go.mod', 'go.sum']) : null;
  if (lock?.error) return { status: 2, stdout: '', stderr: `${lock.error}\n`, error: lock.error };
  const args = ['build', '-trimpath', '-o', bin, ...(tests ? ['-tags', 'thundertests'] : []), '.'];
  let b = spawnSync(go.cmd, args, { cwd: outDir, encoding: 'utf8', env: goEnv(outDir) });
  // A module that is not here yet is fetched, as 2.6.2 did (THUNDER_OFFLINE=1 stops and says the command instead).
  // With a lock file, go.sum is already in place, so what comes down must be the locked download.
  if (b.status !== 0 && modules && process.env.THUNDER_OFFLINE !== '1' && /no required module provides package|missing go\.sum entry|module lookup disabled|cannot find module|updates to go\.mod needed/.test(`${b.stdout}${b.stderr}`)) {
    const env = { ...process.env, GOTOOLCHAIN: 'local', GO111MODULE: 'on', GOFLAGS: '-mod=mod' };
    const got = spawnSync(go.cmd, existsSync(join(outDir, 'go.sum')) ? ['mod', 'download', 'all'] : ['mod', 'tidy'], { cwd: outDir, encoding: 'utf8', env });
    if (got.status === 0) b = spawnSync(go.cmd, args, { cwd: outDir, encoding: 'utf8', env: goEnv(outDir) });
  }
  const wrong = b.status !== 0 && existsSync(join(outDir, 'thunder', 'thunder_libraries.go')) ? libraryProblem(outDir, `${b.stdout}${b.stderr}`) : null;
  if (wrong) return { status: 2, stdout: '', stderr: `${wrong}\n`, error: wrong };
  if (b.status !== 0) return { status: 2, stdout: '', stderr: `The generated Go did not build (a bug in the Thunder compiler):\n${b.stdout}${b.stderr}`, buildFailed: true };
  if (modules) saveLock(cwd, 'go', modules, outDir, ['go.mod', 'go.sum']);
  return spawnSync(bin, [], { cwd, stdio, timeout, encoding: 'utf8' });
}

/** Check that the generated Go builds (go vet off: generated code is not linted). { ok, output } */
export function buildGo(outDir, { tests = false } = {}) {
  const go = goToolchain();
  if (go.error) return { skipped: go.error };
  const bin = join(tmpdir(), `thunder-go-check-${process.pid}`);
  const r = spawnSync(go.cmd, ['build', '-trimpath', '-o', bin, ...(tests ? ['-tags', 'thundertests'] : []), '.'], { cwd: outDir, encoding: 'utf8', env: goEnv(outDir) });
  rmSync(bin, { force: true }); // only the check matters; the binary is not kept
  return { ok: r.status === 0, output: `${r.stdout}${r.stderr}`.trim() };
}

