# Inventory reservation

A small reservation service, written in Thunder™. A caller asks to hold some stock and sends a key it chose with each
request. The service keeps its stock, its holds, and every reply in `data/*.json` between runs, so a caller who lost an
answer can ask again, after a restart and in another language, and gets the same answer without the stock being taken
twice.

| Folder | Holds | Requests |
|---|---|---|
| [`one-item/`](./one-item/reservation.thunder) | one item, 10 units | reserve |
| [`two-items/`](./two-items/reservation.thunder) | two items, 10 and 6 units: a hold takes both or neither | reserve, cancel |

```sh
thunder test examples/reservation/two-items                                   # the tests, on Python (the default)
thunder test examples/reservation/two-items/reservation.thunder --all-targets # and in every installed language
thunder prove examples/reservation/two-items/reservation.thunder --solver z3  # every promise, for every input
thunder prove examples/reservation/two-items/reservation.thunder --complete --solver z3
node examples/demos/reservation.mjs                                           # one request per run, languages taking turns
```

## The rule

The decision is one pure rule, with no saved data in it, so Thunder can prove it:

```thunder
To can reserve with requested as whole number and available as whole number:
  Promise "never more than is left": when the answer is true, requested is at most available
  Promise "never zero or less": when the answer is true, requested is more than 0
  Promise "a request that fits is allowed":
    when requested is more than 0 and requested is at most available, the answer is true
  Give requested is more than 0 and requested is at most available
```

For two items, `decide` uses it for each item and gives one of three replies, with a promise for each:

```
  first, second (wanted)  ──▶  either is 0 or less?             ──yes──▶  "invalid"
  first left, second left             │ no
                                      ▼
                           can reserve both?                     ──yes──▶  "accepted"
                                      │ no
                                      ▼
                                  "declined"   (nothing is taken: never one item without the other)
```

`thunder prove --solver z3` proves every promise for every whole number (7 in `one-item`, 9 in `two-items`). `--complete`
asks whether the promises themselves decide the answer. The first time it was run on `two-items`, they did not:

```
  ! More than one allowed answer
      When first is 1 and second is 1 and first left is 0 and second left is 0, decide gives "declined". Your promises also allow "invalid".
```

The promise "a valid request that does not fit is declined" closes it. Now both programs say "One answer for every
valid input" for both functions.

## The service around it

Each program keeps three stored lists:

| File | One item for each | Says |
|---|---|---|
| `data/items.json` (`data/stock.json` in `one-item`) | item | what it opened with and what is left |
| `data/holds.json` | key | what the first request with that key asked for, its reply, and (two items) whether it still holds stock |
| `data/requests.json` | request | what was asked and, once answered, the reply |

A run answers each request in `data/requests.json` that has no reply yet, in order, and saves. The rules:

- **The first request with a key decides its reply.** The same key with the same quantities later gets the same reply
  again and changes nothing. With other quantities, it is a `conflict`.
- **0 or less of anything is `invalid`.** More than is left of any item is `declined`, and nothing is taken.
- **Cancel** gives back what an accepted hold took, once. It says `released` for a key whose first reply was `accepted`
  (also the second time) and `no hold` for any other key.
- **The invariant**, checked after every change: no item goes below 0 (`Never allow a negative left`), and for each item,
  what is left plus what the active holds take is what it opened with. If either broke, the run would stop, and a run
  that stops saves nothing.

A key's reply never changes. In the two-item history below, Z is declined when Y holds stock; after Y is cancelled, Z
asks again and is told `declined` again, although it would fit by then. That is the rule as written: a retry must get the
answer the first request got.

## What is tested

**The phase-21 sequence** (`one-item`, from 10 units), as two tests, one for each order of C and D:

| Request | Reply | Left |
|---|---|---|
| A reserves 4 | accepted | 6 |
| A asks again, after a restart | accepted (the same reply; nothing taken twice) | 6 |
| A changes to 3 | conflict | 6 |
| B reserves 7 | declined | 6 |
| C and D reserve 4 each, at about the same time | the first one accepted, the other declined (both orders tested) | 2 |
| E reserves 2 | accepted | 0 |
| F asks for 0, G for -1 | invalid, invalid | 0 |

At the end, 0 left + the accepted 4, 4 and 2 = the 10 it opened with.

**Two items** (`two-items`, from 10 and 6), as two tests of 15 rows each, one for each order of Y (5 and 3) and Z (3 and
4). Every row checks the reply, what is left of both items, and which keys hold stock, for example:

```thunder
  Expect try reserve with "Y", 5, and 3 to be "accepted; left 1 and 1; holding X, Y"
  Expect try reserve with "Z", 3, and 4 to be "declined; left 1 and 1; holding X, Y"
```

The expected rows are written three ways that are checked against each other: in the Thunder tests,
in [`examples/demos/reservation-model.mjs`](../demos/reservation-model.mjs) (worked out without the compiler), and in a
reference the owner wrote separately, which is not kept in this repository.
`compiler/test/reservation.test.mjs` checks that the tests' rows are the model's, and, when
`THUNDER_RESERVATION_ORACLE` names the reference script, that the model's two histories are the reference's exactly.

`thunder test --all-targets` gives the same results on the Thunder engine, Python, TypeScript, Go, and Rust. C# and Java
refuse a stored list (TC410), so they are not checked, and are counted as not checked.

## After a restart, in another language

[`examples/demos/reservation.mjs`](../demos/reservation.mjs) answers **one request per run**. Each run is a new process
that reads the saved files, answers the newest request, saves, and stops, and the next request goes to the next language:

```
   1. Python             reserve X 4 2    → accepted; left 6 and 4; holding X  ✔
   2. Rust               reserve X 4 2    → accepted; left 6 and 4; holding X  ✔
   3. Go                 reserve X 2 2    → conflict; left 6 and 4; holding X  ✔
```

So A's retry (and X's) is a retry after a restart, read back from a file another language wrote. After every run the
demo checks the printed reply, the saved reply, the saved stock, the saved holds, and the invariant, against the model.
Then it checks that a run that stops with a problem leaves every saved file byte for byte as it was. On 2026-12-26 it
passed with Python 3.14, Rust 1.96.1, Go 1.26.5, TypeScript (Node 24.18.0), and the Thunder engine taking turns
(48 runs for the requests, about 36 seconds in all). `--quick` uses the Thunder engine and TypeScript only.

## When the rule is wrong

The demo also changes one comparison in a copy of the rule:

```diff
- Give requested is more than 0 and requested is at most available
+ Give requested is more than 0 and requested is less than available
```

and runs the tests. What follows is what Thunder printed (shortened); the demo checks it, and writes none of it itself:

```
FAIL  C comes before D (reservation.thunder, line 84)
      reservation.thunder, line 92: Expect try reserve with "E" and 2 to be "accepted; left 0", but it was declined; left 2.  [TC505]
...
FAIL  Promise "a request that fits is allowed"  (can reserve, reservation.thunder, line 32)
      Broken in Test "C comes before D" (reservation.thunder, line 84): when requested is 2 and available is 2, can reserve gives no.
      It promises: when requested is more than 0 and requested is at most available, the answer is true
```

Two units were left, E asked for two, and the changed rule declined it: the test says what was expected and what came
instead, and the promise says which input broke it and what the rule promised there. `thunder prove --solver z3` finds
the same break without any test (`Broken when requested is 1 and available is 1: it gives no.`).

## What this does not show

- **Concurrency.** A run answers its requests one at a time, and Thunder has no two writers on the same files at once.
  "C and D at the same time" is tested as the two orders they can arrive in, each on its own. Two processes running at
  the same time on the same `data/` folder were not tried, and nothing here says what would happen; the service is not
  claimed to be linearizable.
- **A crash in the middle of saving.** A run that stops with a problem saves nothing. Each file is written when the run
  ends; a crash after one of the three files is written and before the next was not tested.
- **The printed line is not the answer.** A run prints each reply as it goes. If the run then stops, nothing was saved,
  and the request is answered as new next time (the demo shows this). The answer is the reply in `data/requests.json`.
- **Stale reads** do not arise in one process that reads at start and saves at the end, and were not tested across
  processes.
- **Speed** was not measured.
