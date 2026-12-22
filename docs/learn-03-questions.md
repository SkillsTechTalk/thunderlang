# 3. Asking questions

**What you will learn:** how a program chooses what to do, using `When`, `Otherwise`, and comparisons.

**You need:** [2. Names and values](learn-02-names.md).

## The big picture

So far every line ran. Real programs choose: free shipping *when* the order is big enough, a warning *when* the
password is too short. Picture a fork in a road with a sign. The program reads the sign (a question with a yes or no
answer) and takes one road.

```
                 temperature is above 25?
                ┌──────── yes ────────▶  say "Wear a T-shirt"
   ─────────────┤
                └──────── no ─────────▶  say "Bring a jacket"
```

## `When` and `Otherwise`

```thunder
Set temperature to 30
When temperature is above 25:
  say "Wear a T-shirt"
Otherwise:
  say "Bring a jacket"
```

Run it:

```output
$ thunder run main.thunder
Wear a T-shirt
```

Three things to notice:

- The question line ends with `:`. The colon says "the lines that belong to this come next".
- The lines that belong to it are **indented**: moved right by two spaces. Indenting is how Thunder knows where the
  choice ends. A line back at the left edge runs whatever the answer was.
- `Otherwise:` is the road taken when the answer is no. It is optional.

`If` works too, as a synonym for `When`.

## Questions you can ask

A question is a comparison that is either yes or no:

| Write | Asks |
| --- | --- |
| `x is 5` | is it equal? |
| `x is not 5` | is it different? |
| `x is above 5` · `x is below 5` | more than · less than |
| `x is at least 5` · `x is at most 5` | 5 or more · 5 or less |
| `x is between 1 and 10` | 1 to 10, both ends included |

`is above` also has a longer spelling, `is more than`, and `is below` can be written `is less than`. They mean the
same.

`say` shows the answer to a question as `yes` or `no`:

```thunder
Set age to 17
say age is at least 18
say age is between 13 and 19
say age is not 17
```

Run it:

```output
$ thunder run main.thunder
no
yes
no
```

## More than two roads: `Otherwise when`

```thunder
Set score to 84
When score is at least 90:
  say "A"
Otherwise when score is at least 80:
  say "B"
Otherwise when score is at least 70:
  say "C"
Otherwise:
  say "Keep practicing"
```

Run it:

```output
$ thunder run main.thunder
B
```

Thunder asks the questions in order, from the top, and takes the **first** road whose answer is yes. `84` is not at
least `90`, but it is at least `80`, so it says `B` and skips the rest, even though `84` is also at least `70`.

## Combine questions: `and`, `or`, `not`

```thunder
Set age to 20
Set has ticket to yes
When age is at least 18 and has ticket:
  say "Come in"
When age is below 18 or not has ticket:
  say "Sorry"
```

Run it:

```output
$ thunder run main.thunder
Come in
```

`and` needs both answers to be yes. `or` needs at least one. `not` turns yes into no and no into yes. `yes` and `no`
are values like numbers are, so a name such as `has ticket` can hold one.

## Predict first

What does this print, and why?

```thunder
Set n to 0
When n is above 0:
  say "positive"
Otherwise when n is below 0:
  say "negative"
say "done"
```

<details><summary>Answer</summary>

```output
$ thunder run main.thunder
done
```

Both questions are no, and there is no `Otherwise:`, so neither road runs. `say "done"` is back at the left edge, so
it always runs.

</details>

## A common mistake

Forgetting to indent the lines that belong to the question:

```thunder
Set n to 5
When n is above 3:
say "big"
```

```output
$ thunder run main.thunder
main.thunder, line 2: "When n is above 3:" ends with ":", so the lines under it should be indented.
  Indent the lines that belong to it by two spaces.  [TC103]
```

## Exercise

A cinema charges $8 for children under 12, $6 for people 65 or older, and $12 for everyone else. Write a program that
sets `age` and says the price. Try it with the ages 7, 12, 40, and 65.

<details><summary>One answer</summary>

```thunder
Set age to 65
When age is below 12:
  say "$8"
Otherwise when age is at least 65:
  say "$6"
Otherwise:
  say "$12"
```

```output
$ thunder run main.thunder
$6
```

Check the edges: 12 is not below 12, so a 12-year-old pays $12. 65 is at least 65, so a 65-year-old pays $6.
Edges are where mistakes hide, so test them on purpose.

</details>

## What you know now

- `When question:` runs the indented lines only when the answer is yes; `Otherwise:` runs when it is no.
- `Otherwise when` adds more roads; the first yes wins.
- Questions compare with `is`, `is not`, `is above`, `is below`, `is at least`, `is at most`, and `is between`.
- `and`, `or`, and `not` combine questions.

**Next:** [4. Lists](learn-04-lists.md): keep many values under one name.
