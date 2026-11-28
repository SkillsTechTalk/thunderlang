export type EvidenceLevel = 'proven' | 'tested' | 'partial' | 'unverified' | 'violated';
export const EVIDENCE_LEVELS: EvidenceLevel[];
export const EVIDENCE_WORDS: Record<EvidenceLevel, { word: string; means: string }>;
export function evidenceWord(level: string): string | null;
export function evidenceMeaning(level: string): string | null;
export function combineEvidence(levels: Iterable<string>): EvidenceLevel;
