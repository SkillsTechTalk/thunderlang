import type { Expr } from './meaning.mjs';
export type ReadKind = 'decision' | 'function' | 'error' | 'test';
export interface ReadInput { name: string; type: string | null; /** Framework plumbing (db, request, ctx): not something a person gives. */ plumbing?: true }
export interface ReadRule { when: string; result: string; line: number; says: string }
export interface ReadUnread { line: number; text: string; reason: string }
export interface ReadGuard {
  when: string | null; code: string; line: number; readable: boolean; says: string;
  effect: { kind: 'fails' | 'responds' | 'nothing' | 'stops' | 'returns' | 'returns-computed'; name?: string; detail?: string | null };
}
export interface ReadItem {
  id: string; kind: ReadKind; name: string; line: number; status: 'read' | 'partial' | 'signature-only';
  says: string; provenance: 'inferred-from-code';
  inputs?: ReadInput[]; returns?: string | null;
  rules?: ReadRule[]; otherwise?: { result: string; line: number } | null;
  thunder?: string; unread?: ReadUnread[]; guards?: ReadGuard[];
  route?: { method: string; path: string };
  /** Pipelines: when it runs, in words ("When someone pushes to main"). */
  when?: string;
  /** A heading that replaces the default ("What the build stage does"). */
  title?: string;
  /** Infrastructure readers: the last line the item covers. */
  endLine?: number;
  /** A display name: "Late fee". */
  label?: string;
  /** For functions: what it handles or takes, without notes (unlike `says`). */
  headline?: string;
  /** Why no rules are drawn, kept apart from `says`. */
  note?: string;
  /** How completely Thunder explains it, and why. */
  completeness?: { level: 'explained' | 'partly explained' | 'found' | 'executed'; reasons: string[] };
  /** The author's own words for what the function means (docstring or doc comment), first paragraph only. Not inferred. */
  doc?: string;
  steps?: ReadStep[]; stepsMore?: number;
  /** Share of steps that explain the code: not `other` and not `restates`. */
  stepsReadable?: number;
  /** How sure: steps put into words (`explained: true`), of every step at every depth (`totalSteps`). */
  explainedSteps?: number; totalSteps?: number;
  /** Inputs left out because they were not written as parameters in the signature (a macro, a type, a lifetime). */
  inputsDropped?: number;
}
/** One plain step of a function (thunder-steps-v1). */
export interface ReadStep {
  kind: 'check' | 'branch' | 'loop' | 'set' | 'call' | 'return' | 'fail' | 'try' | 'other';
  says: string; code: string; line: number; callee?: string; children?: ReadStep[];
  /** On a fail step: the error's name and its message, apart from `says`. */
  error?: string; message?: string;
  /** The other side of an If; error handlers; what always runs at the end. */
  otherwise?: ReadStep[]; handlers?: { says: string; line: number; steps: ReadStep[]; depends?: VersionMeaning[] }[]; always?: { line: number; steps: ReadStep[] };
  /** What this step means in each version of the language, when that differs (docs/language-versions.md). */
  depends?: VersionMeaning[];
  /** The wording only restates the code's syntax ("Works out actives"); show the code, do not count it as read. */
  restates?: true;
  /** A command Thunder only names ("Runs `x`"), without explaining it. */
  unknownCommand?: true;
  /**
   * The full meaning underneath the short words (thunder-expr-v1, see meaning.d.mts): every name, argument, and value
   * of the statement, or `{ kind: 'code', text }` when it is not fully understood. Never guessed.
   */
  expr?: Expr;
  /**
   * Say less (say-less.mjs): true when the words are Thunder's own and account for the code; false when the step is
   * shown as code, "code, not explained" (its `says` is then the code in backticks). Set on every step.
   */
  explained?: boolean;
  /** When `explained` is false: why, in a few plain words ("the reader did not recognize this form", "block structure uncertain"). */
  notExplainedWhy?: string;
}
export interface VersionMeaning { versions: string; says: string }
/** The versions of its language a file can be, with the reasons. */
export interface LanguageVersion { atLeast: string | null; before: string | null; exact?: string; because: { says: string; line?: number }[]; conflict: boolean }
/** What a project's files say about each language's version. */
export type ProjectVersions = Record<string, { atLeast: string | null; before: string | null; from: string; language?: string }>;
export interface Reading {
  version?: LanguageVersion;
  schema: 'thunder-reading-v1'; language: string; detected: boolean; items: ReadItem[];
  counts: Record<ReadKind | 'partial' | 'guarded' | 'route', number>; limitations: string[];
  /** Set, with `language: 'not-read'` and no items, when Thunder has no reader for the file (a Makefile, a Nix file, plain YAML or JSON, an unknown extension): the reason, as a sentence. It is never read as another language. Naming a `language` reads it as that language. */
  notRead?: string;
  /** Infrastructure and delivery files: the file's own name for itself (a workflow's name:). */
  purpose?: string;
  /** Infrastructure and delivery files (spec section 12): what they make and allow, with lines. */
  infra?: { things: unknown[]; permissions: unknown[]; settings: unknown[]; facts: unknown[]; links: { from: string; to: string; kind: string; file: string; line: number }[]; /** Parts of the file Thunder could not parse (Terraform, Bicep, Kubernetes, Compose), with their lines. */ unknowns?: { file: string; line: number; why: string }[] };
}
export const READ_SCHEMA: 'thunder-reading-v1';
export const READ_LANGUAGES: string[];
/** Formats read as infrastructure and delivery (spec section 12). */
export const INFRA_LANGUAGES: string[];
export function detectLanguage(source: string, file?: string): string;
export function readCode(source: string, options?: { language?: string; file?: string; /** Decisions also carry their steps. */ allSteps?: boolean; /** The version of the language to read it as. */ languageVersion?: string; versions?: ProjectVersions }): Reading;
export function searchReading(reading: Reading, filter?: { query?: string; kinds?: Array<ReadKind | 'route' | 'guard'>; status?: string[] }): ReadItem[];
export function terminatorEffect(stmt: string, language: string): ReadGuard['effect'] | { kind: 'passes-error' } | null;
export function toThunderCondition(text: string, inputs?: string[]): string | null;
/** Why a condition is not read into a rule, when the code groups it in a way Thunder's words would lose (`!status === "x"`). Null when there is no more exact reason. */
export function conditionLimit(text: string, inputs?: string[]): string | null;
export function toThunderOutcome(text: string): string | null;
export function sayCondition(cond: string): string;
