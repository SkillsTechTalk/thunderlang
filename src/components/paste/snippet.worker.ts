// The paste box's reading, off the page's thread: a paste that takes too long to read cannot freeze the page; the
// page stops this worker after a moment and says so.
import { readSnippet } from "../../../compiler/src/snippet.mjs";
import { guessLanguage } from "../../../compiler/src/guess-language.mjs";

type Job = { id: number; op: "read"; source: string; language: string | null } | { id: number; op: "guess"; source: string };

// Only what the page shows crosses back (no meaning trees).
const lean = (x: unknown): unknown => JSON.parse(JSON.stringify(x, (k, v) => (k === "expr" || k === "reading" || k === "span" || k === "anchor" ? undefined : v)));

self.onmessage = (e: MessageEvent<Job>) => {
  const job = e.data;
  let result: unknown;
  try {
    if (job.op === "guess") result = guessLanguage(job.source);
    else result = lean(readSnippet(job.source, { language: job.language }));
  } catch (err) {
    result = { crashed: err instanceof Error ? err.message : String(err) };
  }
  (self as unknown as Worker).postMessage({ id: job.id, result });
};
(self as unknown as Worker).postMessage({ ready: true });
