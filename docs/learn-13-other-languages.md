# 13. Thunder and other languages

**What you will learn:** how a Thunder program runs as Python, TypeScript, Go, Java, C#, or Rust, and how Thunder
reads code written in other languages.

**You need:** [6. Your own steps](learn-06-functions.md) and [11. Tests](learn-11-tests.md). Knowing another language helps, but is
not needed.

## The big picture

Most software in the world is written in languages like Python, Java, and TypeScript. Thunder works with them in two
directions:

```
               write                                    read
 main.thunder ───────▶ Python, TypeScript,   search.py ───────▶ the same steps
                       Go, Java, C#, Rust               in Thunder
```

- **Write:** Thunder turns your program into another language. The result is ordinary code in that language, which
  runs without Thunder. This is called **compiling**, and the language it writes is the **target**.
- **Read:** Thunder turns code someone else wrote into Thunder, so you can read it in plain sentences.

## Write: one program, several languages

```thunder
To area with width and height:
  Give width * height

say area with 3 and 4
```

Run it:

```output
$ thunder run main.thunder
12
```

The same file runs in each language Thunder writes, and gives the same answer:

```sh
thunder run main.thunder --target python
thunder run main.thunder --target typescript
thunder run main.thunder --target go
thunder run main.thunder --target java
thunder run main.thunder --target csharp
thunder run main.thunder --target rust
```

Each one needs that language's own tools installed (for example Python 3.10 or newer, or Go). Without `--target`,
Thunder writes Python. `thunder run --engine thunder` runs the program in Thunder itself, with no other language
needed; it is what this tutorial's examples use.

`thunder build main.thunder --target python` writes the code to `generated/python/` instead of running it. Here is
the Python it writes for `area`:

```python
def area(width, height):  # thunder:1
    return num(width) * num(height)  # thunder:2
```

`# thunder:1` marks the Thunder line each Python line came from, so a crash in the Python names your Thunder line.
`num` keeps the arithmetic exact, as Thunder's is (chapter 1).

**Why the answers match.** A program must mean the same thing in every target: the same exact numbers, positions
from 1, and the same stops with the same messages. Every language is checked against the same tests before each
release.

## Read: code from other languages

`thunder read search.py --as-core` reads a Python file as Thunder. This Python function searches a sorted list by
halving it each step:

```python read
def search(nums, target):
    lo, hi = 0, len(nums) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if nums[mid] == target:
            return mid
        if nums[mid] < target:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1
```

Thunder reads it as:

```thunder
To search with nums and target:
  # assumes: nums is a list; list positions are 0 or more
  Set lo, hi to 0, count of nums - 1
  While lo is at most hi:
    Set mid to (lo + hi) / 2 rounded down
    Give mid when nums at index mid is target
    When nums at index mid is below target:
      lo becomes mid + 1
    Otherwise:
      hi becomes mid - 1
  Give -1
```

Things to notice:

- Python counts positions from 0, so `lo` and `hi` keep Python's numbers, and the list is read with `at index`,
  which counts from 0 too ([chapter 4](learn-04-lists.md)): `nums at index mid`. The meaning is exactly Python's.
- `len(nums)` became `count of nums`, `<=` became `is at most`, and `//` became `/ … rounded down`.
- `# assumes:` lines say what Thunder had to take for granted to read the code exactly. Here, that `nums` is a list:
  Python doesn't say what kind of value a name holds, so Thunder writes down what the code needs.

When a line has no exact Thunder form, Thunder says so and shows that line as it was, instead of guessing. It reads
Java, C#, and TypeScript the same way. Go and Rust are languages Thunder writes; reading whole Go or Rust programs as
Thunder is not ready yet.

## Predict first

In the Thunder reading above, why does `Give mid` give `mid` and not `mid + 1`?

<details><summary>Answer</summary>

Because the Python function gives back a position counted from 0, and the reading keeps the meaning exactly. Code
that calls `search` expects a 0-based answer, so changing it to `mid + 1` would break every caller.

</details>

## A common mistake

Assuming a translation is right because it looks right. Thunder's readings are exact or say what they assume, and
that is why the `# assumes:` lines matter: read them. If an assumption is false for your data (for example, `nums` is
not a list), the reading does not apply.

## Exercise

Read this Python function and write, in one sentence of plain English, what it gives back. Then check your answer by
writing it in Thunder and running it with `[3, 8, 1]`.

```python
def biggest(xs):
    best = xs[0]
    for x in xs:
        if x > best:
            best = x
    return best
```

<details><summary>One answer</summary>

It gives the largest item in the list.

```thunder
To biggest with xs:
  Set best to xs at 1
  For each x in xs:
    best becomes x when x is above best
  Give best

say biggest with [3, 8, 1]
say largest of [3, 8, 1]
```

```output
$ thunder run main.thunder
8
8
```

`largest of` does the same job in one step.

</details>

## What you know now

- `thunder run --target <language>` and `thunder build` turn a Thunder program into Python, TypeScript, Go, Java, C#,
  or Rust, with the same meaning everywhere.
- `thunder read file --as-core` reads code from other languages as Thunder, exactly, and marks what it assumes.
- Python counts positions from 0 and Thunder from 1; readings keep the original meaning.

**Next:** [14. A small project](learn-14-project.md): put it all together.
