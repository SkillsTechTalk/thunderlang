// The workload benchmark (thunderbench/workloads): its expected answers are right, a wrong program fails the
// correctness run, a version that cannot run is shown and never passes under --strict, and the table and the JSON
// come from one result. Timing is never checked here (it is not stable enough for a test).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { WORKLOADS, dollars, refunds, invoices, orders } from '../../thunderbench/workloads/reference.mjs';
import { compileCore, runInProcess } from '../src/program.mjs';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '../../thunderbench/workloads');
const PROGRAM = readFileSync(join(DIR, 'workloads.thunder'), 'utf8');
const bench = (...a) => spawnSync(process.execPath, [join(DIR, 'run.mjs'), ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

test('the expected answers, worked out by hand for small inputs', () => {
  assert.equal(dollars(0n), '$0.00');
  assert.equal(dollars(123456789n), '$1,234,567.89');
  assert.equal(dollars(-5n), '-$0.05');
  assert.deepEqual(refunds(7, 0), { result: '0 approved, $0.00' });
  assert.deepEqual(orders(7, 0), { error: 'the largest of an empty list' });
  assert.deepEqual(invoices(7, 0), { result: '0 above $500, $0.00' });
  // Rounding half up at the cent: $193.815 (10% off $215.35) plus 8% tax ($15.5052 -> $15.51) is $209.325 -> $209.33.
  const sub10 = 21535n * 9n, tax = (sub10 * 8000n + 500000n) / 1000000n;
  assert.equal(tax, 1551n);
  assert.equal((sub10 + tax * 10n + 5n) / 10n, 20933n);
});

test('the Thunder program gives the expected answers on the engine, for every workload', () => {
  for (const [name, w] of Object.entries(WORKLOADS)) for (const size of [0, 1, 37, 400]) {
    const entry = compileCore(`${PROGRAM}\nsay ${w.work.replace(/_/g, ' ')}(${w.make.replace(/_/g, ' ')}(7, ${size}))\n`, { file: 'workloads.thunder' });
    assert.equal(entry.ok, true, JSON.stringify(entry.diagnostics));
    const out = runInProcess({ entry, cwd: '.', steps: null }), want = w.expected(7, size);
    const last = out.stdout.trimEnd().split('\n').pop();
    if (want.error) assert.equal(out.status, 1, `${name} ${size}: ${out.stdout}`);
    else { assert.equal(out.status, 0, `${name} ${size}: ${out.stderr}`); assert.equal(last, want.result, `${name} ${size}`); }
  }
});

test('--check on the engine passes; JSON and table say the same', { timeout: 300000 }, () => {
  const j = bench('--check', '--only', 'engine', '--json');
  assert.equal(j.status, 0, j.stderr);
  const r = JSON.parse(j.stdout);
  assert.equal(r.schema, 'thunderbench-workloads-v1');
  assert.equal(r.verdict.status, 'pass');
  assert.equal(r.correctness.length, 3 * r.settings.checkSizes.length);
  assert.ok(r.correctness.every((c) => c.ok));
  assert.ok(r.settings.checkSizes.includes(0) && r.settings.checkSizes.includes(10000));
  assert.deepEqual(r.warm, []); // correctness only: nothing is timed
  const t = bench('--check', '--only', 'engine');
  assert.equal(t.status, 0);
  assert.match(t.stdout, /Result: every version gave the expected answer\./);
  assert.match(t.stdout, /orders\s+0\s+stops, as expected/);
});

test('a deliberately wrong program fails the correctness run (exit 1) and is never timed', { timeout: 300000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'tb-workloads-wrong-'));
  try {
    // At most $100 becomes below $100: only the requests of exactly $100 change, and 10,000 items include some.
    const wrong = PROGRAM.replace("request's amount is at most $100", "request's amount is below $100");
    assert.notEqual(wrong, PROGRAM);
    writeFileSync(join(dir, 'wrong.thunder'), wrong);
    const r = bench('--program', join(dir, 'wrong.thunder'), '--only', 'engine', '--workloads', 'refunds', '--sizes', '10000', '--samples', '3', '--warmups', '0', '--cold', '1', '--json');
    assert.equal(r.status, 1, r.stderr);
    const j = JSON.parse(r.stdout);
    assert.equal(j.verdict.status, 'fail');
    assert.ok(j.verdict.wrong.some((x) => /refunds, 10000 items: expected "2326 approved/.test(x)), j.verdict.wrong.join('\n'));
    assert.ok(j.warm.every((x) => x.skipped), 'a wrong answer is never timed');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a version that cannot run is shown; --strict makes it exit 2, never a pass', { timeout: 300000 }, () => {
  // An empty PATH apart from Node: no Python and no Rust.
  const env = { ...process.env, PATH: dirname(process.execPath), THUNDER_PYTHON: '' };
  const r = spawnSync(process.execPath, [join(DIR, 'run.mjs'), '--check', '--workloads', 'refunds', '--strict', '--json'], { encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
  const j = JSON.parse(r.stdout);
  assert.equal(r.status, 2, r.stderr);
  assert.equal(j.verdict.status, 'incomplete');
  for (const id of ['python-hand', 'python-generated', 'rust-hand', 'rust-generated']) assert.equal(j.versions[id].ran, false, id);
  assert.equal(j.versions.engine.ran, true);
  assert.equal(j.verdict.notRun.length, 4);
  const loose = spawnSync(process.execPath, [join(DIR, 'run.mjs'), '--check', '--workloads', 'refunds'], { encoding: 'utf8', env });
  assert.equal(loose.status, 0);
  assert.match(loose.stdout, /NOT RUN\s+Rust \(by hand\)/);
  assert.equal(bench('--nonsense').status, 2);
});
