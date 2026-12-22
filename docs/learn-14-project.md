# 14. A small project: a grade report

**What you will learn:** how to build a whole program from a goal, one tested step at a time, using everything in
this tutorial.

**You need:** chapters 1 to 12.

## The goal

A teacher has each student's scores. They want a report: each student's average and letter grade, students with no
scores yet called out, and how many students got each grade.

```
 students and scores ──▶  average  ──▶  grade  ──▶  report line
                                                └─▶  count per grade
```

Big programs are built the same way as small ones: split the goal into steps, write and test each step, then join
them. Here are the steps:

1. Describe a student (a record).
2. Work out an average (a function, which must handle "no scores").
3. Turn an average into a grade (a function).
4. Go through the class, say each line, and count the grades (a loop and a map).

## Step 1: describe a student

```thunder
A Student has:
  Name is text
  Scores is list of whole number

Set ann to a Student with name "Ann" and scores [92, 88, 95]
say ann
```

Run it:

```output
$ thunder run main.thunder
Student(name: Ann, scores: [92, 88, 95])
```

`list of whole number` is the kind of a list whose items are whole numbers.

## Step 2: the average, tested

An average divides by the count, and a student with no scores has a count of 0. Chapter 12 showed what dividing by
zero does. There is no average yet, so the honest answer is `nothing` (chapter 7):

```thunder test
To average with xs:
  Give nothing when xs is empty
  Give (sum of xs) / (count of xs)

Test "averages":
  Expect average with [80, 90] to be 85
  Expect average with [7] to be 7
  Expect average with [] to be nothing
```

Run it:

```output
$ thunder test main.thunder
PASS  averages (main.thunder, line 5)
1 test: 1 passed, 0 failed
```

## Step 3: the grade, tested at its edges

```thunder test
To grade with score:
  Give "A" when score is at least 90
  Give "B" when score is at least 80
  Give "C" when score is at least 70
  Give "F" otherwise

Test "grade edges":
  Expect grade with 90 to be "A"
  Expect grade with 89.9 to be "B"
  Expect grade with 80 to be "B"
  Expect grade with 70 to be "C"
  Expect grade with 69.9 to be "F"
```

Run it:

```output
$ thunder test main.thunder
PASS  grade edges (main.thunder, line 7)
1 test: 1 passed, 0 failed
```

Averages can have decimals, so the edges are tested with `89.9` and `69.9`, not only whole numbers.

## Step 4: join the steps

```thunder
A Student has:
  Name is text
  Scores is list of whole number

To average with xs:
  Give nothing when xs is empty
  Give (sum of xs) / (count of xs)

To grade with score:
  Give "A" when score is at least 90
  Give "B" when score is at least 80
  Give "C" when score is at least 70
  Give "F" otherwise

Set class to an empty list
Add a Student with name "Ann" and scores [92, 88, 95] to class
Add a Student with name "Bo" and scores [71, 64, 80] to class
Add a Student with name "Cy" and scores [] to class

Set counts to an empty map
For each student in class:
  Set mean to average with student's scores
  When mean exists:
    Set letter to grade with mean
    say "{student's name}: {round mean to 1 places} ({letter})"
    Set counts at letter to (counts at letter otherwise 0) + 1
  Otherwise:
    say "{student's name}: no scores yet"
say counts
```

Run it:

```output
$ thunder run main.thunder
Ann: 91.7 (A)
Bo: 71.7 (C)
Cy: no scores yet
{A: 1, C: 1}
```

Trace Ann: her scores add to 275, and 275 / 3 is 91.666…, which `round mean to 1 places` shows as 91.7. The grade uses
the exact average, not the rounded one: rounding is only for showing. 91.666… is at least 90, so `A`.

Notice how each chapter's idea has a job here: a record for a student, `nothing` for "no average yet" and `exists` to
ask about it, functions with tests for the two rules, a loop over a list, and a map for counting.

## Make it yours

Change the program one step at a time, and add a test before each change:

1. Add a student with a perfect score of 100 and check the counts.
2. Say the name of the student with the highest average. (Keep the best average seen so far in a name, as `biggest` in
   chapter 13 did, and skip students with no average.)
3. Add a `B` student, and print the counts in the order A, B, C, F, with 0 for a grade nobody got.

## Mastery checklist

You have finished the tutorial. Check yourself honestly: can you do each of these **without looking back**?

| Level | I can… |
| --- | --- |
| Foundation | say what a name, a list, a map, a record, and `nothing` are, each in one sentence |
| Understanding | trace a loop on paper and predict exactly what it prints |
| Application | choose between a list and a map, and between `For each`, `Repeat`, and `While`, and say why |
| Implementation | write a function with `Give … when` lines and a test at every edge |
| Analysis | read a Thunder message, find the cause (even when it is on an earlier line), and fix it |
| Mastery | build a new small program from a goal, like the grade report, without being shown the steps |

If a row is hard, go back to its chapter and redo the exercise without looking at the answer. Reading an explanation
is not the same as being able to do it; the exercises are where understanding is built.

## Where to go next

- [Thunder Core reference](core.md): every statement, value, and message, with examples.
- `thunder new my-program`: start a project with a `tests/` folder, then `thunder test` runs every test in it.
- Chapter 13's `thunder read --as-core`: read code you already have, in Thunder.
