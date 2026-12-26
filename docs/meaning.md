# What Thunder means: the rules, and the tests that check them

A Thunder™ program means the same thing on every engine and target: Python, the Thunder engine, TypeScript, C#, Rust,
Go, and Java. This page writes down what that meaning is, topic by topic, and names the tests that check each rule.

**How the rules are checked.** Every test named below runs its program on every engine and target and requires the
same output, the same error, and the same exit status from all of them (`runBoth` in
`compiler/test/core-engines.mjs`; C# is built in one batch at the end of each file). A target whose toolchain is not
installed is left out of that run, and CI installs them. Test files are in `compiler/test/`; "both engines agree: …"
tests are in `core-engine.test.mjs`. This page is part of the [2.0 language specification](./spec-2.md).

## 1. Decimals

- A number with a decimal point is an **exact decimal**, never a binary float: `0.1 + 0.2` is `0.3`.
- A result keeps **28 significant digits**. A longer one is rounded to 28 digits, half to even: `1 / 3` is
  `0.3333333333333333333333333333`. Very small and very large decimals stay exact: `1` divided by 10 forty times is
  `0.0000000000000000000000000000000000000001`.
- A whole number and a decimal mix exactly while the result fits in 28 digits. `1 is 1.0` is yes, and `1` and `1.0`
  are the same key in a map. A whole number longer than 28 digits is rounded like any decimal once it is divided with
  `/` or mixed with a decimal or money (`99999999999999999999999999999 / 1` is `100000000000000000000000000000`), and
  no message says so. With other whole numbers it stays exact (section 8).
- The rounding to 28 digits shows in later steps: `1 / 3 * 3` is `0.9999999999999999999999999999`, so
  `1 / 3 + 1 / 3 + 1 / 3 is 1` is no. Round before comparing or showing such a result.
- **Yes/no is not a number.** `true` is not `1` and `false` is not `0`: `true is in [1, 2]` is no, `the position of`
  and `the count of` do not find one for the other, and `true` does not find the entry a map keeps for `1`. One map
  or set can't have both `true` and `1` (or `false` and `0`) as keys: adding the second one stops with "This map
  already has the key 1, so yes can't be a key in it too. Keep yes/no and numbers in separate maps." (TC506).
- Showing a decimal drops trailing zeros (`say 2.50` shows `2.5`); JSON text keeps the digits as held (`2.50`).
- A Python float that reaches Thunder (an input, a field of a Python object) becomes the exact decimal it is written
  as (`19.99`, never `19.989999999999998`). This only happens on Python, the one target with Python objects.

| Checked by | |
|---|---|
| `core-run.test.mjs` | "decimal numbers are exact: 0.10 + 0.20 is 0.3"; "a whole number written with leading zeros…" |
| `core-engine.test.mjs` | both engines agree: "exact decimals: long division, trailing zeros, negative zero"; "comparisons across kinds of numbers"; "maps: … 1 and 1.0 are one key" |
| `core-stdlib.test.mjs` | "JSON: numbers are read exactly…" |
| `core-meaning.test.mjs` | "decimals keep 28 significant digits; tiny and huge decimals stay exact" |
| `core-values.test.mjs` | "yes/no is never the number 1 or 0…"; "past 28 digits a result is rounded…" |

## 2. Division

- Division **keeps the fraction and is never cut to a whole number**: `7 / 2` is `3.5`. It is exact up to 28
  significant digits; a longer result is rounded (section 1).
- Money divided by a number is money; money divided by money is a plain number. A plain number divided by money stops
  with "A plain number can't be divided by money." (TC506).
- Dividing by zero, with `/`, `mod`, or money, stops with "You divided by zero." (TC501).
- **Rounding to a whole number** one way is said after the number: `-2.5 rounded down` is `-3`, `-2.5 rounded up` is `-2`, and
  `the whole part of -2.5` is `-2`. `the remainder of -7 / 2` is `-1` (the sign of the left side); `-7 mod 2` is `1` (the
  sign of the right side). Tested in `core-more.test.mjs`.
- **Whole-number division** is said in words after the `/`: `7 / 2 without the remainder` is `3` and
  `-7 / 2 without the remainder` is `-3` (toward zero); `-7 / 2 rounded down` is `-4` (toward the smaller number).
  Both need whole numbers: a decimal, money, or text is refused before running (TC305) when the kind is known, and
  otherwise stops with `"without the remainder" divides whole numbers, but this is …` (TC506). Dividing by zero stops
  with "You divided by zero." (TC501). Whole numbers have no limit here either.

| Checked by | |
|---|---|
| `core-run.test.mjs` | "whole-number division: "without the remainder" goes toward zero, "rounded down" goes down, the same on every target"; "whole-number division stops on zero as / does…"; "division is exact and never cut to a whole number"; "a runtime error is reported against the Thunder line…" |
| `core-engine.test.mjs` | both engines agree: "dividing money by money and numbers by money"; "money: display keeps the cents…" |
| `core-meaning.test.mjs` | "If this fails catches a failure; the statements before it have already happened" |

## 3. Rounding and remainders

- `round` goes **half away from zero**: `round 2.5` is `3`, `round -2.5` is `-3`, `round $2.345 to 2 places` is
  `$2.35`, `round -$2.345 to 2 places` is `-$2.35`. Rounding money gives money; `round x` with no places gives a
  whole number.
- `mod` has the **sign of the divisor**: `-7 mod 3` is `2`, `7 mod -3` is `-2`.
- The only other rounding is the 28-digit limit in section 1 (half to even), which happens inside a calculation and
  never changes a result that fits.

| Checked by | |
|---|---|
| `core-run.test.mjs` | "rounding goes half away from zero; mod has the sign of the divisor" |
| `core-engine.test.mjs` | both engines agree: "rounding and remainders"; "sums, averages and extremes of money" |
| `core-meaning.test.mjs` | "rounding goes half away from zero, for numbers and money alike" |

## 4. Text

- **Positions start at 1**, for lists and the items of text split into parts. A missing position says how many items
  there are: "There is no item 3: the list has 1 item." (TC503). A position that is not whole is TC506.
- The **length** of text counts Unicode code points: `"héllo"` is 5, `"👍🏽"` is 2 (a thumb and a skin tone).
- Text is **compared and sorted by Unicode code point**, not by the rules of any language: `"Ab" < "ab"`, `"é"` comes
  after `"z"`, and `"10" < "9"`.
- `uppercase` and `lowercase` follow Unicode as Python and JavaScript do: `straße` becomes `STRASSE`, a Greek `Σ` at
  the end of a word becomes `ς`, and `İ` becomes `i̇`.
- Putting a value inside text (`"total {x}"`) shows it in Thunder's words: yes/no, nothing, lists.
- Turning text into a number checks it: `"abc" as number` stops with `the text "abc" is not a number.` (TC509).
  Commas are read only between groups of three digits: `"1,234"` is `1234` and `"$1,234.50" as money` is `$1,234.50`.
  A comma anywhere else (`"1,23"`, `"12,5"`, `"1.234,5"`) stops with TC509 and says what to write; it is never
  dropped to make a different number. The same holds for money and whole numbers, and for a number typed into a box
  on a screen.
- A record is shown under the names it was written with: `Ticket(type: bug, id: 7)`.

| Checked by | |
|---|---|
| `core-run.test.mjs` | "text interpolation, words, and maps"; "positions start at 1, and a missing one is explained"; "conversions: text to numbers…" |
| `core-stdlib.test.mjs` | "text: joined with, split at…"; "kinds are checked…" |
| `core-engine.test.mjs` | both engines agree: "text: interpolation of every kind, words, lines, case, trimming"; "positions that are not there"; "a position that is not a whole number"; "conversions and their errors" |
| `core-meaning.test.mjs` | "text: length counts code points; comparing and sorting follow code points, not a language"; "uppercase and lowercase follow Unicode as Python and JavaScript do" |
| `core-values.test.mjs` | "text with commas is read as a number only when the commas group three digits…"; "a record and its fields are shown under the names they were written with…" |

## 5. Nothing

- `nothing` is a value of its own: not zero, not empty, not false. It shows as `nothing` and is tested with
  `is nothing`; `nothing is nothing` is yes, and nothing equals no other value.
- A function that ends without `Give` gives nothing, and that shows as `nothing` wherever it is shown (`say`,
  `"{…}"`, `Stop with`, a screen), also when the function's other ways give text or a number.
- Using nothing where a value is needed (arithmetic, ordering, `between`) is an error. The checker reports it when it
  can tell in advance (TC305); otherwise the program stops while running with "A value was nothing where a value was
  needed." (TC502).
- An optional field left out of a record is nothing; a list or map field left out is empty.

| Checked by | |
|---|---|
| `core-run.test.mjs` | "nothing: shown as "nothing"…"; "using nothing where a value is needed…" |
| `core-engine.test.mjs` | both engines agree: "nothing where a value is needed"; "optional fields and lists left out of a record" |
| `core-meaning.test.mjs` | "nothing cannot be ordered: comparing it with a number stops with TC502" |
| `core-values.test.mjs` | "a function that ends without Give shows as nothing…" |

## 6. Changing values, and Never rules

- **Lists, maps, and records are shared, not copied.** `Set b to a` gives the same list or record a second name: a
  change through either name is seen through both, and a function that changes a list it received changes the
  caller's list.
- `Add`, `Remove`, `Sort`, and `Reverse` change a list where it is. Removing something that is not there is an error.
- A **Never rule is checked on every change, before the change is kept**. A change that breaks it stops with
  `<the rule> (the rule on line N), but the value is <the value>.` (TC504), and the old value stays. This holds for a
  name (also the name a `For each` counts with, checked on each step), a record's field, and a list a rule watches: a watched list is changed on a copy, checked, then kept, so a
  refused `Add` or `Remove` leaves the list as it was. (Other names that shared the old list keep the old list.)
- Making a record checks its rules on the fields it is made with.
- **A function kept as a value** (`the function next up`) keeps the names around it, not copies of them: it reads
  their latest value and can change them. Each call of the outer function makes new ones. Two are the same only when
  they are the same function made by the same call.
- Which alternative an either/or value is cannot be changed. Asking which one it is (`Depending on`, `is paid`) needs
  a value whose kind is known; anything else is refused before running (TC305), never skipped or answered no. Setting
  a name forgets which alternative it was, so a field only some alternatives have is checked again (TC216).

| Checked by | |
|---|---|
| `core-run.test.mjs` | "Never: a broken rule stops the change, and the old value stays"; "Never: making a record that breaks a rule fails at the line that made it" |
| `core-engine.test.mjs` | both engines agree: "records: fields, changes, … Never rules on fields"; "a Never rule on a value that changes"; "lists: positions from 1, sorting…"; "removing what is not there" |
| `core-meaning.test.mjs` | "lists and records are shared, not copied"; "a list a Never rule watches: a change that breaks the rule is refused, and the old list stays" |
| `core-decisions.test.mjs` | "CORE2-02…", "CORE2-03…", "CORE2-15…", "CORE2-33…" |
| `core-more.test.mjs` | "a function kept as a value: …"; "a function made inside another keeps the names it uses, with their latest values"; "calling something that is not a function, …" |
| `core-alternatives.test.mjs` | "which alternative a value is cannot be changed" (checked before running) |

## 7. Errors

- A problem while running is reported as `<file>, line N (reached from line A, then line B): <words>  [TCxxx]`, and
  the program ends with status 1. `Stop with "…"` is TC507.
- `If this fails:` protects the one statement before it. Under it, `error` is the problem in words, without the code.
  What happened before the failure is not undone.
- **A name is read only after a line has set it.** When a `Set` line did not run (it is inside a `When` that was no),
  reading the name stops with `"y" has no value here: the line that sets it has not run.` (TC503), never as nothing.
- `Expect … to fail with "…"` checks the problem in words, the same words `error` has.
- A function that calls itself more than 997 levels deep stops with "A function called itself too deeply (more than 997 calls inside each other), so it was stopped." (TC512)
- **Nothing else is silently changed.** When code cannot do what it says, it fails with a message in words; Thunder never
  substitutes a different behavior. The one thing that happens without a message is the rounding to 28 digits in
  section 1.

| Checked by | |
|---|---|
| `core-run.test.mjs` | "If this fails: the error message is in words"; "Stop with a message ends the program…"; "money and a plain number mixed at runtime…"; "Test blocks: passing and failing Expect lines…" |
| `core-engine.test.mjs` | both engines agree: "Stop inside a function, reached from two levels up"; "If this fails catches Stop and keeps going"; "recursion past the limit stops at the same call"; "mixing kinds that the checker cannot see"; "a yes/no that is not one" |
| `core-meaning.test.mjs` | "If this fails catches a failure; the statements before it have already happened" |
| `findings-c-core.test.mjs` | "F216: a name whose Set line did not run stops the program on every target, with the same words"; "F169: Expect … to fail with…" |

## 8. Overflow, large numbers, and money

- **Whole numbers have no limit** on any target: there is no overflow at 32 or 64 bits. `2 * 9223372036854775807` is
  `18446744073709551614`, and 25 factorial is `15511210043330985984000000`.
- **Money is an exact decimal.** It shows at least two places and keeps any extra digits it holds (an average of
  money shows every digit; round it to show cents). Thousands are grouped with commas; a negative amount shows as
  `-$40.00`.
- Money adds only to money (a plain `0` is the one exception): `$5 + 1` stops with TC506, and `$2 * $3` stops with
  "Money can't be multiplied by money."

| Checked by | |
|---|---|
| `core-run.test.mjs` | "money is exact: $0.10 + $0.20 is $0.30"; "lists: sum, average…" |
| `core-engine.test.mjs` | both engines agree: "money: display keeps the cents it has…"; "money times money"; "money compared with a plain number" |
| `core-meaning.test.mjs` | "whole numbers have no limit: past 64 bits, factorials, and remainders stay exact" |

## 9. Effects

- `say` writes a line to standard output; every test above checks it.
- `read file "…"` reads a file relative to the folder the program runs in.
- `today` is the local date. Dates written in a program are checked before it runs (`date "2023-02-29"` is not a
  date, TC305). There is no time of day.
- **Stored lists** (`Store … as a list of …`) are kept in `data/<name>.json`, in one format on every engine that has
  them. Only a program that finishes saves; one that stops with a problem saves nothing; each `Test` starts with
  empty lists and never saves. A field in a file that the record does not have
  is kept in the file. A request that does not finish well puts stored lists
  and their records back as they were before it, and saves nothing. Stored lists run on Python, the Thunder engine, TypeScript, Go, and Rust; C# and Java refuse them (TC410).
- **HTTP** (`When someone calls …`, `the answer from GET "…"`) runs on Python, the Thunder engine, and TypeScript, with
  the same answers on each; the other targets refuse it (TC411). When two endpoints fit a request, literal parts win
  over `{parts}` (the first part where they differ decides), then the first one written, in tests and servers.
- Python modules (`Use`) run only on Python, and npm packages only on TypeScript; every other engine refuses them
  (TC405, TC408, TC409, TC412). These are the only intended differences between targets.

| Checked by | |
|---|---|
| `core-engine.test.mjs` | "the example programs and their tests (examples/core) agree on both engines" (reads a file); both engines agree: "dates" |
| `core-store.test.mjs` | "a damaged file says where and what is wrong, the same on every engine"; "Python, compiled TypeScript, and the Thunder engine read and write the same file"; "compiled Go takes turns on the same file, byte for byte"; "compiled Rust takes turns on the same file, byte for byte"; "a program that stops with a problem saves nothing"; "every other target refuses a stored list (TC410)" |
| `core-store-everywhere.test.mjs` | "the expense journal takes turns on one file across every target, byte for byte"; "a journal saved by an older version is read, updated, and written back the same on every target"; "every kind of field, from an old file with fields the record does not have, is the same on every target"; "a damaged file says the same thing on every target, runs nothing, and is left byte for byte as it was"; "a run that stops after changing the journal saves nothing, on every target" |
| `core-decisions.test.mjs` | "CORE2-05…", "CORE2-09…", "CORE2-19…", "CORE2-29…", "CORE2-35…" |
| `core-http.test.mjs` | "tests call endpoints directly, the same on every engine"; "calling another service: … failures in words"; "every other target refuses endpoints and calls to other services (TC411)" |

## Not covered by a cross-target test yet

Written down so nobody mistakes them for checked behavior:

- A decimal with an exponent beyond about ±999,999 (Python's limit; the other engines have none).
- `today` (its value changes, so it is checked only on each engine alone).
- The messages for a missing file or folder in `read file`.
