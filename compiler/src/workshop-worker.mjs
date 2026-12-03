// Each evaluation has an isolated worker and a wall-clock limit. Infinite loops cannot freeze either host UI.
// The returned promise carries cancel(): it ends the worker at once (an effect cleanup calls it), so a result
// nobody will read does not keep running.
export function createWorkshopExecutor(makeWorker, timeout = 10000) {
  const seconds = Math.round(timeout / 100) / 10;
  return job => {
    let cancel = () => {};
    const promise = new Promise((resolve, reject) => {
      const worker = makeWorker();
      let done = false;
      const stop = () => { done = true; clearTimeout(timer); worker.terminate(); };
      const timer = setTimeout(() => { stop(); reject(new Error(`Stopped after ${seconds} second${seconds === 1 ? '' : 's'}. Check for a loop that never ends. Your program and inputs are kept.`)); }, timeout);
      worker.onmessage = ev => { stop(); resolve(ev.data); };
      worker.onmessageerror = () => { stop(); reject(new Error('The local engine sent a result this page could not read. Your program is kept; run it again.')); };
      worker.onerror = () => { stop(); reject(new Error('The local engine could not load. Reload the page; your saved draft is kept.')); };
      cancel = () => { if (!done) { stop(); reject(Object.assign(new Error('Cancelled.'), { cancelled: true })); } };
      worker.postMessage(job);
    });
    promise.cancel = () => cancel();
    return promise;
  };
}
