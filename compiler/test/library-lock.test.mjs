// The lock files of a program's packages (thunder-go/rust/java.lock.json): a first install, a damaged lock, safe writes,
// programs sharing a folder, offline builds that never reach the network, and refusing a library before anything is
// written. Nothing here uses the network: the Rust crate is a local fixture (a vendored folder Cargo reads offline).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, dirname, delimiter } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PassThrough } from 'node:stream';
import { restoreLock, saveLock, readLockFile } from '../src/core/library-lock.mjs';
import { javaJars, findJava } from '../src/core/java-run.mjs';
import { rustToolchain } from '../src/core/rust-run.mjs';
import { goToolchain } from '../src/core/go-run.mjs';
import { findDotnet } from '../src/core/csharp-run.mjs';
import { startLspServer } from '../src/lsp.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'src', 'cli.mjs');
const LOCK_MODULE = pathToFileURL(join(HERE, '..', 'src', 'core', 'library-lock.mjs')).href;
const EXAMPLE = join(HERE, '..', '..', 'examples', 'libraries', 'rust-offline');
const RUST = rustToolchain(), noCargo = RUST.error ?? (RUST.cargo ? false : 'no cargo');
const temp = (t) => { const d = mkdtempSync(join(tmpdir(), 'thunder-lock-')); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };
const bytes = (p) => readFileSync(p);
const thunder = (args, cwd, env = {}) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', ...env } });

// A build folder with a Cargo.lock in it, as a build that worked leaves it.
function buildFolder(root, text = 'version = 4\n# tally 0.1.0\n') { const out = join(root, 'generated', 'rust'); mkdirSync(out, { recursive: true }); writeFileSync(join(out, 'Cargo.lock'), text); return out; }

const DAMAGED = {
  'cut short': '{"schema": "thunder-lock-v1", "packages": {',
  'empty': '',
  'another schema': '{"schema": "something-else", "packages": {}}\n',
  'no schema': '{"packages": {}}\n',
  'packages that are a list': '{"schema": "thunder-lock-v1", "packages": [1, 2]}\n',
  'a package that is not files': '{"schema": "thunder-lock-v1", "packages": {"tally 0.1.0": 7}}\n',
  'a JSON list': '[]\n',
};

test('no lock file yet is a first install: nothing to put back, and the first build that works writes one', (t) => {
  const root = temp(t), out = buildFolder(root);
  assert.equal(readLockFile(join(root, 'thunder-rust.lock.json'), 'thunder-lock-v1', 'packages', () => true).fresh, true);
  assert.equal(restoreLock(root, 'rust', 'tally 0.1.0', out, ['Cargo.lock']), null);
  saveLock(root, 'rust', 'tally 0.1.0', out, ['Cargo.lock']);
  const lock = JSON.parse(readFileSync(join(root, 'thunder-rust.lock.json'), 'utf8'));
  assert.deepEqual(lock, { schema: 'thunder-lock-v1', packages: { 'tally 0.1.0': { 'Cargo.lock': 'version = 4\n# tally 0.1.0\n' } } });
  // Written through a temporary file and a rename: nothing else is left in the folder.
  assert.deepEqual(readdirSync(root).sort(), ['generated', 'thunder-rust.lock.json']);
});

for (const [kind, text] of Object.entries(DAMAGED)) {
  test(`a damaged lock (${kind}) is never read as a new project: it stops with the reason and a recovery step, and is kept byte for byte`, (t) => {
    const root = temp(t), out = buildFolder(root), at = join(root, 'thunder-rust.lock.json');
    writeFileSync(at, text); const before = bytes(at);
    const r = restoreLock(root, 'rust', 'tally 0.1.0', out, ['Cargo.lock']);
    assert.ok(r?.error, 'restoreLock reports the damaged lock');
    assert.match(r.error, /thunder-rust\.lock\.json .*is damaged/);
    assert.match(r.error, /left exactly as it is/);
    assert.match(r.error, /git checkout -- /);
    assert.match(r.error, /rename it .*thunder-rust\.lock\.json\.damaged/);
    saveLock(root, 'rust', 'tally 0.1.0', out, ['Cargo.lock']);
    assert.deepEqual(bytes(at), before, 'the damaged lock is not overwritten');
    assert.equal(readFileSync(join(out, 'Cargo.lock'), 'utf8'), 'version = 4\n# tally 0.1.0\n', 'the build folder is not touched');
  });
}

test('a lock that cannot be read (a folder, or no permission) is reported, not replaced', (t) => {
  const root = temp(t), out = buildFolder(root), at = join(root, 'thunder-rust.lock.json');
  mkdirSync(at);
  assert.match(restoreLock(root, 'rust', 'tally 0.1.0', out, ['Cargo.lock']).error, /is a folder/);
  saveLock(root, 'rust', 'tally 0.1.0', out, ['Cargo.lock']);
  assert.ok(statSync(at).isDirectory());
  rmSync(at, { recursive: true });
  if (process.platform === 'win32' || process.getuid?.() === 0) return; // permissions do not stop root, or work so on Windows
  writeFileSync(at, '{"schema": "thunder-lock-v1", "packages": {}}\n'); chmodSync(at, 0o000);
  t.after(() => { try { chmodSync(at, 0o644); } catch { /* gone */ } });
  assert.match(restoreLock(root, 'rust', 'tally 0.1.0', out, ['Cargo.lock']).error, /could not be read/);
  saveLock(root, 'rust', 'tally 0.1.0', out, ['Cargo.lock']);
  chmodSync(at, 0o644); assert.equal(readFileSync(at, 'utf8'), '{"schema": "thunder-lock-v1", "packages": {}}\n');
});

test('the saved lock wins over a stale build folder, and a valid lock is left as it is', (t) => {
  const root = temp(t), out = buildFolder(root, 'version = 4\n# locked\n');
  saveLock(root, 'rust', 'tally 0.1.0', out, ['Cargo.lock']);
  const at = join(root, 'thunder-rust.lock.json'), before = bytes(at), mtime = statSync(at).mtimeMs;
  writeFileSync(join(out, 'Cargo.lock'), 'version = 4\n# stale, from an older build\n');
  assert.equal(restoreLock(root, 'rust', 'tally 0.1.0', out, ['Cargo.lock']), null);
  assert.equal(readFileSync(join(out, 'Cargo.lock'), 'utf8'), 'version = 4\n# locked\n');
  saveLock(root, 'rust', 'tally 0.1.0', out, ['Cargo.lock']);
  assert.deepEqual(bytes(at), before); assert.equal(statSync(at).mtimeMs, mtime, 'an unchanged lock is not written again');
});

test('independent programs sharing a folder keep their own entries, also when they save at the same time', async (t) => {
  const root = temp(t);
  const a = buildFolder(join(root, 'a'), '# a\n'), b = buildFolder(join(root, 'b'), '# b\n');
  saveLock(root, 'rust', 'tally 0.1.0', a, ['Cargo.lock']);
  saveLock(root, 'rust', 'tally 0.2.0', b, ['Cargo.lock']);
  saveLock(root, 'rust', 'tally 0.1.0', a, ['Cargo.lock']);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(root, 'thunder-rust.lock.json'), 'utf8')).packages), ['tally 0.1.0', 'tally 0.2.0']);
  // Eight processes, each saving its own program at once: every entry is there, and the file is whole.
  const outs = Array.from({ length: 8 }, (_, i) => buildFolder(join(root, `p${i}`), `# p${i}\n`));
  await Promise.all(outs.map((out, i) => new Promise((done, fail) => {
    const p = spawn(process.execPath, ['--input-type=module', '-e', `import { saveLock } from ${JSON.stringify(LOCK_MODULE)}; saveLock(${JSON.stringify(root)}, 'rust', 'p${i} 1.0.0', ${JSON.stringify(out)}, ['Cargo.lock']);`], { stdio: 'inherit' });
    p.on('exit', (code) => (code === 0 ? done() : fail(new Error(`saver ${i} exited ${code}`))));
  })));
  const lock = JSON.parse(readFileSync(join(root, 'thunder-rust.lock.json'), 'utf8'));
  assert.deepEqual(Object.keys(lock.packages).sort(), ['p0 1.0.0', 'p1 1.0.0', 'p2 1.0.0', 'p3 1.0.0', 'p4 1.0.0', 'p5 1.0.0', 'p6 1.0.0', 'p7 1.0.0', 'tally 0.1.0', 'tally 0.2.0']);
  assert.deepEqual(readdirSync(root).filter((f) => !/^(a|b|p\d)$/.test(f)), ['thunder-rust.lock.json'], 'no temporary or guard file is left');
});

test('Java: a damaged thunder-java.lock.json stops the run and is kept byte for byte', (t) => {
  const root = temp(t), out = join(root, 'generated', 'java');
  mkdirSync(join(out, 'lib'), { recursive: true });
  writeFileSync(join(out, 'pom.xml'), '<project><dependencies><dependency><groupId>shop</groupId><artifactId>tax</artifactId><version>1.0</version></dependency></dependencies></project>');
  writeFileSync(join(out, 'lib', 'tax-1.0.jar'), 'not really a jar; only its hash is read');
  const at = join(root, 'thunder-java.lock.json');
  for (const text of ['{"schema": "thunder-java-lock-v1", "jars": {', '{"schema": "thunder-java-lock-v1", "jars": {"tax-1.0.jar": "abc"}}\n']) {
    writeFileSync(at, text);
    const old = process.env.THUNDER_OFFLINE; process.env.THUNDER_OFFLINE = '1';
    try { const r = javaJars(out, root); assert.match(r.error ?? '', /thunder-java\.lock\.json .*is damaged/); } finally { if (old === undefined) delete process.env.THUNDER_OFFLINE; else process.env.THUNDER_OFFLINE = old; }
    assert.equal(readFileSync(at, 'utf8'), text);
  }
  rmSync(at);
  const old = process.env.THUNDER_OFFLINE; process.env.THUNDER_OFFLINE = '1';
  try { assert.equal(javaJars(out, root).jars.length, 1); } finally { if (old === undefined) delete process.env.THUNDER_OFFLINE; else process.env.THUNDER_OFFLINE = old; }
  assert.match(readFileSync(at, 'utf8'), /"tax-1\.0\.jar": "[0-9a-f]{64}"/);
});

test('Go: a damaged thunder-go.lock.json stops the run before Go builds, and is kept byte for byte', { skip: goToolchain().error || false }, (t) => {
  const root = temp(t), at = join(root, 'thunder-go.lock.json');
  writeFileSync(join(root, 'main.thunder'), 'Use "github.com/mattn/go-shellwords" from Go version "v1.0.12" as words\nSay words.Parse("a b")\n');
  writeFileSync(at, '{"schema": "thunder-lock-v1"');
  const r = thunder(['run', 'main.thunder', '--target', 'go'], root, { THUNDER_OFFLINE: '1', GOPROXY: 'off' });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /thunder-go\.lock\.json .*is damaged/);
  assert.equal(readFileSync(at, 'utf8'), '{"schema": "thunder-lock-v1"');
});

// ── Offline, with a local crate: no network attempt, warm and cold builds, a clean rebuild ───────────────────────

/** A folder on PATH whose cargo writes down every call, then runs the real one. */
function recordingCargo(root) {
  const bin = join(root, 'shim-bin'), log = join(root, 'cargo-calls.log'), real = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['cargo'], { encoding: 'utf8' }).stdout.split(/\r?\n/)[0].trim();
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'cargo'), `#!/bin/sh\necho "$*" >> "${log}"\nexec "${real}" "$@"\n`); chmodSync(join(bin, 'cargo'), 0o755);
  return { bin, log, calls: () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) : []) };
}
/** A proxy every HTTP(S) client is pointed at: it counts the connections it is asked for (and answers none). */
async function trap(t) {
  let hits = 0; const server = createServer((s) => { hits++; s.destroy(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  return { hits: () => hits, env: { HTTP_PROXY: url, HTTPS_PROXY: url, ALL_PROXY: url, http_proxy: url, https_proxy: url, all_proxy: url, CARGO_HTTP_PROXY: url, NO_PROXY: '', no_proxy: '' } };
}
const run = (args, cwd, env) => new Promise((done) => {
  const p = spawn(process.execPath, [CLI, ...args], { cwd, env: { ...process.env, NO_COLOR: '1', ...env } }); let stdout = '', stderr = '';
  p.stdout.on('data', (c) => { stdout += c; }); p.stderr.on('data', (c) => { stderr += c; }); p.on('exit', (status) => done({ status, stdout, stderr }));
});

test('offline with a local crate: cold, warm, a clean rebuild from the lock, a damaged lock, and no network attempt', { skip: process.platform === 'win32' ? 'uses a shell script for the recording cargo' : noCargo }, async (t) => {
  const root = temp(t); cpSync(EXAMPLE, root, { recursive: true, filter: (src) => !src.includes(`${join(EXAMPLE, 'generated')}`) });
  const cargo = recordingCargo(root), net = await trap(t), env = { ...net.env, THUNDER_OFFLINE: '1', PATH: `${cargo.bin}${delimiter}${process.env.PATH}`, CARGO_HOME: join(root, '.cargo-home') };
  const lock = join(root, 'thunder-rust.lock.json'), out = join(root, 'generated', 'rust'), kept = bytes(lock), main = readFileSync(join(root, 'main.thunder'), 'utf8');
  // Cold: no build folder, no lock, an empty Cargo home. The lock it writes is the one kept with the example, byte for byte.
  rmSync(lock);
  const cold = await run(['run', 'main.thunder'], root, env);
  assert.equal(cold.status, 0, cold.stderr); assert.deepEqual(cold.stdout.trim().split('\n'), ['13', 'OK!']);
  assert.deepEqual(bytes(lock), kept);
  const locked = bytes(lock);
  const warm = await run(['run', 'main.thunder'], root, env);
  assert.equal(warm.stdout.trim(), '13\nOK!', warm.stderr); assert.deepEqual(bytes(lock), locked);
  rmSync(out, { recursive: true, force: true });
  const clean = await run(['test', 'main.thunder'], root, env);
  assert.equal(clean.status, 0, clean.stderr); assert.match(clean.stdout, /1 passed, 0 failed/); assert.deepEqual(bytes(lock), locked);
  // A damaged lock: the run stops before building, and the file survives byte for byte.
  writeFileSync(lock, locked.subarray(0, 40)); const damaged = bytes(lock);
  const stop = await run(['run', 'main.thunder'], root, env);
  assert.equal(stop.status, 2); assert.match(stop.stderr, /thunder-rust\.lock\.json .*is damaged/); assert.equal(stop.stdout, '');
  assert.deepEqual(bytes(lock), damaged);
  // A version the computer does not have: the command that gets it, and the lock is not changed.
  writeFileSync(lock, locked); writeFileSync(join(root, 'main.thunder'), main.replace('"0.1.0"', '"0.9.0"'));
  const missing = await run(['run', 'main.thunder'], root, env);
  assert.equal(missing.status, 2); assert.match(missing.stderr, /tally 0\.9\.0\)[^]*cargo fetch/); assert.deepEqual(bytes(lock), locked);
  assert.equal(net.hits(), 0, 'nothing tried to reach the network');
  const calls = cargo.calls(); assert.ok(calls.some((c) => c.startsWith('build ')), calls.join('\n'));
  for (const c of calls) assert.ok(c === '--version' || (c.startsWith('build ') && c.includes('--offline')), `cargo was asked: ${c}`);
});

/** A folder on PATH with tools that must not be run: each one writes down that it was asked, and fails. */
function forbidden(root, names) {
  const bin = join(root, 'forbidden-bin'), log = join(root, 'forbidden.log'); mkdirSync(bin, { recursive: true });
  for (const n of names) { writeFileSync(join(bin, n), `#!/bin/sh\necho "${n} $*" >> "${log}"\nexit 97\n`); chmodSync(join(bin, n), 0o755); }
  return { bin, calls: () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) : []) };
}

const goModules = join(process.env.GOPATH ?? join(homedir(), 'go'), 'pkg', 'mod', 'cache', 'download', 'github.com', 'mattn', 'go-shellwords', '@v', 'v1.0.12.zip');
test('offline Go with a cached module: a clean rebuild from the lock, and no network attempt', { skip: process.platform === 'win32' ? 'uses shell scripts' : goToolchain().error || (existsSync(goModules) ? false : 'go-shellwords v1.0.12 is not in this computer\'s module cache') }, async (t) => {
  const root = temp(t), net = await trap(t);
  writeFileSync(join(root, 'main.thunder'), 'Use "github.com/mattn/go-shellwords" from Go version "v1.0.12" as words\nSay words.Parse("a \\"b c\\" d")\n');
  // Offline with no lock yet, the run stops with the command (as before). The first run online gets the module (here
  // from this computer's cache only, GOPROXY=off) and writes the lock.
  const cold = await run(['run', 'main.thunder', '--target', 'go'], root, { ...net.env, THUNDER_OFFLINE: '1' });
  assert.equal(cold.status, 2); assert.match(cold.stderr, /go-shellwords v1\.0\.12\)[^]*go mod tidy/); assert.ok(!existsSync(join(root, 'thunder-go.lock.json')));
  const first = await run(['run', 'main.thunder', '--target', 'go'], root, { ...net.env, GOPROXY: 'off' });
  assert.equal(first.stdout.trim(), '[a, b c, d]', first.stderr); const locked = bytes(join(root, 'thunder-go.lock.json'));
  rmSync(join(root, 'generated'), { recursive: true, force: true });
  const again = await run(['run', 'main.thunder', '--target', 'go'], root, { ...net.env, THUNDER_OFFLINE: '1', GOPROXY: 'https://proxy.golang.org', GOFLAGS: '' });
  assert.equal(again.stdout.trim(), '[a, b c, d]', again.stderr);
  assert.deepEqual(bytes(join(root, 'thunder-go.lock.json')), locked);
  assert.equal(net.hits(), 0, 'nothing tried to reach the network');
});

const commonsLang = join(homedir(), '.m2', 'repository', 'org', 'apache', 'commons', 'commons-lang3', '3.20.0', 'commons-lang3-3.20.0.jar');
test('offline Java with a jar in the local Maven folder: Maven runs offline (-o), and the jar is locked', { skip: process.platform === 'win32' ? 'uses shell scripts' : findJava().error ? findJava().error : spawnSync('mvn', ['-v'], { encoding: 'utf8' }).error ? 'no Maven' : existsSync(commonsLang) ? false : 'commons-lang3 3.20.0 is not in ~/.m2' }, async (t) => {
  const root = temp(t), bin = join(root, 'shim-bin'), log = join(root, 'mvn.log'), real = spawnSync('which', ['mvn'], { encoding: 'utf8' }).stdout.trim();
  mkdirSync(bin); writeFileSync(join(bin, 'mvn'), `#!/bin/sh\necho "$*" >> "${log}"\nexec "${real}" "$@"\n`); chmodSync(join(bin, 'mvn'), 0o755);
  writeFileSync(join(root, 'main.thunder'), 'Use "org.apache.commons.lang3.StringUtils" from Maven "org.apache.commons:commons-lang3" version "3.20.0" as words\nSay words.reverse("stressed")\n');
  const r = await run(['run', 'main.thunder', '--target', 'java'], root, { THUNDER_OFFLINE: '1', PATH: `${bin}${delimiter}${process.env.PATH}` });
  assert.equal(r.stdout.trim(), 'desserts', r.stderr);
  assert.match(readFileSync(join(root, 'thunder-java.lock.json'), 'utf8'), /"commons-lang3-3\.20\.0\.jar": "[0-9a-f]{64}"/);
  const calls = readFileSync(log, 'utf8').trim().split('\n'); assert.ok(calls.length >= 1 && calls.every((c) => / -o /.test(` ${c} `)), calls.join('\n'));
});

const humanizer = join(process.env.NUGET_PACKAGES || join(homedir(), '.nuget', 'packages'), 'humanizer.core', '2.14.1');
test('offline C# with a NuGet package on this computer: no network attempt; a version that is not here says the command', { skip: findDotnet().error || (existsSync(humanizer) ? false : 'Humanizer.Core 2.14.1 is not in this computer\'s NuGet folder') }, async (t) => {
  const root = temp(t), net = await trap(t), env = { ...net.env, THUNDER_OFFLINE: '1' };
  writeFileSync(join(root, 'main.thunder'), 'Use "Humanizer.NumberToWordsExtension" from NuGet "Humanizer.Core" version "2.14.1" as words\nSay words.ToWords(1234)\n');
  const r = await run(['run', 'main.thunder', '--target', 'csharp'], root, env);
  assert.equal(r.stdout.trim(), 'one thousand two hundred and thirty-four', r.stderr);
  writeFileSync(join(root, 'main.thunder'), 'Use "Humanizer.NumberToWordsExtension" from NuGet "Humanizer.Core" version "2.99.1" as words\nSay words.ToWords(1234)\n');
  const missing = await run(['run', 'main.thunder', '--target', 'csharp'], root, env);
  assert.equal(missing.status, 2); assert.match(missing.stderr, /NuGet packages that are not on this computer yet \(Humanizer\.Core 2\.99\.1\)[^]*dotnet restore "/);
  assert.equal(net.hits(), 0, 'nothing tried to reach the network');
});

test('Python: the library example runs, a module that is not installed says how to install it, and Thunder never runs pip', { skip: process.platform === 'win32' ? 'uses shell scripts' : false }, async (t) => {
  const root = temp(t); cpSync(join(EXAMPLE, '..', 'python'), root, { recursive: true, filter: (src) => !src.includes(`${join(EXAMPLE, '..', 'python', 'generated')}`) });
  const pip = forbidden(root, ['pip', 'pip3', 'uv', 'poetry']), net = await trap(t), env = { ...net.env, THUNDER_OFFLINE: '1', PATH: `${pip.bin}${delimiter}${process.env.PATH}` };
  const ok = await run(['run', 'main.thunder'], root, env);
  assert.equal(ok.status, 0, ok.stderr); assert.deepEqual(ok.stdout.trim().split('\n'), ['2/3', '3']);
  const tested = await run(['test', 'main.thunder'], root, env); assert.match(tested.stdout, /1 passed, 0 failed/, tested.stderr);
  writeFileSync(join(root, 'main.thunder'), 'Use thunder_fixture_not_installed as missing\nSay missing.answer()\n');
  const gone = await run(['run', 'main.thunder'], root, env);
  assert.notEqual(gone.status, 0); assert.equal(gone.stdout, '');
  assert.match(gone.stderr, /main\.thunder, line 1: The Python module "thunder_fixture_not_installed" is not installed for this Python, so nothing was run\.[^]*python3 -m pip install thunder_fixture_not_installed/);
  assert.deepEqual(pip.calls(), []); assert.equal(net.hits(), 0);
});

// ── A library the selected target cannot use: refused before anything is written, at the import ─────────────────

test('a library on the wrong target: the import, its line and column, the target, and the one that works, before anything is written', (t) => {
  const root = temp(t);
  writeFileSync(join(root, 'main.thunder'), 'Say "hi"\nUse "strsim" from Cargo version "0.11.1" as words\nUse "date-fns" from npm as dates\nSay words.levenshtein("a", "b")\n');
  const r = thunder(['check', 'main.thunder', '--target', 'python', '--json'], root);
  assert.equal(r.status, 1);
  const ds = JSON.parse(r.stdout).files[0].diagnostics;
  const crate = ds.find((d) => d.code === 'TC412'), npm = ds.find((d) => d.code === 'TC408');
  assert.deepEqual({ line: crate.line, col: crate.col, length: crate.length, import: crate.import, target: crate.target, alternative: crate.alternative }, { line: 2, col: 5, length: 8, import: 'strsim', target: 'python', alternative: 'rust' });
  assert.deepEqual({ line: npm.line, col: npm.col, length: npm.length, import: npm.import, target: npm.target, alternative: npm.alternative }, { line: 3, col: 5, length: 10, import: 'date-fns', target: 'python', alternative: 'typescript' });
  for (const target of ['python', 'go', 'java']) {
    const b = thunder(['run', 'main.thunder', '--target', target], root);
    assert.notEqual(b.status, 0); assert.match(b.stderr, /main\.thunder, line 2: "strsim" is from a Rust crate, and this program is compiled to [A-Za-z]+, which cannot use it: it needs --target rust/);
    assert.ok(!existsSync(join(root, 'generated')), `nothing was written for ${target}`);
  }
});

test('the editor shows the same refusal at the import, for a project that names its target', async (t) => {
  const root = temp(t); mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'thunder.toml'), '[project]\nname = "demo"\n\n[build]\ntarget = "go"\n');
  const text = 'Use "strsim" from Cargo version "0.11.1" as words\nSay words.levenshtein("a", "b")\n', uri = pathToFileURL(join(root, 'src', 'main.thunder')).href;
  writeFileSync(join(root, 'src', 'main.thunder'), text);
  const readable = new PassThrough(), writable = new PassThrough(), chunks = []; writable.on('data', (c) => chunks.push(c));
  startLspServer({ readable, writable });
  const p = Buffer.from(JSON.stringify({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri, text } } })); readable.write(`Content-Length: ${p.length}\r\n\r\n`); readable.write(p);
  await new Promise((r) => setTimeout(r, 150));
  const pub = Buffer.concat(chunks).toString('utf8').split(/Content-Length:\s*\d+\r\n\r\n/).slice(1).map((s) => JSON.parse(s)).filter((m) => m.method === 'textDocument/publishDiagnostics').at(-1);
  const d = pub.params.diagnostics.find((x) => x.code === 'TC412');
  assert.ok(d, JSON.stringify(pub.params.diagnostics));
  assert.deepEqual(d.range, { start: { line: 0, character: 4 }, end: { line: 0, character: 12 } });
  assert.match(d.message, /compiled to Go, which cannot use it: it needs --target rust/);
  // With no target named, the editor does not guess one.
  writeFileSync(join(root, 'thunder.toml'), '[project]\nname = "demo"\n');
  const chunks2 = [], w2 = new PassThrough(), r2 = new PassThrough(); w2.on('data', (c) => chunks2.push(c)); startLspServer({ readable: r2, writable: w2 });
  r2.write(`Content-Length: ${p.length}\r\n\r\n`); r2.write(p); await new Promise((r) => setTimeout(r, 150));
  const pub2 = Buffer.concat(chunks2).toString('utf8').split(/Content-Length:\s*\d+\r\n\r\n/).slice(1).map((s) => JSON.parse(s)).find((m) => m.method === 'textDocument/publishDiagnostics');
  assert.ok(!pub2.params.diagnostics.some((x) => x.code === 'TC412'));
});
