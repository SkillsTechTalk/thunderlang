// Claims checked for every input, with the Z3 program installed on this computer. Node only (docs/claims.md).
import type { ClaimExample, ClaimResult, ClaimSet } from './claims.mjs';
export const CLAIMS_PROOF_SCHEMA: 'thunder-claims-proof-v1';
export interface ProveOptions { /** The full path of z3; else THUNDER_Z3, else the first on PATH. */ z3?: string | null; /** For each question. */ seconds?: number; signal?: AbortSignal | null; /** A folder whose own z3 is refused. */ project?: string | null }
type Files = { path: string; source: string }[];
interface Common { schema: 'thunder-claims-proof-v1'; compiler: string; status: 'proven' | 'violated' | 'incomplete'; solver: { name: 'z3'; version: string } | null; inputs: string[]; given: string[]; notes: string[]; trusted: string[]; problem?: { reason: string; file: string | null; line: number | null } }
export interface ClaimsProof extends Common { rule: { file: string; name: string; version: string | null; language: string | null; line: number | null }; scope: 'thunder-rule' | 'translation'; identity: { claims: string; rule: string; file: string; encoding: string } | null; summary: { proven: number; violated: number; unverified: number };
  claims: (ClaimResult & { evidenceWord: string; example: ClaimExample | null; query?: string; why?: 'empty' | 'never-reached' | 'always-true' | 'disagreement' })[] }
export interface SameProof extends Common { compare: true; evidenceLevel: 'proven' | 'violated' | 'unverified'; evidenceWord: string; reason: string | null; example: { values: Record<string, unknown>; says: string; before: string; after: string; replayed: 'thunder' } | null }
export function proveClaims(files: Files, claims: ClaimSet, options?: ProveOptions): Promise<ClaimsProof>;
/** Do two versions of a rule answer the same for every input? */
export function proveSame(oldFiles: Files, newFiles: Files, claims: ClaimSet, newClaims?: ClaimSet, options?: ProveOptions): Promise<SameProof>;
/** Why a saved record is out of date (empty when it is not). */
export function staleReasons(saved: unknown, files: Files, claims: ClaimSet): string[];
