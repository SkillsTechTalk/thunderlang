// Each evaluation has an isolated worker and a wall-clock limit. Infinite loops cannot freeze either host UI.
export function createWorkshopExecutor(makeWorker, timeout = 10000) {
  return job => new Promise((resolve, reject) => {
    const worker = makeWorker();
    const stop = () => { clearTimeout(timer); worker.terminate(); };
    const timer = setTimeout(() => { stop(); reject(new Error('Stopped after 10 seconds. Check for a loop that never ends. Your program and inputs are kept.')); }, timeout);
    worker.onmessage = ev => { stop(); resolve(ev.data); };
    worker.onerror = () => { stop(); reject(new Error('The local engine could not load. Reload the page; your saved draft is kept.')); };
    worker.postMessage(job);
  });
}
