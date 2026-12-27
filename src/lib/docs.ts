import fs from "fs";
import path from "path";
import { marked, Marked } from "marked";
import { thunderCodeRenderer } from "./thunder-tokens";
import { terminalCodeRenderer } from "./terminal-tokens";
import { docCodeRenderer, docCodespanRenderer, slugger } from "./doc-code";
import { docHref } from "./doc-links.mjs";
import { READ_COUNT_WORD } from "./read-languages.mjs";

/**
 * Reads the language docs (docs/*.md) and examples (examples/*.thunder) from the
 * repo at build time and exposes them for static site routes. These are
 * first-party, trusted files, so rendered Markdown HTML is safe to inject.
 */

const DOCS_DIR = path.join(process.cwd(), "docs");
const EXAMPLES_DIR = path.join(process.cwd(), "examples");

// Curated reading order + friendly labels for the docs index.
const DOC_ORDER = [
  "learn",
  "learn-01-first-program",
  "learn-02-names",
  "learn-03-questions",
  "learn-04-lists",
  "learn-05-repeating",
  "learn-06-functions",
  "learn-07-nothing",
  "learn-08-records",
  "learn-09-maps",
  "learn-10-sharing",
  "learn-11-tests",
  "learn-12-problems",
  "learn-13-other-languages",
  "learn-14-project",
  "first-program",
  "manifesto",
  "language",
  "intent-oriented-programming",
  "language-principles",
  "getting-started",
  "core",
  "screens",
  "core-read-write",
  "thunder-vocabulary",
  "thunder-repo-results",
  "language-audit",
  "last-language",
  "user-testing",
  "accuracy",
  "converting-code",
  "lossless-anchoring",
  "thunder-write",
  "human-quickstart",
  "human-comprehension",
  "using-with-openthunder",
  "adopting-thunderlang",
  "case-study-feature-flags",
  "verifying-ai-changes",
  "evidence-words",
  "what-thunder-checks",
  "claims",
  "try-thunder",
  "coverage-matrix",
  "pilot-a-rule",
  "move-a-rule",
  "workers",
  "ir",
  "experiments",
  "meaning",
  "spec-2",
  "mcp",
  "reading-code",
  "access-flow",
  "reading-kit",
  "review-in-thunder",
  "trace",
  "passport",
  "why",
  "security",
  "shell-effects",
  "github-action",
  "runtime-enforcement",
  "intent-scanner",
  "syntax-overview",
  "spec",
  "spec-v0-2",
  "tutorial",
  "ai-age-best-practices",
  "mission-atlas",
  "atlas-review",
  "large-changes",
  "mission-chains",
  "build-session-digest",
  "semantic-diff",
  "proof-matrix",
  "risk-radar",
  "mvp-readiness",
  "ai-generated-missions",
  "ai-implementations",
  "ai-assist",
  "twelve-factor-agents",
  "intent-graph",
  "schema-stability",
  "intent-runtime",
  "intent-tests",
  "testing-and-verification",
  "outcome-contracts",
  "style-intent",
  "governance",
  "data-privacy",
  "export-adapters",
  "import-adapters",
  "graph-to-source",
  "schema-migrations",
  "editor-support",
  "structured-editing",
  "diagnostics",
  "language-support-matrix",
  "language-versions",
  "release-story-tutorial",
  "compiler-contract",
  "single-compiler",
  "certification",
];

const DOC_LABELS: Record<string, string> = {
  learn: "Learn Thunder: a tutorial from your first line to a small project",
  "learn-01-first-program": "Learn Thunder 1. Your first program",
  "learn-02-names": "Learn Thunder 2. Names and values",
  "learn-03-questions": "Learn Thunder 3. Asking questions",
  "learn-04-lists": "Learn Thunder 4. Lists",
  "learn-05-repeating": "Learn Thunder 5. Repeating",
  "learn-06-functions": "Learn Thunder 6. Your own steps",
  "learn-07-nothing": "Learn Thunder 7. Nothing",
  "learn-08-records": "Learn Thunder 8. Records",
  "learn-09-maps": "Learn Thunder 9. Maps",
  "learn-10-sharing": "Learn Thunder 10. Sharing and copying",
  "learn-11-tests": "Learn Thunder 11. Tests",
  "learn-12-problems": "Learn Thunder 12. When things go wrong",
  "learn-13-other-languages": "Learn Thunder 13. Thunder and other languages",
  "learn-14-project": "Learn Thunder 14. A small project",
  "first-program": "Your first program: colors, errors, and next steps",
  manifesto: "Manifesto",
  "intent-oriented-programming": "Intent-oriented programming",
  "language-principles": "Language principles",
  "getting-started": "Getting started with mission contracts",
  "thunder-vocabulary": "Thunder, ThunderLang, and Thundered code",
  "thunder-repo-results": "Thundering real repositories: results",
  "language-audit": "Language audit: reading real open-source code in every language",
  "last-language": "The last language people read: what Thunder still needs",
  "user-testing": "Testing Thunder with people who did not build it",
  "accuracy": "How accurate is Thunder? Measured on real code",
  "converting-code": "Converting code between languages, with proof",
  "lossless-anchoring": "Lossless anchoring: write a step back to its exact code",
  "thunder-write": "Thunder write: change a rule, and only its code changes",
  "human-quickstart": "Try the simpler language",
  "human-comprehension": "Human comprehension: design and limits",
  "using-with-openthunder": "Use with OpenThunder",
  "adopting-thunderlang": "Adopting on an existing codebase",
  "case-study-feature-flags": "Case study: a feature-flag gate",
  "verifying-ai-changes": "Verifying AI code changes",
  "mcp": "ThunderLang for AI agents (MCP)",
  "reading-code": "Read any code in Thunder",
  "passport": "The Software Passport: evidence for a change, and when it goes stale",
  "access-flow": "Access flow: who may see the record?",
  "reading-kit": "The drawing kit: one reading, drawn the same everywhere",
  "trace": "Thunder Trace: how your repositories depend on each other",
  "why": "Thunder Why: what an AI agent did, in plain words",
  "security": "Find the cryptography in your code: what is weak, and what to move before quantum computers",
  "shell-effects": "See what a shell script changes before you run it",
  "core": "Program reference (Thunder Core)",
  "language": "The Thunder language: one map",
  "screens": "Design note: Thunder screens",
  "core-read-write": "Reading and writing: how close the reader is to Core",
  "review-in-thunder": "Review in Thunder",
  "evidence-words": "Evidence words: how strongly something is checked",
  "what-thunder-checks": "What Thunder checks, and what it doesn't",
  "try-thunder": "Try Thunder on your own work",
  "coverage-matrix": "What runs, is checked, and is proved",
  "pilot-a-rule": "Pilot one rule in a service you already have",
  "move-a-rule": "Move a rule into Thunder, and back out",
  "workers": "Several workers, one queue: every order they can work in",
  "ir": "Thunder IR: a program as small steps",
  "experiments": "Experiments: WebAssembly and machine code",
  "claims": "Claims: what must always be true of a rule",
  "meaning": "What Thunder means: the rules, and the tests that check them",
  "spec-2": "The Thunder 2.0 language specification",
  "github-action": "Thunder review on every pull request",
  "runtime-enforcement": "Runtime enforcement",
  "intent-scanner": "Intent Scanner and Fable",
  "syntax-overview": "Syntax overview",
  spec: "Visual reading specification (V1)",
  "spec-v0-2": "Mission specification draft v0.2 (legacy)",
  tutorial: "Mission contract tutorial",
  "ai-age-best-practices": "AI-age best practices",
  "mission-atlas": "Mission Atlas",
  "atlas-review": "Atlas review for AI changes",
  "large-changes": "Working with large changes",
  "mission-chains": "Mission chains",
  "build-session-digest": "Build Session Digest",
  "semantic-diff": "Semantic Diff",
  "proof-matrix": "Proof Matrix",
  "risk-radar": "Risk Radar",
  "mvp-readiness": "MVP Readiness",
  "ai-generated-missions": "AI-generated missions",
  "ai-implementations": "AI implementations",
  "ai-assist": "Optional AI assist",
  "intent-graph": "Intent for every role",
  "schema-stability": "Schema stability policy",
  "intent-runtime": "The Intent Runtime: executable intent",
  "intent-tests": "Tests as a first-class construct",
  "outcome-contracts": "Outcome contracts",
  "style-intent": "Style intent",
  governance: "Governance and waivers",
  "data-privacy": "Data purpose and privacy",
  "export-adapters": "Export adapters (DMN, BPMN, model checking)",
  "import-adapters": "Import adapters (round-trip from DMN, BPMN)",
  "graph-to-source": "Graph to source (native round-trip)",
  "schema-migrations": "Schema migrations",
  "editor-support": "Editor support (Language Server)",
  "structured-editing": "Structured editing and sync",
  "diagnostics": "Diagnostics catalog",
  "language-support-matrix": "Language support matrix",
  "language-versions": "Every version of every language",
  "release-story-tutorial": "Tutorial: 200 missions to a release",
  "compiler-contract": "Compiler contract",
  "single-compiler": "One compiler, five consumers",
  certification: "Certification track",
};

const DOC_BLURBS: Record<string, string> = {
  learn: "Fourteen short chapters for new programmers and people new to Thunder. Every example is tested.",
  "learn-01-first-program": "say, text, exact numbers, and comments.",
  "learn-02-names": "Keep a value under a name, and change it with becomes.",
  "learn-03-questions": "When, Otherwise, and comparisons such as is above.",
  "learn-04-lists": "Many values in order, counted from 1.",
  "learn-05-repeating": "For each, Repeat, While, and tracing a loop.",
  "learn-06-functions": "Functions with To, Give, and Stop with.",
  "learn-07-nothing": "A value that is not there, and how to ask with exists.",
  "learn-08-records": "Things with named fields, and chains of them.",
  "learn-09-maps": "Look values up by key, and count with a map.",
  "learn-10-sharing": "When two names hold one list, and how to copy.",
  "learn-11-tests": "Write down what a function should give, and test the edges.",
  "learn-12-problems": "Read Thunder's messages and find the cause.",
  "learn-13-other-languages": "Run as Python, Go, and more; read other code as Thunder.",
  "learn-14-project": "Build a grade report, then check your mastery.",
  "first-program": "A small program, what the colors mean, and how to recover from an error.",
  manifesto: "Why Thunder exists: the human programming language for the AI era, and what works today.",
  "intent-oriented-programming": "The paradigm above OOP and FP: build around meaning, prove the code still honors it.",
  "language-principles": "The ten design rules the language holds itself to.",
  "getting-started": "Ten minutes from install to running, testing, and gating intent.",
  "adopting-thunderlang": "Bring intent to a codebase you already have: lift, review, check, gate, and keep in sync.",
  "case-study-feature-flags": "A worked adoption: lift a feature-flag evaluator, prove four languages agree, and gate a bad AI change.",
  "verifying-ai-changes": "Gate an AI-proposed code change against the intent it must uphold, deterministically.",
  "mcp": "Connect Claude Code, Codex, ChatGPT, or Cursor, and give your agent the rules for when to call each tool.",
  "passport": "An evidence record for a feature or a change: behavior, links, effects, each claim with its basis and limits, and what turns stale.",
  "trace": "Which repositories call which, and what a change can affect in the others, each answer cited to a file and line.",
  "why": "Read an AI agent's run record and see what it was asked, what it changed, and why it stopped, in plain words.",
  "security": "thunder security crypto lists every place your code uses cryptography, says what is weak today and what a future quantum computer could break, and exports SARIF and a CycloneDX CBOM. Offline, no AI.",
  "shell-effects": "thunder security shell reads a Bash or shell script without running it and lists what it deletes, writes, downloads, and changes, what to check first, and what it does not understand. Offline, no AI.",
  "core": "Values, decisions, functions, tests, and the features supported by each compilation target.",
  "language": "Thunder Text, Thunder Core, and missions: how the three fit together and how a .thunder file's kind is decided.",
  "screens": "Why screens have their shape, how React and the Thunder engine stay the same, and what is not built yet.",
  "core-read-write": "How much of what the reader prints already compiles as Thunder Core, and the list of what is left.",
  "reading-kit": "@skillstech/thunderlang/react: Thing and Data cards and the Big Picture, from one layout, styled with CSS variables.",
  "access-flow": "Does every path that sends back a record chosen by the request limit it to the caller? Three honest verdicts, each step linked to its line.",
  "reading-code": "See what code in TypeScript, Python, Go, Rust, C#, or Java decides, in plain English and in a language you know.",
  "spec-2": "The grammar, meaning, diagnostic codes, and compatibility promise for Thunder language 2 programs.",
  "meaning": "Decimals, division, rounding, text, nothing, changing values, errors, large numbers, and effects: the same on every target, each rule tied to its tests.",
  "what-thunder-checks": "Each safety check in Thunder: what it does, how far it goes, and the test that shows it.",
  "try-thunder": "Two demos you can run, the limits that matter today, a pilot checklist, and how to report a bug.",
  "coverage-matrix": "For 16 language features, on the engine and six languages: what runs, what is checked, and what is proved, generated from the compiler.",
  "pilot-a-rule": "One function, one claims file, and a report on each pull request. Nothing blocks until you decide it should.",
  "move-a-rule": "The old code answers until you say otherwise, both are compared, and going back is one setting.",
  "workers": "Find the order of events that pays someone twice: every order is tried, within limits you can see.",
  "ir": "The small steps between a Thunder program and the code it becomes. For checking Thunder itself; you never need it to write a program.",
  "experiments": "Small decisions written directly as WebAssembly and machine code. An experiment: not for real use.",
  "claims": "Say what must always be true of a rule, prove it for every input with Z3, and block a change that breaks it.",
  "evidence-words": "Proven, Tested, Partially checked, Unverified, Violated: what each means, and where Thunder uses it.",
  "review-in-thunder": "See what a pull request changed in meaning, in plain sentences, and keep it as one pull request comment.",
  "github-action": "Add one step to a workflow and every pull request gets one comment that says what the change does. Runs in your CI, no AI.",
  "runtime-enforcement": "Compile intent into a guard that blocks forbidden actions and redacts secrets at runtime.",
  "intent-scanner": "Scan a project into Intent IR and explainable Fable findings grouped by risk.",
  "syntax-overview": "The keywords, three layers, types, and blocks.",
  spec: `Thunder V1: human-native programming, every element as a picture and as Thunder Text, in ${READ_COUNT_WORD} languages.`,
  "spec-v0-2": "The earlier intent-oriented mission language (missions, profiles, outcome contracts). Replaced by Thunder V1.",
  tutorial: "Write your first mission, step by step.",
  "ai-age-best-practices": "Ten practices for building software with AI in the loop.",
  "mission-atlas": "A semantic map of many missions, from product to proof.",
  "atlas-review": "Run contract cases, rank evidence gaps, export agent briefs, and compare OpenThunder snapshots.",
  "large-changes": "The hub for navigating many missions. Links every scaling concept.",
  "mission-chains": "Connected missions that form one end-to-end flow.",
  "build-session-digest": "What changed this session, expressed in intent.",
  "semantic-diff": "A diff by meaning, plus a deterministic three-way semantic merge.",
  "proof-matrix": "Verification status across many missions, at a glance.",
  "risk-radar": "Which missions to review first, ranked by risk.",
  "mvp-readiness": "demo_safe to production_ready: can this ship, and what blocks it.",
  "ai-generated-missions": "Keeping dozens of agent-authored missions reviewable.",
  "ai-implementations": "Intentionally deferred, verifiable AI implementations (intent-ai-v1).",
  "ai-assist": "Where optional, gated AI helps, and where the compiler already does the work.",
  "intent-graph": "One intent for Product, UX, and engineering (intent-graph-v1).",
  "schema-stability": "The committed stability contract for intent-graph-v1: what is guaranteed, how it versions, how consumers depend on it.",
  "intent-runtime": "Run decisions and simulate lifecycles deterministically, with no AI and no generated code.",
  "intent-tests": "Declare cases and scenarios inside a .thunder file and run them with thunder test.",
  "outcome-contracts": "Bind an outcome to a target and check whether the result met the commitment.",
  "style-intent": "Declare brand and visual language against a canonical, lockable token space.",
  governance: "Governed exceptions: waive a blocker on the record, with an owner and an expiry.",
  "data-privacy": "Purpose, retention, and lawful basis for sensitive data, enforced by the compiler.",
  "export-adapters": "Render decisions and lifecycles to DMN, BPMN, and NuSMV for existing tooling.",
  "import-adapters": "Lift existing DMN tables and BPMN processes back into runnable intent, round-trip.",
  "graph-to-source": "Regenerate editable .thunder source from an Intent Graph, closing the native round-trip.",
  "schema-migrations": "Upgrade persisted graphs across schema versions, deterministically.",
  "editor-support": "A Language Server so any editor gets diagnostics, completion, and hover.",
  "structured-editing": "Edit intent as structured fields and sync back to source, comments intact.",
  "diagnostics": "Every canonical diagnostic code, its severity, and what it blocks.",
  "language-versions": "How Thunder reads every version of a language, and which versions what it writes runs on.",
  "language-support-matrix": "Which languages lift, gen, and execute live, on one page.",
  "release-story-tutorial": "From 200 missions to one Release Story, step by step.",
  "compiler-contract": "The deterministic pipeline from source to proof.",
  "single-compiler": "The universal /core surface OpenThunder, Repo Mastery, Studio, Mobile, and the CLI all share.",
  certification: "The Intent-Oriented Programming Associate credential, and how intent backs it.",
};

marked.setOptions({ gfm: true });
marked.use({ renderer: { code: (block) => thunderCodeRenderer(block) || terminalCodeRenderer(block) } });

export type DocMeta = { slug: string; label: string; blurb: string };

export function getDocSlugs(): string[] {
  const present = fs
    .readdirSync(DOCS_DIR)
    .filter((f) => f.endsWith(".md"))
    .map((f) => f.replace(/\.md$/, ""));
  // Curated order first, then any extras alphabetically.
  const ordered = DOC_ORDER.filter((s) => present.includes(s));
  const extras = present.filter((s) => !DOC_ORDER.includes(s)).sort();
  return [...ordered, ...extras];
}

export function getDocList(): DocMeta[] {
  return getDocSlugs().map((slug) => ({
    slug,
    label: DOC_LABELS[slug] ?? slug,
    blurb: DOC_BLURBS[slug] ?? "",
  }));
}

// Docs grouped into task-oriented sections (the review's information architecture), so a
// first-time visitor knows where to start instead of facing one long list.
const DOC_CATEGORIES: { title: string; blurb: string; slugs: string[] }[] = [
  {
    title: "Start here",
    blurb: "The mental model and your first ten minutes.",
    slugs: ["learn", "manifesto", "intent-oriented-programming", "getting-started", "tutorial", "adopting-thunderlang", "case-study-feature-flags", "verifying-ai-changes", "mcp"],
  },
  {
    title: "Learn Thunder",
    blurb: "A tutorial in fourteen chapters, from the first line to a small project.",
    slugs: ["learn-01-first-program", "learn-02-names", "learn-03-questions", "learn-04-lists", "learn-05-repeating", "learn-06-functions", "learn-07-nothing", "learn-08-records", "learn-09-maps", "learn-10-sharing", "learn-11-tests", "learn-12-problems", "learn-13-other-languages", "learn-14-project"],
  },
  {
    title: "Write and run programs",
    blurb: "Executable programs, their screens, and target support.",
    slugs: ["first-program", "core", "screens", "core-read-write"],
  },
  {
    title: "Understand the language",
    blurb: "The syntax and the constructs you write.",
    slugs: ["language", "meaning", "syntax-overview", "language-principles", "intent-runtime", "intent-tests", "outcome-contracts", "data-privacy", "style-intent", "governance"],
  },
  {
    title: "Understand software",
    blurb: "Scan, map, and reason about existing and AI-written code.",
    slugs: ["reading-code", "access-flow", "security", "shell-effects", "review-in-thunder", "github-action", "intent-scanner", "ai-assist", "semantic-diff", "risk-radar", "mission-atlas", "atlas-review", "mission-chains", "ai-generated-missions"],
  },
  {
    title: "Build and verify",
    blurb: "From source to proof, editor, and adapters.",
    slugs: ["what-thunder-checks", "evidence-words", "claims", "try-thunder", "coverage-matrix", "pilot-a-rule", "move-a-rule", "workers", "runtime-enforcement", "compiler-contract", "proof-matrix", "editor-support", "reading-kit", "structured-editing", "graph-to-source", "export-adapters", "import-adapters", "schema-migrations"],
  },
  {
    title: "Scale across a system",
    blurb: "Navigate many missions and large changes.",
    slugs: ["trace", "passport", "why", "large-changes", "build-session-digest", "mvp-readiness", "release-story-tutorial"],
  },
  {
    title: "Reference",
    blurb: "The exhaustive specification and catalogs.",
    slugs: ["spec-2", "spec", "spec-v0-2", "diagnostics", "language-support-matrix", "language-versions", "intent-graph", "schema-stability", "single-compiler", "ir", "experiments", "ai-age-best-practices"],
  },
  {
    title: "Ecosystem",
    blurb: "How ThunderLang fits the wider SkillsTech ecosystem.",
    slugs: ["certification"],
  },
  {
    title: "Experimental and forward-looking",
    blurb: "Designed and in progress. Read as direction, not a contract.",
    slugs: ["ai-implementations"],
  },
];

export type DocCategory = { title: string; blurb: string; docs: DocMeta[] };

/** The docs grouped into sections; any doc not placed in a category lands in "More guides". */
export function getDocCategories(): DocCategory[] {
  const all = getDocList();
  const bySlug = new Map(all.map((d) => [d.slug, d]));
  const placed = new Set<string>();
  const cats: DocCategory[] = DOC_CATEGORIES.map((c) => ({
    title: c.title,
    blurb: c.blurb,
    docs: c.slugs.map((s) => bySlug.get(s)).filter((d): d is DocMeta => Boolean(d)),
  }));
  for (const c of DOC_CATEGORIES) for (const s of c.slugs) placed.add(s);
  const extras = all.filter((d) => !placed.has(d.slug));
  if (extras.length) cats.push({ title: "More guides", blurb: "", docs: extras });
  return cats.filter((c) => c.docs.length > 0);
}

export type DocHeading = { id: string; text: string };

/**
 * One doc as HTML, plus its sections for "On this page". Code blocks become code windows (src/lib/doc-code.ts), and
 * every heading gets an id and a # link, so a section can be linked to.
 */
/**
 * What a doc page says in search results: its hand-written blurb (the one the docs index shows), or else its first
 * paragraph as plain text, cut at a word near 160 characters. Never a generic line: search engines show this text.
 */
export function getDocDescription(slug: string): string {
  if (DOC_BLURBS[slug]) return DOC_BLURBS[slug];
  const file = path.join(DOCS_DIR, `${slug}.md`);
  if (!fs.existsSync(file)) return "";
  return firstParagraph(fs.readFileSync(file, "utf8"));
}

/** The first prose paragraph of Markdown as plain text (no headings, code, lists, tables, or quotes), about 160 characters. */
export function firstParagraph(markdown: string, max = 160): string {
  const blocks = markdown.replace(/```[\s\S]*?```/g, "").split(/\n\s*\n/);
  const para = blocks.map((b) => b.trim()).find((b) => b && !/^(#|[-*+] |\d+\. |\||>|<|!\[)/.test(b)) ?? "";
  const text = para
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*_]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:(]$/, "")}...`;
}

export function getDoc(slug: string): { label: string; html: string; headings: DocHeading[] } | null {
  const file = path.join(DOCS_DIR, `${slug}.md`);
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, "utf8");
  const id = slugger();
  const headings: DocHeading[] = [];
  const md = new Marked({ gfm: true });
  md.use({
    walkTokens: (token) => { if (token.type === "link") token.href = docHref(token.href); },
    renderer: {
      code: (block) => docCodeRenderer(block),
      codespan: (span) => docCodespanRenderer(span),
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        const text = inner.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
        if (depth === 1) return `<h1>${inner}</h1>\n`;
        const hid = id(text);
        if (depth === 2) headings.push({ id: hid, text });
        return `<h${depth} id="${hid}">${inner}<a class="heading-anchor" href="#${hid}" aria-label="Link to this section">#</a></h${depth}>\n`;
      },
    },
  });
  const html = md.parse(raw) as string;
  return { label: DOC_LABELS[slug] ?? slug, html, headings };
}

export type ExampleStatus = "runnable" | "compiler-valid";
export type ExampleMeta = { slug: string; filename: string; title: string; runnable: boolean; status: ExampleStatus };

/** examples/CreateInvoice.thunder -> slug "createinvoice". */
export function getExampleList(): ExampleMeta[] {
  return fs
    .readdirSync(EXAMPLES_DIR)
    .filter((f) => f.endsWith(".thunder"))
    .map((filename) => {
      const stem = filename.replace(/\.thunder$/, "");
      // Every tracked example is compiler-valid (CI gates it). Those with an in-file `test`
      // block are runnable end to end with `thunder test`.
      const code = fs.readFileSync(path.join(EXAMPLES_DIR, filename), "utf8");
      const runnable = /^test\s+\w/m.test(code);
      return {
        slug: stem.toLowerCase(),
        filename,
        title: stem,
        runnable,
        status: (runnable ? "runnable" : "compiler-valid") as ExampleStatus,
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}

export function getExample(
  slug: string,
): { filename: string; title: string; code: string } | null {
  const match = getExampleList().find((e) => e.slug === slug);
  if (!match) return null;
  const code = fs.readFileSync(path.join(EXAMPLES_DIR, match.filename), "utf8");
  return { filename: match.filename, title: match.title, code };
}
