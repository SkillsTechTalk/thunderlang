# 9. Maps

**What you will learn:** how to store values under keys and look them up quickly, and how to count things with a map.

**You need:** [4. Lists](learn-04-lists.md) and [5. Repeating](learn-05-repeating.md).

## The big picture

A list finds an item by its position: first, second, third. Often you want to find it by something else: a phone
number by a person's name, a price by a product. A **map** stores values under **keys**. Picture a coat check: you
hand over a ticket (the key) and get back your coat (the value), without searching the whole room.

```
ages
┌────────┬───────┐
│  key   │ value │
├────────┼───────┤
│ "Ann"  │  31   │
│ "Bo"   │  24   │
└────────┴───────┘
ages at "Ann"  ──▶  31
```

Each key appears once. Other languages call this a dictionary, a hash map, or an object.

## Make a map, add entries, look them up

```thunder
Set ages to an empty map
Set ages at "Ann" to 31
Set ages at "Bo" to 24
say ages
say ages at "Ann"
say count of ages
say "Bo" is in ages
```

Run it:

```output
$ thunder run main.thunder
{Ann: 31, Bo: 24}
31
2
yes
```

`Set ages at "Ann" to 31` puts 31 under the key `"Ann"`, a new entry. To change an entry that is already there, use
`becomes`, as with any name: `ages at "Ann" becomes 32`. Either way, a key never appears twice. `"Bo" is in ages` asks whether the key is there.

## A key that is not there

```thunder
Set ages to an empty map
Set ages at "Ann" to 31
say ages at "Cy" otherwise 0
say ages at "Cy"
```

Run it:

```output
$ thunder run main.thunder
0
main.thunder, line 4: There is no entry for Cy.  [TC503]
```

`otherwise 0` gives a value to use when the key is missing. Without it, a missing key stops the program at that line,
so a typo in a key can't quietly turn into a wrong answer.

## Go through a map

```thunder
Set ages to an empty map
Set ages at "Ann" to 31
Set ages at "Bo" to 24
For each name and age in ages:
  say "{name} is {age}"
say keys of ages
```

Run it:

```output
$ thunder run main.thunder
Ann is 31
Bo is 24
[Ann, Bo]
```

Entries come out in the order they were added.

When the loop needs only the values, write `_` where the key would go. `_` is a blank: it says "there is a value
here, and I will not use it".

```thunder
Set ages to an empty map
Set ages at "Ann" to 31
Set ages at "Bo" to 24
Set total to 0
For each _ and age in ages:
  total becomes total + age
say total
```

Run it:

```output
$ thunder run main.thunder
55
```

## Counting with a map

This is one of the most useful patterns in programming. To count how often each word appears, keep a map from word to
count:

```thunder
Set counts to an empty map
For each word in ["red", "blue", "red", "green", "red"]:
  Set counts at word to (counts at word otherwise 0) + 1
say counts
```

Run it:

```output
$ thunder run main.thunder
{red: 3, blue: 1, green: 1}
```

Trace the first three rounds:

```
 word     counts at word otherwise 0    counts after
 "red"    0 (not there yet)             {red: 1}
 "blue"   0 (not there yet)             {red: 1, blue: 1}
 "red"    1                             {red: 2, blue: 1}
```

## Count every item in one step

Counting is so common that Thunder has words for it. `count of each item in` gives the same map as the loop above:

```thunder
Set words to ["red", "blue", "red", "green", "red"]
Set counts to count of each item in words
say counts
say counts at "red"
For each word and seen in counts sorted by value descending:
  say "{word}: {seen}"
```

Run it:

```output
$ thunder run main.thunder
{red: 3, blue: 1, green: 1}
3
red: 3
blue: 1
green: 1
```

`counts sorted by value descending` goes through the entries with the largest count first. Entries with the same
count stay in the order they were first seen. Write the loop yourself when you need to count something other than
the items as they are, such as only the long words.

## Predict first

```thunder
Set stock to an empty map
Set stock at "apples" to 5
stock at "apples" becomes 8
say count of stock
say stock at "apples"
```

<details><summary>Answer</summary>

```output
$ thunder run main.thunder
1
8
```

There is one key, `"apples"`. The second line changed its value from 5 to 8; it did not add a second entry.

</details>

## A common mistake

Using a list when you mean a map. To find Bo's age in a list of names and a list of ages, you would search the names
for Bo's position and then read the same position in the ages. A map asks the question directly: `ages at "Bo"`.
When you find yourself searching a list for something by its name, reach for a map.

## Exercise

Count how many times each letter appears in `"banana"`. (`For each letter in "banana":` goes through its letters.)

<details><summary>One answer</summary>

```thunder
Set counts to an empty map
For each letter in "banana":
  Set counts at letter to (counts at letter otherwise 0) + 1
say counts
```

```output
$ thunder run main.thunder
{b: 1, a: 3, n: 2}
```

</details>

## What you know now

- A map stores values under keys; `m at key` looks one up, `Set m at key to value` adds an entry, and `m at key becomes value`
  changes one that is there.
- `m at key otherwise default` handles a missing key; without it, a missing key stops the program.
- `For each key and value in m:` goes through the entries in the order they were added. `_` stands for a part you
  will not use.
- `count of each item in xs` counts every item of a list in one step.
- Counting with `Set counts at x to (counts at x otherwise 0) + 1` is a pattern worth knowing by heart. It uses `Set`
  because the entry may be new.

**Next:** [10. Sharing and copying](learn-10-sharing.md): when two names hold the same list.
