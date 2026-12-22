# 12. When things go wrong

**What you will learn:** the two times Thunder reports a problem, how to read a message, and a calm way to find the
cause.

**You need:** [6. Your own steps](learn-06-functions.md) and [11. Tests](learn-11-tests.md).

## The big picture

Every programmer writes programs with mistakes in them, every day. The skill is not avoiding mistakes; it is finding
them quickly. Thunder helps by reporting a problem at the earliest moment it can, and by naming the line.

There are two moments:

```
 you write ──▶  thunder checks  ──▶  the program runs  ──▶  output
                    │                      │
          problems found BEFORE   problems found WHILE
          anything runs           it runs (a "stop")
          (nothing is printed)    (output so far, then the stop)
```

A problem found before running is the cheapest kind: nothing has happened yet. Thunder checks names, fields, the
number of values in each call, and the kinds of values (you can't add text to a number) before it runs a single line.

## Read a message

Every message has the same parts:

```
main.thunder, line 2: I don't know what "total" is.     ← the file, the line, what is wrong
  Did you mean "totl"?  [TC201]                         ← a hint, and a code to look up
```

```thunder
Set totl to 5
say total
```

```output
$ thunder run main.thunder
main.thunder, line 2: I don't know what "total" is.
  Did you mean "totl"?  [TC201]
```

Here the typo is on line 1, but the message is on line 2, where the misspelled name was first *used*. The line in the
message is where Thunder noticed; the cause can be earlier. The hint points at it.

## Problems found before running

Mixing kinds of values:

```thunder
say "5" + 1
```

```output
$ thunder run main.thunder
main.thunder, line 1: Text can't be used to add with other kinds of values.
  To put a value into text, write it in braces: "Total: {total}".  [TC305]
```

`"5"` is text, not a number, because of the quotes. To turn text into a number, say so: `"5" as whole number`.

## Stops while running

Some problems depend on the values, so they can only be found while the program runs. Thunder stops at that line,
says why, and names the lines that led there:

```thunder
To average with xs:
  Give (sum of xs) / (count of xs)

say average with [2, 4]
say average with []
```

```output
$ thunder run main.thunder
3
main.thunder, line 2 (reached from line 5): You divided by zero.  [TC501]
```

The first call printed 3. The second call gave an empty list, so `count of xs` was 0. The message says the division
on line 2 failed, and that line 5 called it. Read "reached from" as the path the program took.

## A calm way to find the cause

1. **Read the whole message.** The line, the words, and the hint usually say what to do.
2. **Look at the line, then above it.** The cause can be earlier, as with the typo.
3. **Ask what the values were.** Add a `say` line just before the problem to show them, or trace by hand as in
   chapter 5.
4. **Make the smallest program that shows the problem.** Remove lines until removing any more makes the problem go
   away. What is left is the cause.
5. **Write a test for it** (chapter 11), so it can't come back unnoticed.

## Predict first

Is this problem reported before running, or while running?

```thunder
Set scores to [3, 5]
say scores at 3
```

<details><summary>Answer</summary>

```output
$ thunder run main.thunder
main.thunder, line 2: There is no item 3: the list has 2 items.  [TC503]
```

While running. Here a person can see the list has 2 items, but in general a list's length comes from data the
program reads, so positions are checked when the line runs. A misspelled name or a wrong number of values in a call,
by contrast, is always found before running.

</details>

## A common mistake

Changing code at random until the message goes away. The message going away is not the same as the program being
right. Find the cause first, change one thing, and check the result, ideally with a test.

## Exercise

This program should print `Average: 4`, but it does not run. Read the message, find the cause, and fix it.

```thunder
To average with xs:
  Give (sum of xs) / (count of xs)

Set nums to [3, 4, 5]
say "Average: {average with num}"
```

```output
$ thunder run main.thunder
main.thunder, line 5: I don't know what "num" is.
  Did you mean "nums"?  [TC201]
```

<details><summary>Answer</summary>

The name is `nums`, not `num`:

```thunder
To average with xs:
  Give (sum of xs) / (count of xs)

Set nums to [3, 4, 5]
say "Average: {average with nums}"
```

```output
$ thunder run main.thunder
Average: 4
```

</details>

## What you know now

- Thunder reports problems before running (names, fields, calls, kinds) or while running (values: positions, keys,
  division by zero, nothing).
- A message gives the file, the line, what is wrong, a hint, and a code; "reached from" shows the calls that led there.
- The line where a problem is noticed is not always the line that caused it.
- Find the cause, change one thing, check, and add a test.

**Next:** [13. Thunder and other languages](learn-13-other-languages.md).
