# Thunder IR: a program as small steps

IR is short for *intermediate representation*: the form a compiler keeps between what you write and the code it makes.
Think of a recipe. Your Thunder program says "fold in the eggs". The IR says "take an egg, crack it, add it, stir", in order.

You never need it to write Thunder. It is for checking Thunder itself: when each step does one thing, two versions of a
program can be compared.

```
To swap with left as whole number and right as whole number:
  Set left, right to right, left
  Give (left, right)
```

`thunder ir swap.thunder --as written` prints:

```
swap(left, right)
  %1 = load right  # line 2
  %2 = load left
  set left %1
  set right %2
  %3 = load left  # line 3
  %4 = load right
  %5 = list %3 %4
  give %5
```

`%1` is a numbered result. Both values are read before either name is set, which is why the swap works.

## Commands

| Command | What you get |
| --- | --- |
| `thunder ir <file>` | the steps after the compiler's own rewriting |
| `thunder ir <file> --as written` | the steps as you wrote them |
| `thunder ir <file> --json` | the same, for tools: schema `thunder-ir-v1` |
| `thunder ir <file> --check` | both versions run on the same inputs and compared, then compared with the Thunder engine |

`--runs 1000` tries more inputs. `--seed 2` tries other ones; the same seed always gives the same inputs.

Exit codes of `--check`: 0, all the same. 1, a difference. 3, something could not be compared. 2, the file is wrong.

## What `--check` tells you

```
your program ──┬─ steps as written ────▶ answer 1
               ├─ steps as rewritten ──▶ answer 2     all three must agree
               └─ Thunder engine ──────▶ answer 3
```

The steps are run by a small evaluator of its own (`core/ir-run.mjs`). It shares no code with the engine, so a mistake in
one is unlikely to be in the other. For each input it compares four things: whether the function gives an answer or stops,
the answer or the reason, what it says, and what is left in the lists, maps, and records it was given.

The inputs are edge values (0, 1, -1, empty, nothing), the numbers your function names and their neighbors, and values
made from the seed. A difference is shown with the shortest inputs found.

**This is testing.** "The same on 200 inputs" is not "the same for every input". `thunder build --simplify` is the part that
asks a solver about every input ([claims](./claims.md)). If `--check` finds a difference, the fault is in Thunder.

Where the reason for stopping is a mix of kinds (text plus a number), the words can differ between the evaluator and the
engine, so only the code is compared there.

## The rules of `thunder-ir-v1`

| | |
| --- | --- |
| **Order** | Steps run from top to bottom. The left side of `a + b` is worked out before the right, and inputs of a call from left to right. |
| **and, or, when, otherwise** | These are an `if` step: the side that is not needed is never worked out. |
| **Whole numbers** | Exact, with no largest one. |
| **Numbers and money** | Exact decimals. A division keeps 28 digits. Money is rounded to cents only where the program says so. |
| **Text** | A list of characters, not bytes. Positions start at 1. |
| **Lists, maps, records** | One value can have several names. A change through one name is seen through all of them. |
| **Map keys** | Equal values are one key: `1` and `1.0`. Entries keep the order in which they were first set. |
| **nothing** | A value like any other. Reading a part of it stops the function. |
| **Stopping** | A step that can't be done stops the function with a code (`TC503`), a reason, and its line. Steps before it have happened; their changes stay. |
| **Effects** | `say` is the only one. What was said is kept, in order. |
| **Resources** | Steps are counted. A run that takes too many is reported as not compared, never as the same. |

Every step keeps the line it came from, through each rewrite.

## What it leaves out

Dates, files, HTTP, saved lists, screens, libraries, functions held in a name, functions inside functions, sets, and sorting
in place. A function that uses one is listed as left out, with the reason and the line. It is never treated as checked.
The compiler's own rewriting has no simpler form to go back to, so for those functions the gap is reported, not hidden.
