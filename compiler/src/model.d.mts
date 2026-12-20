// thunder-model-v1: the one meaning every Thunder view is drawn from (see src/model.mjs).
import type { Does } from './visual.mjs';
import type { Expr } from './meaning.mjs';
export const MODEL_SCHEMA: 'thunder-model-v1';
export const THING_LANGUAGES: string[];
/** One line of a Rattle function's contract. `says` is in words when `inWords`; otherwise it is the clause's own code. */
export interface ContractLine { kind: 'mark' | 'requires' | 'ensures' | 'canceled' | 'always' | 'spec' | 'prove' | 'panics_only_if' | 'total_if'; name?: string; about?: 'io'; lead: string; says: string; code: string; inWords: boolean; line: number; }
export interface FlowNode { id: string; kind: 'start' | 'decision' | 'step' | 'loop' | 'stop' | 'end' | 'code'; text: string; line?: number; lane: number; row: number; does: Does; uses?: string; /** Set when `uses` is a member in another file (calls across files). */ usesFile?: string; answer?: boolean; otherwise?: boolean; value?: string; code?: boolean; /** A decision with several cases (see FlowBlock.cases). */ cases?: true; /** On a code branch: the side the code takes when its condition holds. */ whenTrue?: 'yes' | 'no';
  /** A yes/no question as a statement on each side, when it splits cleanly: { yes: "the x header is the KEY setting", no: "… is not …" }. */
  holds?: { yes: string; no: string };
  /** The step's full meaning (thunder-expr-v1). */ expr?: Expr;
  /** What the short words leave out, one level down: "with: order, { validate: false }". Shown in Details and the full Thunder Text. */ detail?: string;
  /** False for a node shown as code ("code, not explained"); true for every node in Thunder's own words. Always set. */ explained: boolean;
  /** When `explained` is false: why, in a few plain words. */ notExplainedWhy?: string }
export interface FlowEdge { from: string; to: string; label?: 'yes' | 'no' | 'each' | 'next' | 'done' | 'error' | 'case' | 'nested'; /** On a 'case' edge: the case it takes ("When it is from 90 to 100", "Otherwise", "None of these"). */ text?: string }
export interface FlowBlock { id: string; yes?: FlowBlock[]; no?: FlowBlock[]; each?: FlowBlock[]; body?: FlowBlock[];
  /** A choice among several cases (switch, when, match, select): one side per case, in order. The decision node has `cases: true`. */
  cases?: { label: string; line?: number; blocks: FlowBlock[] }[];
  /** The body is an inner function (a hook, a callback, go/defer): its own sub-flow; the outer flow continues from this step. */
  nested?: true; handlers?: { id: string; blocks: FlowBlock[] }[]; always?: { id: string; blocks: FlowBlock[] } }
/** nodes/edges: the flow as a graph. blocks: the same nodes as a tree, which views draw from. */
export interface Flow { nodes: FlowNode[]; edges: FlowEdge[]; blocks: FlowBlock[] }
export interface Thing { id: string; kind: 'thing' | 'record' | 'choices' | 'resource'; name: string; label: string; doc?: string; file: string; lines: [number, number];
  knows: { name: string; label: string; kind: string | null; start: string | null; line: number | null; /** Worked out when it runs, is built, or is applied. */ computed?: true; /** A secret: named only, its value never shown. */ secret?: true; setting?: true }[]; choices: string[]; can: string[];
  /** Resources (spec section 12): the type exactly as written ('docker-image', 'azurerm_storage_account'). */ resourceType?: string;
  /** Resources: a stable address that matches the same resource across versions ('image:api/Dockerfile'). */ address?: string;
  /** Resources: looked up, not made by this file (a Terraform data source, a Bicep `existing` resource). */ existing?: true }
/** Who can do what to which resource (spec section 12). `wide` and `why` are the compiler's call. */
export interface Permission { id: string; who: string; can: string; on: string; wide: boolean; why?: string; says?: string; /** The role it gives, when the file names it ('Owner', 'Storage Blob Data Reader', 'roles/editor'). */ role?: string; file: string; line: number }
/** A value the app or infrastructure is given, and where it comes from. Never a secret's value. */
export interface Setting { name: string; source: 'parameter' | 'variable' | 'secret' | 'literal' | 'computed'; secret: boolean; computed?: true; file: string; line: number;
  /** Its default (or value) in words, when the file writes it; never for a secret. */ default?: string; /** Its type as written. */ type?: string; /** The author's description. */ doc?: string;
  /** An output: a value the infrastructure gives back once applied. */ output?: true; /** What an output is worked out from, in words. */ from?: string[]; /** Values a parameter allows. */ allowed?: string[] }
/** What a file says, not advice; a tool decides how serious each one is. */
export interface Fact { id: string; kind: 'write-all-permissions' | 'untrusted-trigger-with-secrets' | 'action-pinned-by-tag' | 'image-not-pinned' | 'runs-as-root' | 'secret-in-plain-env' | 'public-ingress' | 'storage-public' | 'secret-in-plain-config' | 'encryption-off' | 'wide-permission' | 'privileged-container' | 'no-resource-limits'; says: string; file: string; line: number; /** action-pinned-by-tag: an action made by GitHub itself. */ firstParty?: boolean }
export type LinkKind = 'uses' | 'runs-in' | 'reads-from' | 'sends-to';
/**
 * A link between two members, resources, or a member's flow node and another member. 'uses': a call (in the same file,
 * or with `crossFile` through an import, a declared type, or the same package), or a resource that uses another.
 * 'sends-to': an HTTP request to the route that handles its method and path (`method`, `path`, `route`), an event or
 * queue message to its listener (`event`), a task to its worker (`task`), or a resource that sends to another.
 * 'runs-in' and 'reads-from': infrastructure (spec section 12).
 */
export interface Link { from: string; to: string; kind: LinkKind; node?: string; /** The target's file (calls), or the file that states the link (infrastructure). */ file?: string; /** The calling step's line, or the line that states the link. */ line?: number | null; crossFile?: true; method?: string; path?: string; route?: string; event?: string; task?: string }
/** The same as Link (the name the whole-system calls used). */
export type ModelLink = Link;
export interface Member { id: string; kind: 'action' | 'rule' | 'steps' | 'setup' | 'not-read' | 'pipeline' | 'image-build'; /** Pipelines: when it runs, in words. */ when?: string; name: string; label: string; owner?: string; file: string; language: string; lines: [number, number]; doc?: string; route?: string;
  /** JS/TS: what the function is assigned to (`exports.normalizeType`, `View.prototype.lookup`, `res.json`). */ assignedTo?: string;
  /** JS/TS: an anonymous function passed to a call (named `<parent> › callback at line N`); `passedTo` is the call. */ callback?: true; passedTo?: string; contract?: ContractLine[]; youGive: string[]; /** Each input's kind in words, by its label, when the code says it. */ inputKinds?: Record<string, string>; youGetBack?: string; rule?: unknown; question?: string; yesNo?: boolean; flow: Flow;
  /** How sure: steps put into words, of every step Thunder read in this member (absent for rules). */ explainedSteps?: number; totalSteps?: number; /** Set by proof by running (executed.mjs markExecuted) only where a run proved the reading. */ completeness?: { level: 'executed'; reasons: string[] } }
export interface ThunderModel { schema: 'thunder-model-v1'; name: string; files: { path: string; language: string; purpose?: string; category: 'application' | 'infrastructure' | 'delivery'; /** Why this file could not be read. */ skipped?: string }[]; things: Thing[]; members: Member[]; links: Link[]; unknowns: { id?: string; file: string; line: number; why: string }[]; permissions: Permission[]; settings: Setting[]; facts: Fact[]; notLinked?: NotLinked[];
  /** How sure, for the whole app: steps put into words, of every step read. */ explainedSteps: number; totalSteps: number }
/** A call, request, event, or import worth linking that was not linked, and why (dynamic import, computed URL, external package, two routes match, an interface). */
export interface NotLinked { from?: string; node?: string; file: string | null; line: number | null; call?: string; import?: string; why: string; /** For an external package: how many imports of it. */ files?: number }
/** Which areas (folders, two levels deep) call which, from cross-file and service links. */
export interface AreaCalls { from: string; to: string; calls: number; sends: number; examples: { from: string; to: string; says: string }[] }
/** Where a link goes, as views show it. */
export interface LinkFacts { kind?: 'sends-to'; file?: string; crossFile?: true; line?: number; service?: string; route?: string }
/** Files may include go.mod, package.json, and tsconfig/jsconfig.json: they say which imports are this repo's own. */
export function thunderModel(files: { path: string; source: string }[], options?: { name?: string }): ThunderModel;
export function flowOf(steps: unknown[], options?: { start?: string; memberIndex?: Map<string, string>; memberLabel?: Map<string, string> }): Flow;
export function ruleFlow(item: unknown, start: string): Flow;
export function askAsQuestion(step: { says: string; code?: string }, ruleLabel?: string): { text: string; flip: boolean; code?: true; holds?: { yes: string; no: string } };
export function stepDoes(step: unknown): Does;
/** Thunder Text for a Thing or a member. `note` adds words after a flow node (the running system's counts); `full` shows every argument and value after the short words. */
export function modelText(model: ThunderModel, id: string, options?: { note?: (node: FlowNode) => string | null | undefined; full?: boolean }): string;
/** Each node of a flow with the answers that lead to it, from the top (the same paths Details shows). */
export function pathsOf(flow: Flow): { node: FlowNode; when: When[] }[];
/** One answer on the way to a step: the question, and Yes, No, For each, or Otherwise. */
export interface When { question: string; answer: string; /** What is true on this side, as a statement, when the question splits cleanly. */ says?: string }
export type LevelId = 'big-picture' | 'flow' | 'details' | 'text' | 'original';
export interface LevelItem { id: string; label: string; symbol: string; route?: string }
export interface LevelView {
  level: LevelId; name: string; question: string;
  scope: 'app' | 'thing' | 'member'; id: string | null; title: string; symbol: string; file: string | null; lines: [number, number] | null;
  /** Flow and Details without an action or rule: choose one of these. */
  needsFocus?: true; says?: string; choose?: LevelItem[];
  // Big Picture
  purpose?: string; things?: { id: string; label: string; doc?: string; knows: { label: string; start?: string }[]; can: LevelItem[] }[];
  data?: { id: string; label: string; symbol: string; choices?: string[]; knows: string[] }[];
  /** Big Picture: the resources and how they connect; at app scope, the permissions, settings, and facts too. */
  resources?: { id: string; label: string; symbol: 'resource'; resourceType?: string; address?: string; file: string; knows: { label: string; value: string | null; computed?: true; secret?: true; line: number | null }[]; links: { from: string; to: string; kind: LinkKind; line?: number }[] }[];
  permissions?: Permission[]; settings?: Setting[]; facts?: Fact[];
  actions?: LevelItem[]; rules?: LevelItem[]; loose?: LevelItem[]; unknowns?: ThunderModel['unknowns'];
  /** Big Picture, whole app: which areas call which (the app's map), and what could not be linked. */
  calls?: AreaCalls[]; notLinked?: NotLinked[];
  /** Rattle: what the code claims about itself, and that Thunder does not check the proofs. */ contract?: ContractLine[]; contractNote?: string;
  route?: string; doc?: string; owner?: { id: string; label: string }; youGive?: string[]; youGetBack?: string;
  uses?: ({ id: string; label: string } & LinkFacts)[]; usedBy?: ({ id: string; label: string } & LinkFacts)[];
  // Flow
  flow?: Flow;
  // Details
  steps?: { id: string; text: string; does: Does; mark: string; line: number | null; depth: number; via?: string; notExplained?: true;
    /** The step's full meaning tree. */ expr?: Expr;
    /** What the short words leave out ("with: order, { validate: false }"), and the whole sentence ("Calls save — with: …"). */ detail?: string; full?: string }[];
  notExplained?: number; tryable?: boolean; rule?: unknown; source?: string;
  /** Details: what goes in, and the lines where each fact is used. */
  inputs?: { label: string; lines: number[]; /** Its kind in words when the code says it: "a number", "a PingResource". */ kind?: string }[];
  /** Details: the data it changes, what it saves or sends, and the answers that lead there. */
  changes?: { text: string; line: number | null; does: Does; when: When[] }[];
  /** Details: every way it can stop, with the error, the message people see, and the answers that lead there. */
  stops?: { error: string; message?: string; line: number | null; when: When[] }[];
  /** Details: what it gives back, and when. */
  givesBack?: { text: string; line: number | null; when: When[] }[];
  /** Details: each action or rule it relies on, summarized. */
  reliesOn?: ({ id: string; label: string; symbol: string; says: string } & LinkFacts)[];
  /** Details, for a rule: its answers in words, in order (the last may be "otherwise"). */
  answers?: { answer: string; when: string }[];
  /** Details, for a rule with one whole-number fact: its exact limits, found by running it. from/to null = "or less"/"or more". */
  limits?: { fact: string; ranges: { from: number | null; to: number | null; answer: string }[] };
  /** The ranges of limits in words that hold for every number ("7 or less", "more than 7"), in the same order. */
  limitWords?: string[];
  /** Details: questions the code can't answer (what a number means, why the rule exists). */
  openQuestions?: string[];
  // Text
  text?: string;
  // Original
  language?: string | null;
}
/** What one reading level (LEVELS) shows for the whole model, a Thing, or one action or rule. */
export function readLevel(model: ThunderModel, level: LevelId, focus?: string, options?: { full?: boolean }): LevelView;
