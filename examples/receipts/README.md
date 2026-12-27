# Scanner receipts: a merge where the order does not matter

Two offline scanners record receipts. Later, a service merges what they saw. The receipts can arrive in any order,
some arrive twice, and two different receipts can carry the same id by mistake. This example, written in Thunder™,
merges them so that the totals are the same whatever the order.

```
thunder run examples/receipts/receipts.thunder              # the correct merge, in every delivery order
thunder run examples/receipts/first-wins.thunder            # a merge that looks fine and is not
thunder test examples/receipts                              # 14 tests
thunder test examples/receipts --all-targets                # the same tests in 6 languages
thunder prove examples/receipts/receipts.thunder --solver z3
```

## A receipt

A receipt is 8 bytes, lowest byte first ("little-endian"):

```
  byte:   1    2    3    4    5    6    7    8
        [ id (4 bytes)      ][product ][quantity]
  101, product 7, quantity 5:
         65   00   00   00   07   00   05   00      (hex)
```

Every field is at least 1. A receipt of the wrong length, a field that is 0, or a value that is not a byte is
refused with a message that says which:

```
A receipt is 8 bytes, but this one has 7.
This receipt's product is 0, and every field of a receipt is at least 1.
Byte 5 is 300, but a byte is a whole number from 0 to 255.
"z" is not a hex digit (0 to 9, a to f).
```

**Thunder has no bytes type.** So a receipt here is a list of 8 whole numbers, one for each byte, each from 0 to 255
(`decode with [101, 0, 0, 0, 7, 0, 5, 0]`), or the same 8 bytes written as 16 hex digits
(`hex bytes with "6500000007000500"`). The bytes are put together with whole-number arithmetic:
`low + high * 256`. Nothing is read from a real device or a binary file.

## The merge

For each receipt id the service keeps one state:

```
   nothing seen ──a receipt──▶ one receipt ──the same receipt again──▶ one receipt   (counted once)
                                    │
                                    └──a different receipt──▶ disputed ──anything──▶ disputed
```

A disputed id stays disputed, even if its first receipt arrives again, and its units are left out of the totals.
`combine` is the whole rule: it takes two states and gives the merged one. The service uses it for each receipt that
arrives, and to sync two scanners.

The three batches, sent in all 6 orders (each receipt is turned into its 8 bytes and read back first):

| Batch | Receipts (id, product, quantity) |
|---|---|
| A | (101, 7, 5), (102, 7, 3), (103, 9, 4), (102, 7, 3) |
| B | (101, 7, 5), (102, 7, 8), (104, 9, 2) |
| C | (104, 9, 2), (103, 9, 4), (105, 7, 1) |

```
Each delivery order, merged: ([(product, total), …], [disputed id, …])
  ABC: ([(7, 6), (9, 6)], [102])
  ACB: ([(7, 6), (9, 6)], [102])
  BAC: ([(7, 6), (9, 6)], [102])
  BCA: ([(7, 6), (9, 6)], [102])
  CAB: ([(7, 6), (9, 6)], [102])
  CBA: ([(7, 6), (9, 6)], [102])
Two scanners, synced: ([(7, 6), (9, 6)], [102])
Synced the other way: ([(7, 6), (9, 6)], [102])
([(7, 6), (9, 6)], [102])
```

Id 102 is `(7, 3)` in batch A and `(7, 8)` in batch B, so it is disputed. Product 7 is 5 (id 101) + 1 (id 105) = 6;
product 9 is 4 (id 103) + 2 (id 104) = 6.

## Why not "the first receipt wins"?

`first-wins.thunder` keeps the first receipt seen for each id and drops the rest. It counts a duplicate once, so it
looks right. But for id 102 it keeps whichever receipt came first:

```
First receipt wins, A then B then C: product 7 = 9      (keeps 102 as (7, 3))
First receipt wins, B then A then C: product 7 = 14     (keeps 102 as (7, 8))
```

The same receipts give a different total. A test in that file expects exactly this difference.

## A scanner: a fixed number of slots

A scanner keeps one slot for each receipt id it has seen, up to its capacity. When every slot is taken, a receipt
with a new id is refused and the scanner is left exactly as it was:

```
The device is full: it has 2 slots, all taken, and receipt 103 would need a new one.
```

A receipt for an id it already has is still taken, so a full scanner can still see a duplicate or a dispute.

## Where it runs

Measured on 2026-12-26 with this example. The 14 tests and `thunder run` give the same results everywhere:

| | `thunder test --all-targets` | `thunder run receipts.thunder` |
|---|---|---|
| Thunder engine | 14 of 14 pass | the output above |
| Python 3.14 | agrees | the same output |
| TypeScript (Node 24) | agrees | the same output |
| C# (.NET 10) | agrees | the same output |
| Java 17 | agrees | the same output |
| Go 1.26 | agrees | the same output |
| Rust 1.96 | agrees | the same output |

No target was refused.

## What is proved, what is only tested, and what is not covered

**Proved** with `thunder prove receipts.thunder --solver z3` (15 promises, all Proven):

- Reading bytes, for every input: a 2-byte value is from 0 to 65535 and a 4-byte one from 0 to 4294967295, when each
  byte is from 0 to 255; and each byte can be read back from its place (`the answer mod 256 is low`, and so on).
  So two different lists of bytes never give the same value.
- `combine`, for every pair of states: nothing seen adds nothing (on either side), a duplicate changes nothing,
  disputed stays disputed, and two different receipts are disputed. A state is 0 (nothing seen), -1 (disputed), or a
  receipt (above 0), and these five say what the answer is for every pair of them. Read with the two states
  swapped, the five say the same thing again, so the order of two states does not matter.
- `state after`, the state of one id after all its receipts in the order they arrived: when they all agree, it is
  that receipt; when two differ, it is disputed. Whether they all agree is the same in any order, so every order
  gives the same state. **Only for up to 6 receipts of one id** (the first and up to 5 more): with more, the proof
  has too many ways through it, and a longer list is not covered.

Without Z3, `thunder prove` tries edge cases instead and says Tested, not Proven.

**Only tested** (the 14 tests, on every target):

- The totals and disputed ids for all 6 orders, each batch on its own, every receipt sent twice (the second time
  backwards), and a late different receipt for id 104.
- Syncing two scanners in either direction.
- The refusals: wrong length, a field that is 0, a value that is not a byte, and a hex digit that is not one.
- The full scanner refusing a new id and staying as it was, and still taking receipts for the ids it has.
- That the first-receipt-wins merge gives 9 and 14.

**Not covered:**

- The totals over a whole map. A proof cannot follow a map, so "a duplicate never changes the totals" is proved for
  each id's state (`combine`, "a duplicate changes nothing"), and the totals are only tested.
- That merging is the same however the merges are grouped, `(a + b) + c` against `a + (b + c)`, is not proved as its
  own promise. It follows from the five promises of `combine`, by reasoning, not by Thunder.
- That the service's `merge` (one `combine` for each receipt, into a map) gives each id the state `state after`
  gives. It does the same steps, but this is by reading the code, not proved.
- That two different receipts give two different states (`product * 65536 + quantity`): true because a quantity is
  at most 65535, and tested, not proved.
- More than 6 receipts for one id, real bytes from a device or a file, two scanners running at the same time,
  receipts lost on the way, and storing the states between runs.

## Checked against a reference

`compiler/test/receipts-example.test.mjs` checks the output above, the tests, and the proofs. Its expected results
are worked out by hand from the batches. To compare them with an independent Python reference, set
`THUNDER_RECEIPTS_ORACLE` to its path and run `node --test compiler/test/receipts-example.test.mjs`: the reference
must print exactly `([(7, 6), (9, 6)], [102])`, the program's last line.
