# Try Thunder on your own work

Before you adopt Thunder™, see what it checks, know where it stops, and try it on one rule of your own. This page has
the two demos to start with, the limits that matter most today, a short pilot checklist, and how to report a bug so
that it can be reproduced.

## See it first: two demos

Both run offline, in a temporary folder, from a clone of the repository. Each script checks its own results and exits
with 0 when every step gave the expected result. Setup, the exact output, and what each one proves and does not prove
are in [`examples/demos/README.md`](../examples/demos/README.md).

```sh
node examples/demos/refund-boundary.mjs     # a refund bug that passes every test and proof, and the promise that catches it
node examples/demos/expense-journal.mjs     # one saved journal, written and read by five ways of running one program
node examples/demos/journal-workload.mjs    # 10,000 entries, 100 runs, then a clean restart: every run checked and timed
```

Add `--quick` to the first two to run them with nothing but Node.

One more: `node examples/demos/reservation.mjs` runs [a reservation service](../examples/reservation/README.md) one request
per run, with the languages taking turns, so every retry is a retry after a restart (`--quick` works there too).

## What is still limited

**Running programs**

- Stored lists (`Store … as a list of …`) run on the Thunder engine, Python, TypeScript, Go, and Rust. C# and Java
  refuse them (TC410).
- HTTP endpoints and calls run on the Thunder engine, Python, and TypeScript. Go, Rust, C#, and Java refuse them (TC411).
- A stored list is read and written as one whole JSON file on each run, so a run takes longer as the file grows. One run
  on a laptop took about half a second to a second and a half per run at 100,000 entries (14.6 MB); see the demos'
  README for the numbers. Two programs saving the same file at the same time are not covered.
- A Core program has no command-line inputs. Java needs a JDK 17 or newer, and Python 3.10 or newer.

**Libraries**

- Thunder pins Java, Go, and Rust packages in lock files, and the exact NuGet version you write. It pins nothing for
  Python or npm: those stay with `pip` and `npm`. See [Getting packages, and keeping them the same](/docs/core).
- `THUNDER_OFFLINE=1` uses only packages already on the computer; a missing one stops the run with the command that
  gets it. The first run of a new package needs the network, and runs that language's own tool.
- A library belongs to one language. Built for another target, the program is refused at its `Use` line (TC412).

**Proofs**

- "Proven" means for every input in the stated ranges, as Thunder reads the rule, with Z3. Without Z3, results are
  "Tested" on edge cases, which can find a wrong answer but never rule one out.
- Proofs about lists cover lists of whole numbers that the rule only reads, up to the most count a Needs line gives
  (at most 10). Dates, saved data, calls to other services, multiplying two inputs, and dividing by an input are not
  covered, and are refused with the line. See [what Proven covers](/docs/claims).
- `thunder prove --complete` works on rules whose answers are written out ("approve", yes or no). "One answer for every
  valid input" says the promises decide the answer, not that they say what you mean.
- `thunder test --all-targets` covers the tests that ran, in each installed language, not every input. A language that
  is not installed is reported as not checked, never as passing.
- `thunder workers` checks every order of events within the limits it prints (such as two workers and one crash),
  and says "Partially checked" for what lies beyond them.

## Pilot checklist

For one rule, in one service, over about a week. [Pilot one rule](/docs/pilot-a-rule) walks through the steps.

- [ ] Run both demos on the computer you will use. Note what `thunder doctor` says (the first line names the `thunder`
      that runs; a line starting with `!` names another one earlier on your PATH).
- [ ] Pick one rule that gives an answer from a few inputs and has been wrong before, or would hurt if it were.
- [ ] Write what must always be true of it as Needs and Promise lines, or a claims file beside the code.
- [ ] Run `thunder prove <file> --complete --solver z3`. For each input it shows with more than one allowed answer,
      decide the answer, and add a promise or a test.
- [ ] Run `thunder prove <file> --solver z3` and `thunder test <file> --all-targets` in CI, as a report first, not a block.
- [ ] Put one known bug back on purpose, and check that a test or a proof fails with the input.
- [ ] Write down what you measured: the time each check takes, what it found, and what it missed.
- [ ] Decide with the people who own the rule whether to block on it, and which result blocks.

Stop if the promises you need are not ones Thunder can check (see the limits above), or if a check is too slow for
your pull requests. Either is worth a report.

## Report a bug

Open an issue with the **Bug report** form. It asks for the facts that let someone else run what you ran:

1. **The exact command**, run from which folder, and its exit code (`echo $?` right after it).
2. **The full output**, as text. Add `--json` when the command has it.
3. **The smallest program that shows it.** Cut your `.thunder` file down until removing anything more makes the bug go
   away. Leave out secrets and real customer data.
4. **What you expected**, and why: a line of the docs, another language's answer, or a test.
5. **Your setup:** the output of `thunder doctor`, `z3 --version` if a proof is involved, and how you installed Thunder
   (npm, a packed copy, or a clone, with its commit).
6. **Whether it happens every time**, and on which targets (`--target python`, `--engine thunder`, …).

Security problems go to the address in `SECURITY.md`, not to a public issue.
