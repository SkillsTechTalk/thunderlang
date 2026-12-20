# ThunderBench: the people track

Does Thunder help people understand and change software faster and more accurately? Only people can answer that,
so this track is a study kit, run the same way every time. **No result is claimed until a round is recorded here.**

## The kit

- [sheet-thunder.md](sheet-thunder.md) and [sheet-python.md](sheet-python.md): the six programs and their 26
  questions, one sheet per language. The questions are the same; only the program text differs.
- [answers.md](answers.md): the answer key, computed by running both versions of every program
  (`node thunderbench/run.mjs` writes all three files).

## How a round runs

Follow [Testing Thunder with people who did not build it](../../docs/user-testing.md) for who takes part, consent,
and what the facilitator may say. For ThunderBench:

1. **Groups.** Each person reads half the programs in Thunder and the other half in Python, alternating which
   language comes first, so neither language always gets the easier programs or the tired reader.
2. **No running, no help.** Answer from the page alone. Note the start and finish time of each program.
3. **Score.** A "what does it give" answer is right when it means the same as the key (`30` and `$30` are both
   right). A "which line changes" answer is right when it names the key's line.
4. **Record** each round below: date, who took part (by group, never by name), and per language: accuracy and
   median time per program. Keep every round, including ones where Python does better.

## A one-minute comparison anyone can run

A smaller check than a full round, for one person and one idea: does reading the rule in Thunder help someone
predict what happens exactly on the line? It uses one pair of rules that differ by a single phrase. In Thunder,
"over $50" is written `more than $50`.

Rule A:

```thunder
To shipping with total as money:
  Give "free" when total is at least $50
  Give "paid"
```

Rule B:

```thunder
To shipping with total as money:
  Give "free" when total is more than $50
  Give "paid"
```

The answer key, from running both rules (`compiler/test/thunderbench-boundary.test.mjs` runs them again on every
test run, so this table cannot drift from the compiler):

| Order total | Rule A (at least $50) | Rule B (more than $50) |
| --- | --- | --- |
| $49.99 | paid | paid |
| $50 | free | paid |
| $50.01 | free | free |

How to run it:

1. **Three ways to see the same rule, one per person.** (a) The Thunder text above. (b) The same rule as source
   code in a language the person does not write. Write it by hand and run it on the three amounts first, so you
   know it matches the key. (c) An
   ordinary AI explanation of that source code: paste the code into a general assistant, ask "what does this do?",
   and use its first answer unedited. Keep the three the same in everything else: the same rule, the same three
   amounts, the same questions, no running, no help, and the answer key hidden.
2. **Predict.** For rule A, then rule B, the person writes free or paid for $49.99, $50, and $50.01. Time each
   rule from first look to last answer.
3. **Limits of the evidence.** Ask: "Three amounts gave the right answer. What does that tell you about $1,000?
   About -$5?" Right: the three amounts were checked and nothing else was; a person may reason from the rule,
   but that is reading, not a check.
4. **Transfer.** Without showing a rule, say: "Orders over $120 ship free." Ask what $120 and $120.01 give, and
   which phrase the rule needs. Right: paid, free, and `more than $120`.

What to write down for each person and each way of seeing the rule (a, b, c):

| Measure | How it is counted |
| --- | --- |
| Prediction accuracy | Right answers out of 6 (three amounts, two rules) |
| Time | Seconds per rule |
| Recognizes the limits of the evidence | Yes, partly, or no, with their words |
| Transfer to a new threshold | Right answers out of 3 |

Record each person under Rounds, by group and never by name. One person is an observation, not a result: do not
compare the three ways until at least five people have used each.

**Measured so far: nothing.** No person has done this comparison, so nothing is claimed about accuracy, time,
limits, or transfer, for Thunder, for source code, or for an AI explanation.

## Rounds

None yet.
