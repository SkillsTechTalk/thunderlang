# Rattle track (optional)

The same small tasks, checked three ways, so Thunder™ can be compared with [Rattle](https://github.com/anthropics/rattle),
a Rust-like language whose contracts are proved down to the executable.

```
   handwritten Rattle   ──Rattle (pinned)──▶  proved / not proved / incomplete
   Thunder              ──thunder prove────▶  proven / violated / unverified, for the scope it prints
   Thunder → Rattle     ──Rattle (pinned)──▶  interoperability only: does Rattle accept what Thunder wrote?
```

A Rattle check of what Thunder wrote is never a Thunder proof. A path whose tool is missing or too slow is
**incomplete**: never a loss for Rattle and never a win for Thunder.

```sh
node thunderbench/rattle/run.mjs                      # a table; exit 2 when any Rattle path is incomplete
node thunderbench/rattle/run.mjs --json --out <dir>   # results.json, and the Rattle Thunder wrote
```

Nothing here runs in the normal tests or in `thunderbench/run.mjs`. One small test checks that, without Rattle, every
Rattle path says incomplete with the reason.

## The tasks

| Task | What must hold | Injected bug |
|---|---|---|
| `threshold` | `approve(amount, limit)` is true exactly when amount ≤ limit, for whole numbers ≥ 0 | "at most" becomes "below" |
| `bounded-sum` | the sum of up to 8 prices, each 0 to 100, is ≥ 0, ≤ 100 × the count, and equals the sum | each price counted one too high |
| `word-step` | one step of a 64-bit evaluator: add, sub and mul wrap at 2^64, as in Rattle's `examples/exprc` | sub with its sides swapped |

Each task has a Thunder file and its bug (`tasks/<task>/`), and a handwritten Rattle crate and its bug
(`hand/<crate>/`). **The Rattle crates are drafts that have not been checked by Rattle yet.** They may need changes
before they prove. Only a run with the pinned Rattle can say whether they do.

## Counting, frozen on 2026-12-26

These rules were fixed before anything was counted. A change starts a new series. The exact wording is `COUNTING` in
`run.mjs`.

- **Annotation**: one statement the author writes that a checker reads and the program does not run. In Thunder: each
  `Needs` line and each `Promise`. In Rattle: each `requires` or `ensures`, each `#[total]`-style mark, each ghost
  field, each loop invariant or measure, and each definition in `specs/`.
- **Handwritten proof step**: one line of a proof written for a particular goal. Goals the default tactic closes count 0.
- **Counterexample quality**, 0 to 5: a value for every input; names the broken promise and the line that gave the
  answer; shows what the program gave; confirmed by running again; gives a test to keep.
- Counts are made only on a path whose checker gave a status. An unchecked draft is "not measured".

## Installing the pinned Rattle

Pinned revision: `3237c1496bb7566637d2bacf51c67d8c984d4e56` (Rattle's "Initial release").

Rattle needs x86-64 Linux with AVX2, 32 GiB of memory to build, about 10 GB of disk, gcc, rustup, and Bazelisk
installed as `bazel`. Building its compiler takes four to six hours on 12 cores. Keep it away from this repository:

```sh
mkdir -p ~/rattle-tool && cd ~/rattle-tool
git init -q src && cd src
git remote add origin https://github.com/anthropics/rattle
git fetch --depth 1 origin 3237c1496bb7566637d2bacf51c67d8c984d4e56 && git checkout FETCH_HEAD
cd rattle && (cd ../antt && rustup target add x86_64-unknown-linux-musl) && ./bootstrap.sh
export RATTLE_HOME=~/rattle-tool/src/rattle               # the folder with build/rattle
node /path/to/thunderlang/thunderbench/rattle/run.mjs
```

The runner checks that `RATTLE_HOME` is at the pinned revision, that `build/rattle` and `bazel` are there, and that it
runs on x86-64 Linux. Each crate is built in a Bazel module of its own made for the run (`--timeout`, 1800 s by default).
The path that runs Rattle has not yet been run on a machine that has Rattle.
