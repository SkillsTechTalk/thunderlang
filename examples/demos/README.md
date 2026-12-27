# Three demos you can run on your own computer

Three short, offline demos of what Thunder™ checks, each a single script. Each works in a temporary folder, checks its own
results, and exits with 0 when every step gave the result shown below, or 1 with the step that did not.

| Demo | It shows | Needs |
|---|---|---|
| [A refund rule with one comparison changed](#1-a-refund-rule-with-one-comparison-changed) | a bug that passes every test and every proof, the open answer that let it through, and the promise that catches it | Node 18+; Z3 for proofs of every input; the other languages are optional |
| [An expense journal that moves between languages](#2-an-expense-journal-that-moves-between-languages) | one saved file written by one language, then read, filtered, totaled, and added to by another after a restart | Node 18+; Python 3.10+, Go, and Rust are optional |
| [A reservation service, one request per run](#3-a-reservation-service-one-request-per-run) | retries after a restart, in another language, that get the same answer and never take stock twice; a stopped run that saves nothing; a changed rule caught by its tests | Node 18+; Z3 to show the proof; Python 3.10+, Go, and Rust are optional |

## Setup

From a clone of this repository:

```sh
npm install                 # once, at the top of the repository
brew install z3             # optional: macOS. On Ubuntu: sudo apt-get install z3. Without it, proofs try edge cases only
```

The scripts run the compiler in this repository. To run them with an installed or packed compiler instead, set
`THUNDER_CLI` (see [With a packed compiler](#with-a-packed-compiler)). Every script prints the `thunder` it used on its
first line.

## 1. A refund rule with one comparison changed

```sh
node examples/demos/refund-boundary.mjs            # every step, and the tests in every installed language
node examples/demos/refund-boundary.mjs --quick    # the same steps on the Thunder engine only (a few seconds)
```

The rule is [`examples/verification/RefundPromises.thunder`](../verification/RefundPromises.thunder): approve a refund of
at most $100 within 30 days, otherwise review it. The demo makes two copies and changes one comparison in both:

```diff
- Give "approve" when amount is at most $100 and days is at most 30
+ Give "approve" when amount is less than $100 and days is at most 30
```

The first copy keeps only the first three promises ("only eligible requests are approved", "nothing is approved above
$100", "the answer is approve or review") and the first three tests. The second is the example as it is, with a fourth
promise, "every eligible refund is approved", and tests at $0.00, $99.99, $100.00, and $100.01.

What you see (one run on 2026-12-25 with Z3 4.16.0 and all six languages installed; shortened):

```text
1. With three promises, the changed rule passes every test.
   $ thunder test RefundOneWay.thunder
     3 tests: 3 passed, 0 failed
2. In every installed language too.
   $ thunder test RefundOneWay.thunder --all-targets
     All 6 languages gave the Thunder engine's answer on every test.
3. And every promise is proven.
   $ thunder prove RefundOneWay.thunder --solver z3
     ✔ Proven      REFUND-1  only eligible requests are approved
     ✔ Proven      REFUND-2  nothing is approved above $100
     ✔ Proven      REFUND-3  the answer is approve or review
4. What do those promises leave open?
   $ thunder prove RefundOneWay.thunder --complete --solver z3
     ! More than one allowed answer
         When amount is $100.00 and days is 30, refund gives "review". Your promises also allow "approve".
         Line 14 chose it: Give "review"
5. The fourth promise says what must be approved. The same change now fails a test...
   $ thunder test RefundPromises.thunder
     FAIL  $100.00 is approved up to day 30 (RefundPromises.thunder, line 42)
           RefundPromises.thunder, line 43: Expect refund with $100.00 and 0 to be "approve", but it was review.  [TC505]
     7 tests: 6 passed, 1 failed
     FAIL  Promise "every eligible refund is approved"  (refund, RefundPromises.thunder, line 13)
6. ...and the proof finds the input.
   $ thunder prove RefundPromises.thunder --solver z3
     ✘ Violated    REFUND-4  every eligible refund is approved  (RefundPromises.thunder:13)
         Broken when amount is $100.00 and days is 0: it gives review. Run again in Thunder: the same.
7. All four promises are proven.               (the rule put back as it was)
8. The promises now decide every answer.
   $ thunder prove RefundPromises.thunder --complete --solver z3
     ✔ One answer for every valid input
9. The tests pass, and every installed language gives the same answers.
   $ thunder test RefundPromises.thunder --all-targets
     Thunder engine   7 of 7 tests pass
     Python 3.14 · TypeScript (Node 24.18.0) · C# 10.0.405 · Java 17.0.21.1 · Go 1.26.5 · Rust 1.96.1: agrees (7 tests ran)

✔ Every step gave the expected result.
```

A language that is not installed is shown as "not installed" and not counted; Java needs a JDK 17 or newer (set
`JAVA_HOME`). Without Z3, steps 3 and 7 say **Tested** ("held for 80 edge cases") instead of Proven, step 6 still finds
$100.00 from edge cases, and step 8 says **Not checked** (exit code 3), because edge cases cannot show that no input is
left open. The script expects exactly that, and says so on its last line.

**What it proves.** Proven promises are only as good as what they say. Three true promises allowed both answers at
exactly $100.00 on day 30, so a wrong comparison kept every one of them, and no test sat on the edge. `--complete` shows
that open input without looking at the rule's steps. Once a promise says which answer is required there, the same
change fails a test and a proof, with the input. With Z3, "Proven" and "One answer for every valid input" hold for every
amount in whole cents from -$1,000,000,000,000 to $1,000,000,000,000 and every whole number of days that the Needs lines
allow, as Thunder reads the rule.

**What it does not prove.** It does not show that the promises say what your business means: "one answer for every
valid input" means the promises decide the answer, not that they decide it the way you intended. `--all-targets`
covers the tests that ran, not every input, in the generated code of each language. Nothing here checks code written by
hand in another language; for that, see [`docs/claims.md`](../../docs/claims.md).

## 2. An expense journal that moves between languages

```sh
node examples/demos/expense-journal.mjs            # Python, Rust, Go, TypeScript, the Thunder engine, then Python again
node examples/demos/expense-journal.mjs --quick    # the Thunder engine and TypeScript only (needs nothing but Node)
```

The program is [`examples/expense-journal/journal.thunder`](../expense-journal/journal.thunder). It keeps its expenses in
`data/expenses.json`. Each run reads the file, adds one lunch, keeps only the food expenses to total them, totals
everything, and saves the file. The demo starts with no file and runs the program six times, each time in another
language, as separate processes: each one starts from what the last one saved. Each answer is compared with the same
journal worked out in the script without the compiler, to the cent, and the saved file is compared byte for byte.

What you see (one run on 2026-12-25; shortened):

```text
1. Python starts the journal.
   $ thunder run journal.thunder --target python
     4 expenses, 3 for food
     Food: $78.32
     All: $119.57
     Latest: Lunch 1 on 2026-12-04
     First note: paid in cash
   ✔ the expected answer, to the cent, and the expected file: 4 expenses, three to start with and a lunch

2. The program stops. Rust starts, reads the file the last run saved, and adds one more.
   $ thunder run journal.thunder --target rust
     5 expenses, 4 for food
     Food: $90.67
     All: $131.92
     Latest: Lunch 2 on 2026-12-05
     First note: paid in cash
   ✔ the expected answer, to the cent, and the expected file: 5 expenses, the 4 it read and one new lunch

3. Go: 6 expenses, 5 for food, Food: $103.02, All: $144.27
4. TypeScript: 7 expenses, 6 for food, Food: $115.37, All: $156.62
5. The Thunder engine: 8 expenses, 7 for food, Food: $127.72, All: $168.97
6. Python again: 9 expenses, 8 for food, Food: $140.07, All: $181.32

✔ Python, Rust, Go, TypeScript, the Thunder engine took turns on one file; every run read what the last one saved.
```

A language that is not installed is skipped and named on the last line; the demo needs at least two that ran. The first
Rust run builds the program with Cargo (a few seconds); it uses only Rust's standard library, so nothing is downloaded.

**What it proves.** Five ways of running one program read and write one file format, byte for byte: exact money (no
rounding: $0.10 + $0.20 is $0.30), dates, text in any script ("Café", "東京"), and a note that may be missing. A
program stopped and started again, in another language, picks up exactly where the last run left off.

**What it does not prove.** C# and Java do not keep stored lists yet (they refuse the program, TC410). It does not show
two programs writing the file at the same time: the runs take turns. Each run reads and rewrites the whole file, so
the time grows with the journal (see the longer run below). The program has no inputs of its own: each run adds the
same lunch, a day later.

### A longer run, and a clean restart

```sh
node examples/demos/journal-workload.mjs                                  # 10,000 entries, 100 runs, every installed language
node examples/demos/journal-workload.mjs --entries 500 --runs 10 --targets engine,typescript
node examples/demos/journal-workload.mjs --json results.json              # also save every number
```

It writes a journal of 10,000 expenses, runs the program 100 times with the languages taking turns, then throws away
every build and starts each language once more from the saved file. Last, each language runs on its own copy of that
file, and the copies must come out the same, byte for byte. Every run is checked as in the demo above, timed, and
measured for the peak memory of the largest process in it (from the system's `time` command).

One run on a shared laptop (Apple M5 Pro, 24 GB, macOS 26; Node 24.18.0, Python 3.14.6, Go 1.26.5, Rust 1.96.1) on
2026-12-25, with a compiler packed from this repository: 110 runs, **0 failed**, 45.5 seconds in all. The journal
ended with 10,105 expenses (1.46 MB).

| 10,000 entries | Runs | Failed | First run (with build) | Median of later runs | Slowest later run | Peak memory |
|---|---|---|---|---|---|---|
| Python | 22 | 0 | 269 ms | 273 ms | 288 ms | 83 MB |
| TypeScript | 22 | 0 | 198 ms | 191 ms | 240 ms | 166 MB |
| Go | 22 | 0 | 412 ms | 393 ms | 426 ms | 84 MB |
| Rust | 22 | 0 | 3,161 ms | 566 ms | 655 ms | 154 MB (422 MB while Cargo builds) |
| Thunder engine | 22 | 0 | 141 ms | 140 ms | 166 ms | 174 MB |

The same with 100,000 entries and 25 runs (35 runs, 0 failed, 47.7 seconds; 14.6 MB file): median runs of 1,613 ms
(Python), 583 ms (TypeScript), 867 ms (Go), 1,195 ms (Rust), and 528 ms (Thunder engine), with peak memory from 188 MB
(Python) to 529 MB (Thunder engine). Each time includes starting `thunder` itself. These are a record of one run on a
computer doing other work, not a benchmark; your numbers will differ. For measured, repeatable timings of programs,
see [`thunderbench/workloads`](../../thunderbench/workloads).

## 3. A reservation service, one request per run

```sh
node examples/demos/reservation.mjs            # Python, Rust, Go, TypeScript, and the Thunder engine take turns
node examples/demos/reservation.mjs --quick    # the Thunder engine and TypeScript only (a few seconds)
```

The service is [`examples/reservation`](../reservation): one item of 10 units (the phase-21 sequence: A reserves 4 and
asks again, changes to 3, B asks for too much, C and D ask for the last 4 "at the same time", E takes the rest, F and G
ask for 0 and -1), and two items of 10 and 6 units with reserve and cancel (two histories of 15 requests). The demo writes
each request into `data/requests.json` in a temporary copy and runs the program once for it, in the next language. After
each run it checks the reply it printed, the reply it saved, the stock, the holds, and that stock plus holds is still
what each item opened with, against [`reservation-model.mjs`](./reservation-model.mjs), worked out without the compiler.

Then it queues a request that is not reserve or cancel behind a good one, and checks that the run stops and leaves every
saved file byte for byte as it was. Last, it changes `is at most available` to `is less than available` in a copy of the
rule and shows what `thunder test` (and, with Z3, `thunder prove`) say about it. See
[the example's README](../reservation/README.md) for the output and for what the demo does not show: two runs at the same
time on the same files are not tried.

## With a packed compiler

To check what a new user would get, pack the compiler, install it in an empty folder outside the repository, and point
the demos at it:

```sh
cd compiler && npm pack --pack-destination /tmp/thunder-pilot && cd ..
cd /tmp/thunder-pilot && npm init -y >/dev/null && npm install ./skillstech-thunderlang-*.tgz
THUNDER_CLI=/tmp/thunder-pilot/node_modules/.bin/thunder node <repository>/examples/demos/refund-boundary.mjs
```

`thunder --version` prints the version in `compiler/package.json`, so a copy you installed earlier with the same
version prints the same line. To be sure which one ran, check that the first line of each demo names the folder you
installed into, and that `node -p "require.resolve('@skillstech/thunderlang/package.json')"` run in that folder points
inside it.
