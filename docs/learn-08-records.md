# 8. Records

**What you will learn:** how to describe a kind of thing with named parts (a **record**), make some, and read and
change their parts.

**You need:** [4. Lists](learn-04-lists.md), [5. Repeating](learn-05-repeating.md), and [7. Nothing](learn-07-nothing.md).

## The big picture

A book has a title, a number of pages, and whether you have read it. You could keep three separate names, but they
belong together. A **record** is a value made of named parts, called **fields**. Picture a form with labelled
boxes: every book fills in the same form.

```
A Book has:                       dune
  Title is text                  ┌──────────────────────┐
  Pages is whole number   ──▶    │ title  │ "Dune"      │
  Read is yes/no                 │ pages  │ 412         │
                                 │ read   │ no          │
                                 └──────────────────────┘
```

The `A Book has:` block describes the form once. Each book you make is one filled-in copy of it.

## Describe it, make one, read it

```thunder
A Book has:
  Title is text
  Pages is whole number
  Read is yes/no

Set dune to a Book with title "Dune" and pages 412 and read no
say dune's title
say dune's pages
say dune
```

Run it:

```output
$ thunder run main.thunder
Dune
412
Book(title: Dune, pages: 412, read: no)
```

- A record's name starts with a capital letter: `Book`.
- Each field has a name and a **kind**: `text`, `whole number`, `number`, `money`, `yes/no`, or another record.
- `dune's title` reads a field, the way you would say it in English.

## Change a field

A field changes with `becomes`, like a name:

```thunder
A Book has:
  Title is text
  Read is yes/no

Set dune to a Book with title "Dune" and read no
dune's read becomes yes
say dune's read
```

Run it:

```output
$ thunder run main.thunder
yes
```

## Lists of records

Records and lists work well together. `where` can ask about a field, and `from` collects one field from every item:

```thunder
A Book has:
  Title is text
  Pages is whole number
  Read is yes/no

Set shelf to an empty list
Add a Book with title "Dune" and pages 412 and read yes to shelf
Add a Book with title "Emma" and pages 474 and read no to shelf
Add a Book with title "Beloved" and pages 324 and read no to shelf

say title from shelf
say sum of (pages from shelf)
For each book in (shelf where read is no):
  say "To read: {book's title}"
```

Run it:

```output
$ thunder run main.thunder
[Dune, Emma, Beloved]
1210
To read: Emma
To read: Beloved
```

## A record that points to another

A field can hold another record, or `nothing`. That is how chains are built: each link knows the next one, and the
last one's `next` is nothing. `optional Node` means "a Node, or nothing".

```thunder
A Node has:
  Value is whole number
  Next is optional Node

Set third to a Node with value 3
Set second to a Node with value 2 and next third
Set first to a Node with value 1 and next second

Set node to first
While node exists:
  say node's value
  node becomes node's next
```

Run it:

```output
$ thunder run main.thunder
1
2
3
```

```
first           second          third
┌─────┬────┐    ┌─────┬────┐    ┌─────┬─────────┐
│  1  │  ──┼──▶ │  2  │  ──┼──▶ │  3  │ nothing │
└─────┴────┘    └─────┴────┘    └─────┴─────────┘
```

`third` was made without `next`, so its `next` is nothing. The loop moves `node` one link along each round, and ends
when it walks off the end. This shape is called a **linked list**, and the same idea builds trees and graphs.

## Predict first

```thunder
A Point has:
  X is number
  Y is number

Set p to a Point with x 1 and y 2
p's x becomes p's x + p's y
say p
```

<details><summary>Answer</summary>

```output
$ thunder run main.thunder
Point(x: 3, y: 2)
```

The right side is worked out first, with the values the fields hold now: `1 + 2` is 3. Then `x` becomes 3. `y` does
not change.

</details>

## A common mistake

Reading a field the record does not have:

```thunder
A Book has:
  Title is text

Set dune to a Book with title "Dune"
say dune's author
```

```output
$ thunder run main.thunder
main.thunder, line 5: A Book has no field "author".
  Fields: title.  [TC206]
```

Thunder checks every field name against the `has:` block before the program runs, and lists the fields it does have.

## Exercise

Describe `A Item has:` with a `Name is text` and a `Price is money`. Make a list of three items and say the name of
every item that costs more than $10, then the total price.

<details><summary>One answer</summary>

```thunder
A Item has:
  Name is text
  Price is money

Set cart to an empty list
Add a Item with name "Lamp" and price $25 to cart
Add a Item with name "Pen" and price $2 to cart
Add a Item with name "Mug" and price $12 to cart
For each item in (cart where price is above $10):
  say item's name
say sum of (price from cart)
```

```output
$ thunder run main.thunder
Lamp
Mug
$39.00
```

</details>

## What you know now

- `A Name has:` describes a record's fields and their kinds; `a Name with field value and …` makes one.
- `x's field` reads a field and `x's field becomes …` changes it.
- `where` and `from` work on lists of records.
- A field of kind `optional Node` can hold another record or nothing, which builds chains such as linked lists.

**Next:** [9. Maps](learn-09-maps.md): look up a value by its key.
