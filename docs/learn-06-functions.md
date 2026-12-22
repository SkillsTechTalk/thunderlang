# 6. Your own steps

**What you will learn:** how to name a few lines as a new step of your own (a **function**), give it values, and get
an answer back.

**You need:** [3. Asking questions](learn-03-questions.md).

## The big picture

When you do the same job in several places, you give it a name and describe it once. Picture a kitchen machine: you
put ingredients in the top, it does its job, and something comes out the bottom. You don't need to know how it works
inside to use it, only what goes in and what comes out.

```
           width 3, height 4
                 │
                 ▼
        ┌──────────────────┐
        │ area             │
        │ Give width *     │
        │      height      │
        └──────────────────┘
                 │
                 ▼
                12
```

In Thunder, a function starts with `To`, then its name, then `with` and the names of what it receives.

## Write one and call it

```thunder
To area with width and height:
  Give width * height

say area with 3 and 4
say (area with 2 and 5) + 1
```

Run it:

```output
$ thunder run main.thunder
12
11
```

- `To area with width and height:` describes the step. `width` and `height` are its **inputs**: names that hold
  whatever values the caller gives.
- `Give` hands the answer back to whoever called it, and ends the function there.
- `area with 3 and 4` **calls** it: `width` is 3 and `height` is 4 while it runs.
- Brackets group a call inside a bigger calculation, as in arithmetic.

The description does nothing on its own. Lines inside `To` run only when the function is called.

## A step that does something

A function does not have to give an answer. This one only says something:

```thunder
To greet with name:
  say "Hello, {name}!"

greet with "Ann"
greet with "Bo"
```

Run it:

```output
$ thunder run main.thunder
Hello, Ann!
Hello, Bo!
```

## One line per case: `Give … when`

A function that picks an answer can say each case on its own line:

```thunder
To grade with score:
  Give "A" when score is at least 90
  Give "B" when score is at least 80
  Give "F" otherwise

say grade with 95
say grade with 85
say grade with 40
```

Run it:

```output
$ thunder run main.thunder
A
B
F
```

Lines are read from the top. The first `Give` whose question is yes ends the function. `Give "F" otherwise` is reached
only when no line above it gave an answer.

## Refuse bad input: `Stop with`

When a function is given something it can't work with, stop and say why:

```thunder
To withdraw with balance and amount:
  Stop with "not enough money" when amount is above balance
  Give balance - amount

say withdraw with 10 and 4
say withdraw with 10 and 40
say "never reached"
```

Run it:

```output
$ thunder run main.thunder
6
main.thunder, line 2 (reached from line 6): not enough money  [TC507]
```

The message names the line that stopped (line 2) and the line that called it (line 6), so you can see the path the
program took.

## A function that calls itself

A function may call itself on a smaller problem. This is called **recursion**. The factorial of 5 is
`5 × 4 × 3 × 2 × 1`, which is 5 times the factorial of 4:

```thunder
To factorial with n:
  Give 1 when n is at most 1
  Give n * (factorial with (n - 1))

say factorial with 5
```

Run it:

```output
$ thunder run main.thunder
120
```

```
factorial with 5  = 5 * factorial with 4
                  = 5 * 4 * factorial with 3
                  = 5 * 4 * 3 * factorial with 2
                  = 5 * 4 * 3 * 2 * factorial with 1
                  = 5 * 4 * 3 * 2 * 1                = 120
```

The first line (`Give 1 when n is at most 1`) is what makes it end: each call is one smaller, so it always reaches 1.

## Predict first

```thunder
To double with n:
  Give n * 2

say double with (double with 3)
```

<details><summary>Answer</summary>

```output
$ thunder run main.thunder
12
```

The inner call runs first: `double with 3` is 6. Then `double with 6` is 12.

</details>

## A common mistake

Giving the wrong number of values:

```thunder
To area with width and height:
  Give width * height

say area with 3
```

```output
$ thunder run main.thunder
main.thunder, line 4: "area" receives 2 values (width, height), but 1 was given.
  Separate the values with commas or "and": area with width and height. To give a yes/no made with "and", put it in parentheses.  [TC207]
```

Thunder checks every call against the `To` line before the program runs.

## Exercise

Write `To shipping with weight:` that gives $5 for a weight up to 2 (kilograms), $9 up to 10, and stops with
`"too heavy"` above 10. Call it with 1 and 7.

<details><summary>One answer</summary>

```thunder
To shipping with weight:
  Stop with "too heavy" when weight is above 10
  Give $5 when weight is at most 2
  Give $9

say shipping with 1
say shipping with 7
```

```output
$ thunder run main.thunder
$5.00
$9.00
```

</details>

## What you know now

- `To name with inputs:` describes a step; `name with values` calls it.
- `Give` hands back an answer and ends the function. `Give … when` handles one case per line.
- `Stop with "reason"` refuses input, and the message shows the line and the call that led there.
- A function can call itself on a smaller problem, as long as something makes it end.

**Next:** [7. Nothing](learn-07-nothing.md): a value that is not there.
