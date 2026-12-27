# The Thunder 2.0 language specification

**Status: frozen for 2.x.** This is Thunder™ language version **2**. Every program that is valid under this
specification stays valid, and means the same, in every 2.x release of ThunderLang™ (section 7). The compiler says
which language it speaks: `thunder --version` prints `language 2`.

The specification has four parts:

| Part | Where |
|---|---|
| The grammar: how a program is written | sections 1 to 4 of this page |
| The meaning: what a program does when it runs | [What Thunder means](./meaning.md), with the tests that check each rule on every target |
| The diagnostics: the problems the compiler reports, by code | section 6 |
| The compatibility promise | section 7 |

It covers **Thunder Core programs** (code that runs) and the **mission** files the compiler checks. Thunder Text,
what `thunder read` prints for code in other languages, is an explanation, not a program, and is not frozen: it gets
better from release to release ([Specification V1](./spec.md) describes it). The reference with more examples is
[Thunder Core](./core.md).

## 1. Files and projects

- A Thunder source file ends in `.thunder`. Its **kind** is decided by a fixed rule: inside a project (a folder with
  `thunder.toml`, or below one) or with `--core`, it is a program. Otherwise its first line that is not blank or a
  comment decides: a mission keyword in lowercase, with at most a name after it (`mission Checkout`), makes a
  mission, and so does a longer line that starts with one when the file goes on with mission blocks; any other line makes a program; a file that could be either (an empty file) is a mission.
- A **project** is a folder with `thunder.toml`. Programs are in `src/`, tests in `tests/`; a file in `tests/` sees
  every name its project's `src/` defines.
- **The language version** is written in `thunder.toml`:

  ```toml
  [project]
  name = "shop"
  language = "2"
  ```

  `thunder new` writes it. A project without it is read as the compiler's own language. A project that names a newer
  major version is refused with a message that says to install a newer ThunderLang; it is never read as something
  else. A file outside a project is read as the compiler's own language.

## 2. Lines, words, and names

- A program is a list of **lines**. A line that ends with `:` opens a **block**: the lines under it are indented
  further, with spaces (tabs are TC101). A line can continue a condition on the next line when that line is indented
  further and starts with `and` or `or`.
- `#` starts a comment that runs to the end of the line, outside text.
- **Tokens**: words (letters, digits, `_`; `yes/no` is one word), the possessive `'s`, whole numbers (`42`,
  `1_000`), decimals (`3.5`, and `1e-9` or `2.5e3`, which mean exactly 0.000000001 and 2500.0), money (`$1.50`), percents (`7%`), text in double quotes, and the symbols
  `+ - * / ( ) [ ] , : . = == != <> < <= > >= ?`.
- **Text** is written in double quotes (or “curly quotes”). `{…}` inside text puts a value in; `{{` and `}}` are a
  brace. `\n`, `\t`, `\r`, `\\`, and `\"` are escapes.
- **Keywords are not case-sensitive** (`Set` and `set` are the same). **Names are not case-sensitive either**, and a
  name can be several words: `tax rate`, `decide refund`. In an expression, a run of words is matched against the
  names the program knows, longest first.
- **A value and a record may share a name** (`node` beside `A Node has:`). The record is the one named after `a`,
  `an`, or `new`, in a kind (`as a Node`, `a Node or nothing`, `list of Nodes`), or right before `with`
  (`a Node with val 3`); everywhere else the name is the value (`node's val`, `Give node`, `For each node in nodes:`).
  A function cannot share a record's name: `node with 3` would make a Node.
- `a`, `an`, and `the` at the start of a name are skipped (`the total` is `total`), but `a` on its own is a name (`a at 1`, `Set a to 3`), as in code that names lists `a` and `b`. These words belong to Thunder and
  cannot be part of a name: `is are and or not to at of with from where by in as than the a an plus minus times
  divided mod true false yes no nothing otherwise sorted descending ascending equals contains between joined split
  replacing starts ends`.

## 3. Grammar

The notation: `"Set"` is a keyword (any case), `name` is a name (one or more words), `expr` an expression, `kind` a
kind of value, `[ … ]` is optional, `{ … }` repeats zero or more times, `|` separates choices, and `INDENT … DEDENT` is
a block of lines indented under the line above.

### 3.1 A program

```text
program      = { top-line }
top-line     = function | record | data-type | rule | use | keep | store | test | screen | endpoint | statement
```

Functions, records, data types, rules, `Use`, `Keep`, `Store`, tests, screens, and endpoints are written at the left
edge (TC402 otherwise). Everything else is a statement and may be at the left edge (the main program) or in a block.

### 3.2 Definitions

```text
function     = "To" name ":" INDENT { receive } block-lines DEDENT
             | "To" name "with" input { ( "," | "and" ) input } ":" INDENT block-lines DEDENT   (experimental)
receive      = "Receive" input { ( "," | "and" ) input }
input        = name [ "as" kind ] [ "(" expr "if not given" ")" ]

record       = ( "A" | "An" ) name "has:" INDENT { field | rule } DEDENT
field        = name ( "is" | "are" ) kind

data-type    = ( "A" | "An" ) name "is one of:" INDENT { alternative } DEDENT
alternative  = name [ "with" name "as" kind { ( "," | "and" ) name "as" kind } ]

rule         = "Never allow" condition
use          = "Use" module-name [ "as" name ]
             | "Use" text                               (another file: Use "rules.thunder")
             | "Use" text "from" ( "npm" | ".NET" ) "as" name
             | "Use" text "from NuGet" text "version" text "as" name
             | "Use" text "from" ( "Java" | "Rust" ) "as" name
             | "Use" text "from Go" [ [ text ] "version" text ] "as" name
             | "Use" text "from Maven" text "version" text "as" name
             | "Use" text "from" ( "Cargo" | "crates" ) [ text ] "version" text "as" name
keep         = "Keep" name "at" expr
store        = "Store" name "as a list of" name
test         = "Test" text ":" INDENT { expect | statement } DEDENT
expect       = "Expect" expr "to be" bound sum { "and" bound sum }
             | "Expect" expr "to be" [ comparison-words ] expr
             | "Expect" expr "to fail" [ "with" expr ]
             | "Expect" condition
```

A record or data type can't be called number, numbers, whole number, integer, text, texts, money, date, list, map, or
optional, the names of kinds of value (TC203). A default (`(… if not given)`) is a fixed value, and inputs with a default come after the inputs without one (TC404).

### 3.3 Statements

```text
statement    = "say" expr | "print" expr
             | "Set" target "to" expr [ ":" INDENT { name ":" expr } DEDENT ]
             | target "becomes" expr               (the same as "Set" target "to" expr)
             | "Increase" target "by" expr | "Decrease" target "by" expr
             | "Add" expr "to" target [ "in heap order" ] | "Remove" expr "from" target
             | "Remove the smallest from" target "in heap order" | "Put" target "in heap order"
             | "Add" expr "to the front of" target  (a queue)
             | "Sort" target [ "by" name [ "descending" | "ascending" ] ] | "Reverse" target
             | "Swap" target "with" target         (the same as "Set" a "," b "to" b "," a)
             | "Give" [ "back" ] ( expr | expr "," expr { "," expr } ) [ "with status" expr ]
             | "Stop with" expr [ "and status" expr ]
             | choice | depending | for-each | repeat
             | one-line "when" condition | one-line "otherwise"                            (experimental)
             | "Open file" expr "to" ( "read" | "write" ) "as" name ":" INDENT block-lines DEDENT
             | "Open" library-call "as" name ":" INDENT block-lines DEDENT       (closed when the block ends)
             | "Write" expr "to" name | "Close" name            (an open file)
one-line     = a "say", "print", "Set", "Increase", "Decrease", "Add", "Remove", "Give", or "Stop with" statement
             | statement NEWLINE "If this fails:" INDENT block-lines DEDENT
target       = name | expr "'s" name | expr "at" expr

choice       = ( "When" | "If" ) condition ":" INDENT block-lines DEDENT
               { "Otherwise" ( "when" | "if" ) condition ":" INDENT block-lines DEDENT }
               [ "Otherwise:" INDENT block-lines DEDENT ]
depending    = "Depending on" expr ":" INDENT { name ":" INDENT block-lines DEDENT }
               [ "Otherwise:" INDENT block-lines DEDENT ] DEDENT
for-each     = "For each" name [ "and" name ] "in" ( expr | expr "," expr { "," expr } ) ":" INDENT block-lines DEDENT
             | "For each" name "from" expr "to" expr ":" INDENT block-lines DEDENT
             | "For each" name [ "from" expr ] "below" expr [ "by" expr ] ":" INDENT block-lines DEDENT
               ("below n" is "to n - 1"; without "from" it counts from 0)
repeat       = "Repeat" ( "while" condition | "until" condition | expr "times" ) ":" INDENT block-lines DEDENT
             | "While" condition ":" INDENT block-lines DEDENT   (the same as "Repeat while")
```

**One-line forms (experimental).** `Give "A" when score is at least 90` means the same as a `When` block holding
that one line; `Give "F" otherwise` is the `Otherwise` of the line or block just above it. `To grade with score:`
names the inputs on the `To` line, the way a call gives them (`grade with 95`); it has no `Receive` line (TC111).
A line is read as a one-line form only when it does not read as written, so every program that ran before means the
same. `×` and `÷` are `*` and `/`.

**Several values.** `Give a, b` gives the group `(a, b)`, and `For each x in 1, 2, 3:` goes through the group
`(1, 2, 3)`. A line is read this way only when it does not read as written and is not a one-line form, so every
program that ran before means the same: `Give larger with a, b` is a call with two values. Nothing may follow the
last comma, and every other statement needs the brackets of a group (TC112).

**Shorter loops.** `For each i below n:` counts 0, 1, … n - 1, and `from a below n` starts at `a`: `below n` is
`to n - 1`. The same words count in a list made from a list (`i * i for each i below 4`), in its last `for each`.
`n separate lists` is a list of `n` new empty lists, and `Swap a with b` is `Set a, b to b, a`. Each is read only
where the line did not read before, so a name that holds `below` or `separate`, or a function called `swap`, keeps
its meaning.

**Heap order, a search by halving, counts in one pass.** `Add x to h in heap order`,
`the smallest taken from h in heap order`, and `Put h in heap order` keep a list as a heap: the smallest item first,
and each step walks one path of the list. `count below x in sorted xs` and `count at most x in sorted xs` halve a
sorted list. `count of each item in xs` is a map from each different item to how many times it is there, in the order
first seen. A list of yours called `heap order` keeps its meaning. See [core.md](./core.md).

**A queue.** `an empty queue` and `a queue of xs` make a row of items that is quick at both ends: `Add x to q` (the
back), `Add x to the front of q`, `the first taken from q`, and `the last taken from q` move no other item. It is
read like a list (`count of`, `For each`, `contains`, `at`, `first of`, `last of`) and changed only at its ends. A
queue and a list are different kinds: `queue of T` is the kind's name, where no record is called `Queue`. A name of
yours called `queue`, `front`, or `empty queue` keeps its meaning; on a list, `the first taken from` means and costs
what it did. See [core.md](./core.md).

`Give … with status` is only for endpoints (TC218). `Stop … and status` may be anywhere; the status counts when the
program is answering a request. An open file is closed once, however its block ends. It can be read, written to, closed, and given to a function that
receives a file, and nothing else (TC220 to TC223).

`Depending on` must name every
alternative of the data type, or have `Otherwise:` (TC215). The kind of its value must be known, and of the value
before `is alternative-name` (TC305).

### 3.4 Expressions

From the loosest to the tightest binding:

```text
condition    = expr
expr         = or-expr
or-expr      = and-expr { "or" and-expr }
and-expr     = not-expr { "and" not-expr }
not-expr     = [ "not" ] compare
compare      = sum [ comparison ]
comparison   = "is" [ "not" ] sum | "is at least" sum | "is at most" sum | "is more than" sum | "is less than" sum
             | "is" [ "not" ] ( "before" | "after" ) sum
             | "is" bound sum { "and" bound sum }
             | "is between" sum "and" sum | "is in" sum | "contains" sum | "does not contain" sum
             | "is" ( "empty" | "positive" | "negative" | "zero" | "nothing" ) | "is" [ "not" ] alternative-name
             | "exists"                               (the same as "is not nothing")
             | ( "==" | "!=" | "<>" | "≠" ) sum | order { (name | numeric-literal) order } sum
order        = "<" | "<=" | "≤" | ">" | ">=" | "≥"
bound        = "at least" | "at most" | "above" | "below" | "fewer than"
             | ( "less than" | "more than" | "greater than" ) [ "or equal to" ]
sum          = product { ( "+" | "-" | "plus" | "minus" ) product }
product      = unary { ( "*" | "times" | "mod" ) unary | ( "/" | "divided by" ) unary [ "without the remainder" | "rounded down" | "rounded up" ]
             | "rounded" ( "down" | "up" )                 (the whole number below or above what is before it)
             | "rounded" "to" ( NUMBER [ "decimal" ] ( "place" | "places" ) | "cents" )   (as "round … to 2 places")
             | "**" unary | "bits" ( "and" | "or" | "xor" ) unary | "shifted" ( "left" | "right" ) "by" unary }
unary        = [ "-" ] postfix
postfix      = primary { "with" expr { "and" expr }    (calls the function the value before it is)
             | "'s" name | "at" expr [ "otherwise" expr ] | "as" plain-kind
             | "where" condition | "sorted" [ "by" name ] [ "descending" | "ascending" ]
             | "joined with" expr | "split at" expr | "replacing" expr "with" expr
             | "starts with" expr | "ends with" expr | "does not start with" expr | "does not end with" expr
             | "separate" ( "lists" | "sets" | "maps" | unary ) }   (a list: that many new empty ones, or the value made that many times)
primary      = number | money | percent [ "of" unary ] | text | "true" | "false" | "yes" | "no" | "nothing"
             | "[" [ expr { "," expr } ] "]" | ( "an empty list" | "an empty map" )
             | "date" text | "today"
             | name                                     (a value, or a function called with no inputs)
             | name "with" expr { "and" expr }          (a call)
             | name "(" [ expr { "," expr } ] ")"       (a call)
             | "the function" name                      (the function itself, as a value)
             | ( "a" | "an" ) [ "new" ] name [ "with" name expr { "and" name expr } ]      (a record)
             | ( "a" | "an" ) alternative-name name [ "with" name expr { "and" name expr } ] (an alternative)
             | "the" op "of" unary
             | "the" "remainder" "of" unary "/" unary
             | "the" ( "first" | "last" ) unary "of" unary | "items" unary "to" ( unary | "the end" ) "of" unary
             | ( "the" ( "first" | "last" | "smallest" | "largest" ) | "item" unary ) "taken from" name
             | "the smallest taken from" name [ ( "after" | "before" ) "adding" expr ] "in heap order"
             | [ "the" ] "count" ( "below" | "at most" ) expr "in sorted" unary     (found by halving)
             | [ "the" ] "count of each item in" unary                              (a map: each item, and how many)
             | "the position of" expr "in" unary | "the count of" expr "in" unary
             | ( "a set of" | "a map of" | "a queue of" ) unary | "an empty set" | "an empty queue" | "infinity"
             | "(" expr "," expr { "," expr } ")"          (a group)
             | expr "for" ( "each" | "any" | "every" ) names ( "in" expr | "from" expr [ "down" ] "to" expr ) [ "where" condition ]
             | name "from" unary                        (a field of each item)
             | "round" unary [ "to" unary "places" ]
             | "read file" unary
             | expr step ( "after" | "before" ) expr                 (another date; step = day(s), week(s), month(s), or year(s))
             | "days from" expr "to" expr                           (a whole number, below 0 when the second is earlier)
             | "next line of" name                     (an open file: text, or nothing after the last line)
             | "the answer from" method text [ "with" expr ] [ "using" primary [ "in header" text ] ] [ "as" kind ]
             | "the secret" text                        (an environment variable: letters, digits, and _)
             | "?" [ kind ]                             (a hole: the program is a draft and does not run)
             | "(" expr ")"
op           = "sum" | "total" | "average" | "count" | "smallest" | "largest" | "length" | "first" | "last" | "words"
             | "lines" | "parts" | "lowercase" | "uppercase" | "trimmed" | "keys" | "values" | "absolute value"
             | "binary text"                 (a whole number written with only 0 and 1, as text: "101")
             | "greatest common divisor"     (of a list of whole numbers: the largest that divides them all)
             | "JSON data in" | "JSON text"
plain-kind   = "number" | "whole number" | "money" | "text" | "yes/no" | "yes or no" | "date" | "list" [ "of" kind ]
(an input may also be "file to read" or "file to write", with "and close" when the function is the one that closes it)
method       = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
```

The text after `date` is a date in the calendar, written YYYY-MM-DD or YYYYMMDD (TC305 otherwise).

`the answer from GET …` has no `with` (TC112). `using` takes a secret (TC305), and the text after `in header` is
written out (no `{…}`). A secret goes only into `using`, `is`/`is not`, a list, or a call of a function (TC307).

A call through a value (`check with x`, `heap's less with a and b`, `(steps at 2) with 11`) runs the function it holds.
The name of a program's own value wins: after `Set function double to 5`, `the function double` is 5.

`'s` follows a name (`order's total`, `order's customer's name`), not a value in parentheses or an entry: give
`customers at 1` a name first. `at` takes the value right before it.

**Brackets a line does not need.** The grammar above already groups a line the way it is read aloud, so these pairs
are the same expression: `(count of xs) - 1` and `count of xs - 1` (`the` *op* `of` takes one `unary`),
`(xs at i) is below t` and `xs at i is below t`, `(2 * n) + 1` and `2 * n + 1`, `(a is 1) and (b is 2)` and
`a is 1 and b is 2`. `at` takes one `unary`, so `xs at i + 1` is `(xs at i) + 1` and the next entry is written
`xs at (i + 1)`. An entry of an entry, `grid at r at c`, is `(grid at r) at c` when `r` is not known to hold
entries (a list, a map, or a text); the checker decides, by the kinds it knows. A translation is printed without
the brackets of the first kind, and keeps a bracket wherever a reader could split the line another way
(`(prices at 1) * 2`, `(a mod n) + 1`, a call next to arithmetic).

### 3.5 Kinds of value

```text
kind         = "number" | "whole number" | "text" | "yes/no" | "yes or no" | "money" | "date"
             | "list" [ "of" kind ] | "map" [ "of" kind "to" kind ] | "optional" kind | "function" | name
             | "queue" [ "of" kind ]               (where no record is called Queue)
```

A `name` kind is a record or data type the program defines. A plural (`list of Orders`) names the same kind.

### 3.6 Screens and endpoints

```text
screen       = "Screen" name ":" INDENT { screen-input | remember } [ opened ] { show | choice } DEDENT
opened       = "When opened:" INDENT block-lines DEDENT
screen-input = "Receive" input { ( "," | "and" ) input }
remember     = "Remember" name [ "as" kind ] ( "," | "" ) "starting at" expr
show         = "Show" expr
             | "Show a heading" ( text | ":" expr )
             | "Show a list with each" name "in" expr ":" INDENT { show | choice } DEDENT
             | "Show a row:" INDENT { show | choice } DEDENT
             | "Show a" ( "text box" | "number box" | "date box" | "password box" ) text "for" name
             | "Show a choice" text "for" name "from" expr
             | "Show a button" text [ "(off when" condition ")" ] ":" INDENT "When pressed:" INDENT block-lines DEDENT DEDENT
             | "Show a button" text "that opens" name
             | "Show" name ":" INDENT { name ":" expr } DEDENT

endpoint     = "When someone calls" method path ":" INDENT { receive [ "from the cookie" text ] } { block-line | cookie } DEDENT
cookie       = "Set the cookie" text "to" expr | "Remove the cookie" text
path         = "/" { path-part | "{" name "}" }        (the name between { } is one word)
```

A program with screens is built for React (TC406). Endpoints and calls to other services run on Python, the Thunder
engine, and TypeScript (TC411 elsewhere); a screen can call, but not answer. A path has each `{name}`
once (TC203). A request is answered by the endpoint whose path fits; literal parts win
over `{parts}`, then the first one written. Stored lists run on those, Go, and Rust (TC410 elsewhere).

### 3.7 Missions

A mission is written in the same sentences as a program. `Mission: <name in words>` at the left edge, as the
file's first line that is not blank or a comment, makes the file a mission (`Mission: Refund once` is the mission
`RefundOnce`). Its lines:

```text
mission-file = ("Mission:" | "Service:" | "Event:" | "API:" | "Experience:" | "Pattern:") words  (the first line)
             { "Goal:" text | "Why:" text | "Problem:" text            (more text on indented lines)
           | "Receive" field { ("," | "and" | ", and") field }       (or "Receive:" with one field per line)
           | "Give" field { ("," | "and") field }
           | "Needs" name { ("," | "and") name }
           | ("Guarantee" | "Never") text promise-detail*
           | decision | test | system | experience | block }
field    = words "as" kind-words   |   ("a" | "an") Kind   |   words
kind-words = "money" | "text" | "yes/no" | "a whole number" | "a number" | "a date" | ("a" | "an") Kind
                                (an older "a Money" still reads as money)
promise-detail = "because" text   |   "Checked by" text   |   "Checked:" text   |   "Note" lens ":" text
decision = "To" words ":" NEWLINE
             INDENT "Receive" words { ("," | "and") words }
             { "Give" answer "when" condition [ "(" rule-name ")" ] }
             "Give" answer                                            (the answer when no rule fits)
test     = "Test" '"' case '"' ":" NEWLINE
             INDENT "Expect" decision-words [ "with" words value { ("," | "and") words value } ] "to be" answer
system   = ("Service" | "Event" | "API") ":" words NEWLINE INDENT { system-line }
system-line = ("Owns" | "Consumes" | "Publishes" | "Published by" | "Consumed by" | "Errors" | "Needs") [":"] list
           | ("Database" | "Owner") ":" text   |   "Payload" ":" field { ("," | "and") field }
           | METHOD path   |   ("Receive" | "Give") ["a" | "an"] Kind   |   "Guarantee" text   |   block
experience = ("Experience" | "Pattern") ":" words NEWLINE INDENT { block }   ("Actor Learner", "Journey HappyPath:",
                                "State Empty:", "Responsive:", "Accessible:", "Follows RecoverableUpload")
block    = Word [text] [":"]   (any other mission block, its keyword capitalised: "Lifecycle Invoice:",
                                "Outcome contract Speed:", "Target:", "Title: …", "For Persona")
```

- Names are plain words: `idempotency key` is the name `idempotencyKey`; a decision `To invoice for key:` is
  `InvoiceForKey`. `a Customer` alone is the field `customer` of kind `Customer`. Thunder's kind words work as in
  programs: kinds you can't count take no article (`as money`, `as text`, `as yes/no`), the rest do (`as a whole
  number`, `as a number`, `as a date`, `as an Invoice`); an older `as a Money` still reads the same.
- A condition uses Core's words: `is`, `is not`, `is at least`, `is at most`, `is more than`, `is less than`, `and`,
  `or`, `not`; a decision's inputs are written as their words (`key seen is true`). Text in quotes is never changed.
- A rule is named, when it needs a name, in brackets at its end: `Give Reject when not order approved (unapproved)`.
  A rule without a name is known by its place (`rule 2`).
- A service, event or API is written the same way: `Service: Billing service` with `Owns Invoice and PaymentAttempt`,
  `Consumes OrderApproved`, `Publishes InvoiceCreated`, `Database: Postgres`, `Owner: Finance`; `Event: Invoice created`
  with `Published by BillingService`, `Consumed by …`, `Payload: an InvoiceId and total as money`, `Guarantee …`;
  `API: Create invoice` with `POST /invoices`, `Needs Auth`, `Errors NotFound and Conflict`, `Receive a Request`,
  `Give an Invoice`. An experience is `Experience: Upload study material` with `Actor Learner`, `Journey HappyPath:`,
  `State Empty:` (its lines `Explain …`, `Offer …`, `Preserve …`), `Responsive:` (`Support Mobile`), `Accessible:`
  (its requirements as listed), and `Follows RecoverableUpload`; a pattern is `Pattern: Recoverable upload`. A file
  whose first line is one of these is read in sentences too.
- A mission names no profiles. The compiler works them out from the mission's own words: a persona, customer,
  evidence, outcome or metric is the product profile; an experience or pattern, experience; a capability or
  interface, system; a release, result, learning or outcome contract, delivery; a component, artifact or style intent,
  design. An older `Use product` line still works, and wins when it is there.
- Tests of one decision that follow each other are one test of that decision; each `Test "…":` is one case.
- `Checked by test X`, `Checked by static`, `Checked by formal` say how a promise is checked (the kinds are
  assertion, static, runtime, evidence, tool, approval, formal); `Checked: <anything>` keeps the words as written.
- A line the compiler cannot read in a mission's `To` or `Test` is an error that names its line and says what to
  write.

The older form (lowercase blocks: `mission X`, `goal`, `input`, `guarantee`, `decision`, `rule`, `test`, and the
others in the [syntax overview](./syntax-overview.md) and [spec v0.2](./spec-v0-2.md)) is accepted unchanged, and both
forms can be mixed in one file: a lowercase block inside a sentence mission means what it always meant.
`thunder upgrade` rewrites a mission in sentences, keeping comments, and keeps any block whose sentence form would
not mean exactly the same. Every mission that 2.0 accepts is accepted by every 2.x compiler, and means the same.

## 4. Examples

Each example on this page is a complete program; a test compiles every one with the 2.0 compiler.

```thunder
A Payment is one of:
  Successful with amount as money
  Declined with reason as text
  Pending

Keep review limit at $100

To describe:
  Receive payment as Payment
  Depending on payment:
    Successful:
      When payment's amount is at least review limit:
        Give "paid {payment's amount}, to review"
      Give "paid {payment's amount}"
    Declined:
      Give "declined: {payment's reason}"
    Pending:
      Give "waiting"

say describe with a successful Payment with amount $120

Test "describe says what happened":
  Expect describe with a pending Payment to be "waiting"
  Expect describe with a declined Payment with reason "no funds" to be "declined: no funds"
```

```thunder
An Account has:
  Owner is text
  Balance is money
  Never allow a negative balance

Set ada to an Account with owner "Ada" and balance $10
Set ada's balance to ada's balance - $50
If this fails:
  say "Not allowed: {error}"

Set totals to an empty map
For each word in the words of "the cat and the hat":
  Set totals at word to (totals at word otherwise 0) + 1
say totals at "the"

For each n from 1 to 3:
  When n is 2:
    say "two"
  Otherwise:
    say n
```

## 5. Meaning

What a valid program does is specified in [What Thunder means](./meaning.md), topic by topic: decimals, division,
rounding, text, nothing, changing values and Never rules, errors, large numbers and money, and effects. Each rule
names the tests that run it on Python, the Thunder engine, TypeScript, C#, Rust, Go, and Java and require the same
result from all of them. A rule written there is part of this specification; the list of what no cross-target test
covers yet is part of it too.

## 6. Diagnostics

Every problem the compiler reports has a **code**. The codes and what each one means are frozen: in 2.x a code is
never removed, renamed, or reused for something else. New codes may be added. The **wording** of a message, its hint,
and the suggestions in it are not frozen: they get clearer from release to release. A test checks that this table
lists exactly the codes the compiler has (`CODES` in `compiler/src/core/diagnostics.mjs`).

| Code | Meaning |
|---|---|
| TC101 | Tabs are not used for indentation |
| TC102 | A line is indented but nothing opens a block above it |
| TC103 | A line ends with ":" but has nothing indented under it |
| TC104 | Indentation does not line up with an earlier line |
| TC105 | A line could not be read |
| TC106 | Text is missing its closing quote |
| TC107 | Brackets or parentheses do not match |
| TC108 | Something is missing from this statement |
| TC109 | "Otherwise" without a "When" or "If" before it |
| TC110 | "If this fails:" without a statement before it |
| TC111 | "Receive" is not the first line of a "To" block |
| TC112 | Something extra at the end of a line |
| TC113 | A line under a record or call written as a block is not "name: value" |
| TC114 | A field or an input is given twice |
| TC115 | A function called with names has no input of that name (or its inputs are not known) |
| TC116 | A function called with names is missing an input it needs |
| TC117 | Lines like "name: value" with no record or function call to give them to |
| TC118 | A line inside a Screen is not something a screen can show |
| TC119 | "Receive" or "Remember" is not at the top of a Screen |
| TC120 | A hole (?, ?number) in a draft: the program does not run until it is filled in |
| TC121 | A Needs or Promise line that is not at the top of a function, or that does not read |
| TC201 | Unknown name |
| TC202 | A name uses a word that belongs to Thunder |
| TC203 | A name is defined twice |
| TC204 | A function uses a value from the main program |
| TC205 | A kept value is changed |
| TC206 | Unknown field |
| TC207 | Wrong number of values given to a function |
| TC208 | "Give" outside a "To" block |
| TC209 | Unknown record |
| TC210 | A record is missing a field |
| TC211 | A name is used before it is set |
| TC212 | Unknown screen |
| TC213 | An input of a screen is changed |
| TC214 | A screen is given an input it does not have, or is missing one it needs |
| TC215 | "Depending on" leaves out an alternative of the data type (and has no "Otherwise") |
| TC216 | A field only some alternatives have, read where the alternative is not known |
| TC217 | An alternative a data type does not have, or a value built without saying which alternative it is |
| TC218 | An HTTP status (Give … with status, Stop … and status) outside an endpoint |
| TC219 | Inside where or sorted by, a name that is both a field of each item and a value of yours (the field wins, so your value is hidden) |
| TC220 | An open file is used after it was closed or handed over, or closed twice; or what a library opened is closed inside its block |
| TC221 | An open file, or what a library opened, is kept, given back, or used somewhere that could outlive its block |
| TC222 | An open file is used in a way that was not lent: written when opened to read, or closed by a function it was only lent to |
| TC223 | One file is open twice, or given twice to one function, while it is written |
| TC301 | Money and a plain number are mixed |
| TC302 | Values of different kinds are compared |
| TC303 | A name changes kind |
| TC304 | A condition is not yes/no |
| TC305 | This kind of value cannot do that |
| TC306 | Unknown kind of value |
| TC307 | A secret where it could show or leave the program |
| TC401 | Thunder Core does not know this action yet |
| TC402 | Thunder Core does not support this yet |
| TC403 | A "Never" rule names more than one changing value |
| TC404 | A default for an input must be a fixed value, after the inputs without one |
| TC405 | A Python module ("Use") can be used only when compiling to Python |
| TC406 | A Screen is built only for React (--target react) |
| TC407 | A step that cannot run when a button is pressed |
| TC408 | An npm package ("Use … from npm") can be used only when compiling to TypeScript |
| TC409 | A .NET library ("Use … from .NET" or "from NuGet") can be used only when compiling to C# |
| TC410 | A stored list ("Store … as a list of …") runs on Python, TypeScript, Go, Rust, and the Thunder engine only, for now |
| TC411 | An endpoint, a call to another service, or a secret in a program compiled to a target without them yet |
| TC412 | A Java, Go, or Rust library can be used only when compiling to its own language |
| TC413 | Two versions of one package in one program |
| TC414 | A file that another one uses (`Use "rules.thunder"`) was not found, has problems, or uses that one back |
| TC501 | Divided by zero (runtime) |
| TC502 | Nothing used where a value was needed (runtime) |
| TC503 | A field or entry is missing (runtime) |
| TC504 | A Never rule was broken (runtime) |
| TC505 | An Expect check failed (runtime) |
| TC506 | Values of different kinds were mixed (runtime) |
| TC507 | The program stopped with a message (runtime) |
| TC508 | Library code used through "Use" failed (runtime) |
| TC509 | A value could not be converted (runtime) |
| TC510 | A call to another service failed: it could not be reached, or it answered with a problem (runtime) |
| TC511 | A secret the program reads is not set where it runs (runtime) |
| TC512 | A function called itself too deeply (more than 997 calls inside each other) (runtime) |
| TC601 | A value that may be nothing is used as if it is there (thunder check --strict) |
| TC602 | A step that can fail, with nothing said about what to do then (thunder check --strict) |
| TC603 | A function that can stop is called, with nothing said about what to do then (thunder check --strict) |
| TC604 | A function whose inputs name no kind is given kinds its steps can not work with (thunder check --strict) |

TC1xx are problems reading a line, TC2xx problems with names, TC3xx problems with kinds, TC4xx things a target or
this version does not do, TC5xx problems while running. A draft (holes, TC120, and nothing else) never runs or builds.

## 7. The compatibility promise

From 2.0.0 on:

1. **A valid 2.0 program stays valid in every 2.x release, and means the same.** It gives the same output and the
   same errors (by code) on every target that runs it. A release may make a program that was refused valid (a new
   feature, a new target), never the other way round.
2. **A fix to a bug in a meaning rule is not a new meaning.** When an engine or target differs from
   [What Thunder means](./meaning.md), the engine is fixed, not the rule; the fix is listed in the release notes.
   A request that does not finish well puts stored lists back. A field in a stored file that the record does not have is
   kept in the file. Each `Test` starts with empty stored lists. Never rules are checked on each step of a `For each` that counts with their name, since 2.0 checked them only on
   `Set`, `Add`, and the like. When the only fix is to say the problem before running, a program that could not do what it says is refused.
   Refused since 2.0 as such fixes:
   - `Depending on` or `is alternative-name` with a value whose kind is not known (TC305).
   - A field only some alternatives have, read after the name was set again (TC216).
   - A record or data type with the name of a kind of value (TC203).
   - `the answer from GET …` with a value (TC112), and a path that has the same `{name}` twice (TC203).
   - `date text` where the text is not a date in the calendar, written YYYY-MM-DD (TC305).
3. **Diagnostic codes are frozen** (section 6); messages may get clearer.
4. **A change that would break programs waits for language 3.** Before it ships, the compiler warns about the old
   form for at least one minor release, and `thunder upgrade` rewrites programs to the new form, checked by running
   them before and after on every engine.
5. **What is not covered**: what `thunder read` prints (Thunder Text), the wording of messages, the shape of the
   generated Python, TypeScript, C#, Go, Rust, Java, and React code, and command output. Data formats other tools read
   carry their own version (`thunder-examples-v1`, `thunder-template-v1`, `intent-proof-v1`, `evidence-event-v1`, and
   the others) and change only by adding a new version.

The policy and the version field are new in 2.0; earlier versions (0.x and 1.x) changed freely, and their programs
are read as language 2.
