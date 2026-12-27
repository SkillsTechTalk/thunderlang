# Claims: what must always be true of a rule

A test says what a rule gives for one input. A **claim** says what must be true for every input: "only eligible
requests are approved". You write claims in the rule itself, as `Needs` and `Promise` lines, or in a small file beside
the code. Thunder checks them, shows you an input that breaks one, and can stop a change that would.

```
   your claims  ──┐
                  ├─▶  Is there any input where the claim is not true?
   the rule  ─────┘
                        no   ─▶  Proven     it holds for every input listed
                        yes  ─▶  Violated   here is one, and we ran it
```

## A first claim, in the rule

Write what the rule needs and what it promises at the top of the function, before its first step
(`examples/verification/RefundPromises.thunder`):

```thunder
To refund with amount as money and days as whole number:
  Needs amount is at least $0
  Needs days is at least 0
  Promise "only eligible requests are approved":
    when the answer is "approve", days is at most 30
  Promise "nothing is approved above $100": when the answer is "approve", amount is at most $100
  Promise "the answer is approve or review": the answer is in ["approve", "review"]
  Promise "every eligible refund is approved":
    when amount is at most $100 and days is at most 30, the answer is "approve"
  Give "approve" when amount is at most $100 and days is at most 30
  Give "review"
```

- `Needs <condition>`: what callers must make true. Thunder takes it as given when it checks the promises.
- `Promise "<its name>": <condition>`: what the rule makes true. `the answer` is what it gives. `when A, B` means:
  whenever A is true, B is true too. The condition can go on the same line or on the lines under the name.

They change nothing the rule does: it runs the same, and the code Thunder writes from it is the same. Check them:

```sh
thunder prove RefundPromises.thunder --solver z3
```

```
  ✔ Proven      REFUND-1  only eligible requests are approved  (RefundPromises.thunder:9)
      when the answer is "approve", days is at most 30
  ✔ Proven      REFUND-2  nothing is approved above $100  (RefundPromises.thunder:11)
      when the answer is "approve", amount is at most $100
  ✔ Proven      REFUND-3  the answer is approve or review  (RefundPromises.thunder:12)
      always, the answer is in ["approve", "review"]
  ✔ Proven      REFUND-4  every eligible refund is approved  (RefundPromises.thunder:13)
      when amount is at most $100 and days is at most 30, the answer is "approve"
```

Each promise gets an id from the function's name and its place: the first promise of `refund` is `REFUND-1`. Use the
id with `--rule` and in reports; a review matches promises by their names, so moving one changes nothing.

`thunder test` checks them too, on every call the tests make. A broken promise is the function's fault. A broken need
is the caller's: the report names the call. `thunder review` checks them before and after a change, and a promise
that is taken away or made weaker is a risk someone must approve (see [In a review](#in-a-review)).

The conditions can use only the function's own inputs and `the answer`. To prove a promise, say what kind each input
is on the `To` line (`amount as money`). A Needs or Promise line anywhere but the top of a function, or one Thunder
can't read, is refused with TC121.

Everything below works the same for these lines. Where a page shows a claims file, the inline form says the same
thing: a claim's `when` and `then` are a promise's `when A, B`; its `given` lines are `Needs` lines.

## What the promises leave open

The first two promises say what may be approved. Without the fourth, nothing says what **must** be approved, and every
promise is still proved when someone changes "at most $100" in the rule to "less than $100". Ask the promises themselves:

```sh
thunder prove RefundPromises.thunder --complete --solver z3
```

Without the fourth promise, it says:

```
  ! More than one allowed answer
      When amount is $100.00 and days is 30, refund gives "approve". Your promises also allow "review".
      Line 13 chose it: Give "approve" when amount is at most $100 and days is at most 30
      REFUND-1 (line 9), REFUND-2 (line 11) and REFUND-3 (line 12) all hold for "approve" and "review" there.
      If "approve" is the answer you mean, keep it as a test:
        Test "refund when amount is $100.00 and days is 30":
          Expect refund with $100.00 and 30 to be "approve"
      Or say which answer it must be in a promise. If either is fine, nothing needs to change.
```

It looks at the Needs lines, the kinds of the inputs, and the promises, and leaves out the rule's steps: they always give
one answer, so they would hide the question. The answers it compares are the ones the rule gives written out (and any a
promise names), or yes and no. For each function it says one of:

| It says | What it means | Exit code |
|---|---|---|
| One answer for every valid input | For every input the Needs lines allow, exactly one answer keeps every promise. It does not say it is the answer you mean. | 0 |
| More than one allowed answer | An input where two answers keep every promise, the answer the rule gives there, and a test to keep it. A promise may leave room on purpose: that is fine. | 0 |
| No allowed answer | An input where every answer breaks a promise, and which one each breaks. Any rule breaks a promise there, unless it stops. | 1 |
| Impossible | No input meets every Needs line, so the promises are about nothing. | 1 |
| Not checked | With the reason: Z3 is missing or too slow, or the answer is worked out from the inputs (a sum, a record), not one of a few. | 3 |

Without `--solver z3`, the same questions are tried on edge cases. They can show an input with two answers, never that
there is none. Thunder never changes your promises: what to do about a choice left open is yours to decide. `--json`
gives the same report as data (`thunder-promise-gaps-v1`), and `--out <file>` keeps it. It works on a claims file too.

## A claims file: the other way to write claims

A claims file is a small JSON file beside the code. Use one when the claims belong to someone other than the code's
author, when the rule is not Thunder (Python, TypeScript, Java…), or when you need what only the file can say: `never`,
`assumes`, `enforce: "block"`, a `fix` hint, or claims about a loop.

The rule, in `Refund.thunder`:

```thunder
To refund with amount as money and days as whole number:
  Give "approve" when amount is between $0 and $100 and days is between 0 and 30
  Give "review"
```

What the team says about it, in `Refund.claims.json`:

```json
{
  "schema": "thunder-claims-v1",
  "rule": { "file": "Refund.thunder", "name": "refund", "version": "1" },
  "claims": [
    {
      "id": "REFUND-1",
      "says": "Only eligible requests are approved",
      "when": "answer is \"approve\"",
      "then": "amount is between $0 and $100 and days is between 0 and 30"
    },
    {
      "id": "REFUND-2",
      "says": "Every eligible request is approved",
      "when": "amount is between $0 and $100 and days is between 0 and 30",
      "then": "answer is \"approve\""
    }
  ]
}
```

`answer` is what the rule gives. Check it:

```sh
thunder prove Refund.claims.json --solver z3
```

Now change "between $0 and $100" in the rule to "at least $0 and amount is less than $100", and check again:

```
  ✔ Proven      REFUND-1  Only eligible requests are approved
  ✘ Violated    REFUND-2  Every eligible request is approved
      Broken when amount is $100.00 and days is 0: it gives review. Run again in Thunder: the same.
      Keep it as a test:
        Test "REFUND-2: Every eligible request is approved":
          Expect refund with $100.00 and 0 to be "approve"
```

The first claim still holds: nothing wrong is approved. Only the second one sees that a right request is refused. Most
rules need both: **nothing wrong gets through**, and **everything right does**.

These files are in `examples/verification`, with the same rule in Python.

## With Z3, and without

| Command | What it does | The word |
|---|---|---|
| `thunder prove <file>` with claims | tries edge cases: each number in the rule, and one step either side | Tested |
| `… --solver z3` | looks at every input, all at once | Proven |
| `… --solver z3 --same-as <file>` | do two versions of the rule answer the same for every input? | Proven, or an input where they differ |

[Z3](https://github.com/Z3Prover/z3) is a free program from Microsoft Research that answers questions about formulas. You
install it yourself (`brew install z3`, `apt install z3`, or `winget install Microsoft.Z3`). Thunder never downloads it, and
everything else in Thunder works without it. `--z3 <full path>` or `THUNDER_Z3` picks one. One inside your project is
refused: a project must not bring the program that judges it. `--timeout <seconds>` is for each question (10 by default).

Exit codes: **0** every claim holds, **1** one is broken, **2** the command or the claims file is wrong, **3** something
was not settled. What was not settled is never counted as holding.

## Trying it on the code you ship

A proof is about the rule. These check the code around it, and say so separately:

| Add | What it does | The word |
|---|---|---|
| `--replay` | runs a broken example in your own Python, TypeScript, or JavaScript function, and says whether it gives the same | one real run |
| `--all-targets` | runs the rule in all six languages Thunder writes, on the broken examples, the edges of the rule, and 40 more inputs in between (the same ones every time) | Tested |
| `--built <folder>` | runs code `thunder build` wrote there before, instead of writing it again, and finds the line that is wrong | Tested |
| `--try "amount is $10 and sender is $25"` | adds one input of your own to the two above (name every input) | |
| `--save-test <test file>` | adds the broken example to your test file. It fails until the rule, or the code, is fixed | |

`--replay` runs your code, so it only happens when you ask. It has a time limit and is not a sandbox: use it on code you
would run anyway. If your function and Thunder's translation give different answers, the translation is wrong there, and
Thunder says not to rely on it.

`--save-test` takes the expected answer from the claim, never from what the code gives now, and never adds the same test
twice.

A language that is not installed is not counted as agreeing. With `--all-targets`, exit code 1 also means a language
answered differently, and 3 that one could not be checked.

### From a wrong answer to its line

A rule can be right while the code made from it is not: someone edited the code after Thunder wrote it. Say the C#
transfer now adds $9 where the rule says `recipient + amount`:

```sh
thunder build Transfer.thunder --target csharp          # writes generated/csharp, and then it is changed
thunder prove Transfer.claims.json --built generated
```

```text
When amount is $10.00 and sender is $25.00 and recipient is $5.00:
  Thunder: takes $10 from sender and adds $10 to recipient
  C#:      takes $10 from sender and adds $9 to recipient
  Breaks TRANSFER-1: No money appears or disappears
Where it comes from: the C# was changed after Thunder wrote it. The rule is not the problem.
  transfer.cs, line 25
  made from Transfer.thunder, line 9
```

There are three places a wrong answer can come from, and the report names one:

- **The rule.** The claims break in Thunder too, and the languages agree with it. You get the line in the Thunder file.
- **The code was changed.** Fresh code answers right, and yours does not. You get your line, and what Thunder writes there.
- **Thunder wrote wrong code.** Nobody changed it. That is a fault in Thunder: please report it.

Line marks are trusted only when `thunder-build.json` says the code was made from this very file (a test added at its end
is fine). Otherwise the state is **out of date**, and it is not counted as agreeing.

To watch it happen, in any of the six languages: `node examples/verification/follow-a-defect.mjs csharp`. It changes a
copy, finds the fault, keeps the input as a test, sees it fail, builds again, and sees it pass.

### The code, proved for every input

Running 111 inputs can still miss one. Add `--solver z3` to `--all-targets` or `--built`, and Thunder also compares the
code with the rule for **every** input:

```text
  Transfer.thunder ── Thunder reads the rule ──▶ what the rule does ─┐
                                                                     ├─▶ Z3: any input where they differ?
  transfer.py ─────── read back on its own ────▶ what the code does ─┘
```

```text
Python 3.14                agrees (113 tests ran)
  Proven: transfer.py answers as the rule does, for every input.
```

Say someone adds a line that goes wrong only when the amount is exactly $7.31. All 113 tests still pass. The proof finds
$7.31, runs the code on it to be sure, and shows the line. See it happen: `node examples/verification/one-amount.mjs python` (or
`typescript`, `csharp`, `java`, `go`, `rust`).

The part that reads the code back is separate from the part that writes it, so a mistake in writing is not repeated in
reading. It knows the shapes Thunder writes for rules, in all six languages, and the language does not have to be
installed. It never guesses. You see **Not proved for every input**, with the reason, when:

- the code has a step it does not know, or one the model does not cover (the list under "What Proven covers");
- anything outside the functions was changed, or a file Thunder did not write was added next to them.

The result is then what it was without the solver: Tested, on the inputs that ran.

This proof relies on the small runtime Thunder puts next to the code (`thunder_runtime.py` and its sisters, which do the
money arithmetic) and on the language itself. Those are tested, not proved.

## Who keeps the promise

`given` is a promise: the proof holds as long as it is kept. Someone has to keep it, and that is whoever calls the rule. So
Thunder checks them too. This is `examples/verification/Transfer.thunder`:

```thunder
An Outcome has:
  accepted is yes or no
  sender is money
  recipient is money

To transfer with amount as money, sender as money, recipient as money:
  If amount is at most $0 or amount is more than sender:
    Give an Outcome with accepted no and sender sender and recipient recipient
  Give an Outcome with accepted yes and sender sender - amount and recipient recipient + amount

To pay rent with rent as money and balance as money:
  If balance is less than $0:
    Stop "the account is overdrawn"
  Give transfer with rent, balance, and $0
```

The claims say: no money appears or disappears, no balance goes below $0, a transfer the sender can afford goes through, any
other is refused, and a refused one changes nothing. They are given `sender is at least $0` and `recipient is at least $0`.

`pay rent` calls `transfer`, so it has a line of its own in the result:

```
  ✔ Proven      given, in pay rent  pay rent keeps what transfer is given
```

Take out its check for an overdrawn account, and that line breaks, with the input that gets through and the line that
hands it over. Limits you put on an input (`"from"`, `"to"`, `"oneOf"`) are promises in the same way. Only functions in the
same file are looked at, and a caller Thunder can't model is Unverified, never skipped.

## When the rule asks something outside

A rule may ask a library, and nobody here can prove what a library does. Say what you take as true, and who says so:

```json
"assumes": [
  { "call": "fraud.score", "gives": { "kind": "whole number", "from": 0, "to": 100 }, "source": "The fraud-kit guide, page 4" }
]
```

```
   your rule          what the library answers
   checked     ◀───   assumed, for every answer it may give
```

The rule is then checked for **every** answer in that range, not for the one the library happened to give. The result lists
it each time as "Assumed, not checked", with the source. An assumption without a source is refused. Without `assumes`, a rule
that calls a library is Unverified. Thunder assumes the library always answers: what happens when it fails is not checked.

## What a claim can say

- **`when` and `then`**: in these cases, this must be true. Without `when`: always.
- **`when` and `never`**: in these cases, this must not happen.
- **`given`** (for the whole file): facts about the inputs you promise, such as `"source is at least $0"`. They are listed
  with every result, because the proof rests on them.
- **`inputs`**: what each input is. A Thunder rule already says so. For code in other languages, say it here:
  `"amount": "money"`, `"days": { "kind": "whole number", "from": 0, "to": 365 }`, `"plan": { "oneOf": ["free", "pro"] }`.
- **`enforce`**: `"block"` makes `thunder review` fail when the claim is broken. `"report"` (the usual) only shows it.
- **`fix`**: what to do when it breaks, in your words.

The conditions are Thunder: the same words as in a rule, read by the same checker. They can read parts of an answer
(`answer's balance is at least $0`), and check a value against a list written out
(`the answer is in ["approve", "review"]`: text, numbers, money, or yes/no; a list that is worked out is not modeled for
a proof). They cannot name the program's own values: a claim that says "at most the limit"
would agree with any limit.

A rule that stops gives no answer, so a claim about `answer` is not true there.

## Claims about a loop

A loop can run 3 times or 3 million times, so it can't be checked by following every round. There is a better way, the same
one that shows a whole row of dominoes falls:

```
   the first one falls          each one that falls pushes the next          so they all fall
   true before round 1    +     a round that starts true ends true     =     true after the last round
        (starts)                           (keeps)
```

You say what stays true. Thunder and Z3 check that it does. This rule pays off a debt, $10 at a time
(`examples/verification/PayOff.thunder`):

```thunder
To pay off with debt as money:
  Set left to debt
  Set paid to $0
  Set payments to 0
  Repeat while left is at least $10:
    Decrease left by $10
    Increase paid by $10
    Increase payments by 1
  Give a new Plan with payments payments and paid paid and last left
```

With $25, the rounds look like this. Look at what never changes:

| | left | paid | paid + left |
| --- | --- | --- | --- |
| before | $25 | $0 | **$25** |
| after round 1 | $15 | $10 | **$25** |
| after round 2 | $5 | $20 | **$25** |

So the claims file says:

```json
"loops": [
  { "keeps": ["paid + left is debt", "left is at least $0", "paid is at least $0"], "shrinks": "left" }
]
```

- **`keeps`**: what is true before the first round and after every round. (Its textbook name is a *loop invariant*.)
- **`shrinks`**: a number that gets smaller in every round and is never below 0. It can't go down forever, so the loop ends.
  (A *termination measure*.) A loop that counts (`Repeat 5 times`, `For each i from 1 to n`) ends by itself and needs none.
- One entry for each loop of the rule, from top to bottom, also for a loop inside another.
- In `Repeat n times`, the word `rounds` is how many rounds are done. In `For each i from 1 to n`, `i` is the number of the
  round that comes next: after the last one it is `n + 1`.

After the loop, only two things are known: what it keeps, and that its condition is now false. Here that is `paid + left is
debt`, and `left` is at least $0 and less than $10. Both claims follow from that.

**Your notes are checked, never trusted.** Each wrong one shows the round that breaks it:

```text
? Unverified  PAY-1  Every cent of the debt is in the plan
    Line 11, the loop: "paid is at most $50" is not kept by every round. Before a round, left is $10.00, paid is $40.01,
    and payments is 0. After it, left is $0.00, paid is $50.01, and payments is 1.
```

The round shown fits your notes. It may not be one that really happens: that is a hint that a note is missing. A claim is
called **Violated** only when running the whole rule breaks it. If every note is right but the claim is not settled, the
notes say too little: add what else stays true.

Loops over a list (`For each price in prices`) are covered for a list with a most count: see
[Claims about a list](#claims-about-a-list). Rules whose loop is in another function they call are not.

### Check the proof without Thunder

`thunder prove PayOff.claims.json --solver z3 --questions proof` writes every question to a folder:

- `01-starts.smt2`, `04-keeps.smt2`, …: what Z3 was asked. Any solver that reads SMT-LIB can answer it again: `z3 proof/04-keeps.smt2`.
- `Proofs.lean`: the same questions as theorems for [Lean](https://lean-lang.org), a program that checks proofs. `lean
  proof/Proofs.lean` prints nothing when all of them are proved. Nothing in the file is assumed.

Asking Z3 again is the same check twice. Lean is a different program with a small core that checks every step, so a
mistake in Z3 can't slip through it. What you still rely on: Thunder's reader and model, which made the questions, and the
domino argument above.

## Claims about a list

A list can hold any number of items, so a proof about a list says how many it covers. Say the most in a Needs line, and
the limits of each item too if there are any (`examples/verification/BonusPoints.thunder`):

```thunder
To bonus points with scores as list of whole number:
  Needs the count of scores is at most 4
  Needs scores where it is not between -2 and 2 is empty
  Promise "never negative": the answer is at least 0
  Promise "at most 2 for each score": the answer is at most 2 * the count of scores
  Promise "nothing for no scores": when scores is empty, the answer is 0
  Set total to 0
  For each score in scores:
    If score is above 0:
      Increase total by score
  Give total
```

```
  For these inputs:
    scores: a list of up to 4 whole numbers, each from -2 to 2
  Only for lists of up to 4 items (scores), as the Needs say. A promise also proven for lists of any length says so below.
  ...
  ✔ Proven      BONUS-POINTS-1  never negative  (BonusPoints.thunder:4)
      always, the answer is at least 0
      Proven for lists of up to 4 items (scores).
      Also proven for lists of any length (scores), by a loop invariant Z3 checked, below.
```

(The last line is from [Lists of any length](#lists-of-any-length): this rule's loop is one Thunder can also prove for
every length.)

```
   scores, up to 4 items  ──▶  a count c from 0 to 4, and one whole number for each place: x1 x2 x3 x4
                               place i is in the list when i is at most c
```

Z3 looks at every list of 0 to 4 items at once, the empty one included. Every result says the most count, and it is never
called true for every input: a list of 5 items is not covered, and is not cut short to 4 either. The Needs lines are also
checked when the program runs, so a test that calls with 5 items breaks the first one. Without Z3, the lists are tried one
by one; with few enough values (here 781 lists) that is every one of them.

- **The most count** is a Needs line that must be true on its own (not one side of an "or"): `the count of scores is at
  most 4`, `is below 5`, `is 4`, or `is between 0 and 4`. It is a written number, from 0 to 10. Without one, only a loop
  invariant can prove a promise (next section); `thunder prove` without Z3 refuses the list, with the reason.
- **Each item's limits** come from a Needs line that says which items are not allowed: `scores where it is not between -2
  and 2 is empty`, or `scores where it is below -2 or it is above 2 is empty`.
- **What is covered**, for a list of whole numbers the rule only reads: `the count of`, `the length of`, `the sum of`,
  `the smallest of`, `the largest of`, `the first of`, `the last of` (each stops on an empty list, as the program does),
  `is empty`, `x is in scores`, `scores where it …`, `x * 3 for each x in scores where …`, `scores at 2` and `scores at
  index 0` (both stop when there is no such item; `scores at 2 otherwise 0` gives 0 then), and `For each score in scores`
  with `Leave the loop` and `Skip to the next one`. Each round of the loop is followed: no `loops` notes are needed.
- **Refused, with the line**: changing a list (`Add`, `Remove`, `Set scores at 1 to …`), giving back a list, a list of
  anything but whole numbers, a list inside a record, sorting, the average, multiplying two values that both change, and
  calls to another service.

This uses Thunder's model of a rule `thunder-encoding-3`, named in the result (`trusted`, `identity.encoding`). A rule
without a list is checked exactly as before, with `thunder-encoding-2`. With `--json`, the result has `lists`
(`[{ "input": "scores", "most": 4, "from": "-2", "to": "2" }]`) and each claim has `scope`
(`"for lists of up to 4 items (scores)"`). In a claims file, write the same lines under `"given"`; for code in another
language, also say the kind: `"inputs": { "scores": "list of whole number" }`. `--replay` hands the example list to your
Python, TypeScript, or JavaScript function as it is.

### Lists of any length

A rule that goes through its list with `For each` can be proved for lists of **any** length, with no most count at all.
Thunder does not unroll the loop. It looks for a *loop invariant*: something true after any number of items.

```
  Set total to 0                         after 0 items     total is 0           true before the first item  (starts)
  For each score in scores:              after k items     total is at least 0  one more item keeps it      (keeps)
    If score is above 0:                 after the last    the answer is total, so "never negative" holds   (ends)
      Increase total by score
  Give total
```

Picture a ladder: if you can stand on the first rung, and every rung lets you reach the next one, you can reach any rung.
The invariant is what is true on every rung.

- **Where the invariant comes from.** Thunder writes candidates itself: each promise, as it would be if the list ended
  where the loop is now (`"never negative" holds for the items so far`), and a few plain facts about each value the loop
  changes (`total is at least 0`, `total is at most 2 * the count of items so far`, `total is at least the sum of the items
  so far`). You write none of them.
- **Nothing is assumed.** Z3 checks that each candidate is true before the first item, and that one more item, any item the
  Needs allow, keeps it true when the other candidates are true too. A candidate that fails is dropped, and the rest are
  checked again, until none fails. Only then is each promise checked at the end of the loop, from what was kept. A
  candidate Z3 does not settle in time is dropped, never kept.
- **What it says.** A promise proven this way says `Proven for lists of any length (scores)`, then lists what stays true.
  When the Needs also give a most count, the result for that count is as before, and the line under it says the promise is
  *also* proven for lists of any length.
- **When it is not proved this way**, you get the result for lists up to the most count, exactly as before. With no most
  count, Thunder still looks for an example in lists of up to 4 items, then in longer ones (as long as every way through
  the loop can be followed, up to 10 items). An example is always a real list the Needs allow, run again in Thunder. A
  promise that held for every list it tried, but that no invariant proves, is **Unverified**: `Proven for lists of up to 4
  items, and not settled for longer ones`, with the reason. It is never called Proven.
- **What a loop over a list of any length can do**: `Set`, `Increase`, `Decrease`, `If`, and `Skip to the next one`, on
  whole numbers, yes or no, and text. The promises and the steps after the loop can use `the count of scores`, `the sum of
  scores`, and `scores is empty`. Refused, with the line, and then proved for lists up to the most count only: `Give` or
  `Stop` inside the loop, `Leave the loop`, a second loop over the list, using the whole list inside the loop, money the
  loop adds up (an unlimited list could need more than the 28 digits Thunder keeps), and `scores where …`, the smallest,
  the largest, or one item of a list of any length.
- **Without Z3** nothing about a list of any length is proved, and the result says why.

With `--json`, each claim about a list has `method`: `"bounded"` (every list up to the most count) or `"invariant"` (every
length, by the loop invariant), and an invariant result also has `proof`: `{ "method": "invariant", "scope": "for lists of
any length (scores)", "line": 8, "invariant": […], "checked": ["starts", "keeps", "ends"] }`. The record has `anyLength`:
the loop's line, what was `kept`, what was `dropped` and why, and which claims it `proven`. A list with no most count has
`"most": null` in `lists`. Nothing else changes, and a rule without a list has none of these fields.

## Promises that check nothing

A promise is only worth something if it could have been broken. Thunder says so, and does not call it Proven, when:

- **No input meets the Needs lines together** (`Needs x is above 5` and `Needs x is below 3`): every promise is Unverified,
  and the record has `"contract": { "needs": "impossible", … }`.
- **The promises contradict each other**: no answer keeps all of them, for any input the Needs allow. A rule could then
  keep them only by never answering (by stopping), so none of them counts as Proven, even when the rule stops for every
  input. The report names the smallest set of promises that cannot hold together:

  ```
    ! No answer keeps "never yes" and "never no" together, for any input the Needs allow: these promises contradict each other.
  ```

  The record has `"contract": { "promises": "contradictory", "claims": ["R1", "R2"], "says": "…" }`. A promise that
  contradicts itself is named the same way. A promise the rule breaks stays Violated, with its example.
- The rule never gets to the `when`, or the promise would be true whatever the rule gave (each said under that promise).

Whether some *one* input has no allowed answer, or more than one, is what [`--complete`](#what-the-promises-leave-open)
checks.

## In a review

`thunder review` (and the [GitHub action](./github-action.md)) finds every `*.claims.json` and checks it before and after
the change, on edge cases. A claim that no longer holds is a risk, with the inputs that break it, what the rule gave
before, and where the claim is.

**The claims from before the change decide.** If a change also edits, removes, or breaks a claims file, the earlier claims
are still checked, and the edit is shown for someone to approve.

**A claim that was already broken** is shown, and this change is blamed only for the cases it newly breaks. Both versions of
the rule are tried on the same inputs, the limits of each, under the claim from before. Say the claim is "refunds are
approved only up to 100":

| The rule approved up to | Now it approves up to | The review says | A blocking claim |
| --- | --- | --- | --- |
| 100 | 1000 | No longer holds: 101 is approved (was review). | blocks |
| 101 | 1000 | Already broken, and this change breaks it in more cases: 102, 999, 1000. 101 was broken before. | blocks |
| 101 | 101 (another edit) | Already broken, and still is. This change breaks it in no more of the cases tried. | does not block |
| 1000 | 101 | Already broken, and still is. It now holds in cases where it was broken before. | does not block |
| 101 | 100 | Was broken, and holds now on the cases tried. | does not block |

Each new case is run again on the rule from before, and shown with what it gave then. The counts are of the cases tried:
edge cases are not every input, so the review never says how many inputs there are in all. When the cases that break the
claim now cannot be tried on the rule from before, the review says it could not check, and a blocking claim blocks until it can.

**One decision.** A claim blocks when it says `"enforce": "block"` and the review found a risk for it. The sentence "This
claim blocks the change", the item's `blocks`, the review's `blocked`, "Blocked by a claim." in the summary line, and the
exit code 1 of `thunder review` all come from that one decision. With `"enforce": "report"` the same risk is shown and
nothing blocks.

**Needs and Promise lines** in a changed Thunder file are checked the same way, function by function. A promise is
matched by its name, so moving it changes nothing. A promise that is taken away (or renamed), or whose condition changes,
is a risk that the promise from before was still checked against. A change to a function's `Needs` lines is a risk too.
These lines always report: none of them blocks a change. To block, use a claims file with `"enforce": "block"`.

## What "Proven" covers

It is about the rule as Thunder reads it, for the inputs listed above the result. It is not about your database, your
network, or how the code is called.

- **Exact numbers.** Money is whole cents, from -$1,000,000,000,000 to $1,000,000,000,000 unless you say otherwise
  (`"decimals": 3` for tenths of a cent). Nothing is rounded along the way: a sum that could need more than the 28 digits
  Thunder keeps is refused.
- **Code in other languages** is checked through Thunder's exact translation of it, and the result says so. Sums of
  decimals are refused there, because those languages round them.
- **Loops** are covered when you say what they keep (see [Claims about a loop](#claims-about-a-loop)).
- **Lists** are covered up to the most count a Needs line says, and every result says so (see
  [Claims about a list](#claims-about-a-list)). A rule that goes through its list with `For each` can also be proven for
  lists of any length, by a loop invariant Z3 checks, and that result says so (see [Lists of any length](#lists-of-any-length)).
- **Not covered, and refused with the line**: changing a list, dates, saved data, calls to other
  services, multiplying two inputs, dividing by an input.
- **Claims that check nothing are not Proven.** Thunder says so when no input fits what is given, when the promises
  contradict each other, when the rule never gets to the `when`, or when the claim would be true whatever the rule gave
  (see [Promises that check nothing](#promises-that-check-nothing)).
- **What you rely on**: for the rule, Thunder's reader, its model of a rule, and Z3. For the code, also its small runtime and the language.
  Every example from Z3 is run again in Thunder's own
  engine. If the two do not agree, the result is Unverified, and it is a mistake in Thunder for us to fix. The model is
  checked against the engine on random rules in our tests.

## Keeping the result

`--out refund.proof.json` writes a record: each claim, its fingerprint, the program's fingerprint, Z3's version, and what it
covers. It has no date or time in it, so the same files give the same record.
`thunder prove Refund.claims.json --solver z3 --record refund.proof.json` says whether it is still about these files, and
proves it again from the start. Changing the rule changes the program's fingerprint, not the claim's: what was reviewed
stays the same, and you can see that.

This asks Z3 the same questions again, from your files. It is not a separate check by another program. For that, use
`--questions` and Lean ([how](#check-the-proof-without-thunder)).

## Fixing a broken claim

Fix the rule, not the claim. If a change (yours or an AI's) also edits the claim, adds a `given` that leaves the failing input
out, drops it, or stops it from blocking, `thunder review` still checks the claim from before, still shows the input that
breaks it, and asks for a person to approve the edit.

## Simpler code, proven the same

`thunder build --target python --simplify` writes simpler conditions where it can: `not (a is less than b)` becomes `a is at
least b`, and `10 * 3` becomes `30`. A name set once to a fixed value (`Set limit to 30`) becomes that value, and a `Set` that
nothing reads is left out. Each changed function is compared with the one you wrote, for every input, with Z3. Only
a function that is Proven the same is used. Any other is built as you wrote it, and Thunder says why.

This is about that one step. It does not prove the rest of the compiler, or the code in the other language: for those, run
`thunder test --all-targets`. `thunder-build.json` lists what was checked.

## Claims and Rattle

[Rattle](https://github.com/anthropics/rattle) functions carry `requires` and `ensures`, checked by a proof. The two
fit together, in both directions (see [Rattle in Reading code](./reading-code.md#rattle-code-that-carries-its-own-promises)):

```
   a rule + its claims   ──coreToRattle──▶      a Rattle function with requires and ensures (not checked by Rattle)
   a Rattle contract     ──claimsFromRattle──▶  a claims file, checked here on Thunder's translation
```

| | Thunder claims | Rattle contracts |
|---|---|---|
| What is checked | the rule as Thunder reads it | the program, down to the machine code |
| When it is broken | an input that breaks it, run again, and a test to keep | a goal that is not proved, with what is known there |
| To start | `npm i`, and Z3 for "Proven" | x86-64 Linux, Bazel, and a compiler that takes hours to build |
| Lists, memory, threads | lists of whole numbers, up to a most count; memory and threads not covered | covered, with proofs you write |

Use claims for everyday rules. Use Rattle where a proof of the real program is worth its cost.

## For tools

```js
import { readClaims, testClaims } from "@skillstech/thunderlang/program"; // anywhere, also in a browser
import { proveClaims, proveSame } from "@skillstech/thunderlang/prove";   // Node, with Z3 installed

const { ok, problems, claims } = readClaims(text);
const r = await proveClaims([{ path: "Refund.thunder", source }], claims);
r.status; // "proven", "violated", or "incomplete"
```

`--json` gives the same (`thunder-claims-proof-v1`). The shape of a claims file is in `claims.schema.json` in the package.

In a review (`thunder review --format json`, or `thunderReview` with `reviewClaims`), each claim in `claims` has `before`
and `evidenceLevel` (its evidence word on each side), `change` (`broken`, `worse`, `still-broken`, `better`, `repaired`, or
`unknown`), and `blocks`. A claim's item has `blocks: true` when it blocks, and its `evidence` has the `examples` this
change broke (each with `before`, what the rule gave then) and the counts `newlyBroken`, `stillBroken`, `noLongerBroken`,
`notCompared`, and `tried`. `blocked` is true when any item blocks.
