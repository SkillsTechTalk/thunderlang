# Move a rule into Thunder, and back out

Your app has a rule, and you want it in Thunder: one text people can read, built for every language you use. This moves one
rule without betting the app on it. The old code answers until you say otherwise, and going back is one setting.

```
 1. old                2. compare                      3. thunder
 app ─▶ old rule       app ─▶ old rule ─▶ the answer   app ─▶ Thunder's code ─▶ the answer
                           └▶ Thunder's code ─▶ a log
      ◀────────────── going back is the same setting, set to "old" ──────────────
```

Not sure yet that you want the rule in Thunder? [Pilot one rule](./pilot-a-rule.md) checks it where it is, and moves nothing.

Everything here is in
[examples/adoption/move-a-rule](https://github.com/SkillsTechTalk/thunderlang/tree/main/examples/adoption/move-a-rule), in
Python and TypeScript.

## 1. Write the rule, and test it

`delivery rule.thunder`:

```thunder
To delivery fee with total as money, member as yes/no:
  Stop "a total can't be negative" when total is less than $0
  Give $0 when member or total is at least $50
  Give $4.95

Test "free from fifty dollars":
  Expect delivery fee with $49.99 and no to be $4.95
  Expect delivery fee with $50 and no to be $0
```

```sh
thunder test "delivery rule.thunder"
thunder build "delivery rule.thunder"      # generated/python/delivery_rule.py, and the small runtime it uses
```

Give the file a name your app does not use. `delivery.thunder` would become `delivery.py`, and Python would find the wrong
one of two files called `delivery.py`.

## 2. One place that asks

The app calls one function. Inside it, a setting says who answers:

```python
def delivery_fee(total_cents, member):
    who = os.environ.get("DELIVERY_RULE", "old")
    if who == "thunder":
        return _thunder_fee(total_cents, member)
    if who != "compare":
        return old_fee(total_cents, member)
    ...  # compare: the old answer is the one given; Thunder's is only compared with it
```

Three things make this safe, and the example does each:

- **With `old`, or no setting, Thunder's Python is not even loaded.** Delete `generated/` and the app still works.
- **With `compare`, nothing Thunder does reaches a customer.** A different answer, or a failure, becomes a line in the log.
- **Values are changed in one place.** The app has whole cents, and Thunder has money. `Money(Decimal(cents) / 100)` is exact.
  `cents / 100` is not.

Only compare rules that change nothing: no saving, no sending, no charging. Such a rule would do it twice. A comparison takes
time, too, so measure it if the rule is called often.

## 3. Compare before customers do

```sh
python3 compare.py
```

```text
20,006 asked, 0 different
```

Ask around every limit in the rule: 49.99, 50.00, 50.01, zero, below zero. When an answer differs, decide which one is
right with someone who knows. Sometimes the old code is the one that is wrong.

## 4. Compare in the app, then switch

Set `DELIVERY_RULE=compare` where you test, then for a small part of real use. Look for `delivery differs` in the log. What a
customer bought may be private, so log only what your rules allow. When it has been quiet long enough for you, set
`DELIVERY_RULE=thunder`.

## Going back

| What happened | Do this | How long |
| --- | --- | --- |
| An answer looks wrong | `DELIVERY_RULE=old` | a setting; nothing to build |
| The app crashed inside the rule | the same, then `thunder where crash.txt` [names the Thunder line](./core.md#a-crash-in-your-own-app) | |
| The last change to the rule was wrong | take back that commit, then `thunder build` | one build |
| A new version of Thunder builds something you don't expect | `npm install -g @skillstech/thunderlang@<the version before>`, then `thunder build` | one build |

Practice the first one before you need it. `generated/<language>/thunder-build.json` says which version of Thunder made the
code, and from which text. The same version and the same text give the same files.

## Taking Thunder out

Keep the answers, or keep the code:

- **Back to the old rule:** call it where you called `delivery_fee`, then delete `delivery.py`, `delivery rule.thunder`, and
  `generated/`.
- **Keep the new rule without Thunder:** the generated code is yours. Move `delivery_rule.py` and `thunder_runtime.py` into
  your app and edit them as Python. They need nothing else. From then on, a change is made in that file, and the Thunder text no
  longer describes it, so delete the text.

## Moving to a new version of Thunder

Programs that worked in 2.0 still work in every 2.x version, and give the same answers, except where an answer was a fault. The
[changelog](https://github.com/SkillsTechTalk/thunderlang/blob/main/compiler/CHANGELOG.md) names each fault under "fixed".

1. Write down the version you have: `thunder --version`.
2. Install the new one, then run `thunder test` and `thunder build`.
3. Look at what changed in `generated/`, if you keep it with your code, and run `compare.py` again.
4. Use the same version on every computer and in your checks: name it in full, `@2.6.0`, not `@latest`.
