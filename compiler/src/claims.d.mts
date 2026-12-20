// Claims: what must always be true of a rule (docs/claims.md).
export const CLAIMS_SCHEMA: 'thunder-claims-v1';
export interface ClaimInput { kind?: string; from?: number | string; to?: number | string; decimals?: number; oneOf?: string[]; fields?: Record<string, ClaimInput> }
export interface Claim { id: string; says: string; when: string | null; then?: string; never?: string; enforce: 'block' | 'report'; fix?: string }
export interface ClaimSet { schema: 'thunder-claims-v1'; rule: { file: string; name: string; version: string | null }; inputs: Record<string, ClaimInput>; given: string[]; claims: Claim[] }
export interface ClaimExample { values: Record<string, unknown>; says: string; answer: string | null; /** What it does to the amounts it was given: "takes $10 from sender and adds $9 to recipient". */ moves?: string; stops?: string; line?: number | null; replayed?: 'thunder' }
export interface ClaimResult { id: string; says: string; words: string; hash: string; enforce: 'block' | 'report'; fix?: string; evidenceLevel: 'proven' | 'tested' | 'violated' | 'unverified'; reason: string | null }
export interface TestedClaims { ok: boolean; reason?: string; file?: string; line?: number | null; language?: string; notes?: string[]; inputs?: string[];
  /** How many input sets were tried, and whether that was every one there is. */
  checked?: number; all?: boolean; claims: (ClaimResult & { examples: ClaimExample[]; broken?: number; tried?: number; all?: boolean })[] }
export function readClaims(source: string | object): { ok: boolean; problems: string[]; claims: ClaimSet | null };
/** Claims on edge cases, with no solver: 'tested', 'violated' with examples that were run, or 'unverified' with a reason. */
export function testClaims(files: { path: string; source: string }[], claims: ClaimSet, options?: { most?: number; examples?: number }): TestedClaims;
export function claimText(claim: Claim): string;
export function claimHash(set: ClaimSet, claim: Claim): string;
