# Pilot one rule in a service you already have

You don't rewrite anything. Pick one function that decides something, write down what must always be true of it, and let a
pull request check report what changes. Nothing is blocked until you say so. Allow about an hour.

```
 your code, as it is ──▶ refund.py
 what must be true  ──▶ refund.claims.json  ──▶  a report on each pull request  ──▶  later: block
                         (beside it)
```

To see the idea first, try [Break a rule](/learn/prove) in your browser.

## 1. Pick the rule

A good first rule gives an answer from a few inputs, has been wrong before or would hurt if it were, and asks nothing from
a database. A refund limit, a permission, a price, a deadline. In `refund.py`:

```python
def refund(amount: int, days: int) -> str:
    if 0 <= amount <= 100 and 0 <= days <= 30:
        return "approve"
    return "review"
```

```sh
npm install -g @skillstech/thunderlang
thunder read refund.py
```

Read the result with someone who knows the business. If it is not what they expect, you have learned something already.

## 2. Write down what must be true

In `refund.claims.json`, beside the code:

```json
{
  "schema": "thunder-claims-v1",
  "rule": { "file": "refund.py", "name": "refund", "version": "1" },
  "inputs": { "amount": "whole number", "days": "whole number" },
  "claims": [
    { "id": "REFUND-1", "says": "Only eligible requests are approved",
      "when": "answer is \"approve\"", "then": "amount is between 0 and 100 and days is between 0 and 30" },
    { "id": "REFUND-2", "says": "Every eligible request is approved",
      "when": "amount is between 0 and 100 and days is between 0 and 30", "then": "answer is \"approve\"" }
  ]
}
```

Write both directions: nothing wrong gets through, and everything right does. Write what the rule **should** do. If the
code does something else today, the check shows you where.

```sh
thunder prove refund.claims.json                # tries the edges of the rule: Tested
thunder prove refund.claims.json --solver z3    # every input, with Z3 installed: Proven
thunder prove refund.claims.json --replay       # runs a broken example in your own code
```

## 3. Report on pull requests

Add the [GitHub action](./github-action.md). It finds the claims file by itself. Leave `fail-on` out: it reports, and
blocks nothing. Run it like this for a few weeks.

## 4. Decide

Block only when the report has been right, and quiet when nothing was wrong. Then put `"enforce": "block"` in the claims
file, for this one rule. To stop the pilot, delete the claims file and the workflow. Your code never depended on them.

| Before you block, look at | Good sign |
| --- | --- |
| Real mistakes found | at least one that a person agrees was a mistake |
| False alarms | fewer than 1 in 20 safe changes |
| The claims file | someone on the team other than its author can explain it |

## Where the line is

For the person who has to sign off on the design:

| Question | Answer |
| --- | --- |
| What is checked? | The rule, as Thunder translates it from your code. Not your database, your network, or who calls it from other files. |
| What if the translation is wrong? | `--replay` runs your own function and says so if the answers differ. A function that can't be translated exactly is Unverified. |
| Does it run our code? | Reading, proving, and reviewing never do. `--replay` and `thunder test` do, when you ask. `--replay` has a time limit, and is not a sandbox. |
| Does our code leave the computer? | No. Z3 runs locally, too. |
| Who decides what is right? | The claims from before the change. A pull request can't weaken its own check without a person seeing it. |
| What do we depend on afterwards? | Nothing at run time, for a rule that stays in your language. |
| What do we trust? | Thunder's reader, its model, and Z3. [What Proven covers](./claims.md) says it in full. |

## If the rule is written in Thunder

Then it can be built for your service, and for others, from one source. [Move a rule into Thunder, and back out](./move-a-rule.md)
shows how, with the old code in charge until you say otherwise.

| | Python | TypeScript | C# | Java | Go | Rust |
| --- | --- | --- | --- | --- | --- | --- |
| `thunder build --target` | `python` | `typescript` | `csharp` | `java` | `go` | `rust` |
| Rules, money, text, lists, records, either/or | yes | yes | yes | yes | yes | yes |
| The same answers, checked by | `thunder test --all-targets` | same | same | same | same | same |
| You need installed | Python 3.10 | Node 22 | .NET 8 | Java 17 | Go | Rust |

Calling a Python package from Thunder keeps that program on Python. [The program reference](./core.md) says which parts
work where.

**Coming from an earlier version?** Programs that worked in 2.0 still work, and give the same answers. New checks that could
refuse a program are only on with `thunder check --strict`. Claims files are new: nothing to migrate.

**With an AI agent?** [Let an agent change a rule, and keep the promise](./mcp.md) has the setup.

## When it doesn't work

| You see | Do this |
| --- | --- |
| `Say what kind "amount" is` | Add it to `"inputs"`: `whole number`, `number`, `money`, `text`, or `yes/no` |
| Unverified, with a line number | That line can't be modeled yet (a loop, a list, a database). Move the decision into its own function, without it |
| Z3 is not found | Install it (`brew install z3`, `apt install z3`), or leave out `--solver z3` for Tested |
| Unverified: Z3 took too long | `--timeout 60`, or give the inputs limits: `{ "kind": "whole number", "from": 0, "to": 10000 }` |
| Proven, but you know it is wrong | The claim doesn't say it yet. Add the case as another claim |
| The review says nothing about the claims | Check that the claims file is committed, and ends in `.claims.json` |

## Tell us how it went

Copy this, fill it in, and open an issue, or keep it for your own decision. Leave out private code.

```text
Minutes from install to the first result:
Could someone who did not write the rule explain it from the claims?   yes / partly / no
Pull requests reviewed:
Real mistakes found:
Safe changes that were flagged:
Something Thunder missed:
What we did about blocking, and why:
```
