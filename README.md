<p align="center">
  <img src="docs/assets/readme-hero.svg" alt="Thunder, the Human-Native Programming Language, also called ThunderLang. The Human Programming Language. One language. Every ecosystem. Write software in a language you understand. Build with AI. Compile to the ecosystem you choose. Beside it, what works today: a refund rule read in Thunder." width="100%">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@skillstech/thunderlang"><img alt="npm" src="https://img.shields.io/npm/v/@skillstech/thunderlang?color=7C5CF0&label=npm"></a>
  <a href="./LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/license-Apache%202.0-22D3EE"></a>
  <a href="https://thunderlang.dev/try"><img alt="Try it in your browser" src="https://img.shields.io/badge/try%20it-in%20your%20browser-B49BFF"></a>
  <a href="https://thunderlang.dev/map"><img alt="See a whole app in Thunder" src="https://img.shields.io/badge/see-the%20Thunder%20map-FCD34D"></a>
  <a href="https://openthunder.dev"><img alt="Use it in OpenThunder" src="https://img.shields.io/badge/use%20it%20in-OpenThunder-34D399"></a>
  <a href="https://app.skillstechtalk.com/learn/technology/t/thunderlang"><img alt="Learn ThunderLang: the full course" src="https://img.shields.io/badge/learn-the%20full%20course-F472B6"></a>
</p>

# Thunder™: The Human Programming Language

**Read code in plain words. Change it. Run it.**

**Thunder™ (also called ThunderLang™) is the human programming language: code you can read, and changes you can
explain.** Write programs in plain, precise words and run them as Python, TypeScript, C#, Java, Go, or Rust. Read the
code you already have, in 18 languages, as Thunder. Open source, deterministic, no AI required.

## All 113 tests pass. One amount is still wrong.

`Transfer.thunder` moves money from one person to another. Thunder writes it in Python, and someone hides a line in that
Python: when the amount is exactly $7.31, it says the transfer went through, and no money moves.

```text
thunder prove Transfer.claims.json --built generated                 113 of 113 tests pass
thunder prove Transfer.claims.json --built generated --solver z3     differs when amount is $7.31: transfer.py, line 21
```

The tests try 111 inputs. The proof compares the code with the rule for **every** input, runs the one it finds to be sure, and
names the line. It works on the code Thunder writes in Python, TypeScript, C#, Java, Go, and Rust.

[Look for the amount yourself](https://thunderlang.dev) in your browser, or run it from a copy of this repository
(it needs [Z3](https://github.com/Z3Prover/z3), a free solver you install):

```sh
node examples/verification/one-amount.mjs             # or: typescript, csharp, java, go, rust
```

Code the proof does not know is never called proven. [What it covers, and what it does not](./docs/claims.md).

## Start here

- [Learn to code from scratch](https://thunderlang.dev/learn/start): six free, executable lessons.
- [Build and review a working app](https://thunderlang.dev/playground): change the supply planner, run its screen,
  inspect decisions, test boundary cases, and compare behavior before and after.
- [Run small programs](https://thunderlang.dev/playground/programs): editable examples, output, tests, and execution steps.
- [Read existing code](https://thunderlang.dev/read): words and pictures, with source evidence and accuracy limits.

These browser tools need no installation or account. The tutorial and app workshop save drafts locally in your
browser. They are also published in the compiler package (`@skillstech/thunderlang/beginner`,
`@skillstech/thunderlang/react/beginner`, `@skillstech/thunderlang/react/workshop`, and
`@skillstech/thunderlang/react-native/beginner`), so another app can show the same lessons and workshop.


> **Humans should not have to learn a new programming language every time they want to use a different technology.**
> Our north star: read anything, write once, run anywhere. ([The Thunder Manifesto](./docs/manifesto.md))

Thunder is designed to work in both directions: read existing software in Thunder, or create new software directly
in Thunder. AI helps build; the open-source Thunder compiler preserves precision; people keep understanding and
control.

### What works today, and what is coming

Each compilation capability is advertised only once it works.

| Capability | Status |
|---|---|
| **Read** existing code in Thunder: 18 languages (Python, TypeScript, JavaScript, Java, C#, Go, Rust, Rattle, Kotlin, PHP, Ruby, SQL, C, C++, Swift, R, shell, PowerShell) plus infrastructure files, [old and new versions alike](./docs/language-versions.md) | Available <!-- capability:thunderedRead --> |
| **Change** existing code from Thunder: the compiler writes and checks the patch in TypeScript, JavaScript, Python, and Go; other languages are handed to an AI agent and labeled AI-written | Available <!-- capability:thunderedEdit --> |
| **Compile rules**: decisions written in Thunder compile to TypeScript, Python, Go, Rust, C#, and Java, and their examples run against the generated code | Available <!-- capability:decisionTargets --> |
| **Write whole programs** in Thunder (Thunder Core) and run them as Python: `thunder new`, `run`, `build`, `test` | Available <!-- capability:thunderCore --> |
| **A stable language**: Thunder language 2 is [specified](./docs/spec-2.md) and frozen for every 2.x release: grammar, [meaning on every target](./docs/meaning.md), diagnostic codes, and a compatibility promise | Available <!-- capability:languageSpec --> |
| **Compile Thunder Core to TypeScript**: `thunder build --target typescript`; the same output as Python and the Thunder engine on every Core test program, and npm packages through `Use "<package>" from npm as <name>` | Available <!-- capability:coreTypeScript --> |
| **Compile Thunder Core to C#**: `thunder build --target csharp`; the same output as Python, the Thunder engine, and TypeScript on every Core test program | Available <!-- capability:coreCsharp --> |
| **Compile Thunder Core to Rust**: `thunder build --target rust`; a standard-library-only runtime, and the same output as Python, the Thunder engine, and TypeScript on every Core test program | Available <!-- capability:coreRust --> |
| **Compile Thunder Core to Go**: `thunder build --target go`; the same output as Python, the Thunder engine, and TypeScript on every Core test program | Available <!-- capability:coreGo --> |
| **Compile Thunder Core to Java**: `thunder build --target java`; the same output as Python, the Thunder engine, and TypeScript on every Core test program | Available <!-- capability:coreJava --> |
| **Save data between runs** in Thunder Core: `Store habits as a list of Habit` keeps records in `data/habits.json`, saved only when the program finishes well; Python, TypeScript, Go, and the Thunder engine share the file | Available <!-- capability:coreStore --> |
| **Answer and call over HTTP** in Thunder Core: `When someone calls GET /habits:` endpoints and `the answer from GET "…" as Rate`, with the same statuses and JSON on Python, TypeScript, and the Thunder engine | Available <!-- capability:coreHttp --> |
| **Prove a rule for every input**: [claims](./docs/claims.md) say what must always be true, and Z3, a free solver you install, settles them. The code Thunder writes in six languages is compared with the rule the same way | Available <!-- capability:claims --> |

Thunder Core programs compile to Python, TypeScript, C#, Java, Go, and Rust (the table above), with the same meaning on
each, and from 2.0 the language is stable: a program written for 2.0 keeps working in every 2.x release. Python modules, npm packages and
.NET types or NuGet packages work on their matching targets. Version 2.6.2 adds public static methods from Maven
libraries, exported Go functions and Rust crate functions. Each call uses the library you named. A build for another
target stops and tells you which target to choose. [Try the examples and check the limits](./docs/core.md#libraries).
For everything else, read and change your existing code in Thunder.

**New in 2.10.0** — Check both limits at once with `0 < requested <= available`. A failed test can show you
which comparison failed at a boundary. This release also improves Python translation, adds optimized Rust builds,
and can prove some loop rules for lists of any length. See the [release notes](./compiler/CHANGELOG.md).

**In 2.9.0** ([everything that changed](./compiler/CHANGELOG.md)):

- **What your promises leave open.** `thunder prove refund.thunder --complete` finds an input where your promises allow
  two answers, or none, and says what the rule actually gives there, with a test to keep it. A refund rule changed from
  "at most $100" to "less than $100" used to pass every test and promise; now the check shows it. [Claims](./docs/claims.md).
- **Proofs about a list.** Say the most items with a `Needs` line (`Needs the count of scores is at most 4`); every
  result says "Proven for lists of up to 4 items", never "for every input".
- **Saved lists on Rust**, with the same file bytes as Python, TypeScript and Go; an expense journal example moves
  between languages. **Safer lock files**: a damaged one is kept and explained, never overwritten; offline runs make no
  network request.
- **`thunder test --all-targets --jobs`** checks the six languages at the same time. Running one file is no longer
  blocked by an unrelated file beside it. [Two demos to try first](./docs/try-thunder.md).

**New in 2.8.0** ([everything that changed](./compiler/CHANGELOG.md)):

- **Claims written in the rule.** `Needs` says what callers must make true; `Promise "<name>": …` says what the
  function makes true, with `the answer` for what it gives. `thunder prove` checks them for every input (with Z3),
  `thunder test` checks them on every call your tests make, and `thunder review` flags a change that breaks or weakens
  one. They change nothing the program does. [Claims](./docs/claims.md).
- **[Thunder syntax at a glance](https://thunderlang.dev/syntax)** (2.7.1): every everyday form beside the same Python.

**New in 2.7.0** ([everything that changed](./compiler/CHANGELOG.md)):

- **Shorter ways to say common steps:** `total becomes total + 1`, `While queue is not empty:`, `For each i below n:`,
  `Swap xs at i with xs at j`, `n separate lists`, and `Skip to the next one when …` on one line.
  [The statements](./docs/core.md#statements).
- **Lists that do the work their words say:** [a queue](./docs/core.md#a-queue-quick-at-both-ends) that is quick at
  both ends, and [a list in heap order, a search by halving, and counts in one pass](./docs/core.md#work-that-grows-slowly-heap-order-a-search-by-halving-and-counts).
- **`thunder security shell deploy.sh`** reports what a shell script changes, without running it.
  [What it lists](./docs/shell-effects.md).
- **`thunder debug`** steps through a run, forward and back. [How](./docs/core.md#step-through-a-program-thunder-debug).
- **Rattle (experimental):** Thunder writes Rattle back from Thunder, and turns a Rattle contract into claims that Z3
  checks. Nothing is checked by Rattle's own compiler. [What is written, and what is not](./docs/reading-code.md#rattle-code-that-carries-its-own-promises).
- **[Learn Thunder](./docs/learn.md):** a tutorial in fourteen chapters. Every example is run by the tests.

**Translating existing code (beta).** Code in Python, Java, JavaScript, TypeScript, C#, Go, Rust, Rattle, Ruby, or Swift can be printed as Thunder Core (`thunder read <file> --as-core`). A line Core cannot say with the same meaning is marked "not translated" and stops if it runs, never guessed. On a real course of 406 coding tasks, 382 Python and 382 Java solutions translate whole (December 18, 2026); of its 106 lesson programs per language, 75 in Python, 73 in Java, 77 in TypeScript, and 71 in C# do. Thunder reads Python, Java, C#, and TypeScript into Thunder, and the same Thunder gives the same answers on the Thunder engine and in Python, TypeScript, C#, Java, Go, and Rust, with 0 wrong answers on every case that ran (December 21, 2026). Go and Rust are targets; as sources they are not ready: some single functions translate, whole programs do not yet. Translation is new and we still find mistakes: run the result beside your original. [What converts, what is refused, and the measured round trip](./docs/core.md#from-other-languages-java-javascript-typescript-c-go-rust-ruby-and-swift).

**Thunder is the language** (open source, Apache 2.0). **[OpenThunder™](https://openthunder.dev) is the IDE for
AI-written code.** Like Python and PyCharm: Thunder stands on its own, and OpenThunder is the IDE built for it.

**Learn Thunder:** start with the [10-minute tutorial](https://thunderlang.dev/learn), then take the
[full ThunderLang course on Skills Tech Talk](https://app.skillstechtalk.com/learn/technology/t/thunderlang).

*Thunder. Programming, made human.*

## Read it. Understand it. Change it.

<p align="center">
  <img src="docs/assets/screenshots/thunder-home.png" alt="The thunderlang.dev home page: 'Programming, made human' next to a refund rule read in Thunder. Approve when it is on time, the amount is at least $0 and at most $100; otherwise Review. Asked about $100 on time, it answers Approve, with a check mark for each condition." width="100%">
</p>

| | What you do | What Thunder does |
|---|---|---|
| **Read** | Look at the rule as a picture | The question it answers, the facts it reads, the outcomes, in plain words and meaningful colors |
| **Understand** | Ask it about a real case | Answers with the reason: ✓ or ✗ for every condition, computed by the real compiler |
| **Change** | Click a word ("at most" to "under") | Shows which examples change their answer *before* you apply, then regenerates the code |

[Try it on a refund rule →](https://thunderlang.dev/try)

### Colors mean something

One color per kind of word, everywhere: **facts** yellow, **comparisons** pink, **amounts** orange,
**outcomes** cyan, **structure** violet. Green ✓ and red ✗ mean only *passes* or *fails*. A dashed outline means
*not established yet*. Four shapes: a **square** is a contract, a **diamond** is a decision, a **rounded label**
is an outcome, a **ticket** is an example you can run.

## Thunder Code: read the code you already have

Thunder reads existing Python, TypeScript, JavaScript, Java, C#, Go, Rust, Rattle, Kotlin, PHP, Ruby, SQL, C, C++, Swift, R, shell, and PowerShell (all 18 languages the code reader supports today), plus Dockerfiles, GitHub Actions, Terraform, Bicep, Kubernetes YAML, and Docker Compose, and draws the rules it finds.
That is **Thundered code**: "Thundered Python", "Thundered TypeScript". Your code stays the source of truth;
Thunder shows what it does today, so a person can say whether that is what the team wants.

```python
def Refund(amount: float, withinWindow: bool) -> str:
    if (((amount >= 0) and (amount <= 100)) and withinWindow):
        return "Approve"
    return "Review"
```

becomes a Thunder card: *Approve when the amount is at least 0, the amount is at most 100, and it is within
window; otherwise Review*, labeled **read from code** until a person confirms what it should mean.
[Read your code in Thunder →](https://thunderlang.dev/read)

## Thunder Atlas: a whole app, from the big picture to one rule

<p align="center">
  <img src="docs/assets/screenshots/thunder-map.png" alt="The Thunder map of a sample shop: three services (billing in Python, checkout and notifications in TypeScript) drawn as areas with their rules, outside connections (Stripe, the refunds table, the refund.issued event, an email provider), and a ranked 'Look here first' list starting with a disagreement between billing and checkout." width="100%">
</p>

The Thunder Atlas reads a whole app in Thunder: a **Thunder Brief** (one-paragraph summary), a **Thunder Map** of how it is built (services as areas, outside connections: clouds for APIs, cylinders for databases, envelopes for events), colors you can click to light up every place a fact or
outcome is used, and **Thunder Focus**, a ranked "look here first" list: disagreements, money, personal data, unconfirmed rules,
and code Thunder can't read yet. Zoom into any rule:

<p align="center">
  <img src="docs/assets/screenshots/thunder-card-disagreement.png" alt="A rule card for billing's approve refund: the amount must be under 100, so 100 within the window gets Review, with a red note that checkout disagrees and approves exactly 100. Here is what the code does today. Which one does the business want?" width="70%">
</p>

In the sample, Thunder finds that **checkout approves exactly $100 but billing sends it to review**, and asks the
only question that matters: *which one does the business want?* [See the Thunder Atlas →](https://thunderlang.dev/map)
(prototype: the rules come from the real code reader; service connections use simple patterns that OpenThunder's
discovery replaces).

## Thunder in your pull requests

One step in a GitHub workflow, and every pull request gets one comment that says what the change does, in plain
sentences, with anything that needs a careful look first. It runs in your own CI: no code leaves GitHub, no AI.

```yaml
      - uses: actions/checkout@v4
      - uses: SkillsTechTalk/thunderlang@main   # needs permissions: pull-requests: write
```

`@main` follows the latest code; pin a commit SHA instead for production CI ([how](./docs/github-action.md)).

[The whole workflow file and what it posts →](./docs/github-action.md)

## OpenThunder: the IDE for AI-written code

**Thunder is the language. [OpenThunder™](https://openthunder.dev) is where you use it on your app.** Open your
repository, read it in Thunder, find your way around it, learn it, change it, and verify every change. The Thunder
compiler is built in.

| Mode | | Status |
|---|---|---|
| **Read** | Thundered TypeScript, Python, and more, as Thunder pictures | Preview |
| **Navigate** | The Thunder map: from the whole app to one rule, with where to look first | Prototype |
| **Learn** | Memorize your app with questions built from its real rules, and relearn when a rule changes | Planned |
| **Change** | **Thunder write**: change the picture; OpenThunder patches and checks the original code | Planned |
| **Verify** | Every change, by a person or an AI, checked against your rules before it merges | Available |

Until Thunder write ships in OpenThunder, a Thundered rule there offers **Propose rule change**, never "Update code". Nothing is ever
transformed silently.

## Start in your terminal

```bash
npm install -g @skillstech/thunderlang
thunder                              # the main things to do, with examples
thunder doctor                       # is everything ready?
thunder new hello                    # make your first program
thunder run hello                    # run it (as Python; add --engine thunder to run it without Python)
thunder read app.py --level flow --focus "checkout"   # read code you didn't write, one level at a time
thunder try rules.py                 # try a rule with your own values: the answer, and why
thunder why run.json                 # what an AI agent did, what it changed, and why it stopped
thunder run hello --record run.json   # record a run; step through it with: thunder replay run.json
thunder build hello --target go       # the same program as Go (also typescript, csharp, java, rust)
thunder build shop --target react     # a program with Screens, as a React app you own
thunder read ./api --access           # does every route that returns a record limit it to the caller?
thunder passport web orders billing --base main --run "billing: python3 -m unittest"   # evidence for a change
thunder write web orders billing --decision shippingNote --rule 1 --when "subtotal >= 40"   # one rule change, every service
```

`thunder help --all` lists every command, with what most people need first.

## Thunder Text, the compiler, and the CLI

**Thunder Text** is the interim written form: a Thunder picture in readable, structured words, saved so it can be
versioned, reviewed, and compiled. You never need to read it, but you can:

```text
Refund approval
Why: Let support resolve small refunds without waiting for a manager.

We need
  the amount, in dollars
  whether it is on time or late

When do we approve a refund?
  Approve when all of these are true:
    it is on time
    the amount is at least $0
    the amount is at most $100
  Otherwise, Review.

Examples
  $100, on time   gives Approve   (exactly at the limit)
  $50, late       gives Review    (outside the refund window)
```

```bash
npm install -g @skillstech/thunderlang
thunder text RefundApproval.thunder-plain                     # run a Thunder Text rule's examples (experimental)
thunder text RefundApproval.thunder-plain --format source     # the Thunder source it compiles to
thunder test Rules.thunder                                    # in-file examples prove the rule
thunder gen Rules.thunder --target python                     # TypeScript, Python, C#, or Java
thunder verify-diff Rules.thunder --before old.ts --after new.ts   # block an AI change that breaks a rule
```

The compiler is deterministic (no AI, no key, no network) and explains its findings instead of just flagging them:

```text
[warning] never-without-verification: Never rule "approve a refund outside the refund window" has no explicit verification.
    why: A never rule forbids behavior, but without a check nothing enforces it in the real implementation.
    fix: Attach a verify check (for example a security scan)
```

Some rules don't need code generated at all: a decision evaluates against inputs, a lifecycle simulates against
events, and an outcome contract is judged against a result. Start with
[Getting started](./docs/getting-started.md) or the [10-minute tutorial](https://thunderlang.dev/learn). To learn Thunder
and ThunderLang in depth, take the [full course on Skills Tech Talk](https://app.skillstechtalk.com/learn/technology/t/thunderlang).

## Words we use

| Word | Meaning |
|---|---|
| **Thunder™** | The Thunder programming language: the visual language people read and change rules in |
| **ThunderLang™** | Another name for Thunder, like Golang for Go (the site, the npm package, this repository) |
| **Thunder compiler** | The open-source compiler and `thunder` CLI in this repository |
| **Thunder Text** | The interim written form: a Thunder picture in readable words, stored and reviewed like code |
| **Thundered code** | Existing code shown in Thunder: Thundered Python, Thundered TypeScript |
| **Thunder read / Thunder write** | Reading code visually / changing code visually, verified (write: changes to TypeScript, JavaScript, Python, and Go are written and checked by the compiler; other languages are handed to AI and labeled AI-written) |
| **OpenThunder™** | The IDE for AI-written code: read, navigate, learn, change, and verify your app |

Ways to see your software in Thunder (agreed with OpenThunder): **Thunder Atlas** (zoom from product to rule to
code), **Thunder Map** (how the code is built), **Thunder Code** (every function in a file or folder), **Thunder
Trace** (one user action, start to data), **Thunder Brief** (the big picture), **Thunder Focus** (where to look
first), **Thunder Learn / Practice** (memorize your app), and **Thunder Review** (a pull request as pictures, later).

More: [Thunder vocabulary](./docs/thunder-vocabulary.md) · [Language principles](./docs/language-principles.md)

## What is in this repository

- **`compiler/`**: the deterministic Thunder compiler, CLI, and language server, published as
  [`@skillstech/thunderlang`](https://www.npmjs.com/package/@skillstech/thunderlang). Runtime, in-file tests,
  outcome contracts, code readers for 10+ languages, plain Thunder (`thunder-plain-v1`), security and type checks,
  code generation, export adapters (DMN, BPMN, NuSMV, JSON Schema, OpenAPI, design tokens, CSS, Mermaid,
  Playwright), a proof envelope, and SARIF output.
- **`editors/vscode/`**: a VS Code extension (grammar and language client).
- **`action.yml`, `action/`**: the Thunder review GitHub Action ([docs](./docs/github-action.md)); `check/` gates
  `.thunder` files in CI.
- **`src/`, `docs/`, `examples/`**: the [thunderlang.dev](https://thunderlang.dev) website (including the visual
  Thunder card and the Thunder map), the docs, and worked examples.

Read more: [Thunder 2.0 language specification](./docs/spec-2.md) · [What Thunder means](./docs/meaning.md) · [Thunder V1 spec (Thunder Text)](./docs/spec.md) · [Manifesto](./docs/manifesto.md) · [Editor support](./docs/editor-support.md)

## Status

Honest about what works. The compiler is real, deterministic, and tested (2,500+ compiler tests, including fuzz,
property, composition, and cross-engine conformance tests, with CI guards for checks, docs, schema sync, status
labels, and formatting). The visual card,
plain notation, and Thunder map are experimental. Whether Thunder is easier to read than Python for
non-programmers is a hypothesis we are testing, not a claim. Thunder sits above programming languages; it reads
and targets TypeScript, Python, Java, .NET, Rust, and Go rather than replacing them.

Thunder™, ThunderLang™, and OpenThunder™ are trademarks of Skills Tech Talk, LLC. The code is licensed under
[Apache 2.0](./LICENSE); see [TRADEMARKS.md](./TRADEMARKS.md) for use of the names.
