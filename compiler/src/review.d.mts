// thunder-review-v1: what a change did to the meaning of the code (see src/review.mjs).
export const REVIEW_SCHEMA: 'thunder-review-v1';
export const REVIEW_MARKER: '<!-- thunder-review -->';
export type ReviewSeverity = 'risk' | 'meaning' | 'form';
export type ReviewKind =
  | 'unreadable' | 'not-read' | 'infrastructure' | 'address' | 'outside' | 'hidden' | 'steps'
  | 'stop-added' | 'stop-removed' | 'stop-changed' | 'effect-added' | 'effect-removed' | 'effect-changed'
  | 'input-added' | 'input-removed' | 'gives-back-added' | 'gives-back-removed' | 'gives-back-changed' | 'relies-on'
  | 'rule-limit' | 'rule-answer' | 'rule-new-answer' | 'rule-removed-answer' | 'rule-facts'
  | 'access-wider' | 'input-renamed' | 'value-changed' | 'promise-changed' | 'needs-changed' | 'proof-step' | 'callers' | 'moved-into' | 'claim-broken' | 'claim-unchecked' | 'claim-changed' | 'claim-repaired'
  | 'added' | 'removed' | 'renamed' | 'moved' | 'thing' | 'form';
/** An answer as the code writes it. `unknown`: the code does not show whether it is a text or a name. */
export interface ReviewAnswerValue { type: 'text' | 'number' | 'yes/no' | 'name' | 'unknown'; value: string | boolean }
export interface ReviewEvidence {
  /** Before and after Thunder lines (or code lines, for code Thunder does not explain); "> " marks a changed line. */
  before?: string[] | null; after?: string[] | null;
  /** For a rule: one case that was run on both versions and gave different answers. */
  counterexample?: { facts: string; before: string; after: string; values?: Record<string, unknown>;
    /** The two answers as the code writes them. `before` and `after` are how they are shown: two values can share a readable name. */
    beforeValue?: ReviewAnswerValue; afterValue?: ReviewAnswerValue };
  /** For a claim: the cases this change broke, each run on both versions, and how many cases tried fell where. */
  examples?: { values: Record<string, unknown>; says: string; answer?: string | null; before?: string }[];
  newlyBroken?: number; stillBroken?: number; noLongerBroken?: number; notCompared?: number; tried?: number;
  /** For a permission that lets more through: every newly allowed case tried, and why it reads as a permission. */
  newlyAllowed?: { facts: string; before: string; after: string; values: Record<string, unknown>; beforeValue?: ReviewAnswerValue; afterValue?: ReviewAnswerValue }[]; reasons?: string[];
  /** Names whose fixed value changed, where each is set and used. `stop`: why the value could not be followed. */
  dependsOn?: { name: string; before: string | null; after: string | null; file: string | null; line: number | null; stop?: string; usedIn: { file: string; line: number } }[];
  /** For a renamed or removed input: the calls that break ('yes') or could ('maybe'). */
  callers?: { file: string; line: number; breaks: 'yes' | 'maybe' }[]; input?: { before: string; after: string | null };
}
export interface ReviewItem { kind: ReviewKind; severity: ReviewSeverity; subject: string; where: { file: string; line: number }; says: string; evidence?: ReviewEvidence;
  /** A claim's item: true when it blocks the change. `blocked` is true when any item does. */
  blocks?: true;
  /** The same sentence about other actions or functions, said once. */
  also?: { subject: string; where: { file: string; line: number }; evidence?: ReviewEvidence }[] }
export interface Review {
  schema: 'thunder-review-v1';
  summary: { meaning: number; risk: number; form: number; unchanged: number; files: number };
  /** "3 changes in meaning, 1 risk, 12 form-only." */
  says: string;
  /** Ordered by importance: risk, then meaning, then form. */
  items: ReviewItem[];
  /** Changed files Thunder does not read (infrastructure and pipelines are items instead). */
  notRead: { path: string; status: 'added' | 'removed' | 'changed' }[];
  /** Each claim checked, and whether one that must hold does not (exit code 1 in the command). */
  claims?: { file: string; rule: { file: string; name: string; version: string | null }; id: string; says: string; hash: string | null; enforce: 'block' | 'report'; evidenceLevel: 'tested' | 'violated' | 'unverified'; before: string | null; reason: string | null;
    /** What this change did to the claim, and whether that blocks. */
    change?: 'broken' | 'worse' | 'still-broken' | 'better' | 'repaired' | 'unknown'; blocks?: boolean }[];
  blocked?: boolean;
  /** What was left out of the look at unchanged files, in words. */
  limits?: string[];
  /** Names and files that would settle more, for a caller that can give them in `context`. Not in the JSON. */
  readonly needs: { words: string[]; files: string[] };
}
export function thunderReview(oldFiles: { path: string; source: string }[], newFiles: { path: string; source: string }[], options?: { core?: unknown;
  /** Files that did not change, on each side: looked up by name, never listed as changes. */
  /** reviewClaims, to check claims files (*.claims.json) found among the files: from @skillstech/thunderlang/program. */
  claims?: unknown;
  /** sameAnswers, to keep quiet about a rule that was only written differently: from @skillstech/thunderlang/program. */
  same?: unknown;
  context?: { old: { path: string; source: string }[]; new: { path: string; source: string }[] } | null }): Review;
export function renderReview(review: Review, options?: { title?: string; maxChars?: number; footer?: string }): string;
export type CodeToken = { t: string; k: 'id' | 'str' | 'num' | 'op' | 'nl' | 'indent' | 'dedent' };
export function codeTokens(source: string, language: string | null): CodeToken[];
export function localRenames(a: CodeToken[], b: CodeToken[], language: string, allowed?: string[]): [string, string][] | null;
export function lineChanges(oldLines: string[], newLines: string[], max?: number): { before: string[]; after: string[] };
