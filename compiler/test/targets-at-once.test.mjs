// thunder test --all-targets --jobs N: the languages are checked at the same time, each in a process of its own, and the
// report is the same as one language at a time: the same states, in the same order. A program that could reach something
// two languages share (a store, files, the network, a library, requests) is checked one language at a time, and says why.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { testEverywhere, renderEverywhere, jobsWords } from '../src/core/everywhere.mjs';
import { runPool, sharedEffects, defaultJobs } from '../src/core/targets-at-once.mjs';
import { buildProject } from '../src/core/project.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs');
// One temporary folder for this file: the jobs inherit it, so anything left behind by them is seen here, and only here.
const TMP = mkdtempSync(join(tmpdir(), 'thunder-jobs-test-'));
process.env.TMPDIR = TMP;
const leftovers = () => readdirSync(TMP).filter((f) => f.startsWith('thunder-targets-'));
process.on('exit', () => rmSync(TMP, { recursive: true, force: true }));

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
const inFolder = (src, f) => { const dir = mkdtempSync(join(TMP, 'program-')), file = join(dir, 'refund.thunder'); try { writeFileSync(file, src); return f(file, dir); } finally { rmSync(dir, { recursive: true, force: true }); } };
// What must be the same whichever way the languages ran: everything but `jobs` (how they ran, and the times).
const outcome = ({ jobs, ...r }) => r;
const states = (r) => r.targets.map((t) => `${t.target}:${t.state}`);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

test('the pool keeps the order given, never runs more than the limit at once, and starts nothing after a stop', async () => {
  for (const limit of [1, 2, 3, 8]) {
    let now = 0, most = 0;
    const waits = [30, 5, 20, 1, 15, 2, 25];
    const got = await runPool(waits, limit, async (ms, i) => { now++; most = Math.max(most, now); await sleep(ms); now--; return i; });
    assert.deepEqual(got, [0, 1, 2, 3, 4, 5, 6], `limit ${limit}`);
    assert.equal(most, Math.min(limit, waits.length), `limit ${limit}: at most ${limit} at once, and all of them used`);
  }
  assert.deepEqual(await runPool([], 4, async () => 1), [], 'nothing to run: nothing comes back');
  let started = 0;
  const stoppedAfterTwo = await runPool([1, 1, 1, 1, 1], 1, async () => { started++; await sleep(1); return 'ran'; }, () => started >= 2);
  assert.equal(started, 2); assert.deepEqual(stoppedAfterTwo.slice(0, 2), ['ran', 'ran']); assert.equal(stoppedAfterTwo[2], undefined);
  assert.ok(defaultJobs() >= 1 && defaultJobs() <= 4);
});

test('what two languages could share is found in the program, with its line; a pure rule shares nothing', () => {
  const effects = (src) => inFolder(src, (file) => { const b = buildProject({ root: null, single: file, includeTests: true, write: false, engine: 'thunder' }); assert.ok(b.ok, JSON.stringify(b.results.flatMap((r) => r.diagnostics))); return sharedEffects(b.results, dirname(file)).map((x) => `${x.what}@${x.line}`); });
  assert.deepEqual(effects(RULE), []);
  assert.deepEqual(effects(`A Habit has:\n  Name is text\n\nStore habits as a list of Habit\n\nTo count habits now:\n  Give the count of habits\n\nTest "none":\n  Expect count habits now to be 0\n`), ['keeps a store@4']);
  assert.deepEqual(effects(`To opening with name as text:\n  Set said to read file name\n  If this fails:\n    Give ""\n  Give said\n\nTest "missing":\n  Expect opening with "no-such-file.txt" to be ""\n`), ['reads or writes files@2']);
  assert.deepEqual(effects(`To status now:\n  Set page to the answer from GET "https://example.com/status"\n  If this fails:\n    Give "down"\n  Give page\n`), ['calls over the network@2']);
  assert.deepEqual(effects(`Use statistics as stats\n\n${RULE}`), ['uses a library@1']);
  assert.match(effects(`When someone calls GET /hello:\n  Give "hi"\n\nTest "hi":\n  Expect calling GET /hello to be "hi"\n`).join(), /answers requests/);
});

test('one language at a time and several at once give the same report, in the same order, run after run: passing, failing, a library, not installed', { timeout: 900000 }, () => {
  const was = process.env.THUNDER_GO; process.env.THUNDER_GO = '/no/such/go';
  try {
    for (const src of [RULE, RULE.replace('31 to be "refuse"', '31 to be "approve"'), `Use statistics as stats\n\n${RULE}\nTest "a library":\n  Expect stats.mean([1, 3]) to be 2\n`]) inFolder(src, (file, dir) => {
      const one = testEverywhere({ root: null, single: file, cwd: dir });
      assert.equal(one.jobs, undefined, 'without --jobs the report has nothing new');
      for (const jobs of [2, 6, 2]) {
        const many = testEverywhere({ root: null, single: file, cwd: dir, jobs });
        assert.deepEqual(outcome(many), outcome(one), `jobs ${jobs}`);
        assert.deepEqual(many.jobs.atOnce, !src.startsWith('Use'), 'a library is checked one language at a time');
        if (many.jobs.atOnce) assert.deepEqual(many.jobs.timing.map((t) => t.target).sort(), many.targets.map((t) => t.target).sort());
      }
      assert.ok(states(one).includes('go:not installed'));
      assert.deepEqual(leftovers(), [], 'every temporary folder is removed');
      assert.deepEqual(readdirSync(dir), ['refund.thunder'], 'nothing is written next to the program');
    });
  } finally { if (was === undefined) delete process.env.THUNDER_GO; else process.env.THUNDER_GO = was; }
});

test('time limits: a language that runs too long is "took too long" either way; a job that builds too long is stopped, and its folder removed', { timeout: 300000 }, () => inFolder(RULE, (file, dir) => {
  const targets = ['python', 'typescript'];
  const one = testEverywhere({ root: null, single: file, targets, timeout: 1, cwd: dir });
  const many = testEverywhere({ root: null, single: file, targets, timeout: 1, cwd: dir, jobs: 2 });
  assert.deepEqual(states(one), ['python:took too long', 'typescript:took too long']);
  assert.deepEqual(outcome(many), outcome(one));
  const stuck = testEverywhere({ root: null, single: file, targets, timeout: 1, buildTime: 1, cwd: dir, jobs: 2 });
  assert.deepEqual(states(stuck), ['python:took too long', 'typescript:took too long']);
  assert.match(stuck.targets[0].why, /building and running/);
  assert.equal(stuck.agree, false);
  assert.deepEqual(leftovers(), []);
}));

test('a job that crashes is "stopped" with what it said, and the others still report; the order stays', { timeout: 300000 }, () => inFolder(RULE, (file, dir) => {
  const r = testEverywhere({ root: null, single: file, targets: ['python', 'no-such-language', 'typescript'], cwd: dir, jobs: 3 });
  assert.deepEqual(r.targets.map((t) => t.target), ['python', 'no-such-language', 'typescript']);
  assert.equal(r.targets[1].state, 'stopped'); assert.match(r.targets[1].why, /TypeError|undefined/);
  assert.equal(r.targets[0].state, 'agrees'); assert.equal(r.targets[2].state, 'agrees');
  assert.equal(r.agree, false, 'a job that stopped is never agreement');
  assert.deepEqual(leftovers(), []);
}));

test('nothing to check, one language, or --jobs 1: the languages run in this process, and the report says so', () => inFolder(RULE, (file, dir) => {
  const none = testEverywhere({ root: null, single: file, targets: [], cwd: dir, jobs: 4 });
  assert.deepEqual([none.targets, none.jobs.atOnce, none.complete], [[], false, true]);
  const single = testEverywhere({ root: null, single: file, targets: ['typescript'], cwd: dir, jobs: 4 });
  assert.equal(single.jobs.atOnce, false); assert.match(jobsWords(single.jobs, 1).join(), /one at a time, as there is only one/);
  const once = testEverywhere({ root: null, single: file, targets: ['python', 'typescript'], cwd: dir, jobs: 1 });
  assert.match(renderEverywhere(once), /--jobs 1: the languages were checked one at a time\.$/);
  assert.match(jobsWords({ asked: 3, atOnce: false, shared: [{ file: 'a.thunder', line: 4, what: 'keeps a store' }] }, 6).join('\n'), /one at a time[\s\S]*it keeps a store \(a\.thunder, line 4\)/);
}));

test('thunder test --jobs: refused without --all-targets or with a bad number; it says what ran at once, and why not', { timeout: 600000 }, () => inFolder(RULE, (file, dir) => {
  const cli = (...a) => spawnSync(process.execPath, [CLI, 'test', ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  let r = cli(file, '--jobs', '2'); assert.equal(r.status, 2); assert.match(r.stderr, /--jobs is for thunder test --all-targets/);
  for (const bad of ['--jobs=0', '--jobs=two', '--jobs=1000']) { r = cli(file, '--all-targets', bad); assert.equal(r.status, 2, bad); assert.match(r.stderr, /--jobs takes a whole number/); }
  r = cli(file, '--all-targets', '--jobs', '3', '--json');
  const j = JSON.parse(r.stdout); assert.equal(j.jobs.asked, 3);
  const plain = cli(file, '--all-targets', '--json'); assert.deepEqual(outcome(j), JSON.parse(plain.stdout)); assert.equal(r.status, plain.status);
  r = cli('--jobs', file, '--all-targets'); assert.match(r.stdout, new RegExp(`--jobs ${defaultJobs()}: the 6 languages were checked at the same time`));
  writeFileSync(file, `A Habit has:\n  Name is text\n\nStore habits as a list of Habit\n\nTo count habits now:\n  Give the count of habits\n\nTest "none":\n  Expect count habits now to be 0\n`);
  r = cli(file, '--all-targets', '--jobs', '4');
  assert.match(r.stdout, /--jobs 4: the languages were checked one at a time\. Every language runs in the same folder[\s\S]*it keeps a store \(refund\.thunder, line 4\)/);
  writeFileSync(file, 'To double with n as whole number:\n  Give n * 2\n');
  r = cli(file, '--all-targets', '--jobs', '4'); assert.equal(r.status, 0); assert.match(r.stdout, /no Test blocks found/);
  assert.deepEqual(leftovers(), []);
}));

test('Ctrl-C while the languages are checked at once: every job is stopped and every temporary folder removed', { timeout: 120000 }, async () => {
  // A temporary folder of its own, so the Rust runtime is built afresh: slow enough to stop in the middle.
  const own = mkdtempSync(join(TMP, 'cancel-')), dir = mkdtempSync(join(TMP, 'program-'));
  writeFileSync(join(dir, 'refund.thunder'), RULE);
  const p = spawn(process.execPath, [CLI, 'test', 'refund.thunder', '--all-targets', '--jobs', '6'], { cwd: dir, detached: true, stdio: 'ignore', env: { ...process.env, TMPDIR: own } });
  const ended = new Promise((ok) => p.on('exit', (code, signal) => ok({ code, signal })));
  const jobsFolder = () => readdirSync(own).filter((f) => f.startsWith('thunder-targets-')).map((f) => join(own, f)).find((d) => readdirSync(d).length > 0);
  for (let i = 0; i < 600 && !jobsFolder(); i++) await sleep(50);
  const folder = jobsFolder(); assert.ok(folder, 'the jobs started');
  process.kill(-p.pid, 'SIGINT');
  const end = await ended; assert.ok(end.signal === 'SIGINT' || end.code === 130, JSON.stringify(end));
  let alive = true;
  for (let i = 0; i < 200 && alive; i++) { alive = spawnSync('pgrep', ['-f', own], { encoding: 'utf8' }).stdout.trim() !== ''; if (alive) await sleep(50); }
  assert.equal(alive, false, 'no job is still running');
  assert.equal(existsSync(folder), false, 'the jobs\' folder is removed');
  assert.deepEqual(readdirSync(own).filter((f) => f.startsWith('thunder-targets-')), []);
  rmSync(own, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true });
});
