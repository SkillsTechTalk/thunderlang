# 1. Your first program

**What you will learn:** what a program is, how to write one line of Thunder, and how to run it.

**You need:** nothing. This is the first chapter.

## The big picture

A program is a list of steps that a computer follows, one after another, from the top down. Picture a recipe card:
each line is one thing to do, and the cook does them in order. Thunder is a programming language that writes those
steps in plain English sentences, so you can read a program out loud and it still makes sense.

```
 your program               the computer
┌──────────────────┐
│ say "Hello"      │ ──▶  1. shows Hello
│ say "Goodbye"    │ ──▶  2. then shows Goodbye
└──────────────────┘
```

## Get Thunder

You need [Node.js](https://nodejs.org) version 18 or newer. Then, in a terminal (the window where you type commands):

```sh
npm install -g @skillstech/thunderlang
thunder doctor
```

`thunder doctor` checks that everything is ready and tells you what to fix if something is missing.

## One line

Make a file called `main.thunder` with one line in it:

```thunder
say "Hello, world!"
```

Run it:

```output
$ thunder run main.thunder
Hello, world!
```

The line that starts with `$` is the command you type in the terminal to run it; the lines after it are what
the program prints. Thunder reads the file, checks it, and then follows the steps.

`say` is an **action**: a word that tells the computer to do something. `say` shows a value. The words between the
double quotes, `"Hello, world!"`, are **text**: Thunder shows them exactly as written, without the quotes.

## Several lines

Lines run from the top down, each one once:

```thunder
say "Ready"
say "Set"
say "Go!"
```

Run it:

```output
$ thunder run main.thunder
Ready
Set
Go!
```

## Numbers and arithmetic

A value without quotes can be a number. `say` works out the answer before it shows it:

```thunder
say 2 + 3
say 10 - 4
say 6 * 7
say 7 / 2
say 2 + 3 * 4
```

Run it:

```output
$ thunder run main.thunder
5
6
42
3.5
14
```

`*` means times and `/` means divided by. As in school arithmetic, `*` and `/` happen before `+` and `-`, so
`2 + 3 * 4` is `2 + 12`, which is `14`. Write `(2 + 3) * 4` to add first.

Thunder's numbers are exact. `0.1 + 0.2` is `0.3`, not the `0.30000000000000004` that many languages print.

```thunder
say 0.1 + 0.2
say $1.50 + $2
say 15% of 200
```

Run it:

```output
$ thunder run main.thunder
0.3
$3.50
30
```

Money (`$1.50`) and percents (`15%`) are values of their own, so a price stays a price.

## Notes for people: comments

A line that starts with `#` is a **comment**. Thunder skips it. Comments are notes for the people who read the program.

```thunder
# This program greets the reader.
say "Hi!"   # a comment can also end a line
```

Run it:

```output
$ thunder run main.thunder
Hi!
```

## Predict first

Before you run this, write down what you think it prints:

```thunder
say "2 + 2"
say 2 + 2
```

<details><summary>Answer</summary>

```output
$ thunder run main.thunder
2 + 2
4
```

The first line is text, because it is in quotes. Text is shown as it is written. The second line is arithmetic, so
Thunder works it out first.

</details>

## A common mistake

Forgetting the closing quote:

```thunder
say "Hello
```

Thunder stops before running anything and says which line is wrong:

```output
$ thunder run main.thunder
main.thunder, line 1: This text is missing its closing quote (").  [TC106]
```

Every problem names its line and has a code (here `TC106`), so you can look it up. Chapter 12 explains how to read
these messages.

## Exercise

Write a program that prints your name on one line and the number of minutes in a day on the next. Let Thunder do the
arithmetic: there are 24 hours in a day and 60 minutes in an hour.

<details><summary>One answer</summary>

```thunder
say "Ada"
say 24 * 60
```

```output
$ thunder run main.thunder
Ada
1440
```

</details>

## What you know now

- A program is steps that run from the top down.
- `say` shows a value. Text is in double quotes; numbers, money, and percents are not.
- Arithmetic is exact, and `*` and `/` happen before `+` and `-`.
- `#` starts a comment.

**Next:** [2. Names and values](learn-02-names.md): keep a value under a name and change it.
