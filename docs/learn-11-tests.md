# 11. Tests

**What you will learn:** how to write down what a function should give, and let Thunder check it every time you
change the program.

**You need:** [6. Your own steps](learn-06-functions.md).

## The big picture

You check a function by calling it and reading the answer. That works once. After the next change, you would have to
check everything again by hand, and people forget. A **test** writes the check down so the computer repeats it.
Picture the questions at the back of a textbook chapter, with the answers on the next page: anyone can check the work,
any time, in seconds.

```
  To grade with score: …                 Test "grades at the edges":
  (the function)                           Expect grade with 90 to be "A"
          ▲                                Expect grade with 89 to be "B"
          │      thunder test                        │
          └────────── calls it, compares ◀───────────┘
                            │
                            ▼
                PASS or FAIL, with the line
```

## Write a test

A `Test` block has a name in quotes, and `Expect … to be …` lines inside:

```thunder test
To grade with score:
  Give "A" when score is at least 90
  Give "B" when score is at least 80
  Give "F" otherwise

Test "grades at the edges":
  Expect grade with 90 to be "A"
  Expect grade with 89 to be "B"
  Expect grade with 80 to be "B"
  Expect grade with 79 to be "F"
```

`thunder test` runs the tests:

```output
$ thunder test main.thunder
PASS  grades at the edges (main.thunder, line 6)
1 test: 1 passed, 0 failed
```

`thunder run` skips `Test` blocks, and `thunder test` runs only them, so tests can sit in the same file as the
program.

## Choose good examples

The examples that catch mistakes are at the **edges**: the values where the answer changes. For `grade`, the answer
changes between 89 and 90, and between 79 and 80, so test both sides of each. A test of 95 and 40 alone would pass
even if `at least 90` were wrongly written `above 90`.

```
score:   …  79 │ 80  …  89 │ 90  …
answer:      F │ B       B │ A
                ▲           ▲
          test both sides of each edge
```

## When a test fails

A failing test says which line, what was expected, and what came out. Suppose the last line expected `"C"` by mistake:

```thunder test
To grade with score:
  Give "A" when score is at least 90
  Give "B" when score is at least 80
  Give "F" otherwise

Test "grades at the edges":
  Expect grade with 90 to be "A"
  Expect grade with 79 to be "C"
```

Run it:

```output
$ thunder test main.thunder
FAIL  grades at the edges (main.thunder, line 6)
      main.thunder, line 8: Expect grade with 79 to be "C", but it was F.  [TC505]
1 test: 0 passed, 1 failed
```

A failure means the function and the test disagree. Either one can be wrong: read both before changing anything.

## Test that it refuses

A function that stops on bad input should be tested for that too, with `to fail with`:

```thunder test
To withdraw with balance and amount:
  Stop with "not enough money" when amount is above balance
  Give balance - amount

Test "withdrawing":
  Expect withdraw with 10 and 4 to be 6
  Expect withdraw with 10 and 10 to be 0
  Expect withdraw with 10 and 11 to fail with "not enough money"
```

Run it:

```output
$ thunder test main.thunder
PASS  withdrawing (main.thunder, line 5)
1 test: 1 passed, 0 failed
```

## Predict first

This `even` has a mistake. Which of the three `Expect` lines fail?

```thunder test
To even with n:
  Give n mod 2 is 1

Test "even numbers":
  Expect even with 4 to be yes
  Expect even with 7 to be no
  Expect even with 0 to be yes
```

<details><summary>Answer</summary>

```output
$ thunder test main.thunder
FAIL  even numbers (main.thunder, line 4)
      main.thunder, line 5: Expect even with 4 to be yes, but it was no.  [TC505]
1 test: 0 passed, 1 failed
```

All three would fail, but only line 5 is reported: a test stops at its first failing `Expect`. The function asks whether the remainder is 1, which is the question for odd numbers, so every
answer is the opposite of the right one. Fix `1` to `0`, run `thunder test` again, and all three pass.

</details>

## A common mistake

Testing only the easy middle values. A test passes when the code agrees with your examples, so the examples decide
how much the test proves. Test the edges, an empty list, zero, and the inputs that should be refused.

## Exercise

Write tests for `shipping` from chapter 6 ($5 up to 2, $9 up to 10, refuses above 10). Choose the edges.

<details><summary>One answer</summary>

```thunder test
To shipping with weight:
  Stop with "too heavy" when weight is above 10
  Give $5 when weight is at most 2
  Give $9

Test "shipping prices":
  Expect shipping with 2 to be $5
  Expect shipping with 2.1 to be $9
  Expect shipping with 10 to be $9
  Expect shipping with 10.1 to fail with "too heavy"
```

```output
$ thunder test main.thunder
PASS  shipping prices (main.thunder, line 6)
1 test: 1 passed, 0 failed
```

</details>

## What you know now

- A `Test "name":` block holds `Expect … to be …` and `Expect … to fail with …` lines; `thunder test` runs them.
- Good tests sit on both sides of every edge where the answer changes.
- A failing line shows what was expected and what came out; check both the test and the function.

**Next:** [12. When things go wrong](learn-12-problems.md): read Thunder's messages and find the cause.
