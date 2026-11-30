// thunder-same-v1: does new code mean the same as old code? (see src/same.mjs)
export const SAME_SCHEMA: 'thunder-same-v1';
export type SameStatus = 'same' | 'different' | 'only-old' | 'only-new' | 'cannot-check';
type Where = { file: string; line: number; language: string };
export interface SameItem { name: string; status: SameStatus; reason: string; old?: Where; new?: Where; counterexample?: { values: Record<string, unknown>; facts: string; old: string; new: string } }
export interface SameReport { schema: 'thunder-same-v1'; verdict: 'same' | 'different' | 'partly-checked'; counts: Record<SameStatus, number>; items: SameItem[]; unreadable: { path: string; reason: string }[] }
export function nameKey(name: string): string;
/** `unsure`: not shown to be the same, and no difference found (part not read, or too many cases to try all of). */
export interface RuleComparison { same: boolean; tried: number; total?: number; capped?: boolean; unsure?: boolean; reason?: string; counterexample?: SameItem['counterexample'] }
export function compareRules(oldItem: unknown, newItem: unknown): RuleComparison | null;
export function comparePlainRules(a: unknown, b: unknown): RuleComparison;
export function sameMeaning(oldFiles: { path: string; source: string | null; size?: number }[], newFiles: { path: string; source: string | null; size?: number }[]): SameReport;
export function renderSame(report: SameReport): string;
