# 10. Sharing and copying

**What you will learn:** why changing one list can change "another", and how to make a real copy when you need one.

**You need:** [2. Names and values](learn-02-names.md), [4. Lists](learn-04-lists.md), and [6. Your own steps](learn-06-functions.md).

## The big picture

In chapter 2, `Set b to a` copied a number: changing `a` later did not change `b`. Lists, maps, and records work
differently. `Set yours to mine` does **not** copy the list. It puts a second label on the same list.

Picture one whiteboard in an office. Two people can both call it "our board". When one of them writes on it, the
other sees the writing, because there is only one board.

```
Set mine to [1, 2]
Set yours to mine

mine  ──┐
        ├──▶  [1, 2]      one list, two names
yours ──┘
```

This is called **sharing**. It is not a bug: it is how a function can change a list it is given, and it saves
copying large lists. But you need to know when it happens.

## See it happen

```thunder
Set mine to [1, 2]
Set yours to mine
Add 3 to yours
say mine
say yours is the same list as mine
```

Run it:

```output
$ thunder run main.thunder
[1, 2, 3]
yes
```

Nothing was added to `mine` by name, yet it changed, because `mine` and `yours` are one list.

## A function gets the same list

When you call a function with a list, the function's input names the same list, so the function can change it:

```thunder
To pad with xs:
  Add 0 to xs

Set nums to [5]
pad with nums
say nums
```

Run it:

```output
$ thunder run main.thunder
[5, 0]
```

This is useful when changing the list is the function's job. When it isn't, it is a surprise, which is why it is
worth noticing.

## Make a real copy

`a copy of` makes a new list with the same items. Changing one no longer changes the other:

```thunder
Set mine to [1, 2]
Set yours to a copy of mine
Add 3 to yours
say mine
say yours
```

Run it:

```output
$ thunder run main.thunder
[1, 2]
[1, 2, 3]
```

```
mine  ──▶  [1, 2]
yours ──▶  [1, 2, 3]      two lists now
```

## Lists inside lists

A list can hold lists, for example the rows of a grid. Here both rows are the same list:

```thunder
Set row to [0, 0]
Set grid to [row, row]
grid at 1 at 1 becomes 7
say grid
```

Run it:

```output
$ thunder run main.thunder
[[7, 0], [7, 0]]
```

```
grid ──▶ [ ──┐ , ──┐ ]
             ▼     ▼
           row: [7, 0]      both positions name the same row
```

To make a grid whose rows are separate, make each row on its own, or use `a full copy of`, which copies everything all
the way down:

```thunder
Set row to [0, 0]
Set grid to [a copy of row, a copy of row]
grid at 1 at 1 becomes 7
say grid
```

Run it:

```output
$ thunder run main.thunder
[[7, 0], [0, 0]]
```

`a copy of grid` copies only the outer list: the rows inside it are still shared. `a full copy of grid` copies the
rows too.

To start with several empty rows that share nothing, say how many `separate lists` you want:

```thunder
Set rows to 3 separate lists
Add 1 to rows at 1
say rows
Set grid to 2 separate ([0] * 3)
grid at 1 at 1 becomes 7
say grid
```

Run it:

```output
$ thunder run main.thunder
[[1], [], []]
[[7, 0, 0], [0, 0, 0]]
```

Each row is its own list, so a change to one row leaves the others alone. `[0] * 3` is a list of three zeros, and
`2 separate ([0] * 3)` makes that list twice.

## Predict first

```thunder
Set a to [1]
Set b to a
Set c to a copy of a
Add 2 to a
say b
say c
```

<details><summary>Answer</summary>

```output
$ thunder run main.thunder
[1, 2]
[1]
```

`b` is the same list as `a`, so it sees the 2. `c` was copied before the `Add`, so it still holds only 1.

</details>

## A common mistake

Expecting `Set b to a` to copy a list. Ask yourself, each time you give a list a second name: "do I want one list or
two?" If two, write `a copy of`.

`x equals y` asks whether two lists hold the same items. `x is the same list as y` asks whether they are one list.
Two lists can hold equal items and still be two lists.

## Exercise

Write `To without first with xs:` that gives a new list without the first item, and leaves `xs` unchanged.
(`items 2 to the end of xs` is a new list from the second item to the last.)

<details><summary>One answer</summary>

```thunder
To without first with xs:
  Give items 2 to the end of xs

Set nums to [4, 5, 6]
say without first with nums
say nums
```

```output
$ thunder run main.thunder
[5, 6]
[4, 5, 6]
```

</details>

## What you know now

- A second name for a list, map, or record is the same value, not a copy. A function's input is too.
- `a copy of` makes a new outer list; `a full copy of` copies all the way down.
- `n separate lists` makes `n` new empty lists that share nothing.
- `equals` compares items; `is the same list as` asks whether two names are one list.

**Next:** [11. Tests](learn-11-tests.md): let Thunder check your functions for you.
