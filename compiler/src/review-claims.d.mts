/** Checks claims files in a review: give it to thunderReview as its `claims` option. */
export function reviewClaims(oldFiles: { path: string; source: string }[], newFiles: { path: string; source: string }[], touched: Set<string>, make: (...parts: unknown[]) => unknown): { items: unknown[]; claims: unknown[]; blocked: boolean };
