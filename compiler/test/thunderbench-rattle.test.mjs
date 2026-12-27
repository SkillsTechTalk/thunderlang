// The Rattle track (thunderbench/rattle/) is optional: Rattle needs x86-64 Linux and a compiler built from source.
// Without it, every Rattle path must say "incomplete", with the reason, and never count as a result for either side.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findRattle, runRattleBench, countThunder, PIN, TASKS, COUNTING } from '../../thunderbench/rattle/run.mjs';

test('without the pinned Rattle, every reason is said and nothing is proved by Rattle', () => {
  assert.match(PIN.commit, /^[0-9a-f]{40}$/);
  assert.match(findRattle({}).reason, /^tool unavailable: RATTLE_HOME is not set/);
  assert.match(findRattle({ RATTLE_HOME: '/nowhere' }, { platform: 'darwin', arch: 'arm64' }).reason, /only on x86-64 Linux, and this is darwin\/arm64/);
  assert.match(findRattle({ RATTLE_HOME: '/nowhere' }, { platform: 'linux', arch: 'x64' }).reason, /build\/rattle is not there/);
  for (const env of [{}, { RATTLE_HOME: '/nowhere' }]) assert.equal(findRattle(env).available, false);
});

test('the runner reports each Rattle path incomplete, and still runs Thunder\'s own checks', async () => {
  // Without Z3, the list task is tried value by value and does not end soon: it is cut off, and said to be incomplete.
  const hasZ3 = (await import('node:child_process')).spawnSync(process.env.THUNDER_Z3 || 'z3', ['--version']).status === 0;
  const r = await runRattleBench({ repeat: 1, env: {}, thunderTimeoutSeconds: hasZ3 ? 120 : 5 });
  assert.equal(r.rattle.available, false);
  assert.deepEqual(r.tasks.map((t) => t.id), TASKS.map((t) => t.id));
  assert.equal(r.counting.frozen, COUNTING.frozen);
  for (const t of r.tasks) {
    assert.equal(t.rattle.status, 'incomplete', t.id); assert.match(t.rattle.reason, /^tool unavailable/);
    assert.equal(t.rattle.bug.status, 'incomplete'); assert.equal(t.rattle.counts, 'not measured');
    assert.equal(t.export.rattle.status, 'incomplete'); assert.match(t.export.meaning, /interoperability only/);
    assert.ok(['proven', 'tested', 'violated', 'unverified', 'incomplete'].includes(t.thunder.status), t.thunder.status);
  }
  // Thunder's own path does not depend on Rattle. With Z3 the first two are proven; without it, never "proven" wrongly.
  const by = Object.fromEntries(r.tasks.map((t) => [t.id, t]));
  if (r.z3.available) {
    assert.equal(by.threshold.thunder.status, 'proven'); assert.equal(by['bounded-sum'].thunder.status, 'proven');
    assert.deepEqual(by.threshold.thunder.bug.counterexamples.map((c) => c.claim), ['APPROVE-2']);
  }
  // 64-bit multiplication is not modeled: said, never called proven.
  assert.notEqual(by['word-step'].thunder.status, 'proven');
  // What Thunder writes as Rattle: the threshold in full, the sum in part (never its sum as a length), no text op.
  assert.equal(by.threshold.export.complete, true);
  assert.equal(by['bounded-sum'].export.complete, false);
  assert.ok(by['bounded-sum'].export.functions[0].left.some((l) => /"sum" is not written/.test(l)));
  assert.equal(by['word-step'].export.written, false);
});

test('Thunder annotations are counted by the frozen rule', () => {
  const src = readFileSync(new URL('../../thunderbench/rattle/tasks/threshold/threshold.thunder', import.meta.url), 'utf8');
  assert.deepEqual(countThunder(src), { annotations: 4, proofSteps: 0 });
});
