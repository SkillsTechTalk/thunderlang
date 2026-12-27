// Types for @skillstech/thunderlang/program (src/program.mjs). Results are plain objects; see docs/core.md.
export interface CoreDiagnostic { code: string; line: number; message: string; hint?: string; [k: string]: unknown }
export interface CoreResult { ok: boolean; program?: unknown; info?: unknown; diagnostics: CoreDiagnostic[]; file?: string; module?: string; kind?: string; [k: string]: unknown }
/**
 * Why a run ended, as data (docs/for-graders.md). The words in category, kind and operation are a contract:
 * they are added to, never renamed.
 */
export interface ThunderStop {
  schema: 'thunder-stop-v1';
  /** refusal: the program's own Stop with, Never rule, or Expect. runtime-error: a step that cannot be done. compile-error: nothing ran. limit: cut short. runner-error: the harness or engine failed. */
  category: 'refusal' | 'runtime-error' | 'compile-error' | 'limit' | 'runner-error';
  /** Stop, RuleBroken, ExpectationFailed, DividedByZero, NothingUsed, MissingValue, KindMismatch, LibraryFailed, ConversionFailed, CallFailed, SecretMissing, CallDepth, StepLimit, StackDepth, Problems, CannotRunHere, RunnerFailed; null for a code this version does not name. */
  kind: string | null;
  /** The Thunder code (TC507), or null when there is none. */
  code: string | null;
  /** What the program was doing ("stop with", "divide", "item at", …), or null when it is not known. */
  operation: string | null;
  /** The sentence, without the place and the code. */
  message: string;
  file: string | null;
  line: number | null;
  /** The lines of the calls that led there, nearest first. */
  reachedFrom: number[];
  /** For a compile-error: every problem. */
  diagnostics?: Array<{ file: string; code: string | null; line: number | null; message: string }>;
}
/** stop: there only when the run did not finish. handled: the stops an "If this fails:" took over, in order. */
export interface RunOutput { status: number; stdout: string; stderr: string; stop?: ThunderStop; handled?: ThunderStop[]; tests?: TestOutcome[]; [k: string]: unknown }
/** One test of a testInProcess run. */
export interface TestOutcome {
  title: string; file: string; line: number; passed: boolean; stop: ThunderStop | null;
  /** An observed numeric tie on a failed yes/no check. The alternative is a suggestion, never applied. */
  boundary?: { file: string; line: number; rule: string; operator: '<' | '>' | '<=' | '>='; value: string; change: string; message: string };
}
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
/**
 * The steps budget counts engine dispatches. One compiled numeric loop
 * dispatch covers up to 16 iterations across nested loops. A recorded run
 * always reports individual source statements. Counts can change by release.
 */
export function runInProcess(options: { entry: CoreResult; cwd: string; deeper?: boolean; readText?: ReadText; steps?: number | null }): RunOutput;
export function recordedRun(options: { entry: CoreResult; cwd: string; readText?: ReadText }): Recording;
/** All tests in a run share the same steps budget as runInProcess. */
export function testInProcess(options: { results: CoreResult[]; cwd: string; deeper?: boolean; readText?: ReadText; steps?: number | null }): RunOutput;
export const STOP_SCHEMA: 'thunder-stop-v1';
export const STOP_CATEGORIES: ReadonlyArray<ThunderStop['category']>;
/** The stop a run's error text tells of (the sentence the engine and every compiled target print), or null. */
export function stopFromText(text: string): ThunderStop | null;
export function stopFromCode(code: string, message: string, place?: { file?: string | null; line?: number | null; reachedFrom?: number[] }): ThunderStop;
/** A harness failure in the same shape. Never evidence about the program. */
export function runnerStop(error: unknown): ThunderStop;
/** The program refused on purpose with its own Stop (not a rule, not an Expect). */
export function isOwnStop(stop: ThunderStop | null | undefined): boolean;
/** The stop an error thrown by the engine stands for. Throws what it was given when that is not the program's doing. */
export function stopOf(error: unknown): ThunderStop;
/** Each call starts with a fresh engine dispatch budget. */
export function engineForCalls(options: { results: CoreResult[]; steps?: number }): { failed: string } | {
  mods: Array<{ globals: Map<string, unknown>; [k: string]: unknown }>;
  call(mod: unknown, f: { py: string }, args: unknown[]): unknown;
  /** The same call, never throwing. */
  tryCall(mod: unknown, f: { py: string }, args: unknown[]): { ok: true; value: unknown; handled: ThunderStop[] } | { ok: false; stop: ThunderStop; handled: ThunderStop[] };
  stopOf(error: unknown): ThunderStop;
  [k: string]: unknown;
};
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
export function codeToCore(source: string, language: string, options?: { earlier?: string[]; /** Rattle only. 'checks': each need (`requires`) Thunder can say exactly also stops the program when it is not met. 'claims': each `requires` and `ensures` Thunder can say exactly becomes a Needs or Promise line of its function. */ contracts?: 'comments' | 'checks' | 'claims' }): {
  needs?: { names: string[]; core: string; functions: Array<{ name: string; exact: boolean; [k: string]: unknown }>; notTranslated: Array<{ line: number | null; code: string; why: string }> };
  core: string;
  language: string;
  functions: Array<{ name: string; coreName: string | null; line: number; exact: boolean; /** Exact only while what it assumes holds; the assumptions are not checked when it runs. */ conditional: boolean; notTranslated: Array<{ line: number | null; code: string; why: string }>; assumptions: Array<{ line: number | null; says: string }>; [k: string]: unknown }>;
  module: { notTranslated: Array<{ line: number | null; code: string; why: string }> };
};
/** The language of a file name when Thunder prints it as Core ('java', 'go', …), or null. */
export function coreLanguageForFile(file: string): string | null;
export const CORE_LANGUAGES: string[];
/** One clause Thunder wrote or kept. `back`: the Thunder condition it reads back as, when that is exact. */
export interface RattleClause { kind: string; name: string | null; text: string; from?: string; says?: string; kept?: boolean; inWords?: boolean; back?: { when: string | null; then: string; usesAnswer: boolean } | null }
export interface RattleFunction { name: string; line: number | null; /** Thunder wrote it. */ written: boolean; /** It is the Rattle file's own text, byte for byte. */ kept: boolean; clauses: RattleClause[]; notes: string[]; /** Claims that were not written, each with why. */ left?: Array<{ from: string; says: string; why: string }>; /** Why the function was not written. */ why?: string }
/**
 * Thunder as Rattle (.rt). With `claims` (thunder-claims-v1): a rule and its claims as a function with `requires` and
 * `ensures`. With `original` and `reading` (codeToCore(original, 'rattle')): a Rattle file that was edited as Thunder,
 * where only the edited functions' bodies are rewritten and everything else stays byte for byte.
 * `checked` is always false: Thunder does not run Rattle's checker.
 */
export function coreToRattle(core: string, options?: { claims?: unknown; original?: string; reading?: unknown; file?: string }): { ok: boolean; rattle: string | null; checked: false; note: string; functions: RattleFunction[]; problem?: string };
/** A Rattle file's contracts as Thunder claims files, one for each function: `requires` is given, each `ensures` is a claim. `left`: what has no exact Thunder condition. */
export function claimsFromRattle(reading: unknown, options?: { file?: string }): Array<{ function: string; claims: Record<string, unknown> | null; left: Array<{ kind: string; code: string; why: string }> }>;
export const RATTLE_WRITE_NOTE: string;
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
