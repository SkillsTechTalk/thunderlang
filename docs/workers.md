# Several workers, one queue: `thunder workers`

A program that works on your computer can still pay someone twice when it runs for real. Two copies of it run at once. One
crashes halfway. A queue sends the same message again. You can't find these by running a test once, because what goes
wrong depends on the **order** in which things happen.

`thunder workers` tries every order, within limits you can see, and shows you a shortest one that breaks a rule.

```
           ┌──▶ worker 1:  look up ▸ move ▸ remember ▸ tell the queue
 queue ────┤         💥 can crash between any two steps
           └──▶ worker 2:  look up ▸ move ▸ remember ▸ tell the queue
 "rent" can be sent again when the queue has waited too long
```

## Try it

In `examples/workers`, a bank has $25 for the sender and $5 for the recipient. One transfer of $10 waits in the queue.

```
thunder workers TransferInThreeSteps.workers.json
```

```text
✗ Violated: "paid once" is no.

A shortest way there (7 events):
   1. worker 1 takes "rent"
   2. worker 1: look up
   3. worker 1: move                      $15 and $15: paid
   4. worker 1 crashes, and starts again without its notes
   5. worker 1 takes "rent"
   6. worker 1: look up
   7. worker 1: move                      $5 and $25: paid again
```

The worker looks up whether "rent" was paid, moves the money, and then writes down that it was paid. The crash comes
between the last two, so nobody knows it was paid.

`Transfer.workers.json` uses one step that moves the money **and** writes the key down. Nothing can come between them:

```text
✓ Partially checked: "money kept", "paid once", "paid" held in every order of events, within these limits.
  Limits: 2 workers, 1 message, 1 crash, 1 extra delivery. 33 states, up to 8 events long, and none left out.
```

## Two ideas to know

**A step is a transaction.** A transaction is work that happens completely or not at all. Each function under `steps` is
one. If it stops, everything it changed is put back. In your real program, that must be true too: one database transaction
per step. `thunder workers` can't check that for you.

**A key that is remembered.** The message carries a name of its own ("rent"). The step that does the work also writes the
name down, and does nothing when it is already there. People call this an *idempotency key*: doing it twice is the same as
doing it once. The queue may still send a message many times. It is the effect that happens at most once.

## The file

```json
{
  "schema": "thunder-workers-v1",
  "program": "Transfer.thunder",
  "start": "opening bank",
  "messages": "waiting transfers",
  "steps": ["pay"],
  "always": ["money kept", "paid once"],
  "finished": ["paid"],
  "needs": { "pay": "the bank" }
}
```

Each name is an ordinary function in the Thunder program.

| | What the function receives and gives |
| --- | --- |
| `start` | nothing → the shared state: what is in the database |
| `messages` | nothing → the list of messages |
| `steps` | the state, the message, and, if it wants, its notes (a map of its own that a crash loses). It changes the state. It gives nothing (go on), `"done"` (the message is handled, skip the rest), or `"wait"` (try again later) |
| `always` | the state → yes or no, after every step |
| `change` | the state before a step and after it → yes or no: which changes are allowed |
| `finished` | the state when every message is done → yes or no |
| `needs` | what a step depends on; it is also tried with that never available |
| `limits` | `workers` 2, `crashes` 1, `repeats` 1 (extra deliveries), `tries` 2 (before a message is set aside), `states` 100000 |

## Reading the answer

| It says | It means |
| --- | --- |
| **Violated** | An order breaks a rule. It also says what it takes: a crash, a second worker, a message sent twice, or none of them (then the steps are wrong on their own) |
| **Partially checked** | Every order within the limits was followed, and the rules held. A third worker or a second crash was not looked at |
| **Unverified** | There were more states than the limit. Nothing is claimed |
| **The workers can get stuck** | Each waits for the other, forever (a *deadlock*). No rule is broken, and nothing gets done |
| **Does the work get finished?** | A separate question. Being right doesn't need help from the world. Finishing does: workers must keep running, crashes must stop, and what a step needs must come back. If the bank is never available, nobody is paid twice, and nobody is paid |

It never says **Proven**.

## Keep the failure

- `--save order.json` keeps the order. `--replay order.json` runs the same events again, one by one, and says whether the
  rule still breaks. After a fix, also run `thunder workers` again: another order might break.
- `--test` writes the order as a Thunder test. Add it to your program and `thunder test --all-targets` runs it in Python,
  TypeScript, C#, Java, Go, and Rust. (Not for a rule under `change`, or steps that use notes: use `--save`.)

Exit codes: 0 held, 1 a broken rule or stuck workers, 3 more states than the limit, 2 something to fix in the files.

## What it does not do

It follows a model. It starts no threads, opens no queue, and touches no database. It does not know your real queue's
settings, how long anything takes, or whether a step in your code really is one transaction. Messages may arrive in any
order. Two steps never run at the same instant: one of them is always first, which is what a database transaction at the
strictest level (*serializable*) gives you. A weaker level can allow more orders than this shows.
