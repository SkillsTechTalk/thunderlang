# @skillstech/thunderlang

Deterministic ThunderLang™ compiler and CLI for Thunder™, the human programming language. **No AI required.** Turns a `.intent` file into
the canonical **Intent Graph** plus diagnostics, docs, a test plan, and a proof artifact,
and, for decisions, lifecycles, and outcomes, **executes the intent directly** (no code
generated). Every output is pure and deterministic: the same source always yields the same
result, so intent can be diffed, merged, tested, and trusted.

Part of [ThunderLang](https://thunderlang.dev), the intent language for AI-era software.

**New in 2.10.0** — Write `0 < requested <= available` to check both limits at once. This release also improves
Python translation, adds optimized Rust builds and can prove some loop rules for lists of any length.
See the [release notes](https://github.com/SkillsTechTalk/thunderlang/blob/main/compiler/CHANGELOG.md).

**In 2.9.0 you could also check what your promises leave open.** `thunder prove <file> --complete` finds an input where a rule's
promises allow two answers, or none. Proofs can cover a list up to a most count a `Needs` line states. Compiled Rust
saves stored lists, lock files are kept safe when damaged, and `thunder test --all-targets --jobs` checks the six
languages at once.

**New in 2.8.0: claims written in the rule.** `Needs` and `Promise "<name>": …` lines at the top of a function say what
callers must make true and what the function promises (`the answer` is what it gives). `thunder prove` checks them for
every input, `thunder test` on every call the tests make, and `thunder review` on both sides of a change. They change
nothing the program does. 2.7.1 added `thunderSyntax()` to `@skillstech/thunderlang/learn`: the syntax sheet behind
thunderlang.dev/syntax.

**New in 2.7.0.** The full list, and what callers must know, is in the [changelog](https://github.com/SkillsTechTalk/thunderlang/blob/main/compiler/CHANGELOG.md).

- **Shorter spellings:** `total becomes total + 1` changes a value (`Set … to` gives a first one), `While …:`,
  `For each i below n:`, `Swap xs at i with xs at j`, `n separate lists`, a blank name `_`, and
  `Skip to the next one when …` on one line. The old spellings keep working.
- **A queue, heap order, a search by halving, and counts in one pass:** `an empty queue`,
  `Add x to h in heap order`, `count below x in sorted xs`, `count of each item in words`. The same on the Thunder
  engine and in Python, TypeScript, C#, Java, Go, and Rust ([reference](https://thunderlang.dev/docs/core)).
- **Other languages read as Thunder:** Thunder reads Python, Java, C#, and TypeScript into Thunder, and the same
  Thunder gives the same answers on the Thunder engine and in Python, TypeScript, C#, Java, Go, and Rust, with 0 wrong
  answers on every case that ran. Go and Rust are targets; as sources they are not ready. Translation is beta: a line
  with no exact Thunder form is refused with the reason.
- **`thunder security shell deploy.sh`** reports what a Bash or POSIX shell script changes, without running it
  ([what it lists](https://thunderlang.dev/docs/shell-effects)).
- **`thunder debug Ship.thunder`** steps through a run, forward and back, in the terminal and in VS Code.
- **Rattle (experimental):** Thunder writes Rattle back from Thunder, and turns a Rattle contract into claims that Z3
  checks. Nothing is checked by Rattle's own compiler.
- **For graders:** a run that does not finish says why as data (`stop`, `thunder-stop-v1`).

**Call libraries in all six ecosystems.** Use Python modules, npm packages, .NET and NuGet libraries, Maven
libraries, Go modules or Rust crates. Select the target that owns the library. [See the examples, required tools
and supported values](https://thunderlang.dev/docs/core#libraries).

**Thunder 2.0 is a stable language.** Thunder language 2 is [specified](https://thunderlang.dev/docs/spec-2) and frozen
for every 2.x release: the grammar, [what every program means on every target](https://thunderlang.dev/docs/meaning)
(each rule tied to the tests that run it on Python, the Thunder engine, TypeScript, C#, Rust, Go, and Java), the
diagnostic codes, and a compatibility promise. `thunder --version` prints the language it speaks.

**Every version of every language.** Thunder reads old and new versions alike, says which one it read a file as, and
says each meaning when one text has two ([how](https://thunderlang.dev/docs/language-versions)). What it writes runs on the
oldest version it names and on the newest release.

**Learn ThunderLang:** the [Learn Thunder tutorial](https://thunderlang.dev/docs/learn) in fourteen chapters,
[six beginner lessons](https://thunderlang.dev/learn/start), the
[reading lessons](https://thunderlang.dev/learn/read), then
[practice on SkillsTech](https://app.skillstechtalk.com/learn/technology/t/thunderlang).
The tutorial also ships in this package as data (`@skillstech/thunderlang/learn`): 12 lessons on reading code, and
10 on writing and running Thunder programs, each naming the programming concept it teaches. Every quiz answer is
worked out by the compiler, and for the writing lessons by running the program.

**Prove a rule, and the code made from it.** `thunder prove Refund.claims.json --solver z3` settles what must always be true of a
rule for every input, or shows one that breaks it. With `--built generated` it finds a wrong line that every test missed
([an example where 113 tests pass](https://thunderlang.dev/docs/claims#the-code-proved-for-every-input)). Z3 is a free solver
you install yourself.

## Install

```bash
npm install -g @skillstech/thunderlang     # then: thunder check path/to/Mission.intent
npx @skillstech/thunderlang help           # or run without installing
```

## Commands

```bash
# Author & check
thunder init [Name]           # scaffold a runnable starter mission
thunder check <file|dir>      # semantic diagnostics (exit 1 on error); a dir gates the repo; tries every case of a decision
thunder fmt <file|dir> -w     # canonical formatting (whitespace only; comments preserved)
thunder build <file>          # docs, contract graph, test plan, .intent-proof.json
thunder graph <file>          # the canonical Intent Graph (intent-graph-v1)
thunder check . --format sarif   # SARIF 2.1.0 for GitHub/GitLab code scanning
thunder schema                # emit the graph schema + diagnostic catalog
thunder rules  ·  thunder explain <CODE>   # the full diagnostic catalog / one code
thunder proof --schema        # the canonical proof envelope schema (intent-proof-v1)

# Execute (no AI, no generated code)
thunder run <file> --inputs '{"age":20}'    # evaluate the decision(s) against inputs
thunder simulate <file> --events submit,approve  # walk the lifecycle(s)
thunder test <file>                          # run in-file test blocks (case/scenario)
thunder outcomes <file>                      # evaluate outcome contracts vs results
thunder style <file>                         # resolve style intents vs the canonical token space

# Interop  (9 export formats)
thunder export <file> --format dmn|bpmn|smv|jsonschema|openapi|tokens|css|mermaid|playwright
thunder import <file> [--format dmn|bpmn] [--json]   # lift DMN/BPMN into intent
thunder source <file|graph.json>             # regenerate .intent from a graph
thunder migrate <graph.json> [--to <ver>]    # upgrade a persisted graph
thunder verify <proof.json> [src]            # confirm a proof matches its source

# Navigate & compare
thunder atlas <dir> [--search q]   thunder index <dir>
thunder diff <before> <after>      thunder merge <base> <ours> <theirs>

# Code <-> intent
thunder lift <file>   thunder approve <file>   thunder drift <file>

# What a change does
thunder review main                          # what changed in meaning since main; Core programs compared rule by rule and run
thunder review main --services ../web,../billing   # also the services that call a changed endpoint
thunder affected "review limit" --in app/    # what to look at again when a rule changes: functions, tests, Never rules
thunder trace impact --diff ../web ../orders # what the current changes can affect across repositories
```

Run `thunder help` for the full reference.

## Executable intent

A decision is a runnable specification, and tests live in the same file:

```
Mission: Can enroll
To eligibility:
  Receive age and score
  Give Eligible when age is at least 18 and score is at least 70 (adult)
  Give NotEligible
Test "adult":
  Expect eligibility with age 20 and score 90 to be Eligible
```

```bash
thunder run mission.intent --inputs '{"age":20,"score":90}'   # -> Eligible, with a trace
thunder test mission.intent                                    # -> 1/1 passed
```

No AI, no generated code. The intent itself decides.

## Brand as intent, checked and exported

`style_intent` models brand and visual language as a governed extension of the experience
profile: tokens bind to a **canonical, lockable address space** (off-namespace tokens are
flagged), and an `accessibility_target` is always a `proposed` claim, never asserted as met.
Export the tokens to **W3C Design Tokens**, a drop-in **CSS** sheet, the whole graph to
**Mermaid**, or an experience to a **Playwright** test scaffold.

The compiler also catches the mistakes prompts ship: a secret-typed field on an event payload
(`IL-SEC-001`), a sensitive API output with no auth (`IL-SEC-002`), a mistyped field
(`IL-TYPE-001`), and more , the full catalog is `thunder rules` / [docs](https://thunderlang.dev/docs/diagnostics).

## Use as a library

Both the CLI and the ES module share one core (ships `index.d.ts`).

```js
import {
  parseIntent, compileSource, buildIntentGraph,
  evaluateDecision, simulateLifecycle, runTests, evaluateOutcomes,
  toDMN, toBPMN, toJSONSchema, toOpenAPI, toDesignTokens, toCss, toMermaid, toPlaywright,
  fromDMN, fromBPMN, importReport, graphToSource, migrateGraph, validateGraph,
  diffGraphs, mergeGraphs, securityDiagnostics, analyzeStyle,
  validateProof, intentProofJsonSchema, toSarif,
} from '@skillstech/thunderlang';

const ast = parseIntent(source);
const graph = buildIntentGraph(ast);                 // canonical intent-graph-v1
const run = evaluateDecision(ast.decisions[0], { age: 20 });
```

### One compiler, five consumers

`@skillstech/thunderlang/core` is the **universal** entry point , the whole compiler with zero
Node.js dependencies, so the *same code* runs in Node (this CLI, OpenThunder), the browser
(SkillsTech Studio, Repo Mastery web), and React Native (SkillsTech Mobile). No fork, no
re-implementation.

```js
import {
  parseIntent, buildIntentGraph, compileSource, scanProject,
  buildAtlas, searchAtlas, buildFocusGraph, intentBrief,   // navigate + focus (Intent Lens)
  diffGraphs, graphToSource, coverageView, sha256,          // the shared join-key hash
} from '@skillstech/thunderlang/core';
```

It ships TypeScript types (`core.d.ts`), and a conformance test guarantees the surface never
gains a Node-only or engine-specific dependency (`node:` builtin, `TextEncoder`, `Buffer`, …),
so it keeps bundling everywhere. The `.` entry is this same surface plus the Node-only helpers
(the CLI, LSP, filesystem lift/drift). See
[One compiler, five consumers](https://thunderlang.dev/docs/single-compiler).

### Beginner lessons and the app workshop

The browser tutorial and the supply-planner workshop on thunderlang.dev ship in this package, so another app can show
them. Each entry has TypeScript types.

| Entry | What it is |
| --- | --- |
| `@skillstech/thunderlang/beginner` | The six lessons as data, `beginnerJob()` to run and check an answer, `restoreBeginner()` for saved drafts. No React. |
| `@skillstech/thunderlang/react/beginner` | `<BeginnerTutorial execute={…} />` for React on the web. |
| `@skillstech/thunderlang/react-native/beginner` | `<NativeBeginnerTutorial storage={…} onOpenApp={…} />`; needs the optional `react-native` peer. |
| `@skillstech/thunderlang/workshop` | The supply planner and `workshopJob()`: run its screen, trace a call, test, and compare two versions. |
| `@skillstech/thunderlang/workshop-worker` | `createWorkshopExecutor(makeWorker, timeout)`: runs each job in a fresh Web Worker with a time limit; `cancel()` stops it. |
| `@skillstech/thunderlang/react/workshop` | `<AppWorkshop execute={…} />` for React on the web. |
| `@skillstech/thunderlang/react/workshop.css` | Styles for both React components. |
| `@skillstech/thunderlang/code-meaning` | The color legend (`CODE_MEANINGS`) and the tokenizer that the lessons, editors, and docs share. |

Lessons run a small part of Thunder with a step limit, so they are safe on a phone's main thread. The workshop runs
the full language; run it in a worker.

## The Intent Graph (`intent-graph-v1`)

Compilation produces a canonical graph of 40 typed node kinds and 20 directed
relationship types, across five profiles (product, experience, system, delivery, design).
The vocabulary is closed and enforced (an anti-fork test guarantees the compiler only
emits canonical types); `thunder schema` emits its draft-07 JSON Schema, also shipped as
the static `intent-graph.schema.json` in this package (CI-guaranteed in sync with the
code). Consumers (OpenThunder, Repo Mastery, SkillsTech Studio) build to this graph, and
`thunder validate <graph.json>` self-checks a graph against the canonical vocabulary.

## Output location

Artifacts are written to **`.intent/<mission-slug>/`** (not `dist/`), a committed,
scannable location: `contract-graph.json`, `architecture-graph.json`,
`implementation-plan.json`, `.intent-proof.json`, and `<mission>.md` / `.mmd` /
`.testplan.md`.

## Status

Deterministic and tested (about 2,000 tests: unit, property, fuzz, composition, and cross-language conformance).
Each command loads only the parts of the compiler it uses (`thunder check` takes about 40 ms of CPU on Node 22). Five-profile
language with an executable runtime, first-class tests, outcome contracts, style intent,
governance/privacy, and security/type checks; nine export adapters
(DMN/BPMN/NuSMV/JSON-Schema/OpenAPI/Design-Tokens/CSS/Mermaid/Playwright), DMN/BPMN import,
native graph<->source round-trip, schema migrations, a canonical proof envelope
(`intent-proof-v1`), and SARIF code-scanning output. Thunder language 2 is stable:
a valid 2.0 program keeps working in every 2.x release. The `intent-graph-v1` schema versions on its own. See the
[docs](https://thunderlang.dev/docs) and the [spec](https://thunderlang.dev/docs/spec).
