// thunder test --all-targets: one rule, the same tests in six languages; a wrong target is caught; a check that did not
// happen is never counted as one that passed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { testEverywhere, renderEverywhere } from '../src/core/everywhere.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs');
const RULE = `To refund with amount as money and days as whole number:
  Give "approve" when amount is at most $100 and days is at most 30
  Give "refuse" otherwise

Test "at the limit":
  Expect refund with $100 and 30 to be "approve"
Test "one cent over":
  Expect refund with $100.01 and 30 to be "refuse"
Test "one day late":
  Expect refund with $100 and 31 to be "refuse"
`;
const inFolder = (src, f) => { const dir = mkdtempSync(join(tmpdir(), 'thunder-everywhere-')), file = join(dir, 'refund.thunder'); try { writeFileSync(file, src); return f(file, dir); } finally { rmSync(dir, { recursive: true, force: true }); } };
const state = (r) => Object.fromEntries(r.targets.map((t) => [t.target, t.state]));
const checked = (r) => r.targets.filter((t) => t.state !== 'not installed');

test('five languages agree and a C# version with < in place of <= is caught, with the input, both answers, and the command; repaired, all agree', { timeout: 400000 }, () => inFolder(RULE, (file, dir) => {
  const change = (target, out) => {
    if (target !== 'csharp') return;
    const path = readdirSync(out).filter((f) => f.endsWith('.cs') && f !== 'ThunderRuntime.cs').map((f) => join(out, f)).find((f) => /compare\("<="/.test(readFileSync(f, 'utf8')));
    writeFileSync(path, readFileSync(path, 'utf8').replace('compare("<="', 'compare("<"'));
  };
  const r = testEverywhere({ root: null, single: file, change, cwd: dir });
  for (const t of checked(r)) assert.equal(t.state, t.target === 'csharp' ? 'differs' : 'agrees', JSON.stringify(t));
  const cs = r.targets.find((t) => t.target === 'csharp');
  if (cs.state === 'differs') {
    assert.deepEqual([r.agree, r.complete], [false, false]);
    assert.deepEqual(cs.differences.map((d) => [d.test, d.thunder]), [['at the limit', 'passes']]); assert.match(cs.differences[0].here, /refuse/);
    assert.equal(cs.command, 'thunder test refund.thunder --target csharp'); assert.match(renderEverywhere(r), /at the limit[\s\S]*Thunder: passes[\s\S]*C#: .*refuse/);
  }
  const fixed = testEverywhere({ root: null, single: file, cwd: dir });
  for (const t of checked(fixed)) assert.equal(t.state, 'agrees', JSON.stringify(t));
  assert.equal(fixed.agree, true); assert.equal(fixed.complete, checked(fixed).length === 6);
  assert.deepEqual(readdirSync(dir), ['refund.thunder'], 'nothing is written next to the program');
}));

test('a missing toolchain, a refused program, a slow run, and a crash each have their own state, and none is a pass', { timeout: 200000 }, () => inFolder(RULE, (file, dir) => {
  const was = process.env.THUNDER_GO; process.env.THUNDER_GO = '/no/such/go';
  try {
    const r = testEverywhere({ root: null, single: file, targets: ['typescript', 'go'], cwd: dir });
    assert.deepEqual(state(r), { typescript: 'agrees', go: 'not installed' }); assert.deepEqual([r.agree, r.complete], [true, false]);
    assert.match(renderEverywhere(r), /1 of 2 languages gave .*; 1 not checked/);
  } finally { if (was === undefined) delete process.env.THUNDER_GO; else process.env.THUNDER_GO = was; }
  const one = (change, timeout) => testEverywhere({ root: null, single: file, targets: ['typescript'], change, timeout, cwd: dir }).targets[0];
  const entry = (line) => (_, out) => writeFileSync(join(out, 'run_tests.ts'), line);
  assert.equal(one(entry('for (;;) {}\n'), 2000).state, 'took too long');
  const crash = one(entry('throw new Error("boom");\n')); assert.equal(crash.state, 'stopped'); assert.match(crash.why, /boom/);
  assert.equal(one(entry('process.exit(0);\n')).state, 'stopped', 'ended well but said nothing: not a pass');
  writeFileSync(file, `Use "node:os" from npm as os\n\n${RULE}`);
  const refused = testEverywhere({ root: null, single: file, targets: ['go'], cwd: dir });
  assert.equal(refused.agree && refused.complete, false);
}));

test('thunder test --all-targets: exit 1 when a test fails everywhere the same way, and the JSON names the program it was about', { timeout: 400000 }, () => inFolder(RULE.replace('31 to be "refuse"', '31 to be "approve"'), (file) => {
  const run = spawnSync(process.execPath, [CLI, 'test', file, '--all-targets', '--json'], { encoding: 'utf8' }), r = JSON.parse(run.stdout);
  assert.equal(run.status, 1); assert.deepEqual(r.tests.failed.map((t) => t.title), ['one day late']); assert.equal(r.agree, true, 'the languages agree that it fails');
  assert.equal(r.schema, 'thunder-targets-v1'); assert.match(r.program[0].sha256, /^[0-9a-f]{64}$/);
  const wrong = spawnSync(process.execPath, [CLI, 'run', file, '--all-targets'], { encoding: 'utf8' }); assert.equal(wrong.status, 2); assert.match(wrong.stderr, /--all-targets is for thunder test/);
}));

test('thunder build records what it was made from: the same twice, and different when the source or the target changes', () => inFolder(RULE, (file, dir) => {
  const build = (target) => { const r = spawnSync(process.execPath, [CLI, 'build', file, '--target', target], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return readFileSync(join(dir, 'generated', target, 'thunder-build.json'), 'utf8'); };
  const one = build('python'), j = JSON.parse(one);
  assert.equal(build('python'), one); assert.deepEqual([j.schema, j.target, j.entry, j.language, j.sources.length, j.libraries], ['thunder-build-v1', 'python', 'refund.thunder', '2', 1, []]);
  assert.ok(!one.includes(dir), 'no folder of this computer');
  assert.notEqual(build('go'), one);
  writeFileSync(file, `Use statistics as stats\n\n${RULE}`); const two = JSON.parse(build('python'));
  assert.notEqual(two.sources[0].sha256, j.sources[0].sha256); assert.deepEqual(two.libraries, [{ from: 'python', name: 'statistics' }]);
}));

test('a program only one language can run is "not compared", never "agrees"', () => inFolder(`Use statistics as stats\n\n${RULE}\nTest "a library":\n  Expect stats.mean([1, 3]) to be 2\n`, (file, dir) => {
  const r = testEverywhere({ root: null, single: file, targets: ['python'], cwd: dir }); if (r.targets[0].state === 'not installed') return;
  assert.equal(r.targets[0].state, 'not compared'); assert.equal(r.complete, false); assert.match(r.targets[0].why, /2 of 2|3 of 3|\d+ of \d+ tests pass here/); assert.match(renderEverywhere(r), /could not run this program/);
}));
