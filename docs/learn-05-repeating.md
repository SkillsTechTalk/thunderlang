# 5. Repeating

**What you will learn:** how to run the same lines many times: once for each item, a set number of times, or while
something is true.

**You need:** [3. Asking questions](learn-03-questions.md) and [4. Lists](learn-04-lists.md).

## The big picture

Computers are good at doing the same thing many times without getting bored. A **loop** is a block of lines that
runs again and again. Picture a conveyor belt: each item rolls past the same worker, who does the same job to it.

```
 [70, 95, 82]  ──▶  ┌─────────────────────┐
                    │ For each score:     │   runs 3 times:
                    │   say score         │   score is 70, then 95, then 82
                    └─────────────────────┘
```

Thunder has three kinds of loop. Pick by what you know before the loop starts:

| You know… | Write |
| --- | --- |
| the items to go through | `For each x in list:` |
| the numbers to count through | `For each n from 1 to 10:` |
| how many times | `Repeat 3 times:` |
| only when to stop | `While question:` |

## For each item

```thunder
Set scores to [70, 95, 82]
Set total to 0
For each score in scores:
  say "Adding {score}"
  total becomes total + score
say "Total: {total}"
```

Run it:

```output
$ thunder run main.thunder
Adding 70
Adding 95
Adding 82
Total: 247
```

`score` is a new name that holds one item at a time. The indented lines run once per item. `say "Total…"` is back at
the left edge, so it runs once, after the loop.

Watch how `total` changes. Following values step by step like this is called **tracing**, and it is the best way to
understand any loop:

```
 step   score   total before   total after
  1      70          0             70
  2      95         70            165
  3      82        165            247
```

`For each` also goes through the letters of text: `For each letter in "hey":`.

## Count through numbers

```thunder
For each n from 1 to 3:
  say n * 10
For each n from 10 down to 1 by 3:
  say n
```

Run it:

```output
$ thunder run main.thunder
10
20
30
10
7
4
1
```

Both ends are included: `from 1 to 3` is 1, 2, and 3. `down to` counts backward and `by 3` takes steps of 3.

To count from 0 and stop before a number, say `below`:

```thunder
For each i below 3:
  say i
```

Run it:

```output
$ thunder run main.thunder
0
1
2
```

`below 3` is 0, 1, and 2: three numbers, and 3 itself is left out. It is the same as `from 0 to 2`.

## A set number of times

```thunder
Repeat 3 times:
  say "hip"
say "hooray!"
```

Run it:

```output
$ thunder run main.thunder
hip
hip
hip
hooray!
```

## While something is true

`While` asks its question before each round. When the answer is no, the loop ends:

```thunder
Set amount to 1
Set days to 0
While amount is below 100:
  amount becomes amount * 2
  Increase days by 1
say "{days} days to reach {amount}"
```

Run it:

```output
$ thunder run main.thunder
7 days to reach 128
```

`Repeat until question:` is the opposite: it repeats until the answer becomes yes. `Repeat while` is a longer way to
write `While`.

## Leave early or skip one

```thunder
For each x in [4, 9, 2, 7]:
  Skip to the next one when x is 9
  Leave the loop when x is 7
  say x
```

Run it:

```output
$ thunder run main.thunder
4
2
```

`Skip to the next one` jumps to the next item. `Leave the loop` stops the loop completely. A line ending in
`when question` only runs when the answer is yes, so each of these fits on one line.

## A queue: first in, first out

A loop often works through things that are waiting. Picture the line at a shop: people join at the back and are
served from the front. A **queue** is a row of items made for that. It is quick at both ends, however long it is.

```thunder
Set waiting to an empty queue
Add "Ann" to waiting
Add "Bo" to waiting
Add "Cy" to waiting
say waiting
While waiting is not empty:
  say "Serving {the first taken from waiting}"
say count of waiting
```

Run it:

```output
$ thunder run main.thunder
[Ann, Bo, Cy]
Serving Ann
Serving Bo
Serving Cy
0
```

`Add` puts an item at the back. `the first taken from waiting` gives the item at the front and takes it out of the
queue, so the queue gets shorter each round and the `While` ends.

A queue also works from its other end. `a queue of` makes one from a list:

```thunder
Set waiting to a queue of ["Ann", "Bo"]
Add "Cy" to the front of waiting
say waiting
say the last taken from waiting
say waiting
```

Run it:

```output
$ thunder run main.thunder
[Cy, Ann, Bo]
Bo
[Cy, Ann]
```

A list can do the same job, but taking the first item of a list moves every other item one place forward. A queue
takes its first item without moving the rest. You can read a queue like a list (`count of`, `first of`,
`For each`), and it changes only at its two ends.

## Take the smallest next: heap order

Sometimes the next thing to handle is not the oldest but the most urgent. Picture a to-do pile where each job has a
number, and the job with the smallest number always goes next. Keeping a list **in heap order** does that: the
smallest item is always first, and Thunder moves only a few items to keep it so.

```thunder
Set jobs to an empty list
Add 5 to jobs in heap order
Add 2 to jobs in heap order
Add 9 to jobs in heap order
Add 1 to jobs in heap order
While jobs is not empty:
  say the smallest taken from jobs in heap order
```

Run it:

```output
$ thunder run main.thunder
1
2
5
9
```

The numbers went in as 5, 2, 9, 1 and came out smallest first. Say `in heap order` every time you add to the list or
take from it. A plain `Add 3 to jobs` puts 3 at the end and breaks the order.

## Predict first

```thunder
Set n to 10
While n is above 3:
  n becomes n - 4
say n
```

<details><summary>Answer</summary>

```output
$ thunder run main.thunder
2
```

Trace it: `10` is above 3, so `n` becomes 6. `6` is above 3, so `n` becomes 2. `2` is not above 3, so the loop ends.
The loop does not stop at exactly 3: it stops the first time the question is asked and the answer is no.

</details>

## A common mistake

A `While` loop whose question never becomes no runs forever:

```thunder
Set n to 1
While n is above 0:
  n becomes n + 1
```

`n` only grows, so it is always above 0. Nothing is printed and the program never ends; press Ctrl+C to stop it.
Before you write a `While`, ask: "what line inside the loop moves it toward the end?"

## Exercise

Say the numbers from 1 to 20 that are divisible by 7. (`x mod 7` is the remainder after dividing by 7, so
`x mod 7 is 0` asks whether 7 divides it.)

<details><summary>One answer</summary>

```thunder
For each x from 1 to 20:
  say x when x mod 7 is 0
```

```output
$ thunder run main.thunder
7
14
```

</details>

## What you know now

- `For each x in list:` runs once per item; `For each n from 1 to 10:` counts, both ends included.
- `For each i below 3:` counts 0, 1, 2 and stops before 3.
- `Repeat 3 times:` repeats a set number of times; `While question:` repeats while the answer is yes.
- `Skip to the next one` and `Leave the loop` change the flow; both can end with `when …`.
- A queue is quick at both ends: `Add x to q` joins the back, and `the first taken from q` serves the front.
- A list kept `in heap order` always gives its smallest item next.
- Tracing, writing down each value step by step, is how to understand a loop.

**Next:** [6. Your own steps](learn-06-functions.md): give a name to a few lines and use them again.
