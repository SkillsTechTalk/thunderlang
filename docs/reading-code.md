# Read code you don't know

You can understand what an application decides without knowing its language. ThunderLang reads the decision rules in a codebase and shows each one three ways: in plain English, in ThunderLang, and rewritten in a language you already know.

It works on TypeScript, JavaScript, Python, Go, Rust, Rattle, C#, Java, Kotlin, PHP, and Ruby. It runs deterministically, with no AI, in your browser at [/read](/read), in your terminal, and inside coding agents.

## What you get

For every function in a file, the reader reports one of four kinds of item:

| Kind | What it means |
| --- | --- |
| Decision | The function chooses between fixed answers. You get its rules, top to bottom, as "If ..., the answer is ...". |
| Function | The function does other work. You get its inputs and output, and the lines it could not turn into rules. |
| Error | An error the code raises. |
| Test | A test found in the file. |

A decision reads like this, from Java you may never have written:

```text
If creditScore is less than 500, the answer is Decline.
Otherwise, if amount is at most 5000 and creditScore is at least 700 and verifiedIncome, the answer is Approve.
Otherwise, the answer is Review.
```

## A whole repository

Point the reader at a folder and it reads every supported file into one index you can search. On [/read](/read), choose **A whole folder**: the files are read in your browser and nothing is uploaded. In the terminal, pass a folder instead of a file.

Beyond decisions, a repository reading includes:

- **Routes**: HTTP handlers named by method and path, such as `POST /refunds`. It recognizes Express, Fastify, and similar `app.get(...)` handlers, Go `HandleFunc` and router methods, Python `@app.get` and `@app.route`, Spring `@GetMapping`, ASP.NET `[HttpGet]`, and NestJS `@Get()`.
- **Checks**: early exits inside any function, read as rules. For example: "Responds 401 if not req.user", "Fails with InsufficientFunds if balance is less than amount", "Stops early and returns nothing if not order". Routine Go error passing (`if err != nil { return err }`) is left out because it is plumbing, not a rule.

Two filters answer the questions people new to a codebase ask most:

- **Answer**: where does the code decide `Decline`, respond `401`, or fail with `NotFoundError`?
- **Input**: which rules use `creditScore`?

```bash
thunder read .                                   # a summary and the answers the code gives
thunder read . --kind route                      # every HTTP route
thunder read . --kind route --answer 401         # routes that can respond 401
thunder read services --answer Decline --in python
thunder read . --input creditScore --lang java,go
thunder read . --path payments/ --json
```

Dependency and build folders (`node_modules`, `vendor`, `target`, `dist`, `build`, virtual environments, and similar) are skipped, along with type declarations and minified files. Generated files and files over 400 KB are listed as skipped, with the reason.

## In your terminal

```bash
thunder read LoanPolicy.java
thunder read src/billing.go --search refund
thunder read fraud.rs --kind decision --in python
thunder read grading.py --json
```

With a file and no other option, Thunder reads the whole file in plain words, for someone who does not read code,
and in fewer lines than the code itself: first what the file lets people do (each web request, function, or rule on
one line, with the author's own comment when there is one), then the fixed values it uses (`max daily dose mg =
4000`), then what each one decides. Every answer it can give is one line, with what leads to it, in the order the code
checks: after an "If" that answers, the next line starts "Otherwise", so the first that holds is what happens. A
yes/no answer is one line ("Gives back whether age is at least 18"), and a list question says its test ("the first
item in users whose id is id"). The reading is never meant to be longer than the code, and a test holds it to that.
Then what it does along the way. Every answer is named with its
status and message. A condition or answer Thunder cannot put into words is shown as the code it is, marked `?`, never
guessed at. It is read the same way every time, with no AI.

```text
── POST /api/workspaces/:id/invite · Invite someone to a workspace  (line 11)
  If caller is not set: stops with 401 Unauthorized
  If email is not filled in: stops with 400 Bad Request: "email is required"
  If caller role is not set or caller role is not one of "owner", "admin": stops with 403 Forbidden: "Only owners and admins can invite"
  If "is email member?" is yes: stops with 409 Conflict: "User is already a member"
  Otherwise: answers 201 Created with invite
  Along the way: Gets caller · Checks what was sent against the invite body rules, as body
```

`--steps` shows every step instead, as a small yes/no diagram for each action (`▶` start, `◆` a question, `•` a step,
`✗` stops with an error, `■` the answer); `--level flow --focus "<name>"` shows one.

A folder reads as a table of contents in the same words: the requests it answers (each with its author's comment),
the errors it can answer with and how many requests can, and what each file can do. Test files are counted, not
listed. `thunder read <folder> --list`, or any filter (`--search`, `--answer`, `--kind`, `--path`), gives the
searchable list.

**A file Thunder does not read says so.** A Makefile, a Nix file, a GitLab CI or Azure pipeline, an Ansible playbook, plain
YAML or JSON, a batch file, or any extension Thunder does not know is not read as some other language. `thunder read
Makefile` stops with "Thunder does not read Makefiles yet, so it says nothing about Makefile" (exit status 2), and
`readCode` gives `language: 'not-read'`, no items, and the reason in `notRead`. If the file holds code in a language
Thunder reads, name it: `thunder read build.inc --from python`.

- `--list` gives the item list instead (each item, its rules in Thunder, and the lines Thunder did not read).
- `--json` gives the same reading as data, for OpenThunder and other tools.
- `--search` keeps items whose name, inputs, conditions, answers, or plain-English reading contain every word you give.
- `--kind` keeps only `decision`, `function`, `error`, or `test` (comma-separated).
- `--in` rewrites each decision in `typescript`, `python`, `go`, `rust`, `csharp`, or `java`.
- `--from` sets the source language when the file extension does not.

## Read at one depth

The same five levels OpenThunder shows, in the terminal. Each answers one question:

| Level | The question it answers |
|---|---|
| `big-picture` | What is it, and what can it do? |
| `flow` | How does one action or rule go? |
| `details` | Exactly what happens: every way it ends, what it changes and when, and what the code cannot tell you |
| `text` | What does it say, in words? (Thunder Text) |
| `original` | Which code says so? (the exact lines, with their numbers) |

```sh
thunder read library.py --level big-picture
thunder read library.py --level flow --focus "Return book"
thunder read library.py --level details --focus "Return book"
thunder read library.py --level original --focus "late fee"
thunder read src/ --level big-picture          # a whole folder
thunder read library.py --level flow --focus "Return book" --json   # the model level itself
```

```text
Flow · Return book  (library.py:30)
How does it go?

  ▶ You give it: student, book, days late
  ◆ Is book in the student's books?  (line 32)
      yes → carry on
      no →
          ✗ Stop: NotBorrowed: "This student does not have this book"  (line 33)
  • Removes book from student's books  (line 34)
  ◆ Is days late more than 0?  (line 35)
      yes →
          • Works out fee from late fee  (line 36)
          • Adds fee to student's fees  (line 37)
      no →
          • Adds 1 to the student's thanks  (line 39)
  ■ Done
```

`--focus` takes the name of an action, rule, or Thing (case, spaces, and `_` don't matter). Without it, `flow` and
`details` list the choices as ready-to-run commands. Every level ends by suggesting the next one. A step Thunder
could not explain is marked `[not read: shown as code]`; `--level original` shows the line itself.

## React and Angular screens

A React component (a function or arrow that returns JSX, including `memo` and `forwardRef`) and an Angular
`@Component` class are read as **screens**: what a person sees and does.

```text
$ thunder read src/Cart.tsx --level flow --focus cart
Flow · Cart  (React screen, Cart.tsx:12)

  When items is empty, it shows only:
    • a paragraph: "Your cart is empty"  (line 20)
  It shows:
    • a heading: "{title}"  (line 24)
    • a list  (line 25)
        • one of these per item in items:  (line 26)
            • a row: "{item's name}: {item's price}"  (line 26)
    • a text box: "Coupon code" (showing coupon); when it changes: sets coupon to what was typed or chosen  (line 31)
    • a button: "Checkout" (turned off when …); when it is pressed: tells the parent (on checkout)  (line 33)
```

| Read | React | Angular |
|---|---|---|
| What it receives | props (destructured or `props.x`), with their types when the file declares them | `@Input()`, `input()`, `input.required()` |
| What it remembers | `useState`, `useReducer`, `useContext`, `useMemo`, other hooks | class fields, `signal()`, `computed()`, injected services |
| What it shows | the JSX it returns, and early returns (`if (…) return …`) | the template, inline or from `templateUrl` |
| Choices and lists | `cond && <X/>`, `a ? <X/> : <Y/>`, `list.map(…)` | `@if`/`@else`, `@for`/`@empty`, `*ngIf`, `*ngFor` |
| Events | `onClick`, `onChange`, `onSubmit`, … with what runs (a setter, a handler, a prop callback) | `(click)`, `(ngSubmit)`, … with what runs (`x.set(…)`, `out.emit()`, a method) |
| By itself | `useEffect` with its dependencies ("When coupon changes") | `ngOnInit`, `ngOnChanges`, `ngAfterViewInit`, `ngOnDestroy` |
| What it sends | (callbacks are props) | `@Output()`, `output()` |
| Other screens | components it renders, linked by name | elements it renders, linked by `selector` |

Elements are said in words ("a heading", "a button", "an email box", "a link … (to /settings)"); `div`, `span`, and
other wrappers are left out. Every line keeps its line number in the file (for a `templateUrl`, in the template).

**Not read yet, and said so:** spread props (`{...rest}`), expressions in what a screen shows other than names,
conditions, and `.map`, render props, `*ngIf … else` templates kept elsewhere, other structural directives, and
`@switch`/`@defer` blocks. Each is listed under "Not read" (and marked `?` in `thunder read --level`), never guessed.
A folder read brings each `*.component.html` with its component; reading one Angular file also reads its
`templateUrl` file next to it. Screens are in the model (`model.screens`) that OpenThunder reads.

**Pages and parts.** Each screen has a `role`: `page` when it is a Next.js page file (`app/**/page.tsx`, `pages/…`) or a component a router opens (Angular `Routes`, React Router `element={<X />}`), with `roleWhy` saying which; `part` when another screen shows it; `top` when nothing here shows it. The big picture lists pages first. A line Thunder did not read has `notRead: true` and its exact `code`.

## Try a rule: what if?

`thunder try` runs one rule from your code on values you choose, and shows the answer and why, check by check.

```text
$ thunder try register.ts --with "age=15, parent approved=no"
Answer: Declined
Why:
  ✗ the age is at least 18  (it is 15), so not Allowed
  ✗ it is parent approved  (no), so not Allowed
  → none of the rules matched, so: Declined (otherwise)
```

Without `--with`, Thunder asks for each value and offers to try another case. `--focus "<rule>"` picks a rule when
a file has several, and `--json` gives the result as data. Only rules can be tried: a rule decides and changes
nothing. An action (which may save, send, or call other code) is refused, with the command to read it instead. A rule
more complex than comparisons and yes/no checks is refused too, with the reason; Thunder never approximates it.
The answer comes from the same engine as the [rule editor](/try). Rules in a mission file (`thunder init` makes one)
can be tried the same way: `thunder try Mission.thunder --with "age=20"`.

## In a coding agent

The `intent_read` MCP tool takes the same options (`query`, `kinds`, `in`). For a repository, `intent_read_repo` takes a folder plus the same filters as the terminal (`kinds`, `languages`, `folder`, `answer`, `input`). It reads your local files, so it runs only in local agents such as Claude Code and Codex, never on the hosted endpoint. Ask your agent "what does this file decide?" and it can answer from the reading instead of guessing. See [ThunderLang for AI agents](/docs/mcp) to connect Claude Code, Codex, or ChatGPT.

## Share a reading

Every reading on the site has a **Copy link to this reading** button. The link opens the same function at the same level (Big Picture, Flow, Details, Text, or Original) for anyone who opens it.

- **A public GitHub file:** `https://thunderlang.dev/r/<owner>/<repo>/<branch, tag, or commit>/<path>?fn=<name>&level=<level>`. The reader's own browser fetches the file from `raw.githubusercontent.com` and reads it with the Thunder compiler. Nothing is sent to or stored by thunderlang.dev. Files up to 300 KB, public repositories only. A link to a commit always shows the same code; a link to a branch shows the file as it is now. Open one by pasting a GitHub address at [thunderlang.dev/r](https://thunderlang.dev/r).
- **Pasted code:** the code is compressed into the link after the `#` (`/r#code=…`). Browsers never send that part of a link to a server, so the code stays between you and the person you send it to. Code that would make the link longer than 8,000 characters can't be shared this way. Thunder says so instead of storing it somewhere.
- `fn` names the function: `send`, or `Session.send` for a method, plus `@<line>` when a file uses the same name twice (`BooleanUtils.toBooleanObject@851`).
- The preview image a chat app shows is drawn from the names in the link only (repository, file, function, level). It never includes the code.

## Famous code, read in Thunder

The [gallery](https://thunderlang.dev/gallery) shows functions from well-known open-source projects (Flask, Requests, Express, axios, NestJS, Go's `net/http`, fd, Apache Commons Lang, Json.NET, Redis, and the Sakila sample database), each pinned to a commit. Only the one source file each function lives in is kept on the site, with its license. Its readings aren't stored: the site reads those files with the current compiler at every build, so the pages improve when the reader does. A gallery page fails the build if the compiler can no longer find its function. Each page shows how many steps Thunder put into words and how many it shows as code. Every entry was checked by hand against its code, and readings that said something false or misleading were left out.

## What it reads, and what it does not

The reader recognizes the common ways code chooses an answer:

- `if` / `else if` / `else` chains that return a fixed value
- ternaries (`cond ? A : B`) and Python's `A if cond else B`
- Rust and Go tail forms such as `if cond { A } else { B }`
- `switch` and `match`: C-style switches with fall-through (TypeScript, JavaScript, Java, C#, Go), Java arrow switches (`case A, B -> "X"`), C# switch expressions with relational patterns (`>= 90 => "A"`), Go switches with no subject, Rust `match` with `|`, ranges (`1..=5`), and `if` guards, and Python `match`/`case`. A switch where any case does real work is listed as not read, rather than half-shown.
- Kotlin: functions with block or expression bodies (`fun f(x: Int) = ...`), `if` used as a value, `when` with and without a subject (values, `in 1..5`, `until`, `else`), `require` and `check` as checks, `throw` without `new`, and Ktor and Spring routes.
- PHP: `$variables` and `->` fields, `elseif`, `switch`, PHP 8 `match` (including `match(true)`), `throw`, Laravel `abort`, `abort_if`, and `abort_unless`, and Laravel `Route::post(...)` and `#[Route]` routes.
- Ruby: implicit returns (the last value is the answer), modifier `if` and `unless` (`return :review if amount > 1000`), symbols, `case`/`when` with ranges (`90..100` includes 100, `80...90` does not), `raise`, Rails `head` and `render status:`, and Sinatra routes. Predicate methods such as `user.admin?` read as the field `user.admin`; `nil?`, `empty?` and similar are not guessed and are shown as written.

Conditions can use comparisons, `&&`, `||`, `!`, `and`, `or`, `not`, parentheses, literals, inputs, and fields such as `order.total`. Java's `equals` becomes `==`, and enum answers such as `Verdict::Block` read as `Block`.

What a `!` or a `not` applies to is kept, by each language's own rules. `!(status === "cancelled")` reads as "status is not
"cancelled"". In `!status === "cancelled"` the `!` applies to `status` alone, so a yes or no is compared with a text: that
is listed under "Not read" with this reason, and its step shows the condition as code. `!ready == done` reads as "(not
ready) is done". Python's and Ruby's word `not` covers the whole comparison after it. In Ruby and PHP the words `and`,
`or`, and `not` hold more loosely than `&&` and `||`, and the reading has the brackets that shows: `a || b and c` is "(a or
b) and c". A bare value beside `and` or `or` (`x == 1 or 2`) is not read as "x is 1 or 2".

Anything else is listed under "Not read" with the line and the reason. That includes answers that are computed, conditions that call functions with arguments, loops, and side effects. The reader never fills a gap with a guess.

## Turn a reading into a rule

A reading tells you what the code does. To make that a rule the code must keep following, promote the decision to a contract. On [/read](/read), choose **Turn into a contract** on any decision. In the terminal:

```bash
thunder read LoanPolicy.java --promote decide --out Decide.thunder-human
```

The contract restates the rule in the readable notation and adds starter examples chosen where mistakes hide: one per rule, one for the fallback, and both sides of every number the rule compares against (for example `creditScore` at 499 and 500). Field paths such as `order.total` become plain inputs such as `orderTotal`, with a comment mapping them back.

The examples' answers are computed from the code, so they record what the code does **today**. That is the point: if someone later changes `creditScore < 500` to `creditScore <= 500`, the example at 500 fails. But it also means a bug in the code is copied into the examples. Have a person confirm each answer and change any that are wrong before you rely on the contract.

Then turn it into standard ThunderLang and check every change against it:

```bash
thunder human Decide.thunder-human --format source > Decide.thunder
thunder test Decide.thunder
```

Contracts answer with names, so a decision that returns numbers or computed values cannot be promoted yet. The tool says why.

## Read the result as inferred

A reading is inferred from code by pattern, not by running it. It tells you what the code appears to decide, not what anyone meant it to decide. To make a rule the source of truth, copy its ThunderLang into a `.thunder` file, add examples, and have a person approve it. From then on, `thunder verify-diff` checks every change against it.

## Rattle: code that carries its own promises

[Rattle](https://github.com/anthropics/rattle) is a research language from Anthropic. It looks like Rust, and a function can also carry a **contract**: what it needs from the caller, and what it promises back. Rattle's own tools check a proof of those promises when the program is built.

```rust
#[total]
pub fn withdraw(balance: u64, amount: u64) -> u64
    requires { amount ≤ balance }
    ensures { result ≡ balance ∸ amount }
{
    balance - amount
}
```

`thunder read account.rt` says the contract in words, above what the code does:

```text
Promises: it never crashes, and it always finishes
Needs: amount is at most balance
Promises: the answer is balance minus amount (never below 0)
```

- **A contract is a claim.** Thunder does not check the proof; building the program with Rattle does. Thunder never says a promise is proved.
- **No guessing.** A clause that Thunder cannot say completely in words is shown as its own code, marked `?`. In 298 of Rattle's own test programs and examples, 1,120 of 1,712 contract lines came out in words (December 2026).
- **Reviews compare contracts.** `thunder review` marks a removed or changed promise, or a new need, as a risk, because code that calls the function may rely on it. This holds even when the code inside did not change.
- **Translating to Thunder is at an early stage.** `thunder read account.rt --as-core` prints functions that work on numbers, text, and yes/no values. Most real Rattle code uses methods, borrowed values, and generics, which are refused with the reason. In the same 298 files, 73 of 1,366 functions came out whole. The contract is kept as comments, because the proof was about the Rattle code and not about the translation.

### Write it back as Rattle (experimental)

Read a Rattle file as Thunder, change one function, and write it back. Thunder rewrites only the body of what you
changed:

```
   account.rt ──▶ Thunder ──▶ you change `fee` ──▶ account.rt
                                                    fee's marks, signature, and contract: the file's own text
                                                    fee's body: new, written by Thunder
                                                    every other function: byte for byte as it was
```

```js
import { codeToCore, coreToRattle } from "@skillstech/thunderlang/program";

const reading = codeToCore(source, "rattle");                 // Rattle as Thunder
const edited = reading.core.replace("Give 5", "Give 3");      // your change
const r = coreToRattle(edited, { original: source, reading });
r.rattle;     // the file, with one body rewritten
r.functions;  // for each function: kept (the file's own text) or written (by Thunder), and why not if neither
r.checked;    // always false: Thunder does not run Rattle
```

- **Proofs you did not touch still fit.** A function you did not change is the same text, so its proof is about the
  same code. A file with no change comes back identical.
- **The contract is never rewritten.** `requires`, `ensures`, `#[total]`, and the signature stay as you wrote them. A
  proof that names steps of the old body (a branch, a loop) has to be redone in Rattle, and Thunder says so.
- **What Thunder will not do, it says.** It adds no function to a Rattle file and removes none. It leaves a body with
  proof steps in it (`prove!`, `ghost`) alone. `r.ok` is then false, and the file keeps its own text there.
- **Not checked by Rattle.** Thunder marks the file it changed with a first line that says so. Rattle's compiler
  needs x86-64 Linux and several hours to build, and Thunder never runs it. Build the file with Rattle to check it.

### A Thunder rule as Rattle (experimental)

A rule and its [claims](./claims.md) become one Rattle function. What is given becomes `requires`; each claim becomes
a named `ensures`:

```thunder
To shipping with total as money and member as yes/no:
  Give $0 when member or total is at least $50
  Give $5
```

```js
const r = coreToRattle(rule, { claims, file: "Shipping.thunder" }); // claims: readClaims(text).claims
```

```rust
// Written by Thunder from Shipping.thunder. Experimental: written by Thunder, not checked by Rattle. …
// Whole numbers and money are u64 here, because the claims say they are never below 0. Money is whole cents.
#[total]
pub fn shipping(total: u64, member: bool) -> u64
    ensures ship_1 { member ≡ true → result ≡ 0 }
    ensures ship_2 { total ≥ 5000 → result ≡ 0 }
{
    if member || total >= 5000 {
        return 0;
    }
    500
}
```

Only what means exactly the same is written. Whole numbers, money (as whole cents), yes/no, fixed answers such as
`"approve"` (an `enum`), and lists of numbers are. Text, decimals, records, and saved data are refused with the line
and the reason. A claim Thunder cannot say exactly in Rattle is left out and listed in `left`, and `ok` is false: for
example a subtraction, because Rattle's minus on whole numbers stops at 0 and Thunder's goes below. Thunder's whole
numbers have no limit; Rattle makes you prove that none overflows, so the two can never quietly differ.

### Check a Rattle contract without Rattle (on Thunder's translation)

`claimsFromRattle` turns each contract into a claims file. `thunder prove` then checks it with Z3 and shows an input
that breaks it:

```js
import { codeToCore, claimsFromRattle } from "@skillstech/thunderlang/program";
const [first] = claimsFromRattle(codeToCore(source, "rattle"), { file: "approve.rt" });
// first.claims: a claims file. first.left: the clauses with no exact Thunder condition, never dropped quietly.
```

```text
  ✔ Proven      ONLY   Rattle: if the answer is yes, then amount is at most 10000, and days is at most 30
  ✘ Violated    EVERY  Rattle: if amount is at most 10000, and days is at most 30, then the answer is yes
      Broken when amount is 0 and days is 30: it gives no. Run again in Thunder: the same.
```

This is about **Thunder's translation** of the function, and the result says so. It is a fast first check with an
example you can run. It is not Rattle's proof: that covers the real code, down to the machine. A Thunder claim is
also a little stricter: it is broken when the function stops, where Rattle's `ensures` speaks only of calls that return.

### A need, checked when it runs

Rattle makes every caller prove a `requires`, and checks nothing when the program runs. Code translated to Thunder has
callers nobody proved. With `codeToCore(source, "rattle", { contracts: "checks" })`, each need Thunder can say exactly
becomes a first line of the function, in every language Thunder writes:

```thunder
#   Needs (checked when this runs): amount is at most balance
To withdraw with balance as whole number and amount as whole number:
  Stop with "Needs: amount is at most balance" when not (amount is at most balance)
```

Without the option nothing changes: a contract stays comments, as before.
