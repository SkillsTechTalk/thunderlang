# Expense Journal

A small offline expense journal, written in Thunder™. It keeps its expenses in `data/expenses.json` between runs,
filters them by category, and totals them to the cent. It uses only syntax that has shipped, and the same file can be
written by one language and read by another.

```
thunder run examples/expense-journal                      # Python, the default
thunder run examples/expense-journal --target rust        # compiled Rust: standard library only, builds offline
thunder run examples/expense-journal --target go          # or --target typescript, or --engine thunder
thunder test examples/expense-journal                     # the tests start with an empty journal and never save
```

## What it does

| Run | Does | Says |
|---|---|---|
| The first | adds three expenses, then a lunch, and notes how the first one was paid | `4 expenses, 3 for food` |
| Each later one | reads the file, adds one more lunch, a day later | `5 expenses, 4 for food`, and so on |

Each run then says the food total, the total of everything, the latest expense, and the first one's note:

```
4 expenses, 3 for food
Food: $78.32
All: $119.57
Latest: Lunch 1 on 2026-12-04
First note: paid in cash
```

An expense has a description, an amount, a date, a category, and an optional note (`Note is optional text`). A
negative amount is refused by the record's own rule, also when it is read from the file. Money is exact: the
tests check that `$0.10 + $0.20` is `$0.30`.

## The file

`data/expenses.json` is plain JSON, one object per expense. Money is exact text, dates are `YYYY-MM-DD`, and a
note that was never written is `null`:

```json
[
  {
    "description": "Café au lait",
    "amount": "3.80",
    "spent_on": "2026-12-01",
    "category": "food",
    "note": "paid in cash"
  },
  {
    "description": "東京 train pass",
    "amount": "41.25",
    "spent_on": "2026-12-02",
    "category": "travel",
    "note": null
  }
]
```

- **Saved only when a run finishes well.** A run that stops with a problem leaves the file exactly as it was.
- **A damaged file is reported, not changed:** `journal.thunder, line 11: data/expenses.json, item 1, "amount"
  should be money, but the file has "lots".  [TC509]`. Nothing runs.
- **Fields you add by hand are kept.** A field the record does not have (`"receipt": "R-17"`) stays in the file,
  after the record's own fields.
- **Older files still read.** Money written with commas by Thunder 2.0.0 (`"1,250.00"`) is read, and written back as
  the amount (`"1250.00"`).

## Where it runs

Measured on 2026-12-25 with this program. "In memory" is the same program with an ordinary list in place of the
stored one.

| | Stored list (`data/expenses.json`) | In memory | HTTP |
|---|---|---|---|
| Thunder engine | runs | runs | runs |
| Python | runs | runs | runs |
| TypeScript | runs | runs | runs |
| Go | runs | runs | refused (TC411) |
| Rust | runs | runs | refused (TC411) |
| C# | refused (TC410) | runs | refused (TC411) |
| Java | refused (TC410) | runs | refused (TC411) |

Every "runs" gives the same output, and the five that keep the file write the same bytes. A refusal happens before
anything is built or saved. `compiler/test/core-store-everywhere.test.mjs` checks all of this, with each target
writing the file, another reading and changing it, and the first opening it again.

## What building it showed

- Stored lists did not run on compiled Rust. They do now, in the same file format, with no crates.
- A function named `total of` is refused (TC202, "of" belongs to Thunder). `the sum of (amount from food)` says it
  directly, so the program has no total function.
- A Core program has no command-line inputs, so each run adds its own lunch. A journal you type into would need
  them, or a screen, or an endpoint (and endpoints don't run on Go or Rust yet).
