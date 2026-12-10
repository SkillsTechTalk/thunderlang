// Canonical Intent Graph schema (intent-graph-v1) , the single source consumers
// generate bindings from, so nobody hand-recreates node types / relationship types /
// enums / diagnostics (gap-closure program non-negotiable #1). Pure (no Node deps).
//
// IL owns + versions this. OT/RM/ST/STW import these enums + the JSON Schema instead
// of maintaining their own copies. `thunder schema` emits the JSON Schema.

import { CLASSIFICATIONS, CONFIDENCE } from './classification.mjs';

export const SCHEMA_VERSION = 'intent-graph-v1';

// Canonical node types (superset; Phase-1 emits a subset).
export const NODE_TYPES = [
  'Mission', 'Actor', 'Persona', 'Evidence', 'Opportunity', 'Outcome', 'Metric',
  'Requirement', 'Constraint', 'Invariant', 'Guarantee', 'Never', 'Conflict', 'Journey',
  'ExperienceContract', 'ExperienceState', 'Pattern', 'DesignArtifact', 'DesignComponent',
  'StyleIntent', 'Capability', 'SystemContract', 'ImplementationMapping', 'VerificationRule',
  'VerificationResult', 'Approval', 'Release', 'OutcomeContract', 'OutcomeResult', 'LearningArtifact',
  'Unknown', 'Assumption', 'Question', 'Lifecycle', 'LifecycleState', 'Temporal',
  'Command', 'Event', 'FailureHandler', 'Decision', 'Rule', 'Skill',
];

// Canonical relationship types.
export const RELATIONSHIP_TYPES = [
  'supported_by', 'derived_from', 'addresses', 'targets', 'measured_by', 'requires',
  'constrained_by', 'implemented_by', 'represented_by', 'verified_by', 'approved_by',
  'released_in', 'resulted_in', 'contradicts', 'supersedes', 'depends_on', 'blocks',
  'teaches', 'generated_from', 'transitions_to', 'requires_skill',
];

export const NODE_STATUSES = [
  'draft', 'proposed', 'approval-required', 'unresolved', 'unvalidated', 'open',
  'required', 'verify-declared', 'unverified', 'verified', 'recoverable', 'defined', 'redundant',
];

/** The canonical JSON Schema (draft-07) for an intent-graph-v1 document. */
export function intentGraphJsonSchema() {
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    $id: `https://thunderlang.dev/schema/${SCHEMA_VERSION}.json`,
    title: 'Intent Graph',
    type: 'object',
    required: ['schema', 'missionId', 'nodes', 'relationships'],
    properties: {
      schema: { const: SCHEMA_VERSION },
      missionId: { type: 'string' },
      nodes: { type: 'array', items: { $ref: '#/definitions/node' } },
      relationships: { type: 'array', items: { $ref: '#/definitions/relationship' } },
      summary: { type: 'object' },
    },
    definitions: {
      node: {
        type: 'object',
        required: ['id', 'type'],
        properties: {
          id: { type: 'string' },
          type: { enum: NODE_TYPES },
          title: { type: ['string', 'null'] },
          description: { type: ['string', 'null'] },
          status: { type: ['string', 'null'] },
          owner: { type: ['string', 'null'] },
          classification: { type: ['string', 'null'], enum: [...CLASSIFICATIONS, null] },
          confidence: { type: ['string', 'null'], enum: [...CONFIDENCE, null] },
          source: { type: ['string', 'null'] },
          tags: { type: 'array', items: { type: 'string' } },
          createdTime: { type: ['string', 'null'] },
          updatedTime: { type: ['string', 'null'] },
        },
      },
      relationship: {
        type: 'object',
        required: ['from', 'type', 'to'],
        properties: {
          from: { type: 'string' },
          type: { enum: RELATIONSHIP_TYPES },
          to: { type: 'string' },
        },
      },
    },
  };
}

// Canonical diagnostic-rule catalog , stable IDs so every product uses the same ones.
const IL_AUTHOR_RULE_ROWS = [
  { ruleId: 'IL-PM-001', area: 'product', severity: 'warning', blocks: ['release'], summary: 'Metric has no measurement window.' },
  { ruleId: 'IL-PM-003', area: 'product', severity: 'warning', blocks: [], summary: 'Outcome has no metric.' },
  { ruleId: 'IL-EV-001', area: 'evidence', severity: 'info', blocks: [], summary: 'Evidence has no classification.' },
  { ruleId: 'IL-EV-002', area: 'evidence', severity: 'warning', blocks: [], summary: 'Evidence has an unknown classification.' },
  { ruleId: 'IL-GRAPH-010', area: 'graph', severity: 'blocker', blocks: ['<declared-phase>'], summary: 'Unresolved unknown blocks a phase.' },
  { ruleId: 'IL-GRAPH-011', area: 'graph', severity: 'blocker', blocks: ['<declared-phase>'], summary: 'Open question blocks a phase.' },
  { ruleId: 'IL-EXP-001', area: 'experience', severity: 'info', blocks: [], summary: 'Experience declares no states.' },
  { ruleId: 'IL-EXP-004', area: 'experience', severity: 'blocker', blocks: ['experience-approval', 'release'], summary: 'Failure state has no recovery path.' },
  { ruleId: 'IL-CONFLICT-001', area: 'conflict', severity: 'blocker', blocks: ['<declared-phase>'], summary: 'Declared conflict is unresolved.' },
  { ruleId: 'IL-CONFLICT-010', area: 'conflict', severity: 'blocker', blocks: ['implementation'], summary: 'Scope includes and excludes the same item.' },
  { ruleId: 'IL-CONFLICT-011', area: 'conflict', severity: 'info', blocks: [], summary: 'Redundant constraint from multiple roles.' },
  { ruleId: 'IL-CONFLICT-012', area: 'conflict', severity: 'blocker', blocks: ['implementation'], summary: 'Directly contradictory constraints.' },
  { ruleId: 'IL-GOV-001', area: 'governance', severity: 'error', blocks: [], summary: 'Waiver names no diagnostic code.' },
  { ruleId: 'IL-GOV-002', area: 'governance', severity: 'error', blocks: [], summary: 'Waiver has no reason.' },
  { ruleId: 'IL-GOV-003', area: 'governance', severity: 'error', blocks: [], summary: 'Waiver names no approver.' },
  { ruleId: 'IL-GOV-004', area: 'governance', severity: 'warning', blocks: [], summary: 'Waiver matches no current diagnostic (stale).' },
  { ruleId: 'IL-GOV-005', area: 'governance', severity: 'error', blocks: [], summary: 'Waiver has expired.' },
  { ruleId: 'IL-DATA-001', area: 'privacy', severity: 'blocker', blocks: ['release'], summary: 'Sensitive data held with no stated purpose.' },
  { ruleId: 'IL-DATA-002', area: 'privacy', severity: 'warning', blocks: [], summary: 'Sensitive data has no retention rule.' },
  { ruleId: 'IL-DATA-003', area: 'privacy', severity: 'blocker', blocks: ['release'], summary: 'Sensitive data declares no lawful basis.' },
  { ruleId: 'IL-DATA-004', area: 'privacy', severity: 'warning', blocks: [], summary: 'Data has an unknown classification.' },
  { ruleId: 'IL-DATA-005', area: 'privacy', severity: 'warning', blocks: [], summary: 'Unrecognized lawful basis.' },
  { ruleId: 'IL-DATA-006', area: 'privacy', severity: 'warning', blocks: [], summary: 'Sensitive data exposed as output with no guard.' },
  { ruleId: 'IL-OC-001', area: 'outcome', severity: 'blocker', blocks: ['release'], summary: 'Outcome contract has no target (cannot be evaluated).' },
  { ruleId: 'IL-OC-002', area: 'outcome', severity: 'warning', blocks: [], summary: 'Outcome contract names no metric.' },
  { ruleId: 'IL-OC-003', area: 'outcome', severity: 'blocker', blocks: ['release'], summary: 'Outcome contract has no measurement window.' },
  { ruleId: 'IL-OC-004', area: 'outcome', severity: 'warning', blocks: [], summary: 'Outcome contract target is not better than its baseline.' },
  { ruleId: 'IL-OC-005', area: 'outcome', severity: 'warning', blocks: [], summary: 'Outcome contract has a target but no guardrails (the target is gameable).' },
  { ruleId: 'IL-OC-006', area: 'outcome', severity: 'info', blocks: [], summary: 'Outcome contract has no attribution (correlation is not causation).' },
  { ruleId: 'IL-DEC-001', area: 'decision', severity: 'blocker', blocks: ['implementation'], summary: 'Decision has no default (undefined when no rule matches).' },
  { ruleId: 'IL-DEC-002', area: 'decision', severity: 'blocker', blocks: ['implementation'], summary: 'Two rules fire on the same condition with different results.' },
  { ruleId: 'IL-DEC-003', area: 'decision', severity: 'info', blocks: [], summary: 'Redundant rule, identical to another (dead).' },
  { ruleId: 'IL-DEC-004', area: 'decision', severity: 'warning', blocks: [], summary: 'Decision has no rules.' },
  { ruleId: 'IL-DEC-005', area: 'decision', severity: 'warning', blocks: [], summary: 'An earlier rule lets through a case that a later rule would refuse.' },
  { ruleId: 'IL-DEC-006', area: 'decision', severity: 'warning', blocks: [], summary: 'A rule never applies: earlier rules catch every case it matches, or its condition can never be true.' },
  { ruleId: 'IL-DEC-007', area: 'decision', severity: 'warning', blocks: [], summary: 'A case no rule covers, with no default (shown with an example).' },
  { ruleId: 'IL-DEC-008', area: 'decision', severity: 'info', blocks: [], summary: 'Not every case was tried (a condition does arithmetic or compares two inputs, or there are too many cases).' },
  { ruleId: 'IL-DEC-009', area: 'decision', severity: 'info', blocks: [], summary: 'Rule order decides some cases (two rules match with different results; the first one wins).' },
  { ruleId: 'IL-DIST-001', area: 'distributed', severity: 'blocker', blocks: ['implementation'], summary: 'Retry without an idempotency key (duplicates work).' },
  { ruleId: 'IL-DIST-002', area: 'distributed', severity: 'blocker', blocks: ['implementation'], summary: 'Retried or remote command with no timeout.' },
  { ruleId: 'IL-DIST-003', area: 'distributed', severity: 'blocker', blocks: ['implementation'], summary: 'At-least-once delivery without duplicate handling.' },
  { ruleId: 'IL-DIST-004', area: 'distributed', severity: 'blocker', blocks: ['implementation'], summary: 'Permanent failure with no compensation.' },
  { ruleId: 'IL-DIST-005', area: 'distributed', severity: 'error', blocks: [], summary: 'Handler references an undeclared event.' },
  { ruleId: 'IL-LIFE-001', area: 'lifecycle', severity: 'error', blocks: [], summary: 'Transition references an undefined state.' },
  { ruleId: 'IL-LIFE-002', area: 'lifecycle', severity: 'warning', blocks: [], summary: 'Unreachable state.' },
  { ruleId: 'IL-LIFE-003', area: 'lifecycle', severity: 'warning', blocks: [], summary: 'Non-terminal dead-end state (no way out).' },
  { ruleId: 'IL-LIFE-004', area: 'lifecycle', severity: 'warning', blocks: [], summary: 'Lifecycle has no initial state.' },
  { ruleId: 'IL-TEMP-001', area: 'temporal', severity: 'blocker', blocks: ['verification'], summary: 'Eventually with no time bound (cannot be verified).' },
  { ruleId: 'IL-STYLE-001', area: 'style', severity: 'warning', blocks: [], summary: 'Style intent binds a token outside the canonical address space.' },
  { ruleId: 'IL-STYLE-002', area: 'style', severity: 'warning', blocks: [], summary: 'Unrecognized accessibility target.' },
  { ruleId: 'IL-STYLE-003', area: 'style', severity: 'info', blocks: [], summary: 'Style intent declares no accessibility target (a proposed claim).' },
  { ruleId: 'IL-STYLE-004', area: 'style', severity: 'warning', blocks: [], summary: 'Invalid mode token value.' },
  { ruleId: 'IL-STYLE-005', area: 'style', severity: 'info', blocks: [], summary: 'Style intent applies to an undeclared experience.' },
  { ruleId: 'IL-SEC-001', area: 'security', severity: 'blocker', blocks: ['release'], summary: 'Secret-typed field travels over the event bus.' },
  { ruleId: 'IL-SEC-002', area: 'security', severity: 'blocker', blocks: ['release'], summary: 'API returns a secret with no auth requirement.' },
  { ruleId: 'IL-TYPE-001', area: 'type', severity: 'info', blocks: [], summary: 'Field uses an unrecognized (likely mistyped) type.' },
  { ruleId: 'IL-GEN-001', area: 'generation', severity: 'error', blocks: ['implementation'], summary: 'A rule condition could not be translated for a target: generation reports it, the generated rule throws, and live runs report it not translated (never a stand-in false).' },
  // 12-Factor Agents conformance (twelve-factor-v1). Advisory: an intent's alignment with the
  // humanlayer/12-factor-agents principles. `thunder twelve-factor` scores these.
  { ruleId: 'IL-12F-01', area: 'twelve-factor', severity: 'info', blocks: [], summary: 'F1 Natural language to tool calls: model dispatch as a decision/command.' },
  { ruleId: 'IL-12F-02', area: 'twelve-factor', severity: 'info', blocks: [], summary: 'F2 Own your prompts: behavior is an owned, guaranteed contract, not a black box.' },
  { ruleId: 'IL-12F-03', area: 'twelve-factor', severity: 'info', blocks: [], summary: 'F3 Own your context window: declare a scope boundary.' },
  { ruleId: 'IL-12F-04', area: 'twelve-factor', severity: 'info', blocks: [], summary: 'F4 Tools are structured outputs: typed I/O + discriminated results.' },
  { ruleId: 'IL-12F-05', area: 'twelve-factor', severity: 'info', blocks: [], summary: 'F5 Unify execution + business state: one lifecycle/state model.' },
  { ruleId: 'IL-12F-06', area: 'twelve-factor', severity: 'info', blocks: [], summary: 'F6 Launch/pause/resume: a resumable lifecycle with waiting + terminal states.' },
  { ruleId: 'IL-12F-07', area: 'twelve-factor', severity: 'info', blocks: [], summary: 'F7 Contact humans with tool calls: a structured approval/human-input gate.' },
  { ruleId: 'IL-12F-08', area: 'twelve-factor', severity: 'info', blocks: [], summary: 'F8 Own your control flow: decisions with an explicit default (total control flow).' },
  { ruleId: 'IL-12F-09', area: 'twelve-factor', severity: 'info', blocks: [], summary: 'F9 Compact errors into context: named errors + handlers (bounded retry).' },
  { ruleId: 'IL-12F-10', area: 'twelve-factor', severity: 'info', blocks: [], summary: 'F10 Small, focused agents: keep operations within ~10 steps (20 max).' },
  { ruleId: 'IL-12F-11', area: 'twelve-factor', severity: 'info', blocks: [], summary: 'F11 Trigger from anywhere: declare event triggers.' },
  { ruleId: 'IL-12F-12', area: 'twelve-factor', severity: 'info', blocks: [], summary: 'F12 Stateless reducer: pure, replayable decision/lifecycle logic.' },
  { ruleId: 'IL-12F-13', area: 'twelve-factor', severity: 'info', blocks: [], summary: 'F13 Pre-fetch context: declare inputs so known data is fetched up front.' },
];

// Core check-surface diagnostics that predate the IL-* catalog. They keep their stable legacy
// IDs (renaming would break consumers keyed on them), so they live here rather than in
// DIAGNOSTIC_RULES (which is IL-* only). Documented + explainable all the same; consumers who
// want the full set use ALL_DIAGNOSTICS below.
const IL_CORE_RULE_ROWS = [
  { ruleId: 'missing-goal', area: 'core', severity: 'warning', blocks: [], summary: 'Mission has no goal block.' },
  { ruleId: 'duplicate-without-idempotency', area: 'core', severity: 'warning', blocks: [], summary: 'A duplicate-prevention guarantee declares no idempotency key or lookup rule.' },
  { ruleId: 'guarantee-without-verification', area: 'core', severity: 'warning', blocks: [], summary: 'Guarantee has no explicit verification.' },
  { ruleId: 'never-without-verification', area: 'core', severity: 'warning', blocks: [], summary: 'Never-rule has no explicit verification.' },
  { ruleId: 'invariant-without-verification', area: 'core', severity: 'warning', blocks: [], summary: 'Global invariant has no explicit verification.' },
  { ruleId: 'secret-without-never-log', area: 'core', severity: 'warning', blocks: [], summary: 'A secret field has no "never log/expose" guard.' },
  { ruleId: 'error-name-not-pascalcase', area: 'core', severity: 'info', blocks: [], summary: 'Named error is not PascalCase.' },
  { ruleId: 'unknown-block', area: 'core', severity: 'info', blocks: [], summary: 'Unrecognized top-level block.' },
  { ruleId: 'mission-sentence', area: 'core', severity: 'error', blocks: [], summary: 'A sentence in a mission\'s To or Test that the compiler cannot read.' },
  { ruleId: 'INTENT-ARCH-001', area: 'architecture', severity: 'warning', blocks: [], summary: 'Architecture rule not understood.' },
  { ruleId: 'INTENT-AI-010', area: 'ai', severity: 'warning', blocks: [], summary: 'Unsupported implementation scope.' },
  { ruleId: 'INTENT_NOTE_UNKNOWN_LENS', area: 'note', severity: 'info', blocks: [], summary: 'ThunderLens note uses an unknown lens.' },
  { ruleId: 'INTENT_NOTE_EMPTY', area: 'note', severity: 'info', blocks: [], summary: 'ThunderLens note is empty.' },
];

// ── Rule namespaces: ONE id space across two PHASES ──────────────────────────
// The canonical catalog spans author-time (IL) and verify-time (OpenThunder). Every rule row
// self-describes with `owner` ('IL' | 'OT') and `phase` ('author' | 'verify'), and prefix
// ownership is declared in RULE_NAMESPACES, so a reader (or a coverage/diff lens) sees a single,
// unambiguous rule catalog instead of two forks. IL owns author-time rules (checked when the
// .intent is authored/compiled); OT owns verify-time rules (checked against the actual repo).
// Additive: existing rows gain owner/phase; existing consumers keying on ruleId are unaffected.
export const RULE_PHASES = ['author', 'verify'];
export const RULE_OWNERS = ['IL', 'OT'];
export const RULE_NAMESPACES = [
  { prefix: 'IL-', owner: 'IL', phase: 'author', description: 'ThunderLang author-time catalog (compile-time).' },
  { prefix: 'OT-', owner: 'OT', phase: 'verify', description: 'OpenThunder verify-time rules (repo vs intent). OT-owned; OT PRs the rows.' },
];

const stamp = (owner, phase) => (r) => ({ owner, phase, ...r });

// IL author-time catalog (IL-* canonical + legacy core ids), stamped IL/author.
export const DIAGNOSTIC_RULES = IL_AUTHOR_RULE_ROWS.map(stamp('IL', 'author'));
export const CORE_DIAGNOSTICS = IL_CORE_RULE_ROWS.map(stamp('IL', 'author'));

// OpenThunder verify-time namespace , RESERVED here so the id space is single-source; OT PRs the
// row definitions. `reserved: true` marks a slot that OT owns and has not yet defined, so a
// coverage/diff lens can see the id today without IL fabricating OT's rule semantics.
export const VERIFICATION_RULES = [
  'OT-REQ-001', 'OT-REQ-002', 'OT-REQ-003', 'OT-REQ-004', 'OT-REQ-005', 'OT-REQ-006',
].map((ruleId) => ({
  ruleId, area: 'verification', severity: 'error', blocks: ['<verify-time>'],
  summary: 'Reserved for an OpenThunder verify-time rule; OT owns the definition.',
  owner: 'OT', phase: 'verify', reserved: true,
}));

// The full set of documented rules: IL author-time catalog + legacy core codes + the reserved
// OT verify-time namespace , one id space across both phases.
export const ALL_DIAGNOSTICS = [...DIAGNOSTIC_RULES, ...CORE_DIAGNOSTICS, ...VERIFICATION_RULES];

// Resolve which namespace (owner + phase) a rule id belongs to. Prefix-based for IL-/OT-, with the
// legacy core ids (no IL-/OT- prefix) explicitly classified IL/author. Unknown ids return null.
const IL_CORE_IDS = new Set(IL_CORE_RULE_ROWS.map((r) => r.ruleId));
export function ruleNamespace(ruleId) {
  const id = String(ruleId || '');
  for (const ns of RULE_NAMESPACES) if (id.startsWith(ns.prefix)) return { owner: ns.owner, phase: ns.phase };
  if (IL_CORE_IDS.has(id)) return { owner: 'IL', phase: 'author' };
  return null;
}
