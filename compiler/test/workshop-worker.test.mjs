import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkshopExecutor } from '../src/workshop-worker.mjs';

// A stand-in Web Worker: records whether it was ended, and answers only when told to.
function fakeWorker() {
  const w = { terminated: false, posted: null, terminate() { w.terminated = true; }, postMessage(job) { w.posted = job; } };
  return w;
}

test('cancel() ends the worker at once, so a replaced run stops using the processor', async () => {
  const made = [];
  const execute = createWorkshopExecutor(() => { const w = fakeWorker(); made.push(w); return w; }, 5000);
  const run = execute({ source: 'Say 1' });
  assert.equal(made.length, 1); assert.equal(made[0].terminated, false);
  run.cancel();
  assert.equal(made[0].terminated, true);
  await assert.rejects(run, e => e.cancelled === true);
  run.cancel(); // twice is harmless
});

test('a result ends the worker; cancel after it changes nothing', async () => {
  let worker;
  const execute = createWorkshopExecutor(() => (worker = fakeWorker()), 5000);
  const run = execute({ source: 'Say 1' });
  worker.onmessage({ data: { ok: true } });
  assert.deepEqual(await run, { ok: true });
  assert.equal(worker.terminated, true);
  run.cancel();
});

test('the time-limit message names the real limit, and an unreadable message is reported', async () => {
  let worker;
  const execute = createWorkshopExecutor(() => (worker = fakeWorker()), 50);
  await assert.rejects(execute({}), /Stopped after 0\.1 seconds/);
  assert.equal(worker.terminated, true);
  const slow = createWorkshopExecutor(() => (worker = fakeWorker()), 2000);
  const run = slow({});
  worker.onmessageerror();
  await assert.rejects(run, /could not read/);
  assert.equal(worker.terminated, true);
});
