import type { ContractLine } from './model.d.mts';
export const RATTLE_NOTE: string;
/** One contract line as text: its lead ("Needs", "Promises") and what it says; "? " marks one shown as its own code. */
export function contractText(c: ContractLine): string;
