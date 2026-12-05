# Every version of every language

Code lives for decades, so Thunder has to read all of it: Python 2 and Python 3.15, Java 1.4 and Java 27, K&R C and C23.
And what Thunder writes has to build on the version you have. This page says how both work, and what is promised.

```text
   code in any version                Thunder                 code for your version
 ┌──────────────────────┐      ┌────────────────────┐      ┌───────────────────────┐
 │ Python 2.7 … 3.15    │ ───▶ │ one meaning,       │ ───▶ │ builds on the oldest  │
 │ Java 1.4 … 27, …     │ read │ in its own version │write │ named, and the newest │
 └──────────────────────┘      └────────────────────┘      └───────────────────────┘
```

## Reading: four rules

1. **Nothing is too old or too new to open.** A file is never refused because of its version. What Thunder does not know
   is shown as code, and the function it is in is still listed.
2. **The version comes from evidence, never from a guess.** In this order: the version you name
   (`thunder read app.py --language-version 2.7`), syntax only some versions have (a print statement, type parameters),
   and the project's own files. When a file's own syntax and the project disagree, the syntax wins and the reading says
   so.
3. **One text, two meanings: Thunder says both.** Most code means the same in every version. Where it does not, and the
   version is not known, the step names each meaning and its versions (`depends` in the JSON), and the function counts
   as partly explained.
4. **A new version never changes an old reading silently.** When a language gives new meaning to existing text, the old
   meaning stays for the old versions.

The clearest case is one line of Python:

```text
except ValueError, TypeError:

  Python 2            catches ValueError, and calls it TypeError
  Python 3.0 to 3.13  is not valid
  Python 3.14+        catches ValueError and TypeError
```

`thunder read` says which of these it is when it knows, and both when it does not:

```text
shop.py (python): 0 decision(s), 1 other function(s), …
Read as python 3.14 or newer (pyproject.toml).
```

## What decides the version today

| Language | Project files | Version-dependent meaning it knows |
| --- | --- | --- |
| Python | `.python-version`, `pyproject.toml`, `setup.py`, `setup.cfg` | `except A, B:`; Python 2 division and `input()` (said on the file) |
| Go | `go.mod` | the loop variable a function in the loop sees (shared before 1.22, each turn's own after) |
| PHP | `composer.json` | `==` between a number and a text before PHP 8 (said on the file) |

Other languages are read in every version by the first rule, without a version of their own yet.

## Writing: the oldest and the newest

What Thunder writes is kept working on the oldest version named here and on the newest release, checked by running the
same programs on both every week and before each release.

| Target | Oldest | Newest |
| --- | --- | --- |
| Python | 3.10 | 3.15 |
| TypeScript | Node 22.6 | Node 26, TypeScript 7 |
| C# | .NET 8 | .NET 11 |
| Java | 17 | 27 |
| Go | 1.21 | 1.27 |
| Rust | edition 2021, stable | stable |

- The oldest version moves only in a minor release, is announced one minor release before, and never moves past a
  version its makers still support.
- A new release of a language is added to the check within 30 days. If something breaks on it, that is a bug in Thunder.
- The generated code itself may change between releases; what it does may not
  ([the compatibility promise](/docs/spec-2) covers Thunder programs).

## Adding a version

When a language has a new release, four things happen, in this order:

1. A snippet of every new form is added to the version tests, for reading.
2. Each form is sorted: **same meaning** (nothing to do), **new form** (shown as code until it can be said), or
   **new meaning for old text** (it needs a rule like the `except` one above, with both versions tested).
3. Syntax only that version has becomes evidence for it.
4. The newest version in the table and in the weekly check moves.

A form is shown as code before it is ever said wrongly. That is the whole strategy: every version opens, and no version
is guessed.
