# Move one rule into Thunder, and back out

The example for [Move a rule into Thunder](../../../docs/move-a-rule.md). From this folder:

```sh
thunder test "delivery rule.thunder"       # the rule's own tests
thunder build "delivery rule.thunder"      # writes generated/python
python3 compare.py                         # 20,006 questions, old against new
```

| File | What it is |
| --- | --- |
| `delivery_old.py`, `deliveryOld.ts` | the rule the app has today, unchanged |
| `delivery rule.thunder` | the same rule in Thunder |
| `delivery.py`, `delivery.ts` | the one place the app asks, with the switch: old, compare, thunder |
| `compare.py` | asks both the same questions before a customer does |
