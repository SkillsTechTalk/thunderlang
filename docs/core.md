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
| `Set order's price to $5` · `Set counts at word to 1` | change a field of a record, or an entry in a map or list |
| `Keep tax rate at 7%` | a value that never changes |
| `Increase total by 5` · `Decrease n by 1` | change a number or money |
| `Add order to orders` · `Remove item from cart` | change a list (`Add 5 to total` also works for numbers) |
| `Sort scores` · `Reverse scores` | change a list in place |
| `When <condition>:` (or `If`) … `Otherwise when …:` … `Otherwise:` | choose |
| `For each order in orders:` | go through a list, a map, or text |
| `For each word and seen in counts sorted by value descending:` | go through a map's keys and values |
| `For each n from 1 to 10:` | count, including both ends |
| `Repeat while <condition>:` · `Repeat until <condition>:` · `Repeat 3 times:` | repeat |
| `Stop with "message"` | stop the program with a message (TC507) |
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
| list | `[1, 2, 3]`, `an empty list` | positions start at **1**: `xs at 1` is the first item |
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
- Comparisons: `is`, `is not`, `is at least`, `is at most`, `is more than`, `is less than`, `is between 1 and 10`,
  `is at least 18 and less than 65` (one value asked about twice, said once),
  `is in`, `contains`, `does not contain`, `is empty`, `is positive`, `is negative`, `is zero`, `is nothing`.
- Logic: `and`, `or`, `not`.
- Built-ins written `the <op> of <value>`: `sum` (`total`), `average`, `count`, `smallest`, `largest`, `length`,
  `first`, `last`, `words`, `lines`, `lowercase`, `uppercase`, `trimmed`, `keys`, `values`.
- From a list of records: `prices from orders`, `orders where paid is true`, `orders sorted by price descending`.
- `round x` and `round x to 2 places`; `read file "orders.csv"`.

### Text, lists, and JSON

| Write | Gives | Example |
| --- | --- | --- |
| `names joined with ", "` | text | `["Ada", "Grace"]` → `"Ada, Grace"` (every item must be text) |
| `line split at ","` | list of text | `"a,,b"` → `["a", "", "b"]` (empty parts are kept) |
| `the parts of text` | list of text | `"  the cat.  sat "` → `["the", "cat.", "sat"]` (split at spaces; punctuation kept) |
| `date replacing "-" with "/"` | text | `"2026-11-25"` → `"2026/11/25"` (every match) |
| `name starts with "Dr"`, `file ends with ".csv"` | yes/no | |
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
| `x is more than 7 for any x in nums`, `… for every x in nums` | yes/no |
| `the sum of (x * x for each x in nums)` | any of the `the … of` words work on a list made this way |
| `items 2 to 3 of nums`, `items 2 to the end of nums`, `the first 2 of nums`, `the last 2 of "hello"` | part of a list or text (both ends are kept; past the end gives fewer, never an error) |
| `nums reversed`, `nums numbered`, `nums numbered from 0`, `nums paired with names` | a new list; `numbered` gives groups such as `(1, "a")` |
| `the position of 8 in nums` | where it is, from 1; it stops when it is not there |
| `the count of 1 in nums` | how many times it is there |
| `nums sorted by (it * -1)`, `names sorted by (the count of it) descending` | sorted by something worked out from each item; by two things: `sorted by (it at 1, it at 2)` |
| `[0] * 3` | `[0, 0, 0]` |

A **group** is a few values that belong together, in round brackets: `(1, "b")`. `Set name, age to person` takes it
apart, and so does `For each name, age in people:`. A group with the wrong number of parts stops.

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

`Leave the loop` ends a loop, and `Skip to the next one` goes on to the next item. Both can take `when`. A loop can
count down and in steps: `For each i from 10 down to 1 by 3:`.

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

`a is the same one as b` asks whether two names mean the same list or record. `is` compares what is in them.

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
| `the whole part of x` | what is left without the part after the point: `the whole part of -3.7` is `-3` |
| `the remainder of a / b` | what is left over, with the sign of `a`, as `%` in Java, C#, and JavaScript: `the remainder of -7 / 2` is `-1`. `-7 mod 2` is `1`, as `%` in Python |
| `2 ** 10` | a power: `1024` |
| `infinity`, `-infinity` | more than, or less than, every number |
| `6 bits and 3`, `bits or`, `bits xor`, `1 shifted left by 4`, `300 shifted right by 4` | whole numbers, bit by bit |
| `the code of "a"`, `the character of 98`, `x is a digit`, `x is a letter` | letters |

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
5. **Lists, maps, and records are shared, not copied.** `Set b to a` gives the same list a second name. A Never rule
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
- **Targets.** Python, compiled TypeScript, compiled Go, and the Thunder engine read and write the same file, byte
  for byte, so a program can move between them. Other targets refuse a stored list for now (TC410). In the browser playground a
  stored list lives only while the page is open.
- **What can be stored.** Records whose fields are whole numbers, numbers, money, text, yes/no, dates, or `optional`
  ones of those.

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
  "lots".` Without `as`, the answer is its text.
- `with <value>` sends the value as JSON, written by kind (not with GET, TC112). A record written in place needs parentheses around it:
  `with (a Charge with amount $5) as Receipt`.
- The program waits for the answer, up to 30 seconds. A service that can't be reached, or that answers with a status
  that isn't 2xx, is a failure in words (TC510) that `If this fails:` can handle:
  `GET https://… answered 404: {"problem":"No rate"}`, `… could not be reached (nothing is answering there).` Only
  `http://` and `https://` addresses are called, also after a redirect.
- **Targets:** Python, compiled TypeScript, and the Thunder engine answer and call the same way, with the same
  statuses and the same bytes. Other targets refuse it for now (TC411). Only the standard library is used (Python's
  `http.server` and `urllib`, Node's `http` and `fetch`). Calls can sign in to the service (see Secrets below). Not
  yet: checking who calls an endpoint, answering over HTTPS (put a proxy in front), and streaming.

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
`is not nothing` in `When`, `Give … when`, `Stop … when`, `Repeat while`, and on the left of `and` / `or`; comparing with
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
| TC410 | a stored list (`Store … as a list of …`) in a program compiled to a language other than Python, TypeScript, or Go (the Thunder engine runs it too) |
| TC218 | `with status` / `and status` outside an endpoint |
| TC411 | an endpoint, a call to another service, or a secret in a program compiled to a language other than Python or TypeScript (the Thunder engine runs it too) |
| TC307 | a secret where it could show or leave the program: said, put in text, converted, sent as data, given back by an endpoint |
| TC120 | a hole (`?`, `?number`) in a draft: the program does not run until it is filled in (see *Drafts with holes*) |
| TC118, TC119 | a line in a `Screen` that a screen can't show, or `Receive` / `Remember` below what it shows |
| TC215 | `Depending on` leaves out an alternative of the data type, and has no `Otherwise` |
| TC220–TC223 | an open file: used after it was closed, kept somewhere, used in a way it was not lent for, or open twice |
| TC601–TC604 | only with `--strict`: where the program can stop and nothing says what to do then |
| TC216 | a field only some alternatives have, read where the alternative is not known |
| TC217 | an alternative the data type does not have, or a value built without saying which alternative it is |
| TC212–TC214 | screens: an unknown screen, an input changed by the screen that receives it, an input missing or unknown |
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

## Libraries

Thunder uses the libraries of the language it compiles to. It does not rebuild them, and it never swaps one library
for another: a program that uses a library is built only for the language that library belongs to.

| Library | Written | Built for |
| --- | --- | --- |
| Python module | `Use csv as csv` (or `Use csv from Python as csv`) | Python, the default target (TC405 elsewhere) |
| npm package | `Use "date-fns" from npm as dates` | TypeScript, `--target typescript` (TC408 elsewhere) |
| .NET type | `Use "System.IO.Path" from .NET as paths` | C#, `--target csharp` (TC409 elsewhere) |
| NuGet package | `Use "<type>" from NuGet "<package>" version "<v>" as <name>` | C#, `--target csharp` (TC409 elsewhere) |

Maven, Go modules, and crates are not available from Thunder yet.

### Python libraries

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
made on the Thunder engine, so programs that use a Python module (`Use`) cannot be recorded. It replays what happened:
going back shows an earlier moment and never undoes anything the program did. A recording stops growing after 20,000
steps (and says so); the program still runs to the end. The format is `thunder-time-machine-v1`.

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
- **A program that uses a Python module is refused** on the Thunder engine, with the module and the line, before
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
- **No dependencies.** The runtime uses only Rust's standard library (its exact numbers are written in it), so the
  program builds offline. Calls can go as deep as on Python (about a thousand): the program runs on a thread with a
  deep stack and stops at the same call, with the same message, when it goes deeper.
- **Readable.** Plain functions that take and give `Value`s, records with their Never rules, kept values, and tests;
  every line ends with `// thunder:N`. An error is carried up to the nearest Thunder call, which notes the line.
- **How it runs.** `thunder run` and `thunder test` need the Rust toolchain (`rustc` and `cargo`, from
  https://rustup.rs); without it Thunder says what to install. `thunder build` needs neither.
- **No Python modules.** A program that uses `Use csv as csv` is refused for this target before anything is written
  (TC405). Crates are not available from Thunder yet.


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
- **Readable Go, standard library only.** Plain functions in one `main` package, records, and kept values; every
  statement ends with `// thunder:N`. Values whose kind Thunder checks while running have the type `T.V`. A Thunder
  error is a Go panic that each function's frame annotates on the way out, so the error names the Thunder line and
  the calls that reached it. Nothing is downloaded: the module has no dependencies.
- **How it runs.** Go 1.21 or newer (`go` on the PATH, or `THUNDER_GO`). `thunder build --target go` works without it.
- **No Python modules.** A program that uses `Use csv as csv` is refused for this target before anything is written
  (TC405). Go packages are not available from Thunder yet.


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
- **No Python modules.** A program that uses `Use csv as csv` is refused for this target too (TC405). Maven libraries
  are not available from Thunder yet; Thunder never swaps in a different library.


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
`exact: false` with each line and its reason. Today it refuses these, among others:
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
- Special methods (`__len__`, `__eq__`, `__repr__`, …) and methods of nested classes.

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

**Assumptions are written down, never hidden.** Python `if member:` is printed as `When member`, and `is_member` as
`member`. The compiled Core checks that `member` really is yes/no when it runs (rule 8 above). `xs[0]` is printed as `xs at 1`, and the
output notes that it reads `xs` as a list.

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

## Examples

`examples/core/` holds the demo programs: `hello`, `discount`, `savings`, `word-count`, `csv-summary`, and
`trading-journal`. Run them with `thunder run examples/core/<file>.thunder`, and test them with
`thunder test examples/core`.
