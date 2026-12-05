export interface ThunderFile { path: string; source: string }
/** A place in a file: 1-based line and column, and the length of the name as written there. */
export interface ThunderLocation { path: string; line: number; col: number; length: number }
export interface ThunderSymbol {
  id: string;
  kind: 'function' | 'type' | 'alternative' | 'value' | 'local' | 'input' | 'mission';
  /** In words: "function", "data type", "input field", "rule", … */
  what: string;
  name: string;
  definitions: ThunderLocation[];
  references: ThunderLocation[];
}
export type ThunderRename =
  | { ok: true; symbol: { id: string; kind: string; what: string; name: string }; edits: Array<ThunderLocation & { newText: string }> }
  | { ok: false; problem: string };
/** The name at a position (1-based line and col), with where it is defined and used, or null. */
export function symbolAt(files: ThunderFile[], path: string, pos: { line: number; col: number }): (ThunderSymbol & { at: ThunderLocation }) | null;
export function definitionsAt(files: ThunderFile[], path: string, pos: { line: number; col: number }): ThunderLocation[];
export function referencesAt(files: ThunderFile[], path: string, pos: { line: number; col: number }, options?: { declaration?: boolean }): ThunderLocation[];
/** Every edit a rename needs, or why Thunder refuses it. Nothing is changed. */
export function renameAt(files: ThunderFile[], path: string, pos: { line: number; col: number }, newName: string): ThunderRename;
export function applyRename(files: ThunderFile[], edits: Array<ThunderLocation & { newText: string }>): ThunderFile[];
export function symbolIndex(files: ThunderFile[]): { occurrences: Array<ThunderLocation & { id: string; kind: string; name: string; def: boolean }>; results: unknown[] };
