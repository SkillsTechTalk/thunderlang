// Types for @skillstech/thunderlang/program (src/program.mjs). Results are plain objects; see docs/core.md.
export interface CoreDiagnostic { code: string; line: number; message: string; hint?: string; [k: string]: unknown }
export interface CoreResult { ok: boolean; program?: unknown; info?: unknown; diagnostics: CoreDiagnostic[]; file?: string; module?: string; kind?: string; [k: string]: unknown }
export interface RunOutput { status: number; stdout: string; stderr: string; [k: string]: unknown }
/** One statement of a recorded run: the values it changed, what it printed, and where a choice or a loop went. */
export interface RecordedStep {
  n: number; file: string; line: number; depth: number; fn: string | null; kind: string;
  changes?: Array<{ name: string; before?: string; after: string }>; said?: string; gives?: string; failed?: boolean; next?: number | null;
}
/** A recorded run (the Time Machine). A program that can't be run here has no steps. */
export interface Recording extends RunOutput { steps: RecordedStep[]; truncated?: boolean }
export type ReadText = ((path: string, cwd: string) => string) | null;
export const CORE_VERSION: string;
export const CODES: Record<string, unknown>;
export function compileCore(source: string, options?: { file?: string; imported?: unknown[]; srcModules?: unknown[] }): CoreResult;
export function diagnosticsText(result: CoreResult): string;
export function parseCore(source: string, ...rest: unknown[]): unknown;
export function checkCore(...args: unknown[]): unknown;
export function formatCore(source: string, options?: { width?: number }): string;
export function formatDiagnostic(...args: unknown[]): string;
export function runInProcess(options: { entry: CoreResult; cwd: string; deeper?: boolean; readText?: ReadText }): RunOutput;
export function recordedRun(options: { entry: CoreResult; cwd: string; readText?: ReadText }): Recording;
export function testInProcess(options: { results: CoreResult[]; cwd: string; deeper?: boolean; readText?: ReadText }): RunOutput;
export interface ScreenAppHandle { render(): unknown; readonly screen: string | null; press(label: string, nth?: number): { off: boolean; tree: unknown }; type(label: string, text: string, nth?: number): { tree: unknown; problem: string | null } }
/** The same handle, by the name apps expect. */
export type ScreenApp = ScreenAppHandle;
export function screenApp(options: { entry: CoreResult; cwd?: string; readText?: ReadText }): ScreenAppHandle;
export function screenOutline(tree: unknown, indent?: string): string;
export function toPython(program: unknown, info: unknown, options?: { source?: string; imports?: unknown[] }): string;
export function toTypeScript(program: unknown, info: unknown, options?: { source?: string; imports?: unknown[] }): string;
export function toCSharp(program: unknown, info: unknown, options?: { source?: string; module?: string; namespace?: string; imports?: unknown[] }): string;
export function toJava(program: unknown, info: unknown, options?: { source?: string; module?: string; imports?: unknown[]; pkg?: string }): string;
export function toGo(program: unknown, info: unknown, options: { source?: string; module?: string; ns: unknown }): string;
export function goNamespaces(results: CoreResult[]): Map<string, unknown>;
export function toRust(program: unknown, info: unknown, options?: { source?: string; imports?: unknown[] }): string;
export function toReact(program: unknown, info: unknown, options?: { source?: string }): string;
export function hasScreens(info: unknown): boolean;
export function pythonToCore(source: string): { core: string; functions: Array<{ name: string; exact: boolean; conditional: boolean }>; [k: string]: unknown };
/**
 * Python, Java, JavaScript, TypeScript, C# or Go printed as Thunder Core; never a guess (see docs/core.md).
 * `earlier`: the code this builds on, oldest first. What it needs from there is translated with it and given in `needs`.
 */
export function codeToCore(source: string, language: string, options?: { earlier?: string[] }): {
  needs?: { names: string[]; core: string; functions: Array<{ name: string; exact: boolean; [k: string]: unknown }>; notTranslated: Array<{ line: number | null; code: string; why: string }> };
  core: string;
  language: string;
  functions: Array<{ name: string; coreName: string | null; line: number; exact: boolean; /** Exact only while what it assumes holds; the assumptions are not checked when it runs. */ conditional: boolean; notTranslated: Array<{ line: number | null; code: string; why: string }>; assumptions: Array<{ line: number | null; says: string }>; [k: string]: unknown }>;
  module: { notTranslated: Array<{ line: number | null; code: string; why: string }> };
};
/** The language of a file name when Thunder prints it as Core ('java', 'go', …), or null. */
export function coreLanguageForFile(file: string): string | null;
export const CORE_LANGUAGES: string[];
export { examplesOf, EXAMPLES_SCHEMA, type ThunderExample, type ThunderExamples } from './examples.mjs';
export { templateOf, TEMPLATE_SCHEMA, type ThunderTemplate, type ThunderTemplateField, type ThunderTemplateMissing } from './template.mjs';
export { EVIDENCE_LEVELS, EVIDENCE_WORDS, evidenceWord, evidenceMeaning, combineEvidence } from './evidence-words.mjs';
export { CLAIMS_SCHEMA, readClaims, testClaims, claimText, claimHash, type ClaimSet, type Claim, type ClaimInput, type ClaimResult, type TestedClaims } from './claims.mjs';
export { reviewClaims } from './review-claims.mjs';
export { sameAnswers } from './review-same.mjs';
export { symbolAt, definitionsAt, referencesAt, renameAt, applyRename, type ThunderFile, type ThunderLocation, type ThunderSymbol, type ThunderRename } from './symbols.mjs';
export { coreChanges, affectedBy, CORE_CHANGES_SCHEMA, AFFECTED_SCHEMA, type CoreChanges, type CoreChange, type Affected } from './core-changes.mjs';
export { withCoreBehaviour } from './core-changes.mjs';
export { coreServiceFacts } from './core-services.mjs';
