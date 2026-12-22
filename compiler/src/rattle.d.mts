import type { ContractLine } from './model.d.mts';
export const RATTLE_NOTE: string;
/** One contract line as text: its lead ("Needs", "Promises") and what it says; "? " marks one shown as its own code. */
export function contractText(c: ContractLine): string;
/** A clause's text in words, or null when any part of it is not certain. */
export function clauseWords(text: string): string | null;
/** A clause as a condition Thunder's checker reads, when that says exactly the same; null otherwise. `result` is `answer`. */
export function clauseCondition(text: string): { when: string | null; then: string; usesAnswer: boolean } | null;
