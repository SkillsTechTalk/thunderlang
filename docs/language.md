# The Thunder language: one map

Thunder™ is one language, written in the same sentences everywhere, that people use in three ways: to read code they
already have, to write a program that runs, and to write a mission that says what must hold. This page shows how they
fit together, how the compiler tells them apart, and where each one is specified. The same rule (members who spend at
least 100 get 20% off) appears in all three.

```text
   existing code                    you write                         you write
   (18 languages)                   a program                         a specification
        │                               │                                  │
        ▼                               ▼                                  ▼
 ┌──────────────┐              ┌────────────────┐                 ┌────────────────┐
 │ Thunder Text │  --as-core   │  Thunder Core  │                 │    Mission     │
 │  read code   │ ───────────▶ │  code that runs│                 │ what must hold │
 └──────────────┘  (Python)    └────────────────┘                 └────────────────┘
   thunder read                  thunder run / build               thunder check / test
   explains, never runs          Python, TypeScript, C#,           checks rules and examples,
                                 Java, Go, Rust                    compiles decisions
```

| | Thunder Text | Thunder Core | Mission |
| --- | --- | --- | --- |
| What it is | Existing code, read in Thunder's words | A program written in Thunder | A specification of what software must do |
| Who writes it | Nobody: the compiler reads it from your code | You | You (or an AI, for you to approve) |
| Runs? | No; it explains | Yes | Its decisions and examples are checked and compiled |
| File | none (it is printed) | `.thunder` | `.thunder` |
| Commands | `thunder read`, `thunder write` | `thunder new`, `run`, `test`, `build` | `thunder init`, `check`, `test`, `upgrade` |
| Specified in | [Specification V1](/docs/spec) | [Thunder Core](/docs/core) | [Thunder 2 spec §3.7](/docs/spec-2) (older form: [syntax overview](/docs/syntax-overview)) |

## The same rule, three ways

**Thunder Text: reading code you already have.** `thunder read discount.py --as-core` reads this Python:

```python
def calculate_discount(total, member):
    if member and total >= 100:
        return total * 0.2
    return 0
```

and prints it as Thunder Core you can edit and run, with every assumption said out loud:

```thunder
To calculate discount:
  Receive total and member
  When member is true and total is at least 100:
    Give total * 0.2
  Give 0

  assumes: calculate_discount, line 2: member is read as yes/no (Python would also accept other values here)
```

**Thunder Core: a program.** The same rule written in Thunder, with tests, compiled to any of six languages:

```thunder
To calculate discount:
  Receive total and member
  When member is true and total is at least 100:
    Give 20% of total
  Otherwise:
    Give 0

Test "members spending at least 100 get 20% off":
  Expect calculate discount with 100 and true to be 20
  Expect calculate discount with 150 and false to be 0
```

**Mission: what must hold.** The same sentences, plus the promise words (`Mission:`, `Goal:`, `Why:`, `Needs`,
`Guarantee`, `Never`, `because`, `Checked by`). A mission's decision is a `To` that gives an answer for each case,
and its examples are tests; the compiler checks them before or alongside any code:

```thunder
Mission: Member discount
Goal: members who spend at least 100 get 20% off
Receive total as a number and member as yes/no
Give a Discount

Guarantee a member order of 100 or more is discounted
  because the offer says so
  Checked by test MemberDiscount

To member discount:
  Receive total and member
  Give Discount when member and total is at least 100
  Give NoDiscount

Test "a member at exactly 100":
  Expect member discount with total 100 and member true to be Discount
```

A program and a mission are written the same way: every line starts with a capitalised word (`To`, `Receive`,
`Give`, `Test`, `Expect`), a line that opens a block ends with a colon, and conditions are words (`is at least`,
`is not`, `and`). A mission adds eight words for promises; nothing else is new. There is nothing to declare first:
the compiler works out which parts of Thunder a mission uses (its profiles) from the words it uses.

A service, an event or an API is written the same way, with the words its lines already had:

```thunder
Service: Billing service
  Owns Invoice and PaymentAttempt
  Consumes OrderApproved
  Publishes InvoiceCreated
  Database: Postgres
  Owner: Finance Platform Team
```

```thunder
Event: Invoice created
  Published by BillingService
  Consumed by NotificationService and ReportingService
  Payload: an InvoiceId, a CustomerId, and total as money
  Guarantee event is idempotent
```

So is an experience (what a person sees and does, and how it recovers) and a pattern it follows:

```thunder
Experience: Upload study material
  Actor Learner
  Journey HappyPath:
    Start at MaterialUpload
    When Learner selects SupportedDocument
    Show UploadProgress immediately
  State UploadFailure:
    Explain RecoverableProblem
    Preserve SelectedDocument
    Offer Retry
  Responsive:
    Support Mobile
    Support Desktop
  Follows RecoverableUpload
```

Kinds read the way they do in programs: things you can't count take no article (`as money`, `as text`,
`as yes/no`), and everything else does (`as a whole number`, `as a date`, `as an Invoice`).

### Missions in the older form

Missions used to be written in lowercase blocks (`mission Discount`, `goal`, `input`, `decision`, `rule`, `test`).
Those files still work, unchanged, in every 2.x compiler, and both forms can be mixed in one file.
`thunder upgrade <file|dir>` rewrites them in sentences (services, events, APIs, experiences and patterns too), drops `use product` and the
other profile lines when the compiler works out the same profiles, keeps every comment, and changes nothing they mean (a block
with no exact sentence form stays as it was and is listed); `--check` lists the files still in the older form.
The older form's full grammar is in the [syntax overview](/docs/syntax-overview) and [spec v0.2](/docs/spec-v0-2).

## Which one to use

- **You have code and want to understand or change it:** Thunder Text. Nothing to learn first; `thunder read`.
- **You are writing new logic:** Thunder Core. It runs, it has tests, and it compiles to the language your team uses.
- **You want rules that every implementation, human- or AI-written, must keep:** a mission. Its decisions compile
  to six languages, and `thunder check` and Thunder review hold its `Never` and `Guarantee` lines against changes.

## How the compiler tells a `.thunder` file's kind

A fixed rule, in this order, never a guess:

1. Inside a folder with `thunder.toml` (a Thunder Core project), or with `--core`: **Core**. With `--mission`:
   **mission**.
2. Otherwise the first line that is not blank or a comment decides. `Mission: …` (or `Service: …`, `Event: …`,
   `API: …`, `Experience: …`, `Pattern: …`) at the left edge makes a **mission** written in sentences. A mission in the older form starts with one of the mission keywords in lowercase, with at most a name after it: `mission Checkout`, `service Billing`,
   `event InvoiceCreated`, `use product`. Such a file is a **mission**. A first line that says more after the keyword
   (`mission Refund # v2`, `title Pay once`) also makes a **mission** when another line at the left edge is a mission
   block such as `goal` or `decision Fee`.
3. Any other first line (`say "Hello"`, `Set total to 0`, `To greet:`, `A Trade has:`, `Screen Today:`,
   `Use csv as csv`) cannot start a mission, so the file is **Core**.
4. A file that could be either (an empty file, or `use csv` alone) stays a **mission**, as before. Add `--core` to
   run it as a program.

When a mission check finds no mission in a file, the message says how to read the file as a program instead.

## The 2.0 specification

[The Thunder 2.0 language specification](/docs/spec-2) brings these together: the grammar of Thunder Core, its
meaning ([What Thunder means](/docs/meaning)), the diagnostic codes, and a compatibility promise, so that a program
written for 2.0 keeps working, and means the same, in every 2.x release. `thunder.toml` names the language version
(`language = "2"`), and `thunder --version` prints the one the compiler speaks.
