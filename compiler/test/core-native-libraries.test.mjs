// Real dependencies are opt-in, as in core-dotnet.test.mjs. With populated
// caches, THUNDER_OFFLINE=1 THUNDER_NETWORK_TESTS=1 runs these without a network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { buildProject } from '../src/core/project.mjs';
import { findJava } from '../src/core/java-run.mjs';
import { goToolchain } from '../src/core/go-run.mjs';
import { rustToolchain } from '../src/core/rust-run.mjs';
import { pythonModulesUsed, refusalText } from '../src/core/engine-core.mjs';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const fixtures = [
  {
    target: 'java', use: 'Use "org.apache.commons.lang3.StringUtils" from Maven "org.apache.commons:commons-lang3" version "3.20.0" as words',
    calls: ['words.reverse("stressed")', 'words.repeat("Hi", 3)'], output: ['desserts', 'HiHiHi'],
    pkg: 'org.apache.commons:commons-lang3', version: '3.20.0', manifest: 'pom.xml', expected: '<artifactId>commons-lang3</artifactId>',
    fail: 'words.repeat("Hi", 999999999999999999999999)', tool: findJava,
  },
  {
    target: 'go', use: 'Use "github.com/bmatcuk/doublestar/v4" from Go version "v4.10.0" as paths',
    calls: ['paths.Match("**/*.go", "src/main.go")', 'paths.Match("**/*.go", "src/main.rs")'], output: ['yes', 'no'],
    pkg: 'github.com/bmatcuk/doublestar/v4', version: 'v4.10.0', manifest: 'go.mod', expected: 'require github.com/bmatcuk/doublestar/v4 v4.10.0',
    fail: 'paths.Match("[", "file")', tool: goToolchain,
  },
  {
    target: 'rust', use: 'Use "strsim" from crates version "0.11.1" as words',
    calls: ['words.levenshtein("cat", "coat")', 'words.levenshtein("cat", "cat")'], output: ['1', '0'],
    pkg: 'strsim', version: '0.11.1', manifest: 'Cargo.toml', expected: 'package = "strsim", version = "=0.11.1"',
    fail: 'words.levenshtein(5, "cat")', tool: rustToolchain,
  },
];
const program = (f) => [f.use, ...f.calls.map((c) => 'Say ' + c)].join('\n') + '\n';
const read = (file) => readFileSync(file, 'utf8');
function files(t, source) {
  const root = mkdtempSync(join(tmpdir(), 'thunder-libraries-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const single = join(root, 'main.thunder');
  writeFileSync(single, source);
  return { root, single };
}
function thunder(root, target, command = 'run') {
  const r = spawnSync(process.execPath, [cli, command, '--core', 'main.thunder', '--target', target], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return r.stdout.trim();
}

for (const f of fixtures) {
  test(`${f.target} builds a pinned manifest, records the dependency, then removes it when unused`, (t) => {
    const { root, single } = files(t, program(f));
    const steps = thunder(root, f.target, 'build');
    if (f.target === 'java') assert.match(steps, /pom\.xml.*Maven/);
    if (f.target === 'go') assert.match(steps, /go run -mod=mod/);
    if (f.target === 'rust') assert.match(steps, /cargo run --manifest-path/);
    const out = join(root, 'generated', f.target);
    const manifest = join(out, f.manifest);
    assert.ok(read(manifest).includes(f.expected));
    assert.ok(read(manifest).includes(f.version));
    const record = JSON.parse(read(join(out, 'thunder-build.json')));
    assert.deepEqual(record.libraries.map((m) => [m.name, m.version]), [[f.pkg, f.version]]);
    writeFileSync(single, 'Say 12\n');
    assert.ok(buildProject({ root, single, target: f.target }).ok);
    assert.ok(!existsSync(manifest) || !read(manifest).includes(f.version));
  });

  test(`${f.target} imports cannot be silently ignored on another target or the engine`, (t) => {
    const cfg = files(t, program(f));
    for (const target of ['python', 'typescript', 'csharp', 'java', 'go', 'rust', 'react']) {
      if (target === f.target) continue;
      const b = buildProject({ ...cfg, target });
      assert.equal(b.ok, false);
      assert.ok(b.results[0].diagnostics.some((d) => d.line === 1 && d.code === 'TC412' && d.message.includes('--target ' + f.target)));
      assert.ok(!existsSync(b.outDir));
    }
    assert.match(refusalText(pythonModulesUsed([compileCore(program(f))])), new RegExp('--target ' + f.target));
  });

  test(`${f.target} rejects conflicting versions in different files before writing`, (t) => {
    const { root } = files(t, '');
    mkdirSync(join(root, 'src'));
    writeFileSync(join(root, 'thunder.toml'), '[project]\nname = "demo"\n');
    writeFileSync(join(root, 'src', 'a.thunder'), program(f));
    writeFileSync(join(root, 'src', 'b.thunder'), program(f).replace(f.version, f.version + '-rc1'));
    const b = buildProject({ root, target: f.target });
    assert.ok(!b.ok && !existsSync(b.outDir));
    assert.equal(b.results[1].diagnostics[0].code, 'TC413');
  });

  test(`${f.target} runs real ${f.pkg} calls and catches a failure from a Test block`,
    { skip: process.env.THUNDER_NETWORK_TESTS !== '1' ? 'set THUNDER_NETWORK_TESTS=1 to resolve packages' : f.tool().error || false }, (t) => {
      const { root } = files(t, program(f) + `\nTest "library boundary":\n  Expect ${f.fail} to fail\n`);
      assert.deepEqual(thunder(root, f.target).split(/\r?\n/), f.output);
      assert.match(thunder(root, f.target, 'test'), /1 passed, 0 failed/);
    });
}

test('named Go subpackages resolve through their module, and multiple imports need one requirement', (t) => {
  const cfg = files(t, 'Use "example.net/demo/check" from Go "example.net/demo" version "v1.2.0" as checks\nUse "example.net/demo/text" from Go "example.net/demo" version "v1.2.0" as words\nSay words.Format(checks.Read())\n');
  const b = buildProject({ ...cfg, target: 'go' });
  assert.ok(b.ok);
  assert.equal(read(join(b.outDir, 'go.mod')).match(/require example.net\/demo v1.2.0/g).length, 1);
  const code = read(join(b.outDir, 'main.go'));
  for (const sub of ['check', 'text']) assert.ok(code.includes(`"example.net/demo/${sub}"`));
});

test('rejects missing pins, ranges, paths, malformed names, bare aliases and non-call access', () => {
  for (const src of [
    'Use "strsim" from crates as words',
    'Use "strsim" from crates version "^0.11" as words',
    'Use "../strsim" from crates version "0.11.1" as words',
    'Use "strsim" from crates version "0.11.1"',
    'Use "one.two" from Maven "a:<x>" version "1.0" as lib',
    'Use "one.two" from Maven "a:b" version "1.0-SNAPSHOT" as lib',
    'Use "one.two" from Maven "a:b" version "[1,3)" as lib',
    'Use "example.org/x" from Go as lib',
    'Use "../x" from Go as lib',
    'Use "example.org/x" from Go "example.org/y" version "v1.2.3" as lib',
    'Use "strings" from Go as words\nSay words.lower("hi")',
    'Use "strings" from Go as words\nSay words',
  ]) {
    const c = compileCore(src + '\n');
    assert.equal(c.ok, false, src);
    assert.ok(c.diagnostics.some((d) => ['TC108', 'TC402'].includes(d.code) && d.line === src.split('\n').length), src);
  }
});

// Since 2.7.0 a library's constants and variables can be read without parentheses (words.<name>), so whether a name is a
// function is known only when Go builds: a function named without parentheses is still refused, there, at its Thunder line.
test('a Go function named without parentheses is refused at its line when Go builds', { skip: goToolchain().error || false }, (t) => {
  const { root } = files(t, 'Use "strings" from Go as words\nSay words.ToUpper\n');
  const r = spawnSync(process.execPath, [cli, 'run', '--core', 'main.thunder', '--target', 'go'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr + r.stdout, /line 2: "strings\.ToUpper" is a function\. Call it with parentheses/);
});

test('Java standard calls resolve text and integer overloads and reject overflow', { skip: findJava().error || false }, (t) => {
  const { root } = files(t, 'Use "java.lang.Math" from Java as math\nUse "java.lang.Integer" from Java as ints\nSay math.max(3, 7)\nSay ints.parseInt("42") + 1\nTest "range":\n  Expect math.abs(999999999999999999999999) to fail\n');
  assert.deepEqual(thunder(root, 'java').split(/\r?\n/), ['7', '43']);
  assert.match(thunder(root, 'java', 'test'), /1 passed, 0 failed/);
});

test('Go calls nested functions, returns numbers and handles errors without truncation', { skip: goToolchain().error || false }, (t) => {
  const { root } = files(t, 'Use "strings" from Go as words\nUse "strconv" from Go as numbers\nSay words.Repeat(words.ToUpper("x"), 3)\nSay numbers.Atoi("42") + 1\nTest "range":\n  Expect words.Repeat("x", 999999999999999999999999) to fail\n  Expect numbers.Atoi("oops") to fail\n');
  assert.deepEqual(thunder(root, 'go').split(/\r?\n/), ['XXX', '43']);
  assert.match(thunder(root, 'go', 'test'), /1 passed, 0 failed/);
});
