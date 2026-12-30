# 2.10.1 (2026-12-30)

**Run deeper recursive calls in the Thunder engine.**

- A function can call itself through a loop, a condition, another function or an expression without using
  another browser stack frame for each call. For example, a recursive search can now finish scanning 500 items.
- The debugger keeps each call's variables and return value. Errors still point to the original line.
- Skipping an item or leaving a loop takes less work in deeply nested calls.
- The engine still limits execution to 997 active frames, including the program frame. Step limits still apply.

# 2.10.0 (2026-12-27)

**Translate and run more Python programs on all six targets.**

- Python translations preserve more details of list and dictionary operations, numeric loops, text slices and yes/no flags.
- Empty lists now compile in strict TypeScript in more contexts. Java keeps a list inside another list when it is the only item.

**Check a limit in one line.**

- Write `0 < requested <= available` or `requested is above 0 and at most available`. The symbols `≤`, `≥`, and `≠`
  and the words `less than or equal to` and `greater than or equal to` work too.
- Fixed incorrect passes and failures in `Expect … to be` for multiple limits, identity, digits, letters, and
  data alternatives. The engine and all six compiler targets check each limit in order on one value.
- When a yes/no test fails at a numeric tie, the playground and `thunder test --engine thunder` can show the
  comparison that ran and suggest a change. The test still fails until you make and verify the correction.

**Proofs about a list of any length, and promises that check nothing.**

- `thunder prove --solver z3` can prove a promise about a list for every length, for a `For each` loop that updates
  whole numbers, yes/no, or text with Set, Increase, Decrease, If and Skip. It looks for what the loop keeps (each
  promise for the items so far, and simple bounds), has Z3 check that each one starts true and that one more item keeps
  it true, and uses only those that pass. A success says "Proven for lists of any length"; a promise it cannot settle
  this way keeps the result for lists up to the most count, or is Unverified for longer lists, and is never Proven.
  The JSON adds `method` (`bounded` or `invariant`) and `proof`; nothing is removed.
- Needs that no input meets together, and promises that no answer keeps together, are now reported, and a promise in
  such a set is no longer called Proven (2.9.0 called two promises that contradict each other both Proven).

**A Rust program that runs on its own, and faster compiled Rust.**

- `thunder build <file> --target rust --release [--out path]` builds one executable that runs without Node, Python, or
  the compiler. Without `--release`, `thunder build` does what it did.
- Compiled Rust builds number and money literals once, compares decimals without building new ones, and reads record
  fields faster. On our three workloads, all three together took 0.18 to 0.64 of the time they took before (one shared
  laptop); generated Rust is still about 47 to 154 times slower than Rust written by hand. `THUNDER_RUST_REFERENCE=all`
  (or `literals`, `compare`, `fields`) switches them off; results are the same either way.

**Examples checked against answers worked out separately.**

- `examples/reservation/`: holding stock for one item and for two, with idempotent retries, conflicts, cancels, and a
  check after every change that nothing is lost. The two-item version replays two permitted orders of the same
  requests row for row. `examples/demos/reservation.mjs` runs one request per process, taking turns across Python,
  Rust, Go, TypeScript, and the engine. Two requests at the same time are tested as both orders, not as real
  concurrent writers.
- `examples/receipts/`: 8-byte scanner receipts (written as 8 whole numbers or 16 hex digits: Thunder has no bytes
  kind), merged so a repeated receipt counts once and two different receipts with one id are disputed. Every delivery
  order gives the same totals; `first-wins.thunder` shows a merge that does not (product 7 is 9 or 14).
- `docs/coverage-matrix.md`: what runs, what is checked, and what is proved, for 16 language features on the engine and
  six languages, generated from the compiler (`compiler/scripts/coverage-matrix.mjs`).

**A fair comparison that cannot report a false win.**

- `thunderbench/workloads/fair.mjs`: a frozen manifest (hashed; a change is detected), three more workloads, two held
  back for checking, paired runs over several sessions, and confidence intervals. A wrong answer voids that row's
  timing, and a missing competitor is "unavailable", never a win. One run on a shared laptop met the speed rule on no
  row. `thunderbench/rattle/` holds three tasks matched with Rattle; Rattle needs x86-64 Linux, so those rows are
  incomplete here.

**Fixes.**

- `thunder write --to rattle` wrote "the sum of prices" in a promise as the list's length; every list operation but
  the count is now refused, with the reason.
- The reference evaluator showed a record field named `Id` as `id :`.

# 2.9.0 (2026-12-25)

**Two demos to run before you adopt Thunder, and how to report a bug.**

- `examples/demos/refund-boundary.mjs`: one comparison in the refund rule changed ("at most $100" to "less than $100").
  With three promises it passes every test, in every installed language, and every proof; `thunder prove --complete`
  shows the open answer at $100.00 on day 30; with the fourth promise the same change fails a test and a proof, with the
  input. `--quick` runs it with nothing but Node; without Z3 it expects, and says, edge cases only.
- `examples/demos/expense-journal.mjs`: the expense journal written by Python, then read back, filtered, totaled, and
  added to by Rust, Go, TypeScript, and the Thunder engine after each restart. Every answer is checked to the cent and
  the file byte for byte against the journal worked out without the compiler. A language that is not installed is
  skipped and named.
- `examples/demos/journal-workload.mjs`: a journal of 10,000 entries run 100 times with the languages taking turns, then
  a clean restart with every build thrown away, and each language on its own copy of the file (the copies must match).
  It records each run's time and peak memory. One run on a shared laptop: 110 runs, 0 failed (numbers in
  `examples/demos/README.md`, labeled with the date and computer).
- The demos run with an installed or packed compiler too (`THUNDER_CLI=…/node_modules/.bin/thunder`), and print the
  `thunder` they used. `compiler/test/demos.test.mjs` runs their quick forms.
- New page, `docs/try-thunder.md`: the demos, the runtime, library, and proof limits that matter today, a pilot
  checklist, and what a bug report needs. A **Bug report** issue form (`.github/ISSUE_TEMPLATE/bug_report.yml`) asks
  for the same: the exact command and exit code, the full output, the smallest program, what you expected, and
  `thunder doctor`.

**Proofs about a list, up to a most count.**

- `thunder prove` can now prove Needs and Promise lines about a list of whole numbers that the rule only reads, when a
  Needs line says how many items it can have: `Needs the count of scores is at most 4` (up to 10), and, if you like, the
  limits of each item: `Needs scores where it is not between -2 and 2 is empty`. Every result says the count it covers
  ("Proven for lists of up to 4 items (scores)") and is never said to hold for every input; a longer list is not covered,
  and never cut short. Covered: count, length, sum, smallest, largest, first, last, `is empty`, `is in`, `where`,
  `x * 3 for each x in …`, `scores at 2` and `at index 0` (stopping when there is no such item), and `For each` with
  `Leave the loop` and `Skip to the next one`. Changing a list, giving one back, a list of anything but whole numbers,
  and calls outside are refused, with the line. A list without a most count stays Unverified, with the reason.
- The Needs lines are checked when the program runs too, as before: a test that calls with a fifth item breaks one.
- A claims file can say an input is a `"list of whole number"`, for code in another language (checked on Thunder's
  translation), and `--replay` hands an example list to the Python, TypeScript, or JavaScript function.
- Results with a list rest on `thunder-encoding-3`, named in `trusted` and `identity.encoding`; `--json` adds `lists`
  to the result and `scope` to each claim. A rule without a list is checked, and reported, exactly as before
  (`thunder-encoding-2`), and `thunder-claims-report-v1` keeps its shape. `--complete` says the count it looked at too.
- A Needs or Promise line can now say `it` inside `where`, and the name in `x for each x in …`; before, both were
  refused (TC121) as names from the program.
- New example: `examples/verification/BonusPoints.thunder`. Its promises are checked in the tests against every one of the
  781 lists of 0 to 4 items from -2 to 2, run in Thunder's engine and in a separate JavaScript function.

**What the promises leave open: `thunder prove <file> --complete`.**

- A new, opt-in check asks a function's promises (with its Needs lines and the kinds of its inputs, without its steps)
  whether some valid input has two allowed answers, or none. It says, for each function: one answer for every valid
  input, more than one allowed answer (with the input, what the rule gives there, the line that chose it, and a test to
  keep it), no allowed answer (with the promise each answer breaks), impossible (no input meets the Needs lines), or not
  checked (with the reason). It works on rules that give answers written out, such as "approve" and "review", or yes and
  no, and on claims files. With `--solver z3` it covers every input; without, it tries edge cases, which can show an input
  and never certify that there is none. Exit codes: 0 checked, 1 no allowed answer or impossible, 3 not checked. `--json`
  gives `thunder-promise-gaps-v1`. Plain `thunder prove`, its output, and its exit codes are unchanged.
- The refund example (`examples/verification/RefundPromises.thunder` and `refund_promises.py`) now also promises that
  every eligible refund is approved, and tests the edges in exact cents: $0.00, $99.99, $100.00, and $100.01 on days 0,
  29, 30, and 31. Before, a rule changed from "at most $100" to "less than $100" kept every promise and passed every
  test; now the promise and the tests catch it, as they do for "less than 30" days.

**Workload benchmark and faster decimals in compiled Rust.**

- **A workload benchmark: programs doing work, not commands.** `node thunderbench/workloads/run.mjs` runs three batches
  (refund decisions, invoice totals with tax rounded to the cent, and filtering plus totals over orders) in five
  versions: the Thunder engine, the Python and the Rust Thunder generates, and Python and Rust written by hand. Every
  version is first checked against expected answers worked out without the compiler; a wrong one fails (exit 1) and is
  never timed. Then build time, cold start, and warm batches (median, p95, raw samples) and peak memory, with the
  machine and tool versions. `--check` checks the answers only, and CI runs it; times are never checked in CI. A
  version that cannot run is shown, and `--strict` makes that exit 2. The command timings (`thunderbench/run.mjs`) are
  unchanged.
- **Compiled Rust adds exact decimals and money with less work.** Adding two decimals lines them up at the smaller
  exponent; the runtime used to multiply both by a power of ten (one of them always by 1) and copy both. Now only the
  one that needs it is multiplied, and nothing is copied; counting a number's digits no longer writes it out as text.
  The answers are the same, digit for digit: a new test checks seeded sums, differences, totals, and rounding (negative
  values, zeros, 28-digit rounding, whole numbers past 64 bits, shared lists, and failures) against the Thunder engine.
  No generated code changes, only the runtime written next to it (`thunder_runtime.rs`).

**Lock files, offline builds, and libraries on the wrong target.**

**Lock files you can trust, offline runs that stay offline, and a wrong-target library refused at its import.**

- A damaged lock file (`thunder-go.lock.json`, `thunder-rust.lock.json`, `thunder-java.lock.json`: cut short, not JSON,
  another schema, a folder, or unreadable) is no longer taken for a new project and written over. The run stops before
  anything is built, says why, leaves the file byte for byte as it was, and names the way back: `git checkout -- <file>`,
  or rename it and run again for a new one. A file with no lock yet is still a first install.
- Lock files are written in one step (a temporary file, then a rename), under a guard, so programs sharing a folder that
  save at the same time each keep their entry. The lock now always wins over the build folder: a stale `Cargo.lock` or
  `go.sum` left from an older build is replaced by the locked one instead of being saved over the lock.
- `THUNDER_OFFLINE=1` makes no network request: C# now restores NuGet packages from this computer's packages folder with
  the vulnerability check off (before, it still asked nuget.org), and Go turns the module proxy off for every program.
  Jars already in the computer's Maven folder now work offline in a new folder too (Maven runs with `-o`). A package that
  is not there still stops with the command that gets it, now also for NuGet (`dotnet restore`).
- TC405, TC408, TC409, and TC412 in `thunder check --json` now carry `import`, `col`, `length`, `target`, and
  `alternative` (the target that can use the library). The editor shows these refusals under the library's name, for a
  project whose `thunder.toml` names its target. The words of the messages and the codes are unchanged.
- Two library examples that need no account or paid service: `examples/libraries/python` and
  `examples/libraries/rust-offline` (a crate kept in the example's `vendor` folder, built with no network).
- The docs (`docs/core.md`, "Getting packages, and keeping them the same") list what Thunder pins and what each
  language's own tool manages.

**Saved lists on Rust, and the expense journal.**

**Stored lists on compiled Rust, and an expense journal that moves between languages.**

- `Store … as a list of …` now runs on compiled Rust (`--target rust`). It reads and writes `data/<name>.json` in
  the same format, byte for byte, as Python, TypeScript, Go, and the Thunder engine: exact money and numbers, dates,
  text in any script, optional fields, fields the record does not have (kept in the file), and money saved by 2.0.0
  (`"1,500.00"`). Only the standard library is used, so the build stays offline. A damaged file is reported at the
  `Store` line with the same words as on the other targets, and nothing runs. A run that stops saves nothing. Tests
  start empty and never save. C# and Java still refuse a stored list (TC410), which now lists Rust among the targets
  that run it.
- `examples/expense-journal/`: a small offline journal that adds expenses, reads them back after a restart, filters
  them, and totals them to the cent. `core-store-everywhere.test.mjs` runs it in turns on every target that keeps
  stored lists, comparing each answer and the file's bytes.
- `docs/core.md` has a table of where stored lists and HTTP run (the Thunder engine and six targets), measured with
  that program.

**Running one file, reading count and index from Python, and a fix for method calls.**

- `thunder run one.thunder` (and `build`) inside a project builds that file and the files it uses. A file beside it
  that it does not use no longer stops it because that file needs a Python module or npm package the chosen target
  cannot use (TC405, TC408). Mistakes in the language anywhere still stop it, and checking or building the whole
  project still refuses that file.
- `thunder read --as-core` reads Python's `xs.count(x)` and `xs.index(x)` when nothing in the file says what `xs` is
  (a parameter with no type hint), and on a tuple. They mean the same on a list, a tuple, and a text, so the reading
  says that as assumed. With a place to start or stop, they stay marked "not translated".
- A method written as in Python or JavaScript on a Thunder value (`guests.count("kim")`, `city.upper()`,
  `cart.append("milk")`) is no longer told to bring in a library with `Use`. TC402 now says the Thunder words for it,
  marks exactly that call (`span` in `thunder check --json`, the range in the editor), and carries a fix that replaces
  just the call: `the count of "kim" in guests`. The fix is offered in the editor as a quick fix.

**Every language at the same time: thunder test --all-targets --jobs.**

**Check the languages of `thunder test --all-targets` at the same time: `--jobs`.**

- `thunder test --all-targets --jobs [N]` builds and runs the tests in up to N languages at once (`--jobs` alone: 4, or
  fewer on a computer with fewer cores), each in a process and a temporary folder of its own. The report is the same as
  without it: the same states, in the usual order of languages, and the same exit code. A last line says how they ran;
  with `--json`, a `jobs` field says the same and when each language started and ended.
- Only the checking of the languages overlaps. A Thunder program still runs one step after another: the language has
  no parallel steps, and this adds none.
- A program that keeps a store, reads or writes files, calls over the network, answers requests, or uses a library is
  checked one language at a time, because every language runs in the project folder and two could reach the same
  thing. The report names the line that decided it.
- Each language keeps its 2-minute limit for its tests and has 5 more minutes to build; past that it is "took too long".
  Ctrl+C stops every language being checked and removes their folders. A job that crashes is "stopped", never a pass.
- Without `--jobs`, `thunder test --all-targets` is unchanged, byte for byte. `--jobs` without `--all-targets`, or with
  a number that is not 1 to 999, is refused (exit 2).

# 2.8.1 (2026-12-22)

**Three gaps in Needs and Promise lines, closed.**

- `thunder test --all-targets` now checks every Needs and Promise on every call the tests make, as plain `thunder test`
  does: on the Thunder engine, after the languages, with the same FAIL lines. A broken one makes the exit code 1. With
  `--json`, what was broken is under `claims`.
- `thunder prove` can prove a promise that checks a value against a list written out, such as
  `the answer is in ["approve", "review"]` (text, numbers, money, or yes/no). Edge cases and Z3 now say Proven, or
  Violated with an input that breaks it. A list that is worked out stays Unverified, with the reason. The refund example
  says it this shorter way again.
- VS Code colors Needs and Promise lines as the site does: `Needs`, `Promise`, the `when` right after a promise's name,
  and `the answer`.

# 2.8.0 (2026-12-22)

**Claims written in the rule: `Needs` and `Promise` lines at the top of a function.**

```thunder
To refund with amount as money and days as whole number:
  Needs amount is at least $0
  Promise "nothing is approved above $100": when the answer is "approve", amount is at most $100
  Give "approve" when amount is at most $100 and days is at most 30
  Give "review"
```

- `Needs <condition>` says what callers must make true. `Promise "<name>": <condition>` (or `when A, B`, on the same line
  or the lines under the name) says what the function makes true; `the answer` is what it gives. They go after any
  `Receive` lines and before the first step. They change nothing the program does: generated Python, TypeScript, C#,
  Java, Go, and Rust are the same with them or without them.
- `thunder prove Refund.thunder` checks the promises on edge cases, taking the needs as given, and with `--solver z3` for
  every input. Each result names the file and line. A claims file beside it is checked too, reported separately. Promises
  are numbered by function and place (`REFUND-1`); `--rule` picks one function. `--replay`, `--all-targets`, `--built`,
  `--try`, and `--save-test` work as with a claims file; `--same-as`, `--record`, and `--questions` need one set (pick it
  with `--rule`).
- `thunder test` checks every Needs and Promise on every call the tests make, on the Thunder engine. A broken promise is
  its own failure, naming the promise and the test; a broken need names the call that broke it, since the caller must
  make it true.
- `thunder review` checks them before and after a change. A promise that is taken away or changed, or a change to the
  needs, is a risk. These lines report; they never block (use a claims file with `"enforce": "block"` for that).
- Writing Rattle: needs become `requires` and promises become named `ensures`. Reading Rattle with
  `thunder read x.rt --as-core` writes each `requires` and `ensures` Thunder can say exactly as a Needs or Promise line,
  and keeps the rest as a comment with the reason (the `codeToCore` default is still comments).
- `thunder format` writes them one way (`Needs`, `Promise "x": …`). Code colors and hover know the words.
- A Needs or Promise line anywhere else, or one Thunder can't read (an unknown name, a name of the program, a condition
  that is not yes/no, a Needs line about the answer, two promises with the same name), is refused with the new code
  TC121.
- Nothing that worked before changes meaning: before this, a `Needs` or `Promise` line in a function was refused (TC401,
  TC113). A program whose own function starts with the word (`To promise with x:`) still calls it, and a name called
  `needs` or `promise` still works.
- The syntax sheet has a new form in Tests: Needs and Promise.

# 2.7.1 (2026-12-22)

**The syntax sheet: every everyday form of Thunder on one page, each beside the same Python.**

- `thunderSyntax()` in `@skillstech/thunderlang/learn` gives 42 forms in 10 sections, from names and values to queues,
  heaps, and searching. Each form has a short Thunder program, what it prints, the same program in Python, and a link to
  the tutorial chapter that teaches it or the algorithms course module that uses it. Building the sheet runs every example
  on the Thunder engine and stops if one does not print what the sheet says, so a course built on the package always
  shows the syntax of the version it runs. Where Python prints something else (`True`, or a float such as `107.0`), the
  sheet says so.
- thunderlang.dev/syntax shows the sheet.
- Code colors: `Swap a with b` is colored as a statement. `Skip to the next one` and `Leave the loop` are colored as one
  phrase, and the `when` of a one-line condition (`Give "A" when score is at least 90`) as a Thunder word, not a name.

# 2.7.0 (2026-12-21)

**Read Python, Java, C#, or TypeScript as Thunder, and get the same answers in six languages.** A set of Python and Java
solutions and lesson programs in Python, Java, C#, and TypeScript was translated to Thunder, and the same Thunder was run on
the Thunder engine and in Python, TypeScript, C#, Java, Go, and Rust. On every case that ran there were 0 wrong answers, and
every language gave the engine's result. Go and Rust are languages Thunder writes; reading whole Go or Rust programs as
Thunder is not ready. Translation is still beta: a line with no exact Thunder form is refused with the reason, never guessed.

Also new: shorter ways to say common steps (`becomes`, `While`, `For each i below n`, `Swap`), a queue, a list in heap
order, a search by halving, counts in one pass, `thunder security shell`, `thunder debug`, a fourteen-chapter tutorial, and
experimental writing of Rattle. This section is in five parts: the language, translation, fixes, tools, and
[changes callers must know](#changes-callers-must-know).

## The language

### Shorter spellings

**Shorter spellings, the way a person says it.** The old spellings keep working; translations print the new ones.

- `low becomes middle + 1` changes a value a name already has, the same as `Set low to middle + 1`. It works for fields and
  entries too: `node's left becomes nothing`, `board at 1 at 1 becomes 7`. Use `Set … to` for a first value, as for a map
  entry that may be new: `Set counts at word to 1`.
- `While queue is not empty:` is the same as `Repeat while queue is not empty:`.
- `When node exists:` is the same as `When node is not nothing:`.
- `a` on its own is a name, as in code that names two lists `a` and `b`: `Set a to [3, 1]`, `a at 1`, `Give a + b`. Before
  another word it is still the article: `a copy of grid`.
- `For each i below n:` counts 0, 1, … and stops before `n`, the same as `For each i from 0 to n - 1:`. `For each i from 2
  below n:` starts at 2, and `by 2` takes steps. It also counts in a list made from a list: `i * i for each i below 4`.
- `Set rows to n separate lists` makes `n` new empty lists, each its own: `Add 1 to rows at 1` leaves the others empty.
  `n separate sets` and `n separate maps` work the same way, and `n separate ([0] * m)` makes the value `n` times.
- `Swap xs at i with xs at j` trades two values, the same as `Set xs at i, xs at j to xs at j, xs at i`. It works for
  names, fields, and entries.
- Translations print these where Python has `range(n)`, `[[] for _ in range(n)]`, and `a[i], a[j] = a[j], a[i]`. A value
  Python names `_` keeps that blank (`For each _ and weight in pairs:`), where it was `unused` before. A `continue` or
  `break` under one `if` is one line: `Skip to the next one when seen at index s`.
- Translations write `count of xs` (not `the count of xs`), `is below` and `is above` (not `is less than` and `is more than`),
  and no longer write `a_`.

### New kinds of list: heap order, a search by halving, counts, and a queue

**The algorithm stays the algorithm.** Python that uses `heapq`, `bisect`, or `collections.Counter` was read as Thunder that
gave the right answers by walking the whole list: the smallest item of a heap was looked for each time, a binary search
counted every item, and a count was taken again for every word. Three new operations do the work their words say, and
translations use them. Every older spelling means what it meant.

- **A list in heap order** (the smallest first, and no item smaller than the one it hangs under): `Add x to h in heap order`,
  `the smallest taken from h in heap order`, `Remove the smallest from h in heap order`, `Put h in heap order`, and
  `the smallest taken from h after adding x in heap order` (or `before adding x`). Adding or taking compares one path of the
  list: at most 2 × log2(count) comparisons. The items sit where Python's `heapq` puts them, on the Thunder engine and in
  all six languages, so `first of h`, `h at index 1`, and `Say h` give what Python gives.
- **A search by halving**: `count below x in sorted xs` and `count at most x in sorted xs` (Python's `bisect_left` and
  `bisect_right`) make at most log2(count) rounded up, plus 1, comparisons. The count is also the index of the first item
  that is `x` or more (or above `x`). The steps are Python's, so a translation no longer needs an "assumes" line about the list.
- **Counts in one pass**: `count of each item in words` gives a map from each different item to how many times it is there, in
  the order first seen (Python's `Counter`). `counts sorted by value descending` is `most_common()`, ties in the order first seen.
- **Measured, not timed.** Keeping the 500 largest of 1,000 numbers: 5,487 comparisons, as in CPython (it was 250,999). A longest
  rising run of 1,000 numbers: 7,987 (it was 499,500). Counting the items in a range: 19 (it was 2,000). Counting 1,000 words:
  1,000 items looked at (it was 1,000,000). A test counts these on increasing, decreasing, equal, and repeating lists.
- Python read as Thunder: `heappush`, `heappop`, `heapify`, `heappushpop`, `heapreplace`, `nlargest`, `nsmallest`, `bisect_left`,
  `bisect_right`, `insort`, `Counter(…)`, `update`, and `most_common` are translated; reading inside a heap (`h[1]`, a loop, a
  copy) is translated too, now that the list is laid out as Python's. An entry of a sorted map can be read with `at`:
  `(counts sorted by value descending) at 1 at 1` is the most common item.
- A priority queue read from Java or C# takes its smallest item the same way (it searched the list before). Its items
  sit where Java or C# puts them, not where Python does, so going through one or reading inside it is still not translated.
- A translation that used to drop `heapq.heapify(h)` and say `Add x to h` now says the heap steps, so it is three words longer
  for each step. That is the cost of saying what runs.

**A queue: quick at both ends.** Python's `collections.deque` was read as a plain list. The answers were right and the
cost was not: a list's first item leaves by moving every other item one place forward, so draining 32, 128, 512, or
1,024 items moved 496, 8,128, 130,816, and 523,776 of them. Every older spelling means what it meant.

- **A queue** is a row of items that is quick at both ends: `an empty queue`, `a queue of xs`, `Add x to q` (the back),
  `Add x to the front of q`, `the first taken from q`, `the last taken from q` (also `Remove the first from q` and
  `Remove the last from q`). None of them moves another item. The items sit in a ring of slots that is doubled when it is
  full and halved when three quarters of it are empty, so a queue moves fewer than two items for each add or take,
  however many it holds.
- **It reads like a list** (`count of q`, `q is empty`, `For each x in q`, `q contains x`, `q at 1`, `q at index 0`,
  `first of q`, `last of q`, `the sum of q`, `q sorted`, `q as list`) and says its items front first, as a list would.
  It changes only at its ends: `Insert`, `Sort`, `Remove x from`, and setting an item are refused.
- **It keeps what it is given:** equal items are all kept, a queue made from whole numbers refuses a text before the
  program runs, two names for one queue see the same items, and a queue equals only a queue with the same items in the
  same order. An empty queue stops when an item is taken: `The queue is empty, so there is no first item to take.`
- **The same on the Thunder engine and in TypeScript, Python, Go, Java, C#, and Rust.** As a kind: `queue`, or
  `queue of whole numbers` (in a program with a record called `Queue`, the word is the record).
- **The Python reader** reads `deque()`, `deque(xs)`, `append`, `appendleft`, `pop`, `popleft`, `extend`, `extendleft`,
  `rotate` by a written number, `clear`, `len`, `q[0]`, `q[-1]`, `q[i]`, `for`, `in`, `==`, and `list(q)` as queue steps.
  `print(q)` says `"deque({q})"`, which is what Python prints. A deque with a longest length (`maxlen`), `insert`,
  `reverse`, `remove`, `q[i] = x`, and a deque inside an f-string are not translated, and the translation says why.
  Where Python itself used a list (`xs.pop(0)`), the translation keeps the list, in the same words and with the same cost.
- **A list is still a list.** A name of yours called `queue`, `front`, or `empty queue` keeps its meaning, and
  `the first taken from xs` on a list does what it did.
- **The engine counts the items it moves** (`work.moves`), in a list and in a queue. `test/queue.test.mjs` holds a queue to
  two moves a step at 32 to 65,536 items, in order, reversed, repeated, and mixed, and checks that a list drained from its
  front is caught by the same bound.
- Colors for `queue` and `front` in the site, terminal, and editor grammars, only inside these phrases.

### New operations

**Two new built-ins**, the same on the Thunder engine and in all six languages:

- `the binary text of 5` is `"101"`: a whole number written with only 0 and 1 (`-6` is `"-110"`).
- `the greatest common divisor of [12, 18]` is `6`.

**Copies, and the same list.** `x is the same list as y` asks whether two names are one list (`x equals y` still asks about the items).
`a copy of grid` makes a new outer list that still shares its rows; `a full copy of grid` shares nothing, and a row used twice stays one
row in the copy. The same on the Thunder engine and in all six languages; the debugger and `thunder check --sharing` follow them, and the
sharing advice now names the copy to write.

**Positions counted from 0.** `scores at index i` reads and changes the item at a position counted from 0, and nests
(`board at index r at index c`). Positions still start at 1 everywhere else; a value of yours named `index` keeps its meaning.

**`e to the power of x`**, as Python's `math.exp` (and `Decimal(x).exp()`): the same 28 digits on the Thunder engine and in all six
languages. Python's `math.exp` is read as it.

**Steps on the calendar.** `3 days after due`, `1 month before due`, `days from start to due`, and a date's `day`, `month`, `year`, and
`weekday`. A month after January 31 is the last day of February. The same in all six languages. See docs/core.md.

**Dates read as you would say them:** `due is before today`, `paid on is after due`.

**Rounding can be said after the value:** `total / people rounded to 2 places`, `price * 7% rounded to cents`. It means
`round … to 2 places`.

**`list of whole numbers` and `list of dates`** are accepted, like `list of texts`.

**Records are named the way people name several of them:** `list of Activities` and `list of Boxes`, for an Activity and a Box.

**`outcome is passed` means the alternative**, also when a value of your own is called `passed`. Before, that was an error.

**`does not start with` and `does not end with`**, like `does not contain`.

**Lines a data-structures course tried now work:** `vals at r at c` with inputs given no kind reads left to right; `[h with p, h with q]`
is two calls; `the keys of m sorted by value`; and `any x > 4 for each x in xs` says how to ask it (`x > 4 for any x in xs`).

### Programs, screens, and services

**A program can be several files.** `Use "rules.thunder"` gives a file the records, `To` blocks, and kept values of another one. The
same in all six languages, React, and the Thunder engine. See docs/core.md.

**`Open` works with a Python block**, such as a transaction: saved when every step works, undone when one fails.

**What a library opens is closed for you.** `Open sqlite.connect("shop.db") as shop:` works like `Open file`: the connection is
closed when the block ends, also after `Give` and after a failure. Python, TypeScript, C#, Java, and Go. See docs/core.md.

**A screen can ask its server.** `the answer from GET "/api/notes"` works when a button is pressed and in the new `When opened:`.
Each call is sent once, the screen says it is working, and a press keeps everything or nothing.

**Three more boxes on a screen:** `Show a choice "Size" for size from sizes`, `Show a date box "Day" for day`, and `Show a password box
"Password" for password`.

**An endpoint can know who is asking.** `Receive session as optional text from the cookie "session"`, `Set the cookie "session" to
token`, and `Remove the cookie "session"`, with safe settings chosen for you.

**Another service's answer can hold lists and other records.** A record read with `as Session` may have fields such as
`Tags is a list of text` and `Drills is a list of Drills`.

**A field called `Id`, `Type`, or `Filter` is sent by its own name.** Endpoints and calls wrote `"id_"`, because Python has the word `id`
already, and could not read `"id"` from another service. They send `"id"` now, and read both. If something of yours reads `"id_"` from a
Thunder endpoint, change it to `"id"`. Saved lists keep their files as they are.

### Libraries

**Java, Go, and Rust libraries.** `Use "java.lang.Math" from Java as math`, a class `from Maven "<group>:<package>" version "…"`,
`Use "strings" from Go as texts`, a Go module with its version, and `Use "strsim" from Cargo version "0.11.1" as similar`.
Versions are exact, nothing is downloaded by Thunder (it prints the command), and a lock file next to the program keeps
every build the same, offline too. A library of another language is TC412; two versions of one package is TC413. Rust
crates are limited to functions over plain values.

**Methods of what a library gives back.** `Set id to ids.randomUUID()`, then `id.version()`, in Python, TypeScript, C#,
Java, and Go.

**Libraries from 2.6.2 keep working.** `from crates` and `from Cargo` both name a Rust crate, and `Use "<package>" from Go "<module>"
version "v1.2.3"` still names the module of a package inside it. A value a library gives back can be used with its own methods.
As in 2.6.2, `thunder run` gets a missing Java, Go, or Rust package; the first run now also writes a lock file, and a later
download that is not the same is refused. `THUNDER_OFFLINE=1` downloads nothing and prints the command instead.

## Translation: other languages read as Thunder

**Translations that are right, or say that they are not.**

- `if node.children` on a list is `node's children is not empty`, also in `a if xs else b` and for an object that comes
  from a field that starts as `None`. Before, that case printed the list itself where a yes/no is needed, and the
  program stopped when it ran.
- A generator is written as a list only where the file shows that is the same: every value is taken at once
  (`list(g())`, `sum(g())`), or the values are taken one at a time and a later value cannot fail, run forever or change
  anything. Otherwise it stays refused and the reason says why. Before, `for x in values(n): return x` worked out
  every value first, so a later `10 // n` could fail where Python never ran it.
- A Python function that calls a conditional one is conditional too, and `--json` says which function the assumption
  comes from (`"inherited"`). The lines at the top of a file are a caller as well.
- A class nothing in the Core can make (no `__init__` of its own, or one that builds on another class) is named as
  not translated, so the file is not called complete.
- A `print` of a value Python and Thunder write differently says so: `True` and `yes`, `2.0` and `2`, `(1, 2)` and
  `[1, 2]`, `['a']` and `[a]`, a set's order, an object, and a value whose kind the file does not show. Before, only
  `None` was written down, and the others were called exact with no condition. The text Thunder prints is unchanged.

**Fewer brackets.** A translation is printed the way a person would write the line, and every program that
compiled before means exactly what it meant.

- Brackets go where the line reads the same without them: `Set lo, hi to 0, count of nums - 1`,
  `When nums at index mid is below target:`, `Give sum of xs / count of xs`, `2 * node + 1`,
  `For each j from i + 1 to n - 1:`, `Insert key at i + 1 in keys`, and `grid at r at c` for an entry of an entry.
  They stay where a reader could split the line another way: `(prices at 1) * 2`, `xs at (i + 1)`, `(a mod n) + 1`,
  `not (a and b)`, a call next to arithmetic.
- `Give low, high` gives one group, the same as `Give (low, high)`, and `For each x, y in (0, 1), (1, 0):` goes
  through the values written after `in`. Both lines were refused before. A call keeps its commas:
  `Give larger with a, b` is a call with two values, as it always was.
- Translations say `x is not in seen` (not `not (x is in seen)`), `seen at index v is not true`,
  `Increase counts at index i by 1` for `counts[i] += 1`, `nums at index mid` also where the list's kind was worked
  out from how it is used, and `scores at 2 becomes 5` for a position in a list, as for a field.
- `Set` gives a first value and `becomes` changes one, also for an entry. A map entry that may be new stays
  `Set counts at word to (counts at word otherwise 0) + 1`. It reads `becomes` only where the translation knows the
  entry is there: the line above asked (`When word is in seen:`), or the line reads the entry before it changes it
  (`seen at word becomes (seen at word) * 2`). Where Thunder is not sure, it prints `Set`. Both mean the same when run.
- Fixed: a translation could lose the bracket of `m at (keys at i)` when `keys` had no kind written, and then
  mean `(m at keys) at i`. A bracket now goes only when the checked program is the same.

**Translations keep your names.** No grammar changed; a translation now uses what Core already accepted.

- A value with the name of its class keeps it: Python `node = Node(3)` is `Set node to a Node with val 3` (it was `node2`).
  Core tells a record from a value by where it stands: after `a`, `an`, or `new`, in a kind, and right before `with` it is
  the record; everywhere else it is the value. Thunder checks what it printed, and renames the value only in a file where a
  line would be read the wrong way (a value written exactly like the record, or one that holds a function and is called).
- A method a class keeps to itself reads as words: `self._grow()` is `DynArray grow with self` (it was `DynArray_grow`).
  When another function already has those words, the older name stays.
- Fixed: a class with both `next` and `__next__` (or `find` and `_find`) printed two functions, `StepRange next` and
  `StepRange_next`, that the languages Thunder writes spell the same way, so the program did not build. The second one
  now gets a number.
- A name Thunder makes up inside a list it builds in one value is used again, not numbered: two sets compared in one
  function (`a & b`, `a - c`) both read `item for each item in a where …` (the second was `item2`).
- Names still change where a clash is real: two names that differ only in capitals, a value an inner function would
  change, a function with a record's or a value's name, and names that are Thunder words.

**More Python reads as Thunder.** Each of these is translated with its meaning, or with what it assumes written down;
anything else is still refused with the reason (see "Reading and writing are the same language" in `docs/core.md`).

- A generator (`yield`) that the file takes all the values of (`for v in walk(xs)`, `list(walk(xs))`) is a function that gathers them
  in a list. One that is kept to take from later, or that never ends, is still refused.
- `TOMB = object()` is the one record of a kind of its own, and `s is TOMB` asks whether `s` is that very one.
- `@dataclass` classes are records; `a == b` between two of them compares their fields, as Python does.
- A number, a text, `True` or `False` in a class body (`MAX_LEVEL = 8`) that nothing sets again is a value of the file.
- `__len__` is a function; `len(stack)` and `if stack:` call it. Before, `if stack:` of an object with `__len__` or `__bool__` was read
  as "is not nothing", which is not what Python asks: it is now the call, or refused.
- `slow is fast` and `if node:` for objects of a class from another file (one whose fields are read, as `node.next`).
- `if winner(board):` where the function gives text, a number, or a list, or `None`: asked once, with `is not in [nothing, ""]`.
- `bin(x).count("1")`, `n.bit_length()`, `gcd(a, b)`, `max(… for p in parts, default=0)`, `for _, _ in pairs` (the unused name
  no longer says what the others are), and `s = int(s)` followed by `xs[s]`.
- A name that a function inside a loop reads, and the loop sets first, starts as `0` or `""` when it is a number or a text, so the
  translation compiles (`limit + 1` was refused as "nothing plus a number").
- A field called `a` is written `a_`, so `a Heap with a_ []` can be read.

**Python read as Thunder** prints `xs at index i` for a worked-out position, and `a copy of` / `a full copy of` / `is the same list as`
for `copy.copy`, `copy.deepcopy`, `list(xs)`, `xs[:]`, `xs.copy()`, and `is` between lists.

**Translations keep JavaScript's meaning:** text positions count as JavaScript does (an emoji is two), `parseInt` past 2^53 gives
JavaScript's number, and what a translation assumes is marked `# assumes:` in the Thunder it writes. A review sees `7` and `7.00` in
JavaScript as one number.

**Translated comments stay where they were.** A comment after the last line of a function or loop stays in it, and
commented-out code keeps its indentation (a starter whose steps are comments, then `pass`, reads as written).

### Rattle (experimental)

**Thunder writes Rattle, and checks a Rattle contract (experimental).** Rattle is Anthropic's research language: Rust-like
code whose functions carry `requires` and `ensures`. Thunder already read it; now it goes both ways. Thunder never runs
Rattle's checker, and every file it writes says "not checked by Rattle".

- `coreToRattle(core, { claims })` writes a rule and its claims file as a Rattle function: what is given becomes `requires`,
  each claim a named `ensures`. Only what means the same is written; the rest is refused or listed with the reason.
- `coreToRattle(edited, { original, reading })` writes back a Rattle file that was read and edited as Thunder. Only the
  bodies you changed are rewritten. Marks, signatures, contracts, and every function you did not touch stay byte for byte,
  so their proofs still fit.
- `claimsFromRattle(reading)` turns a Rattle contract into a claims file. `thunder prove` then checks it with Z3 on Thunder's
  translation and shows an input that breaks it. That is not Rattle's proof, and the result says so.
- `codeToCore(source, "rattle", { contracts: "checks" })` also checks each need (`requires`) when the program runs, in every
  language Thunder writes. Without the option, a contract stays comments, as before.
- The reader now says `>ℤ` and `≥ℤ` in words.

### Reading code that is not translated

**Readings that were wrong now say the right thing, or say they do not know.**

- A file Thunder has no reader for (a Makefile, a Nix file, a GitLab CI or Azure pipeline, an Ansible playbook, plain YAML
  or JSON, a batch file, any extension it does not know) is no longer read as TypeScript and shown as "0 decisions".
  `thunder read Makefile` says "Thunder does not read Makefiles yet" and how to name a language with `--from`; `readCode`
  gives `language: 'not-read'` with the reason in `notRead`. Pasted text that is plainly a Makefile, Nix, a GitLab CI
  pipeline, or JSON is no longer guessed to be JavaScript.
- `thunder read .github/workflows/ci.yml` on one file is read as a GitHub Actions workflow (before, only a folder read did).
- In shell scripts, `kill -9 $PID` read "Stops the process -9"; it now reads "Stops the process pid at once, without letting
  it finish (signal 9)". `kill -0` checks, `kill -HUP` sends that signal, and `kill 1 2` names both. `pkill -9 nginx` no longer
  takes `-9` for the name.
- `chmod 777 "$f"` read "Lets f run as a program"; a number is now said as the rights it gives ("Sets who may use f to 777:
  everyone may read, change, and run it"). `chmod +x` reads as before. Other modes show the mode.
- `git push --force` dropped the force, and `git push origin --delete old` read "Uploads old to origin". Force, `+branch`,
  force with lease, and deleting a branch are each said. A form Thunder does not read is only named ("Runs git push").
- A `.sql` file of plain `DELETE`, `UPDATE`, `INSERT`, `DROP`, `TRUNCATE`, or `ALTER TABLE` statements read as nothing. Each
  is now listed ("Deletes every row of users: there is no WHERE"); one Thunder cannot say exactly is shown as its code.

## Fixes

**Translations checked by running them: one set of Java and Python solutions, on the engine and in all six languages.**

- Fixed: a translation of `counts.get(s.charAt(i))` (Java) or `counts[s[i]]` (Python with types) printed
  `counts at s at index i`, with the bracket taken out. For an input of no known kind that line means the entry of an entry,
  `(counts at s) at index i`, so the program stopped with "There is no entry for …" when it ran. The bracket now stays:
  `counts at (s at index i)`. Programs written by hand are read as before.
- From Java, `Integer.bitCount(x)` is translated where `x` is known to be 0 or more (`used & 0x3FE`, `Math.abs(x)`): the
  translation writes a small function, `binary ones`, that counts the 1s. A number that can be below 0 is still refused,
  and the reason says so.

**Fixed: a file's own lines went missing when a class kept a field called `a`.** A heap that kept its list in `self._a` had every
function translated, but the lines that make the heap and use it were left out (since `a` became a name, "a MinHeap with a []" read
`a` as the word). They are steps again, in order. Two more things keep this from coming back:

- A word inside a text, a docstring or a comment is no longer taken for a name the functions read, which also kept a file's lines
  from becoming steps.
- A translation says whether it is the whole file: `complete` in `thunder read --as-core --json` (and from `pythonToCore` and
  `codeToCore`) is true only when every function is exact and no line outside the functions was left out. The command says "The file
  is not complete" when lines are missing, even if every function is exact.

**Fixed: a printed `None` is written down.** Python `print(a, b)` where a value is, or may be, `None` prints `None`, and the
Thunder says `nothing`. The translation was called exact with nothing assumed. It now carries
`# assumes: a value that is nothing is printed as "nothing"`, inside a function and above the file's own lines (what
those lines assume was kept in `--json` only, and is now shown in the Thunder too).

**Fixed: parts of a React screen drawn twice.** With two `When` blocks next to each other, a press could leave an old part on the page, or
show one twice. Build the app again to get the fix. On a long page, why a press failed also stays in sight now.

**Fixed: a field named like a record.** With a `Technique` record in the program, `links where technique is wanted` was refused. It now
means each link's technique. A value called `new day` also works in a program with a `Day` record, and a function called `open session` no
longer hides `Open … as`.

**An index that is not there says which indexes there are**, counted from 0: `There is no index 3: the list has 3 items
(indexes 0 to 2).` It said `There is no item 4`, counting from 1, before.

**Your own Python file next to the program** was found by the check, and then not by the run. It is found by both now.

**`thunder test --all-targets` with a library** said a language "agrees" when the Thunder engine could not run the program at all. It
says "not compared" now, with how many tests passed there.

**The right message when an option is not known.** `thunder build --out x File.thunder` read `x` as the file, then called the
program a broken mission. The order no longer matters.

**The line where it stopped.** `thunder ir --check`'s reference named the line of the call when the function it called stopped.
It names the line inside that function now.

**A clearer message** when a call is compared without parentheses: `rank with place is more than 3` now says to write `(rank with place) is more than 3`.

**"I don't know what Worked is"**, one line under `An Outcome is one of:` with `Worked` in it, now says how to make one: `a worked Outcome`.

**Clearer messages and builds.** A crash in a Rust program
built with rustup's Rust names your own line, not Rust's standard library. C# builds in a folder whose name has a `'` in it (the project no longer makes an app host it never used). TypeScript runs
from a Windows checkout with CRLF line ends.

**C#, Java, and Rust apps say where a rule stopped.** An error nobody caught now starts with its Thunder line. Before, C# lost
the failing line, Java printed no stack trace, and Rust printed `Box<dyn Any>` without the message.

## Tools

**See what a shell script changes before you run it.** `thunder security shell deploy.sh` reads a Bash or POSIX shell
script as text and lists what it changes (files it deletes or writes, the network, other machines and services, software
it installs, programs it stops, administrator rights, how it ends), each with its line. It then says what to check first:
`rm -rf "$DIR/"` when nothing checks that `DIR` is not empty (with the path it becomes, and the fix), a value without double
quotes, a `cd` that is not checked, code downloaded and run, `sort f > f`, a missing `set -e`, and ten more. A command Thunder
cannot say anything exact about (`eval`, a command named by a value, another language, a program it does not know) is listed
as not understood, never guessed. The script is never run. `--json`, `--fail-on`, and folders work; `shellEffects` and
`renderShellEffects` are exported. See `docs/shell-effects.md`.

**Step through a program, forward and back.** `thunder debug Ship.thunder` runs it once, then you move through what it
did: over, into, and out of functions, back again, and to lines you choose, with every value and the open functions.
`--with "refund with $50 and 3"` runs one rule and nothing else. `--target python` or `typescript` watches the compiled
code as it really runs, shown as Thunder lines. Going back never repeats a request, a payment, or a file. The VS Code
extension has the same debugger (F5). See docs/core.md.

**Recordings** (`thunder run --record`) now keep every value, so `thunder debug` can open them. Skipping to the next item
or leaving a loop is no longer shown as a failure, and "If this fails" is a step only when something did.

**A crash in your own app, as Thunder lines.** Save what your app printed and run `thunder where crash.txt`. It reads what
Python, Node, C#, Java, Go, and Rust print, and names the Thunder lines and the line of your code that called them. A line
it cannot be certain of (another build, a changed Thunder file) is said to be so, never guessed. See docs/core.md.

**Why a run ended, as data, for graders.** A run that does not finish now carries `stop`
(`thunder-stop-v1`): `{ category, kind, code, operation, message, file, line, reachedFrom }`. The category is one of
`refusal` (the program's own `Stop with`, a `Never` rule, an `Expect`), `runtime-error`, `compile-error`, `limit`
(steps, call depth) and `runner-error`. What a result had before is unchanged.

- `runInProcess`, `recordedRun` and `testInProcess` add `stop` when the run did not finish, and `handled`: each stop an
  `If this fails:` took over, in order. `testInProcess` adds `tests`, one entry for each test with its own `stop`.
- `stopFromText(stderr)` reads the same shape from the sentence the engine and every compiled target print, and
  `isOwnStop(stop)` is true only for the program's own `Stop with`. `engineForCalls(…).tryCall` calls one function
  and gives its value or its stop. All are in `@skillstech/thunderlang/program`.
- For a grader: judge an expected refusal by `category` and `kind`, never by the message. See "For graders" in
  docs/core.md.

**A second opinion on what a program means.** `thunder ir Ship.thunder` shows a program as small steps, each doing one
thing. `--check` runs those steps as the program was written and as the compiler rewrites it, and compares both with each
other and with the Thunder engine. A difference comes with the inputs that show it. It is testing, not a proof. See docs/ir.md.

**An experiment: WebAssembly and machine code.** `thunder experiment wasm|native <file>` writes small decisions (whole numbers,
money in cents, yes/no, fixed texts) with no language in between. What does not fit is left out with the reason, and a number
too big for 64 bits stops instead of being wrong. It can change or go away. See docs/experiments.md.

**Claims about loops.** Say what stays true in every round and what gets smaller, with `"loops"` in a claims file, and
`thunder prove --solver z3` settles claims about the rule for any number of rounds. Your notes are checked, never trusted: a
wrong one shows the round that breaks it. See docs/claims.md.

**Check a proof without Thunder.** `thunder prove … --solver z3 --questions <folder>` writes each question as SMT-LIB, and the
settled ones as Lean theorems with nothing assumed.

**Two workers, a crash, a message sent twice.** `thunder workers Transfer.workers.json` tries every order in which several
workers can take work from a queue, within limits it shows, and checks your rules after every step. A broken rule comes with
a shortest order that breaks it, what it takes (a crash, a second worker, a message sent twice), a file to replay, and a
Thunder test for all six languages. Workers that wait for each other, and work that never gets finished, are told apart from
a broken rule. See docs/workers.md.

**Who changes what.** `thunder check Shop.thunder --sharing` says which functions change the lists, maps, and records they
are given, which only read them, and where two names share one list and a change through one is read through the other,
with how to copy it. You write nothing extra. It is advice: no program is refused. See docs/core.md.

**`thunder build --simplify` does more.** A name set once to a fixed value becomes that value, and a `Set` nothing reads is
left out: only where Z3 proves the function is the same.

**`thunder build` names code whose Thunder file is gone.** After you rename or delete a Thunder file, the Python,
TypeScript, or Rust made from it stays in the folder, and other code could go on using it. The build now says so.

**Reviews in large repositories.** In a Thunder project of more than 300 files, a change could break a test and the review said
nothing. It reads up to 3,000 now, the tests first, and says when it left files out. When more files share a name than a
review reads, the ones that import the changed file come first, not the first ones in the alphabet.
`node compiler/scripts/large-repo.mjs` checks 26 changes in 20,000 files against the same changes in a small repository, and
60 edits built in place against clean builds.

**Move a rule into Thunder, and back out.** A new guide and a running example, in Python and TypeScript: the old code answers
until you say otherwise, both are compared, and going back is one setting. See docs/move-a-rule.md.

**Compare a rule an app has with the same rule in Thunder**, beside the app: `tools/pilot` in the repository (not in the npm package).

**Learn Thunder: a tutorial in fourteen chapters** (`docs/learn.md`, on the site under Docs), from a first line to a small
project, for new programmers and for people new to Thunder. Each chapter has examples with what they print, a question
to answer before running, a common mistake with Thunder's message, and an exercise with an answer. A test runs every
example on each release and checks that it prints what the chapter says.

## Changes callers must know

Programs written for 2.6 keep their meaning. These are the places where code that calls Thunder, or reads what it
writes, can see something different.

- **A file Thunder has no reader for.** `readCode` gives `language: 'not-read'`, no items, and the reason in `notRead`.
  Before, such a file came back as TypeScript with 0 decisions. `thunder read` on one exits with code 2.
- **Why a run ended.** A run that does not finish carries `stop` (`thunder-stop-v1`) from `runInProcess`, `recordedRun`,
  and `testInProcess`. What a result had before is unchanged. Judge an expected refusal by `category` and `kind`, not
  by the message.
- **More `# assumes:` lines.** A Python `print` of a value Python and Thunder write differently (`None`, `True`, `2.0`, a
  tuple, quoted text in a list, a set, an object) is now marked `# assumes:`, also above the file's own lines, and the
  function is `"conditional": true` in `--json`. A function that calls a conditional one is conditional too. Before,
  these were called exact with nothing assumed. The text Thunder prints is unchanged.
- **Claims about a `.rt` file.** A claims file about a Rattle file no longer assumes 32-bit whole numbers. A whole
  number has the size Rattle gives it only where the claims file says so with `"from"` and `"to"`; claims made by
  `claimsFromRattle` give each fixed-size number its range.
- **Generators.** A Python generator is written as a list only where the file shows that is the same; otherwise it is
  refused with the reason. Released versions refused every generator. Builds of 2.7.0 made before this release
  gathered every generator whose values the file took, so a program one of those builds translated may be refused now.
- **`Set` and `becomes` in translations.** Translations print `becomes` for a change and `Set … to` for a first value,
  along with the other shorter spellings (`While`, `exists`, `is below`, `count of`, fewer brackets). Both mean the
  same when run, and the old spellings still compile, but a tool that compares translation text will see new text.
- **New helper names in generated Python.** The Python runtime has new helpers (`take_heap`, `count_each`,
  `binary_text`, and others). A name of yours that would be spelled the same is written with a trailing underscore:
  a function `take heap` is `take_heap_` in the generated Python. Change any Python of yours that imports it by name.
- **Fields called `Id`, `Type`, or `Filter`** are sent as `"id"`, `"type"`, and `"filter"`, not `"id_"`. Thunder reads
  both; change anything of yours that reads `"id_"` from a Thunder endpoint.
- **The message for an index that is not there** counts from 0 and names the indexes there are. It said
  `There is no item 4` before.

# 2.6.2

Thunder programs can now call public static Java methods from Maven libraries, exported Go functions from
Go modules and Rust functions from crates. Python modules, npm packages and .NET or NuGet libraries keep
working on their existing targets.

Use an exact package version and select its target. `thunder build` writes the dependency manifest.
`thunder run` and `thunder test` use the native tools and may fetch third-party code. Start with text,
yes/no or whole numbers that fit the function. [Examples and limits](https://thunderlang.dev/docs/core#libraries).

A mismatched target stops with TC412. Two different versions of one direct dependency stop with TC413.

On Python 3.10, `Say -1 is nothing` now prints `no` without a warning.

# 2.6.1

Answers that were wrong, fixed. Some programs that gave a wrong answer now give another one, or stop and say why; each
kind is listed here.

**A comma in a number.** `"12,5" as money` was $125.00, and `"1,23" as number` was 123. A comma is now read only between
groups of three digits (`1,234`); anything else stops and says how to write it.

**Yes is not 1.** `true is in [1, 2]` was yes, and `true` found the key `1` of a map. Yes/no now equals only yes/no, in
every language. A map or set that already has the key `1` refuses `true` as another key (and `0` refuses `false`).

**Names and nothing.** A record shows its fields as you wrote them (`type`, not `type_`), and a function that ended
without `Give` shows `nothing`, not `None`.

**A rule and the code made from it answer the same.** A missing input (also one inside a record, like `user.vip`) has no
value, and never counts as yes. Text is compared with a number only when it is that number.

**Reading code.** A condition with `and`, `or`, and `not` keeps its grouping, and a review compares the answer with its
kind, so `"1"` becoming `1` is a change. When a claim was already broken and a change breaks it in more cases, `thunder
review` says so, and the change is blocked if the claim asks for that. Before, it was waved through as already broken.

**Translation never drops a value it was given.** `xs.indexOf(v, 1)`, `s.endsWith(t, n)`, `s.startsWith(t, n)` and the
others are translated with every argument or refused with the reason. `parseInt(s, 16)` is refused: Thunder reads whole
numbers in base 10 only. `~~(7 / 2)` is 3, and `Math.floor(n / 2 / 2)` is rounded once, at the end.

**"Exactly" is said only when it is.** A function that holds only while something is true says so: in the summary, under
the function (`# assumes`), and in `--json` (`"conditional": true`). `exact` keeps its meaning.

**Rule order.** A rule that compares two inputs (spend is at least budget) is tried with real numbers, so the example
shows them and more overlaps are found.

**Lessons** say what is different about your output: a capital letter, a space, a line too many. **Names** such as
`Set in stock to 3` now say which word a name cannot contain.

Generated Python that uses a value as a map key or compares it, when its kind is not known, does one more check there:
a loop that only updates such a map can take about twice as long.

Docs: numbers are exact up to 28 digits; a longer result is rounded there.

# 2.6.0

**All 113 tests pass, and one amount is still wrong.** `node examples/verification/one-amount.mjs` hides one line in the code
Thunder wrote: exactly $7.31 says it went through, and no money moves. Every test passes. The proof finds the amount and the
line, in all six languages. The home page lets you look for it yourself.

**A wrong answer, fixed.** When an input had no kind, the function could set it to a map, and it was given a list, `items at 1`
gave the second item, in every language. It gives the first one.

**Parts of a React screen drawn twice, fixed.** With two `When` blocks next to each other, a press could leave an old part on the
page, or show one twice. Build the app again to get the fix.

**Thunder reads Rattle**, Anthropic's research language: Rust-like code whose functions carry contracts. `thunder read`
says each function's contract in words (what it needs, what it promises), types show what is always true of them, and
`thunder review` marks a broken promise or a new need as a risk. A contract is shown as what the code claims: Thunder
does not check Rattle's proofs. `--as-core` prints simple Rattle functions as Thunder and refuses the rest with the
reason. The language is found from the file name (`.rt`) or from the code itself.

**Claims, proved for every input.** Say what must always be true of a rule in a small file beside it, in Thunder words:
"when answer is "approve", amount is between $0 and $100". `thunder prove Refund.claims.json` tries it on edge cases;
with `--solver z3` (Z3 is a program you install yourself) it is settled for every input. A claim that breaks shows an
input that breaks it, run again in Thunder, and the test to keep. Rules in Thunder, Python, TypeScript, and the other
languages Thunder translates. `--same-as` proves two versions of a rule answer the same. Anything not settled is
Unverified, with the reason, and exits 3. See docs/claims.md.

**Reviews check your claims.** `thunder review` checks every claims file on both sides of a change. The claims from before
the change decide, so a change cannot lower its own requirement. `"enforce": "block"` makes the review fail.

**A broken claim says what happened to the amounts.** "This change takes $10 from sender and adds $9 to recipient"
instead of a whole record, with an amount people use when one breaks the same claim.

**A wrong answer is followed back to its line.** `thunder prove X.claims.json --built generated` runs the code you built
before and, where it answers differently, shows the input, both answers, the claim it breaks, the line in that code, and
the Thunder line it was made from. It says which is at fault: the rule, a change made to the code, or Thunder itself.
Rules that give a thing with fields can now be run in every language (`--all-targets`). `--try` adds an input of yours.

**The generated code itself is proved, in all six languages.** With `--solver z3`, `--all-targets` and `--built` now also
read the code back with a reader of their own and ask whether any input at all gives another answer than the rule. A
change that goes wrong for one amount only, and passes every test, is found, run, and shown with its line. Code the
reader does not know is never guessed at: it stays Tested, with the reason. The small runtime next to the code is
trusted, and the result says so. See docs/claims.md.

**Checks that could pass by mistake no longer do.** A passing property test cannot stand in for another claim. A property
whose inputs were all skipped now fails and says why, so a test of yours that checked nothing may start to fail. A
missing engine file is reported at once. `thunder conform --show-inputs` prints the inputs that were used.

**The same change always has the same evidence id.** The id of a `behaviour.compared` event came partly from how many
inputs were tried, so a busy computer gave the same change another one. It now comes from the change. Ids made by
earlier versions are different.

**An optional input in an example is run as it was given.** Before, an example with an optional money input was left out of
the languages' tests. A rule that stops with a message must now stop with that message in every language.

**Large reviews are about three times faster.** Files are read from git many at a time and read by Thunder once.

**Other tools can run the whole review.** `reviewGit(base, head, paths, { cwd })` from `@skillstech/thunderlang/review`
(ESM and CommonJS) gives what `thunder review --format json` gives.

**Reviews see changes whose effect is somewhere else.** `thunder review` now follows a named limit (`LIMIT = 100`) into
every rule that uses it, also in files that did not change, and shows the answer that moved. Renaming a Python input
that callers name (`refund(amount=100)`) is no longer called "only the form": each call that breaks is listed. A rule
that reads as a permission and now lets more through is a risk, with every newly allowed case. Examples use whole
numbers when there is one.

**Values that may be nothing can be used once you ask.** After `Give $0 when d is nothing`, or inside `If d is not
nothing:`, Thunder knows the value is there, so `d + $1` works. Before, it was always refused.

**Files that always close.** `Open file "log.txt" to write as log:` closes the file once, however its block ends, on the
Thunder engine and all six languages. Using it after it is closed, closing it twice, or keeping it somewhere else is found
before the program runs. A function says whether it reads, writes, or also closes the file it receives.

**`thunder check --strict`** points at each place where a program can stop and nothing says what to do then.

**`thunder test --all-targets` for programs** runs your tests on the Thunder engine and in Python, TypeScript, C#, Java, Go,
and Rust, and shows any test where a language answers differently. A language that is not installed is said to be
unchecked, never counted as agreeing.

**`thunder prove` on the code you ship.** `--replay` runs a broken example in your own Python, TypeScript, or JavaScript
function, `--all-targets` runs the rule in all six languages on the same inputs, and `--save-test <file>` keeps the example
as a test. Nothing of yours runs, and nothing is written, unless you ask.

**Callers keep the promise.** When a claims file says what a rule is given, every function in the file that calls the rule is
checked: can it call with something else? **Libraries are assumed, never proven**: `"assumes"` says what a call answers and
who says so, the rule is checked for every such answer, and the result lists it.

**`thunder review` is quiet about safe edits.** A condition turned around, a number given a name, a step moved to a small
function: when Thunder can show the function answers the same for every input, it says so in one line, instead of asking you
to check. A changed answer is still always shown.

**Python's `0 <= amount <= 100` reads "amount is between 0 and 100".** Before, it read "0 is at most amount is at most 100",
and a `not` in front of it could look as if it covered only the first half.

**A new lesson, Break a rule** ([thunderlang.dev/learn/prove](https://thunderlang.dev/learn/prove)), and a guide to
[piloting one rule](https://thunderlang.dev/docs/pilot-a-rule) in a service you already have.

**AI agents can check claims** with the new `intent_claims` tool (`thunder mcp`). They get an input that breaks the rule, and
are blocked if they change the claim instead of the rule.

**`thunder build --simplify`** writes simpler conditions, only where Z3 proves the function is still the same.

**`with $1, $2, and $3`** works when you hand values to a function.

**What Thunder checks, and what it doesn't**: a page with how far each check goes and the test that shows it
(docs/what-thunder-checks.md).

**Problems explain themselves better.** A missing case in `Depending on` shows where that alternative is written, and
editors offer to add it with a hole to fill in: Thunder never decides what happens. The line of a file's `Close` is shown
the same way, in the CLI, editors, and `--json` (`related`, `fix`).

# 2.5.0

**Translating existing code is now marked beta.** The Thunder language stays stable. Run a translation beside your
original before you rely on it.

**Fixed: more code that was translated wrongly without a warning.** We now check the translators with thousands of
random programs, each run in its own language and in Thunder, and an independent AI review wrote about 1,000 more to
look for mistakes. These came out wrong in 2.4.1 and are now right, refused with the reason, or named as something taken for
granted:

- **Python**: parts counted from the end with a name (`xs[-n:]`, `xs[:-n]`, `xs[-n]`); a loop over one list or another
  (`for c in p if b else q`); `(-1) ** 2`; `round(abs(x))`; `a or b or c`; `sorted(xs)[:0] or [0]`; sets compared
  with `<=`; `x.pop()` beside an input named `last`; inputs named `it` or `end`; the spaces at the start of lines in
  triple-quoted text; items changed in the list a loop goes through
- **Java**: `remove(Integer.valueOf(1))` took out a place, not the value; a queue made from a list without repeats was
  empty; `%` by a negative number; a `TreeMap` or `TreeSet` kept as a `Map` or `Set` lost its order; objects sorted by
  their own `compareTo`; a `StringBuilder` given to another method; `a[st.pop()] = st.pop()`, where the place is worked
  out first; sets of arrays; a stream used after its list changed
- **C#**: a stack read in order; parts counted from the end (`xs[1..^n]`); `%` by a negative number;
  structs and tuples that are changed after they are copied; `SortedDictionary` values; `First()` of a stack or of a
  map's keys; the length and copy of a grid; a query used after its list changed
- **TypeScript and JavaScript**: `counts[w] || 0` and `if (seen[x])` on an object used as a map stopped at the first new
  key; `a[st.pop()] = st.pop()`; sets of arrays; a list changed inside its own `forEach`

If you translated code like this with 2.4.1 or older, translate it again.

**Code that builds on earlier code.** `thunder read search.py --as-core --uses node.py` translates a file together with
the functions, classes, and constants it needs from other files. In code: `codeToCore(source, language, { earlier })`.

**Functions kept as values.** `the function double` is a function you can keep, pass on, and call. Lambdas, `Func` and
`Predicate`, the interfaces of `java.util.function`, and method references translate to it.

**Translations keep your comments**, beside the lines they describe. A value between two others is said
once: `1 <= x <= 10` becomes `x is at least 1 and at most 10`.

**When one line cannot be translated**, the other lines a file runs still are.

**`thunder read`** says `n % 10` as "the remainder of n divided by 10" and `n // 10` as "n divided by 10, rounded down".

# 2.4.1

**Fixed: three kinds of code were translated wrongly without a warning.** They are now right, or refused with the
reason:

- **An order that was passed in** was replaced by the plain order: in Java `by.compare(a, b) > 0`,
  `new PriorityQueue<>(by)`, and `new TreeSet<>(by)`; in C# `new PriorityQueue<…>(by)`, `OrderBy(x => x, by)`, and
  `Contains(x, comparer)`. These are refused now.
- **One value taken out of a list by its place** gave the whole list. In TypeScript and JavaScript `const [a] = p`,
  `for (const [a] of ps)`, and `ps.map(([a]) => a)` now give the first value. In Python `[a] = p`, `(a,) = p`, and
  `for a, in ps` are refused.
- **C# sets made with a comparer** (`new HashSet<string>(xs, StringComparer.OrdinalIgnoreCase)`) lost it. Refused now.

If you translated code like this with 2.4.0, translate it again.

# 2.4.0

**Real programs translate.** `thunder read <file> --as-core` now translates whole programs in Python, Java, C#, and
TypeScript: lists, maps, sets, queues, priority queues, classes, orders, inner functions, and the lines a file runs when
it starts. On a real course of 406 coding tasks, 381 Python and 382 Java solutions translate whole, up from 9 and 10.
Of its 106 lesson programs per language, 71 in TypeScript and 67 in C# do. Every one that can run was run beside the
original. What Core cannot say is still refused, with the line and the reason. [The numbers, and what is
refused](../docs/core.md#from-other-languages-java-javascript-typescript-c-go-rust-ruby-and-swift).

**New words in Thunder Core**, the same on Python, TypeScript, C#, Java, Go, Rust, and the Thunder engine:

- lists made from lists (`x * 2 for each x in nums where x is more than 2`), `for any` and `for every`, parts of a list
  (`items 2 to 4 of nums`, `the last 2 of nums`), `reversed`, `numbered`, `paired with`, `sorted by (…)`, `Sort nums descending`
- sets (`a set of nums`), groups (`(1, "b")`), and several names at once (`Set a, b to b, a`)
- taking items out: `the first taken from nums`, `the smallest taken from nums`
- `Leave the loop`, `Skip to the next one`, and loops that count down or in steps
- functions inside functions, and `is the same one as`
- `x rounded down`, `x rounded up`, `the whole part of x`, `the remainder of a / b`, powers, bits, `infinity`

**Fixed.** A list used as a key could be mistaken for another list when an item's text looked like the join of two
others.

# 2.3.1

**The decision case check stays fast.** It now stops at a work budget (cases times rules, about 100 ms) and says so
(`IL-DEC-008`), because the editor's language server checks on every keystroke: a 300-rule decision took about half a
second per check before. Ordinary decisions are unaffected.

# 2.3.0

**`thunder check` tries every case of a decision.** When each condition compares an input with a fixed value, the
answer can only change at those values, so Thunder tries each one, a value on each side, a value between each pair and a
name no rule uses, then reports with a real example: a rule that lets through a case a later rule would refuse
(`IL-DEC-005`, warning), a rule that never applies (`IL-DEC-006`), a case no rule covers when there is no default
(`IL-DEC-007`), and, as a quiet note, the overlaps where rule order decides the answer (`IL-DEC-009`). An overlap a test
already pins is a note naming that test, not a warning. A condition that does arithmetic or compares two inputs says
so (`IL-DEC-008`) instead of claiming every case was tried. Every example is run again through the decision runtime
before it is shown, and missions written in sentences are quoted back in their own words. New: `findDecisionCases`.

**Break my rule, on thunderlang.dev/try.** Edit a refund rule, or make one of three mistakes people and AI assistants
really make (move the member rule to the top, delete the default, add a rule below one that already covers it), press
Check, and Thunder shows the case that breaks it. It runs the same check as `thunder check`, in the browser.

**Tutorial.** "Check, test, and verify" now teaches that `thunder check` finds the case that breaks a decision, with a
new question whose answer the compiler works out.

# 2.2.0

**Experiences and patterns in sentences; kinds read as in programs.** `Experience: Upload study material` (with
`Actor …`, `Journey HappyPath:`, `State Empty:` and its `Explain`/`Offer`/`Preserve` lines, `Responsive:`, `Accessible:`,
`Follows …`) and `Pattern: Recoverable upload` are read like `Mission:`, and `thunder upgrade` writes older experience
files this way, meaning the same (UploadStudyMaterial is converted). Kinds you can't count take no article, as in
programs: `Receive total as money and memo as text`, `paid as yes/no`, `count as a whole number`, `order as an Order`;
an older `as a Money` still reads the same.

**Services, events and APIs in sentences; no profiles to declare.** `Service: Billing service` (with `Owns …`,
`Consumes …`, `Publishes …`, `Database: …`, `Owner: …`), `Event: Invoice created` (`Published by …`, `Consumed by …`,
`Payload: an InvoiceId and total as Money`, `Guarantee …`) and `API: Create invoice` (`POST /invoices`, `Needs …`,
`Errors …`, `Receive …`, `Give …`) are read like `Mission:`, and `thunder upgrade` writes older service, event and API
files this way, meaning the same. A mission in sentences no longer needs `Use product` and the like: the compiler works
out its profiles from its words (a persona or metric is product, a capability system, and so on); a `Use` line still
works and wins, and `thunder upgrade` drops it when the worked-out profiles are the same. The two example files whose
service and event blocks sat at the left edge (so the compiler dropped them as unknown blocks) are nested and read in
full.

**One Thunder language: missions are written in Thunder's sentences.** A mission is now written the way a program is:
`Mission: Refund once`, `Goal: …`, `Receive order as an Order`, `Give an Invoice`, `Guarantee …` with `because …` and
`Checked by …`, `Never …`; a decision is a `To` that gives an answer for each case (`Give Reject when not order
approved`, then `Give Refund`), and each example is a `Test "…":` with `Expect … to be …`. Conditions use Core's
words (`is at least`, `is not`, `and`). A mission adds eight words to Thunder (Mission, Goal, Why, Needs, Guarantee,
Never, because, Checked by); every other line is a sentence a program could have. The compiler reads a sentence line
by line into the same mission, so every check, test, proof, review, and generator works unchanged, and diagnostics name
the line you wrote. Missions in the older lowercase form keep working unchanged, and both forms can be mixed in one
file. `thunder upgrade <file|dir> [--write|--check]` rewrites older missions in sentences, keeps every comment, and
keeps a block in the older form only when no sentence means exactly the same; every example and doc mission was
upgraded with it, each checked to mean exactly what it meant. `thunder init` writes a sentence mission. A decision rule
without a name now matches when it runs (it was skipped, and the default answered); it is known by its place,
`rule 2`. Spec-2 §3.7, docs/language.md, and the tutorial teach one language; the syntax overview keeps the older
form.

**The language break test: fourteen fixes, the same on the engine and every target.** A program that adds to a list
while it walks it with `For each` now ends: the loop walks the list as it was when it started (Python, TypeScript, C#,
Java, Go and Rust used to keep going, or crash). `round 1250 to -2 places` is 1300 (whole numbers were left as they
were), and zero is never shown as `-0`. A name that is only `_` compiles to Java and Rust; text with direction-changing
or invisible characters builds as Rust; text over 65,535 bytes builds as Java; and a long program (thousands of steps)
compiles without a stack overflow, its Java `main` split into methods under javac's size limit. An over-deep line is
named by its brackets, not by its length. A function that calls itself too deeply says so plainly (TC512), with
"line 3, 995 times over" instead of a thousand "then line 3". A file that is empty or holds only notes is an empty
program. A byte order mark at the start of a file is ignored. `read file` given a folder says it is a folder; the
command line says a folder, a path through a file, or an unreadable file in words instead of a stack trace, and a
`Use` of a Python module that is not installed is a Thunder message naming the line (TC508), not a traceback.
`thunder format` (and `--check`) refuses a binary file and a file with a line it can't read, and fails, instead of
passing it. Misspelt block words get "did you mean" (`Wen` → `When`, `Fro each`, `Otherwse`, `Repaet`; two swapped
letters count as one slip), and `say frobnicate with 1` names the missing "To" block instead of stopping at "with".

**Read any pasted snippet.** The site's "Try it" box (and `readSnippet` in compiler/src/snippet.mjs) reads what people
actually paste: a two-line script, a loop, a bare `switch`, a Markdown answer with ``` fences, or not code at all. It
names the language from the words only that language writes (95.8% right on a corpus of 1,481 pastes in 15
languages; 55% before), says when that is a guess and offers the others, points out lines to check (brackets and text
that never close, `if (x = 1)`, a loop header after `if`, a Python block without its colon, an `end` or `fi` missing:
every broken paste in the corpus, and no false alarm on the 1,250 that work), and reads top-level statements as
steps, with every line number the line that was pasted. It also says what a snippet declares (records and their
fields, named sets of choices) and what a SQL query does ("Reads name from customers, only where country is 'CA'").
JSON, HTML, YAML, prose, and binary contents are named instead of read. A switch with thousands of cases is read in
linear time; a run of nested template strings no longer overflows the editor colors.

**Secrets in Thunder Core, and calls that sign in.** `Set key to the secret "PAYMENT_KEY"` reads an environment
variable while the program runs, and `the answer from POST "https://…" with charge using key` sends it as the call's
sign-in (`Authorization: Bearer`), or `using key in header "X-Api-Key"`. Nothing else can carry it: the checker refuses
saying it, putting it in text, converting it, joining it, sending it as data, stopping with it, an endpoint giving it
back, and a test expecting it to be a value (TC307). `key is expected` compares in constant time. A call that sends a
secret is not redirected, a service that quotes it back is shown `[secret PAYMENT_KEY]`, and a secret that is not set
stops the program and names it (TC511). The same on Python, compiled TypeScript, and the Thunder engine; other targets
refuse it for now (TC411). Thunder Trace marks which calls sign in, never with what.

**Yes/no facts read as people say them.** `is_member` is "is member" / "is not member" and `has_late_book` "has no
late book", not "not is member" or "it is is member". A limit whose number stayed but changed sides (`<= 7` became
`< 7`) says so: "at 7 days late, the limit … changed sides". Reviews compare a rule across languages too (Python
against Go), which the Thunder Challenge page uses.

**A review says when a rule starts (or stops) asking about a fact.** Adding `if is_member:` to a rule used to stop at
"they need different facts"; both versions are now run on cases over every fact either one uses, and the review says
"now also depends on is member", with a case where the answer changed. A moved limit is said in words true for every
number: `total >= 50` becoming `>= 75` reads "5.99 is now for less than 75 (was less than 50)", not "up to 74".

**Pasted TypeScript reads as TypeScript.** Code with no file name that types its inputs (`withinWindow: boolean`)
was taken for Java, because Java also says `boolean`; `name: type` and `export function` now mark TypeScript first.

**`thunder security crypto`: find the cryptography in your code.** Reads Python, JavaScript/TypeScript, Java/Kotlin/
Scala, C#, Go, Rust, Ruby, PHP, C/C++, shell, settings files, keys, and certificates, and says for each use what it is,
whether it is weak today or breakable by a future quantum computer, why, and what to move to (ML-KEM, ML-DSA, SLH-DSA,
through maintained libraries). Reports in plain words, JSON (`thunder-crypto-v1`), SARIF 2.1.0 for code scanning, and
a CycloneDX 1.6 cryptography bill of materials checked against the official schema. Exceptions need a reason and can
end on a date (`thunder-allow TL-CRYPTO-201: …` or `.thunder-security.json`). Offline, no AI, nothing is run, and a
report never contains code or key material. `thunder security explain <rule>` explains a rule. See docs/security.md.

**Python yes/no reads plainly in Core.** `if express:` prints as `Set cost to cost * 2 when express`, not `when
express is true` (Core still checks that express is yes/no while it runs, as before, on every target), and an input
or local named `is_member` prints as `member`, unless the function already has a `member`.

**Shorter Thunder Core, written the way a person would (experimental).** `To grade with score:` names the inputs on
the `To` line, the way a call gives them, instead of a `Receive` line. One line can carry its own condition: `Give "A"
when score is at least 90`, `Stop with "insufficient funds" when amount is more than balance`, `Set cost to cost × 2
when express`, and `Give "F" otherwise` belongs to the line above it. `×` and `÷` are `*` and `/`. A line is read this
way only when it does not read as written, so every program keeps its meaning. `thunder read --as-core` prints these
forms; running each original and its Core on the same 551 inputs still gives identical results in all eight languages.

**Readings that read like a table.** Short answers come first, lined up, with what leads to each beside it:

```text
── Grade
  A   when score is at least 90
  B   when score is at least 80
  F   otherwise
```

A single answer is said alone ("The sum of price times qty over items"), with no "Gives back". New in words: `x.map((u)
=> u.name)` as "each user's name" (it said "one for each item"), `email.includes("@")` and Python's `"@" in email` as
"email contains "@"", `Math.max(...nums)` as "the largest of nums" (it said "the result of max"), `nums.length === 0`
as "nums is empty", a returned choice (`member ? price * 0.8 : price`) as two answers, and a yes/no name (`is_member`)
as "member".

# 2.1.6

**Everyday Python and JavaScript read shorter than the code.** 28 everyday functions (grades, totals, searches,
averages, withdrawals, fizzbuzz) are now a test: each reading must say what it does, show no code, and be no longer
than the code (one exception, fizzbuzz in Python, where `n % 15 == 0` is shorter than "n is a multiple of 15").
27 of 28 pass; before, 9 showed lines of code. New in words: arithmetic given back ("balance minus amount") in every
language except where `+` may join text (JavaScript, PHP) or `/` rounds down (Ruby); Python's `sum`, `max`, `min`,
`any`, and `all` over a list or generator ("the sum of price times qty over items", "whether any invoice's days late
is more than 30"); averages ("the average of nums"); word counts, with JavaScript's catch ("the number of words in
text (1 for empty text)"); and a search by hand (`for u in users: if u.id == id: return u`) as "the first item in
users whose id is user id, otherwise nothing". Every answer after the first says "Otherwise, if" (no legend needed),
answer lines drop "gives back", general error types (`ValueError`, `Error`) leave only their message, `n % 3 == 0`
reads "n is a multiple of 3", and a function that builds its answer step by step says those steps ("Sets cost to
weight times 2, plus 5", "If express is set: doubles cost") instead of "Gives back cost".

**Shorter readings: Thunder is never meant to be longer than the code.** `thunder read` says an else-if chain as
"If … / Otherwise, if … / Otherwise", never "If it is not true that …, and …"; a yes/no answer as one line ("Gives
back whether age is at least 18"); a list question with its test ("the first item in users whose id is id", "the
items in orders whose total is more than 10"); and a sum as one ("the sum of price over the active items in items").
Answers written in capitals keep them ("A", not "a"). The header, legend, and footer are shorter, and the legend
only appears when it is needed. Across the language fixtures the reading went from 45% longer than the code to 7%
shorter, and a test now holds it there. In `--as-core`, each function's assumptions are one short line (`# assumes:
items is a list; score is a number`) instead of one long line each, repeated on stderr; a yes/no value is no longer
followed by `is true`; and checks stop with short messages ("Line 23 (Java): too big for an int"). Core output is 21%
shorter, and the round trip is unchanged in all eight languages.

**Read Java, C#, JavaScript, TypeScript, Go, Rust, Ruby, and Swift as Thunder Core.** `thunder read <file> --as-core`
(or `--from <language>`) prints a file as a Core program. A function is printed only when the Core means exactly what
the original does; anything else is kept as `# Not translated (line N): why` with a `Stop with`, and every assumption
is written as `# assumes …`. Methods with their objects, list filters and checks (`filter`, `Where`, streams), Rust
`match`, null and empty checks, Go `append`, and C# properties are read. Measured by running the original and its Core
(compiled to Python and to TypeScript) on the same inputs: 0 differences in C#, Java, Go, Rust, JavaScript, TypeScript,
and Ruby; 2 in Swift, on accented letters, written as an assumption. Real code is mostly not exact yet (async code,
frameworks, and libraries Core doesn't know are refused, by design): see "From other languages" in docs/core.md.

**Whole-number division in Thunder Core words.** `a / b without the remainder` drops the fraction, toward zero
(`-7 / 2` is `-3`, as Java's, C#'s, Go's, and Rust's whole-number `/`). `a / b rounded down` rounds toward the smaller
number (`-7 / 2` is `-4`, as Python's `//` and Ruby's `/`). Both take whole numbers and give a whole number; a decimal,
money, or text is refused before running (TC305) or stops while running (TC506), and dividing by zero stops with
"You divided by zero." (TC501). Every target agrees: the Thunder engine, Python, TypeScript, C#, Java, Go, and Rust.
Plain `/` is unchanged and still exact, and `rounded`, `down`, and `remainder` are still free to use in names.
`thunder read --as-core` now writes these words for Java, C#, Go, Rust, Python `//`, and Ruby `/`, so the sign checks
it used to write in front of those lines are gone.

# 2.1.5

**`thunder read` speaks plainly, and beginner lessons and a working app are in the package.** Nothing changes for existing programs.

- **`thunder read <file>` reads the whole file in plain words**, brief first: what the file lets people do (each web
  request or function, with its author's comment), the fixed values it uses, and a yes/no diagram for each action in
  which every answer is named (`✗ Stops: 403 Forbidden: "Only owners and admins can invite"`). `--steps` shows every
  step; `thunder read <folder>` gives a table of contents in plain words. A step Thunder can't put into words is shown
  as code, marked `?`. `--list` keeps the old list and `--json` is unchanged. On 8 real route files, statuses and
  messages named went from 21% to 92%, and raw-code lines from 499 to 112.

- **Six beginner lessons** (`@skillstech/thunderlang/beginner`): show a message, name a value, choose a path, reuse a
  rule, check an example, and recover from an error. `beginnerJob()` runs an answer with a 1,000-step limit and says
  whether the lesson's task is done; a refusal names the line and the word that is outside the lessons.
  React (`/react/beginner`) and React Native (`/react-native/beginner`, optional `react-native` peer) show them the same
  way.
- **The supply-planner workshop** (`/workshop`, `/react/workshop`, `/react/workshop.css`, `/workshop-worker`): run the
  app's screen, follow one call step by step, add tests with a design recipe, and compare a change on boundary cases.
  Each run is in its own worker with a time limit, and a newer run stops the older one.
- **One color legend** (`/code-meaning`): action, name, value, calculation, text, decision, kind, and note, shared by
  the lessons, the editor, and the docs. `yes` and `no` are both values; `less than` is colored like `<`.
- **The engine can stop after a number of steps** (`runInProcess` and `testInProcess` take `steps`), with the message
  "Stopped after reaching the execution limit".
- **Error messages no longer end in a space** after the `[TC…]` code is removed.

# 2.1.4

**Reading is faster, and adding to a list says what is added.** Nothing else changes for programs.

- **Reading takes about a quarter less processor time** than in 2.1.3, and about a tenth less than in 2.0.0 in all:
  JavaScript 40% less, SQL 30%, Swift 25%, most others 10 to 25% (PowerShell, shell, and R: about the same). The readings are the
  same, byte for byte, with the faster reader as without it, on 19,642 checked.
- **"Adds to lines" names what is added**, by its kind when it can't be said in words: "Adds a text to lines", "Adds the
  values of a list to lines", "Adds a value to lines". `+=` too: "Adds a worked-out value to total".
- **`...(x)` keeps its three dots.** One was lost while reading, so some lines were shown as code or with `..(`; they now
  read like any other spread ("Works out parts").
- **A list or table written out in the code says what it is made of**: "Works out s: everything in a, then one for each
  item in b", "Works out s: a table with a and b". It said only "Works out s".
- **The drawing kit's smallest text is 12 px** (edge labels and badges; it was 11).

# 2.1.3

**Long files no longer stall a reading, and Core refuses programs that could not do what they say.** The refusals are
the ones [the language 2 spec](../docs/spec-2.md) lists in section 7; each line below says who would notice.

**Thunder Core: programs that could not do what they say are refused before they run, and failed requests change
nothing.** Each line says who would notice.

- **`Depending on x` and `If x is <alternative>` need a value whose kind is known** (TC305, with how to give it one).
  No case ever ran, and the answer was always no or an error. Noticed by: programs with one that was silently skipped.
- **When two endpoints fit a request, literal parts win over `{parts}`, then the first one written**, in tests and in
  every server. Tests chose the first and servers the last. Noticed by: servers with overlapping paths such as
  `/a/new` and `/a/{x}` whose `{part}` endpoint is written last, and tests whose `{part}` endpoint is written first.
- **`Set p to …` forgets which alternative `p` is**, also in the next round of a loop, so a field only some alternatives
  have must be checked again (TC216); it was read as nothing. Noticed by: programs that replace a value inside its case
  and read such a field there. Check it again, or use a new name.
- **A date written in a program must be a date** (TC305): `date "2024-02-30"` is refused before the program runs.
  Noticed by: programs with a wrong date on a line that never ran, and Python programs with a week date
  (`date "2024-W01-1"`) or spaces around it. `date "20240105"` now also works on Python 3.10.
- **A record or data type can't be named like a kind of value**: Date, Text, List, Map, Number, Money, Integer, Whole
  Number, Optional (TC203, where it is defined). It could never be received by its kind. Noticed by: programs that
  define one and never receive it.
- **`the answer from GET …` can't send a value** (TC112). Noticed by: Python programs that sent a body with GET; the
  Thunder engine and TypeScript could not.
- **A path can't have the same `{name}` twice** (TC203): `/d/{x}/{x}` answered with the last value. Noticed by: any
  program with such a path.
- **A Never rule on the name a `For each` counts with is checked on each step**, on every target. Noticed by: programs
  that count past a rule with a watched name; they stop with TC504. Also fixed: on Python, setting a watched name
  `total` changed a name of yours called `new total`.
- **Stored lists are empty at the start of each `Test`**, on every target. Noticed by: test files whose later `Test`
  blocks rely on what earlier ones stored; put the steps they need in the block.
- **A request that does not finish well puts stored lists back as they were before it**, with the fields of their
  records, and saves nothing (`calling …` in a test too). Its changes stayed in memory, and the next good request saved
  them. Noticed by: programs that change a stored list and then Stop on purpose, such as counting failed sign-ins.
- **Fields in a stored file that the record does not have are kept in the file**, after the record's own; they were
  dropped at the next save. Noticed by: nobody in the program, only in the file.

**Reading, in every language:**

- **Reading time follows the size of the code.** Long stretches of spaces or blank lines, comments, long names, many ifs,
  and long sums made it grow much faster: 6,000 spaces in a C# or Java file took 38 seconds. C# reads more than twice as
  fast.
- **A name that every JavaScript object has (`constructor`, `valueOf`) is a name like any other.** In shell, R,
  PowerShell, Terraform, Bicep, GitHub Actions, and others it read as "function Object()" or stopped the reading.
- **Windows line ends change no reading.** In Kotlin, Ruby, shell, and others some steps read differently, or a shell
  line that carries on lost its first half.
- **A reading is the same whatever was read before it.**
- **Code nested too deeply is refused in words**, in Thunder Core too (TC105), and a condition with thousands of parts is
  read without its rule.

# 2.1.2

**Saved data and older Pythons work again, and Thunder reads every version of a language.** Upgrade from 2.0.0 if a
program saves money, or runs on Python before 3.14. (2.0.1 to 2.1.1 were never published: Thunder and OpenThunder share
one version number.)

**Fixed first:**

- **Saved money of $1,000 or more loads again.** 2.0.0 saved `"1,500.00"` and then refused it. Files saved that way load.
- **Programs start on Python 3.10 to 3.13** when a data type or an optional field holds a number, money, or a date.
- **Servers stay up** after a bad address, a huge exponent, an idle connection, or a deep recursion in one request. A
  call to another service is sent once, and only `http://` and `https://` addresses are called.
- **The hosted MCP endpoint never runs code it is sent.**

**New:**

- **Every version of a language** ([docs/language-versions.md](../docs/language-versions.md)). `thunder read` decides a
  file's version from its syntax and the project's files (Python, Go, PHP for now), says which it used, and says each
  meaning when one text has two: `except A, B:` in Python 2 and in 3.14. `--language-version` names one. Readings carry
  `version`, and steps `depends`.
- **Old and new syntax is read without wrong or missing steps**: 148 forms, from K&R C and Ruby 1.8 to Python 3.15,
  C# 15, and PHP 8.5.
- **Checked on the oldest and newest release of each language Thunder writes**: Python 3.10 to 3.15, Node 22.6 to 26,
  Go 1.21 to 1.27, Java 17 to 27, .NET 8 to 11. TypeScript 7's strict check runs (it was skipped silently).

**Also fixed:** 223 of 279 earlier review findings, and those of three reviews of recent work. Readings, access flow,
proofs, `thunder write`, the behaviour review, the Core targets, types, and the command line say less that is wrong.
Reading the largest JavaScript files takes about twice as long.

**Upgrading from 2.0:** a valid program stays valid. Where targets disagreed with [what Thunder means](../docs/meaning.md),
the target changed:

- Values of the wrong kind in a stored record stop the save (TC509), before any file is changed.
- JSON nested more than 500 deep, or with a huge exponent, is refused.
- `as date` and `as number` read only plain dates (YYYY-MM-DD) and ASCII digits on Python too.
- A `Depending on` that could not choose its case is refused when compiling (TC305); it never compiled before.
- For tools that read JSON: a response a function sends without returning it is a "Sends back" step.

- **Thunder text in color, everywhere.** Readings are colored word by word, like code in an IDE: titles, questions,
  facts, comparisons, amounts, outcomes, and example names. `thunderTokens` now colors whole rules ("Approve when all
  of these are true", "the amount is at most 100", "Otherwise, Review") and steps ("Sets", "Adds … to …", "Calls", "If"), so every
  view that uses it improves at once. In the terminal, `thunder read`, `human`, `try`, `template`, and rule source use
  the same roles in your terminal's own colors; piped output, NO_COLOR, and --json are unchanged.

# 2.0.0

**Thunder 2.0: a stable language.** Thunder language 2 is specified and frozen for every 2.x release
([docs/spec-2.md](../docs/spec-2.md)): its grammar, its meaning on every target ([docs/meaning.md](../docs/meaning.md),
each rule tied to the tests that run it on Python, the Thunder engine, TypeScript, C#, Rust, Go, and Java), its
diagnostic codes, and a compatibility promise: a valid 2.0 program stays valid, and means the same, in every 2.x
release. Programs written for 1.x are read as language 2 with no changes, apart from the Never-rule fix below, which
makes a broken rule on a list stop the change as the rule always said.

**Upgrading from 1.8:** nothing to rewrite. New projects get `language = "2"` in `thunder.toml`. If a program added to
a list that a `Never allow` rule watches and relied on the rule being skipped, it now stops with TC504 at that line.

Also in 2.0: templates from data definitions (`thunder template`), go to definition, find references, and rename in
VS Code and every LSP editor, Core diagnostics in the editor, and one set of evidence words (Proven, Tested, Partially
checked, Unverified, Violated) everywhere Thunder says how strongly something is checked. Everyday commands stay
under the 2.0 speed targets (`thunder check`, `run`, and `test` 40 ms of CPU on Node 22).

- **Test runs no longer leave temporary folders behind** (the Go build check, and the passport, write, read, and MCP
  tests).

- **The Thunder 2.0 language specification** (roadmap 4.1). `docs/spec-2.md`: the grammar of Thunder Core, its
  meaning (docs/meaning.md), the diagnostic codes (frozen: never removed, renamed, or reused in 2.x), and the
  compatibility promise (a valid 2.0 program stays valid and means the same in every 2.x release; a breaking change
  waits for language 3, with warnings first and `thunder upgrade`). `test/spec-2.test.mjs` compiles every example in
  it and checks its code table against the compiler's.
- **Language version.** `thunder.toml` names it (`[project] language = "2"`; `thunder new` writes it). A project
  without it is read as language 2; one that names a newer major version is refused with what to install, never read
  as something else. `thunder --version` prints `language 2`.

- **Thunder's meaning, written down** (roadmap 3.1). `docs/meaning.md` gives every rule for decimals, division,
  rounding, text, nothing, changing values, errors, large numbers, and effects, each tied to the cross-target tests
  that check it, and lists what no cross-target test covers yet. New `core-meaning.test.mjs` closes the gaps found:
  shared lists and records, whole numbers past 64 bits, 28-digit decimals, text length and order by code point,
  Unicode case, nothing in a comparison, and If this fails.
- **Fix: a Never rule now watches Add and Remove on a list, on every target.** Adding to a record's list field never
  checked the record's rules, and adding to a watched list name was refused but kept the item. Now a watched list is
  changed on a copy, checked, then kept: a refused change leaves the list as it was, like any other value.
- **Fix: lowercase on Go and C#.** A word-final `Σ` became `σ` instead of `ς` (Go and C#), and `İ` stayed `İ` (C#);
  both now match Python, the Thunder engine, TypeScript, Rust, and Java.
- **docs/core.md:** rounding is half away from zero (`round -2.5` is `-3`); it was described as "half up".

- **Evidence words** (roadmap 4.5). Everywhere Thunder says how strongly something is checked, it now uses one of
  five words with one meaning (docs/evidence-words.md): **Proven** (every possible input; today only structural facts,
  like `thunder write`'s tree comparison), **Tested** (passed on the cases that ran, only those), **Partially
  checked**, **Unverified**, **Violated**. `thunder prove` and `thunder test --contracts` print the words with the test
  behind each claim; `thunder same` says Tested (with the count) or Partially checked; `thunder review` no longer calls
  a rule whose code changed "only the form changed" when its answers matched on sampled edge cases (it says Tested);
  `thunder write` labels each check. `thunder coverage` and `thunder report` say a claim *names* a check, not that it
  is verified. Machine fields are unchanged; obligations, evidence records, `thunder same --json`, and evidence events
  add `evidenceLevel`/`evidenceWord` (or `evidence`). Library: `EVIDENCE_WORDS`, `evidenceWord`, `combineEvidence`,
  and one `foldObligations` / `claimStatus` used by the CLI, MCP, and the website (four copies of the status table
  are gone).
- **Fixes found on the way:** a mission with any `verify` block marked every guarantee "planned" in a fresh evidence
  record, even ones naming no check (now `needs_verification`); `thunder same` said "same answer on all N edge cases"
  when it stopped at its 4,096-case limit (now "the first N of M"); MCP tool descriptions and site pages no longer say
  "proves" for pattern checks and declared test cases.

- **Go to definition, find references, and rename in VS Code and any LSP editor** (roadmap 2.4). In Thunder Core
  programs: functions, data types, alternatives, kept and stored values, top-level values, and a function's inputs
  and values (scoped to that function), across a project's `src/` and `tests/`, using unsaved editor text. In
  missions: decisions, rules, the fields under `input`/`output`/`data`, and other named blocks. A rename keeps each
  use's capital letter and plural, and is refused with the reason when the name is invalid, already used, would
  give a file a new problem (Core files are compiled again to check), or is an endpoint input callers send. Fields
  are not covered yet. Library: `symbolAt`, `definitionsAt`, `referencesAt`, `renameAt`, `applyRename` from
  `@skillstech/thunderlang/program`.
- **Thunder Core programs get Core diagnostics in the editor.** The language server used to run the mission checks
  on every file, so a Core program showed false problems ("Unrecognized top-level block"); it now shows the Core
  compiler's own problems at their lines, with the hint.

- **Templates from data** (roadmap D.4, the Design Recipe's template step). `thunder template <file> <data type>`
  writes the shape of a function from a data definition: the input and a hole for an atomic kind, one `Set` line per
  field for a record, `Depending on` with a case per alternative for an either/or type, and a call to the function
  itself for each recursive part (`For each child in children:` for a list of the same type), with holes for the
  answers. Checked before it is shown: added to the file it is a draft with only holes. `--name`, `--gives <kind>`,
  `--write` (writes nothing if the template would cause a problem), `--json`. Deterministic. Library:
  `templateOf(source, type, { name, gives })` from `@skillstech/thunderlang/program` (`thunder-template-v1`).

# 1.8.0

- **Behaviour changes across services** (roadmap 3.4 + D.5, part 2). Thunder Trace reads Thunder Core programs:
  each endpoint is a route and each `the answer from GET "https://…"` a request, so other services link to them and
  they link to others. A Thunder endpoint also changes when a rule it uses changes: `thunder trace impact --diff` says
  "POST /orders/{number}/refunds changed (through review limit, which changed), and 1 caller in other repositories
  depends on it", and, from running both versions, what changes in its answers. `thunder review --services
  <folder,…>` adds an item for each changed endpoint another service calls, naming the callers. `thunder review
  --evidence` gives the comparison as an `evidence-event-v1` event (`behaviour.compared`, safe-derived). The MCP tool
  `intent_trace` with `diff` carries the same. `buildTrace` stays free of the Core compiler: `readRepoDir` reads
  the Core facts, or pass `buildTrace(repos, { core: coreServiceFacts })`.

- **Behaviour changes in Thunder Core programs, and what to look at again** (roadmap 3.4 + D.5, part 1).
  `thunder review` now reads `.thunder` programs instead of listing them as not read. Each rule has a stable name
  from what it is (`function:decide refund`, `keep:review limit`, `endpoint:POST /orders`, a Never rule, a test), so
  moved or re-spaced code is unchanged and a renamed function is a rename. A function whose steps changed, or that
  uses something that changed, is run before and after on the same inputs (made from the numbers and text in both
  versions), and the answers that differ are said in words with the input that decides them: "now a review Refund
  instead of an approved Refund when amount is from $50.00 to $99.99". Tests that reach a change run before and
  after; one that now fails comes first. Every change lists what to look at again. The rest of a changed program's
  project is read from git for this. Tested evidence on the inputs tried, not a proof; programs run on the Thunder
  engine only (no files, network, or saved data; step and time limits), and functions that use saved data or another
  service are not run and say so.
- **`thunder affected <rule…> [--in <folder>]`**: the functions and endpoints that use a rule, the tests and Expect
  lines that reach it, and the Never rules and stored lists they rely on, each with its file and line. Library:
  `coreChanges(oldFiles, newFiles)` and `affectedBy(files, change)` from `@skillstech/thunderlang/program`
  (`thunder-core-changes-v1`, `thunder-affected-v1`). MCP: `intent_core_changes` and `intent_affected` (local only).

- **Faster everyday commands (roadmap 2.0, Speed).** Each command now loads only the parts of the compiler it uses,
  instead of all ~180 files every time. CPU time on Node 22: `thunder check` 80 → 40 ms, `thunder run` and
  `thunder test` 90 → 40 ms, `thunder read` of a small file 110 → 60 ms, of 4,300 lines of Go 350 → 230 ms,
  `thunder --version` 80 → 20 ms. Nothing a command prints changed. (For contributors: `compiler/scripts/lazy-cli.mjs`
  works out, from the code, which modules each command can reach; after adding an import or a command to
  `cli-main.mjs`, run it. A test fails if it is out of date.)

- **The reference application: Refund Desk** (`examples/apps/refund-desk`). Products and stock, orders, and refunds
  decided by one rule, with saved data, an HTTP API, and tests, built only from shipped features. Its tests pass, and
  a client session gets the same bytes, on Python, compiled TypeScript, and the Thunder engine. Building it fixed:
  - `Stop … and status 404` can be written in a helper, not only in an endpoint (`Give … with status` stays in the
    endpoint, TC218).
  - Tests in `tests/` can call the endpoints in `src/`.
  - While `src/` has problems, those are reported alone, not again as unknown names in the tests.
  - **New TC219:** inside `where` or `sorted by`, a name that is both each item's field and your own value
    (`orders where number is number` kept every order). The message says which is used and how to rename.
  - JSON for an either/or value carries `which` and only its alternative's fields, and a request may name a two-word
    input the way answers write it (`order_number`).

- **HTTP: answer requests and call other services.** `When someone calls GET /habits/{name}:` is an endpoint;
  `thunder run` answers on `http://127.0.0.1:8080` (`--port` to change it), one request at a time, with inputs read by
  kind from the path, query, or JSON body, and answers written as JSON by kind (as in a stored list). `Give … with
  status 201` and `Stop with "…" and status 404` set the status; a broken Never rule answers 422, any other failure 500
  in words. `the answer from GET "…" as Rate` calls another service (TC510 when it fails). Tests call endpoints
  directly (`calling GET /habits/walk`). Python, TypeScript, and the Thunder engine give the same statuses and bytes;
  other targets refuse it for now (TC411).
- **The CLI refuses an option it doesn't know** instead of ignoring it (`--core --target go` written as one word used
  to run the default target), and suggests the closest one.
- **Either/or data types.** `A Payment is one of:` with one alternative per line (`Successful with amount as money`,
  `Pending`). Build one with `a successful Payment with amount $5`; choose with `Depending on payment:`, which must
  cover every alternative or say `Otherwise:` (TC215); read an alternative's field only where it is known, inside its
  case or under `If payment is successful:` (TC216); a name that isn't an alternative says which ones are (TC217).
  Alternatives can hold the same type, so trees and lists are written directly. It runs the same on every target.
- **Drafts with holes.** Write `?` or `?number` (`?money`, `?Habit`, …) where you don't know the value yet. Thunder
  checks the rest, says what each hole needs (written, or expected where it stands) and what in scope already fits,
  and never chooses a value (TC120). A draft never runs or builds; `thunder check` calls it a draft and counts holes
  apart from problems. `compileCore` gives `holes` and `draft` for editors and OpenThunder.
- **Saved data: stored lists.** `Store habits as a list of Habit` keeps a list of records between runs, in
  `data/habits.json` (plain JSON, each field written by its kind; money and numbers exact). It is filled when the
  program starts and saved only when it finishes well; tests start empty and never save. Python, compiled TypeScript,
  compiled Go, and the Thunder engine read and write the same file, byte for byte; other targets refuse it for now
  (new TC410). A damaged file is reported at the `Store` line with the item and field (TC509), the same on every engine.
- **`examplesOf(source)`: every example in a file, as data.** From `@skillstech/thunderlang/program` (and the main
  entry): each Core `Expect` and each mission `case` or `scenario`, with its line, the function or decision it checks,
  its inputs as written, and the expected answer (`thunder-examples-v1`). Examples are read even while another part of
  the file does not compile. Tools such as OpenThunder's Check can stop parsing Thunder text.

# 1.7.0

- **.NET and NuGet from Thunder Core.** `Use "System.IO.Path" from .NET as paths` and `Use "Humanizer.NumberToWordsExtension"
  from NuGet "Humanizer.Core" version "2.14.1" as words` give a program compiled to C# the .NET ecosystem. Static
  methods and properties are called by name; the overload is chosen by which parameters every value fits; numbers come
  back exact (`decimal` as written, `double` as it prints). The NuGet package and its version go into the generated
  project. Programs that use .NET libraries run with real culture data, pinned to en-US. A failure is TC508 with its
  real cause; every other target and the Thunder engine refuse a .NET library (new TC409).
- **See what a change does: `thunder write --behaviour`.** For Python, Thunder runs each edited function before and
  after the change on inputs made from its own code (its numbers and one either side, its text, yes/no, the edges)
  and lists the inputs whose answer changed: `amount 100, days 29, refunded False: before 'approve', after
  'review'`. Printed output and errors count. It runs your code, so it is opt-in; a changed file that no longer
  loads is reported and not saved. Also `behaviour: true` on the MCP tool `intent_write`. Tested evidence on those
  inputs, never called a proof. Across services too: `thunder write web orders billing --decision … --when …
  --behaviour` runs each Python implementation (the checkout demo shows `subtotal 40: before 5.99, after 0`).
- **The read ↔ write round trip runs on made inputs too.** `docs/core-read-write.md` now also compares the original
  Python with Core compiled back to Python on inputs made from each function's code: 11 of 11 functions, 134 of 134
  inputs give the same results (alongside the 53 hand-picked inputs).
- **A `.thunder` file says what it is.** Outside a project, a file whose first line cannot start a mission
  (`say "Hello"`, `Set total to 0`, `To greet:`, `A Trade has:`) is now run, tested, and checked as Thunder Core
  without `--core`: `thunder run hello.thunder` just works. Files that start with a mission keyword stay missions,
  so no existing mission changes meaning; a file that could be either (`use csv` alone) stays a mission, and
  `--mission` / `--core` still decide when given. A mission check that finds no mission now says how to read the
  file as a program.
- **One map of the language.** New docs page, *The Thunder language*: Thunder Text, Thunder Core, and missions side
  by side with the same rule in each, which to use when, and how a file's kind is decided.
- **npm packages from Thunder Core.** `Use "date-fns" from npm as dates` gives a program compiled to TypeScript the npm
  ecosystem, the way `Use csv as csv` gives Python programs Python's. Values cross the boundary in plain rules (lists
  become arrays, records become objects, dates become a local-midnight `Date`), and numbers come back as the exact
  decimal they are written as, so `0.07 + 0.01` is still exactly `0.08`. Scoped packages, paths inside a package,
  `node:` built-ins, and one-function CommonJS packages (`.default`) work. A failure inside the package, a missing
  name, or a promise is TC508 in words, against the Thunder line that called it. Every other target, and the Thunder
  engine, refuses an npm package (new TC408) instead of guessing. `npm_packages.d.ts` keeps `tsc --strict` passing for
  packages without types. `Use csv from Python as csv` is accepted too.
- **Faster start.** Every command starts about a quarter faster in CPU time: the Unicode collation data no longer loads
  at start (sorting is by character order now, the same on every machine, where it used to depend on the machine's
  locale), and on Node 22.1+ Thunder turns on Node's compile cache, so the compiler is not parsed again on every
  command. `compiler/scripts/speed.mjs` measures everyday commands.
- **The engine never runs a program that did not compile.** `runInProcess`, `recordedRun`, and `testInProcess` (used by
  the site and OpenThunder) now refuse with the program's problems; before, a test could pass on a broken program.
- **Clearer: a name that is only "a", "an", or "the".** `Receive a and b` now says `"a" can't be a name on its own:
  Thunder skips "a", "an", and "the" in names`, with a suggestion, instead of `"Receive" is missing a name`.
- **On thunderlang.dev:** a Thunder playground (write a program; see what it prints, try its functions with your own
  values, run its tests, step through it; share it by link), and ThunderBench, an open benchmark with every result
  published (`thunderbench/`).

# 1.6.1

- **Fix: Thunder write wrote names the code does not have.** A word that is no name in the function or file
  (`"amount is big"`, `"total is at least 75"` when the input is `amount`) was written as a new name
  (`if amount == big:`) and passed the proof; code with such a name (`amount >= total`) was written too. Both are now
  refused, naming the function's inputs (`its inputs are "amount", "coupon"`). The function's own names, the file's
  names, the language's built-ins (`len`, `Math`, …), names an earlier edit in the list added, and a new local the
  step itself sets (`total = amount * 2`) are all still accepted. Reported by Skills Tech Talk.

# 1.6.0

- **Thunder write in Thunder's words.** `thunder write <file> --edit` (step edits: inputs, questions, Stops, steps,
  answers, renames, in TypeScript, JavaScript, Python, and Go) now takes conditions, values, and steps the way Thunder
  reads them: `"amount is at least 75 and not member"`, `"the length of value is below 2"`, `"name is nothing"`,
  `Give …`, `Set … to …`, `Stop with "…"`. Each language gets its own form (`name is None`, `name == null`,
  `name == nil`), and names are the code's own names said as words, matched in the function first, never from a
  comment or docstring. Code is still accepted. A word with no fixed meaning in the language is refused, not guessed.
- **New in step edits:** `setValue` takes `toValue` (a name or expression, e.g. route a new input into a step);
  steps inside `except` / `catch` and `finally` can be edited; `--edits <list.json|->` reads a list of edits; and the
  MCP server offers `intent_write` (files and edits in, patch, new files, and proof out; nothing written to disk).
- **Fixes found by measuring on real code** (Flask, Click, Requests, httpx, rich, humanize, toolz): an `elif` whose
  comparison changed got a second colon; removing a function's only step left an empty Python body (now `pass`); a
  hex number (`0xFFFFFFFF`) was written as `4294967296xFFFFFFFF` (hex, octal, binary, and `1_000` now keep their
  form, in step edits and rule edits); a word was matched to a name in a docstring; in a list of edits, a later
  edit's line could land on a step an earlier edit inserted (lines now always mean the original file's lines); and
  several edits to one function were checked against stale steps; a comment between a question and its first step
  was taken as part of the question (it was dropped and the colon lost); and a step added before a decorated function
  went between the decorator and the function. Each has a test. On 9,326 generated edits across Flask, Requests,
  Click, httpx, and rich, every one of the 8,942 written files now parses (11 did not before).
- **Measured:** `scripts/write-bench.mjs` runs change requests with hidden tests (the test must fail on the original
  code and pass on the written code); `scripts/write-sweep.mjs --verify` checks every written file with the
  language's own parser. Results in docs/thunder-write.md.

**Upgrade note.** No command, flag, exit code, or JSON shape was removed. A Python condition such as `x is 5` (or
`member is true`) given to `--edit` is now read as Thunder's "is" (equals), not Python's identity test; `x is None`
is unchanged. `thunder write --edit` accepts `--edits <file>`.

# 1.5.0

- **Thunder Trace reads tables, settings, and packages.** `thunder trace` now links SQL to the repository that
  creates the table (`CREATE TABLE` in its SQL files), and a dependency to the repository that publishes the package
  (`package.json` name, `go.mod` module, `.csproj` `PackageId`). It also lists what repositories share: setting keys
  more than one reads (`process.env.ORDERS_URL`, `os.getenv("ORDERS_URL")`, and the other languages' ways), tables
  more than one uses, and packages asked for at different versions in different repositories. `thunder trace impact`
  takes `table:orders`, `setting:ORDERS_URL`, and `package:@acme/client` (or the plain name), and `--diff` reports a
  changed, dropped (`DROP TABLE`), or no-longer-created table with every place in another repository that still uses
  it, SQL on another repository's table, a changed setting other repositories read, and a change inside a package
  other repositories depend on. The same rules as routes: facts only, one hop, test and fixture files left out, every
  item cited `repo@sha:file:line`. SQL in code counts only in strings shaped like a statement, so a sentence such as
  "Delete your data from Profile" is never read as SQL. The MCP `intent_trace` tool takes the same names.
- **Fix: a pure deletion in `--diff`** (lines removed, none added) no longer marks the line before it as changed. It
  touches only what spans the gap, such as the function or statement it was inside.
- **Passport** words the new table links ("billing reads the orders table, which orders creates").

**Upgrade note.** No command, flag, or exit code changed. The `thunder-trace-v1` graph gains fields: each repository
has `packages`, `settings`, and `tables`; links can have `kind: "data"` or `kind: "package"`; and there is a new
`shared` object. `rulesVersion` is now `"2"`, so fingerprints differ from rules v1 for the same commits. Readers that
switch on `link.kind` should handle (or skip) the two new kinds. `thunder trace` now reads `package.json`, `go.mod`,
`requirements.txt`, and `*.csproj` files from each folder.

# 1.4.3

**Upgrade note.** No command, flag, exit code, or JSON shape changed. `readingLayout` can now end with a new
`actions` section (`id: 'actions'`); apps that switch on section ids should draw it or skip it.

- **The drawing kit: a file of plain functions is no longer an empty Big Picture.** With no focus, or a file in focus,
  `readingLayout` now ends with an "Actions and rules" section (`id: 'actions'`, `READING_LABELS.actions`): every
  action or rule that belongs to no Thing, with its symbol and doc, and `BigPicture` draws each as a door to open
  (`onOpen`). A Thing's own abilities stay on its card. Before, a file with only functions drew nothing.
- **Fix: the kit on phones and in panels.** The Yes / No / Otherwise tags in Flow and Details no longer break inside
  a word on a narrow screen, and the Data cards size their columns from the space they are given instead of the
  window's width, so they are no longer cramped inside a side panel.

# 1.4.2

**Upgrade note.** No command, flag, exit code, or JSON shape changed. New in `@skillstech/thunderlang/react`:
`IOBoxes`, `Flow`, and `Details` (`BigPicture` now draws the IO boxes when an action or rule is in focus). New in
`./core`: `flowEdgeLabel()` and `detailsLayout()`. `ioBoxes()` gains `getBack.items`; `getBack.text` is unchanged.

- **The drawing kit, second part: the IO boxes, Flow, and Details.** `@skillstech/thunderlang/react` now draws the
  whole reading of one action or rule, so the three products show it the same way. `IOBoxes` ("You give it", "You get
  back", "It can stop with" with each stop's line, and "Part of …" back to its Thing), which `BigPicture` now draws when
  an action or rule is in focus. `Flow` (every step at the compiler's lane and row, its Yes / No / For each / Done / If
  it fails edges, marks and colors from DOES, steps not read yet dashed, optional New / Gone marks for Thunder Diff).
  `Details` (the counts at a glance, then You give it / You get back, When it stops, What it changes, Its answers,
  Exact limits, Every step, It relies on, Used by, Questions the code cannot answer). The words come from
  `./core`: `flowEdgeLabel(edge)` and `detailsLayout(readLevel(model, 'details', id))`, which keeps a section only when
  the compiler gave it. Callbacks only (`onLine`, `onUse`, `onThing`); no buttons without them. The stylesheet gains
  the matching `tl-` classes, all on the same color variables. `ioBoxes` gains `getBack.items`: the declared result,
  else the Flow's end steps, so the Big Picture no longer says "Nothing it hands back" for a function whose returns
  have no type (`getBack.text` is unchanged).

# 1.4.1

**Upgrade note.** No command, flag, exit code, or JSON shape changed. New: the drawing kit entry
`@skillstech/thunderlang/react` (with `react/reading.css`; React >=18 is an optional peer dependency) and
`readingLayout()` in `./core` (schema `thunder-reading-layout-v1`). One behavior fix: `thunder write <folder…>` now
lists, instead of changing, a rule with the same condition in a decision whose name shares no word with the chosen one.

- **The Thunder drawing kit, `@skillstech/thunderlang/react` (first part).** One set of components so OpenThunder,
  thunderlang.dev, and the Skills Tech Talk course draw a reading the same way: `ThingCard` ("A Thing", "It knows",
  the "It can" buttons, "How a new … starts"), `DataCard` (a record or choices), `BigPicture`, and `ThunderSymbol`.
  Every word and its order come from `readingLayout(model, { focus })` in `./core` (`thunder-reading-layout-v1`),
  which zooms with focus: the whole app or a file (Things, then records, then choices), a Thing (its card and its
  file's Data), or an action or rule (`ioBoxes`: "You give it", "You get back", "It can stop with", "Part of …").
  Styling is one stylesheet, `@skillstech/thunderlang/react/reading.css`: plain `tl-` classes, every color a CSS
  variable (a dark and a light set; `--language-accent` is honored), one column under 560px, 44px touch targets.
  React is an optional peer dependency; no Tailwind, no build step. thunderlang.dev now draws its Thing and Data
  cards with it. The Flow and Details views and the drawn IO boxes join next.
- **Three lessons on changing real code, in `@skillstech/thunderlang/learn`.** "Does every route keep each
  customer's records to them?" (`thunder read --access`), "Change one rule in every service at once"
  (`thunder write <folder…>`), and "Keep the evidence for a change" (`thunder passport`, `passport check`). They are
  write lessons (now 10, 22 lessons in all), and like every lesson, each quiz answer is worked out by the tool itself
  on the lesson's files, so the build fails if a tool ever disagrees with what a lesson teaches.
- **Fix: `thunder write <folder…>` no longer changes a different rule that happens to share a condition.** A
  decision with the same condition but a name that shares no word with the chosen one (`coupon_allowed` next to
  `shippingFee`, both `subtotal >= 50`) is now listed as "check by hand" instead of being changed. Names are compared
  as words, leaving out words like get, is, and calculate, so `shippingNote`, `ShippingFee`, and `get_shipping_fee`
  still match.

# 1.4.0

**Upgrade note.** Every existing command, flag, exit code, and JSON output is unchanged. New: the Software Passport
(`thunder passport`, `thunder passport check`; schema `thunder-passport-v1`), ownership checks on TypeScript web routes
(`thunder read <dir> --access`, `accessFlow()`; schema `thunder-access-v1`), and a public, browser-safe library entry,
`@skillstech/thunderlang/program` (compile, run, screens, and all seven targets). `./core` now also exports what apps
used to reach through paths into `src/`; switch to the public entries, since `src/` paths are not part of the API. The
repository gains a three-language checkout demo (`demo/checkout/`) with its walkthrough.

- **One rule change, every service, any language (`thunder write <folder…>`).** When the same rule is written in
  several services (free shipping from $50 in the cart page in TypeScript, the orders service in C#, and billing's
  receipt in Python), `thunder write web orders billing --decision shippingNote --rule 1 --when "subtotal >= 40"`
  finds every copy (same condition, names compared as words), shows the plan, and with `--write` changes all of them
  or none: only the rule's characters, each file read again. Lookalikes (same names with another limit, or the same
  limit with other names) are listed as "check by hand", never changed; tests are never edited, and those that call
  the rule and mention the old value are listed. `--run "part: cmd"` runs the tests on the change and reports every
  failure; `--passport` records it as a Software Passport. API: `writeRuleAcross`, `findSameRule`,
  `writeAcrossEvidence` in `./core` (`thunder-write-across-v1`). The checkout demo gains the shipping rule in all
  three services and `run-demo.sh --change`.
- **The Thunder Software Passport (`thunder passport`).** An evidence record for a feature or a change
  (`thunder-passport-v1`): purpose (only what you state, else "not stated"), behavior as Thunder Text with lines,
  dependencies (every file by content hash, Trace links, packages, services), effects detected in code, evidence, unknowns,
  and history. Each claim has a basis (a command with its exit code and output digest, or source lines), what it does not
  cover, and the files it depended on. A failed `--run` is recorded as failed (exit 1), never as passed, and "not verified"
  always lists deployment, real external services, more than one process, and load. `thunder passport check` marks each
  claim current or stale when a file it depended on changed, without re-running anything. Ownership-check verdicts join
  as evidence when that check is present. Pure half in `@skillstech/thunderlang/core` (`assemblePassport`,
  `checkPassport`); `buildPassport` in the root entry. The checkout demo has its passport (`run-demo.sh --passport`).
- **Access flow: does every path limit the record to the caller?** For TypeScript and JavaScript web routes (Express,
  Fastify, Hono, Next.js), Thunder follows the request's values through the handler, the project's helpers,
  repositories, classes, and middleware, and into the database (Prisma, Drizzle, Knex, raw SQL, postgres.js, Mongoose).
  Each path that hands back or changes a record chosen by the request gets one verdict: guarded (a where clause on
  the caller's tenant or owner, a comparison that stops first, or the caller's own record), unguarded (every step was
  followed and none limits it), or cannot tell (exactly what stopped it, with its line). "Unguarded" is never said
  when anything on the path was left unresolved. `thunder read <dir> --access` (`--json`: thunder-access-v1),
  `accessFlow()` in `@skillstech/thunderlang/core`, and one line on each route in readings. A dependency-free
  TypeScript parser comes with it (`src/flow/ts-parse.mjs`). Measured on a 55-route labeled benchmark (every label
  met; no false "unguarded") and on about 14,500 real files (0 called unguarded). See docs/access-flow.md.
- **Services that talk across languages are read and linked.** Thunder Trace now links:
  - ASP.NET minimal-API routes (`app.MapPost("/orders", …)`);
  - Python standard-library handlers (`do_POST` and the one path it checks);
  - an `HttpClient` under any client-like name (`http.PostAsync("/charges", …)`);
  - a `fetch` whose options object spans lines.

  A TypeScript → C# → Python app is linked end to end, each end cited.
- **More of a change is said in words:**
  - C#'s `String.IsNullOrEmpty(x)` ("x is empty or missing"), `Task.FromResult(x)`, and `GetOrAdd` ("made … if it is missing");
  - a JSON body by its fields ("Turns items (cart), coupon and key into JSON text");
  - a new random ID (`crypto.randomUUID()`, `uuid.uuid4()`, `Guid.NewGuid()`).

  `thunder review` says when a function's steps moved into a new function it now runs, instead of listing each one as "no longer".
- **Truer C# values:** a filled-in initializer (`= new() { ["a"] = 1 }`) is no longer "empty at first"; `0.08m` reads 0.08; `new()` of an object is not "empty"; a field and the property that shows it are listed once. Words inside text (`$"… bug (…) {x}"`) and a lambda passed as an argument are no longer read as methods. A folder's big picture no longer takes one file's description as the whole app's.
- **Demo: `demo/checkout/`.** A three-language shop (TypeScript, C#, Python) where a retried checkout charged twice, the fix (one idempotency key end to end), and `run-demo.sh` to reproduce both and what Thunder reads.
- **`@skillstech/thunderlang/program`: Thunder Core as a library, browser-safe.** One public entry for apps (OpenThunder,
  the site, your own tools) to compile a program (`compileCore`), run it on the Thunder engine (`runInProcess`,
  `recordedRun`, `testInProcess`), show and drive its screens (`screenApp`, `screenOutline`), and write it as Python,
  TypeScript, C#, Java, Go, Rust, or React (`toPython` … `toReact`), plus `pythonToCore`, with types. A test checks
  that nothing it imports needs Node, so it runs in a browser; until now this needed paths into the package's files.

# 1.3.0

**Upgrade note.** Every existing command, flag, exit code, and JSON output is unchanged. New: Thunder Core compiles to
C#, Java, Go, and Rust (with Python and TypeScript, six targets, each giving the same output on every Core test
program); the Time Machine (`thunder run --record`, `thunder replay`); block records and named inputs with a semantic
formatter (`thunder format` may now rewrite long one-line records as blocks: run `thunder format --write` to adopt it);
screens: write a `Screen` in Thunder Core and build it as a React app (`thunder build --target react`), and read React
and Angular components as screens (`model.screens`, with pages marked); the live translator at thunderlang.dev/live;
and clearer readings of real code, with fewer steps left as code. TC405's wording is now target-neutral.

- **Thunder screens, built as React apps.** A `Screen` says what a person sees: `Receive` its inputs, `Remember` the
  values it keeps (`Remember coupon as text, starting at ""`), then `Show` a heading, text, a list (`Show a list with
  each item in items:`), a row, a text box or number box bound to a remembered value, a button (`(off when …)`,
  `that opens Home`, or `When pressed:` with ordinary Thunder steps and `Open Home`), another screen with named inputs,
  and `When` / `Otherwise` choices. A press runs on copies and changes everything or nothing; a failure (or `Stop with
  "…"`) keeps nothing and the screen says why. `thunder run` prints the first screen as an outline;
  `thunder build --target react` writes a Vite app (`<program>.tsx` with one component per screen, `useState` for each
  Remember, `// thunder:N` marks, and a runtime that is the Thunder engine's own value and screen code). The engine and
  React are checked against each other: react-dom/server HTML must equal the engine's screen for every screen program
  in the tests, and 46 scripted presses and typings must give the same screen after each one; the TSX passes
  `tsc --strict` and builds with Vite. New codes: TC118, TC119, TC212–TC214, TC406, TC407. Screens build only for React
  (other targets refuse them with TC406). Design note: docs/screens.md.

- **The live translator (thunderlang.dev/live).** Type code in Python, TypeScript, JavaScript, Java, C#, Go, or Rust
  and see Thunder's reading update as you type (for Python, also the Thunder Core you can edit and run). Or write
  Thunder and see it as Python, TypeScript, C#, Java, Go, and Rust, with what it prints, run by the Thunder engine in a
  worker (a program that never ends is stopped and said so). Everything runs in the browser. The Go target's name table
  (`goNamespaces`) moves into target-go.mjs so it can run there.
- **Fewer steps shown as code when Thunder reads real code.** Text with values reads as its exact text with
  «placeholders» (JavaScript templates and Python f-strings; a worked-out value is «…»). Python counting loops say
  where they start and stop (`range(n)`, `range(a, n + 1)`, `range(len(xs))`, `enumerate(xs)`), imports inside a
  function say what they load, and everyday values are said (`a - b`, `set()`, `[a, b]`, slices such as "the first 3
  of xs", `d.get("k", fallback)` with the fallback). Rust reads `loop`, loops over `.iter()`, `.chars()` and ranges,
  a last `Ok(…)`, and `let y = f(x)?` ("…, and stops here if that fails"); Rust's `Ok(x)` is no longer read as a web
  answer. A TypeScript function whose return type is an object type is read from its body. Every new sentence is
  checked against its code, with tests that a wrong sentence is still shown as code. Also fixed: a `%` followed by a
  letter inside a text could stop a whole Python file from being read. `reading-quality.mjs --shapes N` ranks what is
  still shown as code by its shape (names as x), never printing the code.
- **React and Angular screens are read as what a person sees and does.** A React component (function or arrow
  returning JSX, `memo`/`forwardRef` too) and an Angular `@Component` are now **screens** in the model
  (`model.screens`; the function or class behind each points to it). A screen says what it receives (props with
  their types; `@Input`/`input()`), what it remembers (`useState`/`useReducer`/hooks; fields, `signal`, `computed`),
  what it shows (JSX or the template, inline or `templateUrl`, in words: headings, lists "one of these per item in
  items", choices "when … / otherwise", text boxes, buttons, links), what happens when someone acts (`onClick`,
  `(click)`, … : sets coupon, runs checkout, sends the checkout event, tells the parent), what runs by itself
  (`useEffect` with its dependencies, `ngOnInit` and the other hooks), what it sends (`@Output`/`output()`), and the
  screens it shows (linked by name or selector). Anything not understood (spread props, other expressions, unknown
  directives) is listed as not read. `thunder read --level` shows screens at every level; the big picture lists the
  app's screens once. `collectReadableFiles` takes `templates: true` to bring `*.component.html` files.
- **Docs pages look like a polished reference.** Every code block is a small editor window with a title bar
  (Thunder, Terminal, Output, Diagram, Python, thunder.toml…) and a Copy button; Python, TypeScript, JSON, YAML, and
  TOML are colored too. Headings can be linked to, long docs get an "On this page" list that follows your reading,
  and tables, notes, and inline code are calmer.
- **Thunder Core in color, everywhere it is written.** The site's highlighter (docs, code cards, the editor, the
  tutorial) knows Thunder Core: statement words (Set, When, Give, For each, Test…) bold, joining words softer, function
  names after "To", record names after "A … has:", record kinds, money, percents and yes/no as values, text in green
  with its {holes} marked, and comments after the code dimmed. The VS Code grammar gains the same roles. In the
  terminal, `thunder read --as-core`, `thunder format`, and `thunder replay` print Thunder Core in the same colors (off
  for files, pipes, `NO_COLOR`, and JSON).
- **Fix: `thunder run hello` inside the hello project crashed** with a raw Node error (it looked for a file named
  hello). Inside a project, its own name now means the project, from any folder in it. A file that is not there is
  said in words everywhere ("there is no file or folder called … here", where you are, and what to type), never a
  stack trace.
- **Thunder Beautiful Code: records and calls as blocks, and a formatter that knows the program.** A record can be
  written as a block (`Set first trade to a Trade:` then one `field: value` per line), for Set, Give, Add … to,
  Expect … to, and as a call's last value; a function can be called with its inputs by name, in any order, leaving out
  inputs that have defaults (`Set total to taxed price:` / `price: $100`). Both are exactly the same program as the
  one-line forms. Mistakes are reported with the line and a suggestion (new codes TC113–TC117; unknown fields use
  TC206). `thunder format` now writes the Thunder style: short stays short, records with 4+ fields or lines past 100
  columns become blocks, long conditions wrap before `and`/`or`, and one blank line goes around every function,
  record, and test. It never changes meaning: 66 Core programs from the examples, docs, and Core tests are formatted
  in the tests and give the same program, output, and test results. The trading-journal example is in the new style.
- **The Thunder Time Machine: step through a run.** `thunder run <program> --record run.json` runs it on the Thunder
  engine and saves every step; `thunder replay run.json` steps forward and back (Enter or n, b, j 7, q). Each step shows
  the Thunder line, the values it changed (before → after), what it printed, what a function gave back, which steps a
  call covered, and for a choice whether it went "yes" or "no, so the Otherwise steps". `--step n` and `--json` give one
  step or the whole recording as data (`thunder-time-machine-v1`). It replays a recording: going back never undoes
  anything. Programs that `Use` a Python module cannot be recorded (the Thunder engine does not run them).
- **Thunder Core compiles to C#.** `thunder build|run|test --target csharp` (or `target = "csharp"` in `thunder.toml`)
  writes an ordinary .NET console project: one static class per Thunder file, `ThunderRuntime.cs` (base class library
  only; a line-by-line port of the engine's value code, with exact decimals on `BigInteger`), `Program.cs`, and
  `ThunderProgram.csproj`, and builds and runs it with the .NET SDK (8 or newer). Every Core test program (136) gives
  the same output, errors, and exit status on Python, the Thunder engine, TypeScript, and C#; the conformance tests
  build them all in one project per test file. `Use` is refused for C# (TC405). Without the SDK, Thunder says what to
  install (exit 2). The site lists C# as Available; Java, Go, and Rust stay Planned.
- **Thunder Core compiles to Rust.** `thunder build|run|test --target rust` (or `target = "rust"` in `thunder.toml`)
  writes a small Cargo project: one `.rs` per Thunder file, `main.rs`, and `thunder_runtime.rs`, a line-by-line port
  of the Thunder engine's value code that uses only the standard library (exact decimals of any size, money rounded
  half up, positions from 1, the same words for every value and error), so it builds offline. 136 Core test programs
  give the same output, errors, and exit status on Python, the Thunder engine, TypeScript, and Rust; programs that use
  a Python module are refused (TC405). Running needs `rustc` and `cargo`; without them Thunder says what to install.
- **Fix: JSON `false`.** "the JSON data in" read `false` one character short, so `{"a": false}` failed with
  "Expecting ',' delimiter". It now reads it as Python does (the Thunder engine and every compiled target).
- **Thunder Core compiles to Go.** `thunder build|run|test --target go` (or `target = "go"` in `thunder.toml`) compiles
  a program to readable Go: one standard-library-only module (`go.mod`, one `.go` per Thunder file, and the runtime in
  `thunder/thunder_runtime.go`, a port of the Thunder engine's value code: exact decimals with `math/big`, money rounded
  half up, positions from 1). `go run .` runs it without Thunder. Every Core test program (136) gives the same output,
  errors included, on Python, the Thunder engine, TypeScript, and Go; the conformance tests now run all four. `Use` (a
  Python module) is refused for Go (TC405). Running needs Go 1.21+; without it, Thunder says so and `build` still works.
- **Thunder Core compiles to Java.** `thunder build|run|test --target java` (or `target = "java"` in thunder.toml)
  compiles a program to readable Java 17+ (one class per Thunder file, a static method per function, every line marked
  `// thunder:N`) with a JDK-only runtime that follows the Thunder engine's values line for line. Every Core test
  program (136) gives the same output, errors, and exit status on Python, the Thunder engine, TypeScript, and Java.
  Thunder finds the JDK through THUNDER_JAVA_HOME, JAVA_HOME, or the PATH, and says what to install when there is
  none; building needs no JDK. A program that uses a Python module is refused for Java (TC405).
- **Readings say more, more precisely (a reading-quality sweep on real code).** A message says what it writes
  (`Writes a log or message: "Wrote «opts.out»."`, values in text as «placeholders»); an add says what it adds ("Adds an
  entry (title, rows, source) to out", "Adds the c's id to items"); a call's single argument is named ("Calls add
  command (with the result of rules command)"); everyday calls are said by what they give back (`Object.keys(x)` "the
  keys of x", `Date.parse(t)`, `Buffer.from(b)`, `re.exec(s)` "the first match of re in s", `Schema.parse(body)`,
  `Math.max(a, b)` "the largest of a and b", Python `Settings()` "a new Settings", `list(x)`, `sorted(x)`,
  `xs.index(v)` "the position of v in xs"); callbacks are said by purpose (`program.command('check')` "Defines the
  command "check"", a database transaction, progress shown); a one-expression event handler says when it runs; type
  checks take "a" or "an" by sound ("an Error"); a map key keeps its owner ("the entry for the row's id in seen"); a
  file path reads "at <name>". Fix: a Python variable named `match` was read as a `match` statement. The faithfulness
  checks were taught each new form, so a sentence they cannot verify still falls back to code.
  `compiler/scripts/reading-quality.mjs` measures these patterns on any folders.
- **TypeScript web routes read as actions, even when the handler is wrapped.** `fastify.post('/x', handle(async
  (request) => { … }))` and one-expression handlers (`fastify.get('/x', handle(async (request) => view(…)))`) are now
  actions ("When someone calls POST /x"), like unwrapped ones. The function that registers them lists each once
  ("Handles POST /x (its steps are in that action)") instead of repeating its steps as "Calls post with these steps".
  TypeScript types are set aside when a statement is read: `(request.body ?? {}) as { … }` reads "Sets b to the
  request's body, or an empty lookup table when that has no value", `ctx.repo!` reads "Sets repo to the ctx's repo",
  and `const reviews: Record<…> = {}` reads "Sets reviews to an empty lookup table". Two loops on one line are no
  longer read as one loop mixing their names.
- **Reading fixes (reported from OpenThunder).** (1) A helper assigned below a typed variable (`let a: { … } | undefined;`
  then `const approve = (x) => {`) was named after the variable; the type annotation now stops at its statement's end.
  (2) A call named after a preposition no longer leaves a sentence hanging: `changeApprovalFor(x, …)` reads "change
  approval for x" (its first argument, when that is a plain name), or "change approval" otherwise, never "change
  approval for ". (3) "an AgentCheckResult", "an Order", "a User", "a URL": the article follows the sound.

# 1.2.0

**Upgrade note.** Every existing command, flag, and exit code is unchanged, with one JSON change: in `thunder why
--json`, a step's `effect` is now one of six kinds (`money`, `delete`, `send`, `create`, `change`, `read`; or
`unknown` / `none`) instead of `change`, and `changes[]` items gain `kind`. `thunder` with no command now prints a
short home screen; the full list is `thunder help --all`. Color is used only when the output is a terminal.

- **`thunder init` is friendlier, and mission rules can be tried without JSON.** `thunder init` now says what it made
  (a starter mission: a product's rules and the examples that prove them), lists what to try next, and points
  beginners to `thunder new hello`. Its template's comments name the right file (they said `Mission.intent`) and
  suggest `thunder try`. `thunder try Mission.thunder` works on mission decisions: it asks for each value (or takes
  `--with "age=20"`), says the kind each value should be (worked out from the rules), and explains the answer in words
  ("age is at least 18 (age is 20)").
- **Trademark marks.** Thunder™ and ThunderLang™ now carry ™ where the brand is shown prominently: the CLI's home
  screen, `thunder --version`, `thunder help --all`, `thunder doctor`, the npm and VS Code descriptions (and the
  extension's display name), the compiler README, and the site's logo and footer.
- **Color in the terminal, and an easier full command list.** Screens people read (the home screen, `help`,
  `doctor`, `new`, `why`, `try`, `read --level`, and the "did you mean" and "no project here" messages) use calm color:
  green ✓, red ✗ only for real problems, yellow ! for warnings, commands to type in cyan, bold labels and headings.
  Color is off for files, pipes, scripts, editors reading the output, `NO_COLOR`, and all JSON; `FORCE_COLOR=1` keeps
  it. The words are identical with or without color (a test checks it). `thunder help --all` now starts with what most
  people need (Start, Write and run programs, Read and understand code, Change code) and puts missions, proofs, and
  editor tools under "Advanced"; every command is still listed. The home screen adds `thunder try`.
- **Thunder Core compiles to TypeScript.** `thunder build --target typescript` (or `target = "typescript"` in
  thunder.toml) writes one readable `.ts` file per Thunder file into `generated/typescript/`, with `// thunder:N` line
  marks, the runtime, its types, and a `tsconfig.json`; `thunder run --target typescript` and `thunder test --target
  typescript` run it on Node (Node 22.6+ strips the types itself; on an older Node, Thunder uses the `typescript`
  package when it can find it, and otherwise says what is needed). One meaning: the runtime is the Thunder engine's own
  value code (engine-values.mjs, byte for byte), and every Core test program now runs three ways (Python, the Thunder
  engine, and compiled TypeScript), with the same output, errors, and exit status required: 136 programs on Node 18,
  22, and 24. `tsc --strict` accepts the code generated for all of them. A program that uses a Python module (`Use`) is
  refused for TypeScript before anything is written (new code TC405). The site lists Core → TypeScript as Available;
  Java, C#, Go, and Rust stay Planned. CI now runs the compiler tests on Node 22, and the site job checks every
  generated file with tsc.
- **The tutorial teaches writing and running Thunder.** `@skillstech/thunderlang/learn` gains part 2, "write and run":
  seven lessons (`part: 'write'`), each naming the concept it teaches: your first program in two commands
  (`thunder new hello`, `thunder run hello`, and why a bare `thunder run` right after fails), conditions, loops and
  lists (positions from 1), records with a Never rule, reading Python as Thunder (and what is marked not translated),
  check vs test vs verify, and `thunder why` with its limits. Every answer is worked out by running the lesson's
  program on the Thunder engine. New optional lesson fields: `concept`, `commands` (what to type), and `output` (what
  the program prints). Same schema (`thunder-learn-v1`); the 12 reading lessons are unchanged. The engine's language
  core is now `engine-core.mjs` with no Node APIs, so the tutorial still runs in a browser.
- **Fix (Core → Python): a whole number written with leading zeros (`007`) compiled to Python that would not run**
  (Python refuses `007`). It now compiles to `7`, as Thunder means it.
- When Python is missing, `thunder run` and `thunder test` now also say how to run without it: `--engine thunder`.
- **The Thunder engine: run Thunder Core without Python.** `thunder run --engine thunder` and
  `thunder test --engine thunder` run a program on the Thunder engine, a second engine that runs the same checked
  program the Python compiler uses. Python is not needed, and is still the default. Both engines must agree: every
  Core test program now runs on both (output, errors with code, words, line and "reached from", and exit status),
  and any difference fails the tests. A program that uses a Python module (`Use csv as csv`) is refused on the
  Thunder engine before it runs; Thunder never imitates a library. Also available as `runWithEngine` /
  `testWithEngine` in `src/core/engine.mjs`.
- **`thunder try`: what if?** Try a rule from your code with your own values: `thunder try register.ts --with
  "age=15, parent approved=no"` prints the answer and why, check by check (✓/✗ with the value it saw). Without
  `--with`, it asks for each value, explains a mistyped one, and offers another case. Only rules can be tried (they
  change nothing); an action is refused with the command to read it, and a rule too complex for the engine is refused
  with the reason. `--focus` picks a rule; `--json` gives data. Same engine as the web rule editor.
- **`thunder read --level`: read at one depth, in the terminal.** The five levels OpenThunder shows: `big-picture`
  (the Things, what they know and can do), `flow` (one action or rule as a tree of questions, branches, error
  handlers, and "always"), `details` (every way it ends, what it changes and when, and what the code cannot tell),
  `text` (Thunder Text), and `original` (the exact lines, numbered). `--focus "<name>"` picks an action, rule, or
  Thing; without it, `flow` and `details` list the choices as commands. Each level suggests the next. Steps Thunder
  could not explain stay marked. `--json` prints the model level itself, the same data OpenThunder reads. Works on a
  file or a folder. `thunder read` without `--level` is unchanged.
- **`thunder why` is short now, and says what the agent did to the world.** The first screen is a few lines: what
  happened, why it stopped, what it did, and what to do next; `--steps` gives every step. Each step that does something
  gets one kind, most serious first: moves money, deletes, sends, creates, changes, reads. The kind comes from the
  strongest evidence: what the tool declares (its MCP annotations with `--tools tools.json`, or `thunder.effect` on the
  span), then the request method or database operation, and only then the tool's name, where every word counts and the
  most serious wins (`get_and_delete` now deletes; it was read as `get`). Guesses are labeled. `--allow read,send`
  names anything beyond those kinds and exits 1. JSON: new `effects` (and `allowed`/`notAllowed`); `changes` items now
  carry `kind`, and a step's `effect` is one of the six kinds (it was `change`).
- **A friendlier first minute in the terminal.** `thunder` on its own now shows a short home screen (five things
  to do, with examples) instead of 120 lines; `thunder help --all` is the full list, and `thunder help <command>`
  shows one command. A mistyped command says "Did you mean thunder read?" instead of failing later (it used to crash
  reading a file). `thunder new hello` says exactly how to run it (`thunder run hello`), and `--run` runs it too.
  `thunder run` (or test, build, check) outside a project says where the nearby projects are and the exact command.
  New: `thunder doctor` checks Thunder, Node.js, Python 3.10+, PATH, Node versions (nvm) missing Thunder, and
  optional toolchains, offline, with the fix for each problem; `thunder completion zsh|bash|fish` completes commands
  on Tab. Every existing command, flag, exit code, and JSON output is unchanged.

# 1.1.0

- **Thunder Why: what an AI agent did, in plain words.** `thunder why run.json` reads an agent run's OpenTelemetry
  record and says what the agent was asked and answered, what went wrong, what happened just before, what would have
  changed the outcome, and what it changed, with every step in order. It reads OTLP JSON, the collector's file
  exporter, the Python console exporter, and OpenInference span arrays, with the GenAI, OpenInference, HTTP, and
  database conventions. Retries are one step ("3 tries"); a failed change is never reported as done; a tool whose
  name doesn't say whether it changes anything is listed as "could not judge". Errors are in plain words, with the
  original kept in the details. Values that look like secrets are hidden. `--step n` shows one step in full;
  `--json` gives the same as data. Nothing is run and no AI is used. Also available as `@skillstech/thunderlang/why`.
- **Inputs with defaults.** `Receive price and rate (7% if not given)`: a call may leave the input out. A default
  is a fixed value: a number, money, a percent, text, yes/no, `nothing`, or a kept value. It comes after the inputs
  without one. A list or map default is an error (TC404), because Python would share it between calls. `--as-core`
  reads Python's fixed defaults (`rate=0.07`, `label="x"`, `flag=None`, `rate=TAX`) this way, and still refuses list,
  dict, and computed defaults. Real Python (150 files): 240 → 261 exact functions. Core text also accepts `\r`.
- **Core's standard operations for text, lists, numbers, and JSON.** The new forms:
  - text: `names joined with ", "`, `line split at ","`, `the parts of text`, `date replacing "-" with "/"`,
    `name starts with "Dr"`, `file ends with ".csv"`;
  - lists and numbers: `scores sorted` and `sorted descending`, `the absolute value of x`;
  - JSON: `the JSON data in text`, which reads numbers exactly, and `the JSON text of value`.
  Each checks its kinds: before running when known, while running otherwise. Invalid JSON stops with TC509. The
  words `joined`, `split`, `replacing`, `starts`, and `ends` now belong to Thunder and cannot be part of a name.
  `--as-core` reads Python's `join`, `split`, `replace`, `startswith`/`endswith`, `abs`, `max`/`min` of several
  values, `sorted(xs)`, `list()`, `dict()`, and `json.loads`/`json.dumps` (only when the file imports `json`) as
  these forms. A call whose meaning differs is still refused: `maxsplit`, a replace count, a tuple of prefixes, or
  `key=`. The benchmark's exact functions rose to 19 of 20, and all 19 give the same results as the original.
- **Methods read as Core.** `thunder read <file.py> --as-core` now prints each method of a class as a Core function
  that receives the object first (`To Account withdraw:` / `Receive self and amount`). `self.other()` calls that
  class's own function, and this is written down as an assumption, since a subclass could replace it. Static methods
  are printed as plain functions. Special methods, inner functions, and `self.other()` calls the class does not
  define are refused. The round trip now runs methods too, and compares the object afterwards. Benchmark:
  `Account` 6 of 6 and `Cart` 4 of 5 methods printed exactly, all giving the same results. On 150 real Python
  files, exact functions rose from 66 to 236 (3% to 12%), and every file's Core still compiles.
- **Fix (Core): changing a field or an entry whose kind is not known.** `Add 3 to box's items`, `Increase box's count
  by 1`, and `Set xs at 1 to v` on a value from Python compiled to invalid Python (`get_field(...) = …`) or set the
  wrong list position (`xs[1]` for Core's position 1). They now read and store through the same helpers as `Set`.
  Reading `pair at 1` works on a Python tuple.
- **Read Python as Thunder Core: reading and writing are one language.** `thunder read <file.py> --as-core` prints
  the reader's meaning tree as Core you can edit, compile, and run. It never prints from the English. A line Core
  cannot say with the same meaning becomes `# Not translated (line N): <why>` plus a `Stop with` line. Such a
  function is reported as not safely editable; Thunder never rewrites a line into something close. Assumptions are
  written next to the line. The output always compiles. On the 20-function benchmark (`docs/core-read-write.md`),
  the printed Core compiles 20 of 20, is exact 18 of 20, and the 18 exact ones give the same results as the
  original Python on 52 of 52 sample inputs, checked by running both (`verifyRoundTrip`, `compiler/src/core/round-trip.mjs`).
- **Core is strict about yes/no and exact with Python floats.** A condition, `and`/`or`/`not`, or a comparison with
  `true`/`false` on a value of unknown kind now checks it is yes/no while running. `1` or `"yes"` stops with a
  clear error instead of being treated as true or false. A Python float reaching Core arithmetic or a comparison
  becomes the exact decimal it is written as (`19.99`). Before, `float * Decimal` crashed, and a float `0.1`
  compared as more than `0.1`.
- **Thunder Trace: how your repositories depend on each other.** `thunder trace <folder…>` links HTTP requests to
  the routes that handle them and published events to their listeners, across repositories, and cites every link
  `repo@sha:file:line`. `thunder trace impact "<route | event | repo:file[:line]>" <folder…>` and
  `thunder trace impact --diff [--base ref] <folder…>` list what a change can affect, ranked high/medium/low, one
  hop out. A route or event that was removed is caught by reading each changed file as it was before. Links are made
  only on a fact: `/health`-style paths, paths with no fixed part, and two equal matches are never linked, and each
  is listed with the reason. The graph (`thunder-trace-v1`) is fingerprinted. The MCP server offers it as
  `intent_trace` (local only). Reference: `docs/trace.md`.
- **Routes include their controller's prefix.** ASP.NET `[Route("api/[controller]")]` and Spring
  `@RequestMapping("/api")` on a class now prefix each handler's path (`POST /api/Orders`, not `POST`). An ASP.NET
  path with no prefix now starts at the root (`/docs/{id}`).
- **Thunder Core: write a program in Thunder and run it (Python first).** `thunder new <dir>` creates a project
  (`thunder.toml`, `src/main.thunder`, `tests/`); `thunder run`, `build`, `test`, `check` and `format` work in it,
  or on one file with `--core`. Core has values, kept values, functions, conditions, loops, lists, maps, records with
  `Never allow` rules, `If this fails:`, tests, and `Use <python module>` to reach the Python ecosystem. It compiles
  to readable Python 3.10+ plus a standard-library-only `thunder_runtime.py`: division and money are exact, rounding
  is half up, positions start at 1, `nothing` is never silently a value, and every failure names the Thunder line
  (TC5xx). The site's playground example (several `Receive` lines, `yes or no`, a condition continued on an
  `and …` line) compiles and runs as written. Reference: `docs/core.md`. Demos: `examples/core/`. Python is the only
  target so far.
- **`thunder new` now creates a Core project.** For an intent mission file, use `thunder init <Name>` (or
  `thunder new --mission <Name>`); `thunder new` says so when it runs.
- **Fix: a rule Thunder cannot translate never becomes `false`.** The scaffolds (`thunder gen`, all four targets),
  the executable targets (TypeScript, Python, C#, Java, Go, Rust, Kotlin, Scala, Elixir) and the in-browser
  translator used to replace an untranslatable rule condition with `false` (Python with no note at all), so generated
  or executed code silently skipped that rule and returned another answer. Now generation reports the new diagnostic
  **`IL-GEN-001`** ("Thunder could not translate the condition '…' for <target>: <reason>"), `thunder gen` prints it
  on stderr and exits 1, the generated rule throws with that message (`throw new Error(...)`,
  `raise NotImplementedError(...)`), and `thunder test --target`, `--all-targets` and `thunder conform --run` refuse
  to run that decision and report its cases as *not translated*, never as an answer. New API:
  `generateWithDiagnostics(ast, target)` and `translateDecisionsWithDiagnostics(ast, lang)`.
- **Fix: Money is exact, never binary floating point.** `Money` is a decimal with 2 minor units (or the currency's:
  `Money(JPY)` 0, `Money(KWD)` 3); extra precision is an error, never rounded; rounding, where a spec asks, is half
  up (a half goes away from zero), the same rule as Thunder Core's `round`. TypeScript Money was `number`; it is now `bigint` minor units with a generated zero-dependency
  `parseMoney` / `formatMoney` helper. Python Money was `float`; it is now `decimal.Decimal`. Decision inputs typed
  `Money` were `double`/`float64`/`f64` in every target; they are now `decimal` (C#), `BigDecimal` (Java), `int64`
  (Go) and `i64` (Rust) minor units, and a Money comparison a target cannot do exactly (Kotlin, Scala, Elixir, or
  multiplying Money) is refused with `IL-GEN-001`. The decision engine adds, subtracts and multiplies decimals
  exactly, so `0.1 + 0.2 == 0.3`. Plain contracts read `$12.30` as exact cents (and show `$12.30`, not `$12.3`), and
  reject `$12.305` instead of rounding it. JSON Schema / OpenAPI describe Money as a decimal string, not a number.
  See "Money is exact" in `docs/spec.md`.
- **Fix: a failed run is never a `null` answer.** The live target runners turned a missing toolchain, a compile
  failure, a crash or a timeout into `null` (and Python turned an exception into `None`), so a real null answer
  looked the same as a failure. Each run now returns `{ status: 'ok', results }` with one
  `{ status: 'ok', value }` or `{ status: 'error', kind, message }` per case (`kind`: `missing-toolchain`,
  `compile-failed`, `runtime-error`, `timeout`, `assertion-failed`, `not-translated`, `missing-input`), or a whole-run
  `{ status: 'error', kind, message }`. `thunder test --target` / `--all-targets` and `thunder conform` show
  `ERROR` with the kind and reason (and fail the run); a missing toolchain is still skipped. Conformance evidence
  counts an error as a failure. Types: `compiler/src/target-result.d.mts`. The playground's Code tab lists any rule
  that was not translated.
- **Fix: a case is never run with a made-up input.** A test case that left out an input was run in Java, Go, Rust
  and the others with `0`, `false`, `""` (or `$0` for Money), so a typed target answered for a value nobody wrote and
  its FAIL blamed the target (Python crashed instead). Every target now reports such a case as `missing-input`,
  naming the inputs to add. Target names print as TypeScript and C# (not Typescript and Csharp).
- **Say less: words only where Thunder is sure (`src/say-less.mjs`).** Every worded step is now checked after it is
  read, and a step stays in words only when its form is recognized and the words account for its code (every word from
  the code or Thunder's own wording, every value exact, no negation, and/or, comparison, arithmetic, cast, or named
  argument part dropped, no ambiguous names, recognized endings, certain block structure, inputs from the signature).
  Anything else is shown as its code, exactly as written. On new repositories graded independently the false rate fell
  from 10.4% to 3–4% (target 1% not yet reached; see docs/accuracy.md); steps explained fell from 90.0% to 81.7%.
  - **New fields (OpenThunder):** every step and flow node has `explained` and, when false, `notExplainedWhy`;
    functions and members have `explainedSteps` / `totalSteps`; the model has `explainedSteps` / `totalSteps`.
  - **C and C++ meaning trees:** `->`, unary `*` / `&`, C casts, typed and array declarations, `struct` / `static`
    declarations, C++ template calls (`static_cast<T>(x)` is a call, never a comparison), range-for with `const auto&`.
    Swift `try f()` is an expression, not a try block.
  - **Rules** are drawn only for a certain yes/no answer (`state.copy_ || state.base_` is not a rule); **doc comments**
    only from the `/** … */` right above a function (a `/*#__PURE__*/` no longer pulls in another function's doc).
  - **Reviews:** a question's two sides keep quoted text exactly (`hasattr(fp, "read")`, never `hasattr(fp, 0)`).
  - A length reads one way: "the length of password" (never "how many password").
  - `scripts/form-words.mjs` regenerates the readers' fixed wording list; `SAYLESS_DEBUG=1` prints why each step was
    shown as code.
  - Tests changed only where a reading correctly became code: gin#13 (an `if` with a setup statement other than the
    err idiom), ripgrep#3 (a loop over a pattern), Kingfisher#2 / Alamofire#3 (`guard case`), Rectangle#5 (`for …
    where`), nvm#18 (`test && cmd || other`), neofetch#3 and nvm#2 (`ls` alone is not "the files in ".""), #179
    (`out var`), vapor#8 (a closure with a capture list), the Swift `if let …, cond` reading, httr#19 (quotes inside a
    value), jquery#15 (`queue || []` is not "when that has no value"), #165 (the shown code is the source as written),
    and four expectations of "how many x" that now read "the length of x".
- **Fix (writing in Thunder):** an inline route handler's own model id (`auth.ts##POST/api/auth/register#3`) now resolves in `thunderWrite`, and `says` names only the changed step, once, when a one-line `if` holds several steps. Reported by OpenThunder.
- **Thunder review on every pull request (GitHub Action).** `uses: SkillsTechTalk/thunderlang@main` (the repository's
  root `action.yml`) runs `thunder review` on the pull request's two commits with the published compiler, writes the
  review to the job summary, and keeps one pull request comment up to date (found by `<!-- thunder-review -->`), with
  the workflow's own `GITHUB_TOKEN`. Inputs: `base`, `head`, `comment`, `fail-on` (none | risk), `paths` (globs),
  `version`. Pull requests from forks get the job summary only, and it says why; `pull_request_target` is never
  needed. Runs in your CI: no code leaves GitHub, no AI. Docs: `docs/github-action.md`. The `.thunder` check action
  moved to `SkillsTechTalk/thunderlang/check` (the old root action pointed at a package name that does not exist).
- **`renderReviewComment(review)`** (core, browser-safe): the comment, grouped by changed action, rule, or function,
  risks first, with honest counts (explained in sentences, shown as code, Thunder cannot check), a link to
  thunderlang.dev, and a size cap that leaves out whole entries and says "N more not shown".
- **`thunder review --base <ref> --head <ref> --format markdown|json --paths <glob,...>`**: flag forms of the existing
  positional arguments and `--json`, and `--paths` to review only matching files.

# 1.0.4

- **Fix: no false readings left in the fresh audit outside SQL.** An independent review of 1.0.3 on 32 repositories
  it had never seen (480 non-SQL samples) graded 53 readings false (11%). Each now reads true or is shown as code, and
  each has a regression test (`compiler/test/faithfulness-fresh-*.test.mjs`). What changed:
  - **Endings.** A bare `raise` / `throw;` passes the error on ("Stop: the same error again"), never "Gives back
    raise". Rust gives back its last expression (`Ok(n)`, `Some(v)`, a `match` arm, a value over several lines); Go's
    bare `return` with named results gives back those results; Ruby's last value is shown as given back; R's
    `stop_input_type`, `ui_abort`, `*_abort` and `stop_*` always stop; shell `exec prog` runs prog in place of the
    script (and `exec -a NAME prog` never "Runs -a"). `try … finally` and Swift `do { }` without `catch` no longer
    claim to handle any error. A value given back that could not be put into words says "Gives back `…`".
  - **Structure.** A brace-less `else if` / `else` after a braced `if` keeps its branch (C, C++, Java, JavaScript, …);
    a variable named `end` is a step, not the end of a block; `break` in a `switch` "Leaves the choice", never the
    loop; a check that returns before the rules (`if shape != Line { return shape }`) means the body is read as
    steps, so no rule card drops an answer; a C loop header inside `#if … #endif` no longer marks the steps after
    `#endif` as build-only; Go `if init; a ||\n b {` keeps its whole condition; Go `for {` keeps its body; Rust text
    over several lines is one value, not steps; Ruby calls over several lines are one step.
  - **Values, not yes/no.** `queue || []`, `(@cache[k] ||= {})`, `a << b`, `x.filterIsInstance<T>()` and value-giving
    calls are never worded "whether"; `+=` adds to a total; `== null` / `is None` / `== nil` say null / None / nil,
    never "empty"; Ruby `reject` keeps the items that do not match; a C/C++ function that returns an enum is not a
    yes/no rule; Swift `guard` on a known closure, `guard case T.x = v`, and `for x in xs where c` keep their meaning;
    `strncmp(a, b, n) == 0` (a prefix check) is never said as "a is b".
  - **Literal fidelity.** Quoted text keeps its spaces, case, sign, escapes, and quote characters (`"  put '"`,
    `` "`-Inf`" ``, `'"'`, `'\t'`); constants keep their names (`PATH_MAX`, R `.stroke`); shell quotes in a pattern are not
    text; PowerShell lists are never said with fewer items than they have, a backtick-escaped quote inside `$( … )`
    no longer swallows the next line, and a table made with entries is not "an empty table"; shell `$( … )` inside a
    list is one item; a path that goes on past an index is shown as written.
  - **Calls and creation.** `Status s = FindTable(…)` calls FindTable (C++); `Builder::new()….build()` is what build
    makes; a list or table made with items is not "empty"; `static` / `const` in a Rust body names a value; keywords
    (`unsafe`, `using`, `foreach`, `for`, …) are never "called"; `@GetMapping({"/vets"})` is GET /vets; a static
    `Factory::create()` saves nothing; `return md5(…)` gives back what md5 makes; `[ -d "$path" ]` asks about a
    folder; narrowing `static_cast` is kept.
- **Checker (`compiler/scripts/accuracy.mjs`).** `--seed N` picks samples in a seeded random order (`--only`
  narrows to one language); samples leave out test code (`*.test.ts`, `*_test.go`, `*Tests.swift`, `*Spec.*`, Rust
  `#[cfg(test)]` modules); the polarity self-check no longer flags `!= nullptr`, `!strcmp`, names that contain
  "no"/"not", Rust `matches!`/`cfg!`, TypeScript and Kotlin `!`/`!!`, or regex `(?!…)`, and now catches a question
  turned round at an "is" inside brackets and a Swift `guard` asked by a rule's name; «placeholders», `‹secrets›`
  and "(worked out when it runs)" are not invented values, and a workflow step is checked against its whole block;
  a step the run check cannot build a case for (JSX) is skipped, never a crash (`meaning.mjs` span fix).

- **Fix: SQL routines never read falsely.** An independent review of 1.0.3 found half of its SQL readings stated
  something false: an `ELSE`'s `RAISE` shown as an unconditional Stop, steps hoisted out of their `IF`, `CASE`, or
  `FOR`, `ELSIF x = 'id'` read as "Sets x to "id"", `IF v_done THEN LEAVE` read as "Yes: continue", `EXECUTE stmt`
  missing, and `"stack_created"` rewritten as "stack created". Routine bodies are now tokenized and parsed block by
  block (`compiler/src/sql-proc.mjs`) for PL/pgSQL, MySQL/MariaDB stored programs, and T-SQL:
  `IF`/`ELSIF`/`ELSEIF`/`ELSE`, `CASE` (with no `ELSE`, a value that matches no `WHEN` is an error, as the database
  says), `LOOP`/`WHILE`/`FOR`/`FOREACH`/`REPEAT`, labels, `EXIT`/`LEAVE`/`ITERATE`/`CONTINUE`/`BREAK` ("Leaves the
  loop", "Skips to the next round of the loop"), `RAISE`/`SIGNAL`/`THROW`/`RAISERROR` (a `RAISE NOTICE`, a
  severity-10 `RAISERROR`, or `PRINT` is a message, not a Stop; a severity-16 `RAISERROR` outside `TRY` reports the
  error and carries on), `RETURN` / `RETURN NEXT` / `RETURN QUERY` (rows added, "and carries on"; a set-returning
  function's last `RETURN` "Gives back the rows it has added"), `BEGIN … EXCEPTION … END` and `BEGIN TRY … CATCH`,
  `DECLARE … HANDLER`, `PREPARE`/`EXECUTE`/`DEALLOCATE`, cursors, and dynamic SQL (`EXECUTE format('…%I…', x)` →
  "Runs the SQL "…«x as %I»…"").
- **Faithful words.** Every condition and value passes the faithfulness gate or is shown as code; quoted text is held
  aside and kept exactly (`IN ('create_table')` stays `"create_table"`); `%` in a `RAISE` message pairs with its
  argument as a «placeholder»; two names compared read "is the same as"; `<>` and `NOT IN` are asked as written ("is different from", "is none
  of"), so a NULL lands on the side the code takes; MySQL `/*!50602 … */` versioned comments are read as the
  statements they are, on the versions that run them; a name whose words would read as logic
  (`v_is_default`, `p_control_not_null`) is kept as written; MySQL `@variables` and `@@system` values stay as written.
  A body whose blocks do not match (an `IF` without its `END IF`) is shown as not read, never guessed.
- **Inputs and spans.** Routine inputs come from a real parameter list (`IN`/`OUT`/`INOUT`, defaults, T-SQL
  `@params` with or without parentheses; `OUT` parameters are what it gives back); every routine and view spans its
  whole definition, not its first line.
- **T-SQL procedures** (`CREATE`/`ALTER PROCEDURE … AS BEGIN … END`, up to `GO`) are read; **dbt models** (Jinja
  templates) are listed as skipped with the reason, never guessed.
- Regression tests: `compiler/test/faithfulness-sql.test.mjs`, one case per false reading found.

# 1.0.3

- **Version:** ThunderLang now shares OpenThunder's version number, so the two always go together. 1.0.3 has the same contents as 0.5.12; nothing in the language or the compiler changed.

# 0.5.12

- **Fix:** a call through an instance made in the same file (`library = Library()` then `library.can_borrow(…)`; `const svc = new Service()` then `svc.canShip(…)`) links to the rule again, as in 0.5.11. Details "Rules it relies on" and Flow "Open the rule" depend on it. Reported by OpenThunder.

**Language: writing in Thunder** (`compiler/src/write-steps.mjs`; `thunderWrite` in `/core`; `thunder write <file>
--edit '<json>' [--apply] [--test "<cmd>"] [--candidate <file>]`). A person changes software in Thunder and the code is
written for them, then proven.
- **Thunder edits**, by function and step: `setValue`, `setCondition` (whole condition, comparison, one side,
  negation, add or remove an `and`/`or` part), `addStep`, `removeStep`, `moveStep`, `addStop`, `removeStop`,
  `addInput`, `removeInput`, `setGivesBack`, `rename` (an input, a name, or the function with its calls), and
  `addFunction` (simple cases). Each is validated against the meaning tree; one that does not fit is refused with the
  reason.
- **Written deterministically** for TypeScript, JavaScript, Python, and Go as a minimal patch: only the touched lines
  (often characters) change; comments, quotes, indentation, and formatting stay byte for byte.
- **Otherwise `needs-ai`** with a self-contained instruction for an AI coding agent (the compiler makes no AI or
  network call); code an AI wrote is checked by the same proof (`options.candidate`) and labeled **AI-written**.
- **Proven** by reading the changed files again: the edited steps equal the intended steps tree for tree, and every
  other function means the same (identical trees, and `thunder same`). A patch that fails its proof is never returned
  as written. `--test` runs a command on the change; `--apply` saves only then.
- On five audit repositories, 2,846 of 3,069 generated edits (92.7%) were written and proven, 210 needed AI, 13 were
  refused (`scripts/write-sweep.mjs`).
- `/zoom` Details has **Change this**: change a limit or add a Stop on the sample and see the Thunder edit, the code
  change, and the proof, computed in the browser; nothing is saved.
- `readCode(…, { allSteps: true })` also gives decisions their steps; `parseStatementSpans` gives each part's offsets.
- Fix: `thunder --help` is flushed before exit, so a long help is never cut off in a pipe.

**Fix (serious): `thunder same` could call different code "same".** It compared steps by their short words and
ignored the code of steps shown as code, so `x = a + b` and `x = a - b`, or `compute(o.items)` and
`compute(o.lines)`, were reported as the same. Steps are now also compared by a language-neutral signature of their
code (names in any convention, operators, values); when the words match but the code does not, the answer is "cannot
check: Thunder reads these the same, but the code differs at step N", with both lines. A faithful conversion across
languages is still proven the same.

**Language: the whole application, next two readers: Kubernetes YAML and Docker Compose (spec section 12).**
- **Kubernetes** (`.yaml`/`.yml` known by `apiVersion:` and `kind:` in its first lines; multi-document files and
  `kind: List`): each resource is a Resource (`resourceType` the kind as written, `address` `Deployment/api` or
  `Service/shop/web` in a namespace). Workloads (Deployment, StatefulSet, DaemonSet, Job, CronJob, Pod) know copies,
  image, command, ports, settings (`secretKeyRef` only named), CPU and memory, health checks in words, the user they
  run as, and their mounts; Services, Ingresses, ConfigMaps, Secrets (values never shown), PersistentVolumeClaims,
  ServiceAccounts, NetworkPolicies (in words), autoscalers, Namespaces, and kustomizations are read too; other kinds
  are still drawn, with their type as written.
- **Docker Compose** (`docker-compose.yml`, `compose.yaml`, `*.compose.yml`, `docker-compose.<name>.yml`): services,
  named volumes, networks, secrets, and configs are Resources (`compose-service`, `services.web`). A service knows its
  image or build folder, published ports and to whom, settings (`${VAR}` computed; secret-looking literals not shown),
  env files, volumes, what it starts after, networks, health check, restarts, user, limits, and profiles.
- **Links** with file and line: a Service **sends to** the workloads its selector picks; an Ingress to its Services; a
  setting that names a Service or Compose service exactly (`redis:6379`, `http://api:8080`) **sends to** it; ConfigMaps
  and Secrets are **read from**; Namespaces and Compose networks are **run in**; service accounts, storage claims,
  roles, `depends_on`, and named volumes are **used**. Links to resources in other files are drawn when the files are
  read together (same folder first; another folder only when exactly one has it). A Compose `build:` is linked to that
  folder's Dockerfile image by exact path, and a Kubernetes image to a Dockerfile whose folder has exactly its name.
- **Flow**: "Applying shop.yaml" (the order things are made) and "Starting compose.yaml" (networks and volumes, then
  each service after what it waits for: "Builds and starts api (from ./api), once db is healthy"; "Is the profile
  monitoring turned on?").
- **Permissions**: Role/ClusterRole rules ("can read (get, list, and watch) configmaps in the namespace shop") and
  RoleBinding/ClusterRoleBinding ("The service account ci/deployer can do anything (cluster-admin) in the whole
  cluster"), wide for `*` verbs or resources, cluster-admin, admin/edit cluster-wide, or a role given to everyone.
- **Facts**, two new kinds: `privileged-container` (`privileged: true`, SYS_ADMIN/ALL, host network/PID/IPC, the
  Docker socket or the node's root mounted) and `no-resource-limits`; and `runs-as-root`, `image-not-pinned`,
  `public-ingress` (NodePort, LoadBalancer, Ingress, a Compose port published on every address),
  `secret-in-plain-env`, `secret-in-plain-config`, and `wide-permission`.
- Helm and other `{{ … }}` templates are listed as skipped with the reason, never read as YAML. The YAML reader has
  `parseYamlDocs`: each document of a multi-document file parsed on its own, so one bad document does not hide the
  rest. `readableFile(path, head)` is now given each file's first lines everywhere a repository is read.
- Read on real repositories: kubernetes/examples, GoogleCloudPlatform/microservices-demo, docker/awesome-compose, and
  dockersamples/example-voting-app.
- thunderlang.dev/read has Kubernetes and Docker Compose in its picker, with a sample each.

**Language: the whole application, next two readers: Terraform and Bicep (spec section 12).**
- **Terraform** (`*.tf`): each `resource` is a Resource (`resourceType` exactly as written, `address`
  `azurerm_storage_account.main`) that knows its arguments in words: a value only when the file writes it
  ("Account tier: Standard"), a reference as what it names ("the location of the resource group rg (worked out when
  it is applied)", `computed: true`), nested blocks summed up in a line, `lifecycle { prevent_destroy }` as
  "Protected: Terraform refuses to destroy it". `data` sources are looked up (`existing: true`, "Looks up an existing
  subscription, made elsewhere"); a `module` is a Resource of its own ("Uses the module …"). `count`/`for_each` read
  "One for each item in the setting names"; `count = x ? 1 : 0` reads "one, only when …".
- **Bicep** (`*.bicep`): `resource` (`resourceType` 'Microsoft.Storage/storageAccounts', `address` the symbolic name),
  nested resources (full type, `parent::child`), `existing`, `module`, `for` and `if (…)`, `targetScope`, and
  `metadata description` as the file's purpose.
- **Links** with `file` and `line`: references, `depends_on`/`dependsOn`, and `parent`, as `runs-in`
  (`resource_group_name`, `service_plan_id`, `serverFarmId`, `parent`, …), `reads-from` (data sources, `existing`),
  `sends-to` (workspaces, endpoints), or `uses`; one link per pair, the most exact kind kept. A reference to a resource
  in another `.tf` file of the same folder is linked once the folder is read together.
- **Flow**: one Steps card per file, the order things are created from those links ("Keeps what it made in an Azure
  storage account", "Works in Azure", "Creates the resource group rg", "Creates the storage account main in the
  resource group rg"), with a question for each conditional resource and "For each …" for repeated ones.
- **Permissions** (`role?` added): `azurerm_role_assignment`, Key Vault access policies, AWS IAM (inline JSON,
  `jsonencode`, `aws_iam_policy_document`, trust policies, policy attachments), `google_*_iam_member`/`_binding`,
  and Bicep `roleAssignments` with 48 built-in Azure role ids named (checked against Azure Verified Modules: Owner,
  Contributor, Reader, Storage Blob Data Reader, Key Vault Secrets User, AcrPull, …), followed through a `var`.
  Wide: Owner/Contributor/User Access Administrator on a subscription or management group, `roles/owner` or
  `roles/editor` on a project, IAM `"*"` actions or changes on `Resource: "*"`, AdministratorAccess.
- **Settings** (`default?`, `type?`, `doc?`, `output?`, `from?`, `allowed?` added): `variable`/`param` (sensitive and
  `@secure()` only named), `locals`/`var`, `output`. Text says "given when it is applied (westeurope unless told
  otherwise)".
- **Facts**, new kinds: `storage-public`, `secret-in-plain-config`, `encryption-off`, `wide-permission`; and
  `public-ingress` for security groups, NSG rules, and firewalls open to `0.0.0.0/0`, `*`, or `Internet` beyond ports
  80 and 443 (ICMP reads "ping").
- Small HCL and Bicep parsers (no dependency, linear): strings with `${…}`, heredocs, for expressions, multi-line
  calls and ternaries, safe access and non-null assertions, lambdas, spreads, union types, decorators. A block or
  declaration that cannot be parsed is listed in `unknowns` with its line ("Not read yet: …"); the rest of the file
  is read.
- Read on real repositories: terraform-aws-vpc, terraform-aws-iam, terraform-google-network, two Azure Verified
  Modules for Terraform, two Azure Samples, and all 1,880 Bicep files of the Azure Verified Modules: every file read.
- thunderlang.dev/read has Terraform and Bicep in its picker, with a sample each; a Resource card says when it is
  looked up rather than made, and settings show their default and whether they are secret.

**Language: the whole application, first two readers: Dockerfiles and GitHub Actions workflows (spec section 12).**
- **Dockerfile**: each build stage is a Steps card ("Image build", or "The build stage" for `AS build`), its
  instructions in words: "Starts from node:22-slim", "Starts from the build stage", "Copies package.json and
  package-lock.json into the image", "Installs what it needs (npm ci)", "Sets NODE_ENV to production", "Opens port
  3000", "Runs as the user node", "Checks its health with …", and "Starts with …" last. `RUN` chains are split into
  steps; continuation lines, heredocs, `# escape=`, `--mount=type=secret` (named only) are read.
- The image a Dockerfile makes is a **Resource** (`kind: 'resource'`, `resourceType: 'docker-image'`, `address:
  'image:<path>'`) that knows what it starts from, its working folder, ports, user, start command, health check, and
  its ENV settings (a value only when the file writes it; a secret-looking one is never shown).
- **GitHub Actions**: each job is a pipeline member with a "When" badge (`route: { method: 'When', path }` and
  `when`): "When someone pushes to main", "When a pull request is opened", "When someone starts it by hand", "On a
  schedule: every day at 02:00 UTC" (else "On a schedule (cron …)"), several joined with "or". Steps: well-known
  actions in words ("Gets the code", "Sets up Node 22", "Builds and pushes the image"), others "Uses owner/action";
  `run:` one step per command ("Runs the tests", "Publishes the package to npm"; unknown commands "Runs `…`", kept
  and counted as only named); `if:` as a question (steps sharing one share the question; `always()` is a note, not a
  question); `needs:` as "After the Test job finishes"; a matrix as "For each …"; `environment:` as "Deploys to the
  production environment (it may need someone's approval first)"; `exit 1` as a Stop; `continue-on-error` noted.
  Shell `if`/`for`/`case`, `cmd || { …; exit 1; }`, `[ … ] && cmd`, heredocs, and quotes across lines are read.
- **Permissions** (`model.permissions[]`: `{ id, who, can, on, wide, why?, says, file, line }`): "This workflow can
  read the code"; `write-all` is wide: "can change everything in the repository (wide)".
- **Settings** (`model.settings[]`: `{ name, source, secret, file, line }`): parameters, variables, secrets (named,
  never shown), literals, and values worked out when it runs (`computed: true`). `${{ … }}` reads "worked out when it
  runs"; `${{ secrets.X }}` reads "the secret X".
- **Facts** (`model.facts[]`, what the file says, not advice): `write-all-permissions`, `untrusted-trigger-with-secrets`,
  `action-pinned-by-tag` (GitHub's own actions marked `firstParty`), `image-not-pinned`, `runs-as-root`,
  `secret-in-plain-env`.
- Model, additive: `files[].category` ('application' | 'infrastructure' | 'delivery') and `files[].skipped` (why a
  file could not be read); member kinds `pipeline` and `image-build`; links with `file` and `line`; Big Picture at app
  scope has `resources`, `permissions`, `settings`, and `facts`; Text lists Permissions and Settings.
- `readableFile(path, head?)` (read-repo and /core) says which language or format a file is; `Dockerfile`,
  `Dockerfile.*`, `*.dockerfile`, `Containerfile`, and `.github/workflows/*.yml|yaml` are read, and folder reading
  no longer skips `.github`. Hooks are in place for Terraform, Bicep, Compose, Azure Pipelines, Helm, and Kubernetes.
- A small YAML reader (no dependency): block and flow collections, quoted and plain scalars, block scalars with
  chomping, anchors, comments, and `${{ … }}` kept as text, line by line.
- Grammar: symbols `resource` (a block) and `permission` (a key), a `when` mark, elements Resource, Permission,
  Setting, Pipeline, and Image build, and Dockerfile and GitHub Actions in LANGUAGES. thunderlang.dev draws a
  Resource card, who can do what, and the settings; /read has a Dockerfile and a workflow sample.

**Language: the running system — what happened when it ran, on Thunder's pictures** (`compiler/src/running.mjs`,
`thunder runtime <folder>`). Evidence of a run is placed on the flows Thunder draws, so nobody needs to read a stack
trace or a log in the original language: per question, how many times each side was taken; per Stop, how many times
it happened with the error and message as seen; per ending, how many times it was reached; per action or rule, its
calls, failures, and average and slowest time, a Details sentence ("Ran 201 times; stopped with NotAvailable 117
times (58%), when Is the book's status on shelf? was No"), and the most-taken way through it.
- Sources, each an adapter to one event shape (`{ file, line, kind, side?, error?, message?, value?, durationMs?,
  count? }`): proof by running's records (`fromTrace`), stack traces (`fromStack`: Python tracebacks and pytest
  reports, Node/V8 stacks, Java with its causes, C#, Go panics), structured logs (`fromLogs`: JSON lines with a
  file/line or function, including Python logging, Google Cloud's sourceLocation, ECS, zap's caller; an error's
  stack in a log is read too), and OpenTelemetry spans (`fromOtlp`: OTLP/JSON with `code.filepath` / `code.lineno`
  / `code.function` or the newer `code.file.path` / `code.line.number` / `code.function.name`, with the exception
  event's stack).
- `explainError(model, stack)`: "Failed in Borrow, at “Adds book to student's books” (line 42): AttributeError: …;
  it got there because Is the book's status on shelf? was Yes and Can borrow? was Yes. Called from …". The answers
  that led there come from the flow as drawn and are left out when it does not show them.
- Honest by rule: counts only from evidence (no count is not zero); evidence that cannot be placed is listed as
  **not matched** with the reason (spec section 13).
- `thunder runtime <folder> --traces <file|dir> [--stack <file>] [--logs <file>] [--otlp <file>] [--member <name>]
  [--top n] [--json]` prints the flows in Thunder Text with counts ("- Ask: Is the book's status on shelf?  (line
  36)  (ran 201×: Yes 84, No 117)"), each error explained, and what was not matched.
- Site: Semantic Zoom's School library (Python) example has "What happened when it ran" at Flow and Details, from a
  recorded sample run (labeled as one), with counts beside each node and on each side.
- `modelText(model, id, { note })` and `pathsOf(flow)` are exported for tools that draw their own overlays.

**Language: proof by running — readings are checked against what the code actually does** (`compiler/src/executed.mjs`,
`thunder verify --run <folder>`). Thunder runs real code (the project's own tests, and made-up inputs for functions
that look free of side effects), records which way every question went and how every call ended, and compares that
with the flow it drew: when a condition held, the side Thunder says it takes then must hold the next step that ran;
a loop must reach its "For each" steps; a `return` must be one of Thunder's endings (and a rule's answer the value
given back); a `raise` / `throw` must be a Stop of the error Thunder names; reaching the end needs a "Done". Each
member is **executed**, **contradicted** (with the question, side, and line), ran with nothing to check, or not run;
only a run writes `member.completeness.level = 'executed'` (`markExecuted`). Python uses `sys.monitoring` and `ast`
(3.12+, no packages); JavaScript uses V8's own debugger in-process (`node:inspector`), no dependencies.
- Release gate: `npm run accuracy:gate` (`compiler/scripts/accuracy-gate.mjs`, in CI) fails when a run contradicts
  any reading of the fixtures (or configured repositories), when a step invents a value, or when a question's words
  or Yes/No side disagree with the code's polarity (a new check in `scripts/accuracy.mjs`: 0 of 4,494 questions in
  the eleven audit repositories).
- On real code (docs/accuracy.md): requests, urllib3, and werkzeug run by requests' 619-test suite, and Express by
  its own 1,290 tests. The runs found reader bugs, now fixed: Python `try … else:` and `for` / `while … else:`
  bodies were dropped from the picture; `with self.lock:` (no `as`) read "Calls with" and dropped every step inside
  it; JavaScript `else if` rules were all placed on the first `if`'s line; a SQL CHECK / UNIQUE refusal was quoted as
  if the database said those words (it is now described, not quoted).
- Decision nodes carry `whenTrue` ('yes' | 'no'): the side the code takes when its condition holds.

**Language: review in Thunder** (`compiler/src/review.mjs`, `thunder review`, spec section 14). A pull request is
shown by what it changed in meaning, in plain sentences, so it can be reviewed without reading the code diff.
`thunderReview(oldFiles, newFiles)` (exported from `/core`) pairs each action, rule, and function with its other
version (by file and name, by a name used once, by a route's code, or by meaning) and compares the ways it stops and
when ("Now stops with 403 Forbidden ("forbidden") when the x-admin-secret header is not the ADMIN_SECRET setting"),
rules by running both versions on every edge case ("the limit between Small fee and Big fee moved from 7 to 10 days
late", with the case 8 days late as evidence), inputs, what it gives back, what it changes or reaches (another
service, a payment, stored data), what it relies on, addresses, records and choices, new, removed, renamed, and moved
functions, imports, and code outside every function. Items are ordered risk, meaning, form, each with the before and
after. "Only the form changed" is said only when it is shown (same code apart from spacing and comments, consistent
renames of names the function declares, or a rule with the same answers on every edge case); when Thunder's words
read the same but the code differs, it says "Changed, check". Infrastructure and pipeline files are flagged to check,
not read. `thunder review <base-ref> [head-ref] [--json] [--out file]` reads both versions from git (no network) and
prints Markdown for a pull request comment; `.github/actions/thunder-review` posts and updates one comment with the
adopting repository's own token (not enabled on this repository). Decision nodes in the model now carry `holds` (each
side of a yes/no question as a statement) and Details' `when` entries a `says`, so sentences read "when the header is
not the setting" rather than quoting the question. /zoom shows a sample review computed by the compiler.

**Language: the whole system — calls across files and services** (`compiler/src/system.mjs`, in `/core`). The model
now links a step's call to the member it calls in another file, and a request or event to the code that handles it
(docs/spec.md, "The whole system"):
- **Calls across files**: `links[]` gains `kind: 'uses'` entries with `crossFile: true`, the target's `file`, and the
  calling step's `line`, resolved through imports: JS/TS ES modules, CommonJS, re-exports, tsconfig path aliases,
  workspace packages; Python absolute and relative imports and packages; Go packages (by `go.mod`) and the same
  package's other files; Java/Kotlin imports by class, C# `using`, PHP `use`, Ruby class names, Rust `use crate::`.
  Methods are followed through declared types (fields, constructor parameters, Go receivers), and overloads by how
  many values a call gives. The calling flow node gets `uses` and `usesFile`, so Open → opens the other file.
- **Service calls**: `kind: 'sends-to'` links an HTTP request the library catalog recognizes to the route in this
  repo with the same method and path (path parameters are wildcards; Next.js route files count), an event or queue
  message to its listeners by name, and a Celery `delay()` to its task.
- **Never guessed**: `model.notLinked` lists what was worth linking and could not be, with the reason (external
  package, dynamic import, computed URL, another service's host, no or two matching routes, an interface).
- **Views**: `readLevel(model, 'big-picture')` for the app adds `calls` (which areas call which, with examples) and
  `notLinked`; `uses`/`usedBy` and Details' `reliesOn` say the file, service, and route; Details adds the member's
  `notLinked`. The site shows "How the parts connect", "Open in orders.ts →", and the file of each link.
- `collectReadableFiles(root, { manifests: true })` also returns go.mod, package.json, and tsconfig/jsconfig files.
- On the eleven audit repositories, of calls whose name matches a function defined in another file, 47.8% are now
  linked (55.5% where that name is defined only once in the repo; cobra 82%, gson 75%, formik 61%, requests 51%);
  the rest are mostly calls on values whose type is not written down. Reading time is about 1.04× before overall.
- A comment with an apostrophe (`// it's`) no longer stretches a TypeScript class or interface over the functions
  after it (they were wrongly owned by it, so their ids lose that owner); `lift.mjs` finds line numbers without
  re-splitting the file each time.

**Language: JavaScript functions with no declaration of their own are items.** `exports.x = function`,
`module.exports.x =`, `obj.method = function`, `Foo.prototype.bar = function`, functions inside functions (the inner
`app` in Express's `createApplication`), object-literal methods, and anonymous callbacks (`app.use(function …)`,
`.then(function …)`, block-bodied arrows) are now items, named by what they are assigned to or
`<parent> › callback at line N` (items carry `assignedTo`, `callback`, `passedTo`). Prototype methods belong to their
Thing, and `function Foo()` is how a new Foo starts; an object given two or more methods (`res.json`, `res.send` on
`var res = Object.create(…)`) is a Thing. Declared functions keep their ids, and methods owned by assignment keep the
id they had. Test bodies (`describe`/`it` callbacks) stay tests; Big Picture does not list callbacks on their own.
On Express, the share of recorded executions Thunder can place on a member went from 71.9% to 99.7% (functions
drawn in lib/: 76 to 109).

**Language: no loss — every detail, one level down** (`compiler/src/meaning.mjs`, `compiler/src/round-trip.mjs`).
Thunder's words stay short, and nothing in the code is lost: every step now carries `expr`, its full meaning as a
small language-neutral tree (`thunder-expr-v1`): calls with their whole callee path and every argument, assignments
with their full target (index, keys) and value, conditions with every operand and negation, exact literals, object,
list, and JSX contents, lambdas (their body is the step's children), returns and throws with value, error type, and
message. What the reader cannot read exactly is `{ kind: 'code', text }`, never a guess.
- **Details** gives each step its `expr` and `detail`, what the short words leave out ("Calls save — with: order,
  { validate: false }"). **Thunder Text** stays short; `modelText(model, id, { full: true })` (and Text with
  `{ full: true }`) shows every argument and value. On the eleven audit repositories, a reader can now see 97.4% of
  each step's code names in Details, against 59.5% in the short words (58% before, counted the old way).
- **Code → Thunder → code.** For TypeScript, JavaScript, Python, and Go, a step's tree is written back as code, read
  again by the same reader, and compared: 99.4% of 9,965 steps come back exactly (every step that was read into a
  tree; the rest are kept as code), none different. Conditions and values made of names and operators are also run
  before and after on generated inputs (Node, Python): 1,069 run the same, none differently (Go is compared by tree
  only). `scripts/accuracy.mjs` adds "names kept (Details)" and "steps round-trip exact" (and `--steps` to list
  failures); 465 of 25,864 steps across all eleven repositories are still kept as code (docs/accuracy.md).
- **The faithfulness gate reads the tree**: a condition's negations and comparisons are counted from `expr` when it
  parses (a TypeScript non-null `x!` is no longer a negation; operators inside strings never count), and
  `wordsAgree(step)` checks that every number, quoted text, and "Calls X" in the words is in the tree (no step on the
  eleven repositories disagrees).
- Reader fixes the tree found: `i++` at the end of a line (Go, JavaScript without semicolons) no longer swallows the
  next statement; a one-line `if (x) { a(); }` no longer puts its block in its words; `case A: case B:` keeps both
  labels in its tree; Kotlin `require(x) { "message" }` keeps its message.
- No existing test changed.

**Language: C, C++, and Swift.** Three more languages (with R, shell, and PowerShell below, seventeen in all). `.c` is C; `.cc`/`.cpp`/`.cxx`/`.hpp`/`.hh`/`.hxx`
are C++; a `.h` is C unless it uses classes, namespaces, templates, or `::` (C++ lines kept for C++ callers inside
`#ifdef __cplusplus` do not count); `.swift` is Swift. Pasted code is recognized too.
- **Functions.** C and C++ functions are found by walking scopes (file, namespaces, `extern "C"`, classes): return
  types on their own line, `static`/`inline`, macros, templates, attributes, constructors with initializer lists,
  destructors ("Clean up"), operators, and `Type::method` definitions (with the type they belong to). Swift `func`,
  `init`, subscripts, computed properties, and Vapor routes (`app.get("orders", ":id") { req in … }`,
  `routes.post(…, use: handler)`, literal `grouped(…)` prefixes). Doc comments: C/C++ `/* … */`, `/** … */`, `//`;
  Swift `///`.
- **Steps.** C/C++: `malloc`/`calloc`/`new T[n]` ("Gets memory for 10 books as books"), `free`/`delete` ("Frees buf"),
  `memcpy`/`strcpy`, `memset`, `strlen`, `strcmp(a, b) == 0` ("a is b"), `exit`/`abort`, `cout`/`printf`, `p->x`,
  casts, declarations, designated initializers, labels and `goto`, `do … while` (also Allman style), endless loops,
  range-for, `try`/`catch` by type, `throw;`, lambdas as their own sub-flow, `(void)x` skipped. A C/C++/Swift
  `switch` is one question with one side per case; a C case without `break` says "then carries on into the next
  case". Swift: `guard … else` ("If not: …" with the Stop inside), `if let`/`guard let` ("x is set"), `defer`,
  `do`/`try`/`catch` by type, ranges (`0..<3` is "from 0 to 2"), enum cases (`.cancelled`), trailing closures,
  one-expression bodies, `throw LibraryError.full`, Vapor `throw Abort(.notFound)` ("Fails with 404 Not Found").
  C error returns stay what the code says ("Returns -1 early if fd is less than 0").
- **Things.** C `struct`/`typedef struct` (Data, or a Thing when functions take it first or are named after it, with
  the type's name left out of the label) and `enum` (shared prefixes dropped); C++ `class`/`struct`/`enum class`,
  methods outside the class (also in another file), constructors, initializer lists, and default member initializers
  as starting values; Swift `class`/`struct`/`actor`/`enum`, `extension` methods (also in another file), `init`, stored
  properties with defaults; `protocol` is a contract, not a Thing.
- Measured on redis (227 C files, 5,667 functions, 95% of steps explained), nlohmann/json and fmt (C++, 87–90%),
  Alamofire and vapor (Swift, 92–96%), no reader errors; see the PR. The older readers are unchanged (the switch
  grouping, `blockBrace`, and C/Swift wording run only for the new languages); `readableLanguage(path, source?)`
  takes the source to decide a `.h`.
- thunderlang.dev says fourteen languages; /read has C, C++, and Swift samples, and the Original view colors them.

**Language: C, C++, and Swift held to the faithfulness bar.** The C, C++, and Swift readers pass the faithfulness
gate (`faithful.mjs`, below) and fix every false or misleading reading found in a hand
review of fmt, nlohmann/json, redis, Alamofire, and vapor (see docs/accuracy.md, "C, C++, and Swift"):
- **Text with values inside** (docs/spec.md): `printf`/`fprintf`/`snprintf`, `fmt::print`, `cout <<`, and Swift
  interpolation keep every literal character and show each value as a «placeholder» (`"«dir»/alias «n»\n"`,
  `«x as %5.2f»`); text whose values cannot be paired is shown as code.
- C/C++: macros in front of a return type are dropped (`FMT_CONSTEXPR void` gives back nothing; `auto f() -> T`
  gives back T); `using` is no step; `*p = v` "Writes v where p points"; `+=` of a call adds; bit operators,
  statement ternaries, and multi-name declarations are code; brace-less `for`/`while`/`if` (also nested, `++q`,
  `*err = …`, `[[unlikely]]`) keep their bodies on the right side; `events[i].mask` and `c->argv[j]->ptr` keep their
  index; `p != nullptr` and `!strcmp(a, b)` pass the gate; steps under `#if`/`#elif`/`#else` say which build runs
  them; a block starting `p->x = …` is no longer cut as a lambda parameter; goto labels keep their names.
- Swift: a one-expression body (also a switch or if/else body, a trailing closure, a Vapor route closure) gives back
  its value; `[Character]` parameters are inputs; a String property is never a yes/no rule; `Logger(…)` and Apple C
  functions (`SecPolicyCreateSSL`) are not "writes a message"/"a new"; `guard case .x = event` asks about event;
  `T.self is String.Type`; `for _ in xs`; code shown "not explained" is exactly as written.
- Regression tests: `test/faithfulness-c.test.mjs`, `-cpp`, `-swift` (one per false or misleading sample).

**Language: readings never say something false — the faithfulness gate** (`compiler/src/faithful.mjs`). A hand
review of 330 real readings found 57 false ones; re-graded after this change, none of them is false and 5 of the 53
misleading ones still are (docs/accuracy.md). Before Thunder shows words for code, it checks that the words keep
everything the code says, and shows the code (marked "not explained") when they cannot:
- Conditions are split at their top-level and / or, each part said on its own, and each part must keep its
  negations (`!`, `not`, `!=`, `!==`, `is not`, `not in`, `unless`) and comparisons. Compound questions are asked as
  written, so the Stop is always on the side the code takes (`!body || used` read "Body or used? No: stop"); only
  `unless` flips a whole question. `=== null` and `=== undefined` are told apart, `typeof x === 'string'` reads "x
  is text", PHP `is_string($x)` "x is text", `x instanceof Foo` "x is a Foo"; a question is asked by a rule's name
  only when the condition is that call alone; `!==` before `null` no longer reads "! is empty".
- Values keep what they are made of: `headers[key] = v` reads "Stores v under key in headers" (it read "Sets headers
  to …"); a returned `a && b` / `a || !b` keeps every part; multi-line returns and assignments are read whole (JSX
  `return (` reads "what to show on screen"); `a or b` keeps its fallback; `*=`, `??=`, `||=`, `.=`, Go `append`
  and PHP `$a[] =` say what they do; a call names a value only when it is the whole value; a returned function is
  shown with its steps.
- Nothing is dropped or moved: a loop's `continue` / `break` are steps ("Skips to the next one", "Leaves the loop");
  a brace-less `if (x)\n  stmt;` keeps its statement; a C-like switch is one question with each case's steps under
  it; Go `t.Fatal` / `t.Errorf` and Rust `cfg!` chains are no longer "Checks: …: nothing"; PHP `foreach ($a as $k =>
  $v)` is a loop; `//` or PHP `#` inside a string no longer cuts the body short; a loop whose body could not be read
  is shown as code; a function is drawn as a rule only when every statement was read into it (partial rules hid
  later checks).
- `next(…)` passes an error on only in middleware (`(req, res, next)`, a route, a `NextFunction`); a .NET handler
  delegate "returns the answer of the next handler"; a local helper named `next` is an ordinary call.
- Smaller fixes: messages are no longer cut at an inner quote; PHP `$a.$b` joins text (it read "the a's b"); Go
  `return out, err` gives both back; Kotlin `?: return null`, `require`, abstract `fun`s; Ruby implicit last values,
  `unless`, one-line blocks, `case … else`, `halt`; Python continued lines and bare `self.x`; destructured inputs;
  a fetch `Request` / `Response` is an input outside web handlers.
- Tests updated where they encoded a lossy reading: "whether proxy and …" is now "whether proxy is set and …", a
  keyed store reads "Stores True under arg in seen", a switch's cases hold their steps, and a value keeps its owner
  ("otherwise the order's total", "Sets name to the user's name").

**Language: common libraries, read as what they do** (`compiler/src/libraries.mjs`). Calls into well-known libraries
read with their arguments instead of "Calls find unique": ORMs (Prisma, Mongoose, Sequelize, Django, SQLAlchemy,
Spring Data incl. derived names like `findByEmailAndActive`, Entity Framework, GORM, `database/sql`, ActiveRecord,
Eloquent and Laravel's query builder) say what they find, save, change, or remove and by what ("Finds the user whose
email is email"); HTTP clients name the method and address ("Sends a POST request to …/orders"); tokens, passwords,
caches, Stripe, email, background jobs, JSON, files, and the current time read in words. Go's `if err := <call>; err
!= nil` says what could not be done ("If it cannot find the first user whose id is id").

**Language: inputs and outputs, read accurately.** Measured on eleven open-source repositories with the new
`scripts/accuracy.mjs` (see docs/accuracy.md):
- What goes in says where it comes from: "the x-admin-secret header", "force (in the address)", "email (sent in the
  request)"; Details gives each input's kind when the code says it ("days late: a number", "request: a
  PingResource"). Plumbing is decided by type when there is one, so `Handle(PingResource request, …)` takes a request.
- What comes back: an action's "You get back" lists every way it ends ("success (yes) and data (result); or it stops
  with 403 or 500"); returned objects give their plain values; `yield` gives back one at a time; a redirect and
  `next()` end the response ("Lets the request go on to the next step"); a bare `return` after a Stop is not a new
  ending, and nothing after a Stop on the same path is listed as an ending.
- Conditions: `!==` reads "is not" (it read as a stray "!"); request and settings idioms read as words with their
  names kept exactly (`req.headers['x-admin-secret'] !== process.env.ADMIN_SECRET`: "Is the x-admin-secret header
  the ADMIN_SECRET setting?"); dynamic imports read "Loads … from ./lib/…".
- Text inside quotes is never changed (it was: "charset_normalizer" became "charset normalizer").

**Language: what a handler sends back.** A response sent to the caller reads as what the person gets back:
`res.json(user)` reads "Returns user" (not "Calls json"), `res.status(201).json(order)` "Returns order (201 Created)",
`res.sendStatus(204)` "Returns nothing (204 No Content)", `res.render('profile')` "Shows the profile page", across
Express, Fastify, Koa, Gin, ASP.NET (`Ok`, `CreatedAtAction`, `NoContent`), Spring (`ResponseEntity`), Flask
(`jsonify`), and FastAPI (`JSONResponse`). Their error forms (`NotFound(...)`, `ResponseEntity.notFound()`,
`res.sendStatus(404)`, Gin `c.JSON(http.StatusNotFound, …)`) are Stops with their status. Details lists them under
what it gives back and when.

**Language: R, Bash/POSIX shell, and PowerShell.** Thunder reads three more languages, each by its own module
(`rlang.mjs`, `shell.mjs`, `powershell.mjs`, with a shared phrasebook of command-line tools in `commands.mjs`) into
the same items as every other language.
- **R** (`.R`, `.r`): `name <- function(a, b = 3)` functions; `if`/`else if`/`else`, `return()` guards, and `switch()`
  (with fall-through) as decisions; `for`/`while`/`repeat`, `stop()` as a Stop with its message, `warning()`,
  `message()`, `tryCatch(error =, warning =, finally =)` as handlers and what always runs at the end, the implicit last
  value; `library()` as setup; data-frame pipelines (`|>`, `%>%`) one verb at a time ("Keeps only the rows where total
  is more than 100", "Groups the rows by region", "Sorts the rows by revenue, highest first"); `R6Class`,
  `setRefClass`, and `setClass` as Things; roxygen `#'` as the author's note; plumber `#* @get /path` as actions;
  testthat tests.
- **Shell** (`.sh`, `.bash`, `.zsh`, `.ksh`, and extensionless files with a shell shebang): a linear lexer and parser
  for words, quotes, `$(…)`, heredocs, pipes, `&&`/`||`, `if`/`elif`/`else`, `for`, `while`/`until`, `case`, and
  functions. Tests in words ("the file … exists", "x is empty", "is at least"), `exit N` as a Stop with the message
  echoed to stderr right before it, `set -euo pipefail` as a note, `trap … EXIT` as what runs at the end,
  `cmd || { …; exit 1; }` as a question, and docker, kubectl, helm, az, aws, gcloud, git, npm, curl, and file commands
  by what they do. The script's own top-level code is one item named after the file. Shell has no classes, so it has
  no Things (it is left out of `THING_LANGUAGES` on purpose).
- **PowerShell** (`.ps1`, `.psm1`): `function Verb-Noun` with `param()` inputs and their kinds, comment-based help
  (`.SYNOPSIS`) as the author's note, `if`/`elseif`/`else` and `switch` as decisions, `foreach`, `ForEach-Object`,
  `try`/`catch [Type]`/`finally`, `throw` as a Stop, `Write-Error` as a Stop only when errors are set to stop,
  comparison operators in words, cmdlets by Verb-Noun ("Gets the Azure resource groups"), `class` and `enum` as Things
  and Choices, Pode routes as actions, Pester tests.
- `readableLanguage(path, source)` reads an extensionless file as shell when its first line is a shell shebang;
  `collectReadableFiles` looks at the first bytes of extensionless files to find them.
- Flows link a shell or PowerShell call to the function it runs (by the step's callee). Steps that write a message
  or send an HTTP request get the "send" and "ask" shapes.
- `/read` has R, Shell (Bash), and PowerShell in its language picker, a sample for each, and editor colors for them.
- `scripts/language-audit.mjs` audits tidyverse/dplyr, nvm-sh/nvm, and PowerShell/PSScriptAnalyzer, and leaves a
  script's own functions out of its top-level item's branch count. Spec section 9 updated.

**Language: R, shell, and PowerShell held to the faithfulness bar.** A hand review of 112 samples (nvm, neofetch,
posh-git, PSScriptAnalyzer, httr, dplyr) found 41 readings that stated something false (D) and 14 that misled (C);
after this change the same samples have 0 D and 0 C (each fix has a regression test in
`test/faithfulness-{shell,powershell,r}.test.mjs`).
- **Text with values inside** (spec section 9): quoted text keeps every literal character as written, escapes included,
  and each inserted value is a `«…»` placeholder: a plain variable by its exact name (`"${NVM_DIR}/alias"` →
  `"«NVM_DIR»/alias"`), anything else by its code (`«$1»`, `«${1-}»`, `«$(cat)»`). printf, sprintf, glue/cli, and
  PowerShell `-f` pair each conversion with its argument (`«n as %5d»`); when they cannot be paired the step is shown
  as code. Names are no longer turned into words inside quotes ("{nvm dir}", "{all the inputs}"), and quoted text is
  never rewritten by the possessive pass (`liblzma.so` was "the liblzma's so", `binfmt_misc` "binfmt misc").
- **Shell**: `${x#p}`, `${x%%p}`, `${x/a/b}`, `${x:+w}`, `${#x[@]}`, `${x[0]}` say what they do (they read as the bare
  variable before: "Sets version to version"); `${x:-d}` says "empty or not set", `${x-d}` "not set"; arithmetic
  Thunder cannot say exactly (`?:`, commas inside conditions, `++` in a test) is shown as code; `a && b || c` runs `c`
  when a or b failed (it was read as "only if a worked"); `test && a || b` is if/else only when `a` cannot fail; a bare
  `return`/`exit` gives back the last command's code (it said "success"); `$1`…`$9` inside single quotes (awk) are not
  inputs; `$(< file)` is the file's contents; case patterns are shown as written; `read -a … <<<`, `printf -v`.
- **commands.mjs**: `curl` sends to its address (not to the value after `--max-time`); `wget --version` / `curl
  --version` download nothing; `find` with `!`, `-prune`, `-links` shows those tests as code instead of dropping them;
  `head`/`tail -1` keep their count; `git config name` reads the setting; `choco -s .` is a source, not a package.
- **PowerShell**: conditions pass the faithfulness gate (`-not`, `-ne`, `-and`, `-or` counted like `!`, `!=`, `&&`,
  `||`; otherwise the code is shown); arguments run to the next space (`-Color $s.X` no longer splits); `$_` in a catch
  is "the error"; `$args[0]` is "the first input"; spaces inside quoted text are kept.
- **R**: calls not put into words keep every argument; `names(x) <- v` is "Sets the names of x"; `if`/`switch` used as
  a value sets the variable on each side; `is.null` says "is NULL"; `cat` keeps escapes and its separator;
  `!(a && b)` is shown as code, not rewritten.
- **Shared (ported from fix/faithfulness, identical code)**: `src/faithful.mjs`, `test/faithfulness-helpers.mjs`;
  `askAsQuestion` asks a compound condition as written and a code condition as code, and asks by a rule's name only
  when the condition is that call (`askedByRule`); words inside quotes, code, and placeholders are never the question's
  verb ("^«COMMAND» is an alias for" is not split at "is"). `req`/`app` are plumbing only in web handlers.

# 0.5.11

**Language: choices among cases, and inner functions, in the flow.**
- A `switch`, `when`, `match`, or `select` is one question with one side per case ("Chooses by score": "When it is
  from 90 to 100", …, "Otherwise"), not a yes/no question. Flow blocks carry `cases: [{ label, blocks }]`, the
  decision node `cases: true`, and its edges `label: 'case'` with the case's `text` (the edge into an inner function's steps is `label: 'nested'`). Without an Otherwise, "None of
  these" carries straight on.
- An inner function (a React hook, a callback, `go`/`defer`, a closure) is its own sub-flow (`nested: true` on its
  block): a return or stop inside it ends only that function, and the outer flow carries on from the step. Details no
  longer lists its returns and stops as the outer action's endings.
- Destructured parameters (React props `{ userId, name }`) are what goes in: "user id, name".
- SQL is in the reader on thunderlang.dev/read, with a sample; pasted SQL is recognized.

# 0.5.10

**Language: SQL.** Thunder reads `.sql` files: tables become Data or Things (columns in words, defaults, always
set, what they point to), `CREATE TYPE … AS ENUM` becomes Choices, `CHECK` and `UNIQUE` become rules the table
enforces (a No stops the row: "Refused by the database"), and views, functions, procedures (PL/pgSQL), and triggers
become steps. PostgreSQL first; MySQL, SQLite, and SQL Server where their syntax agrees. Spec section 9 updated.

**Read once.** `readFiles(files)` (in `/core`) reads every file once; `thunderModel`, `thunderizeFiles`, and
`sameMeaning` reuse each file's `reading`, with identical results. On Django (2,376 files) the three stages together
take 3.8 s reading once, against 11.6 s when each stage reads. The model no longer checks every Thing against every
member when it tidies empty classes (13.3 s to 3.4 s on Django). `scripts/perf.mjs` reports both totals.

**Language: Big Picture in all ten languages.** Classes, structs, records, data classes, and enums become Things,
Data, and Choices in Java, C#, Kotlin, PHP, Go, Rust, and Ruby, as they already did in Python, TypeScript, and
JavaScript: what each knows (with its kind in words and how it starts, from constructors, `init`, `__construct`,
`initialize`, Go `NewX`, and Rust `new`), its choices, its doc comment, and what it can do. Go methods with a
receiver and Rust `impl` blocks belong to their type although they are written outside it. Interfaces and traits
are contracts, not Things. Empty error classes are left out (errors show where they stop a path); other empty classes
are records. Checked on cobra, log, MediatR, gson, timber, guzzle, and sinatra.

**Language: Details for web handlers.** What follows a guard that can stop only happens on its other side (an
action's answer says "when Is org set? Yes", not "Always"), and a returned object names its keys ("Gives back org,
repos, avg, and failing").
**Language: functions inside functions, values chosen by if / match / when, do … while, and Go select are read.**
Fewer steps are left as code ("Not read yet"); see docs/language-audit.md for the numbers on 11 open-source repos
(formik branches shown 52% → 91%, timber 73% → 91%, cobra 64% → 81%).
- Functions written inside a function show their own steps under the step that holds them (marked `nested: true`):
  React `useEffect` ("When this first shows on screen, and whenever user id changes", "Every time this is drawn on
  screen", cleanup "When this is taken off the screen, cleans up"), `useMemo` ("Works out full name and remembers
  it until user changes"), `useCallback` and `use…Callback` ("Defines how handle save works"), inner functions and
  Python inner `def`s, Go `go func() {…}()` ("Starts these steps running alongside, without waiting for them") and
  `defer func() {…}()` ("At the end, runs these steps"), Go function values, Java/C# lambdas, Rust closures,
  Kotlin trailing lambdas (`user?.let { … }` reads "If user is set", `repeat(3)` "Repeats 3 times"), Ruby `do`
  blocks, `setTimeout` ("After 300 milliseconds"), event listeners (`Whenever "click" happens`) and promise
  callbacks ("When load is done", "If load goes wrong"). `return new Promise((resolve) => { … })` reads "Makes a
  new Promise with these steps", then "Returns a new Promise". Python `with`, C# `using`/`lock` and Java
  `synchronized` blocks show their steps (Java `synchronized (x) {` is no longer read as a function).
- `if` used as a value reads like a ternary: Kotlin `val x = if (a) b else c`, Rust `let x = if a { b } else { c }`,
  Ruby `x = if a then b else c end` ("Sets bonus to 5 if score is more than 90, otherwise 0"). Over several lines
  it reads as the question, each side ending in "Sets label to …" (or "Returns …" for `return if` / `return when`).
- The arms of a Rust `match`, Kotlin `when`, C# `switch` expression and PHP `match` are read one by one, each with
  what it does: "When it is from 0 to 49" → "Sets label to "fail"", "When it is stop or halt", "Otherwise".
  Kotlin `when (x) {` reads "Chooses by x" (was "If x is set").
- `do { … } while (cond)` reads "Runs once, then repeats while …" with its steps (was "Calls do" plus a separate
  loop with no steps). `for (; i < n; i++)` reads "Repeats while i is less than n".
- Go `select` reads "Waits for whichever of these is ready first" (with `default`: "Checks which of these is ready,
  without waiting"); its cases read "When msg arrives from ch", "When ctx is cancelled or times out", "When 5
  seconds have passed", "When 1 can be sent to out", "If none is ready yet". `fallthrough` reads "Carries on into
  the next case too". `switch {` reads "Checks these cases in order" and its cases "When age is more than 65".
- A `case 'a':` / `default:` label is a statement of its own, so the first step of every case is shown (it was
  folded into the label). A bare `{ … }` block inside a case is read in place.
- Also fixed: a Python comprehension filter (`[i for i in xs if keep(i)]`) is no longer read as "If keep(i)]";
  an `if` condition written over several lines is read whole; `(x as T).then(…)` keeps its parentheses;
  `delete registry[name]` reads "Removes name from registry"; Ruby `else "value"` on one line keeps its value.

# 0.5.9

**Language: redirects say where the person goes.** A redirect reads "Sends the person to /login" (or "the Google
auth URL", "the dashboard page") instead of "Gives back the result of redirect", and has its own step kind,
`redirect` (mark ↪), in `THUNDER_VISUAL.does`. Fastify and Express `redirect`, `Response`/`NextResponse.redirect`,
Flask/Django/Next `redirect(...)`, `HttpResponseRedirect`, FastAPI `RedirectResponse`, Laravel `redirect()->route()`.
Found by OpenThunder on its own sign-in route.

# 0.5.8

**Language: Details is a fact sheet.** `readLevel(model, 'details', id)` now gives what you need to check before you
trust or change an action or rule, computed by the compiler: `stops` (every way it can stop, the error, the message
people see, and the answers that lead there), `givesBack`, `changes` (data it changes, saves, or sends), `inputs`
(and the lines where each is used), `reliesOn` (each rule or action it uses, summarized), for rules `answers` (in
words) and `limits` (exact ranges found by running the rule, e.g. 0 or less: No fee, 1 to 7: Small fee, 8 or more:
Big fee), and `openQuestions` (what the code cannot tell you). The step list stays as `steps`.

**Language: web handlers read the way people think about them.**
- An HTTP error response is a **Stop** with its status and message: Fastify `reply.code(400).send({ error })`,
  Express `res.status(404).json({ message })`, `new Response(..., { status })`, FastAPI `JSONResponse(...,
  status_code=...)`, Flask `return ..., 400` ("Fails with 400 Bad Request: \"slug is required.\"").
- Facts a handler unpacks from the request (`const { slug, name } = request.body`, `req.params`, `request.json()`)
  are what goes in; framework plumbing (`request`, `reply`, a database session) is not.
- A one-line `if (x) return reply.code(400).send({ ... })` keeps its return; the object's braces are not a block
  (found by OpenThunder).
- `if (!slug)` reads "If slug is not set" (asked as "Is slug set?") instead of "If not slug".

# 0.5.7

**Language: the five reading levels.** Every Thunder view now offers the same five levels, in this order, with
these names: **Big Picture** (what is it, and what can it do?), **Flow** (how does it go?), **Details** (exactly
what happens, and how sure is Thunder?), **Text** (what does it say, in words?), and **Original** (which code says
so?). They are separate from **places** (App, Area, File, Thing, Action, Rule): where you are versus how deep you
read. Spec section 3 defines both.
- `LEVELS` (names, questions, what each shows) and `PLACES` in `THUNDER_VISUAL` and `/core`.
- `readLevel(model, level, focus)` in `/core`: exactly what a level shows for the whole app, one Thing, or one action
  or rule. Details lists every step in order with its line, its path (Yes, No, For each), what was not explained,
  and what it uses and is used by. Flow and Details without an action or rule give back the list to choose from.
- thunderlang.dev: the home page and /language lead with "One program. Five ways to read it.", and Semantic Zoom
  (/zoom) uses the same five levels in place of its two separate controls.

# 0.5.6

Entries that change what Thunder means or how it reads (the language itself) start with **Language:**. Courses and
tools built on `@skillstech/thunderlang/learn` should re-check their lessons when one appears.

**The Thunder tutorial ships with the compiler.**
- **`@skillstech/thunderlang/learn`** (`learnThunder()`, ESM and CommonJS, browser-safe):
  `{ schema: 'thunder-learn-v1', languageVersion, lessons }`. Each lesson has its idea, a picture to hold in mind, its
  code, the Thunder Text the compiler gives for it, quick-check questions (`{ prompt, choices, answer, explain }`),
  and open questions (`reflect`). **Every answer is worked out by the compiler from the lesson's code**; if it ever
  differs from what the lesson expects, building the lessons throws, so a release cannot carry a lesson that
  disagrees with its language. thunderlang.dev/learn and the Skills Tech Talk course are built from this export.
- Twelve lessons: the last one became two, **Read a whole app in OpenThunder** (zoom App, File, Action, Rule on a
  small two-door app; what the From code, Author's note, AI summary, and Not read yet labels mean) and **Study your
  own app** (browser, terminal, OpenThunder, and checking a rewrite with `thunder same`).

# 0.5.5

**Complete behavior: every branch, at every depth, in every language.**
- **Fix (serious):** `else`, `elif`/`else if`/`elsif`, `except`/`catch`/`rescue`, and `finally`/`ensure` were
  dropped from steps while the reading still claimed 100% anchored (OpenThunder found it on a real app; the language
  audit found 0% of these branches shown in eleven open-source repositories). They are now read at every depth and
  attached to their `if`/`try`: `otherwise`, `handlers` ("If DatabaseError goes wrong"), `always` ("Always, at the
  end"). Steps are no longer folded below one level. Thunder Text, the model's flow (`blocks` tree plus graph),
  and `modelText` all show them.
- **`scripts/language-audit.mjs`** reads one open-source repository per language and reports branches shown, steps
  explained, and fully explained functions; results in `docs/language-audit.md` (branches shown: 0% → 52–95%).
- Wording fixes found by reading real code: Go `if err := f(); err != nil` ("If f fails"), counted loops, switch
  cases, casts, typed declarations, `foreach`, one-line ifs, Ruby modifiers, predicates, bare-word calls and
  method-level `rescue`, PHP attributes, `isset`/`empty`/`count`, ternaries, comparisons as words, plain names as
  set / not set, declarations without a value, functions stored under a name, pairs in loops.

**Semantic Zoom: one model, read from the big picture down to one decision.**
- **`thunder-model-v1`** (`thunderModel(files)`, `/core`): the one meaning every Thunder view is drawn from.
  Things (classes: what they know and how they start, what they can do), Data (records and choices, from
  dataclasses, pydantic, TypeScript interfaces, enums), members (actions, rules, steps, setup) with their **flow as
  a graph** (start, questions with Yes/No sides, steps, loops, stops, answers), links between members ("Can borrow?"
  opens the rule it uses), source lines, and every unknown. Python and TypeScript classes today; other languages
  list their classes as unknowns and still read every function.
- Questions are asked the positive way round for a kid: `if book.status != Status.ON_SHELF: raise` becomes "Is the
  book's status on shelf?" with the Stop on **No**. A call to a rule is asked by the rule's own name ("Can
  borrow?"). Rules are drawn as questions in order, each Yes giving its answer in words ("No fee"), otherwise the
  fallback.
- **`modelText(model, id)`**: Thunder Text projected from the same model nodes as the picture, so the two views
  cannot disagree.
- **Thunder symbols as data** (`THUNDER_VISUAL.symbols`, `does`, `beginner`): one shape per kind of thing (Thing,
  Data, Record, Choices, Action, Rule, Steps, Starts with, Stop, Not read yet, App, Area, File) as SVG path data, and
  what each step does in a kid's words (find, keep only, check, ask, work out, save, tell someone, ask another
  part, for each, give back, stop). Six are beginner concepts.
- Wording: enum values read as words (`Status.ON_SHELF` is "on shelf"); `book.status = …` is "Sets the book's
  status"; `self.max_books = max_books` is "Keeps the max books it is given"; `student.books.append(book)` is "Adds
  book to student's books".
- Site: `/zoom`, Semantic Zoom (preview): How deep (Big picture, Flow, Details) and Show as (Thunder, Thunder Text,
  Original), breadcrumbs, the symbols, Try the rule (runs the rule as read), and line links to the original.
**A whole app in Thunder Text, and proof that a conversion kept its meaning.**
- **`thunder thunderize <folder | owner/repo> [--out dir]`**: every readable file becomes `<file>.thunder-text`
  beside a mirror of its path, plus `APP.thunder-text`, which reads the app top-down (areas, files, actions,
  rules). Files Thunder cannot read are listed, never dropped. `/core`: `thunderizeFiles`, `thunderizeFile`.
- **`thunder same <old> <new>`**: does new code mean the same as old code, in any languages Thunder reads?
  Functions pair by file stem and name in any convention (`delivery_fee` ↔ `deliveryFee`), falling back to a
  unique name when a file was renamed. Rules are compared by running both on every edge case either one
  mentions, so reordered conditions count as the same and a changed limit is caught with a counterexample in
  plain words ("the total 20, the distance km 0: Free before, Standard after"). Steps are compared in order.
  Code Thunder cannot read is never counted as the same: the verdict is then `partly-checked`. Exit 0 only when
  the meaning is the same. `/core`: `sameMeaning`, `compareRules`, `renderSame`. Docs: `docs/converting-code.md`.

**Thunder V1: the Thunder Programming Language.** Thunder is a human-native programming language: people work
with the meaning of software while machines handle most of the implementation. Specified in `docs/spec.md`,
which replaces the mission specification draft v0.2 (kept as `docs/spec-v0.2.md`).

- **`thunder-visual-v1`**, the visual grammar as data, exported from `/core` and the root: `THUNDER_VISUAL`
  (zoom levels shared with the Thunder Atlas, color roles with green/red reserved for checks that ran, step marks,
  elements with honest status, provenance, the eleven languages with SQL marked planned, and the rules every view
  follows), `visualFor(item)` (how to draw any reader item), `visualForStep(step)`, and `thunderText(item)` (the
  same item as Thunder Text). The picture and the text are rendered from the same reading, so they cannot disagree.
  A decision's docstring becomes its Thunder Text `Why:` line.
- Yes/no properties read as sentences: `if order.refunded` is "If order is refunded"; `!user.isAdmin` is "user is
  not admin". Other property paths are left as they are.
- A test keeps `docs/spec.md` naming every element, step, and language in the grammar.
- **Learn Thunder** (thunderlang.dev/learn), the Thunder V1 tutorial: seven lessons on reading software in Thunder,
  built on one pizza-delivery app and produced by this compiler at build time. `test/learn-thunder.test.mjs` proves
  each lesson shows what it teaches, including identical Thunder for one rule in Python, TypeScript, Java, and Go.
- Wording: a collection used as a condition reads "order has items" / "order has no items"; `total += item.price`
  reads "Adds item price to total"; a parenthesized calculation is a computed value, not "an object".

Read a whole app, not just its decisions: every Python endpoint is found, the author's docstring is kept as the
function's meaning, and steps that only restate code are no longer counted as read.

**Behavior changes**
- **Stricter `stepsReadable`.** A step that only puts the code's syntax into English ("Works out actives", "Returns
  the result of any", "Calls set") is marked `restates: true` and does not count as read. Scores drop where steps
  only restated code. The eleven-repository benchmark is now 78% of 12,087 functions at least 80% readable (was
  94% under the old rule); see `docs/thunder-repo-results.md`.

**Read code in Thunder**
- **Python headers that span lines.** Functions whose parameters run over several lines (FastAPI `Depends(...)`
  one per line, wrapped return types) were skipped; they are read now, with their decorators. Multi-line route
  decorators (`@router.get(\n "/x",\n response_model=...)`) give the route. On a 111-file FastAPI backend: 516 of
  516 functions read (was 254), 234 endpoints recognized (was 19). psf/requests: 708 functions (was 632).
- **The author's words: `doc`.** Each function or decision carries `doc`, the first paragraph of its docstring or
  doc comment (Python docstrings, JSDoc `/** */`, `///`, Go `//`, Ruby `#`), without Args/Returns sections. It is
  the author's statement, kept apart from the reading inferred from code. `thunder read` shows it as "The author
  says".
- **Steps that explain.** Python comprehensions and `any`/`all`/`sum`/`min`/`max`/`len` read as what they produce
  ("the items in rules where active", "whether any item in actives matches"); common shapes read as what they are
  in every language: a new object (`&Command{`, `Server::new(`), a value by key (`headers.get("content-type")`),
  text built from parts, a copy, a conversion, JSON in or out, a boolean result ("Returns whether …"), several
  returned values, `seen[k] = …` ("Records k in seen"), `.set("Key", v)`, `.append(x)`.
- Types: `ReadItem.doc`, `ReadItem.steps`, `ReadStep` (with `restates`) in `read.d.mts`.

Not yet: identifiers in other languages (French names, for example) are still turned into English-looking words.

# 0.5.4

Read code in Thunder, change a rule safely, and review AI changes against stricter evidence. Pre-1.0: the stricter
evidence rules intentionally change some earlier permissive results (see **Behavior changes**). 0.5.3 was not
published to npm; its additions (below) ship for the first time in this release.

**Behavior changes**
- **Strict named evidence.** CLI, MCP, and embedding products share `resolveObligations`. References must match a complete, case-sensitive target (`verify Target` or `verify test Target`). Previously fuzzy references such as `verify Target test` stay declared (unverified) until rewritten. All references must resolve and pass; one passing subset cannot verify a claim.
- **Fail closed on invalid tests.** Evaluation errors cannot pass through a matching fallback. Cases need assertions, empty test blocks fail, and lifecycle paths must be valid unless explicitly asserted invalid. Files with no test blocks still report zero cases; zero cases do not establish verified behavior.
- **Generated code is typed.** `thunder gen` decision parameters now carry types (see Fixes), and Java is written to `<Class>.java` instead of a lowercase file name.

**Read code in Thunder**
- **Thunder steps (`thunder-steps-v1`).** Every function that is not a decision reads as a short list of steps: checks, branches, loops, assignments, and calls (payments, HTTP, database, events, email). Statements Thunder cannot explain are kept as their original code, never guessed. On eleven public repositories (all ten languages), 94% of 12,011 functions are at least 80% readable as steps. `STEPS_SCHEMA` and `classifyStatement` are exported from `/core`.
- **More decisions read.** One-expression boolean functions read as decisions in all ten languages; the statement splitter keeps object literals, destructuring, struct literals, and JSX whole; Python lines with a trailing `#` comment are read (the comment is kept).
- **Lossless anchoring (`thunder-anchor-v1`).** Every step points at its exact place in the file (character offsets; whole lines for PHP), with per-function anchor coverage. `editStep` replaces one step's code and verifies the result by reading it again, keeping a Python or Ruby line's trailing comment. `thunder anchor <file>` shows it. Exported from `/core`: `spanRange`, `spanText`, `replaceSpan`, `editStep`, `anchorReport`.
- **Thunder Text (`thunder-plain-v1`, experimental).** A readable written form of a Thunder rule: `thunder text <file>` (alias `thunder plain`) runs its examples. Exported from `/core`: `parsePlainContract`, `renderPlainContract`, `plainToThunder`, `compilePlainContract`, `previewPlainContract`, `explainPlain`.
- **`thunder repo <owner/repo | GitHub URL | folder>`.** Reads a whole repository in Thunder (shallow clone for GitHub; read-only, nothing is executed) and prints a brief: languages, decisions, functions read as steps, and what was not read.
- **Code reader exports (from 0.5.3).** `readCode`, `readRepo`, `searchRepo`, `groupByFile`, `readableLanguage`, and `promoteDecision` from the main entry and `/core`, plus `collectReadableFiles` from the main entry.
- **Typed round trips.** Thunder source carries input types, so code read into Thunder and generated back keeps `bool` and number types.

**Change a rule (Thunder write, experimental)**
- `thunder write <file> --decision <name> --rule <n|otherwise> --when "<condition>" | --answer <Outcome> [--write]` changes a number, comparison, text value, or answer in a recovered decision and writes only those characters back, keeping the file's own spelling (`===`, `100.0`, `100m`, quote style). It reads the file again and refuses, leaving it untouched, unless the edited rule reads as intended and everything else reads as before. It lists the boundary inputs whose answer changes. Previews by default; `--write` saves. Rule shape changes and new enum names are refused.
- Exported from the package and `/core`: `writeRule`, `changedCases`, `ruleParts`, `joinRuleParts`, `COMPARISON_CHOICES`.

**Review AI changes**
- **Review Atlas.** `thunder atlas --review` executes contract cases, preserves invalid files, ranks evidence gaps, and exports `intent-review-atlas-v1`. `--agent-brief` produces bounded review context; `--strict` exits 2 for incomplete evidence and 1 for evaluated failures. `--openthunder <report.json>` compares source hashes and compiler versions without promoting imported claims. The browser-safe `buildReviewAtlas`, `renderReviewBrief`, and `reviewAtlasExitCode` and the `intent_atlas` MCP tool share this policy. Original graph navigation is unchanged.
- **Browser-safe evidence API.** `/core` exports `runTests`, `TEST_SCHEMA`, and `resolveObligations` with public types. Passing results cover the declared cases, not arbitrary inputs or repository implementation.

**Fixes**
- **`thunder gen` TypeScript, Java, and C# compile.** Decision parameters were untyped (`unknown`, `Object`, `dynamic`), so comparisons such as `amount >= 0` did not compile, and typed Thunder inputs (`amount: number`) produced broken signatures. Each input now gets one type: its declared type, else the decision's example values, else how the rules use it. Python gains type hints. The TypeScript mission stub is named `run` when a decision shares the mission's name (it was a duplicate function), a C# decision named like its class becomes `Decide` (CS0542), and C# numbers are `double`, matching the live C# target. Verified with tsc (strict), javac, and dotnet, and against the Thunder runtime.
- **Python rules with trailing comments.** `if amount <= 100:  # limit` was read as "does more than choose an answer"; it now reads as a rule.

# 0.5.3

- Export the code reader from the package: `readCode`, `readRepo`, `searchRepo`, `groupByFile`, `readableLanguage`, and `promoteDecision` (turn a recovered decision into a contract with edge-case examples) from both the main entry and the browser-safe `/core` entry, plus `collectReadableFiles` (read a folder on disk) from the main entry. Tools such as OpenThunder can now import them directly instead of going through the MCP tool interface. Additive; no behavior changes.

# 0.5.2

- Add named example inputs with one `->` arrow, optional primitive input annotations, and multiline cases in human-v1. Existing tables and canonical source remain supported.
- Generate example tables from the canonical parsed cases; preserve separate contract and application evidence.

# 0.5.1

- Add experimental `thunder human` shorthand, readable decision preview, example tables, and canonical source output.
- Expose the browser-safe human contract helpers through `/core`. Existing grammar and commands are unchanged.
- Preview reports contract examples separately from application evidence.

# Changelog

All notable changes to `@skillstech/thunderlang`. Pre-1.0: the language and the
`intent-graph-v1` schema version independently and may still change.

## 0.5.0

The executable-targets release. Additive; no breaking changes. Minor bump to keep the 0.x lockstep
with OpenThunder.

- **Five more live execution targets.** `thunder test <file> --target <lang>`,
  `thunder conform <file> --run <lang>`, and `--all-targets` now compile and run the
  generated decision in Go, Rust, Kotlin, Scala, and Elixir, grading real executed
  outputs. Live execution now spans nine languages (TypeScript, Python, C#, Java, Go,
  Rust, Kotlin, Scala, Elixir); each target is probed with a real compile+run smoke and
  skips cleanly (never fails) when its toolchain is absent. New aliases: `golang`, `rs`,
  `kt`, `sc`, `ex`. The expression translator gained matching dialects (`exprToGo`,
  `exprToRust`, `exprToKotlin`, `exprToScala`, `exprToElixir`); existing JS/C#/Java/Python
  output is unchanged.
- **Language support matrix.** `docs/language-support-matrix.md` updated: lift (14), gen
  (4), live execution (9).

## 0.4.2

The evidence-graph release. Additive; no breaking changes.

- **Evidence projections.** ThunderLang can now project its verification into `evidence-event-v1`
  events (`evidenceType: tool_verified`) for the shared SkillsTech proof spine: `thunder evidence
  <file>` emits `intent.proven`, and `--evidence` on `verify-diff` / `conform` / `drift` emits
  `change.gated` / `conformance.verified` / `intent.drift`. The projections are pure, offline, and
  safe-derived (ids, hashes, verdicts, diagnostic codes, and counts only , never source, secret
  values, finding messages, or expected/actual values). The library exports `toEvidenceEvents`,
  `verifyDiffToEvidence`, `conformToEvidence`, and `driftToEvidence`. The network push to the spine
  is intentionally left to the org-layer/CI, so the compiler stays offline and deterministic.
- **Fix: `thunder lift` emits canonical `.thunder` drafts** instead of the legacy `.intent`
  extension, on both single-file and repo lifts.

## 0.4.1

The coherence release. Additive; no breaking changes. Version chosen to align with OpenThunder
(TL and OT version in lockstep; OT is moving from 0.4.0 to match).

- **Python code generation.** `thunder gen <file> --target python` now emits a typed Python 3
  scaffold, aligning the codegen axis with live execution. Also fixes a real gap: C# and Java `gen`
  silently dropped `requires` preconditions that TypeScript emitted; they are now emitted as guided
  TODOs.
- **Language support matrix.** New `docs/language-support-matrix.md` documents the three axes , lift
  (14 languages), gen, and live target execution (4) , and makes them discoverable.
- **VS Code extension.** `editors/vscode/` ships a real extension: syntax highlighting and a Language
  Server client that launches `thunder lsp`. Packageable with `vsce package`.
- **Grouped, scannable CLI help.** `thunder --help` is reorganized into nine labeled groups with a
  one-line mental model. Command behavior is unchanged (help text only); a test guards that no
  command was dropped.
- **Verify-real-code loop, productized.** New MCP tools `intent_prove`, `intent_conform`, and
  `intent_drift` let AI agents drive the full loop. `docs/verifying-ai-changes.md` is rewritten as
  the headline workflow (author intent, write code, prove conformance, gate the merge) with a CI
  recipe.
- **Honest Playwright scaffolds.** The exported Playwright tests now open with `test.fixme` so an
  unfilled scaffold cannot pass vacuously.
- **intent-graph-v1 stability policy.** New `docs/schema-stability.md` commits to additive-only type
  sets within v1, an IR version that moves independently of the package, a deprecation policy, and a
  road to 1.0, so consumers like OpenThunder can depend on the IR safely.

## 0.3.0

The 14-language lift release. Additive; no breaking changes. Restores the OpenThunder -> ThunderLang
recover-intent loop for every language OpenThunder's archgraph core can now discover.

- **Kotlin, Scala, and Elixir lift adapters.** `thunder lift` now extracts candidate intent from
  `.kt`/`.kts`, `.scala`/`.sc`, and `.ex`/`.exs`, bringing the supported-language count to 14. A new
  `name: Type` parameter parser handles the JVM signature shape; Elixir joins the dynamic-language set.
- **Fix: repo-walk language coverage.** `LIFT_EXTS` was stale and silently skipped Python, Java, C#,
  Go, C++, PHP, and Ruby during repo/`--all` lifts; it now mirrors the full adapter set.
- **Fix: single-file lift language detection.** `thunder lift <file>` now auto-detects the language by
  extension instead of defaulting to TypeScript, consistent with `--all`/repo modes.

## 0.2.0

The cross-language target execution release. Additive; no breaking changes.

Version alignment: starting with 0.2.0, ThunderLang and OpenThunder version in lockstep, since most
OpenThunder changes land in the language first. (0.1.8 and 0.1.9 were never published; the last
release on npm was 0.1.7.)

- **Live target adapters.** `thunder test <file> --target typescript|python|csharp|java` and
  `thunder conform <file> --run <targets>` now compile the generated decision(s) and execute them
  for real, grading the actual outputs instead of fed results. TypeScript/JS runs in-process,
  Python through `python3`, C# through a throwaway `dotnet` console project, and Java through the
  JDK 11+ single-file launcher (`java ThunderTarget.java`).
- **`--all-targets`.** `thunder test <file> --all-targets` and `thunder conform <file> --all-targets`
  run every target whose toolchain is available in one pass, side by side, and skip any target whose
  runtime is absent (it stays declared in the conformance matrix) rather than failing.
- **Static-target type inference.** Because C# and Java are statically typed, each decision
  parameter's type is inferred from the test-case values it receives (numeric wins, then boolean,
  else string), and each language gets its own equality translation.
- Missing toolchains are detected via cached smoke checks and skipped cleanly, so builds never fail
  for a runtime that is not installed.

## 0.1.8

The testing and verification release. Additive; no breaking changes.

- **Rename to ThunderLang.** Package is `@skillstech/thunderlang`; the CLI binary is `thunder`
  (with `intent` kept as a legacy alias). `.thunder` is the canonical source extension; `.tl` and
  `.intent` are accepted. The Intent Graph and Intent-Oriented Programming vocabulary are retained.
- **`thunder prove`** emits an `intent-proof-v1` artifact with honest per-claim verdicts
  (verified / failed / declared / needs_verification, with `provenBy`). An unverified claim never
  reads as proven.
- **`thunder test --contracts [--strict]`** derives an obligation from every `guarantee` and
  `never`, resolved against the specific test that verifies it. `--strict` fails CI on any unverified.
- **Verification classification**: `verify by assertion|static|runtime|evidence|tool|approval|formal`.
- **Stable IDs**: explicit `id INV-G-001` on guarantees / never-rules (slug fallback).
- **Proof freshness**: the proof records intent hash, compiler, git commit, dependency-lockfile hash,
  and environment; `thunder verify` marks a proof STALE when the implementation, dependencies, or
  compiler move since it was generated.

## 0.1.6

The agent-conformance release (skills on intents + 12-factor scoring). Additive; no breaking
changes to 0.1.5.

### Added

- **12-Factor Agents conformance lens (`twelve-factor-v1`).** Deterministically scores an intent
  against the 13 principles of [humanlayer/12-factor-agents](https://github.com/humanlayer/12-factor-agents),
  which map onto structure IL already models (decisions, lifecycles, typed I/O, approvals,
  errors/handlers, events, a pure runtime). `twelveFactorReport(ast)` returns a per-factor verdict
  (`satisfied` | `partial` | `absent`) with evidence + a fix and a 0–100 score; `twelveFactorSummary`
  is the compact form. `compileSource` and the proof envelope now carry a `twelveFactor` summary, so
  "12-factor compliant" is a claim the proof asserts. CLI: `thunder twelve-factor <file> [--json]`.
  Findings catalogued as `IL-12F-01..13`. Exported from `/core` and the root. See
  `docs/twelve-factor-agents.md` and `examples/TwelveFactorAgent.intent` (scores 100/100).

- **Skills + required-understanding on intents (the Ownership Graph skill↔intent join).** A mission
  can declare the skills it requires and what a human must be able to explain to own it:
  ```
  requires_skill Distributed Systems, Idempotency
  demonstrates understands the idempotency-key guarantee
  ```
  - `requires_skill` (inline comma list or a block) normalizes each skill to the shared
    `skill:<slug>` id (`skillRefId`); `demonstrates` captures the understanding a human must show.
  - New `Skill` node type (`NODE_TYPES` 41 → 42) + `requires_skill` relationship (20 → 21) in
    `intent-graph-v1`; the mission `requires_skill` each Skill node. Additive for consumers that
    subset the vocabulary.
  - The proof envelope and `compileSource` now carry `skillsRequired` (the `skill:` ids) and
    `demonstrates` (prose), so producers drop `skillsRequired` straight into
    `evidence-event-v1` `skillIds[]`, and `demonstrates` feeds Skills Tech Talk defense.
  - `requires_skill` round-trips through `graphToSource`.

## 0.1.5

The rule-catalog namespace release. Additive; no breaking changes to 0.1.4.

### Added

- **Verify-time rule namespace.** The canonical rule catalog is now one id space across two phases:
  author-time (ThunderLang) and verify-time (OpenThunder). Every rule row self-describes `owner`
  (`IL` | `OT`) and `phase` (`author` | `verify`); `RULE_NAMESPACES` declares prefix ownership
  (`IL-*` author, `OT-*` verify); `VERIFICATION_RULES` reserves the OpenThunder verify namespace
  (`OT-REQ-*`, `reserved: true` until OT defines them); `ruleNamespace(ruleId)` resolves owner+phase
  for any id. `ALL_DIAGNOSTICS` now spans both phases. Existing consumers keying on `ruleId` are
  unaffected (owner/phase are additive fields). Exported from `/core` and the root.

## 0.1.4

The shared-skill-namespace release. Additive; no breaking changes to 0.1.3.

### Added

- **Canonical skill id (`skillRefId`).** IL owns the `skill:` id namespace (founder decision
  2026-07-14); SkillsTech Certified owns the curated content (which skills exist, cert->skill maps).
  `skillRefId('TypeScript') -> 'skill:typescript'` , deterministic, browser-safe, so every product
  emits the SAME skill id in Workspace `evidence-event-v1` `skillIds[]`. The id primitive only; the
  curated taxonomy list lands separately (STCE, post-loop). Exported from `/core` and the root.

### Fixed

- **`compileSource` type now includes `origin`.** The `.d.ts` opts omitted `origin?: string` even
  though the runtime has honored it since 0.1.1 (OpenThunder confirmed `origin: 'recovered'`
  round-trips). Typed consumers can now pass it without a cast. Runtime behavior unchanged.

## 0.1.3

The Ownership-Loop seam release. Additive; no breaking changes to 0.1.2.

### Added

- **Canonical intent reference id (`intentRefId`).** The stable string every SkillsTech product
  puts in Workspace `evidence-event-v1` / `proof-bundle-v1` `intentReferences[]` so an evidence
  record or Ownership Proof cites the exact intent it supports:
  `intent:<mission-slug>` (subject-level) and `intent:<mission-slug>@<sha8>` (version-pinned to the
  proof `sourceHash`). Deterministic, browser-safe, exported from `/core` and the root.
- **`compileSource` returns `intentRef` + `intentRefPinned`,** so a producer that already compiled
  a mission gets both ids for free (no need to recompute). This closes the `ThunderLang -> evidence
  model` seam of the Skills Ownership Loop.

## 0.1.2

The ecosystem-consumption release. Additive; no breaking changes to 0.1.1.

### Added

- **Dual CommonJS + ESM build.** The package now ships a `require`-able CommonJS build
  (`dist/index.cjs`, `dist/core.cjs`) alongside the ESM sources, via conditional exports.
  CommonJS consumers (OpenThunder, the SkillsTech backend) can now
  `const { NODE_TYPES } = require('@skillstech/thunderlang/core')` synchronously , no async
  bootstrap, no ESM migration. The runtime stays zero-dependency (esbuild is dev-only).
- **Seeded lift.** `liftSource(source, { seeds })` accepts OpenThunder's `intent-ir-v1` nodes
  (`IntentSeed`: `nodeId` + `evidenceRef` with `signals`, `sourceLocations`, optional
  `ledgerRef` , see `SEED_SCHEMA`). The lifted draft then references OT's exact node ids in
  `maps_to` (no divergent second reading of the repo) and returns the linkage structurally via
  `result.seeds` / `summary.seeds`. Additive: with no `seeds`, output is byte-identical to 0.1.1.
  Exports `SEED_SCHEMA` and `normalizeSeeds` from `/core` and the root.

## 0.1.1

The executable + interoperable release. Everything is deterministic and requires no AI.

### Added

- **Executable intent (the Intent Runtime).** `evaluateDecision` (FIRST-hit, full trace),
  `simulateLifecycle` (walk a state machine, reject illegal transitions), and
  `checkDecisionCases`, powered by a safe no-`eval` expression engine. CLI: `thunder run`,
  `thunder simulate`.
- **First-class tests.** `test` blocks (`case` / `scenario`) inside a `.intent` file, run
  with `thunder test` and `runTests`. The spec proves itself.
- **Outcome contracts.** `outcome_contract` binds an outcome to a target; `evaluateOutcomes`
  and `thunder outcomes` judge it met / missed / pending against a delivery `result`.
- **Full five-profile language.** System (`capability`, `interface`), delivery (`release`,
  `result`, `learning`), and design (`component`, `artifact`) profiles join core, product,
  and experience. Governance (`waiver`) and data privacy (`data`) too.
- **Interop.** Export to DMN, BPMN, NuSMV, JSON Schema, OpenAPI, W3C Design Tokens, and
  Mermaid , the whole Intent Graph as a paste-anywhere diagram , (`thunder export`, `toMermaid`);
  import from DMN and BPMN with a fidelity report (`thunder import`, `importReport`); native
  graph <-> source round-trip (`graphToSource`, `thunder source`); schema migrations
  (`migrateGraph`, `validateGraph`, `thunder migrate` / `validate`); semantic diff + 3-way
  merge (`thunder diff` / `merge`).
- **Editor support.** A Language Server (`thunder lsp`, `startLspServer`) providing
  diagnostics, completion, and hover over LSP; a TextMate grammar
  (`syntaxes/intent.tmLanguage.json`) for syntax highlighting.
- **Onboarding + CI.** `thunder init` scaffolds a runnable starter; `thunder check <dir>`
  recurses and gates a whole repo; `thunder check --json` and `thunder explain <CODE>` for
  tooling; a composite GitHub Action.
- **Style intent.** `style_intent` models brand + visual language as a governed
  Experience-profile extension: design tokens bind to a canonical, lockable address space,
  and `accessibility_target` is always a `proposed` claim (never IL-verified). `analyzeStyle`,
  `styleDiagnostics`, `thunder style`, diagnostics `IL-STYLE-001..005`, canonical `StyleIntent`
  node with graph round-trip. Browser-safe via `/core`. Exports to **W3C Design Tokens
  (DTCG)** via `thunder export --format tokens` / `toDesignTokens` (`intent-design-tokens-v1`)
  and to a ready-to-use **CSS** custom-property sheet via `--format css` / `toCss`. Experiences
  export to a **Playwright** E2E test scaffold via `--format playwright` / `toPlaywright`.
- **Security + type diagnostics.** Deterministic checks for the mistakes prompts ship:
  `IL-SEC-001` (secret-typed field on an event payload), `IL-SEC-002` (API returns a secret
  with no auth requirement), `IL-TYPE-001` (unrecognized, likely-mistyped field type).
  `securityDiagnostics`, `isRecognizedType`, catalog now 49 rules.
- **Human <-> Structured <-> ThunderLang sync (`intent-sync-v1`).** `parseToStructured(source)`
  returns the canonical graph + flat PM fields; `proposeIntent(structured, { base })` regenerates
  ThunderLang source with a reviewable diff, surfaced ambiguities (non-factual nodes), round-trip
  fidelity gaps, and validation , never a silent rewrite. Browser-safe via `/core` (for Studio).
- **Comment-preserving structural editing (`intent-patch-v1`).** `applyRename(source, edits)`
  applies field-level edits (`setField`, `add/removeGuarantee`, `add/removeNever`,
  `add/removeField`, `setFieldType` on inputs/outputs, `add/removeMetric`, `setMetricField`,
  `add/removeOutcome`, and decision rules `add/removeRule`/`setRule`/`setDefault`) directly to
  the `.intent` source, touching
  only the target lines so comments, formatting, and untouched blocks stay byte-identical. Closes
  the sync fidelity gap: a PM edits fields and IL keeps the comments. Field removal takes the
  field's indented modifiers with it (no orphans). Unmatched/unsupported edits are reported,
  never applied blindly. Browser-safe. Also a CLI: `thunder edit <file> --edits <json|-> |
  --set-goal | --add-guarantee | ... [--write]`.
- **Verify a code change against its intent (`intent-verify-diff-v1`).** `thunder verify-diff
  <intent> --after <code> [--before <code>]` / `verifyDiff()` proves, deterministically and with
  no AI, which of the intent's guarantees/never-rules a change upholds or breaks, and returns a
  gate verdict (PASS/BLOCK, non-zero exit on BLOCK). Blocks on regressions (a claim that held
  before and broke after) and guardrail hits (an added line pushing a never-rule's protected
  secret into a log/response). The keystone of the AI generate-verify loop; honest (catches
  mechanical violations, does not claim to prove correctness).
- **Intent Atlas + lift-all.** `liftAll(source)` / `thunder lift <file> --all` lifts EVERY public
  function in a file into its own inferred mission (not just the first), filtering internal
  helpers (Go: exported-only; Python/Ruby: top-level, non-underscore) , so a whole module reads
  as intent. Powers the Intent Atlas: `scripts/build-atlas.mjs` lifts well-known OSS projects
  (Requests, Express, Flask, gorilla/mux, chi) into a browsable /atlas of ~99 inferred missions.
- **Prompt -> intent (`intent-draft-v1`).** `draftIntent(brief)` / `thunder draft --brief <json|->`
  turns a structured brief into a rigorous, canonically-formatted intent draft PLUS a review
  checklist of what a human must still fill in (unverified guarantee, decision with no default,
  unguarded secret, missing goal). The deterministic half of prompt->intent , an agent produces
  the brief (MCP tool `intent_draft`), IL makes it rigorous, a human approves. Never verified.
  Browser-safe.
- **Runtime enforcement (`intent-guard-v1`).** `compileGuard(intentSource)` / `buildGuard(ast)`
  turns intent into a guard that runs IN the application: `redact(obj)` masks every field the
  intent declares secret (Secret/Password/Token type, pii/sensitive data, or a secret-looking
  name), deeply , so wrapping a logger enforces "never expose the token"; `assertAllowed(name,
  inputs)` runs a declared decision and THROWS `INTENT_GUARD_DENIED` when the intent denies the
  action , the intent's rules become a hard production gate. `thunder guard <file>` previews it.
  Browser-safe.
- **MCP server for AI agents.** `thunder mcp` / `startMcpServer` speaks the Model Context
  Protocol over stdio, exposing ThunderLang as native tools for coding agents (Claude Code,
  Cursor, ...): `intent_verify_diff` (the gate), `intent_check`, `intent_lift`, `intent_run`,
  `intent_test`, `intent_graph`, `intent_explain`. The agent checks its own output against the
  intent before shipping.
- **Hardening: two runtime correctness bugs fixed + a focus performance fix.**
  - *Divide/modulo by zero* leaked `Infinity`/`NaN` into comparisons, so a decision rule like
    `when balance / count > threshold` would silently MATCH when `count == 0` (`Infinity > 1`
    is true). Non-finite arithmetic is now neutralized to `null`.
  - *Unknown-operand ordering* was inconsistent: `null < 1` was `true` (JS coerces `null` to 0)
    while `null > 1` was `false`. Every ordering comparison against an unknown / neutralized
    value (a missing input, a divide-by-zero) is now `false` , unknowns are un-orderable.
  - *Lifecycle initial state* was picked as "the first state with no inbound transition," which
    is wrong when the start state is in a cycle (`A -> B -> A`: every cyclic state has inbound, so
    it wrongly chose an isolated terminal). A legal first transition was then reported invalid.
    The initial state is now the first declared state (the canonical start).
  - *Guard `redact` could stack-overflow* on a pathologically deep object (it was cycle-safe but
    not depth-bounded). Since it runs in production wrapping a logger, it must never throw; it is
    now depth-capped and stops descending instead of crashing.
  - *`buildFocusGraph` was O(n²)* (it scanned every relationship for every frontier node); an
    adjacency index makes it O(n + e). A 20k-node focus dropped from ~2s to ~85ms.
  - Adds `test/hardening-edge.test.mjs`: div/zero + null-ordering regressions, a "parser never
    throws on disruptive input" sweep (empty / CRLF / tabs / unicode / malformed), a CRLF
    value-corruption guard, malformed-`when` and no-default runtime robustness, round-trip
    fidelity, and a performance guard against the O(n²) regression.
- **One compiler for five consumers (universal `@skillstech/thunderlang/core`).** The whole
  analysis layer is now Node-free, so OpenThunder (Node), the `intent` CLI (Node), SkillsTech
  Studio (browser), Repo Mastery (web), and SkillsTech Mobile (React Native) run the SAME
  code, not a fork. The one blocker , `emit.mjs` importing `node:crypto` for SHA-256 , is
  replaced by a pure, dependency-free `hash.mjs` whose output is **byte-identical** to
  `node:crypto` (proven over 2000+ cases + a known-answer test), so every existing proof,
  ledger, and join-key hash is unchanged. `./core` now exports the full compiler surface
  (`parseIntent`, `buildIntentGraph`, `compileSource`, `scanIntent`/`scanProject`, the scan
  query views, `buildAtlas`/`searchAtlas`/`expandNode`, `buildFocusGraph`/`intentBrief`,
  `diffGraphs`, `graphToSource`, `semanticDiagnostics`, `sha256`/`sha256hex`). A conformance
  test statically fails CI if any module reachable from `/core` ever imports a `node:` builtin,
  so the single-source-of-truth boundary cannot silently regress. Only `cli.mjs` and
  `drift.mjs` (the Node entry points) touch the filesystem. The `./core` subpath now ships
  TypeScript types (`core.d.ts`), and `index.d.ts` gained the scan / Fable / scan-query /
  Intent Lens / Intent IR declarations, so the TypeScript consumers (OpenThunder, Repo
  Mastery, SkillsTech) get full types on the shared surface , proven by a TS-consumer
  typecheck in `pack:smoke`. The universal surface is also engine-safe: `hash.mjs` uses a pure
  UTF-8 encoder instead of the `TextEncoder` global, so it runs on Hermes / React Native (the
  conformance test now fails CI if any `/core` module references `TextEncoder`, `Buffer`, or
  another non-guaranteed global, and asserts hashing works with `TextEncoder` deleted).
- **Outcome Truth , guardrails + attribution honesty on outcome contracts.** An `outcome_contract`
  now takes a `guardrails` block (what must NOT regress while the target improves) and an
  `attribution` (directly-measured / correlated / experiment / human / ai / unknown). Two new Fable
  rules: `IL-OC-005` (a target with no guardrail is gameable , Goodhart's law) and `IL-OC-006` (no
  attribution , a metric moving after release is correlation, not proof this feature caused it).
  This closes the "technical success is mistaken for outcome success" gap: an outcome is only
  trustworthy with a guardrail and honest attribution.
- **Change Lens , what a branch/PR changed by meaning (`thunder changes`).** `thunder changes
  <base>..<head>` git-diffs the `.intent` files, semantic-diffs each (reusing `diffGraphs`), and
  reports the behavior-level changes: guarantees / never-rules / invariants / decisions added or
  removed, verification removed, and , crucially , a claim that **lost its verification** is
  flagged as *weakened*. The verdict is `review` when a promise or its proof was removed or
  weakened (or an approval invalidated), else `changed` / `no-semantic-change`; exit non-zero on
  `review` gates a PR. Returns the touched node ids to seed a Focus Graph. `changeReport` is pure
  and exported from `/core` (the CLI supplies the git-diffed graphs).
- **Global `invariant` , system-wide laws (first-class).** `invariant <Name>` declares a law that
  must hold across every feature and service, not just one mission (tenant isolation, financial
  consistency, "every mutation is authorized"). Fields: `statement`, `scope`, `applies_to`,
  `severity`, `because`, `verify`. Compiles to a canonical `Invariant` node in `intent-graph-v1`
  (additive: 40 -> 41 node types), `constrained_by` the mission, with a `verified_by` edge when a
  `verify` is attached; it round-trips through graph -> source. A new Fable rule
  `invariant-without-verification` warns when a global law has nothing proving it (that is exactly
  where a locally-valid change silently breaks the whole system). Invariants count toward
  comprehension C2 (Structured). Example: `examples/TenantIsolation.intent`.
- **Code generation , deterministic TypeScript from intent (`thunder gen`).** `toTypeScript(ast)`
  (`intent-codegen-v1`, no AI) generates what the intent fully determines , typed input/output
  interfaces, and the **decision logic**, which is real and behaviorally identical to the runtime
  evaluator (proven by a property test over the input space) , and leaves honest `TODO` markers
  for business logic, annotated with the guarantees and never-rules the code must uphold. Powered
  by a new `exprToJs` that translates the `when` grammar to correct JS (input-aware, so a bare
  token becomes a string literal). **Now also generates C# and Java** (`--target csharp|java`):
  typed records + the same first-hit decision logic, translated per language (C# `==` + `.Contains`;
  Java `Objects.equals`, so string equality is value-correct, not reference `==`) via a
  dialect-aware `exprToCode`. `thunder gen <file> [--target typescript|csharp|java] [--out <dir>]`. Pure
  / browser-safe and exported from `/core`, so the **playground now has a "Code" tab** , change
  the intent, watch the code change. Completes the round-trip with `thunder lift` (code -> intent).
- **Fix: non-mission root files no longer render as `# null`.** A standalone `event` / `api` /
  `service` / `capability` file has no `mission`, so the graph titled its root node `null` and the
  docs rendered `# null` (visible in the playground's BillingService / API / event examples). A
  new `subjectName(ast)` derives the title from the primary construct, so these render under their
  real name everywhere (graph, docs, generated code).
- **Comprehension Contract , the C0..C7 understanding level (`thunder comprehension`).** The
  measurable backbone of the Software Understanding System: `comprehensionLevel(ast)` scores how
  well-understood a mission is, deterministically, from C0 (Unknown) through C4 (Verified) which
  IL determines on its own, up to C5 (Observed), C6 (Teachable), and C7 (Governed) which a sibling
  lifts by attaching evidence (`--observed` = OpenThunder/runtime, `--learning` = Skills Tech Talk,
  `--governed` = Guardian + Workspace/Ledger). The ladder is cumulative (a gap caps the level) and
  honest (a level is never claimed on evidence IL does not have; each missing rung names its owner).
  `thunder comprehension <file|dir>` reports the level + the next rung; `intent-comprehension-v1` is
  the shared contract every product reads. Pure / browser-safe, exported from `/core`, typed.
- **Intent Lens , Intent Scope + Focus Graph (`thunder focus`).** A Focus Graph is a
  deterministic subgraph of the Intent Atlas around a selected scope (a mission, a feature
  query, or `--nodes a,b`), with every node tagged by WHY it is in focus (selected / governing
  / dependency / dependent / implementation / verification / risk / contextual) and bounded by
  `--depth`. `makeScope` builds the typed Intent Scope; `buildFocusGraph` the subgraph;
  `intentBrief` a deterministic what/who/guarantees/prohibitions/risks/unknowns brief whose
  confidence is the weakest in scope (honesty). `thunder focus <mission|query|--nodes>
  [--depth N] [--json]`. Built over the existing Atlas (not a fork); pure and browser-safe so
  Studio / OpenThunder / RepoMastery / Skills Tech Talk consume one focused representation.
- **Focused scanner queries (`thunder risks | gaps | unverified | coverage | unknowns |
  contradictions`).** Part 3 of the Intent Scanner: one deterministic question each over the
  shared Intent IR + Fable findings (`scan-queries.mjs`, `intent-scan-view-v1`), so a person
  can ask "what is unverified?" or "what is the verification coverage?" without reading the
  whole scan report. `coverage` exits non-zero below 100%; `risks` gates on blocker/error.
  Pure views, exported from the barrel.
- **IR fix: never-rules now carry their verification.** `buildIntentGraph` was emitting
  `verified_by` edges for guarantees but not for attached never-rules, so the shared Intent IR
  under-counted never-rule verification (and coverage read wrong). Never-rules with a `verify`
  now emit `verified_by` edges + a `verify-declared` status, and `graphToSource` round-trips
  them. Every downstream consumer (OpenThunder, RepoMastery) sees never-verification faithfully.
- **Code actions + autocorrect (`thunder code-actions` / `apply-fix`).** `getCodeActions`
  surfaces the available quick-fixes, safety-graded (`safe` autocorrects and `reviewable`
  diagnostic fixes); `autocorrectSource` applies only meaning-preserving header fixes
  (`goals` -> `goal`, `nevers` -> `never`, stray trailing colons), never a valid keyword
  in another context (a decision's `inputs` sub-block is deliberately left alone).
  `thunder code-actions <file>` lists them; `thunder apply-fix <file> [--write]` applies the
  safe ones and reports the reviewable ones for a human. Both pure and browser-safe.
- **Per-audience docs (`thunder docs --lens`).** `thunder docs <file>` renders a mission as
  Markdown; with `--lens <lens>` it produces an audience-specific doc that weaves that
  lens's ThunderLens notes inline next to the input, output, guarantee, or never they
  annotate, and states up front that notes are documentation, not verification. `--out`
  writes the file; otherwise it prints. `renderLensDoc` is pure and browser-safe.
- **Intent AI event sink (`intent-ai-events-v1`).** `thunder ai approve` / `reject` now
  persist their integration event to an append-only JSON-Lines log at
  `.intent/ai-events.jsonl`, so a project keeps a durable audit trail of every AI action.
  `thunder ai events [dir] [--subject <id>]` reads it back (who did what, and the status
  move). Pure sink module (`recordEvent`, `parseEventLog`, `serializeEventLog`, `timeline`),
  exported from the barrel; rejects unknown event types; append-only (never mutates).
- **ThunderLens notes CLI (`intent-notes-v1`).** `thunder notes <file>` lists the compiled
  `note <lens>:` blocks grouped by lens, each with its target (mission / input / output /
  guarantee / never) and source line; `--lens <lens>` filters to one audience and `--json`
  emits the report. Notes explain meaning for a reader and are never verification. Reuses
  the parser's `ast.notes` (no new parsing).
- **Intent Ledger (`intent-ledger-v1`).** `thunder ledger <file.json>` / `verifyLedger`, `record*`,
  `explain` keep the append-only, hash-chained (tamper-evident) record of a project's MEANING and
  history: why a mission was built, who approved it, what was assumed, which inferred intent a human
  corrected, which risks were accepted, what was verified, which lessons went stale. Each entry hashes
  over the previous, so history cannot be quietly rewritten , `verifyLedger` locates any break to the
  entry. Deterministic (caller supplies timestamps). `thunder ledger <file> --subject <id>` explains
  one mission's provenance; exit non-zero on a broken chain. Browser-safe.
- **Intent Simulator (`intent-simulate-v1`).** `thunder impact <base> <proposed>` / `simulateChange`
  estimates a change's impact BEFORE implementation: the deterministic BLAST RADIUS (transitive
  reach over the intent graph, by node type), the risk it would introduce, contradictions, and
  release risk , keeping deterministic dependency impact, rule-derived risk, AI-predicted (null in
  deterministic mode), and unknown impact SEPARATE and honest. Browser-safe.
- **Intent Guardian (`intent-guardian-v1`).** `thunder guardian <before> <after>` / `guardianReport`
  detects drift a change introduced: what changed (semantic diff by mission identity, rename-safe),
  what intent it affects, the risk it INTRODUCED (findings new in after), what must be reverified
  (changed contract elements + invalidated approvals), and which missions' learning is now stale.
  `needs-attention` only on newly-introduced blocking risk; exit non-zero gates a PR. Browser-safe.
- **Intent Scanner + Fable (`intent-scan-v1` / `intent-fable-v1`).** `thunder scan [dir]` runs the
  deterministic pipeline , parse -> Intent IR -> Fable findings -> risk themes , and prints an
  executive/risk summary + a highest-impact remediation sequence; `--json` for the machine report,
  `--ir <path>` to emit the shared Intent IR. Fable is the rule authority OVER the diagnostics
  catalog (risk category + detection strategy + remediation + suppression policy); every finding is
  fully explained (never "AI detected a possible issue"). `scanProject`, `universalPack`,
  `fableRuleFor`, `toFinding` exported. Browser-safe.
- **Repo-wide health report.** `thunder report [dir]` / `buildReport(files)` aggregates every
  .intent file into an intent-health summary (`intent-report-v1`): diagnostics by severity +
  area, top codes, and coverage (guarantees verified, missions with tests, outcomes contracted).
- **SARIF code scanning.** `thunder check <path> --format sarif` emits a SARIF 2.1.0 log
  (`toSarif`), so diagnostics appear natively in GitHub/GitLab code scanning and SARIF-aware
  IDEs , with rule metadata, level mapping, and precise line regions where known.
- **Complete diagnostics reference.** Legacy core check codes (`missing-goal`,
  `guarantee-without-verification`, ...) are now documented and explainable via
  `CORE_DIAGNOSTICS` / `ALL_DIAGNOSTICS`, so `thunder explain <any-code>`, `thunder rules`, and
  `docs/diagnostics.md` cover everything the check pass emits (60 codes). A guard test keeps it
  complete. The canonical `DIAGNOSTIC_RULES` stays IL-* only.
- **Canonical proof envelope (`intent-proof-v1`).** The `.intent-proof.json` shape is now a
  published, versioned contract: `intentProofJsonSchema()` (JSON Schema), `validateProof()`
  (dependency-free structural check), `thunder proof --schema`, and a well-formedness gate in
  `thunder verify`. Browser-safe via `/core` so signers/renderers validate the envelope with
  no Node build.
- **Browser-safe `/core` subpath**, the committed `intent-graph.schema.json`, and the
  canonical 49-rule `IL-*` diagnostic catalog (60 codes documented including legacy core codes).

### Fixed

- Deduplicated `NODE_TYPES` (`Decision` listed twice); orphan-edge fixes (Question,
  transition metadata, capability/pattern/verification links) surfaced by fuzzing; a
  lifecycle transition to an undefined state no longer emits a dangling edge.

## 0.1.0

- Initial release: deterministic parse -> semantic diagnostics -> contract/architecture
  graph -> implementation plan -> proof, plus docs, Mermaid, test plan, the Mission Atlas
  index, IntentLift, and the approve/drift round-trip.
