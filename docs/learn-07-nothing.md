# 7. Nothing

**What you will learn:** what `nothing` is, why programs need it, and how to check for it with `exists`.

**You need:** [5. Repeating](learn-05-repeating.md) and [6. Your own steps](learn-06-functions.md).

## The big picture

Sometimes the honest answer is "there isn't one". Search a list for an even number when it has none: the answer is
not 0 (0 is a number, and it is even) and not an empty list. It is **nothing**: no value at all.

Picture a box that is labelled but empty. The label `missing` is there; the box holds no value.

```
found    ┌────┐          missing  ┌────┐
         │ 8  │                   │    │  nothing
         └────┘                   └────┘
```

Other languages call this `None`, `null`, or `nil`. Thunder calls it `nothing`.

## Give back nothing

```thunder
To first even with xs:
  For each x in xs:
    Give x when x mod 2 is 0
  Give nothing

say first even with [3, 8, 5]
say first even with [1, 3]
```

Run it:

```output
$ thunder run main.thunder
8
nothing
```

In the first call, `8` is even, so `Give x` ends the function with 8. In the second call the loop finds no even
number, the loop ends, and the last line gives `nothing`.

## Ask before you use it: `exists`

`x exists` asks "is there a value here?". It is the same question as `x is not nothing`. The opposite is
`x is nothing`.

```thunder
To first even with xs:
  For each x in xs:
    Give x when x mod 2 is 0
  Give nothing

Set found to first even with [1, 3]
say found exists
say found is nothing
When found exists:
  say "The first even number is {found}"
Otherwise:
  say "There is no even number"
```

Run it:

```output
$ thunder run main.thunder
no
yes
There is no even number
```

## Why ask? Because nothing can't do arithmetic

`nothing + 1` has no sensible answer. When Thunder can tell before running, it refuses the line:

```thunder
Set found to nothing
say found + 1
```

```output
$ thunder run main.thunder
main.thunder, line 2: I can't add nothing and a whole number.  [TC305]
```

When the value comes from somewhere Thunder can't see in advance, such as a function that sometimes gives nothing, the
program stops at that line while running, instead of making up an answer:

```thunder
To first even with xs:
  For each x in xs:
    Give x when x mod 2 is 0
  Give nothing

say (first even with [1, 3]) + 1
```

```output
$ thunder run main.thunder
main.thunder, line 6: A value was nothing where a value was needed.  [TC502]
```

The fix is always the same: ask with `exists` (or `is nothing`) first, and decide what to do in each case.

## Predict first

```thunder
Set scores to [0]
Set top to first of scores
say top exists
```

<details><summary>Answer</summary>

```output
$ thunder run main.thunder
yes
```

`0` is a value: a number that happens to be zero. `exists` asks only whether there is a value, not whether it is
large. Keeping "zero", "empty", and "nothing" apart is the point of this chapter.

</details>

## A common mistake

Treating 0, an empty list, and nothing as the same thing. They answer different questions:

| Value | `exists` | `is empty` | `is 0` |
| --- | --- | --- | --- |
| `0` | yes | refused: only a list, a map, or text can be empty | yes |
| `[]` | yes | yes | refused: a list is not a number |
| `nothing` | no | refused | no |

"Refused" means Thunder reports the line before the program runs. Some languages quietly treat all three as "false";
Thunder keeps them apart, so you always say which one you mean.

## Exercise

Write `To find with xs and wanted:` that gives the position (from 1) of `wanted` in `xs`, or `nothing` when it is
not there. Then say `"not found"` when the answer does not exist.

<details><summary>One answer</summary>

```thunder
To find with xs and wanted:
  For each i from 1 to count of xs:
    Give i when xs at i is wanted
  Give nothing

Set spot to find with [4, 7, 9] and 7
say spot
Set gone to find with [4, 7, 9] and 5
When gone exists:
  say gone
Otherwise:
  say "not found"
```

```output
$ thunder run main.thunder
2
not found
```

</details>

## What you know now

- `nothing` means "no value". It is different from 0 and from an empty list.
- `x exists` asks whether there is a value; `x is nothing` asks the opposite.
- Arithmetic on nothing stops the program, so ask first.

**Next:** [8. Records](learn-08-records.md): group a few values that belong together.
