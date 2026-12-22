// Public library entry for @skillstech/thunderlang.
//
// This is the importable API for consumers (e.g. SkillsTech Studio, Repo Mastery):
//   import { parseIntent, compileSource, buildMissionIndex } from '@skillstech/thunderlang';
// The `intent` CLI (src/cli.mjs) is the other entry point; both use these same functions,
// so there is no duplicated compiler logic. Curated on purpose: only the stable public
// surface is re-exported here.

// Parsing
export { parseIntent, slug, KNOWN_LENSES } from './parse.mjs';
export { toEvidenceEvents, verifyDiffToEvidence, conformToEvidence, driftToEvidence } from './evidence.mjs';

// Semantic analysis, graphs, and proof
export {
  semanticDiagnostics,
  buildContractGraph,
  buildArchitectureGraph,
  buildImplementationPlan,
  buildProof,
  sha256,
  sha256hex,
  COMPILER_VERSION,
  PROOF_SCHEMA_VERSION,
  SOURCE_PRODUCT,
} from './emit.mjs';

// Canonical proof envelope schema (intent-proof-v1) , the shared, signable proof shape
export {
  PROOF_SCHEMA, CLAIM_STATUSES, PROOF_STATUSES, intentProofJsonSchema, validateProof,
} from './proof-schema.mjs';

// Compile + render (docs, Mermaid, test plan)
export { compileSource, renderMarkdown, renderLensDoc, renderMermaid, renderTestplan } from './compile.mjs';

// IntelliSense (completions / hover)
export { getCompletions, getHover, getCodeActions, autocorrectSource, SEMANTIC_TYPES } from './intellisense.mjs';

// IntentLift (code -> inferred intent)
export {
  liftSource,
  liftAll,
  liftRepo,
  languageForFile,
  inferIntent,
  renderLiftedIntent,
  SUPPORTED_LANGUAGES,
  SEED_SCHEMA,
  normalizeSeeds,
} from './lift.mjs';

// Approve + drift round-trip (il-to-ot-drift-v1 handoff)
export { approveIntent, checkDrift, buildDriftHandoff, intentHash } from './drift.mjs';

// Mission Atlas index (mission-index-v1)
export { buildMissionIndex } from './atlas.mjs';

// Architecture rules (structured; OpenThunder's Architecture Lens checks against them)
export { parseArchitectureRules, violatesArchitecture } from './arch.mjs';

// Deterministic candidate selection (AI generates; IL + OT select on measurable rules)
export { parseSelection, regionMetrics, selectCandidate } from './select.mjs';

// Canonical Intent Graph + classification (intent-graph-v1) , the shared cross-product model
export { buildIntentGraph, INTENT_GRAPH_SCHEMA } from './intent-graph.mjs';
// Intent Atlas , the navigable/searchable whole-system map over the graph (directive #4)
export { buildAtlas, atlasNode, expandNode, searchAtlas, ATLAS_SCHEMA } from './intent-atlas.mjs';
export { buildReviewAtlas, renderReviewBrief, reviewAtlasExitCode, REVIEW_ATLAS_SCHEMA } from './review-atlas.mjs';
export { diffGraphs, mergeGraphs } from './semantic-diff.mjs';
export { CLASSIFICATIONS, CONFIDENCE, UNSETTLED, classify, isFactual, BLOCKABLE_PHASES } from './classification.mjs';
export { composeConstraints, detectConflicts } from './conflict.mjs';
export { buildLifecycle, analyzeLifecycle } from './lifecycle.mjs';
export { analyzeDistributed } from './distributed.mjs';
export { analyzeDecision } from './decision.mjs';
export { findDecisionCases } from './decision-cases.mjs';
// Governance: waivers , governed exceptions to blocking diagnostics (Gap 5)
export { applyWaivers, governanceDiagnostics, GOVERNANCE_SCHEMA } from './governance.mjs';
// Data purpose + privacy , purpose limitation on declared data elements (Gap 6)
export { analyzePrivacy, PRIVACY_SCHEMA, DATA_CLASSIFICATIONS, LAWFUL_BASES } from './privacy.mjs';
// Export adapters , decisions/lifecycles/temporal -> DMN / BPMN / NuSMV (interop)
export { toDMN, toBPMN, toSMV, toMermaid, toPlaywright, exportIntent, EXPORT_FORMATS } from './exporters.mjs';
// Data-shape export , typed fields -> JSON Schema / OpenAPI
export { toJSONSchema, toOpenAPI, typeToJsonSchema, isRecognizedType } from './data-schema.mjs';
// Import adapters , external DMN / BPMN -> ThunderLang source (round-trip)
export { fromDMN, fromBPMN, importIntent, importReport, detectFormat, IMPORT_FORMATS, IMPORT_SCHEMA } from './importers.mjs';
// Graph -> source , regenerate .intent from an Intent Graph (native round-trip)
export { graphToSource, GRAPH_SOURCE_SCHEMA } from './graph-source.mjs';
// Schema migrations , upgrade persisted graphs across schema versions
export {
  migrateGraph, validateGraph, graphVersion, MIGRATIONS, SCHEMA_CHAIN, MIGRATION_SCHEMA,
  renameNodeType, renameRelationshipType, backfillNodeField, dropNodeField,
} from './migrate.mjs';
export { parseXml, findAll, find, localName } from './xml.mjs';
// Intent Runtime , EXECUTABLE intent: evaluate decisions, simulate lifecycles (no AI)
export { evaluateDecision, simulateLifecycle, checkDecisionCases, RUNTIME_SCHEMA } from './runtime.mjs';
export { compileExpr, evalExpr, tokenize, ExprError } from './expr.mjs';
// First-class tests , self-verifying .intent files
export { runTests, TEST_SCHEMA } from './testing.mjs';
// Outcome contracts , executable commitments (evaluate an outcome against its result)
export { evaluateOutcomeContract, evaluateOutcomes, outcomeDiagnostics, parseValue, OUTCOME_SCHEMA } from './outcome.mjs';
// Security + type semantic pass , secrets on the bus, unauthenticated sensitive output, typos
export { securityDiagnostics, SECURITY_SCHEMA } from './security.mjs';
export { shellEffects, renderShellEffects, SHELL_EFFECTS_SCHEMA } from './shell-effects.mjs';
// SARIF 2.1.0 output , ThunderLang diagnostics in GitHub/GitLab code scanning + IDEs
export { toSarif, sarifLevel, SARIF_SCHEMA } from './sarif.mjs';
// Human <-> Structured <-> ThunderLang sync , Studio edits structured, IL stays source of truth
export { parseToStructured, proposeIntent, SYNC_SCHEMA } from './sync.mjs';
// Structural source editing , apply field edits in place, preserving comments + formatting
export { applyEdits, PATCH_SCHEMA } from './patch.mjs';
// Repo-wide intent health report (aggregate diagnostics + coverage across many files)
export { buildReport, REPORT_SCHEMA } from './report.mjs';
// Fable , the versioned rule authority + rich finding model (over the diagnostic catalog)
export { FABLE_SCHEMA, RISK_CATEGORIES, fableRuleFor, universalPack, toFinding } from './fable.mjs';
// Intent Scanner , intent -> Intent IR -> Fable findings -> risk themes (deterministic pipeline)
export { scanIntent, scanProject, SCAN_SCHEMA } from './scan.mjs';
// Intent Lens , Intent Scope + Focus Graph + Intent Brief (a focused subgraph of the Atlas)
export { FOCUS_SCHEMA, SCOPE_TYPES, FOCUS_REASONS, makeScope, buildFocusGraph, intentBrief } from './focus.mjs';
// Comprehension Contract , the C0..C7 understanding level (intent-comprehension-v1)
export { COMPREHENSION_SCHEMA, LEVELS as COMPREHENSION_LEVELS, comprehensionLevel, comprehensionReport } from './comprehension.mjs';
// Code generation , deterministic scaffolds from intent (intent-codegen-v1)
export { CODEGEN_SCHEMA, GENERATORS, toTypeScript, toCSharp, toJava, toPython, generateWithDiagnostics } from './codegen.mjs';
// Honest generation and run results (IL-GEN-001, structured case results) and exact Thunder Money
export { GEN_UNTRANSLATED, ERROR_KINDS, isCaseResult, untranslatedMessage } from './target-result.mjs';
export { parseMoney, formatMoney, roundHalfUp, minorUnitsFor, moneyTypeMinorUnits, MoneyError, MONEY_DEFAULT_MINOR_UNITS } from './money.mjs';
// Change Lens , what a branch/PR changed by meaning (intent-changes-v1)
export { CHANGES_SCHEMA, changeReport } from './changes.mjs';
export { exprToJs, exprToCSharp, exprToJava, exprToCode } from './expr.mjs';
export { subjectName, intentRefId, skillRefId } from './parse.mjs';
// 12-Factor Agents conformance lens (twelve-factor-v1)
export { TWELVE_FACTOR_SCHEMA, twelveFactorReport, twelveFactorSummary } from './twelve-factor.mjs';
// Focused scanner query views (Part 3): risks / gaps / unverified / coverage / unknowns / contradictions
export {
  VIEW_SCHEMA, VIEWS, risksView, gapsView, unverifiedView, coverageView, unknownsView, contradictionsView,
} from './scan-queries.mjs';
// Intent Guardian , continuous drift detection (what changed, what risk, what to reverify, stale learning)
export { guardianReport, GUARDIAN_SCHEMA } from './guardian.mjs';
// Intent Simulator , estimate a change's impact BEFORE implementation (blast radius + risk)
export { simulateChange, SIMULATE_SCHEMA } from './simulate.mjs';
// Intent Ledger , tamper-evident, append-only record of provenance, decisions, approvals, history
export {
  LEDGER_SCHEMA, ENTRY_TYPES, emptyLedger, record, recordAll, verifyLedger,
  recordIntentVersion, recordAssumption, recordApproval, recordRejection,
  recordCorrection, recordRiskAcceptance, recordVerification, recordFinding, recordLessonVersion,
  history, whyBuilt, approvalsFor, acceptedRisks, correctionsFor, staleLessons, explain,
  recordDecision as recordLedgerDecision,
} from './ledger.mjs';
// Intent AI event sink , the append-only audit log of intent-ai-v1 events
export {
  EVENT_LOG_SCHEMA, emptyEventLog, recordEvent, parseEventLog, serializeEventLog,
  eventsFor, eventsOfType, timeline,
} from './ai-events.mjs';
// Verify a code change against its intent , the AI generate/verify loop gate
export { verifyDiff, VERIFY_DIFF_SCHEMA } from './verify-diff.mjs';
// MCP server , ThunderLang as a native tool for AI coding agents
export { startMcpServer, MCP_TOOLS } from './mcp.mjs';
// Runtime enforcement , compile intent into a guard that blocks forbidden actions + redacts secrets
export { buildGuard, compileGuard, guardSummary, GUARD_SCHEMA } from './guard.mjs';
// Prompt -> intent (deterministic half) , scaffold a rigorous draft + gap checklist from a brief
export { draftIntent, DRAFT_SCHEMA } from './draft.mjs';
// Style intent , brand/visual language as a governed Experience-profile extension
export {
  analyzeStyle, styleDiagnostics, toDesignTokens, toCss, STYLE_SCHEMA, DESIGN_TOKENS_SCHEMA,
  TOKEN_PATHS, BRAND_PATHS, STYLE_ADDRESS_SPACE, ACCESSIBILITY_TARGETS, MODE_VALUES,
  ACCESSIBILITY_CLASSIFICATION,
} from './style.mjs';
export {
  SCHEMA_VERSION, NODE_TYPES, RELATIONSHIP_TYPES, NODE_STATUSES,
  intentGraphJsonSchema, DIAGNOSTIC_RULES, CORE_DIAGNOSTICS, ALL_DIAGNOSTICS,
  RULE_PHASES, RULE_OWNERS, RULE_NAMESPACES, VERIFICATION_RULES, ruleNamespace,
} from './intent-schema.mjs';
// Intent IR (intent-ir-v1) , the shared ecosystem semantic representation (superset of the graph)
export {
  IR_SCHEMA, IR_EMBEDS, IR_NODE_TYPES, IR_RELATIONSHIP_TYPES, PROVENANCE, FACTUAL_PROVENANCE,
  isFactualProvenance, IR_CONFIDENCE, IR_CONFIDENCE_MEANING, confidenceFromClassification, SENSITIVITY,
  RETENTION, REVIEW_STATUS, APPROVAL_STATUS, NODE_FIELDS, validateIR, graphToIR,
} from './intent-ir.mjs';

// Intent AI implementations (intent-ai-v1): state model, marker parser, hashing, manifest
export {
  IMPLEMENTATION_STATES, RISK_LEVELS, HIGH_RISK, blocksProduction,
  COMMENT_PREFIX, parseMarkers, renderMarker,
  contractHash, implementationHash,
  buildManifest, buildImplementationPrompt, MANIFEST_SCHEMA_VERSION, PROOF_CHECK_KEYS,
  resolveState, productionGate, adoptRegion,
  recordDecision, approvalFor, emptyApprovals, APPROVALS_SCHEMA_VERSION,
  makeEvent, INTENT_AI_EVENTS,
} from './ai.mjs';

// Language Server (LSP over stdio) for editors
export { startLspServer } from "./lsp.mjs";

// Formatter , canonical .intent formatting (whitespace only)
export { formatSource, isFormatted } from "./format.mjs";

export { resolveObligations, CLAIM_STATUS, claimStatus } from './obligations.mjs';
export { EVIDENCE_LEVELS, EVIDENCE_WORDS, evidenceWord, evidenceMeaning, combineEvidence } from './evidence-words.mjs';
// Read code you don't know: one file, a whole repository, files from disk, and promotion of a recovered decision
// into a contract with edge-case examples.
export { readCode, searchReading, detectLanguage, READ_SCHEMA, READ_LANGUAGES } from "./read.mjs";
export { VISUAL_SCHEMA, THUNDER_VISUAL, visualFor, visualForStep, thunderText } from "./visual.mjs";
export { thunderizeFiles, THUNDER_TEXT_EXT } from "./thunderize.mjs";
export { sameMeaning, renderSame } from "./same.mjs";
export { thunderReview, renderReview, REVIEW_SCHEMA } from "./review.mjs";
export { renderReviewComment, reviewCounts } from "./review-comment.mjs";
// Every step's meaning tree, and code → Thunder → code for steps.
export { EXPR_SCHEMA, parseStatement, renderStatement, sayFull, detailOf, sameExpr } from "./meaning.mjs";
export { stepRoundTrip, runBehavior, ROUND_TRIP_LANGUAGES } from "./round-trip.mjs";
export { readRepo, searchRepo, groupByFile, readableLanguage, readableFile, READ_REPO_SCHEMA, READ_SKIP_DIRS } from "./read-repo.mjs";
export { collectReadableFiles } from "./read-repo-fs.mjs";
export { promoteDecision, PROMOTE_SCHEMA } from "./promote.mjs";
// Thunder write: change a recovered rule and write exactly those characters back, verified by re-reading.
export { WRITE_SCHEMA, writeRule, changedCases, ruleParts, joinRuleParts, COMPARISON_CHOICES } from "./write.mjs";
export { WRITE_STEPS_SCHEMA, WRITE_STEPS_LANGUAGES, EDIT_OPS, thunderWrite, proveChange, describeEdit, unifiedDiff } from "./write-steps.mjs";
export { examplesOf, EXAMPLES_SCHEMA } from "./examples.mjs";
export { templateOf, TEMPLATE_SCHEMA } from "./template.mjs";
export { symbolAt, definitionsAt, referencesAt, renameAt, applyRename } from "./symbols.mjs";
export { coreChanges, affectedBy, CORE_CHANGES_SCHEMA, AFFECTED_SCHEMA } from "./core-changes.mjs";
export { withCoreBehaviour } from "./core-changes.mjs";
export { coreServiceFacts } from "./core-services.mjs";
// The Thunder Software Passport (docs/passport.md): build one from folders (git, runs) and check it on disk.
export { buildPassport, checkPassportOnDisk, accessEvidence } from './passport-fs.mjs';
export { PASSPORT_SCHEMA, assemblePassport, checkPassport, renderPassportSummary, renderPassportMarkdown } from './passport.mjs';
