// Java, Maven, Go, and Cargo libraries from Thunder Core. Nothing here uses the network: packages are either built by the
// test (a jar), or used only when this computer already has them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { goToolchain } from '../src/core/go-run.mjs';
import { rustToolchain } from '../src/core/rust-run.mjs';
import { findJava } from '../src/core/java-run.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.mjs');
const GO = goToolchain(), RUST = rustToolchain(), JAVA = findJava();
const noGo = GO.error ?? false, noRust = RUST.error ?? (RUST.cargo ? false : 'no cargo'), noJava = JAVA.error ?? false;
const thunder = (args, cwd, env = {}) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', ...env } });
const withFile = (src, fn) => { const dir = mkdtempSync(join(tmpdir(), 'thunder-libraries-')); try { writeFileSync(join(dir, 'main.thunder'), src); return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); } };
const says = (target, src, lines) => withFile(src, (dir) => { const r = thunder(['run', 'main.thunder', '--target', target], dir); assert.equal(r.status, 0, r.stderr); assert.deepEqual(r.stdout.trim().split(/\r?\n/), lines); });
const stops = (target, src, words) => withFile(src, (dir) => { const r = thunder(['run', 'main.thunder', '--target', target], dir); assert.notEqual(r.status, 0); assert.match(`${r.stdout}${r.stderr}`, words); });

test('every way to write one parses; the mistakes say how to write them', () => {
  const r = compileCore('Use "java.util.UUID" from Java as ids\nUse "a.B" from Maven "g:a" version "1.2" as b\nUse "strings" from Go as texts\nUse "github.com/x/y" from Go version "v1.2.3" as y\nUse "f64" from Rust as floats\nUse "strsim" from Cargo version "0.11.1" as s\nUse "percent_encoding" from Cargo "percent-encoding" version "2.3.2" as p\n', { file: 'm.thunder' });
  assert.equal(r.ok, true, JSON.stringify(r.diagnostics));
  assert.deepEqual(r.info.modules.map((m) => [m.ecosystem, m.module, m.package ?? null, m.version ?? null]), [['java', 'java.util.UUID', null, null], ['maven', 'a.B', 'g:a', '1.2'], ['go', 'strings', null, null], ['go', 'github.com/x/y', null, 'v1.2.3'], ['rust', 'f64', null, null], ['cargo', 'strsim', null, '0.11.1'], ['cargo', 'percent_encoding', 'percent-encoding', '2.3.2']]);
  for (const [line, words] of [
    ['Use "Math" from Java as math', /class with its package/], ['Use "java.lang.Math" from Java version "1" as math', /needs no version/], ['Use "java.lang.Math" from Java', /Give the library a name/],
    ['Use "a.B" from Maven "a" version "1" as b', /Name the Maven package and its version/], ['Use "a.B" from Maven "g:a" version "latest" as b', /Name the Maven package and its version/],
    ['Use "github.com/x/y" from Go as y', /Name the version of/], ['Use "strings" from Go version "v1.0.0" as t', /comes with Go/], ['Use "github.com/x/y" from Go version "1" as y', /tagged with/],
    ['Use "strsim" from Cargo as s', /whole version of the crate/], ['Use "strsim" from Cargo version "0.11" as s', /whole version of the crate/], ['Use "a/b" from Cargo version "0.1.0" as s', /where the Rust functions are/],
  ]) { const c = compileCore(`${line}\n`, { file: 'm.thunder' }); assert.equal(c.ok, false, line); assert.match(c.diagnostics.map((d) => d.message).join('\n'), words, line); }
});

test('every other target refuses them with TC412; the engine says how to run it; two versions are TC413', () => {
  for (const [use, own] of [['Use "java.lang.Math" from Java as lib', 'java'], ['Use "strings" from Go as lib', 'go'], ['Use "f64" from Rust as lib', 'rust']]) withFile(`${use}\nSay lib.X(1)\n`, (dir) => {
    for (const t of ['python', 'typescript', 'csharp', 'java', 'go', 'rust'].filter((x) => x !== own)) { const r = thunder(['build', 'main.thunder', '--target', t], dir); assert.notEqual(r.status, 0, `${own} on ${t}`); assert.match(`${r.stdout}${r.stderr}`, /line 1: .*\n.*--target [a-z]+.*\[TC412\]/, `${own} on ${t}`); }
    assert.match(thunder(['run', 'main.thunder', '--engine', 'thunder'], dir).stderr, new RegExp(`--target ${own}`));
  });
  withFile('Use "a.B" from Maven "g:a" version "1.0" as x\nUse "a.C" from Maven "g:a" version "2.0" as y\nSay x.z()\n', (dir) => assert.match(thunder(['build', 'main.thunder', '--target', 'java'], dir).stderr, /line 2: .*asks for g:a 2\.0, and line 1 asks for 1\.0.*\n.*\[TC413\]/));
});

test('Java: calls, constants, making one, its methods, and failures at the Thunder line', { skip: noJava }, () => {
  says('java', 'Use "java.lang.Math" from Java as math\nUse "java.util.UUID" from Java as ids\nUse "java.lang.StringBuilder" from Java as builder\nUse "java.util.Optional" from Java as maybe\nUse "java.lang.String" from Java as texts\nSay math.max(3, 7)\nSay math.sqrt(2) + 1\nSay math.PI\nSet id to ids.fromString("123e4567-e89b-12d3-a456-426614174000")\nSay id.version()\nSet b to builder.new("ab")\nSay b.append("cd").reverse().toString()\nSay maybe.empty() is nothing\nSay texts.join("-", ["a", "b"])\nSay math.floorDiv(7, 0)\nIf this fails:\n  Say "no: {error}"\n',
    ['7', '2.4142135623730951', '3.141592653589793', '1', 'dcba', 'yes', 'a-b', 'no: Java code used by this line failed: ArithmeticException: / by zero']);
  stops('java', 'Use "java.lang.Math" from Java as math\n\nSay math.nope(1)\n', /main\.thunder, line 3: The Java class "java\.lang\.Math" has no method named "nope".*\[TC508\]/);
  stops('java', 'Use "java.lang.Mth" from Java as math\nSay math.max(1, 2)\n', /line 2: There is no Java class called "java\.lang\.Mth"/);
});

test('Maven: a missing jar says the command, a jar is locked to its contents, and a build folder can be made again', { skip: noJava }, () => {
  withFile('Use "shop.Tax" from Maven "shop:tax" version "1.0" as tax\nSay tax.of($20)\n', (dir) => {
    // THUNDER_OFFLINE=1: nothing is fetched, so the missing jar stops with the command (online, run fetches it first).
    const run = () => thunder(['run', 'main.thunder', '--target', 'java'], dir, { THUNDER_OFFLINE: '1' }), lib = join(dir, 'generated', 'java', 'lib'), put = (rate) => {
      const src = join(dir, 'src-jar'), bin = (n) => join(dirname(JAVA.javac), process.platform === 'win32' ? `${n}.exe` : n); mkdirSync(join(src, 'shop'), { recursive: true }); mkdirSync(lib, { recursive: true });
      writeFileSync(join(src, 'shop', 'Tax.java'), `package shop; public class Tax { public static java.math.BigDecimal of(java.math.BigDecimal x) { return x.multiply(new java.math.BigDecimal("${rate}")); } }`);
      assert.equal(spawnSync(JAVA.javac, ['--release', '11', join(src, 'shop', 'Tax.java')], { encoding: 'utf8' }).status, 0);
      const j = spawnSync(dirname(JAVA.javac) === '.' ? 'jar' : bin('jar'), ['--create', '--file', join(lib, 'tax-1.0.jar'), '-C', src, 'shop/Tax.class'], { encoding: 'utf8' }); assert.equal(j.status, 0, j.stderr);
    };
    const first = run(); assert.equal(first.status, 2); assert.match(first.stderr, /shop:tax 1\.0, which is not downloaded yet\. It was not fetched[^]*mvn -q -f ".*pom\.xml" dependency:copy-dependencies/);
    put('0.07'); const second = run(); assert.equal(second.status, 0, second.stderr); assert.equal(second.stdout.trim(), '1.4');
    assert.match(readFileSync(join(dir, 'thunder-java.lock.json'), 'utf8'), /"tax-1\.0\.jar": "[0-9a-f]{64}"/);
    put('0.08'); const third = run(); assert.equal(third.status, 2); assert.match(third.stderr, /tax-1\.0\.jar .* is not the file this program was locked to/);
  });
});

test('Go: calls, several answers, library values, and failures at the Thunder line', { skip: noGo }, () => {
  says('go', 'Use "strings" from Go as texts\nUse "net/url" from Go as urls\nUse "strconv" from Go as numbers\nUse "math" from Go as math\nSay texts.ToUpper("ça va")\nSay texts.Cut("a=b", "=")\nSay math.Pi\nSet u to urls.Parse("https://example.com/a?b=c")\nSay u.Host\nSay u.Hostname()\nSay numbers.Atoi("41") + 1\nSay numbers.Atoi("x")\nIf this fails:\n  Say "no: {error}"\n',
    ['ÇA VA', '[a, b, yes]', '3.141592653589793', 'example.com', 'example.com', '42', 'no: Go code used by this line failed: strconv.Atoi: parsing "x": invalid syntax']);
  stops('go', 'Use "math" from Go as math\n\nSay math.Nope(1)\n', /main\.thunder, line 3: The Go package "math" has nothing named "Nope".*\[TC508\]/);
  stops('go', 'Use "strings" from Go as texts\nSay texts.ToUpper(1)\n', /line 2: "strings\.ToUpper" does not take these values \(int\)/);
});

const goModules = join(process.env.GOPATH ?? join(homedir(), 'go'), 'pkg', 'mod', 'cache', 'download', 'github.com', 'mattn', 'go-shellwords', '@v', 'v1.0.12.zip');
// Offline (THUNDER_OFFLINE=1), a module that is not here stops with the command; otherwise run gets it (here from the
// computer's module cache, GOPROXY=off, so no network), writes the lock file, and the same build is made again offline.
test('a Go module: the command offline, fetched on run, the lock file, and the same build offline', { skip: noGo || (existsSync(goModules) ? false : 'go-shellwords v1.0.12 is not on this computer') }, () => {
  withFile('Use "github.com/mattn/go-shellwords" from Go version "v1.0.12" as words\nSay words.Parse("a \\"b c\\" d")\n', (dir) => {
    const run = (env) => thunder(['run', 'main.thunder', '--target', 'go'], dir, env), out = join(dir, 'generated', 'go');
    assert.match(run({ THUNDER_OFFLINE: '1' }).stderr, /go-shellwords v1\.0\.12\)[^]*go mod tidy/);
    const fetched = run({ GOPROXY: 'off' }); assert.equal(fetched.stdout.trim(), '[a, b c, d]', fetched.stderr);
    assert.ok(existsSync(join(dir, 'thunder-go.lock.json')));
    rmSync(out, { recursive: true, force: true }); const again = run({ THUNDER_OFFLINE: '1' }); assert.equal(again.stdout.trim(), '[a, b c, d]', again.stderr);
  });
});

test('Rust: plain functions, Option and Result, and what cannot cross, at the Thunder line', { skip: noRust }, () => {
  says('rust', 'Use "f64" from Rust as floats\nUse "str" from Rust as texts\nUse "i64" from Rust as wholes\nSay floats.sqrt(2) + 1\nSay texts.to_uppercase("ça")\nSay wholes.checked_add(9223372036854775807, 1) is nothing\nSay wholes.MAX\nSay wholes.from_str_radix("zz", 16)\nIf this fails:\n  Say "no: {error}"\nSay wholes.pow(2, "a")\nIf this fails:\n  Say "no: {error}"\n',
    ['2.4142135623730951', 'ÇA', 'yes', '9223372036854775807', 'no: Rust code used by this line failed: invalid digit found in string', 'no: "i64::pow" does not take these values (int, str). In Rust it takes (i64, u32).']);
  stops('rust', 'Use "str" from Rust as texts\n\nSay texts.chars("abc")\n', /main\.thunder, line 3: "str::chars" takes or gives a kind of Rust value Thunder has none of/);
  stops('rust', 'Use "f64" from Rust as floats\n\nSay floats.nope(1)\n', /line 3: Rust has nothing called "f64::nope"/);
});

const crates = join(process.env.CARGO_HOME ?? join(homedir(), '.cargo'), 'registry', 'cache'), hasStrsim = existsSync(crates) && readdirSync(crates).some((d) => existsSync(join(crates, d, 'strsim-0.11.1.crate')));
test('a crate: its answer, the lock file, and a version that is not here', { skip: noRust || (hasStrsim ? false : 'strsim 0.11.1 is not on this computer') }, () => {
  withFile('Use "strsim" from Cargo version "0.11.1" as similar\nSay similar.levenshtein("kitten", "sitting")\n', (dir) => {
    const r = thunder(['run', 'main.thunder', '--target', 'rust'], dir); assert.equal(r.stdout.trim(), '3', r.stderr); assert.match(readFileSync(join(dir, 'thunder-rust.lock.json'), 'utf8'), /strsim 0\.11\.1/);
  });
  stops('rust', 'Use "strsim" from Cargo version "0.99.1" as similar\nSay similar.jaro("a", "b")\n', /strsim 0\.99\.1\)[^]*cargo fetch/);
});

test('methods of what a library gives back, in Python and TypeScript; a Thunder value has none', () => {
  withFile('Use fractions as fr\nSet f to fr.Fraction(1, 3)\nSay f.limit_denominator(2)\n', (dir) => assert.equal(thunder(['run', 'main.thunder'], dir).stdout.trim(), '1/2'));
  withFile('Use "node:url" from npm as urls\nSet u to urls.parse("http://x.y/z")\nSay u.format()\nSet t to urls.domainToASCII("x.y")\nSay t.nope()\n', (dir) => { const r = thunder(['run', 'main.thunder', '--target', 'typescript'], dir); assert.match(r.stdout, /^http:\/\/x\.y\/z\s*$/); assert.match(r.stderr, /line 5: .*this is a Thunder value/); });
  const c = compileCore('Set x to "a"\nSay x.nope()\n', { file: 'm.thunder' }); assert.deepEqual(c.diagnostics.map((d) => d.code), ['TC402']);
});
