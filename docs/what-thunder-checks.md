# What Thunder checks, and what it doesn't

Other languages make safety a subject to study. In Thunder most of it is already in the words you write. This page says
what each check does, how far it goes, and which test in the open-source compiler shows it. A check is:

- **Complete**: it holds for every program Thunder accepts.
- **Partial**: it holds for the part named here; the rest is listed, not hidden.
- **Absent**: Thunder has no such check. Nothing on this site should suggest it does.

| What can go wrong | What Thunder does | How far | Shown by the test |
| --- | --- | --- | --- |
| Money added to a plain number | Refused before it runs (TC301) | Complete where the kinds are known; at run time otherwise (TC506) | `TC301 money and a plain number are not mixed` |
| Rounding errors with money | Money and decimals are exact; rounding is written, never silent | Complete | `money is exact: $0.10 + $0.20 is $0.30` |
| Other units mixed (days and dollars) | Money is the only unit with its own kind | Partial: money only | `TC302 money compared with a plain number` |
| A case nobody handled | `Depending on` must name every alternative, or say `Otherwise` (TC215). Your editor can add it with a hole; you decide what happens | Complete | `the payment example without Pending names the missing case, at its line, and does not choose what happens` |
| A field that only exists sometimes | Read only where the alternative is known (TC216) | Complete | `a field only some alternatives have is read only where the alternative is known (TC216)` |
| A value that is nothing | Arithmetic needs you to ask first (TC305). Comparing it, or giving it to a function, is told by `--strict` (TC601) and stops at run time | Partial: complete for arithmetic, the rest with `--strict` | `without asking, or when it may have changed since, it is refused` |
| A fixed value changed by accident | `Keep` can't be set again (TC205) | Complete | `TC205 a kept value cannot change` |
| Two names for one record | A change through one name is seen through the other, the same in every language. `thunder check --sharing` names the places | Partial: followed through Thunder functions; not through files, saved lists, or libraries | `changes through another name, and reads that share without changing` |
| A step that fails with no plan for it | `thunder check --strict` points at it (TC602, TC603) | Partial: what is written in Thunder; not inside library code | `strict: values that may be nothing, steps that can fail, and stops nobody handles` |
| A file left open, or used after closing | Closed once, however the block ends; misuse refused (TC220 to TC223) | Complete for files opened with `Open file`. What a library opens is closed the same way with `Open … as`, and can't be kept; an answer that only works while it is open, such as a cursor, is not followed | `closed exactly once: at the end, after Give, after Stop, after Close, after a loop is left, and when handed over` |
| One function used with kinds that don't fit | Each call is checked with the kinds it gives, with `--strict` (TC604) | Partial: functions in the same file; up to 200 kinds of use | `one function for every kind that fits: checked again with the kinds each call gives, and a mix is refused in strict mode` |
| Two things changing the same data at once | One Thunder program does one thing at a time. For several workers on one queue, `thunder workers` tries every order, with crashes and messages sent twice (see [Workers](./workers.md)) | Partial: a model, within limits it shows; your real queue and database are not checked | `the same work in three steps is paid twice: a shortest order, what it takes, and the same again when replayed` |
| Memory of a program in another language | Not checked. Code read from another language is explained, not made safe | Absent | |
| A rule that is wrong for one input | `thunder prove` checks a claim for every input, where the rule can be modeled (see [Claims](./claims.md)) | Partial: decisions over numbers, money, yes/no, and text | `thunder prove: the checked-in example, its exit codes, its record, and no false success without Z3` |
| A safe edit reported as a problem | `thunder review` says "Written differently, with the same answers" when it can settle it | Partial: small decisions in Python and TypeScript that declare their kinds | `every change that answers differently is shown, every safe edit is quiet (thunderbench/changes.mjs)` |
| A caller that breaks what a rule is given | `thunder prove` checks every function in the file that calls the rule | Partial: the same file, and callers that can be modeled | `the transfer holds on its edges, and each way of getting it wrong breaks the claim about it, with an example that was run` |
| A library that answers something unexpected | Written down as an assumption with its source, and the rule is checked for every answer it allows | Partial: the library itself is never checked | `a library is never proven: without an assumption nothing is checked, and with one it is listed, with who says so` |
| A step in the compiler that changes the meaning | `thunder build --simplify` proves each function it simplifies is the same, or leaves it alone; `thunder ir --check` runs a program before and after the compiler's own rewriting, and compares | Partial: this one step; the others are tested, not proven | `simpler conditions are proved the same; "at most" turned into "less than" is refused, with the input where it differs` |
| One language answering differently | `thunder test --all-targets` runs your tests in all six and compares | Partial: the tests you have, not every input | `five languages agree and a C# version with < in place of <= is caught, with the input, both answers, and the command; repaired, all agree` |

## One command for each step

| To … | Write | In CI |
| --- | --- | --- |
| start | `thunder new my-program` | |
| check | `thunder check` | `thunder check --strict`: exit 1 at any place that can stop with no plan |
| tidy | `thunder format --write` | `thunder format --check`: writes nothing, exit 1 if something would change |
| test | `thunder test` | `thunder test --all-targets`: exit 1 if a test fails or a language disagrees, 2 if a language could not be checked |
| run | `thunder run` | |
| build | `thunder build --target go` | |
| prove | `thunder prove rule.claims.json --solver z3` | exit 1 if a claim is broken, 3 if it is not settled |

A single file needs no project, no network, and no account: `thunder run hello.thunder --engine thunder`.

A language missing from the computer is reported as **not installed**. It is never counted as a language that agreed.
