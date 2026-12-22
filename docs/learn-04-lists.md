# 4. Lists

**What you will learn:** how to keep many values in order under one name, read them by position, and change the list.

**You need:** [2. Names and values](learn-02-names.md).

## The big picture

A name holds one value. A **list** holds many values in order, under one name. Picture a row of numbered lockers:
the list is the whole row, and each locker holds one **item**. Thunder numbers the lockers from 1, the way people
count.

```
scores   ┌────┬────┬────┐
         │ 70 │ 95 │ 82 │
         └────┴────┴────┘
position    1    2    3
```

## Make a list and read from it

Write the items between square brackets, separated by commas:

```thunder
Set scores to [70, 95, 82]
say scores
say scores at 1
say scores at 3
say count of scores
```

Run it:

```output
$ thunder run main.thunder
[70, 95, 82]
70
82
3
```

`scores at 1` is the item at position 1, the first one. `count of scores` is how many items the list has.

## Questions about the whole list

```thunder
Set scores to [70, 95, 82]
say first of scores
say last of scores
say largest of scores
say smallest of scores
say sum of scores
say 82 is in scores
say scores contains 100
```

Run it:

```output
$ thunder run main.thunder
70
82
95
70
247
yes
no
```

## Change a list

```thunder
Set scores to [70, 95, 82]
Add 60 to scores
say scores
Remove 95 from scores
say scores
scores at 1 becomes 75
say scores
Sort scores
say scores
```

Run it:

```output
$ thunder run main.thunder
[70, 95, 82, 60]
[70, 82, 60]
[75, 82, 60]
[60, 75, 82]
```

- `Add` puts an item at the end.
- `Remove` takes out the first item equal to the value.
- `scores at 1 becomes 75` changes the item at position 1, as `becomes` changes a name.
- `Sort` puts the items in order, smallest first.

An empty list is written `an empty list` (or `[]`). You can `Add` to it.

## Trade two items: `Swap`

`Swap` makes two items change places. Picture two people trading seats: each ends up where the other was.

```thunder
Set names to ["Ann", "Bo", "Cy"]
Swap names at 1 with names at 3
say names
```

Run it:

```output
$ thunder run main.thunder
[Cy, Bo, Ann]
```

`Swap` works for two names as well: after `Swap low with high`, each name holds the value the other had.

## Pick items: `where`

`where` makes a new list with only the items that answer yes. Inside it, `it` means "the item being looked at":

```thunder
Set scores to [70, 95, 82, 60]
say scores where it is at least 80
say count of (scores where it is below 65)
```

Run it:

```output
$ thunder run main.thunder
[95, 82]
1
```

The original list does not change; `where` gives a new one.

## Count in a sorted list

When a list is already in order, smallest first, Thunder can count the items below a value without looking at every
item. Picture finding a word in a dictionary: you open it in the middle, see which half the word is in, and repeat.
Each look throws away half of what is left.

```thunder
Set scores to [60, 70, 82, 95]
say count below 80 in sorted scores
say count at most 82 in sorted scores
```

Run it:

```output
$ thunder run main.thunder
2
3
```

Two scores are below 80 (60 and 70). Three are 82 or less, because `at most` includes 82 itself.

The word `sorted` here is your promise that the list is in order. Thunder does not sort the list and does not check
it. On a list that is not in order the answer can be wrong:

```thunder
Set mixed to [95, 60, 82, 70]
say count below 90 in sorted mixed
```

Run it:

```output
$ thunder run main.thunder
4
```

Only three of those numbers are below 90. When you are not sure a list is in order, `Sort` it first, or count with
`where`: `count of (mixed where it is below 90)` looks at every item and is always right.

## Positions from 0: `at index`

Many other languages count positions from 0: the first item is at index 0. When a number already counts that way
(for example, it came from another program), write `at index`:

```thunder
Set letters to ["a", "b", "c"]
say letters at 1
say letters at index 0
```

Run it:

```output
$ thunder run main.thunder
a
a
```

Both name the first item. Use `at` with positions from 1 in your own programs, and `at index` only for numbers that
count from 0.

## Predict first

```thunder
Set xs to [5, 10, 15]
Add 20 to xs
say xs at (count of xs)
```

<details><summary>Answer</summary>

```output
$ thunder run main.thunder
20
```

After `Add`, the list has 4 items, so `count of xs` is `4`, and `xs at 4` is the last item. Because positions start at
1, the last position is always the count. (Writing `last of xs` says the same thing more plainly.)

</details>

## A common mistake

Asking for a position the list does not have:

```thunder
Set xs to [5, 10, 15]
say xs at 4
```

The program stops at that line and says why:

```output
$ thunder run main.thunder
main.thunder, line 2: There is no item 4: the list has 3 items.  [TC503]
```

Thunder never quietly gives you a made-up value. In some languages, reading past the end gives a wrong value or
crashes far away from the mistake; here it stops at the line that asked.

## Exercise

Start with `Set temperatures to [18, 25, 31, 22, 28]`. Say how many days were above 24 degrees, and the hottest
temperature.

<details><summary>One answer</summary>

```thunder
Set temperatures to [18, 25, 31, 22, 28]
say count of (temperatures where it is above 24)
say largest of temperatures
```

```output
$ thunder run main.thunder
3
31
```

</details>

## What you know now

- A list holds items in order. Positions start at 1; `at index` counts from 0.
- `count of`, `first of`, `last of`, `largest of`, `smallest of`, and `sum of` ask about the whole list.
- `Add`, `Remove`, `Sort`, `Swap`, and `xs at 2 becomes …` change it.
- `count below x in sorted xs` and `count at most x in sorted xs` count quickly in a list that is already in order.
- `where` makes a new list of the items that fit; `it` is each item.
- Asking for a missing position stops with a clear message.

**Next:** [5. Repeating](learn-05-repeating.md): do something for each item, or until something is true.
