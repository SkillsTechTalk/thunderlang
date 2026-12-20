import type { Review } from './review.mjs';
export { REVIEW_SCHEMA, renderReview } from './review.mjs';
export { evidenceWord, evidenceMeaning } from './evidence-words.mjs';
/** A review of a git repository: the files that changed between two commits, or a commit and the working tree. */
export interface GitReview extends Review { base: string; head: string }
/**
 * The whole review, as `thunder review <base> [head]` runs it: what changed in meaning, claims (*.claims.json) that
 * broke, changed, or could not be checked, and nothing about code that was only written differently. Runs git and
 * Thunder only: it runs none of the repository's own programs except Thunder ones, on Thunder's engine, with limits.
 * Throws with a plain sentence when the folder is not a git repository or a commit is not there.
 */
export function reviewGit(base: string, head?: string | null, paths?: string[], options?: { cwd?: string }): GitReview;
