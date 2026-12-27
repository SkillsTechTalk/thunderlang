# ThunderBench

An open benchmark for one claim: **Thunder™ makes software easier for people to understand and change, without
hiding what it cannot do.** ThunderBench measures that the same way every time and publishes every result,
including the ones where Python does better.

```sh
node thunderbench/run.mjs                   # every track that can run here → results/latest.md
node thunderbench/run.mjs --strict          # also a verdict: exit 0 all required passed, 1 something failed, 2 something did not run
node thunderbench/run.mjs --quick           # without the slow tracks
node thunderbench/run.mjs --corpus /tmp/tb  # also Thunder write on real change requests (clones a pinned repo)
```

Latest results: [results/latest.md](results/latest.md).

**ThunderBench now has its own repository: [SkillsTechTalk/thunderbench](https://github.com/SkillsTechTalk/thunderbench).**
It runs on the published compiler, so anyone can reproduce it without this repository. This folder stays as the
copy that runs against the compiler in this repository, so a change here can be measured before it is released.

## What it measures

| Track | The question | How |
| --- | --- | --- |
| Pairs | Do the Thunder and Python versions of a program mean the same thing? How big is each? | Six small real programs written in both ([programs/](programs/)). 26 questions, each answered by **running both** versions; a disagreement fails the benchmark. Size counts code lines, characters, and tokens. |
| Honesty | When Thunder cannot say something, does it say so, or guess? | Python that Thunder Core cannot express with the same meaning (half-even rounding, floor division, …) must be marked "not translated". Target: zero silent guesses. |
| Round trip | Is code read into Thunder still the same code when written back? | 20 Python functions read as Thunder Core, compiled back to Python, and run next to the original on hand-picked inputs and on inputs made from each function's code. |
| Targets | Does one program mean the same in every language Thunder compiles to? | The Core examples run on the Thunder engine, Python, and TypeScript; outputs must match exactly. |
| Six languages | Do the six programs give the same answers in Python, TypeScript, C#, Java, Go, and Rust? | Every question as a test, run in each language. One that is not installed is never counted as agreeing. |
| Review | When a rule changes, is every changed answer found, and is a safe edit left alone? | 24 small changes ([changes.mjs](changes.mjs)). Which ones change an answer is settled by running both versions, not by Thunder. Needs Python. |
| Proofs | Is anything called Proven that is not true? | 10 claims: true, false, contradictory, not supported, and too slow. Needs Z3. |
| Rewrites | Does the simplify step refuse a wrong rewrite? | Right rewrites and four seeded wrong ones. Needs Z3. |
| Write | Can Thunder change real code correctly? | Real change requests on a pinned public repository, judged by hidden tests Thunder never sees (`--corpus`). |
| Speed | Is it fast? | Everyday commands, timed by CPU time. |
| Workloads | How long does a program take to do real work, and how much memory does it use? | Three batches in five versions, checked against expected answers first ([below](#workloads-running-programs-not-commands)). Run on its own: `node thunderbench/workloads/run.mjs`. |
| People | Do people read and change Thunder faster and more accurately than Python? | The reading sheets and protocol in [people/](people/README.md). **Not run yet; nothing is claimed.** |

## Workloads: running programs, not commands

The Speed track times Thunder's own commands. The workload benchmark in [workloads/](workloads/) times **programs
doing work**: three everyday batches, each in five versions, on the same inputs.

```sh
node thunderbench/workloads/run.mjs --check     # correctness only (what CI runs): every version against the expected answers
node thunderbench/workloads/run.mjs             # the full run: correctness, then build time, cold start, and warm batches
node thunderbench/workloads/run.mjs --json --out /tmp/workloads.json   # the same result as JSON (the table is made from it)
```

| Workload | What one batch does |
| --- | --- |
| refunds | approve each refund request of at most $100 and at most 30 days old, unless it was already refunded; count and add up the approved ones |
| invoices | each invoice: add up 1 to 8 prices, take 10% off at $200 or more, add tax rounded to the cent (half up), round the total to the cent; add them all up |
| orders | keep the orders from one region with at least 5 items, add up price times quantity, and find the largest price |

| Version | What runs |
| --- | --- |
| Thunder engine | [workloads.thunder](workloads/workloads.thunder) on the Thunder engine, in Node |
| Python (from Thunder) | the Python `thunder build` writes from the same file, with its runtime |
| Rust (from Thunder) | the Rust `thunder build --target rust` writes, with its runtime, built with `cargo build --release` |
| Python (by hand) | [hand/workloads.py](workloads/hand/workloads.py): plain Python, `Decimal` for money |
| Rust (by hand) | [hand/rust/main.rs](workloads/hand/rust/main.rs): plain Rust, whole cents in `i64`, every sum checked |

How it is measured:

- **Inputs** are made from a fixed seed (`--seed`, 7 by default) by one formula, written the same way in every version,
  so every version works on exactly the same refunds, invoices, and orders. Making them is timed apart from the work.
- **Expected answers** come from [reference.mjs](workloads/reference.mjs), which works in whole numbers and does not use
  the compiler. Every version is checked against them first, at 0, 1, 100, 1,000, and 10,000 items and at every size that
  is timed. A version that gives a different answer is reported (exit 1) and is never timed. With 0 orders there is no
  largest price, so every version must stop there.
- **Build time**: `thunder build` for the two generated versions, and `cargo build --release` from a clean folder for both
  Rust versions, with the same release settings (Cargo's defaults; neither has a `[profile.release]`). One build each.
- **Cold start**: a new process makes 100 inputs and runs one batch; wall time, 10 processes by default (`--cold`).
- **Warm work**: one process per version, workload, and size runs 5 warm-up batches, then 30 measured ones
  (`--warmups`, `--samples`), timing each. Each batch's answer is compared with the one before, so no batch can be
  skipped as unused. The table gives the median, p95 (only with 30 or more samples), minimum, maximum, and items per
  second; the JSON also has every raw sample.
- **Peak memory** is the largest resident size of the whole process, from `/usr/bin/time`, where the system has it.
- **The environment** goes with every result: system, CPU, memory, Node, Python, rustc, cargo, Rust flags, and the load
  average at the start and the end.

What the numbers are not:

- **Not a ranking.** They describe one run on one machine. A busy machine changes them, and the load averages say how busy
  it was. Compare numbers within one run. No result from an earlier run is ever used as the current one.
- **Not checked in CI.** CI runs `--check` only: the answers, never the times, so a noisy machine cannot fail a build.
- **Bounds.** The Thunder versions and handwritten Python have no limit on whole numbers. Handwritten Rust keeps cents in
  `i64` and stops (exit 1) if a sum would not fit; the inputs here stay far below that.

A version that cannot run here (no Python, no Rust) is listed as not run, with the reason. With `--strict` that is exit 2,
as in `run.mjs --strict`: it is never a pass. `--program <file>` runs a different Thunder program against the same
expected answers, and `--compiler <cli.mjs>` builds with a different compiler, for comparing two compilers on one machine.

## The fair comparison: frozen rules, paired times, no false wins

[workloads/fair.mjs](workloads/fair.mjs) compares the same versions under rules written down before anything is
timed, in [workloads/manifest.json](workloads/manifest.json). One command runs it all:

```sh
node thunderbench/workloads/fair.mjs --out-dir /tmp/fair      # build, check every answer, time, report
node thunderbench/workloads/fair.mjs --check                  # correctness only, nothing timed (cheap)
node thunderbench/workloads/fair.mjs report /tmp/fair/raw.json # the report again from saved results
```

The full run checks the manifest, builds every version, checks every answer, then times 3 sessions of 10 paired
rounds at the small and realistic sizes. It writes `raw.json` (every time and answer), `report.json`, and
`report.txt` to `--out-dir`. Options: `--sizes small,realistic,large`, `--sessions 3 --pairs 10`,
`--only engine,rust-hand`, `--workloads fees,groups`, `--split tuning|holdout`, `--label "<what the numbers are>"`,
`--strict`, `--json`.

**The manifest** (schema `thunderbench-fair-manifest`, version 1) holds:

- the programs, the input formula and seed, and the input ranges;
- the expected answers, worked out without Thunder by [reference.mjs](workloads/reference.mjs),
  [reference-added.mjs](workloads/reference-added.mjs), and [reference-holdout.mjs](workloads/reference-holdout.mjs);
- the size classes (small 100, realistic 10,000, large 100,000 items);
- the time budgets, what happens on each kind of failure, and the tools recorded with every run;
- the decision rule.

Every report shows the manifest's sha256. If anything in the file changes, the hash no longer matches and `fair.mjs`
refuses to run (exit 2) until the file has a new version and is frozen again with `fair.mjs --freeze`. Results from
two manifests are never merged or compared.

| Workload | Part | What one batch does |
| --- | --- | --- |
| refunds, invoices, orders | tuning | as above |
| fees | tuning | a progressive fee for each payment: 30 cents, 2.9% of the first $100, 2% of the part up to $1,000, 1% of the rest, rounded to the cent; add the fees up |
| groups | tuning | add up amount times quantity by category, and list each category's total in alphabetical order |
| search | tuning | sort the values, then count the values in each of as many ranges by two searches by halving |
| reservations | holdout | reserve stock for each request when there is enough, put returns back; count reserved, refused, units out, stock left |
| limits | holdout | count the positions worth more than 25% of their portfolio |

The **holdout** workloads live in their own files ([holdout.thunder](workloads/holdout.thunder),
[hand/holdout.py](workloads/hand/holdout.py), [hand/rust-holdout](workloads/hand/rust-holdout/)) and are never used
to tune the compiler or the benchmark. The manifest records the date each was first looked at. If a holdout ever
informs a fix, it moves to tuning in a new manifest version and a fresh holdout takes its place.

**Entries.** The Thunder engine, Python and Rust from Thunder, handwritten Python, and handwritten release Rust are
measured. Rattle (proof-enabled) and a Thunder native path are listed with status `not run`: neither is available
here, and nothing is claimed about them.

**How it is timed.** Each version runs in its own process. The process makes the inputs, runs 5 warm-up batches, then
runs one batch each time it is asked. A *round* runs one batch in every version, in a new random (seeded) order. Two
versions' batches in the same round are a *pair*. A *session* starts every process again. The ratio is total subject
time divided by total baseline time over the pairs. Its 95% interval comes from a bootstrap that keeps each pair
together and resamples within each session. Peak memory is each process's largest resident size, from `/usr/bin/time`.

**The rule** (frozen in the manifest, from the 2.x goals): a row is **met** only when it has at least 30 pairs over
at least 3 sessions, the upper end of the 95% interval of Thunder time / baseline time is at most 1.00, and Thunder's
peak memory is at most 1.10 times the baseline's. Every other row has a different status:

| Status | When |
| --- | --- |
| missed | enough data, but the interval's upper end is above 1.00 or memory is above 1.10x (a slower Thunder) |
| inconclusive | fewer pairs or sessions than the rule needs, or memory not measured |
| invalid | a version gave a wrong answer anywhere in that workload (correctness run or any timed batch): its times are not used |
| unsupported | the target refused the program; the refusal is shown |
| unavailable | a tool is missing (no Python, no Rust), or the version was not measured |
| failed, timeout | a build or a process failed, or ran past its budget |
| not run | the manifest lists the entry as not run (Rattle, native), or nothing was timed (`--check`) |

The report checks every answer itself, against the manifest, not against what the raw file says. Only **met** counts
in Thunder's favor; a missing competitor can never produce a win. These rules are tested in
`compiler/test/thunderbench-fair.test.mjs`, on made-up results with a wrong answer, a missing baseline, a refused
build, too few pairs, and a slower Thunder.

Not measured by the fair comparison yet: cold start and build time (`run.mjs` has both), edit-to-run and
edit-to-verified time, latency under many requests, allocations, and binary size.

## What `--strict` needs

[required.json](required.json) lists the tracks, the languages, and the goals. The verdict is worked out once, before
anything is printed, so `--json` and the page always agree. A failure is exit 1. Something required that did not run (no
Z3, a language not installed, no cases) is exit 2: it is not a pass.

## Targets for 2.0

These are goals, not results.

| Measure | Target |
| --- | --- |
| Time to understand a program (people) | 50% faster than Python |
| Time to make a correct change (people) | 40% faster than Python |
| Beginner comprehension accuracy (people) | 90% |
| First program, from nothing | under 5 minutes |
| Cross-target conformance | 100% of the supported test suite |
| Unsupported behaviour silently misrepresented | zero |

## What building it found

Writing everyday programs for a benchmark is a test of the language too. Found while writing these six:

- **Thunder is longer.** Over the six programs, Thunder has more lines, characters, and tokens than Python
  (see the size table). The one exception is money: the invoice is shorter in Thunder, because exact money in
  Python needs `Decimal` and an explicit rounding mode. Readability is for the people track to show; length is
  reported as it is.
- **`where` works only on lists of records.** No longer true (rechecked with compiler 2.8.1 on 2026-12-25):
  `say [5, -1, 0, 90] where it is at least 0` prints `[5, 0, 90]` on the Thunder engine, Python, TypeScript, C#,
  Go, Rust, and Java. The grades program keeps its loop, so its numbers in the results stay comparable.
- **No floor division.** No longer true (same recheck): `-15 / 10 rounded down` is `-2` and `29 / 10 rounded down`
  is `2` on the same seven runs, as Python's `//` gives. The loyalty program still uses a rule that does not need it.
- **One file stops a whole project.** Fixed after 2.8.1: `thunder run hello.thunder --target typescript` inside
  `examples/core` used to be refused because a *different* file there uses a Python module. Running one file now
  builds that file and the files it uses; `thunder check` and `thunder build` of the whole project still refuse the
  other file for TypeScript. Regression test: `compiler/test/core-run-one.test.mjs`.

## Rules

- Every number here is produced by `run.mjs`; nothing is typed in by hand or estimated. A track that cannot run
  says why.
- Results where Thunder does worse stay in the results.
- The people track counts only when a round is run with people who did not build Thunder, following
  [people/README.md](people/README.md).
