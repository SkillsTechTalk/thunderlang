// Runs the Thunder engine on its own thread, with a stack deep enough for the recursion Python allows (about 1000
// calls). engine.mjs starts it and waits for the answer (see runSync there).
import { workerData, parentPort } from 'node:worker_threads';
import { runInProcess, testInProcess, recordInProcess, serveInProcess } from './engine.mjs';

const { shared, port, job } = workerData;
const tell = (result) => {
  port.postMessage(result);
  Atomics.store(shared, 0, 1);
  Atomics.notify(shared, 0);
};
const failed = (e) => ({ status: 70, stdout: '', stderr: `The Thunder engine failed: ${e?.stack ?? e}\n` });
if (job.serve) {
  try { serveInProcess(job, tell, (why) => parentPort.postMessage({ stopped: why })); } catch (e) { tell(failed(e)); }
} else {
  let result;
  try {
    result = job.record ? recordInProcess(job) : job.tests ? testInProcess(job) : runInProcess(job);
  } catch (e) {
    result = failed(e);
  }
  tell(result);
}
