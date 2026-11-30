// @skillstech/thunderlang/core , the BROWSER-SAFE barrel. Every symbol here is pure ESM with
// ZERO Node.js dependencies (no fs/path/url), so it bundles cleanly into a browser app
// (SkillsTech Studio's Vite build, Repo Mastery's projections). It is a strict superset of
// the original AI-core helpers, so existing `@skillstech/thunderlang/core` imports keep
// working, plus the canonical schema/classification helpers and the pure Intent Runtime.

// AI-implementation helpers (unchanged , keeps existing /core consumers working).
export * from './ai-core.mjs';
export { compileHumanContract, previewHumanContract, renderHumanContract, renderExampleTable } from './human-contract.mjs';
export { ANCHOR_SCHEMA, spanRange, spanText, replaceSpan, editStep, anchorReport } from './anchor.mjs';
export { WRITE_SCHEMA, writeRule, changedCases, ruleParts, joinRuleParts, COMPARISON_CHOICES } from './write.mjs';
export { STEPS_SCHEMA, classifyStatement } from './steps.mjs';
export { WRITE_STEPS_SCHEMA, WRITE_STEPS_LANGUAGES, EDIT_OPS, thunderWrite, proveChange, describeEdit, unifiedDiff } from './write-steps.mjs';
export { WRITE_ACROSS_SCHEMA, findSameRule, writeRuleAcross, writeAcrossEvidence } from './write-across.mjs';
// The meaning model under every step (thunder-expr-v1): parse, write back, and say every detail. Browser-safe.
export { EXPR_SCHEMA, RENDER_LANGUAGES, parseExpr, parseStatement, renderExpr, renderStatement, sayFull, detailParts, detailOf, exprCounts, normalizeExpr, sameExpr, wordsAgree } from './meaning.mjs';
export { VISUAL_SCHEMA, THUNDER_VISUAL, LEVELS, PLACES, visualFor, visualForStep, thunderText, thunderTokens } from './visual.mjs';
export { MODEL_SCHEMA, THING_LANGUAGES, thunderModel, modelText, readLevel, flowOf, ruleFlow, askAsQuestion, stepDoes, pathsOf } from './model.mjs';
export { readScreens, screenText } from './screens.mjs';
export { ACCESS_SCHEMA, accessFlow, accessText, ownershipWords } from './flow/access.mjs';
// The running system (browser-safe): runs, stack traces, logs, and spans placed on Thunder's flows.
export { RUNNING_SCHEMA, runtimeOverlay, runtimeText, explainError, parseStack, parseStacks, fromTrace, fromStack, fromLogs, fromOtlp, nodeNote } from './running.mjs';
export { linkSystem, callsSummary, areaOf } from './system.mjs';
export { THUNDERIZE_SCHEMA, THUNDER_TEXT_EXT, thunderizeFile, thunderizeFiles } from './thunderize.mjs';
export { SAME_SCHEMA, sameMeaning, compareRules, comparePlainRules, renderSame } from './same.mjs';
// Review in Thunder: what a change did to the meaning of the code, in plain sentences (pure; the CLI does the git work).
export { REVIEW_SCHEMA, REVIEW_MARKER, thunderReview, renderReview } from './review.mjs';
export { renderReviewComment, reviewCounts, GITHUB_COMMENT_LIMIT } from './review-comment.mjs';
export { plainFromReading, conditionText } from './plain-contract.mjs';
// Editor help (browser-safe): completions, hover, autocorrect, quick fixes, and the semantic type vocabulary.
export { getCompletions, getHover, autocorrectSource, getCodeActions, SEMANTIC_TYPES } from './intellisense.mjs';
export { PLAIN_SCHEMA, parsePlainContract, renderPlainContract, plainToThunder, compilePlainContract, previewPlainContract, explainPlain } from './plain-contract.mjs';

// Classification model (observed/inferred/proposed/... + isFactual). Node-free.
export { CLASSIFICATIONS, CONFIDENCE, UNSETTLED, classify, isFactual, BLOCKABLE_PHASES } from './classification.mjs';

// Canonical Intent Graph schema constants + JSON Schema + diagnostic catalog. Node-free.
export {
  SCHEMA_VERSION, NODE_TYPES, RELATIONSHIP_TYPES, NODE_STATUSES,
  intentGraphJsonSchema, DIAGNOSTIC_RULES, CORE_DIAGNOSTICS, ALL_DIAGNOSTICS,
  RULE_PHASES, RULE_OWNERS, RULE_NAMESPACES, VERIFICATION_RULES, ruleNamespace,
} from './intent-schema.mjs';

// Canonical proof envelope schema (intent-proof-v1) , browser-safe so a signing service or
// a cert renderer can validate the shared proof shape without a Node build.
export {
  PROOF_SCHEMA, CLAIM_STATUSES, PROOF_STATUSES, intentProofJsonSchema, validateProof,
} from './proof-schema.mjs';

// Human <-> Structured <-> ThunderLang sync (browser-safe) , Studio's proposeIntent/parseToStructured.
export { parseToStructured, proposeIntent, SYNC_SCHEMA } from './sync.mjs';
// Structural source editing (browser-safe) , comment-preserving field edits for Studio.
export { applyEdits, PATCH_SCHEMA } from './patch.mjs';

// Intent IR (intent-ir-v1) , the shared ecosystem semantic representation (browser-safe).
export {
  IR_SCHEMA, IR_EMBEDS, IR_NODE_TYPES, IR_RELATIONSHIP_TYPES, PROVENANCE, FACTUAL_PROVENANCE, isFactualProvenance, REVIEW_STATUS, APPROVAL_STATUS,
  IR_CONFIDENCE, IR_CONFIDENCE_MEANING, confidenceFromClassification, SENSITIVITY, RETENTION,
  NODE_FIELDS, validateIR, graphToIR,
} from './intent-ir.mjs';

// The Intent Runtime , executable intent (evaluate decisions, simulate lifecycles). Pure.
export { evaluateDecision, simulateLifecycle, checkDecisionCases, RUNTIME_SCHEMA } from './runtime.mjs';
// Runtime enforcement (browser-safe) , a guard that blocks forbidden actions + redacts secrets.
export { buildGuard, compileGuard, guardSummary, GUARD_SCHEMA } from './guard.mjs';
// Prompt -> intent (browser-safe) , scaffold a rigorous draft + gap checklist from a brief.
export { draftIntent, DRAFT_SCHEMA } from './draft.mjs';
export { compileExpr, evalExpr, ExprError } from './expr.mjs';

// Style intent , canonical token address space + accessibility vocabulary (browser-safe).
// Studio and renderers bind to these instead of forking their own design-token trees.
export {
  analyzeStyle, styleDiagnostics, toDesignTokens, toCss, STYLE_SCHEMA, DESIGN_TOKENS_SCHEMA,
  TOKEN_PATHS, BRAND_PATHS, STYLE_ADDRESS_SPACE, ACCESSIBILITY_TARGETS, MODE_VALUES,
  ACCESSIBILITY_CLASSIFICATION,
} from './style.mjs';

// ── The compiler proper (now universal: the pure SHA-256 removed the last node:crypto dep) ──
// One source of truth for parsing, graph-building, analysis, and navigation, so OpenThunder
// (Node), the CLI (Node), SkillsTech Studio (browser), Repo Mastery (web), and SkillsTech
// Mobile (React Native) all run the SAME code, never a fork.

// The canonical SHA-256 the ecosystem keys on (intentProofHash, join keys). Node-free.
export { sha256, sha256hex } from './hash.mjs';
// Parser: `.intent` source -> Intent AST (+ slug for stable ids, KNOWN_LENSES).
export { parseIntent, slug, KNOWN_LENSES } from './parse.mjs';
// IntentLift: code -> inferred candidate intent (in-process, keyless; OT seeds + orchestrates this).
export { liftSource, liftAll, liftRepo, languageForFile, inferIntent, renderLiftedIntent, SUPPORTED_LANGUAGES, SEED_SCHEMA, normalizeSeeds } from './lift.mjs';
// Intent Graph builder (intent-graph-v1): AST -> canonical graph.
export { buildIntentGraph, INTENT_GRAPH_SCHEMA } from './intent-graph.mjs';
// In-memory compile: AST/source -> every artifact (docs, graphs, plan, proof), no filesystem.
export { compileSource, renderMarkdown, renderLensDoc, renderMermaid, renderTestplan } from './compile.mjs';
// Semantic diagnostics (the Fable/scan spine input) , now Node-free.
export { semanticDiagnostics, buildContractGraph, buildArchitectureGraph, buildImplementationPlan, buildProof } from './emit.mjs';
// Intent Scanner + Fable: project -> Intent IR + explainable findings + risk themes.
export { scanIntent, scanProject, SCAN_SCHEMA } from './scan.mjs';
export { toFinding, fableRuleFor, universalPack, RISK_CATEGORIES, FABLE_SCHEMA } from './fable.mjs';
// Focused scan queries (risks/gaps/unverified/coverage/unknowns/contradictions).
export { VIEW_SCHEMA, VIEWS, coverageView, unverifiedView, gapsView, risksView, unknownsView, contradictionsView } from './scan-queries.mjs';
// Intent Atlas (whole-system map) + navigation primitives.
export { buildAtlas, atlasNode, expandNode, searchAtlas, ATLAS_SCHEMA } from './intent-atlas.mjs';
export { buildReviewAtlas, renderReviewBrief, reviewAtlasExitCode, REVIEW_ATLAS_SCHEMA } from './review-atlas.mjs';
// Intent Lens: Intent Scope + Focus Graph + Intent Brief (a focused subgraph of the Atlas).
export { FOCUS_SCHEMA, SCOPE_TYPES, FOCUS_REASONS, makeScope, buildFocusGraph, intentBrief } from './focus.mjs';
// Comprehension Contract: the C0..C7 understanding level (browser-safe; every product reads it).
export { COMPREHENSION_SCHEMA, LEVELS as COMPREHENSION_LEVELS, comprehensionLevel, comprehensionReport } from './comprehension.mjs';
// Code generation: deterministic scaffolds from intent (browser-safe, so the playground renders it).
export { CODEGEN_SCHEMA, GENERATORS, toTypeScript, toCSharp, toJava, toPython, generateWithDiagnostics } from './codegen.mjs';
export { GEN_UNTRANSLATED, ERROR_KINDS, isCaseResult, untranslatedMessage } from './target-result.mjs';
export { parseMoney, formatMoney, roundHalfUp, minorUnitsFor, moneyTypeMinorUnits, MoneyError, MONEY_DEFAULT_MINOR_UNITS } from './money.mjs';
// Change Lens: what a branch/PR changed by meaning (pure; the CLI supplies the git-diffed graphs).
export { CHANGES_SCHEMA, changeReport } from './changes.mjs';
export { subjectName, intentRefId, skillRefId } from './parse.mjs';
// 12-Factor Agents conformance lens (twelve-factor-v1): score an intent against the 13 principles.
export { TWELVE_FACTOR_SCHEMA, twelveFactorReport, twelveFactorSummary } from './twelve-factor.mjs';
// Semantic diff + 3-way merge (Change Lens: diff by meaning).
export { diffGraphs, mergeGraphs } from './semantic-diff.mjs';
// Graph -> source (native round-trip) so a browser editor can regenerate .intent.
export { graphToSource, GRAPH_SOURCE_SCHEMA } from './graph-source.mjs';

export { resolveObligations } from './obligations.mjs';
export { runTests, TEST_SCHEMA } from './testing.mjs';
// Decisions -> readable typed source in six languages (browser-safe; same translators as the targets).
export { translateDecisions, translateDecisionsWithDiagnostics, TRANSLATE_LANGUAGES } from './translate.mjs';
// Read code you don't know: decisions recovered from six languages as ThunderLang + plain English.
export { readCode, searchReading, detectLanguage, READ_SCHEMA, READ_LANGUAGES, INFRA_LANGUAGES, completenessOf, displayLabel } from './read.mjs';
// Read a whole repository (pure: the caller passes file contents) and turn a recovered decision into a contract.
export { readRepo, searchRepo, groupByFile, readableLanguage, readableFile, readFiles, readingOf, READ_REPO_SCHEMA, READ_SKIP_DIRS } from './read-repo.mjs';
export { promoteDecision, PROMOTE_SCHEMA } from './promote.mjs';


// Everything OpenThunder's Read in Thunder and Thunder Live use, so no app needs paths into this package's files.
export { COLORS, SYMBOLS, DOES, FORMS, ZOOM, LINES, STEP_MARKS, ELEMENTS, LANGUAGES as VISUAL_LANGUAGES, BEGINNER } from './visual.mjs';
export { withArticle } from './model.mjs';
export { terminatorEffect, toThunderCondition, toThunderOutcome, sayCondition } from './read.mjs';
export { recoverModel } from './promote.mjs';
export { stepShape } from './write-steps.mjs';
// The Thunder Software Passport, pure half (assemble, check, render). buildPassport (folders, git, runs) is in the root entry.
export { PASSPORT_SCHEMA, ALWAYS_NOT_VERIFIED, assemblePassport, summarize, checkPassport, renderPassportSummary, renderPassportMarkdown } from './passport.mjs';
export { formatValue } from './plain-contract.mjs';
// What a reading shows and in what order (the drawing kit, @skillstech/thunderlang/react, draws from it).
export { READING_LAYOUT_SCHEMA, READING_LABELS, readingLayout, thingCard, dataCard, ioBoxes, detailsLayout, flowEdgeLabel, memberSymbolId } from './reading-layout.mjs';
