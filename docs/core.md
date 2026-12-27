# Thunder Core: write a program in Thunder and run it

Thunder Core is the part of Thunder you **write**. You write instructions in plain words, Thunder checks
them, compiles them to Python, and runs them. The generated Python is ordinary code you can read and keep.

```text
  main.thunder ──thunder check──▶ problems, in words, with a line and a code (TC1xx–TC4xx)
       │
       └──thunder build──▶ generated/python/main.py + thunder_runtime.py ──python──▶ output
                                                                         │
                                       a failure names the Thunder line ◀┘ (TC5xx)
```

**Status: Thunder language 2.** There are six compilation targets: **Python 3.10+** (the default), **TypeScript**, **C#**, **Java**,
**Go**, and **Rust** (see "Compile to …" below for each), plus the **Thunder engine**, which runs a program directly.
Every Core test program gives the same output, errors included, on all of them; a target is listed only once it does.
The rules below in "What a value means" are the rules every future target must keep.

## Start

You need Node.js 18+ (for the `thunder` command) and Python 3.10+ (to run what it builds).

```sh
npm install -g @skillstech/thunderlang   # the latest version: thunderlang.dev/install
thunder doctor              # is everything ready? (Node.js, Python, PATH)
thunder new my-program      # thunder.toml, src/main.thunder, tests/
thunder run my-program      # check, build, and run it
```

`thunder new my-program --run` does both. Inside the folder, the commands need no name:

```sh
cd my-program
thunder run                 # check, build, and run src/main.thunder
thunder test                # run every Test block
thunder check               # only check; nothing is written
thunder check --strict      # also: where can it stop with nothing said about it? (exit 1 if anywhere; for CI)
thunder build               # write the Python to generated/python/
thunder format --write      # tidy indentation and spacing
```

Outside a project, a single file works too: `thunder run hello.thunder`.
Inside a project, `thunder run hello.thunder` (or `build`) builds one program: that file and the files it uses
(`Use "rules.thunder"`). A file beside it that it does not use is not built for that target, so a Python module or
npm package only that file needs does not stop it. A mistake in the language in any file still does, and
`thunder check` or `thunder build` of the whole project still checks every file for the target.

`thunder init <Name>` (also written `thunder new --mission <Name>`) still creates an intent **mission** file.
Missions describe what a feature must do. Core programs are code that runs. Thunder tells them apart by a fixed
rule, never by guessing: a file inside a folder with `thunder.toml` (or run with `--core`) is Core; otherwise a file
whose first line starts a mission (`mission Checkout`, `service Billing`, …) is a mission, and any other file is
Core. A file that could be either, like `use csv` alone, stays a mission; add `--core` for it. `--mission` always
reads a file as a mission. See [The Thunder language](/docs/language).

`thunder.toml`:

```toml
[project]
name = "my-program"
version = "0.1.0"

[build]
target = "python"          # or "typescript", or "go"
source = "src"
tests = "tests"
output = "generated/python"
entry = "main.thunder"
```

`thunder run` and `thunder test` need Python 3.10 or newer. Set `THUNDER_PYTHON` to choose which one.

## A first program

```thunder
# Lines starting with # are comments.
say "Hello, world!"

Set name to "Ada"
say "Nice to meet you, {name}."
```

Each line starts with an action. A line that ends with `:` opens a block. The lines that belong to it are
indented by two spaces.

## Statements

| Write | Meaning |
| --- | --- |
| `say <value>` (or `print`) | show a value |
| `Set total to 0` | give a name a value (names may be several words: `tax rate`) |
| `total becomes total + price` | change the value a name already has (the same as `Set total to total + price`) |
| `order's price becomes $5` · `scores at 2 becomes 90` | change a field of a record, or an entry that is already in a list or map (`Set order's price to $5` also works) |
| `Set counts at word to 1` | give a map an entry it may not have yet: a first value, so `Set` |
| `Keep tax rate at 7%` | a value that never changes |
| `Increase total by 5` · `Decrease n by 1` | change a number or money |
| `Add order to orders` · `Remove item from cart` | change a list (`Add 5 to total` also works for numbers) |
| `a queue of xs` · `Add x to the front of q` · `the first taken from q` | a queue: a row of items that is quick at both ends |
| `Add x to h in heap order` · `the smallest taken from h in heap order` | a list in heap order: its smallest item always comes next (see [heap order](#a-list-in-heap-order)) |
| `count below x in sorted xs` · `count at most x in sorted xs` | count in a sorted list by halving it (see [a search by halving](#a-search-by-halving-count-below-count-at-most)) |
| `count of each item in words` | a map from each different item to how many times it is there |
| `Sort scores` · `Reverse scores` | change a list in place |
| `When <condition>:` (or `If`) … `Otherwise when …:` … `Otherwise:` | choose |
| `For each order in orders:` | go through a list, a map, or text |
| `For each word and seen in counts sorted by value descending:` | go through a map's keys and values |
| `For each _ and seen in counts:` | `_` is a blank: a value that is there and not used |
| `For each n from 1 to 10:` | count, including both ends |
| `For each i below n:` · `For each i from 2 below n:` | count from 0 (or from 2) and stop before `n`: the same as `from 0 to n - 1` |
| `Swap xs at 1 with xs at 2` | two names, fields, or entries trade values (the same as `Set xs at 1, xs at 2 to xs at 2, xs at 1`) |
| `While <condition>:` · `Repeat until <condition>:` · `Repeat 3 times:` | repeat (`Repeat while <condition>:` is the same as `While`) |
| `Skip to the next one when x is 9` · `Leave the loop when x is 7` | go on to the next item, or end the loop, on one line |
| `Stop with "message"` | stop the program with a message (TC507) |
| `Needs amount is at least $0` · `Promise "…": when the answer is "approve", amount is at most $100` | at the top of a function: what it needs of its inputs, and what it promises about its answer. They change nothing it does; `thunder test` and `thunder prove` check them (see [Needs and Promise](#needs-and-promise-what-a-function-needs-and-promises)) |
| `<statement>` then `If this fails:` | handle a failure of the statement just above; `{error}` is the message in words |
| `Use csv as csv` | use a Python module (see "Libraries") |
| `Use "date-fns" from npm as dates` | use an npm package, when compiling to TypeScript (see "Libraries") |

### Functions

```thunder
To calculate discount:
  Receive total and member
  When member is true and total is at least 100:
    Give 20% of total
  Otherwise:
    Give 0

say calculate discount with 150 and true
```

`Receive` comes first: one line (`Receive total and member`) or one line per input. You can name the kind of
each input: `Receive total as money, member as yes/no`, or `Receive member as yes or no`.

An input can have a default, used when a call leaves it out:

```thunder
To taxed price:
  Receive price and rate (7% if not given)
  Give price + price * rate

say taxed price with 100          # 107
say taxed price with 100 and 20%  # 120
```

A default is a fixed value: a number, money, a percent, text, yes/no, `nothing`, or a kept value. Inputs with a
default come after the inputs without one. A list or a map cannot be a default. In Python such a default is made once
and shared by every call, a classic surprise; give `nothing`, and Set the list inside the function.

A long condition can continue on the next line. Indent it further and start it with `and` or `or`:

```thunder
  When member is yes
    and total is at least 100:
    Give 20% of total
```
`Give` returns a value. `Give back` means the same. Call a function with `<name> with <value> and <value>`.

**The short way (experimental).** A function can name its inputs on its `To` line, the way a call gives them, and a
`When` that holds one line can be that one line:

```thunder
To grade with score:
  Give "A" when score is at least 90
  Give "B" when score is at least 80
  Give "F" otherwise

To withdraw with balance and amount:
  Stop with "amount must be positive" when amount is at most 0
  Stop with "insufficient funds" when amount is more than balance
  Give balance - amount

To ship with weight and express:
  Set cost to 5 + weight × 2
  Set cost to cost × 2 when express
  Give cost
```

Each line is read in order, so `Give "B" when …` is only reached when the line above it did not give. `… otherwise`
belongs to the line just above it. `×` and `÷` are `*` and `/`. These forms mean exactly what the blocks they stand for
mean, in every target; `thunder read --as-core` prints them. The same `grade` in Python takes 8 lines.

### Records and rules

```thunder
A Customer has:
  Name is text
  Balance is money
  Never allow a negative balance

Set ada to a Customer with name "Ada" and balance $10
Set ada's balance to ada's balance - $500
If this fails:
  say "Not allowed: {error}"
```

A record or data type can't have the name of a kind of value, such as Date, Text, List, or Number (TC203).

A value can have the name of its record: `Set node to a Node with val 3`, then `node's val`. Thunder tells them apart
by where they stand. After `a`, `an`, or `new`, in a kind (`a Node or nothing`), and right before `with`, the name is
the record; everywhere else it is your value. A function can't share a record's name.

A `Never allow` rule is checked on every change, and on each step of a `For each` that counts with its name. A change that breaks the rule fails, and the old value stays.

### Records and calls written as blocks

A record with many fields is easier to read as a block: end the line with `:` and give one `field: value` per line.

```thunder
A Trade has:
  Symbol is text
  Quantity is whole number
  Buy price is money
  Sell price is money

Set first trade to a Trade:
  symbol: "ACME"
  quantity: 10
  buy price: $20.00
  sell price: $40.00
```

It is the same program as `Set first trade to a Trade with symbol "ACME" and quantity 10 and …`. It works wherever a
record ends the line: `Set … to a Trade:`, `Give a Trade:`, `Add a Trade to trades:`, `Expect a Trade to fail with
"…":`, and as the last value of a call (`say calculate profit with a Trade:`).

A function can be called the same way, with its inputs by name, in any order. An input with a default may be left out:

```thunder
To taxed price:
  Receive price and rate (7% if not given)
  Give price + price * rate

Set total to taxed price:
  price: $100
  rate: 20%
```

Names work only for a function whose inputs are known in the program (or in the project's `src/`). Each line must be
`name: value`; a name given twice, a field the record does not have, an input the function does not receive, or a
missing input that has no default is reported with its line and, when it is close, the name you probably meant
(TC113 to TC117, and TC206).

### Tests

```thunder
Test "members spending at least 100 get 20% off":
  Expect calculate discount with 150 and true to be 30
  Expect counts at "c" otherwise 0 to be 0
```

`thunder test` runs every `Test` block in the project and reports `PASS` or `FAIL` with the Thunder line.

#### Does the limit count?

With two items left, can a customer take both? Try this small stock rule.

```thunder
To can reserve with requested as whole number and available as whole number:
  Give requested is above 0 and at most available

Test "the last two items":
  Expect can reserve with 2 and 2 to be yes
  Expect can reserve with 3 and 2 to be no
  Expect can reserve with 0 and 2 to be no
```

`at most` includes the limit. Change it to `below` and run the tests in the playground or with
`thunder test stock.thunder --engine thunder`. The first test fails. Thunder points to line 2, shows the two equal
values, and suggests how to include the limit again. Decide whether the rule or the test describes what you want.
Thunder only suggests a change when it observes a tie in a final numeric comparison returned directly by the rule.
Compiled targets report the failed test without this extra hint.

You can also check a range directly. `Expect age to be at least 10 and below 15` accepts 10 through 14 for whole
numbers. It checks the value once, from left to right, and reports the first limit it missed. If the lower check
fails, Thunder skips the upper check. For two inclusive limits, use `Expect age to be between 10 and 15`.

#### Every language at the same time: `--jobs`

`thunder test --all-targets` runs your tests on the Thunder engine, then builds and runs them in Python, TypeScript,
C#, Java, Go, and Rust, one language after another. Add `--jobs` to check several languages at the same time:

```sh
thunder test --all-targets --jobs      # up to 4 languages at once (fewer on a computer with fewer cores)
thunder test --all-targets --jobs 2    # up to 2 at once
```

```text
 Thunder engine: runs the tests first; its answers are the ones to compare with
   ├─▶ Python       ┐
   ├─▶ TypeScript   │  each language in a process and a temporary folder of its own,
   ├─▶ C#           │  at most N at once; the others wait their turn
   └─▶ …            ┘
 the report: the languages in the usual order, whichever finished first
```

Only the checking of the languages happens at the same time: building each language's code and running its tests.
Your program does not change. Each test still runs one step after another, exactly as before: the language has no
parallel steps, and `--jobs` adds none.

- **The same report.** The same state for each language, in the usual order, and the same exit code as without `--jobs`.
  A last line says how the languages ran. With `--json`, a `jobs` field says the same, with when each language started
  and ended (milliseconds, different on every run).
- **One at a time when two could meet.** Every language runs in your project folder. A program that keeps a store, reads
  or writes files, calls over the network, answers requests, or uses a library could reach the same thing from two
  languages at once, so Thunder checks it one language at a time and names the line that decided it:

  ```text
  --jobs 4: the languages were checked one at a time. Every language runs in the same folder, and this program could reach the same thing from two of them:
    it reads or writes files (csv-summary.thunder, line 5)
  ```

- **Time limits and Ctrl+C.** Each language keeps its 2-minute limit for its tests, and may take 5 minutes more to
  build its code; past that it is "took too long". Ctrl+C stops every language being checked and removes their
  folders. A language whose check crashes is "stopped", never a pass.
- Without `--jobs`, nothing changes. `--jobs 1` checks one language at a time. `--jobs` is only for `--all-targets`.

`thunder workers` ([Several workers, one queue](./workers.md)) is a different thing: it tries every order of events in a
model of your workers, and runs nothing at the same time.

### Needs and Promise: what a function needs and promises

A test checks one input. A **promise** is true for every input. Write it at the top of the function it is about, after
any `Receive` lines and before the first step:

```thunder
To refund with amount as money and days as whole number:
  Needs amount is at least $0
  Promise "only eligible requests are approved":
    when the answer is "approve", days is at most 30
  Promise "nothing is approved above $100": when the answer is "approve", amount is at most $100
  Give "approve" when amount is at most $100 and days is at most 30
  Give "review"
```

- **`Needs <condition>`**: what the function needs of its inputs. Whoever calls it must make it true. Write one line
  for each need.
- **`Promise "<its name>": <condition>`**: what the function makes true. `the answer` (or `answer`) is what it gives.
  `when A, B` means: whenever A is true, B is true too. Without `when`, it is true of every answer. The condition can
  also go on the lines under the name, as in the first promise. The name in quotes is how reports and reviews tell
  you which promise broke.

```
   caller ──▶ Needs (the caller's job) ──▶ the function runs ──▶ Promise (the function's job) ──▶ the answer
```

They change nothing the program does: it runs the same, and the code Thunder writes from it (Python, TypeScript, C#,
Java, Go, Rust) is the same, with them or without them. Python has nothing like them; an `assert` comes closest, and
an `assert` runs every time and checks only that one call. Three commands use them:

| Command | What it does with Needs and Promise |
| --- | --- |
| `thunder test` | checks them on every call the tests make (on the Thunder engine). A broken promise is the function's fault; a broken need is the caller's. Each is its own failure, with the test that made the call |
| `thunder prove Refund.thunder` | checks each promise on edge cases, taking the needs as given; with `--solver z3`, for every input (see [Claims](./claims.md)) |
| `thunder review` | checks them before and after a change; a promise that is taken away or made weaker is a risk someone must approve |

The conditions use only the function's own inputs and `the answer`, never the program's other names: a promise that
moved with the code would always agree with it. A `Needs` line can't name the answer, since it is about the inputs
before the function runs. Each promise is numbered in order (the first one of `refund` is `REFUND-1`); a review
matches promises by their names, so moving one changes nothing.

A `Needs` or `Promise` line anywhere else, or one whose condition Thunder can't read, is refused with TC121. A
program that has a function starting with the word (`To promise with x:`) keeps its meaning: there, `promise with 3`
is still a call.

## Screens: build an app

A `Screen` says what a person sees and what each button does. `thunder run` shows the first screen as an outline;
`thunder build --target react` writes it as a React app.

```thunder
An Item has:
  Name is text
  Price is number

Screen Shop:
  Remember cart as a list of Item, starting at []
  Remember name as text, starting at ""
  Remember price starting at 0
  Show a heading "Shop"
  Show a text box "Name" for name
  Show a number box "Price" for price
  Show a button "Add" (off when name is empty):
    When pressed:
      When price is at most 0:
        Stop with "The price must be more than 0"
      Add an Item with name name and price price to cart
      Set name to ""
  Show Cart:
    items: cart

Screen Cart:
  Receive items as a list of Item, title as text ("Your cart" if not given)
  Show a heading: title
  When items is empty:
    Show "Your cart is empty"
  Otherwise:
    Show a list with each item in items:
      Show a row:
        Show item's name
        Show item's price
  Show a button "Back" that opens Shop
```

A screen has three parts, in this order:

| Line | Meaning |
| --- | --- |
| `Receive items as a list of Item, title as text ("Your cart" if not given)` | what the screen that shows it gives it (its inputs), as in a function |
| `Remember coupon as text, starting at ""` | a value the screen keeps while it is shown, and where it starts |
| `Show …` and `When … :` | what it shows, from top to bottom |

What a screen can show:

| Line | Shows |
| --- | --- |
| `Show "Your cart is empty"`, `Show "Total: {total}"`, `Show item's name` | text (any value, written as in `{…}`) |
| `Show a heading "Shop"`, `Show a heading: title` | a heading |
| `Show a list with each item in items:` | the lines under it, once for each item |
| `Show a row:` | the lines under it, side by side |
| `Show a text box "Coupon code" for coupon` | a box that changes a remembered text |
| `Show a number box "Price" for price` | a box that changes a remembered number |
| `Show a date box "Day" for day` | a box that changes a remembered date (`optional date` when it may be empty) |
| `Show a password box "Password" for password` | a box that changes a remembered text, and shows dots instead of it |
| `Show a choice "Size" for size from sizes` | picks one of a list of text. What is chosen now is offered too, when the list doesn't have it |
| `Show a button "Add" (off when name is empty):` then `When pressed:` and steps | a button and what it does |
| `Show a button "Back" that opens Shop` | a button that opens another screen |
| `Show Cart:` then `items: cart` (one `input: value` line each) | another screen, inside this one, with its inputs |
| `When … :`, `Otherwise when … :`, `Otherwise:` | some lines only when a condition is yes |

What happens, exactly:

- **A press changes everything or nothing.** The steps under `When pressed:` are ordinary Thunder steps (`Set`,
  `Increase`, `Add … to`, `When`, `For each`, calls, `Stop with`). They run on copies of the screen's remembered
  values. If every step works, the screen keeps the new values. If a step fails (or `Stop with` stops it), nothing is
  kept and the screen says why, under what it shows: `The price must be more than 0`.
- **Typing** sets the box's value. A number box keeps a number: text that is not one (or a decimal in a whole-number
  box) leaves the value as it was, and the screen says why.
- **An off button** does nothing when pressed.
- **Opening** a screen (`that opens Shop`, or the step `Open Shop` after other steps) shows it in place of this one.
  Its remembered values start again. A screen that is opened is given no inputs, so its inputs need defaults (TC214).
- **Inputs can't be changed** by the screen that receives them, and neither can the items of a list it shows (TC213):
  remember a copy and change that.
- **Each shown screen remembers its own values,** by its place: two `Card` screens in a list each have their own. A
  screen that stops being shown (its `When` became no) forgets its values.
- **The first screen is where the app starts,** so it needs no inputs.
- **When a screen opens:** `When opened:`, after the `Remember` lines, holds steps that run once when the screen is first shown.
  They work like a press: all or nothing.
- **A screen asks a server** with the same words as any program (see "Answer and call over HTTP"). An address that starts with
  `/` is the app's own server:

  ```thunder
  Screen Notes:
    Remember notes as a list of Note, starting at []
    When opened:
      Set notes to the answer from GET "/api/notes" as list of Note
    Show a list with each note in notes:
      Show note's words
  ```

  While it waits, the screen says "Working…", and another press does nothing. Each call is sent once. If one fails, the screen keeps
  nothing from that press and says why. When the app's own server answers `{"problem": "…"}`, that sentence is what the person
  reads. What a call already changed on the server stays changed. A call waits inside the steps of `When pressed:` and
  `When opened:` only, and a screen can't hold a secret (TC411): everything a browser is sent can be read by the person using it.
- `Say`, `Give`, and `Expect` can't run when a button is pressed (TC407): a screen shows things instead.

`thunder run` prints the first screen as it first appears:

```text
Screen "Shop"
  Heading: Shop
  Text box "Name": ""
  Number box "Price": 0
  Button "Add" (off)
  Screen "Cart"
    Heading: Your cart
    Your cart is empty
    Button "Back"
```

### Build it as a React app

`thunder build --target react` writes `generated/react/`: `<program>.tsx` (one function component per screen, each
`Remember` a `useState`, each `When pressed` a function), `main.tsx` (`start_app.tsx` when the program is `main.thunder`), `index.html`, `thunder_runtime.mjs` (the
Thunder engine's value and screen code, so the app means exactly what the engine means), `thunder.css` (calm defaults,
light and dark), `package.json`, and `tsconfig.json`. Run it with `cd generated/react && npm install && npm run dev`
(Vite), and check its types with `npm run typecheck`. Every line ends with its Thunder line, `// thunder:N` or
`{/* thunder:N */}`. A screen that can't be shown says why, with the line, as `thunder run` does.

The React app and the Thunder engine are checked against each other: for every screen program in the tests, React's
server-rendered HTML is read back and must be the engine's screen, and the same presses and typing must give the same
screen after every step (`compiler/test/core-react.test.mjs`). Screens build only for React: building a program with
screens for another target is refused with TC406, as is a React build of a program with no screen.

## The Thunder style (`thunder format`)

There is one way to write Thunder, and `thunder format` writes it. It should read well in plain text: in a terminal, a
diff, or on paper, with no colors.

- **Two spaces per level.** No tabs, no trailing spaces, at most one blank line in a row.
- **Short stays short.** A record built on one line keeps that line while it has 1 to 3 fields and fits in 100 columns.
  With 4 or more fields, or past 100 columns, it becomes a block of `field: value` lines.
- **Long conditions wrap before `and` / `or`**, one part per line, indented two spaces:

  ```thunder
  When member is yes
    and total is at least 100
    and day is "Friday":
    Give 20% of total
  ```

- **Space between ideas.** One blank line around every function (`To`), record (`A … has`), and `Test` block. A comment
  right above one stays with it.
- **One spelling for each thing.** `When`, `Otherwise`, `Set`, `Give`, `Receive`: Thunder keeps a small vocabulary on
  purpose, so every program reads the same way.

Formatting never changes what a program means: a block is the same program as the one-line form, and a wrapped
condition is joined back into one line when it is read. Comments stay where they are, a program already in the Thunder
style is left exactly as it is, and formatting twice gives the same text as formatting once. The tests format every
Core program the examples, these docs, and the Core tests use, and check each gives the same program and the same
output.

```sh
thunder format              # print the formatted program
thunder format --write      # save it
thunder format --check      # exit 1 if a file is not in the Thunder style (for CI)
```

## Values

| Kind | Written | Notes |
| --- | --- | --- |
| whole number | `42` | |
| number | `3.5` | an exact decimal, never a binary float |
| money | `$1.50` | exact decimal amount |
| percent | `7%`, `20% of total` | |
| text | `"Total: {total}"` | `{…}` puts a value into text |
| yes/no | `true` / `false` (also `yes` / `no`) | the kind is written `yes/no` or `yes or no` |
| nothing | `nothing` | the absence of a value; test with `is nothing` |
| list | `[1, 2, 3]`, `an empty list` | positions start at **1**: `xs at 1` is the first item; `xs at index 0` counts from 0 |
| map | `an empty map` | `counts at word`; `counts at word otherwise 0` gives a default |
| date | | |
| record | `a Customer with name "Ada" and balance $10` | |

Kinds can be named where needed: `number`, `whole number`, `text`, `yes/no`, `money`, `date`, `list of …`,
`map of … to …`, `optional …`, or a record name. Convert with `as`: `"42" as whole number`,
`row's amount as money`, `rows as list`. Text is read as a number only when it is written as one: digits, a point
before the decimals, and commas only between groups of three digits (`"1,234.50"`, `"$1,234.50"` as money). Anything
else, such as `"1,23"` or `"1.234,5"`, stops with TC509 instead of being read as a different number.

### Expressions

- Arithmetic: `+ - * /` and `mod`, or in words: `plus`, `minus`, `times`, `divided by`.
- Whole-number division, said after the division: `a / b without the remainder` (toward zero, as Java's or C#'s `int`
  division: `-7 / 2` is `-3`) and `a / b rounded down` (as Python's `//`: `-7 / 2` is `-4`). Both work on whole numbers
  and give a whole number. A decimal, money, or text is refused before running when Thunder can tell (TC305), and
  stops with `"rounded down" divides whole numbers, but this is the number 2.5.` (TC506) when it can't. Dividing by
  zero stops with "You divided by zero." (TC501). The words belong to the `/` just before them:
  `10 / 4 without the remainder * 2` is `4`.
- Comparisons: `is`, `is not`, `is at least`, `is at most`, `is above` (or `is more than`), `is below` (or `is less than`), `is between 1 and 10`,
  `is at least 18 and less than 65` (one value asked about twice, said once), `is before` and `is after` (two dates),
  `is in`, `contains`, `does not contain`, `is empty`, `is positive`, `is negative`, `is zero`, `is nothing`, and `exists`
  (the same as `is not nothing`: `When node exists:`).
- Logic: `and`, `or`, `not`.
- Short ranges work in rules and tests. `0 < requested <= available` means `requested is above 0 and at most available`.
  Write a name or number in the middle. For a function call, save its result with `Set` first.
  You can also write `≤`, `≥`, and `≠` for `<=`, `>=`, and `!=`. In words, `is less than or equal to` means
  `is at most`, and `is greater than or equal to` means `is at least`.
- Built-ins written `<op> of <value>` (`the` before it is optional: `count of xs` and `the count of xs` are the same): `sum` (`total`), `average`, `count`, `smallest`, `largest`, `length`,
  `first`, `last`, `words`, `lines`, `lowercase`, `uppercase`, `trimmed`, `keys`, `values`.
- From a list of records: `prices from orders`, `orders where paid is true`, `orders sorted by price descending`.
- `round x` and `round x to 2 places`; `read file "orders.csv"`.

**Which part goes with which.** A line is read the way a sentence with sums in it is read, so most lines need no
brackets. From what holds together most to what holds together least:

| holds together | examples |
|---|---|
| a value taken from another | `scores at 2`, `count of xs`, `order's total` |
| times and divided | `price * qty`, `total / 2` |
| plus and minus | `price * qty + fee` is `(price * qty) + fee` |
| a question | `count of xs - 1 is below limit` asks about `(count of xs) - 1` |
| `not`, then `and`, then `or` | `a is 1 and b is 2 or c is 3` is `(a is 1 and b is 2) or c is 3` |

So these mean the same, and the second of each pair is how a translation is printed:

```thunder
Set scores to [70, 85, 90]
Set last to (count of scores) - 1
Set last to count of scores - 1
Say (scores at 2) is above 80
Say scores at 2 is above 80
Say (sum of scores) / (count of scores)
Say sum of scores / count of scores
```

`at` takes the one value right after it: `scores at last + 1` is `(scores at last) + 1`, the item and then 1 more.
For the item one place further on, write `scores at (last + 1)`. A call takes everything after `with`:
`double with n + 1` doubles `n + 1`, and `(double with n) + 1` adds 1 to the answer. Brackets are always allowed
where they make a line easier to read.

### Text, lists, and JSON

| Write | Gives | Example |
| --- | --- | --- |
| `names joined with ", "` | text | `["Ada", "Grace"]` → `"Ada, Grace"` (every item must be text) |
| `line split at ","` | list of text | `"a,,b"` → `["a", "", "b"]` (empty parts are kept) |
| `the parts of text` | list of text | `"  the cat.  sat "` → `["the", "cat.", "sat"]` (split at spaces; punctuation kept) |
| `date replacing "-" with "/"` | text | `"2026-11-25"` → `"2026/11/25"` (every match) |
| `name starts with "Dr"`, `file does not end with ".csv"` | yes/no | |
| `scores sorted`, `scores sorted descending` | list | the values themselves, smallest first |
| `the absolute value of x` | number or money | `-2.5` → `2.5`; `-$4.10` → `$4.10` |
| `the largest of [a, b]`, `the smallest of [a, b]` | the item | |
| `the JSON data in text` | lists, maps, text, yes/no, nothing, numbers | numbers are exact: `0.1` read from JSON plus `0.2` is `0.3` |
| `the JSON text of value` | text | written like Python's `json.dumps`, with numbers as they are held (`2.50` stays `2.50`) |

Each one checks the kinds it works on. When a kind is known in advance, the checker reports the problem before
running: `[1, 2] joined with ", "` is an error. When it is not, the program stops while running with a message in
words, for example `"joined with" joins text, but item 1 is the number 1`. Invalid JSON stops with TC509. Money has
no JSON form of its own: write its amount.

`the words of` splits text at spaces and removes punctuation at either end of each word, so `"dog."` is
`dog`. An apostrophe inside a word stays (`don't`).

### Lists made from lists, parts of a list, and sets

Every example here gives the same answer on every target.

| Write | Gives |
| --- | --- |
| `x * 2 for each x in nums where x is more than 2` | a new list: the answer for each item that fits |
| `(x, y) for each x from 1 to 3 for each y from 1 to x` | one list, from two loops |
| `nums where it is more than 3`, `orders where price is more than 10` | the items that fit |
| `price from orders` | one field of each item |
| `x is more than 7 for any x in nums`, `… for every x in nums` | yes/no (the question first, then `for any`) |
| `the sum of (x * x for each x in nums)` | any of the `the … of` words work on a list made this way |
| `items 2 to 3 of nums`, `items 2 to the end of nums`, `the first 2 of nums`, `the last 2 of "hello"` | part of a list or text (both ends are kept; past the end gives fewer, never an error) |
| `nums reversed`, `nums numbered`, `nums numbered from 0`, `nums paired with names` | a new list; `numbered` gives groups such as `(1, "a")` |
| `the position of 8 in nums` | where it is, from 1; it stops when it is not there |
| `the count of 1 in nums` | how many times it is there |
| `the keys of counts sorted by value`, `the values of counts sorted by key` | a map's keys (or values) in that order |
| `nums sorted by (it * -1)`, `names sorted by (the count of it) descending` | sorted by something worked out from each item; by two things: `sorted by (it at 1, it at 2)` |
| `[0] * 3` | `[0, 0, 0]` |
| `i * i for each i below 4` | `[0, 1, 4, 9]`: `below 4` counts 0, 1, 2, 3 (`from 2 below 4` starts at 2) |
| `3 separate lists` | `[[], [], []]`: three new empty lists, each its own (also `3 separate sets`, `3 separate maps`) |
| `2 separate ([0] * 3)` | `[[0, 0, 0], [0, 0, 0]]`: the value after `separate` is worked out that many times, a new one each time |

A **group** is a few values that belong together, in round brackets: `(1, "b")`. `Set name, age to person` takes it
apart, and so does `For each name, age in people:`. A group with the wrong number of parts stops.

After `Give`, and after the `in` of a `For each` line, several values are one group without the brackets:

```thunder
To span with xs:
  Give first of xs, last of xs

Set low, high to span with [4, 8, 15]
Say low + high
For each across, down in (0, 1), (1, 0):
  Say across + down
For each size in 10, 20, 30:
  Say size
```

This says `19`, `1`, `1`, `10`, `20`, `30`. `Give (first of xs, last of xs)` and `For each size in (10, 20, 30):`
mean the same. A call keeps its commas: `Give larger with a, b` calls `larger` with two values, as it always has.
Everywhere else a group needs its brackets (`Set point to (3, 4)`, `Add (row, col) to seen`).

A **set** holds each value once, in the order they were added: `an empty set`, `a set of nums`. `Add 3 to seen`,
`Remove 3 from seen`, and `3 is in seen` work as they do on a list. Numbers, text, groups, and lists can be keys of a
map and members of a set.

Changing a list in place:

```thunder
Set waiting to [5, 3, 8]
Insert 7 at 1 in waiting
Add each of [4, 4] to waiting
Sort waiting descending
Set next one to the first taken from waiting
say next one
say waiting
```

`the first taken from`, `the last taken from`, `the smallest taken from`, `the largest taken from`, and
`item 2 taken from` give the item and take it out, so a list can be a queue, a stack, or a priority queue. An empty
list stops.

### Loops that stop early, and functions inside functions

`Leave the loop` ends a loop, and `Skip to the next one` goes on to the next item. Both can take `when`, so a
check and its step fit on one line: `Skip to the next one when x is 9`. A loop can count down and in steps:
`For each i from 10 down to 1 by 3:`.

**A blank name.** `_` stands for a value the loop does not use: `For each _ and weight in pairs:` reads only the
second value of each pair.

**Counting below a number.** `For each i below n:` counts 0, 1, … and stops before `n`, so it runs `n` times. It is
the loop to use with `at index`, which also counts from 0: `For each i below count of xs:` reaches every
`xs at index i`. `For each i from 2 below n:` starts at 2, and `by 2` takes steps. `below n` means `to n - 1`
exactly; `from 1 to n` is still the way to count with both ends included. In a list made from a list it reads the
same, `i * i for each i below 4`, in the last `for each` of the value (an earlier one says `from 0 to n - 1`).

**Separate rows.** `Set rows to n separate lists` makes `n` new empty lists, so `Add 1 to rows at 1` leaves the other
rows empty. (`[[]] * n` is one row `n` times: adding to it shows in every row.) `n separate ([0] * m)` is a grid:
the value after `separate` is worked out `n` times, and a longer value goes in brackets. `0 separate lists` is `[]`.

**Swap.** `Swap xs at i with xs at j` reads both values first and then keeps each in the other's place, so swapping
an entry with itself changes nothing. It means `Set xs at i, xs at j to xs at j, xs at i`, for names, fields, and
entries.

A name of yours that holds one of these words (`i below`, `n separate lists`, a function called `swap`) keeps its
meaning.

A function written inside another one sees the names around it, and can change them:

```thunder
To count up with n:
  Set total to 0
  To go with k:
    Give nothing when k is 0
    Increase total by k
    go with (k - 1)
  go with n
  Give total

say count up with 4
```

`first is the same one as second` asks whether two names mean the same list or record. `is` compares what is in them.
For lists, `x is the same list as y` says it plainly (see [Copies](#copies-and-the-same-list)).

### A function kept as a value

`double with 4` calls a function. `the function double` is the function itself: give it to another function, or keep
it in a name, a field, a list, or a map. Whoever has it calls it the same way, with `with`:

```thunder
To check big with x:
  Give x is more than 10

To keep with xs and check:
  Give x for each x in xs where check with x

say keep with [4, 20, 11] and the function check big
```

This says `[20, 11]`. Inside `keep`, `check` is whatever function it was given.

```text
  check big with 20            the function check big
  ───────────────────          ──────────────────────
  runs now, gives yes          runs later, when someone calls it
```

| Write | Means |
| --- | --- |
| `the function double` | the function itself |
| `check with x`, `check(x)` | call the function that `check` holds |
| `next up()` | call one that takes no inputs |
| `heap's less with a and b` | call the one a field holds |
| `(steps at 2) with 11` | call the one an entry holds |

- A function made inside another keeps the names it uses, with their latest values. Each call of the outer function
  makes a new one with names of its own, so two counters count apart:

```thunder
To counter with start:
  Set n to start
  To next up:
    Increase n by 1
    Give n
  Give the function next up

Set c to counter with 5
say c()
say c()
```

- The kind is written `function`: `Receive check as function`, `less is a function`.
- A function kept as a value needs every input: `(1 if not given)` is not filled in. Too few or too many stops with
  `"two" receives 2 values, but 1 was given.` Calling something else stops with `This needs a function to call, but it
  is the number 4.` (TC506)
- It can be compared (`f is the function double`) and said (`the function double`), but it can't be a map's key, be in
  a set, or become JSON. A secret can't be given to one (TC307).

### More numbers

| Write | Gives |
| --- | --- |
| `x rounded down`, `x rounded up` | the whole number below or above: `-2.5 rounded down` is `-3`, `-2.5 rounded up` is `-2` |
| `x rounded to 2 places`, `x rounded to cents` | the same as `round x to 2 places`: `$100 / 3 rounded to cents` is `$33.33` |
| `the whole part of x` | what is left without the part after the point: `the whole part of -3.7` is `-3` |
| `e to the power of x` | Python's `math.exp`: `e to the power of 1` is `2.718281828459045235360287471` (28 digits, the same in every language). Brackets for more than one value: `e to the power of (rate * years)`. Below -1000000 it is `0` (Python's `math.exp` gives `0.0` already below -745); above 1000000 it stops |
| `the remainder of a / b` | what is left over, with the sign of `a`, as `%` in Java, C#, and JavaScript: `the remainder of -7 / 2` is `-1`. `-7 mod 2` is `1`, as `%` in Python |
| `2 ** 10` | a power: `1024` |
| `infinity`, `-infinity` | more than, or less than, every number |
| `6 bits and 3`, `bits or`, `bits xor`, `1 shifted left by 4`, `300 shifted right by 4` | whole numbers, bit by bit |
| `the code of "a"`, `the character of 98`, `x is a digit`, `x is a letter` | letters |
| `the binary text of 5` | the whole number written with only 0 and 1, as text: `"101"`; `the binary text of -6` is `"-110"` and of `0` is `"0"`. `the count of "1" in the binary text of mask` counts its 1 bits |
| `the greatest common divisor of [12, 18]` | the largest whole number that divides every item: `6`. Never negative; `0` for an empty list or when every item is `0` |

`rounded down` and `rounded up` right after a division belong to it: `7 / 2 rounded up` is `4`. After a product they
round the whole product. Put brackets around anything else: `(a + b) rounded down`.

These words belong to Thunder and cannot be part of a name: `is are and or not to at of with from where by in as
than the a an plus minus times divided mod true false yes no nothing otherwise sorted descending ascending
equals contains between joined split replacing starts ends`. A yes/no function therefore cannot be called `is adult`. Write `check adult`.

## What a value means (the same in every target)

The short version. [What Thunder means](./meaning.md) has every rule, topic by topic, with the tests that check it on
every target.

1. **Division keeps the fraction.** `7 / 2` is `3.5`, never `3`. `0.1 + 0.2` is `0.3`. A result is exact up to 28
   digits; one that needs more, such as `1 / 3`, is rounded to 28 digits (rule 6). To divide whole numbers and keep a
   whole number, say how: `7 / 2 without the remainder` is `3` and `-7 / 2 without the remainder` is `-3` (the
   fraction is dropped, toward zero); `-7 / 2 rounded down` is `-4` (rounded down, toward the smaller number).
2. **Money is exact.** Money adds to money and multiplies or divides by plain numbers. `$5 + 1` is an error
   (write `$1`). `$2 * $3` is an error. An average of money keeps every digit, up to the 28 of rule 6; round it to
   show cents.
3. **Rounding** is half away from zero: `round 2.5` is `3`, `round -2.5` is `-3`, and `round $2.345 to 2 places` is
   `$2.35`.
4. **Positions start at 1.**
5. **Lists, maps, and records are shared, not copied.** `Set b to a` gives the same list a second name; `a copy of a`
   makes a new one (see [Copies](#copies-and-the-same-list)). A Never rule
   is checked before every change is kept, including `Add` and `Remove` on a list it watches.
6. **Whole numbers have no limit; decimals keep 28 significant digits.** A decimal result that needs more digits is
   rounded to 28, and no message says so: `1 / 3` is `0.3333333333333333333333333333`, so `1 / 3 * 3` is
   `0.9999999999999999999999999999`, not `1`, and `$1 / 3 * 3` is one digit short of `$1`. Round before comparing or
   showing such a result. A whole number longer than 28 digits is rounded the same way once it is divided with `/`
   or mixed with a decimal or money: `99999999999999999999999999999 / 1` is `100000000000000000000000000000`. It stays
   exact in `+`, `-`, `*`, `mod`, and `/ … without the remainder` with other whole numbers.
7. **Nothing is not zero, not empty, and not false.** Using `nothing` where a value is needed is an error.
   The checker reports it when it can tell in advance (TC305). Otherwise the program reports it while
   running (TC502).
8. **Yes/no is checked.** `When member` needs `member` to be yes/no (`member is true` means the same). Each language treats other values as true or false
   differently, so Thunder does not. When a value's kind is not known in advance (an input, a value from Python),
   a condition, `and`, `or`, `not`, or a comparison with `true`/`false` checks it while running: `1` or `"yes"` stops
   with "This needs a yes/no value, but it is the number 1", never quietly counted as true or false. The other way
   round, yes/no is never counted as a number: `true` is not `1` and `false` is not `0`, so `true is in [1, 2]` is no,
   and `true` does not find the entry a map keeps for `1`. One map or set can't have both `true` and `1` (or `false`
   and `0`) as keys: adding the second one stops with TC506.
9. **A Python float is the exact number it is written as.** A float that reaches Thunder (an input, a field of a
   Python object) becomes the exact decimal `19.99`, never `19.989999999999998`, before any arithmetic or comparison.
10. **Nothing else is silently changed.** If code cannot do what it says, it fails with a message in words. Thunder
   never substitutes a different behavior. The rounding to 28 digits in rule 6 is the one thing that happens without
   a message.

## Either/or data: one of several alternatives

Some values are one of a few things: a payment is successful, declined, or pending, and each has its own details.
Write the alternatives once, one per line, each with its fields:

```thunder
A Payment is one of:
  Successful with amount as money
  Declined with reason as text
  Pending

To describe:
  Receive payment as Payment
  Depending on payment:
    Successful:
      Give "paid {payment's amount}"
    Declined:
      Give "declined: {payment's reason}"
    Pending:
      Give "waiting"

say describe with a successful Payment with amount $5     # paid $5.00
say describe with a pending Payment                       # waiting
```

- **Build one** by naming the alternative: `a successful Payment with amount $5`, `a pending Payment`. Each
  alternative needs its own fields and no others.
- **Depending on** has one case per alternative. One left out is a problem at the `Depending on` line, naming what is
  missing (TC215), so adding an alternative later shows every place that must handle it. `Otherwise:` covers the
  alternatives not listed, when that is what you mean.
- **A field only some alternatives have** is read where Thunder knows which one it is: inside its case, or under
  `If payment is successful:`. Anywhere else it is a problem that says how to check first (TC216). After
  `Set payment to …` (or a `For each payment …`) it can be any of them again, so check again before reading one.
- **Ask which it is** with `payment is successful` or `payment is not successful`. `payment's which` is its
  alternative as text (`"successful"`); it can be read, never changed.
- **The value's kind must be known** for `Depending on` and `payment is successful` (TC305 otherwise): Thunder would
  have no alternatives to choose from. Give the input a kind (`Receive payment as Payment`), or hand the value to a
  function that receives it with one. `payment is paid`, when `paid` is a name of yours, is an ordinary comparison.
- **Recursive data.** An alternative can hold the same data type, so lists and trees are written directly:

  ```thunder
  A Tree is one of:
    Leaf
    Branch with left as Tree and value as number and right as Tree

  To total:
    Receive tree as Tree
    Depending on tree:
      Leaf:
        Give 0
      Branch:
        Give (total with tree's left) + tree's value + (total with tree's right)
  ```

- **Every target.** Underneath, a data type is a record with `which` and each alternative's fields, so Python, the
  Thunder engine, TypeScript, C#, Java, Go, and Rust run it the same way. `say payment` shows that record:
  `Payment(which: successful, amount: $5.00, reason: nothing)`.

## Saved data: stored lists

A stored list keeps its items between runs. Declare it once, at the left edge, with the record it holds:

```thunder
A Habit has:
  Name is text
  Streak is whole number

Store habits as a list of Habit

To start habit:
  Receive name
  Add a Habit with name name and streak 0 to habits

When the count of habits is 0:
  Start habit with "walk"
Set walk to habits at 1
Set walk's streak to walk's streak + 1
say "walk streak {walk's streak}"     # 1, then 2, then 3 on the next runs
```

- **It is a list.** Everything a list does works on it: `where`, `sorted by`, `the count of`, `Add … to`, `Remove … from`,
  changing a record's field. Every function can see it, like a kept value; only its items change, never the name.
- **When it is saved.** It is filled from its file when the program starts and saved when the program finishes. A
  program that stops with a problem saves nothing, so the file is never left half changed.
- **Where.** `data/habits.json`, next to the program (the project's folder). It is plain JSON, one object per
  record, each field written by its kind: whole numbers as numbers, numbers and money as exact text (`"1.50"`),
  dates as `"2026-11-27"`, yes/no as `true`/`false`, nothing as `null`. Money is never grouped (`"1500.00"`); a file
  saved by 2.0.0 (`"1,500.00"`) is still read. A JSON number is read exactly, where a number fits. A value that does
  not fit its field stops the save (TC509), and no file is changed. A field in the file that the record does not have
  (one you removed or renamed) is kept in the file, after the record's own; the program does not see it. A file Thunder cannot read is reported at the
  `Store` line with the item and field (TC509), nothing runs, and the file is left as it was.
- **Tests.** Each `Test` starts with an empty store and never saves, so `thunder test` never touches your data.
- **Targets.** Python, compiled TypeScript, compiled Go, compiled Rust, and the Thunder engine read and write the
  same file, byte for byte, so a program can move between them. C# and Java refuse a stored list for now (TC410). In
  the browser playground a stored list lives only while the page is open.
- **What can be stored.** Records whose fields are whole numbers, numbers, money, text, yes/no, dates, or `optional`
  ones of those.

**Where saved data and HTTP run.** Measured with [examples/expense-journal](../examples/expense-journal) (records with
exact money, dates, text in other scripts, and an optional field) and two one-endpoint programs, on 2026-12-25:

| | Records, money, dates (in memory) | Stored lists (`data/*.json`) | HTTP: answer requests | HTTP: call a service |
|---|---|---|---|---|
| Thunder engine | runs | runs | runs | runs |
| Python | runs | runs | runs | runs |
| TypeScript | runs | runs | runs | runs |
| Go | runs | runs | refused (TC411) | refused (TC411) |
| Rust | runs | runs | refused (TC411) | refused (TC411) |
| C# | runs | refused (TC410) | refused (TC411) | refused (TC411) |
| Java | runs | refused (TC410) | refused (TC411) | refused (TC411) |

"Runs" means the same output as the Thunder engine, and for stored lists the same bytes in the file: each target
writes it, another reads and changes it, and the first opens it again (`core-store-everywhere.test.mjs`). A refusal
names the line and says which targets run it, before anything is built or saved.

The same question for every construct, in one table per check (runs, type and effect checks, proof), generated by the
compiler: [the coverage matrix](./coverage-matrix.md) (`node compiler/scripts/coverage-matrix.mjs`).

## Who changes what: `thunder check --sharing`

Lists, maps, and records are shared, not copied. `Set backup to prices` does not make a second list. It puts a second
name tag on the same one:

```
backup ──┐
         ├──▶ [ $5.00, $7.00 ]
prices ──┘
```

So a change through `prices` is seen through `backup`. Often that is what you want. When it isn't, it is hard to see:

```thunder
To put fee with prices as list of money and fee as money:
  Add fee to prices

Set prices to [$5, $7]
Set backup to prices
put fee with prices and $9
say backup
```

This says `[$5.00, $7.00, $9.00]`. `thunder check Shop.thunder --sharing` shows why:

```text
What each function does with the lists, maps, and records it is given (Shop.thunder)
  put fee: changes prices

Worth a look
  line 6: prices and backup are the same list (since line 5). This line changes it, and line 7 reads backup, so it sees the change.
    If backup should stay as it was, copy it on line 5: Set backup to a copy of prices (a full copy, if what is inside is changed too).
```

| It says | It means |
| --- | --- |
| `only reads prices` | the function never changes it: safe to share |
| `changes prices` | it can change the list you give it, itself or through a function it calls |
| `changes what is inside rows` | the list stays, but a list or record in it can change |
| `keeps item in another value` | it puts it inside something else you gave, so both hold it afterwards |
| `gives prices back` | the answer is the same list, not a new one |
| `may change prices` | it gives it to a function Thunder could not follow |

It says what *can* happen, for any inputs. It is advice and refuses nothing. A list given twice to a function that changes
it is named too. It follows copies: `a copy of grid` is a new list that still shares its rows, so changing a row of the
copy shows as `changes what is inside grid`; `a full copy of grid` shares nothing, so the function `only reads grid`. Going through a list while changing it is safe: `For each` goes over the items that were there when it
started. Functions that use files, saved lists, dates, or libraries are listed as not followed. Open files have stricter
rules, which are always checked (next section).

## Copies and the same list

Two lists can hold the same items and still be two lists. Thunder has a word for each question:

| Write | Asks or makes |
| --- | --- |
| `x equals y`, `x is y` | do they hold the same items? |
| `x is the same list as y` | are they one list with two names? (`is the same one as` works for any list, map, or record) |
| `a copy of grid` | a new outer list (or map, set, record); what is inside is still shared |
| `a full copy of grid` | a new list with nothing shared, all the way down |

```thunder
Set x to [1, 2, 3]
Set y to [1, 2, 3]
Set z to x
Say x equals y
Say x is the same list as y
Say x is the same list as z

Set grid to [[0, 0], [0, 0]]
Set shallow to a copy of grid
Set deep to a full copy of grid
Set grid at 1 at 1 to 7
Say "{shallow at 1 at 1} {deep at 1 at 1}"
```

This says `yes`, `no`, `yes`, then `7 0`:

```
grid    ──▶ [ ──┐  ──┐ ]          deep ──▶ [ [0, 0], [0, 0] ]   its own rows
shallow ──▶ [ ──┤  ──┤ ]
                ▼    ▼
             [7, 0] [0, 0]        the rows grid and shallow share
```

- Replacing a whole row (`Set grid at 1 to [0, 0]`) changes only `grid`: both copies still say `0 0`.
- A full copy keeps what was shared inside the value: a grid whose two rows are one list copies as a grid whose two
  rows are one (new) list, and a record that points to itself copies as one that points to itself.
- `row as list for each row in grid` copies one level of rows. It is not a full copy: a list inside a row is still shared.
- It works the same on the Thunder engine and in all six languages.

### Positions counted from 0: `at index`

Positions start at 1: `scores at 1` is the first item. A number that already counts from 0 (an index from another
program, or a loop from 0) goes after `at index`:

```thunder
Set scores to [40, 75, 94]
Set i to 0
Say scores at 1
Say scores at index i
Set scores at index i to 88
Say scores at 1
```

This says `40`, `40`, `88`. `at index` reads and changes a list or a text, and nests: `board at index r at index c`. A
map has keys, not positions, so `counts at index 0` is refused (write `counts at 0` to look up the key `0`). A value of
yours named `index` keeps its meaning: `scores at index` is the item at that position.

An index that is not there stops the program and says which indexes there are, counted from 0 as you counted:
`scores at index 3` says `There is no index 3: the list has 3 items (indexes 0 to 2).` A negative index stops too; it
does not count from the end, as Python's `scores[-1]` does. To read the last item, write `the last of scores`.
With `otherwise`, the value after it is used instead: `scores at index 5 otherwise 0` is `0`.

## Work that grows slowly: heap order, a search by halving, and counts

Some list steps look at every item each time. `the smallest of scores` compares every score, so a list ten times as
long takes ten times the work. The three operations here are for long lists: each says how much work it does, and
does no more. The work is counted in **comparisons** (one comparison asks "is this item below that one?").

### A list in heap order

A list is in **heap order** when no item is smaller than the item it hangs under. The item at index `i` hangs under
the item at index `(i - 1) / 2` rounded down, so the list is a tree written row by row:

```
index     0   1   2   3
list    [ 5, 10, 20, 30 ]

              5            index 0: nothing above it, so it is the smallest
            /   \
          10     20        indexes 1 and 2 hang under index 0
          /
        30                 index 3 hangs under index 1
```

The smallest item is always first. The rest is not sorted: only each path from the first item downward is in order.
That is enough to add an item or take the smallest by walking one path, not the whole list.

```thunder
Set waiting to []
For each minutes in [30, 10, 20, 5]:
  Add minutes to waiting in heap order
Say waiting
Say first of waiting
Set next one to the smallest taken from waiting in heap order
Say "{next one}, then {waiting}"
```

This says `[5, 10, 20, 30]`, `5`, then `5, then [10, 30, 20]`.

| Write | What happens | Comparisons, in a list of `n` items |
| --- | --- | --- |
| `Add x to h in heap order` | `x` goes to the end, then changes places with the item it hangs under while it is the smaller one | at most log2(`n`) rounded down, counting `x` |
| `the smallest taken from h in heap order`, `Remove the smallest from h in heap order` | gives the first item; the last item takes its place, moves down one path, then up to where it belongs | at most 2 × log2(`n`) |
| `first of h` | reads the smallest without taking it | none |
| `Put h in heap order` | rearranges any list into heap order, from the last row up | fewer than 2 × `n` |
| `the smallest taken from h after adding x in heap order` | as adding `x` and then taking the smallest, in one walk; gives `x` itself when nothing in `h` is smaller | at most 2 × log2(`n`) + 1 |
| `the smallest taken from h before adding x in heap order` | takes the smallest, then puts `x` in, in one walk | at most 2 × log2(`n`) |

A list of 1,000 items has log2 of about 10, so taking the smallest makes at most 20 comparisons where
`the smallest taken from h` makes 1,000. What the steps promise:

- **Items that are equal are all kept.** Two `3`s in, two `3`s out.
- **Groups are compared part by part.** `(1, "a")` is below `(1, "z")`, which is below `(2, "b")`: a tie in the first part
  is settled by the next. Items that cannot be put in order (a number and a text) stop the program at that step.
- **An empty list stops** when the smallest is taken: `The list is empty, so there is no smallest item to take.`
  Taking after adding never stops: with nothing in the list it gives `x` back.
- **It is still a plain list.** `count of h`, `For each`, `h at index 2`, and `Say h` work as on any list, and show the
  items in heap order. Nothing remembers that the list is a heap: the words `in heap order` say what this step does.
  A step that changes the list another way (`Add x to h`, `Sort h`, `Set h at 1 to 9`) can break heap order, and
  `Put h in heap order` puts it back. A sorted list is already in heap order.
- **A list that is not in heap order is not checked** (checking would mean looking at every item). The step still
  walks its one path, and the first item may then not be the smallest.
- **The same list everywhere.** The items sit at the same indexes on the Thunder engine, in all six languages, and
  in Python's `heapq`, whose steps these are.

`the smallest taken from h` (without `in heap order`) still means what it always did: it looks at every item of any list.

### A search by halving: `count below`, `count at most`

In a list that is already sorted, smallest first, the items below `x` all come before the others. So the question
"how many items are below `x`?" does not need a walk through the list. Look at the middle item: if it is below `x`,
so is everything before it; if not, neither is anything after it. Either way half the list is settled, and the
search goes on in the other half. This is a **binary search**.

```thunder
Set arrivals to [10, 20, 20, 20, 30]
Say count below 20 in sorted arrivals
Say count at most 20 in sorted arrivals
Say (count at most 25 in sorted arrivals) - (count below 15 in sorted arrivals)
Set place to count below 25 in sorted arrivals
Say arrivals at index place
Insert 25 at place + 1 in arrivals
Say arrivals
```

This says `1`, `4`, `3`, `30`, and `[10, 20, 20, 20, 25, 30]`.

| Write | Gives | Comparisons, in a list of `n` items |
| --- | --- | --- |
| `count below x in sorted xs` | how many items are below `x` | at most log2(`n`) rounded up, plus 1 |
| `count at most x in sorted xs` | how many items are `x` or below | the same |

- **The count is also a place.** `count below x` items come before the first item that is `x` or more, so that item is
  at index `count below x in sorted xs` (counted from 0, as `at index` counts) and at position one more (counted from 1,
  as `at` and `Insert … at` count). When the count is `count of xs`, every item is below `x` and there is no such item.
- **Items equal to `x`** are not counted by `count below` and are counted by `count at most`. Their difference is how
  many times `x` is there.
- **The word `sorted` is a promise you make, not a step.** Nothing is sorted and nothing is checked (checking would
  cost the walk the search avoids). On a list that is not in order the answer is whatever the halving finds, the same
  answer Python's `bisect` gives for that list.
- **1,000 items take at most 11 comparisons**, a million take at most 21. `count of (x for each x in xs where x is below 20)`
  gives the same number on a sorted list by comparing every item.
- It searches a list (or a group), not a text, and `x` must be a value the items can be compared with.

### Counting every item in one pass: `count of each item in`

```thunder
Set words to ["tea", "eat", "tea", "ate", "eat", "tea"]
Set counts to count of each item in words
Say counts
Say counts at "tea"
Say counts at "pie" otherwise 0
Say counts sorted by value descending
Say count of each item in "banana"
```

This says `{tea: 3, eat: 2, ate: 1}`, `3`, `0`, `[[tea, 3], [eat, 2], [ate, 1]]`, and `{b: 1, a: 3, n: 2}`.

- **It gives a map** from each different item to how many times it is there. A text is counted letter by letter.
- **One pass.** Each item is looked at once, so 1,000 words take 1,000 steps. Asking `count of word in words` for
  every word looks at the whole list each time: 1,000,000 steps for the same map.
- **The order is the order first seen.** `tea` comes first because it was met first, not because it is the most common.
- **An item that was never seen has no entry.** `counts at "pie"` stops, as for any map. `counts at "pie" otherwise 0`
  gives `0` and adds nothing to the map.
- **Most common first:** `counts sorted by value descending`. Items with the same count stay in the order first seen.
  `the first 2 of (counts sorted by value descending)` gives the two most common, each as its item and its count.

## A queue: quick at both ends

A list is quick at its end: `Add x to xs` and `the last taken from xs` touch one item. Its front is slow. When the
first item leaves, every other item moves one place forward, so taking the first of 1,000 items moves 999 of them.
A line of people served in turn takes from the front every time: 1,000 people cost about 500,000 moves.

A **queue** holds items in a row, like a list, and is quick at both ends. Picture a ring of slots. The queue remembers
which slot holds its first item, so the first item can leave, or a new one can go in front, without anything else moving:

```
a list                                   a queue: a ring of slots
[ Ann, Ben, Cy ]                         slot   0    1    2    3    4    5    6    7
take the first:                               [ Ann, Ben, Cy,  . ,  . ,  . ,  . ,  .  ]
[ Ben, Cy ]      Ben and Cy each moved          ^ the first is here
                                         take the first:
                                              [  . , Ben, Cy,  . ,  . ,  . ,  . ,  .  ]
                                                     ^ the first is here now: nothing moved
                                         add Di to the front:
                                              [ Di,  Ben, Cy,  . ,  . ,  . ,  . ,  .  ]
                                                ^ one slot back (from slot 0 it goes round to slot 7)
```

```thunder
Set waiting to a queue of ["Ann", "Ben"]
Add "Cy" to waiting
Add "Di" to the front of waiting
Say waiting
Set next one to the first taken from waiting
Say "{next one}, then {waiting}"
Say the last taken from waiting
Say "{count of waiting} left: {first of waiting} to {last of waiting}"
```

This says `[Di, Ann, Ben, Cy]`, `Di, then [Ann, Ben, Cy]`, `Cy`, and `2 left: Ann to Ben`.

| Write | What happens | Items moved, in a queue of `n` items |
| --- | --- | --- |
| `an empty queue` · `a queue of xs` | a new queue: empty, or holding the items of `xs`, the first one at the front | each item of `xs` once |
| `Add x to q` | `x` goes to the back | none |
| `Add x to the front of q` | `x` goes to the front | none |
| `the first taken from q` · `Remove the first from q` | gives the front item and takes it out | none |
| `the last taken from q` · `Remove the last from q` | gives the back item and takes it out | none |
| `first of q` · `last of q` · `q at 2` · `q at index 1` · `count of q` | reads, and changes nothing | none |

"None" has one exception, which is why the cost is said as an average. The ring starts with 8 slots. When it is full
it is copied into one twice as big, and when three quarters of it are empty into one half as big. Each copy moves
every item once, and happens so rarely that a queue moves **fewer than two items for each add or take**, whether it
holds 30 items or 60,000. What the steps promise:

- **First in, first out; or last in, first out.** Add at the back and take from the front, and the items leave in the
  order they came. Take from the same end you add to, and the newest leaves first.
- **Items stay what they are.** A `7` and a `"7"` are two different items, and two equal items are both kept.
  A queue made from a list of whole numbers holds whole numbers: adding a text to it is refused before the program runs.
- **An empty queue stops** when an item is taken or read: `The queue is empty, so there is no first item to take.`,
  `An empty queue has no last item.` Ask first: `While q is not empty:`.
- **It reads like a list.** `count of q`, `q is empty`, `For each x in q` (front to back), `q contains x`, `q at 1`,
  `q at index 0`, `the sum of q`, `q sorted`, and `x * 2 for each x in q` work as on a list. `Say q` says the items
  front first, as a list would: `[Ann, Ben, Cy]`. `q as list` gives a new list with the same items.
- **It changes only at its ends.** `Insert x at 2 in q`, `Sort q`, `Remove x from q`, and `Set q at 1 to x` are
  refused. A queue has no longest length either: it holds whatever is added. For those, use a list (`q as list`).
- **A queue equals a queue** with the same items in the same order. A queue and a list are different kinds, and
  comparing them is refused before the program runs.
- **Two names, one queue.** After `Set other to q`, both names are the same queue: an item added through one is seen
  through the other. `a copy of q` is a new queue with the same items.
- **A turn** moves one item from one end to the other: `Add the last taken from q to the front of q`.
  `Add each of xs to q` adds every item at the back, in order. `Add each of xs to the front of q` puts each one in
  front in turn, so the last item of `xs` ends up first.
- **A list is still a list.** `the first taken from xs` on a list means what it always did, and costs what it always
  did. Nothing turns a list into a queue except `a queue of xs`.
- **The same everywhere.** A queue gives the same answers on the Thunder engine and in all six languages. It is
  Python's `collections.deque`: a translation reads `deque()` as `an empty queue`, `appendleft` as
  `Add … to the front of`, and `popleft()` as `the first taken from`. Python prints a deque as `deque([1, 2, 3])`, so
  a translation of `print(q)` says `"deque({q})"`.
- **As a kind**, write `queue` or `queue of whole numbers`: `waiting is queue of text`. (In a program with a record
  called `Queue`, that word is the record.)

## Use another file of your program

Put rules in one file, and use them in every program that needs them:

```thunder
Use "rules.thunder"
Use "shared/kinds.thunder"

When grown with rex:
  Say "{rex's name} is grown"
```

- The path is from the file that says it. `Use "rules.thunder"` is a file next to it.
- The file's records, data types, `To` blocks, and `Keep` values can be used here, and so can those of the files it uses. Its stored
  lists, screens, and endpoints can't yet.
- Using a file never runs it: what it says at the left edge, and its tests, are its own.
- Two files can't use each other, and a name can't come from two of the files you use (TC414).
- It works in all six languages, in React, and on the Thunder engine. `thunder run src/server.thunder` builds that file and the
  files it uses, so one project can hold a server and its screens.

## Open a file: a block that always closes it

Think of a library book: you take it out, you use it, and it always goes back. `Open file` takes the file out; the end
of the block puts it back, even when something goes wrong in between.

```thunder
Open file "log.txt" to write as log:
  Write "started" to log
  Write $2.50 to log

Open file "log.txt" to read as lines:
  Set line to next line of lines
  Repeat while line is not nothing:
    say line
    Set line to next line of lines
If this fails:
  say "The log could not be read: {error}"
```

- **`to write` starts the file again** (what was in it is replaced). `Write … to log` adds one line, shown the way
  `say` shows it. `to read` gives its lines in order: `next line of lines` is text, or `nothing` after the last one.
- **It closes once, always**: at the end of the block, after `Give`, after `Leave the loop`, and when a line inside
  stops the program. `Close log` closes it earlier. If closing fails too, you are told the first problem.
- **The file can't get away.** Outside the block the name means nothing, so a file can be read, written to, closed, or
  given to a function that receives one, and nothing else (TC221). Use after closing is found before anything runs:

```text
main.thunder, line 4: "log" was closed on line 3, so it can't be written to here.
  Move this line before line 3.  [TC220]
```

**Giving a file to a function.** The function says what it will do with it:

| `Receive log as …` | The function may | Afterwards |
| --- | --- | --- |
| `file to read` | read it | you still have it |
| `file to write` | write to it | you still have it |
| `file to write and close` | write to it; it is closed when the function ends | it is gone: using it again is refused |

Opening one file twice while it is written, or giving it twice to a function that writes to it, is refused (TC223).

**What this promises, and what it doesn't.** The promise is about this file, in this program, on the Thunder engine,
Python, TypeScript, C#, Java, Go, and Rust. Another program can still change or delete the file, two *different* paths
can name one file, and library code (`Use`) is outside it. A screen runs in a browser, where no file can be opened.

## Answer and call over HTTP

A program can answer requests, and call other services, in the same words Thunder uses when it reads an endpoint:

```thunder
A Habit has:
  Name is text
  Streak is whole number

Store habits as a list of Habit

When someone calls GET /habits:
  Give habits

When someone calls GET /habits/{wanted}:
  Receive wanted as text
  Set found to habits where name is wanted
  When found is empty:
    Stop with "No habit called {wanted}" and status 404
  Give found at 1

When someone calls POST /habits:
  Receive name as text
  Add a Habit with name name and streak 0 to habits
  Give the last of habits with status 201

Test "a new habit starts at 0":
  Expect calling POST /habits with name "run" to be a Habit with name "run" and streak 0
  Expect calling GET /habits/walk to fail with "No habit called walk"
```

`thunder run` starts answering on `http://127.0.0.1:8080` (`--port 9000` to change it) and lists the endpoints. It
answers one request at a time until you press Ctrl+C, and logs each one (`POST /habits -> 201`).

- **An endpoint** is `When someone calls <GET|POST|PUT|PATCH|DELETE> <path>:`, at the left edge. A `{part}` of the
  path is received like any input (`Receive wanted as text`); a path can't have the same `{part}` twice (TC203). When two
  endpoints fit a request, literal parts win over `{parts}` (`/habits/new` before `/habits/{wanted}`), then the first one written; tests choose the same one. Every other input comes from the query
  (`?name=walk`) or the JSON body (`{"name": "walk"}`). Each input is read by its kind, and an input with no kind is
  text. An input that is missing, or of the wrong kind, answers 400 and names it: `POST /habits needs name (text).`
- **Who is asking:** a cookie is a small note the browser keeps and sends back with each request.

  ```thunder
  When someone calls POST /sign-in:
    Receive name as text
    Set the cookie "session" to start session with name
    Give "Welcome"

  When someone calls GET /notes:
    Receive session as optional text from the cookie "session"
    When session is nothing:
      Stop with "Sign in first." and status 401
    Give saved notes with session
  ```

  An input `from the cookie "…"` is read from that cookie and nowhere else, because anyone can write an address or a body.
  `Remove the cookie "session"` ends it. Page scripts can't read the cookie (HttpOnly), other sites can't send it
  (SameSite=Strict), and away from this machine it travels only over https (Secure). A request that fails sets no cookie. Keep a
  random token in it, never a name: a person can change their own cookies. Checking the token is the program's own work.
- **The answer** is what it gives, as JSON written by kind, the same as a stored list: whole numbers as numbers,
  numbers and money as exact text (`"1.50"`), dates as `"2026-11-28"`, records as objects. `Give … with status 201`
  sets the status (200 to 299; 200 when not said).
- **Saying no:** `Stop with "…" and status 404` answers that status (400 to 599) with `{"problem": "…"}`. A Stop with
  no status is 400. A broken Never rule is 422. Any other failure is 500, and the program keeps answering. A path
  nothing answers is 404, and a method a path doesn't take is 405, each with a sentence.
- **Saved data** (stored lists) is saved after each request that finishes well. A request that doesn't (a Stop, a
  broken Never rule, or any other failure) changes nothing: the lists and the fields of their records are put back as
  they were before it, and nothing is saved. `calling …` in a test does the same.
- **Tests never open a port:** `calling GET /habits/walk` (with `with name "run" and …` for the other inputs) calls
  the endpoint directly. It gives what the endpoint gives, or fails with its message.

**Calling another service:**

```thunder
Set usd to the answer from GET "https://rates.example.com/usd" as Rate
Set receipt to the answer from POST "https://pay.example.com/charges" with charge as Receipt
Set page to the answer from GET "https://example.com/status"        # no "as": the answer's text
```

- `as Rate` reads the answer as a record (or `as list of Rate`), each field by its kind, exactly as a stored list's
  file is read. A field of the wrong kind says where: `The answer from GET …, "rate" should be a number, but it has
  "lots".` A field can also be another record, or a list (`Tags is a list of text`, `Drills is a list of Drills`). Without `as`, the answer is its text.
- `with <value>` sends the value as JSON, written by kind (not with GET, TC112). A record written in place needs parentheses around it:
  `with (a Charge with amount $5) as Receipt`.
- The program waits for the answer, up to 30 seconds. A service that can't be reached, or that answers with a status
  that isn't 2xx, is a failure in words (TC510) that `If this fails:` can handle:
  `GET https://… answered 404: {"problem":"No rate"}`, `… could not be reached (nothing is answering there).` Only
  `http://` and `https://` addresses are called, also after a redirect.
- **Targets:** Python, compiled TypeScript, and the Thunder engine answer and call the same way, with the same
  statuses and the same bytes. Other targets refuse it for now (TC411). Only the standard library is used (Python's
  `http.server` and `urllib`, Node's `http` and `fetch`). Calls can sign in to the service (see Secrets below). Not
  yet: answering over HTTPS (put a proxy in front), and streaming.

## Secrets

A key, a token, or a password a program needs is a **secret**. Thunder reads it from the environment while the
program runs, sends it only where the program says, and refuses everything that could show it:

```thunder
Set key to the secret "PAYMENT_KEY"

Set receipt to the answer from POST "https://pay.example.com/charges" with charge using key as Receipt
Set usd to the answer from GET "https://rates.example.com/usd" using key in header "X-Api-Key" as Rate

When someone calls POST /hooks/paid:
  Receive token as text
  Set expected to the secret "WEBHOOK_TOKEN"
  When token is not expected:
    Stop with "Not signed" and status 401
```

- **Where it comes from:** `the secret "PAYMENT_KEY"` reads the environment variable `PAYMENT_KEY`. Its name is
  written out, so the program lists every secret it uses. A secret that is not set, or set to nothing, stops the
  program and names it (TC511): `The secret "PAYMENT_KEY" is not set. Set the environment variable PAYMENT_KEY where
  the program runs (never in the program itself).` It is read each time the line runs.
- **Sending it:** `using key` sends it as the call's sign-in (`Authorization: Bearer …`); `using key in header
  "X-Api-Key"` sends it in the header named. A call that sends a secret is not redirected: it fails with the 3xx
  status, so the secret only goes to the address the program names. If a service quotes the secret back in a
  problem, the message says `[secret PAYMENT_KEY]` instead.
- **Comparing it:** `key is expected` and `key is not "…"` compare with text or another secret, in a time that does
  not depend on how much of it matched.
- **Everything else is refused (TC307):** saying it, putting it in text (`"{key}"`), adding or joining it,
  converting it (`key as text`), any other operation on it (`the length of key`), sending it as a call's data
  (`with key`), stopping with it, an endpoint giving it back, and a test's `Expect key to be …` (a failing test shows
  both sides; `Expect key is …` is fine). A secret can be kept in a list and handed to a function. Records and stored
  lists can't hold one, so it is never saved.
- **If it is shown anyway** (a Python library through `Use` printing what it was given), it reads `[secret
  PAYMENT_KEY]`, never its value.
- **Targets:** Python, compiled TypeScript, and the Thunder engine, the same way. Other targets refuse it for now
  (TC411). In the browser (the playground), no secret is set.

## Drafts with holes

Not sure yet what goes somewhere? Leave a hole: `?`, or `?number`, `?money`, `?Habit` with the kind written right
after it. A program with holes is a draft. Thunder checks everything around the holes, then says what each one
needs and what you already have that fits. It never chooses for you.

```thunder
To line total:
  Receive price as money and quantity as whole number
  Give ?money
```

```
main.thunder, line 3: This is a hole: it needs money, and Thunder won't choose it for you. Fill it in before the program can run.
  Here, money could come from: price (input).  [TC120]
thunder check: a draft with 1 hole to fill in, and nothing else to fix.
```

- **What it needs.** The kind you write after `?`; without one, the kind expected where the hole stands (a
  function's input, a record's field); otherwise any value.
- **What fits.** Inputs, values set earlier, kept values, stored lists, and functions that give that kind, by name.
  Only what really is that kind: a whole number can stand for a number, not the other way round, and money is not
  a number.
- **Nothing else breaks.** A hole has its kind, so the rest of the line is checked as if it were filled in.
- **A draft never runs.** `thunder run`, `thunder test`, and `thunder build` stop and say how many holes are left.
  A problem next to a hole is still a problem, and the summary counts the two apart.
- **For tools.** `compileCore` gives `holes` (each TC120 diagnostic, with `hole: { col, needs, written, available }`)
  and `draft` (true when holes are the only problems); `thunder check --json` includes the same `hole` data.

## Templates from data: let the data shape the function

How a function is shaped follows from the data it takes. That is the template step of the Design Recipe in
*How to Design Programs* (Felleisen, Findler, Flatt, Krishnamurthi). `thunder template` writes that shape from a data
definition, with holes where the answers go. You fill them in; Thunder never does.

```
$ thunder template main.thunder Tree --name total --gives number
```

```thunder
To total:
  Receive tree as Tree
  Depending on tree:
    Leaf:
      Give ?number
    Branch:
      Set left to tree's left
      Set value to tree's value
      Set right to tree's right
      Set left result to total with left
      Set right result to total with right
      Give ?number
```

| The data is | The template has |
|---|---|
| atomic: number, whole number, text, money, yes/no, date | the input and a hole |
| a record (`A Customer has:`) | one `Set` line per field |
| either/or (`A Payment is one of:`) | `Depending on`, one case per alternative, each with its own fields |
| recursive (a field of the same data type, or a list of it) | a call to the function itself for that part (`For each child in children:` for a list) |

- **Checked before you see it.** Added to the file, the template is a draft whose only problems are its holes; it
  says so, with the count. `thunder check` then says what each hole needs and what already fits (`left result`,
  `value`).
- **Options.** `--name` names the function (by default `handle <data type>`); `--gives <kind>` gives every hole that
  kind (`?number`); `--write` adds the template to the end of the file, and writes nothing if that would cause a
  problem, for example a function with the same name already there; `--json` gives the data below.
- **The same every time.** The same definition and options give the same text, character for character.
- **Other data types.** A field of another data type (`Home is Address`) is taken out like any field, and the command
  says which data types are used, so you can ask for their templates too.

From code: `templateOf(source, "Tree", { name, gives })` from `@skillstech/thunderlang/program` returns the text and
the shape as data (`thunder-template-v1`): the form (`atomic`, `compound`, `alternatives`), whether it is recursive,
each case with its fields (name, kind, the value it is taken out into, whether it recurses), the other data types it
uses, and the check (`draft`, `holes`, `problems`).

## Values that may be nothing: ask, then use

`optional money` means "an amount, or nothing". Nothing can't be added, so ask first. After that, Thunder knows:

```thunder
A Order has:
  Total is money
  Discount is optional money

To charge with order as Order:
  Give order's total when order's discount is nothing
  Give order's total - order's discount     # here the discount is there
```

Without the first `Give`, the last line is refused (TC305) and says what to do. What counts as asking: `is nothing` and
`is not nothing` (or `exists`) in `When`, `Give … when`, `Stop … when`, `While`, and on the left of `and` / `or`; comparing with
`is` a value that is there (`d is $5`); and setting it (`Set d to $0`).

Thunder forgets what it knew when that could have changed: the name is set again, a loop may have set it, or, for a
field (`order's discount`), the field is set or a function is called, because the function may hold the same order.

### `thunder check --strict`: what if it fails?

`thunder check` finds mistakes. `--strict` also finds silence: places where the program can stop and nothing says what
happens then. It is off unless you ask, so a program that was fine stays fine.

| Code | Example | What to write |
| --- | --- | --- |
| TC601 | `order's discount is more than $1`, when the discount may be nothing | ask first |
| TC602 | `t as whole number`, `prices at "tea"`, opening a file, calling a service | `If this fails:` under the step, or `… otherwise $0` |
| TC603 | the main program calls a function that can `Stop with` | `If this fails:` under the call |
| TC604 | `larger with $5 and "tea"`, when `larger` compares its two inputs | kinds that work together |

A function that names no kinds (`To larger with one, two:`) works with numbers, money, dates, and text. Strict mode
checks it again with the kinds each call gives, so one `larger` serves them all and a mix is still caught.

Three different things can go wrong, and Thunder keeps them apart: a value that is **missing** (`nothing`), a request
your own rules **refuse** (an alternative such as `Declined with reason as text`, or `Stop with`), and a step that
**fails** while running (TC5xx). Strict mode sees what is written in the program. It does not know what library code does.

## Dates and the calendar

```thunder
Set start to date "2027-01-31"
Say 3 days after start                 # 2027-02-03
Say 1 month after start                # 2027-02-28
Say 2 weeks before start               # 2027-01-17
Say days from start to date "2027-03-01"   # 29
Say start's weekday                    # Sunday
```

Steps are days, weeks, months, or years, `after` or `before` a date. A date's parts are its `day`, `month`, `year`, and `weekday`.

**A month later is the same day of the month**, or the last day when the month is shorter. That makes one thing easy to get
wrong. Follow a bill that is due on the 31st:

```text
 from the answer before:   Jan 31 ─▶ Feb 28 ─▶ Mar 28 ─▶ Apr 28      the 31st is lost for good
 from the first date:      Jan 31 ─▶ Feb 28
                           Jan 31 ────────────▶ Mar 31
                           Jan 31 ───────────────────────▶ Apr 30     right every time
```

So keep the first date, and count from it: `n months after start`, with n = 1, 2, 3.

- `days from start to due` is below 0 when `due` is earlier.
- A date has no time and no time zone. `today` is the day where the program runs.
- The years go from 1 to 9999. A step outside them stops the program (TC505).

## Open what a library opens: closed for you

A database connection is like the library book, too: someone has to give it back. `Open … as` works with anything a library
opens, and the end of the block closes it:

```thunder
Use sqlite3 as sqlite

To paid so far with path as text:
  Open sqlite.connect(path) as shop:
    Set row to shop.execute("select sum(amount) from payments").fetchone()
    Give row at 1
```

It is closed at the end of the block, after `Give`, after `Leave the loop`, and when a line fails. You are told the first
problem, even if closing fails as well.

- **Inside the block**, use it with a dot, or give it to another call of its library. It can't be kept, given back, or given to a
  Thunder function (TC221), and you don't close it yourself (TC220).
- **What it answers** is yours to keep. Some answers only work while the connection is open, such as a cursor you have not
  read yet. Thunder can't see that, so read them inside the block.
- **It has to have something that closes it**: `close()` in Python, JavaScript, and Java (`AutoCloseable`), `Dispose` in C#, `Close` in
  Go. A Python block (what Python opens with `with`), such as a transaction, works too: it is told whether the steps worked, so it can
  save or undo. Otherwise the program stops at that line and says so. Saving is still yours to do: closing a Python database connection without
  `commit()` drops what was not saved, as in Python.
- **Not in Rust**, where a library gives only plain values. A JavaScript package that closes later (with a promise) is told to close,
  and the program does not wait for it.

## Problems and failures

The checker reports problems before anything runs, each with a line and a stable code:

```text
main.thunder, line 1: I don't know what "xs" is.
  Set it first (Set … to …), receive it, or check the spelling.  [TC201]
```

While running, a failure names the Thunder line, and the lines that led to it:

```text
main.thunder, line 3 (reached from line 6): You divided by zero.  [TC501]
```

A method written as in Python or JavaScript on a Thunder value is answered with the Thunder words for it (after
2.8.1). `thunder check --json` gives the exact place (`span`: columns from 1, the end not included) and a `fix`
that replaces just that call; the editor offers the same fix:

```text
main.thunder, line 2: Thunder values have no methods after a dot, so "count" can't be called on "guests" (a list of text).
  Write: the count of "kim" in guests  [TC402]
```

It knows `count`, `upper`/`toUpperCase`, `lower`/`toLowerCase`, `strip`/`trim`, `startswith`/`startsWith`,
`endswith`/`endsWith`, `includes`, and `append`/`push` (a line of its own: `Add "milk" to cart`). Anything else after
a dot is a library's (`Use`), as before.

| Codes | Meaning |
| --- | --- |
| TC1xx | the line does not fit the grammar (indentation, missing words) |
| TC113–TC117 | a record or a call written as a block: a line that is not `name: value`, a name given twice, an unknown or missing input, or no record or call to give the lines to |
| TC2xx | names: unknown names, fields, records |
| TC3xx | kinds of values that cannot do what the line asks |
| TC4xx | where a statement is allowed (functions, records, `Use`, and tests at the left edge) |
| TC405 | a Python module (`Use`) in a program compiled to a language other than Python |
| TC408 | an npm package (`Use "…" from npm`) in a program compiled to a language other than TypeScript |
| TC409 | a .NET library (`Use "…" from .NET` or `from NuGet`) in a program compiled to a language other than C# |
| TC410 | a stored list (`Store … as a list of …`) in a program compiled to a language other than Python, TypeScript, Go, or Rust (the Thunder engine runs it too) |
| TC218 | `with status` / `and status` outside an endpoint |
| TC411 | an endpoint, a call to another service, or a secret in a program compiled to a language other than Python or TypeScript (the Thunder engine runs it too) |
| TC412 | A library needs its own compilation target |
| TC413 | Two versions of one library in the same program |
| TC307 | a secret where it could show or leave the program: said, put in text, converted, sent as data, given back by an endpoint |
| TC120 | a hole (`?`, `?number`) in a draft: the program does not run until it is filled in (see *Drafts with holes*) |
| TC121 | a `Needs` or `Promise` line that is not at the top of a function, or whose condition Thunder can't read (see *Needs and Promise*) |
| TC118, TC119 | a line in a `Screen` that a screen can't show, or `Receive` / `Remember` below what it shows |
| TC215 | `Depending on` leaves out an alternative of the data type, and has no `Otherwise` |
| TC220–TC223 | an open file, or what a library opened: used after it was closed, kept somewhere, used in a way it was not lent for, closed or open twice |
| TC601–TC604 | only with `--strict`: where the program can stop and nothing says what to do then |
| TC216 | a field only some alternatives have, read where the alternative is not known |
| TC217 | an alternative the data type does not have, or a value built without saying which alternative it is |
| TC212–TC214 | screens: an unknown screen, an input changed by the screen that receives it, an input missing or unknown |
| TC412 | a Java, Go, or Rust library in a program compiled to another language |
| TC413 | one program asks for two versions of one package |
| TC414 | a file that another one uses (`Use "rules.thunder"`) was not found, has problems, or uses that one back |
| TC406, TC407 | screens built for a target other than React (or React with no screen), and a step that can't run on a press |
| TC501 | divided by zero |
| TC502 | nothing used where a value was needed |
| TC503 | a missing map entry or list position, or a name whose `Set` line has not run |
| TC506 | values of different kinds mixed while running |
| TC507 | `Stop with` |
| TC508 | library code used through `Use` failed (`Python code used by this line failed: …`, or `JavaScript code …`) |
| TC510 | a call to another service failed: it could not be reached, or it answered with a status that isn't 2xx |
| TC511 | a secret the program reads (`the secret "PAYMENT_KEY"`) is not set where it runs |
| TC512 | a function called itself more than 997 calls deep: it has no step that answers without calling itself, its calls never get closer to that step, or a long count is better written as a loop |

### A crash in your own app

Your app calls the code Thunder built, something fails, and the log is in Python's, JavaScript's, C#'s, Java's, Go's, or Rust's
words. Save it, and ask where that is in your Thunder file:

```sh
thunder where crash.txt            # or: my-app 2>&1 | thunder where -
```

```text
You divided by zero.
  at          Shop.thunder, line 7   Give total / length of order's prices
  called from Shop.thunder, line 10  Give average with order
  called from app.py, line 3 (your code)
```

Run it in the folder that has `generated/`, or name the folder with `--built`. Nothing is run, and the log stays on your computer.

A log from a server works when the same build is on your computer. When something doesn't fit, it says `Not certain` and why, and
ends with exit code 1: the Thunder file has changed since it was built, the crash came from another build, or two builds could be
the one. It never guesses a line. `--json` gives the same as data.

In C#, Java, and Rust, an error nobody caught starts with its Thunder line already.

## Libraries

Thunder uses the libraries of the language it compiles to. It does not rebuild them, and it never swaps one library
for another: a program that uses a library is built only for the language that library belongs to.

| Library | Written | Built for |
| --- | --- | --- |
| Python module | `Use csv as csv` (or `Use csv from Python as csv`) | Python, the default target (TC405 elsewhere) |
| npm package | `Use "date-fns" from npm as dates` | TypeScript, `--target typescript` (TC408 elsewhere) |
| .NET type | `Use "System.IO.Path" from .NET as paths` | C#, `--target csharp` (TC409 elsewhere) |
| NuGet package | `Use "<type>" from NuGet "<package>" version "<v>" as <name>` | C#, `--target csharp` (TC409 elsewhere) |
| Java class | `Use "java.util.UUID" from Java as ids` | Java, `--target java` (TC412 elsewhere) |
| Maven package | `Use "<class>" from Maven "<group>:<package>" version "<v>" as <name>` | Java, `--target java` (TC412 elsewhere) |
| Go package | `Use "strings" from Go as texts` | Go, `--target go` (TC412 elsewhere) |
| Go module | `Use "github.com/google/uuid" from Go version "v1.6.0" as uuids` | Go, `--target go` (TC412 elsewhere) |
| Part of Rust | `Use "f64" from Rust as floats` | Rust, `--target rust` (TC412 elsewhere) |
| Rust crate | `Use "strsim" from Cargo version "0.11.1" as similar` (or `from crates`, as 2.6.2 wrote it) | Rust, `--target rust` (TC412 elsewhere) |

What a library gives back that has no Thunder kind (a Python `timedelta`, a Java `UUID`) stays a library value. Call its
own methods with a dot, in the task that got it: `Set id to ids.randomUUID()`, then `id.version()`. Rust is the
exception: there, only plain values cross.

### Python libraries

Your own Python file works too, next to the Thunder file or in the project's folder: `Use prices as prices` reads `prices.py`. A module that
comes with Python wins over a file of yours with the same name.

`Use <module> as <name>` gives a program the Python ecosystem. Thunder uses those libraries. It does not
rebuild them.

```thunder
Use csv as csv
Set rows to csv.DictReader(the lines of text) as list
For each row in rows:
  say "{row's name}: {row's amount as money}"
```

Code reached through `Use` is Python. Thunder's rules (exact money, positions from 1) apply to Thunder values,
not inside the library. A failure inside the library is reported against the Thunder line that called it (TC508).

### npm packages

Install the package in the project the usual way (`npm install date-fns`), then name it in quotes and give it a name
to use in Thunder:

```thunder
Use "date-fns" from npm as dates

Set start to date "2026-11-27"
Say dates.format(dates.addDays(start, 3), "yyyy-MM-dd")    # 2026-11-30
Say dates.isWeekend(start)                                 # no
```

Run it with `thunder run --target typescript`, or set `target = "typescript"` under `[build]` in `thunder.toml`.
Scoped packages (`"@scope/name"`), paths inside a package (`"lodash/fp"`), and Node's built-ins (`"node:path"`) work
the same way.

- **What crosses the boundary.** Going in: whole numbers and decimals become JavaScript numbers, money becomes its
  amount, text, yes/no, and `nothing` (null) stay as they are, lists become arrays, records and maps with text keys
  become plain objects, and dates become a `Date` at local midnight. Coming back: a JavaScript number becomes the
  exact decimal it is written as (`0.07` stays `0.07`, so `0.07 + 0.01` is exactly `0.08`), arrays become lists, and
  plain objects become maps. Anything else (a `Date`, a class instance) stays a library value you can hand back to
  the package.
- **A package that is one function** (`module.exports = function …`) is called as `.default`:
  `Use "is-odd" from npm as odd`, then `odd.default(3)`.
- **One step after another.** Thunder Core does not wait for promises. A function that gives back a promise is
  refused in words (TC508); use the package's function that answers straight away.
- **Failures** inside the package are reported against the Thunder line that called it: `JavaScript code used by
  this line failed: RangeError: …` (TC508). A name the package does not have is TC508 too.
- **Types.** Package values are typed `any` in the generated TypeScript, and `npm_packages.d.ts` declares each
  package, so `tsc --strict` passes even for a package that ships no types.


### .NET types and NuGet packages

A type from .NET itself needs nothing installed; a type from a NuGet package names the package and its exact version,
so every build gets the same code:

```thunder
Use "System.IO.Path" from .NET as paths
Use "Humanizer.NumberToWordsExtension" from NuGet "Humanizer.Core" version "2.14.1" as words

Say paths.Combine("reports", "trades.csv")    # reports/trades.csv
Say words.ToWords(1234)                       # one thousand two hundred and thirty-four
```

Run it with `thunder run --target csharp`, or set `target = "csharp"` under `[build]` in `thunder.toml`. The package is
added to the generated project, and `dotnet` downloads it on the first build.

- **What you call.** A public static method or property of the type, by its .NET name: `paths.Combine(…)`,
  `math.PI`. Extension methods are static methods of their class (`Humanizer.NumberToWordsExtension`).
- **Which overload.** The one whose parameters every value fits, preferring the closest fit: a whole number fits
  `int` before `long` before `decimal` before `double`; a decimal number fits `decimal` before `double`. No fit is
  TC508, listing what the method takes.
- **What crosses the boundary.** Going in: numbers as above, money as its amount, text as `string`, yes/no as `bool`,
  `nothing` as `null`, lists as arrays or lists of the parameter's type, dates as `DateTime` at midnight. Coming
  back: whole numbers from any integer type, the exact decimal from `decimal`, and from `double` the decimal it prints
  as (`Math.Sqrt(2)` is `1.4142135623730951`); arrays and lists become lists. Anything else stays a library value you
  can hand back.
- **Culture.** A program that uses .NET libraries runs with the `en-US` culture on every machine, so words and dates
  a library writes are the same everywhere.
- **Failures** inside .NET are reported against the Thunder line that called it, with the real cause:
  `.NET code used by this line failed: …` (TC508). Every other target refuses a .NET library (TC409).

### Java classes and Maven packages

A class that comes with Java needs nothing installed. A class from a Maven package names the package and its exact version:

```thunder
Use "java.lang.Math" from Java as math
Use "org.apache.commons.codec.digest.DigestUtils" from Maven "commons-codec:commons-codec" version "1.19.0" as digests

Say math.max(3, 7)               # 7
Say digests.sha256Hex("a")       # ca978112ca1b…
```

- **What you call.** A public static method or constant of the class, by its Java name; `new` makes one
  (`builder.new("ab")`). A class inside a class is written with a dot. The overload whose parameters every value fits best
  is called; no fit is TC508, listing what the method takes.
- **What crosses the boundary.** Whole numbers fit any number type that holds them exactly; decimals fit `double`,
  `float`, and `BigDecimal`; money is its amount; lists, maps, sets, dates (`LocalDate`), and `nothing` (`null`) cross both
  ways. An `Optional` is its value or `nothing`. A `double` comes back as the decimal it prints as.
- **The same everywhere.** A program that uses a Java library runs with the US locale on every machine.

### Go packages and modules

```thunder
Use "strings" from Go as texts
Use "github.com/mattn/go-shellwords" from Go version "v1.0.12" as words

Say texts.ToUpper("ça va")           # ÇA VA
Say words.Parse("a \"b c\" d")       # [a, b c, d]
```

- **What you call.** A function, constant, or variable the package exports, by its Go name. A name it does not have, a
  type, and a function that works for any type (a generic one) are refused at the Thunder line when the Go is built.
- **What crosses the boundary.** As for Java. A function that also gives back an `error` stops the line with its words
  (TC508) when there is one; several answers come back as a list. Go gives a map's keys in no order, so they are put in order.

### Rust crates

```thunder
Use "strsim" from Cargo version "0.11.1" as similar

Say similar.levenshtein("kitten", "sitting")    # 3
```

`from crates` means the same as `from Cargo`. When the crate and its Rust name differ, write both: `Use "percent_encoding" from Cargo "percent-encoding" version "2.3.2" as …`.

Rust cannot look at a function while a program runs, so this is narrower than the others: a function can be called when
it takes and gives plain numbers, yes/no, text, lists, maps, and `Option` or `Result` of those (up to six inputs). A function
with a trait, a struct, or a type to fill in is refused at the Thunder line when the Rust is built. `Err` stops the line
with its words (TC508), and so does a panic.

### Getting packages, and keeping them the same

When a Java, Go, or Rust package is not on the computer yet, `thunder run` and `thunder test` get it with that language's
own tool (Maven, Go, or Cargo), and `dotnet` restores a NuGet package. That downloads and runs code from the internet, so
choose libraries you trust. After the first run, runs need no network.

**Offline (`THUNDER_OFFLINE=1`).** Nothing is downloaded and no network request is made: packages come only from what
this computer already has (Maven's own folder with `mvn -o`, Cargo's cache with `--offline`, the NuGet packages folder
with the vulnerability check off, and for Go the module cache with `GOPROXY=off` once the lock file holds `go.sum`; with
no Go lock yet, an offline run stops). A package that is not there stops the run,
says which one, and prints the command that gets it (`mvn … dependency:copy-dependencies`, `go mod tidy`,
`cargo fetch`, or `dotnet restore`). Thunder never runs `pip`: a Python module that is not installed stops the run
before anything runs, at its `Use` line, with the `python3 -m pip install …` command (TC508).

The first run that works writes a lock file next to your program. Keep it with your code:

| File | What it holds | What it stops |
| --- | --- | --- |
| `thunder-java.lock.json` | the SHA-256 of every jar | a jar whose contents are different is refused |
| `thunder-go.lock.json` | `go.mod` and `go.sum` | another version, or a different download of the same one |
| `thunder-rust.lock.json` | `Cargo.lock` | another version, or a different download of the same one |

- **The lock is what counts.** It is put into the build folder before every build, so the build folder can be deleted
  and built again offline, and an older build folder never wins over a newer lock.
- **Programs sharing a folder** share its lock file, with one entry per set of packages; runs at the same time each keep
  their own entry. An entry no program asks for any more is kept, and not used.
- **A damaged lock is never replaced.** A lock file that is cut short, is not JSON, has another schema, or cannot be read
  stops the run before anything is built, says why, and is left byte for byte as it was. Put it back from version
  control (`git checkout -- thunder-rust.lock.json`), or start a new one on purpose: rename it (to
  `thunder-rust.lock.json.damaged`, for example) and run again. A lock is written in one step (a temporary file, then
  renamed), so a run that is stopped never leaves half of one.

What Thunder pins and what the language's own tool pins:

| Target | Pinned by Thunder | Managed by the language's own tool |
| --- | --- | --- |
| Python | nothing: Thunder writes no requirements file | the modules installed for that Python (`pip`, a virtual environment) |
| TypeScript | nothing: the `package.json` it writes names no packages to install | `npm` packages you install yourself (`node:` modules come with Node) |
| C# | the exact NuGet version you write (`version "2.14.1"`) | what that package needs, resolved by `dotnet restore` (no lock file) |
| Java | the exact Maven version, and the SHA-256 of every jar (lock file) | Maven resolves what the package needs |
| Go | the exact module version, and `go.mod` and `go.sum` (lock file) | Go's module cache |
| Rust | the exact crate version (`=0.11.1`), and `Cargo.lock` (lock file) | Cargo's registry cache |

Two versions of one package in one program are refused (TC413).

**Examples that run with no account and no paid service:** `examples/libraries/python` (modules that come with
Python) and `examples/libraries/rust-offline` (a small crate kept in the example's `vendor` folder, which Cargo reads
in place of crates.io through `.cargo/config.toml`, so it builds with no network at all):

```sh
cd examples/libraries/python && thunder run main.thunder && thunder test main.thunder
cd examples/libraries/rust-offline && THUNDER_OFFLINE=1 thunder test main.thunder
```

### A library on the wrong target

A library belongs to one language. Built for another target, the program is refused before anything is written, at its
`Use` line, with the target that can use it:

```text
main.thunder, line 2: "strsim" is from a Rust crate, and this program is compiled to Python, which cannot use it: it needs --target rust.
  Build for Rust to use it: --target rust, or target = "rust" under [build] in thunder.toml. Thunder never swaps in a different library.  [TC412]
```

`thunder check --target python --json` gives the same, with the import, where it is, the selected target, and the one
that can use it, for TC405, TC408, TC409, and TC412:

```json
{ "code": "TC412", "line": 2, "col": 5, "length": 8, "import": "strsim", "target": "python", "alternative": "rust" }
```

In the editor (`thunder lsp`, and the VS Code extension), a project whose `thunder.toml` names its target (`target = "go"`
under `[build]`) shows the same problem under the library's name as you type. Without a target in `thunder.toml`, the
editor does not guess one.

## Step through a run: the Time Machine

Record a run, then step forward and back through it, one statement at a time, with the real values:

```sh
thunder run shop --record run.json     # runs it on the Thunder engine and saves every step
thunder replay run.json                # Enter or n: next · b: back · j 7: jump · q: quit
thunder replay run.json --step 3       # one step
thunder replay run.json --json         # the whole recording, as data
```

```text
⏱ Step 3 of 6 · src/main.thunder, line 10 · in the program
  Set fee to delivery fee with total
  Calls "delivery fee" (steps 4–5), then:
  fee: → $0.00

⏱ Step 4 of 6 · src/main.thunder, line 3 · inside "delivery fee"
  When total is at least $20:
  → yes
```

Each step shows the line, which values changed (before → after, as the program would print them), what it printed,
what a function gave back, and for a choice which way it went ("yes", or "no, so the Otherwise steps"). A recording is
made on the Thunder engine, so programs that call external libraries (`Use`) cannot be recorded. It replays what happened:
going back shows an earlier moment and never undoes anything the program did. A recording stops growing after 20,000
steps (and says so); the program still runs to the end. The format is `thunder-time-machine-v1`.

## Step through a program: thunder debug

`thunder debug` runs a program once, then lets you move through what it did, forward and back. Think of a video: the
game was played once, and you can pause, rewind, and look closely as often as you like.

```sh
thunder debug Ship.thunder                                  # the whole program
thunder debug Ship.thunder --with "delivery fee with $25"   # one rule, with your inputs, and nothing else
thunder debug Ship.thunder --target python                  # the compiled Python as it really ran (or typescript)
```

```text
Step 3 of 8 · Ship.thunder, line 9 · in the program
     7  Set total to $12.50
     8  For each extra in [$1, $2]:
  ▶  9    Increase total by extra
    10  Set fee to delivery fee with total
    11  say "Delivery: {fee}"

    total = $12.50
    extra = $1.00

  This line:
    total: $12.50 → $13.50
```

The values are the ones just before the line runs; "This line" is what it then does.

| Type | What happens |
| --- | --- |
| Enter | the next line; a function this line calls runs without stopping |
| `in`, `out` | into the function this line calls; on to the end of this one |
| `b` | back one line |
| `stop 9`, `stop 9 when extra is 2` | stop when line 9 is about to run (only when a name holds a value) |
| `go`, `bg` | on, or back, to a line you chose to stop at |
| `w`, `t` | which functions are open; the whole run on one screen |

**Going back repeats nothing.** Moving only looks at the recording: no request, payment, or file is touched again. The
first run is real, though: a whole program does what it normally does, once. With `--with`, only that rule runs, and a
rule that could reach a file, a service, a secret, or a library is refused with the line that would do it.

**The compiled code.** With `--target`, Thunder compiles the program, runs the Python or TypeScript itself, and shows it
as Thunder lines. The program is compiled fresh each time, so an old build is never shown as a new one. In Python and
TypeScript the steps and values are the same as on the Thunder engine; Thunder's tests compare them.

**Keeping a run.** `--save run.json` keeps which lines ran, without the values, so that it is safe to pass on.
`--show-values` keeps the values too. `thunder debug run.json` opens a saved run again. A recording stops growing after
20,000 steps and says so.

**In VS Code**, press F5 in a `.thunder` file, or choose *Thunder: Step Through One Rule…*. Other editors can start
`thunder debug --adapter`, which speaks the Debug Adapter Protocol.

## Run without Python: the Thunder engine

```sh
thunder run --engine thunder          # run the program on the Thunder engine: no Python needed
thunder test --engine thunder         # run every Test block the same way
```

The Thunder engine runs the same checked program the Python compiler uses, so a program means the same thing on
both: the same output, the same errors (code, words, line, and "reached from"), and the same exit status. Every
program in Thunder's Core tests runs on both engines, and the results must match, or the tests fail.

- **Python stays the default** and the production backend: `thunder run` and `thunder build` still compile to
  Python, and the generated Python runs without Thunder.
- **A program that uses an external library is refused** on the Thunder engine, with the module and the line, before
  anything runs. Thunder never imitates a library: `Use csv as csv` means Python's `csv`, so that program runs with
  Python.
- Calls can go as deep as on Python (about a thousand), and a program that goes deeper stops at the same call with
  the same message.

## Compile to TypeScript

The same program, compiled to TypeScript and run on Node:

```sh
thunder build --target typescript     # generated/typescript/: one .ts per file, the runtime, its types, tsconfig.json
thunder run --target typescript       # run the compiled TypeScript
thunder test --target typescript      # run every Test block as TypeScript
```

Or set it for the project in `thunder.toml`: `target = "typescript"` under `[build]` (output goes to
`generated/typescript` unless `output` says otherwise).

- **The same meaning.** Every Core test program runs three ways: compiled to Python, on the Thunder engine, and
  compiled to TypeScript. The output, every error (its code, its words, its line, and "reached from"), and the exit
  status must be the same, or the tests fail. The runtime written next to the TypeScript (`thunder_runtime.mjs`) is
  the Thunder engine's own value code, so exact numbers, money rounded half away from zero, positions from 1, and yes/no checks
  are not reimplemented a third time.
- **Readable, typed, erasable.** Plain exported functions, records, and kept values; every line ends with
  `// thunder:N`. The code uses only types Node can strip, and `tsc --strict` accepts it (`tsc -p generated/typescript`).
  Values whose kind Thunder checks while running are typed `any`.
- **How it runs.** Node 23.6 and newer run TypeScript directly; Node 22.6 needs `--experimental-strip-types`, which
  Thunder adds. On an older Node, Thunder removes the types with the `typescript` package if it can find it (in the
  project or next to Thunder); otherwise it says what to install. `thunder build` needs neither.
- **No Python modules.** A program that uses `Use csv as csv` is refused for this target before anything is written
  (TC405): Python modules exist only for Python, and Thunder never swaps in a different library.
- **npm packages.** `Use "date-fns" from npm as dates` works on this target only; see "Libraries".

## Compile to C#

The same program, compiled to C# and run on .NET (8 or newer):

```sh
thunder build --target csharp     # generated/csharp/: one .cs per file, ThunderRuntime.cs, Program.cs, ThunderProgram.csproj
thunder run --target csharp       # build it with dotnet and run it
thunder test --target csharp      # run every Test block as C#
```

Or set it for the project in `thunder.toml`: `target = "csharp"` under `[build]`. The output is an ordinary console
project: `dotnet run --project generated/csharp` runs it without Thunder (`-- test` runs the tests).

- **The same meaning.** Every Core test program also runs compiled to C#, and the output, every error (its code, its
  words, its line, and "reached from"), and the exit status must be the same as on Python, the Thunder engine, and
  TypeScript, or the tests fail. `ThunderRuntime.cs` (base class library only) is a line-by-line port of the engine's
  value code: exact decimals on `BigInteger` (not .NET's 28-digit `decimal`), money rounded half away from zero, positions from 1,
  strict yes/no, and the same words for every error.
- **Readable.** One static class per Thunder file, a static method per function (an input with a default gets an
  overload), records with their Never rules, and every line ends with `// thunder:N`. Values whose kind Thunder checks
  while running are `object`.
- **How it runs.** `thunder run` and `thunder test` build with the .NET SDK (`dotnet build`) and run the result. Without
  the SDK, Thunder says what to install (exit 2); `thunder build` still writes the C#. Programs run on a thread with a
  deep stack, so calls nest as deep as they can in Python.
- **No Python modules.** A program that uses `Use csv as csv` is refused for this target before anything is written
  (TC405).
- **.NET types and NuGet packages.** `Use "System.IO.Path" from .NET as paths` works on this target only; see "Libraries".


## Compile to Rust

The same program, compiled to Rust:

```sh
thunder build --target rust     # generated/rust/: one .rs per file, main.rs, thunder_runtime.rs, Cargo.toml
thunder run --target rust       # build it with cargo (offline) and run it
thunder test --target rust      # run every Test block as Rust
```

Or set it for the project in `thunder.toml`: `target = "rust"` under `[build]` (output goes to `generated/rust`
unless `output` says otherwise). The output is an ordinary Cargo project: `cargo run --offline --manifest-path
generated/rust/Cargo.toml` runs it without Thunder (`-- --tests` runs the tests).

- **The same meaning.** Every Core test program runs on Python, the Thunder engine, compiled TypeScript, and compiled
  Rust; the output, every error (its code, its words, its line, and "reached from"), and the exit status must be the
  same, or the tests fail. `thunder_runtime.rs` is a line-by-line port of the Thunder engine's value code: exact
  decimals of any size, money rounded half away from zero, positions from 1, strict yes/no, the same text for every value and
  every error.
- **Offline builds.** The runtime uses the Rust standard library. A program with no external crates builds offline. Calls can go as deep as on Python (about a thousand): the program runs on a thread with a
  deep stack and stops at the same call, with the same message, when it goes deeper.
- **Readable.** Plain functions that take and give `Value`s, records with their Never rules, kept values, and tests;
  every line ends with `// thunder:N`. An error is carried up to the nearest Thunder call, which notes the line.
- **How it runs.** `thunder run` and `thunder test` need the Rust toolchain (`rustc` and `cargo`, from
  https://rustup.rs); without it Thunder says what to install. `thunder build` needs neither.
- **Saved data.** Stored lists are read from and saved to `data/<name>.json` in the same format, and with the same
  bytes, as Python, TypeScript, Go, and the Thunder engine, using only the standard library. Endpoints and calls to
  other services are refused for now (TC411).
- **No Python modules.** A program that uses `Use csv as csv` is refused for this target before anything is written
  (TC405). Rust crates are used as [Libraries](#rust-crates) says.

### One program file that runs on its own

```sh
thunder build shop.thunder --target rust --release              # ./shop: optimized, ready to copy and run
thunder build shop.thunder --target rust --release --out dist/shop
```

`--release` builds the Rust with Cargo's release profile and copies the program to one file: the entry file's name in
the project folder, or the path `--out` gives. That file needs no Thunder, Node, Python, or Rust where it runs; it uses
only the operating system's own C library, as any program there does. It means the same as `thunder run`: the same
output, the same errors with the same Thunder lines, and the same exit status. It is built for the computer that builds
it (the same operating system and processor).

The generated Rust is faster than the reference code it replaces in a few places, each with the same meaning: values
written in the program are made once instead of on every use, decimals and money are compared without copies, and a
record's field is found by its own name first. `THUNDER_RUST_REFERENCE=literals,compare,fields` (or `all`) when the Rust
is generated switches any of them off, for checking. Compiled Rust is still much slower than Rust written by hand for
the same work; `thunderbench/workloads` measures by how much.


## Compile to Go

The same program, compiled to Go and built with the go toolchain:

```sh
thunder build --target go     # generated/go/: one .go per file, go.mod, and the runtime in thunder/
thunder run --target go       # build and run the compiled Go
thunder test --target go      # run every Test block as Go
```

Or set it for the project in `thunder.toml`: `target = "go"` under `[build]` (output goes to `generated/go` unless
`output` says otherwise). The output is an ordinary Go module: `cd generated/go && go run .` runs the program without
Thunder, and `go run -tags thundertests .` runs its tests.

- **The same meaning.** Every Core test program runs four ways: compiled to Python, on the Thunder engine, compiled to
  TypeScript, and compiled to Go. The output, every error (its code, its words, its line, and "reached from"), and the
  exit status must be the same, or the tests fail. The runtime (`thunder/thunder_runtime.go`) is a port of the Thunder
  engine's value code: exact decimals (`math/big`), money rounded half away from zero, positions from 1, strict yes/no, and the
  same messages.
- **Readable Go.** Plain functions in one `main` package, records, and kept values; every
  statement ends with `// thunder:N`. Values whose kind Thunder checks while running have the type `T.V`. A Thunder
  error is a Go panic that each function's frame annotates on the way out, so the error names the Thunder line and
  the calls that reached it. Only programs with external packages need Go to resolve module dependencies.
- **How it runs.** Go 1.21 or newer (`go` on the PATH, or `THUNDER_GO`). `thunder build --target go` works without it.
- **No Python modules.** A program that uses `Use csv as csv` is refused for this target before anything is written
  (TC405). Go packages are used as [Libraries](#go-packages-and-modules) says.


## Compile to Java

The same program, compiled to Java (17 or newer) and run on the JVM:

```sh
thunder build --target java     # generated/java/: app/<Class>.java per file, app/RunTests.java, the runtime in thunder/
thunder run --target java       # compile with javac and run
thunder test --target java      # run every Test block as Java
```

Or set it for the project in `thunder.toml`: `target = "java"` under `[build]`.

- **The same meaning.** Every Core test program runs four ways: compiled to Python, on the Thunder engine, compiled to
  TypeScript, and compiled to Java. The output, every error (its code, its words, its line, and "reached from"), and
  the exit status must be the same, or the tests fail. The Java runtime (`thunder/ThunderRuntime.java`, JDK only)
  follows the Thunder engine's value code line for line: exact decimals as Python's `Decimal`, money rounded half away from zero,
  positions from 1, strict yes/no, and the same messages.
- **Readable.** One class per Thunder file (`main.thunder` is `app.Main`), with a static method per function, records,
  and kept values; every line ends with `// thunder:N`. Calls go as deep as on Python: the program runs on a thread
  with a deep stack, and a program that goes deeper stops at the same call with the same message.
- **How it runs.** Thunder finds the JDK through `THUNDER_JAVA_HOME`, `JAVA_HOME`, or the PATH; without one it says what
  to install. `thunder build` needs no JDK. The built program runs without Thunder: `javac` the files in `app/` and
  `thunder/`, then `java -cp classes app.Main`.
- **No Python modules.** A program that uses `Use csv as csv` is refused for this target too (TC405). Java
  classes and Maven packages are used as [Libraries](#java-classes-and-maven-packages) says.


## What the generated Python looks like

Every generated line ends with `# thunder:N`, the Thunder line it came from. `thunder_runtime.py` is written next
to it. It uses only the standard library and implements the rules in "What a value means". The generated program
runs without Thunder installed.

## Reading and writing are the same language: read Python as Core

```sh
thunder read shop.py --as-core          # the same code as Thunder Core you can edit, compile, and run
thunder read shop.py --as-core --json   # plus, per function: exact or not, each line not translated and why
```

```text
  shop.py ──reader──▶ meaning tree ──--as-core──▶ Thunder Core ──compile──▶ Python ──run next to shop.py──▶ same?
```

The Core is printed from the reader's **meaning tree**, never from its English sentences, so each line means what
the code means:

```python
def total_paid(orders):            To total paid:
    total = 0                        Receive orders
    for o in orders:                 Set total to 0
        if o.paid:                   For each o in orders:
            total += o.price           When o's paid is true:
    return total                         Increase total by o's price
                                     Give total
```

**Never a guess.** A line Core cannot say with the same meaning is not rewritten into something close. It is
marked, and it becomes a line that stops if it runs:

```thunder
To with_tax:
  Receive orders
  # Not translated (line 11): Python round() rounds halves to even; Thunder rounds halves away from zero
  Stop with "Line 11 of the Python was not translated: return round(total_paid(orders) * (1 + TAX), 2)"
```

A function with such a line is **not safe to edit**. `--as-core` says so on stderr, and `--json` gives
`exact: false` with each line and its reason.

A file is more than its functions: the lines at its top level (the ones that call them) are steps of the Core too.
`--json` gives `complete: true` only when every function is exact **and** no line outside the functions was left
out; when one was, the command says "The file is not complete", even if every function is exact.

Today it refuses these, among others:
- `split(sep, maxsplit)`, `replace(a, b, count)`, `startswith((…))` with a tuple, and `max(…, key=…)`.
- `round()`: it rounds halves to even.
- `//` on a value that is not a whole number (it gives a decimal in Python).
- `try`/`except` that names its error kinds.
- List positions it cannot tell from map keys.
- Bytes.
- Tuples outside `in`.
- Decorators.
- A function passed as a value when it has an input with a default, `*args`, or a method of an object (`self.visit`).
- One value taken out of a list by its place (`a, = xs`).
- Special methods (`__eq__`, `__repr__`, `__iter__`, …) and methods of nested classes. `__len__` is translated (below).
- A generator that is kept to take values from later (`g = walk(root)`, `next(g)`), or that never ends.
- A generator whose values are taken one at a time, when working them all out first is not shown to be the same
  (see [Generators](#generators-a-list-only-where-that-is-the-same) below).
- A class nothing in the Core can make: one without an `__init__` of its own, or one that builds on another class.
  Its methods are still printed, as functions that receive the object; the class is named as not translated, so
  the file is not called complete.

**Little functions get a name.** Core has no lambda. Each one becomes a small `To` block just before the line that
uses it, named after the input it fills, and the line gives `the function <name>`:

```python
print(keep([4, 20], lambda x: x > 10))      To want rule with x:
                                              Give x is more than 10

                                            say keep with [4, 20] and the function want rule
```

A lambda Core says in its own words stays in the line: `sorted(xs, key=lambda p: p[1])` is `xs sorted by (it at 2)`.

**Methods.** A method of a class becomes a Core function that receives the object first. Core has functions and
records, not methods:

```python
class Account:                          To Account withdraw:
    def withdraw(self, amount):           Receive self and amount
        if not self.can_withdraw(amount):    When not ((Account can withdraw with self and amount) is true):
            raise ValueError("insufficient")   Stop with "insufficient"
        self.balance -= amount             Set self's balance to self's balance - amount
```

`self.can_withdraw(x)` is printed as `Account`'s own `can withdraw`. That is written down as an assumption: Python
picks the method when it runs, so a subclass could replace it. A static method is printed as a plain function.
`__init__` is printed as `<Class> set up`. A `self.other()` that this class does not define (it may come from a
parent class) is not translated.

**Your names stay.** A name is changed only where Core would read two of them as one: names that differ only in
capitals (`W` and `w`: the second is `w2`), a value that a function inside would change, a function with the name of a
value (`total function`), and a name that is a Thunder word (`at` is `at_`). A value with the name of its class keeps
it: `node = Node(3)` is `Set node to a Node with val 3`, because Core tells a record from a value by where it stands
(see [Records and rules](#records-and-rules)). Thunder checks what it printed: if a line would be read as the record where the value was
meant, the value is renamed (`node2`) in that file. A method the class keeps to itself reads without its underscore:
`self._grow()` is `DynArray grow with self`; it keeps the older `DynArray_grow` only when another function already has
those words. A name Thunder makes up for the items of a list it builds in one value (`item for each item in xs where …`)
is used again in the next such list, not numbered.

**`Set` for a first value, `becomes` for a change.** A name's first value is `Set total to 0`, and a later one is
`total becomes total + 1`. An entry follows the same rule. A position in a list is there already, so `xs[i] = v` is
`xs at index i becomes v`. A map entry may be new, so `counts[word] = counts.get(word, 0) + 1` is
`Set counts at word to (counts at word otherwise 0) + 1`. It reads `becomes` only where the translation knows the entry
is there: the line above asked (`When word is in seen:`), or the line reads the entry before it changes it
(`seen at word becomes (seen at word) * 2`). Where Thunder is not sure, it prints `Set`. The two spellings run the same.

**The algorithm stays the algorithm.** Python's `heapq`, `bisect`, and `collections.Counter` are read as the Core
operations that do the same work, not as a walk through the list that happens to give the same answer:

| Python | Core |
| --- | --- |
| `heapq.heappush(h, x)` | `Add x to h in heap order` |
| `heapq.heappop(h)`, `h[0]` | `the smallest taken from h in heap order`, `first of h` |
| `heapq.heapify(h)` | `Put h in heap order` |
| `heapq.heappushpop(h, x)`, `heapq.heapreplace(h, x)` | `the smallest taken from h after adding x in heap order`, `… before adding x in heap order` |
| `heapq.nlargest(n, xs)`, `heapq.nsmallest(n, xs)` | `the first n of (xs sorted descending)`, `the first n of (xs sorted)`: the sort Python's documentation says they equal |
| `bisect.bisect_left(xs, x)`, `bisect.bisect_right(xs, x)` (also `bisect.bisect`) | `count below x in sorted xs`, `count at most x in sorted xs` |
| `bisect.insort(xs, x)`, `bisect.insort_left(xs, x)` | `Insert x at (count at most x in sorted xs) + 1 in xs`, `… (count below x in sorted xs) + 1 …` |
| `Counter(words)`, `counts[w]`, `counts.update(more)` | `count of each item in words`, `counts at w otherwise 0`, a `For each` that adds one for each item |
| `counts.most_common()`, `counts.most_common(n)` | `counts sorted by value descending`, `the first n of (…)` |

The list of a heap holds its items where Python's holds them, so reading `h[1]`, going through `h`, or printing it
gives what Python gives. A search with a start or an end (`bisect_left(xs, x, lo, hi)`), a `key=`, `heapq.merge`,
and a `Counter` of anything but a list or text are not translated. A priority queue read from Java or C# is a list in
heap order too; those languages keep its items in places of their own, so going through one or reading inside it stays
untranslated.

### Generators: a list only where that is the same

Python works out each value of a generator when it is asked for. Core works a list out at once. They are the same
program only in two cases, and Thunder checks which one a file is in:

```text
  every value is taken at once            list(g()), sorted(g()), sum(g()), ", ".join(g()), xs.extend(g())
                                          Python works them all out there too. Nothing more has to hold.

  the values are taken one at a time      for x in g(): …,  [f(x) for x in g()],  any(g()),  x in g()
                                          After its first value the generator cannot stop with an error, cannot
                                          run forever, and changes nothing; and the loop changes nothing the
                                          generator still reads.
```

```python
def values(n):
    yield n
    yield 10 // n          # after the first value, this can fail

def first(n):
    for x in values(n):    # takes one value and leaves
        return x
```

`first(0)` is `0` in Python: the division never runs. Gathered in a list it would divide by zero first, so `values`
stays refused, and the reason says what could not be shown: `the loop at line 6 takes its values one at a time, and
after its first value, values divides by a value that may be 0`. What runs before the first value is not held against
a generator: Python runs it when the loop asks for that value, at the same moment Core does. A generator nothing in
the file calls is written as a list, and says what that assumes of its callers.

**What a function assumes reaches its callers.** A Python function that calls a conditional one is exact only while
that one's assumptions hold, so it is conditional too. `--json` lists the reason with the function it comes from:
`"it calls pick, which is exact only while what pick assumes holds (list positions are 0 or more)"`, with
`"inherited": "pick"`. The lines at the top of the file are a caller as well (`module.assumptions`).

**`if xs` asks what Python asks.** A list, a map, a set or a text is `xs is not empty`; a number is `n is not 0`; a
value that may be `None` is `node exists`; a yes/no stays as it is. This holds in a statement and in a value
(`a if xs else b`), for a field (`node.children`), and for a call, which is worked out once. A value that starts as
`None` and is set later (`self.root = None`) is read as what the file later shows it to be. A value whose kind the file
does not show is read as a yes/no, and that is written down as what the function assumes: a list is never passed off
as a yes/no in an exact translation. `x is not None` stays `x exists`: 0, `False` and an empty list are all there.

**More of Python that has a Core form** (since 2.7.0):

| Python | Core | What is written down as assumed |
| --- | --- | --- |
| `def walk(xs): … yield x` used as `list(walk(xs))`, `sum(walk(xs))`, or a `for v in walk(xs)` that cannot tell the difference | a function that gathers its values in a list: `Set out to []`, `Add x to out`, `Give out` | nothing, where the file shows it is the same (see [Generators](#generators-a-list-only-where-that-is-the-same)); for a generator nothing in the file calls: its callers take every value |
| `TOMB = object()`, then `s is TOMB` | `Keep TOMB at a Marker with name "TOMB"` (a record of its own kind) and `s is the same one as TOMB` | |
| `@dataclass` with fields `id: str`, `total: int = 0` | `An Order has:` with those fields; `Order("a")` is `an Order with id "a" and total 0`; `a == b` is `a is b` (the fields are compared, as a dataclass does) | |
| `MAX_LEVEL = 8` in a class body, read as `self.MAX_LEVEL` | `Keep MAX_LEVEL at 8` and `MAX_LEVEL` | `self.MAX_LEVEL` is the class's own (a subclass could give another) |
| `def __len__(self)`, `len(stack)`, `if stack:` | a function `Stack len`, `Stack len with stack`, `When (Stack len with stack) is not 0:` | |
| `slow is fast`, `if node:` where `node.next` is read (an object of a class from another file) | `slow is the same one as fast`, `When node exists:` | `node` is nothing or an object that counts as true |
| `if winner(board):` where the function gives text or `None` | `When (winner with board) is not in [nothing, ""]:` (asked once) | |
| `bin(mask).count("1")`, `n.bit_length()` | `the count of "1" in the binary text of mask`, `the count of the binary text of n` | for `bit_length()`: `n` is above 0 |
| `gcd(a, b)` from `math` | `the greatest common divisor of [a, b]` | |
| `max((len(p) for p in parts), default=0)` | `largest of (count of p for each p in parts) when parts is not empty otherwise 0` | |
| `ballots.count(name)`, `row.index(guest)`, where nothing in the file says what `ballots` or `row` is (after 2.8.1) | `count of name in ballots`, `(the position of guest in row) - 1` | `ballots` is a list, a tuple, or a text; with a place to start or stop (`row.index(guest, 2)`) it stays not translated |

**Assumptions are written down, never hidden.** Python `if member:` is printed as `When member`, and `is_member` as
`member`. The compiled Core checks that `member` really is yes/no when it runs (rule 8 above). `xs[0]` is printed as `xs at 1`, and the
output notes that it reads `xs` as a list.

Python `print(a, b)` where a value is, or may be, `None` prints `None`; Core says `nothing`. The value is the same
and the word is not, so the translation says `# assumes: a value that is nothing is printed as "nothing"`. What the
file's own lines (outside any function) assume is written above them, the way a function's is written under its first line.

The same holds for every value Python and Core write differently when they print it. Each difference a `print` can
show is written down, for what a list holds too:

| Python prints | Core says | The translation assumes |
|---|---|---|
| `True`, `False` | `yes`, `no` | yes and no are printed where Python prints True and False |
| `2.0`, `0.30000000000000004` | `2`, `0.3` | a decimal number is printed as Core writes it |
| `(1, 2)` | `[1, 2]` | a tuple is printed in square brackets, like a list |
| `['a']`, `{'k': 2}` | `[a]`, `{k: 2}` | text inside a list, set or map is printed without quotes |
| `{1, 5}`, `set()` | `{5, 1}`, `{}` | a set is printed in the order its items were added, and an empty set as {} |
| `<__main__.Box object at 0x…>` | the object with its fields | an object is printed as Core writes it |

A printed value whose kind the file does not show is assumed to be text or a whole number, by name
(`x is text or a whole number where it is printed`). A print of text and whole numbers is the same in both and assumes
nothing. A function with one of these assumptions is conditional, and so is each function that calls it.

**The output always compiles.** A function whose printed Core would not compile is shown as comments under one
`Stop with` line, and it is reported as not translated.

**Checked by running.** [core-read-write.md](./core-read-write.md) prints 20 small Python functions as Core,
compiles each one, and runs it next to the original on sample inputs. It compares the value given back, what was
printed, and any error. The page also measures how far the reader's English (Thunder Text) is from Core.

### From other languages: Java, JavaScript, TypeScript, C#, Go, Rust, Ruby, and Swift

```sh
thunder read Pricing.java --as-core          # the language comes from the extension
thunder read pricing.txt --as-core --from go # or say it
thunder read search.py --as-core --uses node.py # with what it uses from another file
```

Code often builds on other code: a function that walks a tree needs to know what a `Node` is. `--uses` names a file to look
in (Python, Java, C#, TypeScript, and JavaScript; say it more than once for more files). Thunder takes only the functions,
classes, and constants the code needs from there, and prints them first, so the result is a whole program. In JavaScript:
`codeToCore(code, 'python', { earlier: [nodeCode] })` gives back the code's own `core`, and `needs.core` for the rest.

`--as-core` reads Python, Java, JavaScript, TypeScript, C#, Go, Rust, Ruby, and Swift. The reader gives the same meaning tree
for each, so the printer is shared. What differs between languages is meaning, and the same rule holds: never a
guess.

**Go and Rust as sources are not ready.** Thunder writes Go and Rust, and the result is checked against the Thunder
engine. Reading them is at an early stage: some single functions translate, and a whole Go or Rust program does not
yet. The rest is refused with the reason, as everywhere.

**Whole programs in Java, C#, TypeScript, and JavaScript.** Lists, maps, sets, queues, priority queues, classes, orders, and
the lines a file runs when it starts are translated too. Thunder first writes the program with its types spelled out,
then prints it as Core; every line number, name, and reason you see is from your own file.

**Functions as values** are translated from all four: arrow functions and lambdas, `Func`, `Action`, `Predicate`, and
`Comparison` in C#, the interfaces of `java.util.function` and `Comparator` in Java, and functions given by name
(`Main::twice`, `System.out::println`). One case is refused: a little function made in a loop that reads a name made
again on each turn. There each turn's function keeps its own copy; in Core they would share one. A Java or C# file
whose classes have one `main` runs it.

**How much of real code this covers, measured on December 18, 2026** with a data structures and algorithms course that
Thunder's authors did not write for Thunder: 406 coding tasks, and 106 lesson programs in each language.

| Language | Translated whole | Checked by running |
| --- | --- | --- |
| Python | 382 of 406 task solutions, 75 of 106 lesson programs (84 with the lessons before them) | same answers in 363 of 366 solutions with known answers; same printed output in all 58 lesson programs that print |
| Java | 382 of 406 task solutions, 73 of 106 lesson programs (81 with the lessons before them) | same answers in 361 of 363 solutions with known answers |
| TypeScript | 77 of 106 lesson programs (87 with the lessons before them) | same printed output in all 59 that print |
| C# | 71 of 106 lesson programs | same printed output in all 71 |

The answers that differ are the last digits of a decimal (Core's decimals are exact, binary floats are not), and one
Python function that uses `1` as yes: Core stops there instead of guessing. Some lesson programs use a class from an
earlier lesson: `--uses` translates them together with it. The rest use something Core does not have yet, and the file
says which line and why: values that functions share and change, values given one at a time (`yield`),
logarithms and `exp`, bit counts, number formats, and text read from the keyboard.

**Checks written in front of a line.** Some lines mean the same in Core only for some inputs. Thunder writes a
check in front of such a line, so any other input stops with a message instead of giving a different answer:

```text
public static int leftOver(int total, int items) {   To leftOver:
    return total % items;                               Receive total as whole number and items as whole number
}                                                       When total is negative or items is at most 0:
                                                          Stop with "Line 2 (Java): % and Core's mod differ for these signs"
                                                        Give total mod items
```

Java, C#, Go, and Rust `%` takes the sign of the left value, and Core's `mod` takes the sign of the divisor. The two
agree when the left value is not negative and the divisor is more than 0, so that is what the check asks.

Whole-number division needs no sign check: Core says it in words. Java's, C#'s, Go's, and Rust's `total / items`
on whole numbers is `total / items without the remainder` (toward zero, for every sign). Python's `//` and Ruby's
whole-number `/` are `a / b rounded down`. Python's `//` also rounds decimals down and keeps them decimals, so Thunder
writes `# assumes` both sides are whole numbers, and Core stops if one is not. When Thunder cannot tell that both sides
of a Ruby `/` are whole numbers, it is not translated. JavaScript's `Math.trunc(a / b)` and `Math.floor(a / b)` are
read the same way, with the assumption that `a` and `b` are whole numbers. Ruby's `%` is Core's `mod`.

Whole numbers of a fixed size are checked the same way. Java's `int` wraps around past 2147483647 and Rust's `i32`
and Swift's `Int` stop there, while Core's whole numbers have no limit. When Thunder knows the type, `a * b` gets a check in front
that stops where the answer would not fit (a whole-number division gets one too unless the divisor is a number other
than -1, because only the smallest value divided by -1 does not fit):

```thunder
Keep smallest int at -2147483648
Keep largest int at 2147483647

To area:
  Receive width as whole number and height as whole number
  When width * height is not between smallest int and largest int:
    Stop with "Line 2 (Java): too big for an int"
  Give width * height
```

The limits are kept once at the top of the file, and every check on one line is one `When` with one message.
Inputs keep the kind their language gave them (`as whole number`, `as text`, `as list of whole number`), and Core
checks those kinds.

A check is never moved out of the right side of `&&` or `||`, an else-if condition, a loop condition, or one side
of `a ? b : c`. Those places run only sometimes, so a division there is not translated.

**Assumptions are written in the Core**, once and short, on one line under `Receive`:
`# assumes: items is a list; score is a number`. Each one's line and full reason are in `--json`; stderr counts them. They are not checked when the program runs. Examples: `.length` counts UTF-16 units or
bytes where Core counts letters, or a JavaScript value is read as a list. A fixed-size whole number is an assumption
only where its check cannot be written: its type is not known (Rust works it out from later lines), or a call is
part of the sum, which would run twice.

**Refused, with the reason**, among others:
- Java `==` on Strings: it compares objects, not text (`equals` is translated). Also `==` and `!=` on values Thunder
  cannot tell are numbers. C#, Go, and Rust `==` on text is translated.
- JavaScript `==` and `!=`: they convert kinds. Also `=== null` and `undefined`, because Core has one empty value.
  `== null` is translated as `is nothing`.
- Printing a Java, C#, Go, or Swift decimal (`2.0`, `1e+06`), or a yes/no value in any language (`true` there, `yes`
  in Core). In Ruby, printing a value whose kind Thunder cannot tell is refused, because a decimal input prints `3.0`.
- `Math.round`: halves go up or to even, and Thunder rounds halves away from zero. Also casts that cut or round, and
  `{:.2}`-style formats.
- Methods whose object Thunder cannot say: constructors, getters and setters, a field the class does not declare
  (or JavaScript does not set), a set on a Go value receiver or Rust `self`/`&self` (the caller's value would not
  change; in Core it would), C# structs, Ruby methods inside a class or module, and Swift functions inside an enum, an
  extension, or a protocol.
- Ruby: a method whose last line gives back a value Thunder cannot say, and any method after a dot that Core does not
  have (in Ruby every name after a dot is a method). Swift: functions that throw, optionals, and `inout`.
- Functions that give back several values or a `Result` or `Option`, generics, `async`, `try`, `break` and
  `continue`, lambdas other than the small functions of a list (below), and `for…in`.
- A `switch` where a case could run on into the next. Go, Java, and C# `switch` becomes `When … / Otherwise when …`
  only when the switch has no `break`, `continue`, `goto`, or `fallthrough`, every Java or C# case but the last ends
  in `return` or `throw`, and each case is a fixed value. JavaScript `switch` and pattern cases are refused.
- A Rust `match` with a guard (`x if x > 5`), a pattern that names a value (`Some(x)`, `Color::Red`), `_` before
  the last arm, or an arm with several steps.
- A counting loop whose counter or end changes inside it, or whose counter is used after it.
- A Swift change to an array or struct that came from another name (`var ys = xs; ys[0] = 9`). Swift copies them,
  and Core's lists and records are shared, so `xs` would change too. A change to one made in the function, that no
  other name holds, is translated.

**Methods.** A method that uses its object's fields becomes a function that receives the object, as for Python. The
class or struct is written once as a record when every field has a kind Core has:

```text
public final class Account {                         An Account has:
    private int balance;                               balance is whole number
    private final String owner;                        owner is text

    public void deposit(int amount) {                To Account deposit:
        balance = balance + amount;                    Receive account as Account and amount as whole number
    }                                                  When account's balance + amount is not between smallest int and largest int:
}                                                        Stop with "Line 28 (Java): too big for an int"
                                                       Set account's balance to account's balance + amount
```

A Core function that sets a record's field changes the caller's record, as a Java, C#, or JavaScript object, a Go
pointer receiver, or Rust `&mut self` does. `this.other()` becomes `Account other with account`. Where a subclass
could replace `other` (a class that is not `final` or `sealed`), that is written as an assumption. This covers Java,
JavaScript, TypeScript, C#, Go, Rust, and Swift. A Swift struct method changes its object only when it is `mutating`
(the caller's value changes, as a Core record does), and a method that copies `self` (or a field) and then changes
it, itself or by calling another of its methods, is refused. C# `decimal` sums and `+ - *` carry an assumption: C# stops
past about 7.9 × 10^28 and rounds past 28 digits, and Core's decimals do neither.

**Rust `match`.** A `match` on a whole number, text, or yes/no becomes `When … / Otherwise when …`, one arm after
another. Each arm is fixed values (`1 | 2`, `"sat"`, `90..=100`, `80..90`) or `_`, and one value. Rust checks that
the arms cover every value, so the last arm is `Otherwise`:

```text
match score {                    When score is at least 90 and score is at most 100:
    90..=100 => "A",               Give "A"
    0 => "zero",                 Otherwise when score is 0:
    _ => "F",                      Give "zero"
}                                Otherwise:
                                   Give "F"
```

It is read where its value is used: the last line of the function, `return match`, `let kind = match … ;`, or a
step whose arms each call something (`println!`). Methods written in `impl Trait for Type { … }` are read as the
type's methods, as in `impl Type { … }`.

**Null and empty checks.** C#'s `string.IsNullOrEmpty(s)` is `(s is nothing or s is empty)`, and
`IsNullOrWhiteSpace` checks `the trimmed of s` (with an assumption about which characters are spaces). Core's `or`
stops at the first yes, as C#'s does. Java's `s == null || s.isEmpty()` reads the same way. Rust's `n.is_none()` and
`n.is_some()` on an `Option` are `n is nothing` and `n is not nothing`.

**Go slices grown with append.** `out = append(out, x)` is `Add x to out` only when `out` was made in the function
(`[]int{}`, `make([]int, 0)`, or `var out []int`, which starts as an empty list) and no other name, field, or list
holds it. Go's `append` may or may not copy, so a slice the caller also holds, or a second name for it, would see the
new item in Core and not always in Go: those are refused. So are a slice given another slice's value (`xs = in`) and an append inside
`for … range xs` over the same slice (Go reads it once; Core's loop would see the new items). `out == nil` on a slice declared with `var` is refused too,
because Core's empty list is not nothing.

**C# properties.** A property written with `=>` (`public decimal Total => Price * Units;`) is a function with no
inputs (or one that receives its object), and a property of the class read by name inside it (`Total > 50`) is a call
of that function. `{ get; set; }` properties are fields. A property worked out in `get { … }`, or one marked
`virtual`, `abstract`, or `override`, is not read as a field.

**Lists with a small function.** A filter, a map that picks one field, and the questions asked of a list become
Core's `where`, `from`, `the count of`, `is empty`, and `the first of`. Inside `where`, a bare name is each item's
field:

```text
orders.Where(o => o.Price > least).Count()        the count of (orders where Price is more than least)
items.filter((x) => x.price > limit)              items where price is more than limit
items.map((x) => x.name)                          name from items
items.some((x) => x.qty === 0)                    not ((items where qty is 0) is empty)
items.stream().allMatch(i -> i.price <= most)     (items where not (price is at most most)) is empty
numbers.Where(n => n > 0).ToList()                numbers where it is more than 0
```

JavaScript and TypeScript `filter`, `map`, `some`, `every`, `find`, and `reduce((sum, x) => sum + x.price, 0)`;
C# `Where`, `Select`, `Any`, `All`, `Count`, `First`, `Sum`, `Max`, `Min`, `ToList`, and `ToArray`; Java streams with
`filter`, `map`, `mapToInt`, `anyMatch`, `allMatch`, `noneMatch`, `count`, `sum`, `toList()`, and
`collect(Collectors.toList())`. A sum is `the sum of (price from items)`, 0 for no items in both. A sum of fixed-size
whole numbers or of binary floats is written with an assumption (C# stops past the limit, Java wraps around, and
floats round each step). This is printed only when the reading is exact:

- The small function has one input, and its body is one value (not `{ … }`). A map picks one field (`x => x.name`).
- The item itself is `it`, only where Core knows the items are numbers, text, or yes/no (`List<int>`, `string[]`).
- In Java and C#, the items' class is written in the same file, and the fields read are stored fields. A property
  worked out when read (`=> …`, `get { … }`) or one a subclass may replace is not a field.
- Inside `where`, a field with the name of one of your inputs or values would be read as that value (Core names
  ignore case, so `Name` and `name` are one name). That input or value is called `wanted …` in the Core instead:
  `o.Name == name` is `where Name is wanted name`. A field with the name of a function or a kept value is refused.
- Every other name inside the small function is an input or value of the function, or a kept value of the file. A
  name from elsewhere (an import) would be read as each item's field, so it is refused.
- A C# query or a Java stream is worked out before it is used (`ToList()`, `Count()`, `Any()`, a collect). One given
  back as it is would be worked out later and see later changes to the list, so it is refused.
- JavaScript's `find` gives `undefined` when nothing matches. A check stops there in Core. C#'s `First` stops on an
  empty list, as Core does. `FirstOrDefault` is refused.

**Checked by running.** `node compiler/scripts/core-any-language.mjs` runs the programs in
`compiler/test/fixtures/to-core/`. Each original runs in its own language: javac and java, node, go, dotnet,
rustc, ruby, or swiftc. Its Core is compiled to Python and to TypeScript, and all three run on the same inputs. The value given back,
what was printed, and any error are compared. A method's object is made from the fields written in the check (without
its constructor), and its fields after the call are compared too. Only functions printed exactly are run. The programs are small ones
written for this check: pricing, invoices, validation, loops, and the hard cases (negative division, overflow,
String equality, null, positions from 0). Measured on 2026-12-03:

| Language | Functions printed exactly | Inputs run | Same | Stopped at a written check | Stopped by Core's rules | Different |
| --- | --- | --- | --- | --- | --- | --- |
| Java | 39 of 45 | 114 | 110 | 4 | 0 | 0 |
| JavaScript | 33 of 42 | 73 | 67 | 2 | 4 | 0 |
| TypeScript | 18 of 19 | 40 | 39 | 0 | 1 | 0 |
| C# | 49 of 55 | 104 | 101 | 3 | 0 | 0 |
| Go | 25 of 29 | 61 | 59 | 2 | 0 | 0 |
| Rust | 31 of 33 | 75 | 74 | 1 | 0 | 0 |
| Ruby | 17 of 24 | 37 | 34 | 1 | 2 | 0 |
| Swift | 24 of 29 | 47 | 42 | 3 | 0 | 2 |

The Core compiled to TypeScript gave the same answers as the Core compiled to Python on every input. Two Swift inputs
gave a different answer, both under an assumption written in the Core: Swift compares and counts text as people see
letters, so `é` written as `e` + `´` equals `é` and is one letter, while Core counts characters. Every other input gave
the same answer or stopped with a message. `50000 * 50000` in a Java `int` stopped at its check, where Java wraps it around to
`-1794967296`. In a Rust `i32` both stopped. "Stopped by Core's rules" means Core stopped with a message where JavaScript went
on: `"a" + 1` mixes text and a number, and `items[5]` past the end gives `undefined`. Numbers from binary floats
match within 1e-9, as for Python (`0.1 + 0.2`), and those matches are counted. `3.0` printed against `3` is a
difference, not a match.

These are small programs written in the style Core can say. Real code converts far less often. Run over the
gallery sources and the Thunder runtimes, few functions printed exactly, mostly because they are methods on objects,
call libraries Core does not know, or return `Result` or `Option`. Each of those is marked "not translated" with its
reason, never guessed.

Kotlin, PHP, and the other languages Thunder reads are not printed as Core yet.

## Use Thunder Core from your own code

`@skillstech/thunderlang/program` is the public, browser-safe library entry (no Node needed):

```js
import { compileCore, runInProcess, toPython, screenApp, screenOutline } from "@skillstech/thunderlang/program";

const result = compileCore('say "Hello"\n', { file: "main.thunder" });
if (result.ok) {
  runInProcess({ entry: result, cwd: "." }).stdout; // "Hello\n"
  toPython(result.program, result.info, { source: "main.thunder" }); // the generated Python
}
```

It also has `toTypeScript`, `toCSharp`, `toJava`, `toGo` (with `goNamespaces`), `toRust`, `toReact`, `recordedRun` (the
Time Machine), `testInProcess`, and `pythonToCore`. Files a program reads come only from the `readText` you pass.

**Every example in a file, as data.** `examplesOf(source)` reads a file's examples (Core `Test` / `Expect` lines, and a
mission's `test` cases and scenarios) so a tool never has to parse Thunder text. Each example has its line, the
function or decision it checks, its inputs as written, and the expected answer. It reads them even while another part
of the file does not compile, which is when a reviewing tool needs them most:

```js
import { examplesOf } from "@skillstech/thunderlang/program";

examplesOf('Test "members get 20% off":\n  Expect calculate discount with 150 and yes to be 30\n').examples[0];
// { kind: "expect", block: "members get 20% off", line: 2,
//   subject: { kind: "function", name: "calculate discount" },
//   inputs: [{ name: null, text: "150" }, { name: null, text: "yes" }],
//   expected: { mode: "equals", comparison: "is", text: "30" }, raw: "Expect calculate discount with 150 and yes to be 30",
//   fromText: true }
```

`fromText: true` means the line was read from its text: here the function is not in the file, as in a project's
`tests/` files, which call functions from `src/`. The shape is `thunder-examples-v1`. The example syntax it reads stays stable; a change to it is announced first.

### For graders: why a run ended

A grader has to tell a program that refused its input on purpose from one that broke. The sentence a run prints is
for a person; the same facts come as data, with words that do not change (`thunder-stop-v1`):

```text
  category        what happened                                      kind
  refusal         the program's own words stopped it                 Stop, RuleBroken, ExpectationFailed
  runtime-error   the engine stopped a step that cannot be done      DividedByZero, MissingValue, NothingUsed,
                                                                     KindMismatch, ConversionFailed, CallFailed, …
  compile-error   nothing ran: the program has problems              Problems, CannotRunHere
  limit           it was cut short; its answer is unknown            StepLimit, CallDepth, StackDepth
  runner-error    the harness or the engine failed                   RunnerFailed
```

```js
import { compileCore, runInProcess, stopFromText, isOwnStop } from "@skillstech/thunderlang/program";

const r = runInProcess({ entry: compileCore(source, { file: "main.thunder" }), cwd: ".", steps: 3_000_000 });
r.stop;
// { schema: "thunder-stop-v1", category: "refusal", kind: "Stop", code: "TC507", operation: "stop with",
//   message: "the position must be at least 1", file: "main.thunder", line: 2, reachedFrom: [21] }
isOwnStop(r.stop); // true only for the program's own Stop with: the way Thunder refuses an input on purpose
```

- `stop` is on a result only when the run did not finish. `status`, `stdout` and `stderr` are what they were.
- `operation` says what the program was doing: `stop with`, `never rule`, `expect`, `divide`, `item at`, `entry at`,
  `take entry`, `field of`, `read name`, `item of empty list`, `take from empty list`, `remove`, `position of`,
  `insert at`, `take apart`, `use nothing`, `mix kinds`, `convert`, `call service`, `read secret`, `library call`,
  `open file`, `call`, `compile`. It is `null` when it is not known.
- `handled` lists, in order, each stop an `If this fails:` took over. The program still sees only the message
  (`error`); the harness sees whether each one was a refusal.
- `testInProcess` adds `tests`: `{ title, file, line, passed, stop }` for each test that ran.
- `engineForCalls({ results }).tryCall(mod, f, args)` calls one function and gives `{ ok, value }` or `{ ok, stop }`.
- `stopFromText(stderr)` reads the same shape from the sentence a compiled program prints, so Python, TypeScript,
  C#, Java, Go and Rust runs are judged like the engine's. Text that is no stop gives `null`.
- A harness failure is never evidence about the program: wrap it with `runnerStop(error)`.

Judge by `category` and `kind`, never by the message: a learner can write `Stop with` any text, and an engine stop
can quote any text. An expected refusal is `isOwnStop(stop)`. A `limit` or a `runner-error` is not a wrong answer and
not a right one. New kinds and operations may be added; the ones listed are not renamed.

## Examples

`examples/core/` holds the demo programs: `hello`, `discount`, `savings`, `word-count`, `csv-summary`, and
`trading-journal`. Run them with `thunder run examples/core/<file>.thunder`, and test them with
`thunder test examples/core`.

[examples/receipts](../examples/receipts) merges scanner receipts so that the totals are the same in every delivery
order, with promises `thunder prove` checks, and a merge that looks right and is not, for comparison.
