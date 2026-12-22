// Type declarations for @skillstech/thunderlang.
// Hand-written: the compiler core is ESM JavaScript. Shapes that are large or
// internal are typed loosely (Record/unknown); the primary entry points are typed.

/** A parsed .intent file. Loosely typed; fields are populated by parseIntent. */
export interface IntentAst {
  mission: string | null;
  goal: string;
  why: string;
  requires: string[];
  inputs: Array<{ name: string; type: string; modifiers: string[]; notes: string[]; line: number }>;
  outputs: Array<{ name: string; type: string; modifiers: string[]; notes: string[]; line: number }>;
  guarantees: Array<{ id: string; statement: string; because: string | null; verify: string[]; notes: string[]; line: number }>;
  neverRules: Array<{ id: string; statement: string; because: string | null; verify: string[]; notes: string[]; line: number }>;
  constraints: string[];
  targets: string[];
  style: string[];
  verify: string[];
  errors: Array<{ name: string; line: number }>;
  examples: Array<{ given: string; expect: string | null; line: number }>;
  architecture: string[];
  // Product / intent-graph profile (intent-graph-v1)
  profiles: string[];
  title: string | null;
  actor: string | null;
  problem: string;
  persona: string | null;
  customer: string | null;
  evidence: Array<{ name: string; classification: string | null; confidence: string | null; source: string | null; line: number }>;
  outcomes: Array<{ name: string; description: string | null; line: number }>;
  metrics: Array<{ name: string; baseline: string | null; target: string | null; window: string | null; line: number }>;
  scope: { include: string[]; exclude: string[] };
  nonGoals: string[];
  owner: string | null;
  approvals: string[];
  unknowns: Array<{ name: string; owner: string | null; resolveBefore: string | null; blocks: string | null; line: number }>;
  questions: Array<{ name: string; askedOf: string | null; blocks: string | null; line: number }>;
  assumptionDecls: Array<{ name: string; confidence: string | null; validateWith: string | null; line: number }>;
  experiences: Array<{
    name: string; actor: string | null; goal: string; enterWhen: string[];
    journeys: Array<{ name: string | null; steps: string[] }>;
    states: Array<{ name: string | null; directives: string[]; offers: string[]; preserves: boolean; hasRecovery: boolean; line: number }>;
    responsive: string[]; accessible: { target: string | null; requirements: string[] };
    follows: string[]; line: number;
  }>;
  patterns: Array<{ name: string; requires: string[]; accessible: string[]; line: number }>;
  roleConstraints: Array<{ role: string; statement: string; line: number }>;
  conflicts: Array<{ name: string; between: string[]; options: string[]; resolveBy: string[]; before: string | null; resolution: null | { chosen: string | null; by: string | null; at: string | null; decision: string | null }; line: number }>;
  lifecycles: Array<{ name: string; states: string[]; transitions: Array<{ name: string | null; from: string | null; to: string | null; within: string | null }>; terminals: string[]; line: number }>;
  always: string[];
  eventually: Array<{ statement: string; within: string | null; line: number }>;
  until: Array<{ condition: string; restrict: string | null; line: number }>;
  commands: Array<{ name: string; idempotencyKey: string | null; timeout: string | null; retry: string | null; backoff: string | null; line: number }>;
  handlers: Array<{ trigger: string; compensate: string[]; notify: string[]; preserve: string[]; actions: string[] }>;
  decisions: Array<{ name: string; inputs: string[]; rules: Array<{ name: string | null; when: string | null; result: string | null; priority: string | null; line: number }>; default: string | null; explanationRequired: boolean; owner: string | null; line: number }>;
  implementation: null | {
    id?: string; scope?: string; strategy?: string; editing?: string;
    risk?: string; approval?: string; pending: boolean;
    mayModify?: string[]; mustNotModify?: string[]; line?: number;
  };
  services: unknown[];
  apis: unknown[];
  events: unknown[];
  databases: unknown[];
  // Skills the mission requires (normalized to the shared `skill:<slug>` id) + the understanding
  // a human must demonstrate to own it (Ownership Graph seam).
  skills: Array<{ name: string; id: string; line: number }>;
  demonstrates: Array<{ statement: string; line: number }>;
  notes: unknown[];
  diagnostics: Diagnostic[];
  approval?: { reviewed: boolean; [k: string]: unknown };
  [k: string]: unknown;
}

export interface Diagnostic {
  level: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  why?: string;
  fix?: Array<{ label: string; insert?: string; block?: string }>;
  [k: string]: unknown;
}

export interface MissionIndexEntry {
  missionId: string | null;
  mission: string | null;
  intentProofHash: string;
  file: string | null;
  area: string | null;
  risk: 'low' | 'medium' | 'high';
  riskFactors: string[];
  guarantees: number;
  neverRules: number;
  verifyTests: number;
  verification: 'none' | 'declared-partial' | 'declared-full';
  reviewed: boolean;
}

export interface MissionIndex {
  schema: 'mission-index-v1';
  generatedBy: string;
  product: string | null;
  note: string;
  missions: MissionIndexEntry[];
  summary: {
    missions: number;
    byArea: Record<string, number>;
    declaredFull: number;
    declaredPartial: number;
    unverified: number;
    highRisk: number;
  };
}

// Parsing
export function parseIntent(source: string): IntentAst;
export function slug(text: string): string;
export const KNOWN_LENSES: string[];

// Semantic analysis, graphs, proof
export function semanticDiagnostics(ast: IntentAst): Diagnostic[];
export function buildContractGraph(ast: IntentAst, generatedAt?: string): Record<string, unknown>;
export function buildArchitectureGraph(ast: IntentAst, generatedAt?: string): Record<string, unknown>;
export function buildImplementationPlan(ast: IntentAst, generatedAt?: string): Record<string, unknown>;
export function buildProof(ast: IntentAst, opts: {
  sourceFile: string; sourceHash: string; targetsRequested?: string[];
  targetsGenerated?: string[]; diagnostics: Diagnostic[]; generatedAt?: string;
}): Record<string, unknown>;
export function sha256(input: string): string;
export const COMPILER_VERSION: string;
export const PROOF_SCHEMA_VERSION: string;
export const SOURCE_PRODUCT: string;

// Canonical proof envelope schema (intent-proof-v1)
export const PROOF_SCHEMA: string;
export const CLAIM_STATUSES: string[];
export const PROOF_STATUSES: string[];
export function intentProofJsonSchema(): Record<string, unknown>;
export function validateProof(proof: unknown): { valid: boolean; errors: Array<{ path: string; message: string }> };

// Compile + render
export function compileSource(source: string, opts?: { sourceFile?: string; generatedAt?: string; origin?: string }): Record<string, unknown>;
export function renderMarkdown(ast: IntentAst): string;
export function renderMermaid(ast: IntentAst): string;
export function renderTestplan(ast: IntentAst): string;

// IntelliSense
export function getCompletions(source: string, position: { line: number; column: number }): unknown;
export function getHover(source: string, position: { line: number; column: number }): unknown;
export const SEMANTIC_TYPES: string[];

// IntentLift
export interface IntentSeed {
  nodeId: string;
  nodeType?: string;
  title?: string;
  confidence?: string;
  evidenceRef: {
    signals: string[];
    sourceLocations?: Array<{ file: string; line?: number }>;
    ledgerRef?: { seq: number; hash: string };
  };
}
export function liftSource(source: string, opts?: { language?: string; file?: string; seeds?: IntentSeed[] }): Record<string, unknown>;
/** Every function in a source, each as its own candidate intent. */
export function liftAll(source: string, opts?: { language?: string; file?: string; publicOnly?: boolean }): Record<string, unknown>;
export function liftRepo(files: Array<{ file: string; source: string }>, opts?: { language?: string }): Record<string, unknown>;
export function languageForFile(file: string): string;
export function inferIntent(facts: unknown, opts?: unknown): Record<string, unknown>;
export function renderLiftedIntent(lifted: unknown): string;
export const SUPPORTED_LANGUAGES: string[];
export const SEED_SCHEMA: Record<string, unknown>;
export function normalizeSeeds(seeds: unknown): IntentSeed[];

// Approve + drift
export function approveIntent(text: string, opts?: { approvedBy?: string; approvedAt?: string }): Record<string, unknown>;
export function checkDrift(intentText: string, codeText: string, opts?: { language?: string }): Record<string, unknown>;
export function buildDriftHandoff(text: string, opts?: { generatedAt?: string }): Record<string, unknown>;
export function intentHash(text: string): string;

// Mission Atlas
export function buildMissionIndex(
  files: Array<{ path?: string; source: string }>,
  opts?: { product?: string },
): MissionIndex;

// Architecture rules
export interface ArchitectureRule { from: string; relation: 'must-not-depend-on' | 'must-depend-on' | 'may-depend-on' | 'may-implement'; to: string; raw: string; }
export function parseArchitectureRules(lines: string[]): { rules: ArchitectureRule[]; unparsed: string[] };
export function violatesArchitecture(rules: ArchitectureRule[], from: string, to: string): ArchitectureRule | null;

// Canonical Intent Graph (intent-graph-v1)
export const INTENT_GRAPH_SCHEMA: string;
export interface IntentGraphNode {
  id: string; type: string; title: string | null; description: string | null;
  status: string; owner: string | null; classification: string | null;
  confidence: string | null; source: string | null; tags: string[];
  createdTime: string | null; updatedTime: string | null;
}
export interface IntentGraph {
  schema: string; missionId: string;
  nodes: IntentGraphNode[];
  relationships: Array<{ from: string; type: string; to: string }>;
  summary: { nodes: number; relationships: number; byType: Record<string, number>; unresolved: number; approvalsRequired: number };
}
export function buildIntentGraph(ast: IntentAst): IntentGraph;

// Intent Atlas (whole-system navigable map over the graph)
export { buildReviewAtlas, renderReviewBrief, reviewAtlasExitCode, REVIEW_ATLAS_SCHEMA, ReviewFile, ReviewStatus, ReviewAtlasRow, ReviewAtlas } from './review-atlas.mjs';
export const ATLAS_SCHEMA: string;
export interface IntentAtlas {
  schema: string; product: string | null;
  overview: { missions: number; nodes: number; relationships: number; byType: Record<string, number> };
  missions: Array<{ id: string; title: string }>;
  nodes: IntentGraphNode[];
  relationships: Array<{ from: string; type: string; to: string }>;
}
export function buildAtlas(graphs: IntentGraph[], opts?: { product?: string }): IntentAtlas;
export function atlasNode(atlas: IntentAtlas, id: string): IntentGraphNode | null;
export function expandNode(atlas: IntentAtlas, id: string): { node: IntentGraphNode; out: Array<{ rel: string; node: { id: string } }>; inbound: Array<{ rel: string; node: { id: string } }> } | null;
export function searchAtlas(atlas: IntentAtlas, query: string, opts?: { type?: string; limit?: number }): IntentGraphNode[];

// Semantic diff (by meaning; invalidated-approval detection)
export interface IntentDiff {
  schema: string;
  addedNodes: IntentGraphNode[]; removedNodes: IntentGraphNode[];
  changedNodes: Array<{ id: string; type: string; before: IntentGraphNode; after: IntentGraphNode }>;
  addedRelationships: Array<{ from: string; type: string; to: string }>;
  removedRelationships: Array<{ from: string; type: string; to: string }>;
  invalidatedApprovals: string[];
  summary: { added: number; removed: number; changed: number; addedByType: Record<string, number>; removedByType: Record<string, number>; relationshipsAdded: number; relationshipsRemoved: number; approvalsInvalidated: number };
}
export function diffGraphs(before: { nodes: IntentGraphNode[]; relationships: Array<{ from: string; type: string; to: string }> }, after: { nodes: IntentGraphNode[]; relationships: Array<{ from: string; type: string; to: string }> }): IntentDiff;

// Three-way semantic merge
export interface IntentMerge {
  schema: string;
  merged: { nodes: IntentGraphNode[]; relationships: Array<{ from: string; type: string; to: string }> };
  conflicts: Array<{ id: string; type: string; base: IntentGraphNode | null; ours: IntentGraphNode | null; theirs: IntentGraphNode | null }>;
  clean: boolean;
  summary: { nodes: number; relationships: number; conflicts: number };
}
export function mergeGraphs(base: { nodes: IntentGraphNode[]; relationships: unknown[] }, ours: { nodes: IntentGraphNode[]; relationships: unknown[] }, theirs: { nodes: IntentGraphNode[]; relationships: unknown[] }): IntentMerge;

// Classification model (intent-graph-v1 Section 5)
export const CLASSIFICATIONS: string[];
export const CONFIDENCE: string[];
export const UNSETTLED: Set<string>;
export const BLOCKABLE_PHASES: string[];
export function classify(word: string): string | null;
export function isFactual(classification: string): boolean;

// Constraint composition + conflict resolution (Gap 1)
export interface DetectedConflict { type: 'declared' | 'scope-contradiction' | 'redundant' | 'negation'; name: string; between: string[]; options?: string[]; resolveBy?: string[]; before?: string | null; status: string; }
export function composeConstraints(ast: IntentAst): { total: number; byRole: Record<string, string[]> };
export function detectConflicts(ast: IntentAst): DetectedConflict[];

// Temporal + lifecycle semantics (Gap 2)
export interface LifecycleIR { name: string; states: string[]; terminals: string[]; initial: string | null; transitions: Array<{ name: string | null; from: string | null; to: string | null; within: string | null }>; out: Record<string, string[]>; reachable: string[]; }
export function buildLifecycle(lc: IntentAst['lifecycles'][number]): LifecycleIR;
export function analyzeLifecycle(lc: IntentAst['lifecycles'][number]): { ir: LifecycleIR; findings: Array<{ code: string; message: string }> };

// Distributed + failure semantics (Gap 3)
export function analyzeDistributed(ast: IntentAst): Array<{ code: string; target: string; message: string }>;

// Decisions + rules (Gap 4)
export function analyzeDecision(dec: IntentAst['decisions'][number]): Array<{ code: string; message: string }>;
/** Try every case that can change a decision's answer: risky overlaps, rules that never apply, uncovered cases. */
export function findDecisionCases(dec: IntentAst['decisions'][number]): {
  decision: string;
  /** How many cases were tried. */
  tried: number;
  /** True when every case was covered, so "never applies" findings are certain. */
  complete: boolean;
  /** Why the decision was not checked, when it was not. */
  skipped?: string;
  findings: Array<{ code: string; message: string; rule?: string; rules?: string[]; example?: Record<string, unknown> }>;
};

// Governance: waivers (Gap 5)
export interface Waiver {
  id: string;
  code: string | null;
  reason: string | null;
  approvedBy: string | null;
  scope: string | null;
  expires: string | null;
  line?: number;
}
export interface GovernanceDiagnostic {
  level: string;
  code: string;
  role: string;
  message: string;
  why: string;
  waiver: string;
}
export interface WaiverApplication {
  schema: string;
  diagnostics: Array<Record<string, unknown>>;
  waived: Array<Record<string, unknown>>;
  blockingAfter: Array<Record<string, unknown>>;
  report: { total: number; waived: number; blockingAfter: number; waivers: number; activeWaivers: number };
}
export const GOVERNANCE_SCHEMA: string;
export function governanceDiagnostics(waivers?: Waiver[], diagnostics?: Array<Record<string, unknown>>, opts?: { now?: string | null }): GovernanceDiagnostic[];
export function applyWaivers(diagnostics?: Array<Record<string, unknown>>, waivers?: Waiver[], opts?: { now?: string | null }): WaiverApplication;

// Data purpose + privacy (Gap 6)
export interface PrivacyFinding { code: string; path: string | null; message: string; severity: string; }
export const PRIVACY_SCHEMA: string;
export const DATA_CLASSIFICATIONS: string[];
export const LAWFUL_BASES: string[];
export function analyzePrivacy(ast: IntentAst): PrivacyFinding[];

// Export adapters (interop): decisions/lifecycles/temporal -> DMN / BPMN / NuSMV
export const EXPORT_FORMATS: string[];
export function toDMN(ast: IntentAst): string;
export function toBPMN(ast: IntentAst): string;
export function toSMV(ast: IntentAst): string;
export function toMermaid(ast: IntentAst): string;
export function toPlaywright(ast: IntentAst): string;
export function exportIntent(ast: IntentAst, format: string): { format: string; ext: string; content: string } | null;

// Data-shape export: typed fields -> JSON Schema / OpenAPI
export function typeToJsonSchema(type: string): Record<string, unknown>;
export function isRecognizedType(type: string): boolean;
export const SECURITY_SCHEMA: string;
export function securityDiagnostics(ast: IntentAst): Array<{ code: string; severity: string; message: string; where: string; line: number | null }>;
/** What a shell script changes, what in it can surprise its reader, and what Thunder does not understand (docs/shell-effects.md). The script is read as text and never run. */
export const SHELL_EFFECTS_SCHEMA: string;
export interface ShellEffect { kind: 'delete' | 'write' | 'permission' | 'network' | 'remote' | 'install' | 'process' | 'privilege' | 'environment' | 'exit'; says: string; line: number; code: string; conditional: boolean; in?: string; via?: string; target?: string; neverCalledHere?: boolean }
export interface ShellSurprise { rule: string; severity: 'high' | 'medium' | 'low'; says: string; fix?: string; line: number; code: string; in?: string }
export interface ShellNotUnderstood { reason: string; says: string; line: number; code: string; conditional: boolean; in?: string; via?: string; neverCalledHere?: boolean }
export interface ShellSetting { state: 'on' | 'off' | 'part'; line: number | null; where?: 'shebang' }
export interface ShellEffects { schema: string; file: string; dialect: string; settings: { errexit: ShellSetting; nounset: ShellSetting; pipefail: ShellSetting }; effects: ShellEffect[]; surprises: ShellSurprise[]; notUnderstood: ShellNotUnderstood[]; counts: { effects: number; surprises: number; notUnderstood: number; high: number; medium: number; low: number } }
export function shellEffects(src: string, options?: { file?: string }): ShellEffects;
export function renderShellEffects(result: ShellEffects, options?: { color?: { bold(s: string): string; dim(s: string): string; red(s: string): string; yellow(s: string): string; green(s: string): string } }): string;
export const SARIF_SCHEMA: string;
export function sarifLevel(diag: { level?: string; severity?: string }): "error" | "warning" | "note";
export function toSarif(reports: Array<{ file: string; diagnostics: Array<Record<string, unknown>> }>, opts?: { version?: string; toolName?: string }): Record<string, unknown>;
export const SYNC_SCHEMA: string;
export function parseToStructured(source: string): { schema: string; mission: string | null; graph: Record<string, unknown>; fields: Record<string, unknown> };
export function proposeIntent(structured: unknown, opts?: { base?: string | Record<string, unknown> | null }): { schema: string; ok: boolean; source?: string; diff?: Record<string, unknown> | null; ambiguities?: unknown[]; lostNodes?: unknown[]; validation?: Record<string, unknown>; warnings?: string[]; applied?: boolean; error?: string };
export const PATCH_SCHEMA: string;
export type IntentEdit =
  | { op: "setField"; field: "goal" | "why" | "problem"; value: string }
  | { op: "addGuarantee"; statement: string; because?: string; verify?: string }
  | { op: "removeGuarantee"; match: string }
  | { op: "addNever"; statement: string }
  | { op: "removeNever"; match: string }
  | { op: "addField"; section: "input" | "output"; name: string; type: string }
  | { op: "removeField"; section: "input" | "output"; name: string }
  | { op: "setFieldType"; section: "input" | "output"; name: string; type: string }
  | { op: "addMetric"; name: string; baseline?: string; target?: string; window?: string }
  | { op: "removeMetric"; name: string }
  | { op: "setMetricField"; name: string; field: "baseline" | "target" | "window"; value: string }
  | { op: "addOutcome"; name: string; description?: string }
  | { op: "removeOutcome"; name: string }
  | { op: "addRule"; decision: string; name: string; when?: string; return?: string }
  | { op: "removeRule"; decision: string; name: string }
  | { op: "setRule"; decision: string; name: string; when?: string; return?: string }
  | { op: "setDefault"; decision: string; return: string };
export function applyEdits(source: string, edits: IntentEdit[]): { schema: string; source: string; applied: IntentEdit[]; skipped: Array<{ edit: IntentEdit; reason: string }> };
export const VERIFY_DIFF_SCHEMA: string;
export function verifyDiff(intentText: string, change: { before?: string | null; after: string; language?: string }): {
  schema: string; ok: boolean; verdict: "PASS" | "BLOCK";
  findings: Array<{ level: string; code: string; message: string; line?: number; regression: boolean }>;
  blocking: number; summary: { verdict: string; findings: number; blocking: number; regressions: number };
};
export const DRAFT_SCHEMA: string;
export function draftIntent(brief: Record<string, unknown>): {
  schema: string; source: string;
  review: Array<{ kind: string; message: string }>;
  diagnostics: Array<Record<string, unknown>>;
};
export const GUARD_SCHEMA: string;
export interface IntentGuard {
  schema: string;
  secretFields: string[];
  decisions: string[];
  neverRules: string[];
  redact<T>(value: T): T;
  decide(name: string, inputs: Record<string, unknown>): { result: unknown; matched?: string; trace?: unknown[]; allowed: boolean };
  assertAllowed(name: string, inputs: Record<string, unknown>): { result: unknown; allowed: boolean };
}
export function buildGuard(ast: IntentAst, opts?: { denyResults?: string[]; mask?: string }): IntentGuard;
export function compileGuard(intentText: string, opts?: { denyResults?: string[]; mask?: string }): IntentGuard;
export function guardSummary(ast: IntentAst): { schema: string; redactsFields: string[]; enforcesDecisions: string[]; neverRules: string[] };
export const REPORT_SCHEMA: string;
export function buildReport(files: Array<{ file: string; source: string }>): {
  schema: string; ok: boolean;
  totals: { files: number; missions: number; diagnostics: number };
  bySeverity: Record<string, number>;
  byArea: Record<string, number>;
  topCodes: Array<{ code: string; count: number; area: string }>;
  coverage: Record<string, number | null>;
  files: Array<{ file: string; mission: string | null; blocker: number; error: number; warning: number; info: number; ok: boolean }>;
};
export function toJSONSchema(ast: IntentAst, opts?: { which?: "input" | "output" | "both" }): Record<string, unknown>;
export function toOpenAPI(ast: IntentAst): Record<string, unknown>;

// Import adapters (round-trip): external DMN / BPMN -> ThunderLang source
export const IMPORT_FORMATS: string[];
export const IMPORT_SCHEMA: string;
export function fromDMN(xml: string): string;
export function fromBPMN(xml: string): string;
export function importIntent(xml: string, format?: string): string | null;
export function detectFormat(xml: string): "dmn" | "bpmn" | null;
export interface ImportReport {
  schema: string;
  format: "dmn" | "bpmn";
  source: string;
  warnings: Array<{ code: string; message: string; subject?: string }>;
  stats: Record<string, number>;
  ok: boolean;
}
export function importReport(xml: string, format?: string): ImportReport | null;
export interface XmlNode { name: string; attrs: Record<string, string>; children: XmlNode[]; text: string; }
export function parseXml(input: string): XmlNode;
export function findAll(node: XmlNode, localName: string): XmlNode[];
export function find(node: XmlNode, localName: string): XmlNode | null;
export function localName(name: string): string;

// Graph -> source (native round-trip)
export const GRAPH_SOURCE_SCHEMA: string;
export function graphToSource(graph: { nodes: IntentGraphNode[]; relationships: Array<{ from: string; type: string; to: string; name?: string | null; within?: string | null }> }): string;

// Schema migrations
export const MIGRATION_SCHEMA: string;
export const SCHEMA_CHAIN: string[];
export interface GraphLike { schema?: string; nodes: IntentGraphNode[]; relationships: Array<Record<string, unknown>>; }
export interface MigrationResult { schema: string; from: string; to: string; migrated: boolean; applied: Array<{ from: string; to: string; description: string }>; graph: GraphLike; }
export interface GraphValidation { schema: string; version: string; valid: boolean; issues: Array<{ level: string; code: string; message: string; id?: string }>; }
export const MIGRATIONS: Array<{ from: string; to: string; description: string; migrate: (g: GraphLike) => GraphLike }>;
export function graphVersion(graph: GraphLike): string;
export function migrateGraph(graph: GraphLike, opts?: { to?: string }): MigrationResult;
export function validateGraph(graph: GraphLike): GraphValidation;
export function renameNodeType(fromType: string, toType: string): (g: GraphLike) => GraphLike;
export function renameRelationshipType(fromType: string, toType: string): (g: GraphLike) => GraphLike;
export function backfillNodeField(field: string, value: unknown): (g: GraphLike) => GraphLike;
export function dropNodeField(field: string): (g: GraphLike) => GraphLike;

// Intent Runtime: executable intent (no AI)
export const RUNTIME_SCHEMA: string;
export interface DecisionRun {
  schema: string;
  decision: string;
  result: string | null;
  matched: string | null;
  undecided: boolean;
  explanationRequired: boolean;
  trace: Array<{ rule: string | null; when: string | null; matched: boolean; error?: string; note?: string }>;
  ok: boolean;
}
export interface LifecycleSim {
  schema: string;
  lifecycle: string;
  path: string[];
  steps: Array<{ event: string; from: string; to: string; ok: boolean; reason?: string; transition?: string | null }>;
  finalState: string | null;
  valid: boolean;
  endedTerminal: boolean;
}
export function evaluateDecision(dec: IntentAst['decisions'][number], inputs?: Record<string, unknown>, opts?: { ast?: IntentAst }): DecisionRun;
export function simulateLifecycle(lc: IntentAst['lifecycles'][number], events?: string[]): LifecycleSim;
export function checkDecisionCases(dec: IntentAst['decisions'][number], cases?: Array<{ name?: string; inputs?: Record<string, unknown>; expect?: unknown }>): { schema: string; decision: string; total: number; passed: number; results: Array<{ case: string; inputs: Record<string, unknown>; expected: unknown; actual: string | null; matched: string | null; pass: boolean }> };

// Safe deterministic expression evaluator (decision conditions)
export class ExprError extends Error {}
export function compileExpr(src: string): (inputs?: Record<string, unknown>) => unknown;
export function evalExpr(src: string, inputs?: Record<string, unknown>): unknown;
export function tokenize(src: string): Array<{ t: string; v: unknown }>;

// First-class tests (self-verifying .intent files)
export const TEST_SCHEMA: string;
export interface TestReport {
  schema: string;
  total: number;
  passed: number;
  failed: number;
  ok: boolean;
  results: Array<{ target: string | null; case: string; kind: string; expected?: unknown; actual?: unknown; valid?: boolean; expectValid?: boolean | null; pass: boolean; error?: string; note?: string }>;
}
export function runTests(ast: IntentAst): TestReport;
export interface ObligationResolution {
  kind: 'guarantee' | 'prohibition'; id?: string; text: string;
  status: 'verified' | 'failed' | 'declared' | 'unverified';
  /** The evidence word's key (docs/evidence-words.md): passing named cases are 'tested', a failed one 'violated'. */
  evidenceLevel: 'tested' | 'partial' | 'unverified' | 'violated';
  /** "Tested", "Partially checked", "Unverified", or "Violated". */
  evidenceWord: string;
  /** The names of the tests that ran for it (passed or failed). A name kept for compatibility: a passing test is Tested evidence, not a proof. */
  verify: string[]; kinds: string[]; provenBy: string | null;
  evidence: Array<{ name: string; pass: boolean | null; cases: number }>;
  unresolved: string[];
}
export function resolveObligations(ast: IntentAst): {
  obligations: ObligationResolution[]; tests: TestReport;
  verified: number; failed: number; declared: number; unverified: number;
  evidence: { tested: number; partial: number; unverified: number; violated: number };
};
export const CLAIM_STATUS: { verified: 'verified'; failed: 'failed'; declared: 'planned'; unverified: 'needs_verification' };
export function claimStatus(status: string): 'verified' | 'failed' | 'planned' | 'needs_verification';
export const EVIDENCE_LEVELS: Array<'proven' | 'tested' | 'partial' | 'unverified' | 'violated'>;
export const EVIDENCE_WORDS: Record<'proven' | 'tested' | 'partial' | 'unverified' | 'violated', { word: string; means: string }>;
export function evidenceWord(level: string): string | null;
export function evidenceMeaning(level: string): string | null;
export function combineEvidence(levels: Iterable<string>): 'proven' | 'tested' | 'partial' | 'unverified' | 'violated';

// Outcome contracts (executable commitments)
export const OUTCOME_SCHEMA: string;
export interface OutcomeEvaluation {
  schema: string;
  contract: string;
  target: string | null;
  actual: string | null;
  baseline: string | null;
  direction: "higher" | "lower";
  met: boolean | null;
  improvement: number | null;
  comparable: boolean;
  matchedResult?: string | null;
  status?: "met" | "missed" | "pending";
}
export function parseValue(raw: unknown): { value: number | null; unit: string | null; raw: unknown };
export function evaluateOutcomeContract(contract: Record<string, unknown>, actual: unknown): OutcomeEvaluation;
export function evaluateOutcomes(ast: IntentAst): { schema: string; total: number; met: number; missed: number; pending: number; evaluations: OutcomeEvaluation[] };
export function outcomeDiagnostics(ast: IntentAst): Array<{ code: string; contract: string; severity: string; message: string }>;

// Style intent , brand/visual language as a governed Experience-profile extension
export const STYLE_SCHEMA: string;
export const TOKEN_PATHS: string[];
export const BRAND_PATHS: string[];
export const STYLE_ADDRESS_SPACE: string[];
export const ACCESSIBILITY_TARGETS: string[];
export const MODE_VALUES: string[];
export const ACCESSIBILITY_CLASSIFICATION: string;
export interface StyleToken { path: string; value: string | null; canonical: boolean }
export interface StyleIntentView {
  id: string; name: string | null; appliesTo: string | null; purpose: string | null;
  audience: string[]; surfaces: string[]; scope: string | null;
  accessibility: { target: string; classification: string; verified: boolean } | null;
  tokens: StyleToken[];
}
export function styleDiagnostics(ast: IntentAst): Array<{ ruleId: string; severity: string; blocks: string[]; message: string; styleIntent: string; line: number }>;
export function analyzeStyle(ast: IntentAst): { schema: string; styleIntents: StyleIntentView[]; diagnostics: ReturnType<typeof styleDiagnostics>; addressSpace: string[]; accessibilityTargets: string[] };
export const DESIGN_TOKENS_SCHEMA: string;
export function toDesignTokens(ast: IntentAst): Record<string, unknown>;
export function toCss(ast: IntentAst): string;

// Canonical schema (consumers generate bindings from this)
export const SCHEMA_VERSION: string;
export const NODE_TYPES: string[];
export const RELATIONSHIP_TYPES: string[];
export const NODE_STATUSES: string[];
export function intentGraphJsonSchema(): Record<string, unknown>;
export type RulePhase = 'author' | 'verify';
export type RuleOwner = 'IL' | 'OT';
export type DiagnosticRule = { ruleId: string; area: string; severity: string; blocks: string[]; summary: string; owner?: RuleOwner; phase?: RulePhase; reserved?: boolean };
export const DIAGNOSTIC_RULES: DiagnosticRule[];
export const CORE_DIAGNOSTICS: DiagnosticRule[];
export const VERIFICATION_RULES: DiagnosticRule[];
export const ALL_DIAGNOSTICS: DiagnosticRule[];
export const RULE_PHASES: RulePhase[];
export const RULE_OWNERS: RuleOwner[];
export const RULE_NAMESPACES: Array<{ prefix: string; owner: RuleOwner; phase: RulePhase; description: string }>;
export function ruleNamespace(ruleId: string): { owner: RuleOwner; phase: RulePhase } | null;

// Deterministic candidate selection
export interface SelectionPolicy { require: string[]; prefer: Array<{ metric: string; direction: 'min' | 'max' }>; requireAllChecks: boolean; }
export function parseSelection(lines: string[]): SelectionPolicy;
export function regionMetrics(code: string): { size: number; complexity: number; dependencies: number };
export function selectCandidate(
  candidates: Array<{ id: string; metrics: Record<string, number>; checksPassed?: boolean }>,
  policy?: { prefer?: Array<{ metric: string; direction: 'min' | 'max' }>; requireAllChecks?: boolean },
): { winner: { id: string } | null; ranking: Array<{ id: string }>; eligibleCount: number; rejected: number; prefer: Array<{ metric: string; direction: string }> };

// Intent AI implementations (intent-ai-v1)
export type ImplementationState =
  | 'PENDING' | 'GENERATED' | 'VERIFIED' | 'VERIFIED_AWAITING_APPROVAL'
  | 'APPROVED' | 'MODIFIED' | 'INVALID' | 'REJECTED' | 'ADOPTED';
export const IMPLEMENTATION_STATES: ImplementationState[];
export const RISK_LEVELS: Array<'low' | 'medium' | 'high' | 'critical'>;
export const HIGH_RISK: Set<string>;
export const MANIFEST_SCHEMA_VERSION: string;
export const COMMENT_PREFIX: Record<string, string>;
export const PROOF_CHECK_KEYS: string[];
export function blocksProduction(status: ImplementationState, opts?: { approvalRequired?: boolean }): boolean;
export interface MarkerRegion { token: string; id: string | null; attrs: Record<string, string>; startLine: number; endLine?: number; code?: string; }
export interface MarkerFinding { code: string; line: number; message: string; }
export function parseMarkers(code: string): { regions: MarkerRegion[]; findings: MarkerFinding[] };
export function renderMarker(meta: Record<string, unknown>, language?: string, opts?: { token?: string }): { open: string; close: string };
export function contractHash(ast: IntentAst): string;
export function implementationHash(regionCode: string): string;
export function buildImplementationPrompt(ast: IntentAst, opts?: { language?: string }): string;
export function buildManifest(
  files: Array<{ path?: string; source: string; ast: IntentAst }>,
  opts?: { projectId?: string },
): {
  schemaVersion: string; projectId: string | null; generatedBy: string;
  implementations: Array<Record<string, unknown>>;
  summary: { total: number; byStatus: Record<string, number>; approvalRequired: number };
};
export interface ResolvedState { status: ImplementationState; approvalRequired: boolean; reasons: MarkerFinding[]; }
export function resolveState(ctx: {
  ast: IntentAst; region?: MarkerRegion | null;
  proof?: { status?: string; contractHash?: string; implementationHash?: string } | null;
  approval?: { contractHash?: string; implementationHash?: string } | null;
}): ResolvedState;
export function productionGate(
  resolved: Array<{ id?: string; status: ImplementationState; approvalRequired?: boolean }>,
  opts?: { allowPending?: boolean },
): { ok: boolean; blocking: Array<{ id?: string; status: ImplementationState }>; total: number };
export function adoptRegion(code: string, id: string, language?: string): { code: string; adopted: string } | null;
export const APPROVALS_SCHEMA_VERSION: string;
export interface ApprovalRecord { decision: 'approved' | 'rejected'; by: string | null; role: string | null; note: string | null; contractHash: string; implementationHash: string; at: string | null; }
export interface ApprovalsStore { schemaVersion: string; approvals: Record<string, ApprovalRecord>; }
export function emptyApprovals(): ApprovalsStore;
export function approvalFor(store: ApprovalsStore, id: string): ApprovalRecord | null;
export function recordDecision(store: ApprovalsStore, id: string, rec: {
  decision: 'approved' | 'rejected'; by?: string; role?: string; note?: string;
  contractHash?: string; implementationHash?: string; at?: string;
}): { store: ApprovalsStore; record: ApprovalRecord } | { error: string };
export const INTENT_AI_EVENTS: string[];
export function makeEvent(type: string, fields?: Record<string, unknown>): Record<string, unknown>;

// Language Server
/** A stream to read messages from and one to write them to (Node's own streams fit). */
export interface MessageStreams { readable?: { on(event: 'data', listener: (chunk: any) => void): unknown }; writable?: { write(chunk: any): unknown } }
export function startLspServer(opts?: MessageStreams): void;
export function startMcpServer(opts?: MessageStreams): void;
export const MCP_TOOLS: string[];
export function autocorrectSource(source: string): { fixed: string; changes: Array<{ line: number; from: string; to: string; rule: string; safety: string }> };
export function getCodeActions(source: string, diagnostics?: unknown[]): unknown[];
export function renderLensDoc(ast: IntentAst, lens: string): string;
export function liftAll(source: string, opts?: { language?: string; file?: string; publicOnly?: boolean }): unknown[];
export function exprToCode(src: string, opts?: { inputs?: unknown[]; dialect?: string; money?: Record<string, unknown>; currencies?: Record<string, unknown> }): string;
export function exprToCSharp(src: string, opts?: Record<string, unknown>): string;
export function exprToJava(src: string, opts?: Record<string, unknown>): string;

// The ledger (intent-ledger-v1): a hash-chained history
export const LEDGER_SCHEMA: string;
export const ENTRY_TYPES: string[];
export interface LedgerEntry { seq: number; type: string; subject: string | null; actor: string | null; at: string | null; note: string | null; data: Record<string, any>; prev: string | null; hash: string }
export interface Ledger { schema: string; entries: LedgerEntry[]; head: string | null }
export interface LedgerInput { type?: string; subject?: string | null; actor?: string | null; at?: string | null; note?: string | null; data?: Record<string, unknown> }
export function emptyLedger(): Ledger;
export function record(ledger: Ledger | null | undefined, entry: LedgerInput): Ledger;
export function recordAll(ledger: Ledger | null | undefined, entries: LedgerInput[]): Ledger;
export function verifyLedger(ledger: Ledger): { valid: boolean; brokenAt: number | null; reason?: string };
export function explain(ledger: Ledger, subject: string): Record<string, unknown>;
export function history(ledger: Ledger, subject?: string): LedgerEntry[];
export function whyBuilt(ledger: Ledger, subject?: string): LedgerEntry[];
export function approvalsFor(ledger: Ledger, subject?: string): LedgerEntry[];
export function correctionsFor(ledger: Ledger, subject?: string): LedgerEntry[];
export function acceptedRisks(ledger: Ledger): LedgerEntry[];
export function staleLessons(ledger: Ledger): LedgerEntry[];
type RecordEntry = (ledger: Ledger | null | undefined, entry: LedgerInput) => Ledger;
export const recordIntentVersion: RecordEntry;
export const recordLedgerDecision: RecordEntry;
export const recordAssumption: RecordEntry;
export const recordApproval: RecordEntry;
export const recordRejection: RecordEntry;
export const recordCorrection: RecordEntry;
export const recordRiskAcceptance: RecordEntry;
export const recordVerification: RecordEntry;
export const recordFinding: RecordEntry;
export const recordLessonVersion: RecordEntry;

// The AI event log (intent-ai-events-v1)
export const EVENT_LOG_SCHEMA: string;
export interface EventLog { schema: string; events: Array<Record<string, any>> }
export function emptyEventLog(): EventLog;
export function recordEvent(log: EventLog | null | undefined, event: Record<string, unknown>): EventLog;
export function parseEventLog(jsonl: string): EventLog;
export function serializeEventLog(log: EventLog): string;
export function eventsFor(log: EventLog, implementationId: string): Array<Record<string, any>>;
export function eventsOfType(log: EventLog, type: string): Array<Record<string, any>>;
export function timeline(log: EventLog, implementationId: string): Array<{ type: string; at: string | null; by: string | null; from: string | null; to: string | null }>;

// Guardian, simulator, and evidence events
export const GUARDIAN_SCHEMA: string;
export const SIMULATE_SCHEMA: string;
export function guardianReport(beforeFiles: Array<{ file: string; source: string }>, afterFiles: Array<{ file: string; source: string }>): Record<string, any>;
export function simulateChange(baseFiles: Array<{ file: string; source: string }>, proposedFiles: Array<{ file: string; source: string }>): Record<string, any>;
export function toEvidenceEvents(proof: unknown): Array<Record<string, any>>;
export function verifyDiffToEvidence(verdict: unknown, ctx?: Record<string, unknown>): any;
export function conformToEvidence(report: unknown, ctx?: Record<string, unknown>): any;
export function driftToEvidence(report: unknown, ctx?: Record<string, unknown>): any;

// Formatter
export function formatSource(source: string): string;
export function isFormatted(source: string): boolean;

// The pure hash (byte-identical to node:crypto), the ecosystem join-key digest.
export function sha256hex(input: string): string;

// Intent IR (intent-ir-v1) , the shared semantic representation
export const IR_SCHEMA: string;
export const IR_EMBEDS: string;
export const IR_NODE_TYPES: string[];
export const IR_RELATIONSHIP_TYPES: string[];
export const PROVENANCE: string[];
export const FACTUAL_PROVENANCE: Set<string>;
export function isFactualProvenance(p: string): boolean;
export const IR_CONFIDENCE: string[];
export const IR_CONFIDENCE_MEANING: Record<string, string>;
export function confidenceFromClassification(classification: string): string;
export const SENSITIVITY: string[];
export const RETENTION: string[];
export const REVIEW_STATUS: string[];
export const APPROVAL_STATUS: string[];
export const NODE_FIELDS: string[];
export interface IntentIRNode extends Omit<IntentGraphNode, 'confidence'> { provenance: string; confidence?: string | null; evidence?: unknown[]; }
export interface IntentIR { schema: string; embeds: string; missionId: string | null; nodes: IntentIRNode[]; relationships: Array<{ from: string; type: string; to: string }>; }
export function validateIR(ir: unknown): { valid: boolean; errors: Array<{ path: string; message: string }> };
export function graphToIR(graph: IntentGraph, opts?: { provenance?: string }): IntentIR;

// Fable , explainable rule + finding model
export const FABLE_SCHEMA: string;
export const RISK_CATEGORIES: string[];
export interface Finding {
  findingId: string; ruleId: string; ruleVersion: string; category: string;
  detected: string; why: string; evidence: unknown[]; affectedNodes: string[];
  severity: string; confidence: string; detectionType: string; potentialImpact: string;
  remediation: string; suggestedVerification: string; humanReviewRequired: boolean;
  suppressed: boolean; riskAccepted: boolean;
}
export function toFinding(diag: Diagnostic, opts?: { file?: string | null; index?: number; affectedNodes?: string[] }): Finding;
export function fableRuleFor(ruleId: string): Record<string, unknown> | null;
export function universalPack(): Record<string, unknown>;

// Intent Scanner (intent-scan-v1)
export const SCAN_SCHEMA: string;
export interface ScanResult {
  schema: string;
  totals?: { files: number; missions: number; findings: number };
  bySeverity: Record<string, number>;
  risks: Array<{ category: string; count: number; blocker: number; error: number; warning: number; info: number; findingIds: string[] }>;
  remediationSequence?: Array<{ ruleId: string; category: string; severity: string; count: number; remediation: string }>;
  ir: IntentIR;
  findings: Finding[];
  ok: boolean;
}
export function scanIntent(source: string, opts?: { file?: string | null }): ScanResult & { file: string | null; mission: string | null; summary: Record<string, unknown> };
export function scanProject(files: Array<{ file: string; source: string }>): ScanResult;

// Focused scanner query views (intent-scan-view-v1)
export const VIEW_SCHEMA: string;
export function risksView(scan: ScanResult): Record<string, unknown>;
export function gapsView(scan: ScanResult): { schema: string; view: string; count: number; gaps: Array<{ ruleId: string; severity: string; detected: string; why: string; remediation: string }> };
export function unverifiedView(scan: ScanResult): { schema: string; view: string; count: number; claims: Array<{ id: string; type: string; title: string }>; findings: Array<{ ruleId: string; detected: string }> };
export function coverageView(scan: ScanResult): { schema: string; view: string; total: number; verified: number; coverage: number; unverified: Array<{ id: string; type: string; title: string }> };
export function unknownsView(scan: ScanResult): { schema: string; view: string; count: number; unknowns: Array<{ id: string; type: string; title: string; confidence: string | null; provenance: string | null }> };
export function contradictionsView(scan: ScanResult): Record<string, unknown>;
export const VIEWS: Record<string, (scan: ScanResult) => Record<string, unknown>>;

// Intent Lens , Intent Scope + Focus Graph + Intent Brief (intent-focus-v1)
export const FOCUS_SCHEMA: string;
export const SCOPE_TYPES: string[];
export const FOCUS_REASONS: string[];
export interface IntentScope {
  schema: string; scopeId: string; projectId: string | null; type: string; title: string;
  selectedNodeIds: string[]; createdBy: string | null; createdAt: string | null; provenance: string;
  [key: string]: unknown;
}
export function makeScope(opts?: { type?: string; title?: string | null; seeds?: string[]; projectId?: string | null; createdBy?: string | null; createdAt?: string | null; [key: string]: unknown }): IntentScope;
export interface FocusNode { id: string; type: string; title: string; focusReason: string; depth: number; confidence: string | null; provenance: string | null; }
export interface FocusGraph {
  schema: string; scope: IntentScope; depth: number; freshness: string;
  overview: { nodes: number; relationships: number; byReason: Record<string, number>; byType: Record<string, number> };
  nodes: FocusNode[];
  relationships: Array<{ from: string; type: string; to: string }>;
}
export function buildFocusGraph(atlas: { nodes: IntentGraphNode[]; relationships: Array<{ from: string; type: string; to: string }> }, opts?: { seeds?: string[]; depth?: number; scope?: IntentScope }): FocusGraph;
export interface IntentBrief {
  schema: string; scopeId: string | null; what: string | null; who: string[];
  involves: Record<string, number>; guarantees: string[]; prohibitions: string[];
  risks: number; verification: number; unknowns: string[]; confidence: string | null; needsReview: boolean;
}
export function intentBrief(focus: FocusGraph): IntentBrief;

// Comprehension Contract , the C0..C7 understanding level (intent-comprehension-v1)
export const COMPREHENSION_SCHEMA: string;
export const COMPREHENSION_LEVELS: Array<{ level: string; name: string; means: string }>;
export interface ComprehensionSignal { met: boolean; evidence: string[]; owner: string }
export interface ComprehensionResult {
  schema: string; mission: string | null; level: string; levelName: string; means: string;
  signals: Record<string, ComprehensionSignal>;
  missing: Array<{ level: string; name: string; need: string; owner: string }>;
  contract: Record<string, boolean>;
}
export function comprehensionLevel(ast: IntentAst, opts?: { observed?: boolean; learningPath?: boolean; governed?: boolean }): ComprehensionResult;
export function comprehensionReport(asts: IntentAst[], opts?: { observed?: boolean; learningPath?: boolean; governed?: boolean }): { schema: string; count: number; byLevel: Record<string, number>; missions: ComprehensionResult[] };

// Code generation , deterministic scaffolds from intent (intent-codegen-v1)
export const CODEGEN_SCHEMA: string;
export function toTypeScript(ast: IntentAst): string;
export function toCSharp(ast: IntentAst): string;
export function toJava(ast: IntentAst): string;
export function toPython(ast: IntentAst): string;
export const GENERATORS: Record<string, (ast: IntentAst) => string>;
/** Generated code plus one IL-GEN-001 error per rule condition the target could not translate (that rule throws). */
export function generateWithDiagnostics(ast: IntentAst, target: string): { code: string; diagnostics: import('./target-result.mjs').GenerationDiagnostic[] };
export { GEN_UNTRANSLATED, ERROR_KINDS, isCaseResult, untranslatedMessage } from './target-result.mjs';
export type { CaseResult, TargetRun, TargetErrorKind, GenerationDiagnostic } from './target-result.mjs';
export { parseMoney, formatMoney, roundHalfUp, minorUnitsFor, moneyTypeMinorUnits, MoneyError, MONEY_DEFAULT_MINOR_UNITS } from './money.mjs';
/** `money` maps Money input names to minor units; their comparisons render exactly, other uses throw. */
export function exprToJs(src: string, opts?: { inputs?: string[]; money?: Record<string, number> }): string;
export function subjectName(ast: IntentAst): string | null;
export function intentRefId(astOrName: IntentAst | string, opts?: { sourceHash?: string }): string;

// 12-Factor Agents conformance lens (twelve-factor-v1)
export const TWELVE_FACTOR_SCHEMA: string;
export interface TwelveFactorResult {
  schemaVersion: string;
  subject: string | null;
  score: number;
  grade: 'strong' | 'partial' | 'weak';
  counts: { satisfied: number; partial: number; absent: number };
  factors: Array<{ id: string; factor: number; name: string; verdict: 'satisfied' | 'partial' | 'absent'; evidence: string; fix?: string }>;
  diagnostics: Diagnostic[];
}
export function twelveFactorReport(ast: IntentAst): TwelveFactorResult;
export function twelveFactorSummary(ast: IntentAst): { schemaVersion: string; score: number; grade: string; counts: { satisfied: number; partial: number; absent: number } };
export function skillRefId(name: string): string;

// Change Lens , what a branch/PR changed by meaning (intent-changes-v1)
export const CHANGES_SCHEMA: string;
export interface ChangeReport {
  schema: string;
  totals: { files: number; added: number; removed: number; changed: number; invalidatedApprovals: number; touched: number };
  verdict: "review" | "changed" | "no-semantic-change";
  regressions: Array<{ kind: string; type: string; thing: string; title: string; path: string }>;
  highlights: Array<{ kind: string; type: string; thing: string; title: string; path: string }>;
  files: Array<{ path: string; status: string; added: number; removed: number; changed: number; invalidatedApprovals: number }>;
  touchedNodeIds: string[];
}
export function changeReport(pairs: Array<{ path: string; before: IntentGraph | null; after: IntentGraph | null }>): ChangeReport;

// Read code you don't know.
export { readCode, searchReading, detectLanguage, READ_SCHEMA, READ_LANGUAGES } from './read.mjs';
export { VISUAL_SCHEMA, THUNDER_VISUAL, visualFor, visualForStep, thunderText } from './visual.mjs';
export { thunderizeFiles, THUNDER_TEXT_EXT } from './thunderize.mjs';
export { sameMeaning, renderSame } from './same.mjs';
export { thunderReview, renderReview, REVIEW_SCHEMA } from './review.mjs';
export { renderReviewComment, reviewCounts } from './review-comment.mjs';
export { EXPR_SCHEMA, parseStatement, renderStatement, sayFull, detailOf, sameExpr } from './meaning.mjs';
export type { Expr } from './meaning.mjs';
export { stepRoundTrip, runBehavior, ROUND_TRIP_LANGUAGES } from './round-trip.mjs';
export type { Reading, ReadItem, ReadKind } from './read.mjs';
export { readRepo, searchRepo, groupByFile, readableLanguage, readableFile, READ_REPO_SCHEMA, READ_SKIP_DIRS } from './read-repo.mjs';
export type { RepoItem, RepoFacet, RepoReading, RepoFilter } from './read-repo.mjs';
export function collectReadableFiles(root: string, options?: { maxFiles?: number; maxFileBytes?: number }): Array<{ path: string; source: string; size?: number }>;
export { promoteDecision, PROMOTE_SCHEMA } from './promote.mjs';
export type { Promotion } from './promote.mjs';
export { WRITE_SCHEMA, writeRule, changedCases, ruleParts, joinRuleParts, COMPARISON_CHOICES } from './write.mjs';
export type { ChangedCase, ChangedCases, WriteChange, RulePart } from './write.mjs';
export { WRITE_STEPS_SCHEMA, WRITE_STEPS_LANGUAGES, EDIT_OPS, thunderWrite, proveChange, describeEdit, unifiedDiff } from './write-steps.mjs';
export { examplesOf, EXAMPLES_SCHEMA } from './examples.mjs';
export { templateOf, TEMPLATE_SCHEMA } from './template.mjs';
export { symbolAt, definitionsAt, referencesAt, renameAt, applyRename } from './symbols.mjs';
export { coreChanges, affectedBy, CORE_CHANGES_SCHEMA, AFFECTED_SCHEMA } from './core-changes.mjs';
export { withCoreBehaviour } from './core-changes.mjs';
export { coreServiceFacts } from './core-services.mjs';
export type { ThunderEdit, ThunderWriteResult, WriteProof } from './write-steps.mjs';
export { buildPassport, checkPassportOnDisk, accessEvidence } from './passport-fs.mjs';
export { PASSPORT_SCHEMA, assemblePassport, checkPassport, renderPassportSummary, renderPassportMarkdown } from './passport.mjs';
export type { Passport, PassportEvidence, PassportCheck } from './passport.mjs';
