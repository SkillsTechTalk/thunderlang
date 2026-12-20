/** Checks claims files in a review: give it to thunderReview as its `claims` option. */
/**
 * A claim broken before and after a change: how many of the cases tried are newly broken, broken on both sides, no longer
 * broken, or could not be tried on the version from before, with the newly broken examples run on both versions.
 */
export function brokenOnBothSides(before: { files: { path: string; source: string }[]; set: unknown }, after: { files: { path: string; source: string }[]; set: unknown }, id: string, options?: { most?: number; examples?: number }):
  | { fresh: { values: Record<string, unknown>; says: string; answer: string | null; before: string }[]; newly: number; still: number; fixed: number; unknown: number; tried: number }
  | { disagreement: Record<string, unknown> } | null;
export function reviewClaims(oldFiles: { path: string; source: string }[], newFiles: { path: string; source: string }[], touched: Set<string>, make: (...parts: unknown[]) => unknown): { items: unknown[]; claims: unknown[]; blocked: boolean };
