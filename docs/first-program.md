# Your first Thunder program

Start with the [six free lessons](/learn/start). They run in your browser; no installation or account is needed.
For an app you can read, change, test, and review, open the [supply planner workshop](/playground).

## Read the line before changing it

```thunder
Keep boxes at 3
Keep per box at 4
Say boxes * per box
```

`Keep` gives a fixed value a name. `Say` displays an answer. Here, three boxes with four items each gives **12**.
Change `3` to `5`: predict the answer, then run it. The result is **20**.

## Colors explain the job of a word

The editor and the tutorial share a legend:

- Purple: actions and connecting keywords, such as `Say`, `Keep`, and `at`.
- Blue: names, including values, reusable rules, and IDs.
- Peach: values: numbers, and `yes` or `no`.
- Yellow: calculations: `+`, `-`, `*`, and `/`.
- Lime: quoted text.
- Pink: decisions: comparisons such as `<` and `less than`, and the condition words `and`, `or`, and `not`.
- Cyan: kinds of values, such as `whole number`.
- Gray: notes for people, starting with `#`.

Color does not mean the code is correct. Read the result and its explanation, and use tests to check examples.

## Errors tell you where to look

`Say Ready` asks for a value named `Ready`. If you want to display that word, write `Say "Ready"`.
The tutorial shows the line, the compiler’s diagnosis, and a recovery hint. Your code stays in the editor.
Compiler codes remain available under **Compiler details**.

A program can also run successfully but give the wrong answer. That is why the lessons check the task’s expected
behavior, and why the workshop includes tests and boundary cases. Passing those cases is evidence for those cases.

## Use a compact design recipe

Before writing a rule, state its purpose, name its inputs and answer, and work out an example. Write the rule and
check the example. For larger rules, sketch the structure before filling in the details. Read an existing rule
in the same order. This approach is inspired by the design recipe in [How to Design Programs](https://htdp.org/2024-11-6/Book/part_one.html).

## Keep going

- [All learning paths](/learn): writing code, reading software, and decision rules.
- [Small programs](/playground/programs): edit code and inspect output, tests, and steps.
- [Working app](/playground): connect code to a screen and compare a change before keeping it.
- [Program reference](/docs/core): the larger language and its target-specific features.
- [Install the compiler](/install): run your own project on your computer.

The tutorial runs a limited beginner vocabulary. Larger programs belong in the app workshop or program playground.
Browser drafts are local to that browser; export or copy work you want to keep.
