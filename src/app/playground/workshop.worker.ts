import { workshopJob } from '../../../compiler/src/workshop.mjs';
self.onmessage = (event) => {
  try { self.postMessage(workshopJob(event.data)); }
  catch (error) { self.postMessage({ ok: false, error: error instanceof Error ? error.message : 'The program could not run.' }); }
};
