import type { ObligationResolution, TestReport } from './index.js';
export function resolveObligations(ast: unknown): {
  obligations: ObligationResolution[];
  tests: TestReport;
  verified: number;
  declared: number;
  unverified: number;
  failed: number;
  evidence: { tested: number; partial: number; unverified: number; violated: number };
};
export const CLAIM_STATUS: Record<string, string>;
export function claimStatus(status: string): 'verified' | 'failed' | 'planned' | 'needs_verification';
/** Fold resolved obligations into an intent-proof-v1 artifact, in place: status, provenBy, evidenceLevel, evidenceWord per claim. */
export function foldObligations<P>(proof: P, resolved: ReturnType<typeof resolveObligations>): P;
