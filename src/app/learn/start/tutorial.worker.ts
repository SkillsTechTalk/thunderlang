import { beginnerJob } from '../../../../compiler/src/beginner.mjs';
self.onmessage = event => {
  try { self.postMessage(beginnerJob(event.data)); }
  catch (err) { self.postMessage({ ok: false, problem: { message: err instanceof Error ? err.message : 'The program stopped.', hint: 'Your code is kept. Try again.' } }); }
};
