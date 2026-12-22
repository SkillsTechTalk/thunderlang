# 2. Names and values

**What you will learn:** how to keep a value under a name, use it later, and change it.

**You need:** [1. Your first program](learn-01-first-program.md).

## The big picture

A program often needs to remember something: a total, a name, a score. Picture a box with a label on it. You put a
value in the box, and later you ask for the value by reading the label. In programming the label is called a
**name** (other languages say "variable"), and what is in the box is its **value**.

```
Set price to 12          price ┌────┐
                               │ 12 │
                               └────┘
```

## Give a name its first value: `Set … to`

```thunder
Set price to 12
Set count to 3
say price * count
```

Run it:

```output
$ thunder run main.thunder
36
```

`Set price to 12` makes a box labelled `price` and puts `12` in it. After that, `price` means `12` wherever you write it.
A name can be several words, which often reads better than one word with underscores:

```thunder
Set tax rate to 8%
Set price before tax to $50
say price before tax * tax rate
```

Run it:

```output
$ thunder run main.thunder
$4.00
```

## Put a value inside text

Inside text, `{name}` puts in the value of that name:

```thunder
Set name to "Ada"
Set age to 36
say "{name} is {age} years old."
```

Run it:

```output
$ thunder run main.thunder
Ada is 36 years old.
```

## Change a value: `becomes`

A value can change while the program runs. `x becomes y` puts a new value in a box that already exists:

```thunder
Set score to 10
say score
score becomes 25
say score
score becomes score + 5
say score
```

Run it:

```output
$ thunder run main.thunder
10
25
30
```

Read `score becomes score + 5` from right to left: first work out `score + 5` with the value the box holds now (`25 + 5`),
then put the answer (`30`) back in the box. The old value is gone.

```
score becomes score + 5

   ┌────┐   read: 25 + 5 = 30   ┌────┐
   │ 25 │ ────────────────────▶ │ 30 │
   └────┘                       └────┘
```

**Two spellings, one meaning.** `Set score to 30` and `score becomes 30` do the same thing. Thunder's style is to use
`Set … to` for a name's first value and `becomes` when you change it, so a reader can tell at a glance which lines
make something new and which change it.

## Change a number: `Increase` and `Decrease`

Adding to a number is so common that it has its own words:

```thunder
Set lives to 3
Decrease lives by 1
Set coins to 0
Increase coins by 10
say "{lives} lives, {coins} coins"
```

Run it:

```output
$ thunder run main.thunder
2 lives, 10 coins
```

## Predict first

What does this print?

```thunder
Set a to 5
Set b to a
a becomes 9
say b
```

<details><summary>Answer</summary>

```output
$ thunder run main.thunder
5
```

`Set b to a` copies the value `5` into `b` at that moment. Changing `a` later does not change `b`: they are two
boxes. (Lists behave differently, and chapter 10 shows why.)

</details>

## A common mistake

Using a name before it has a value:

```thunder
say total
Set total to 10
```

Thunder checks the whole program before running it, so this stops before anything runs:

```output
$ thunder run main.thunder
main.thunder, line 1: "total" is used before it is set (it is first set on line 2).  [TC211]
```

Lines run from the top down, so on line 1 the box `total` does not exist yet.

## Exercise

A shop sells a notebook for $4. Write a program that starts with `Set cart to $0`, adds two notebooks to the cart one
at a time with `becomes`, and then says `Total: $8.00`.

<details><summary>One answer</summary>

```thunder
Set notebook to $4
Set cart to $0
cart becomes cart + notebook
cart becomes cart + notebook
say "Total: {cart}"
```

```output
$ thunder run main.thunder
Total: $8.00
```

`Increase cart by notebook` would also work.

</details>

## What you know now

- A name is a label on a box that holds a value. A name can be several words.
- `Set … to` gives a name its first value; `becomes` changes it. Both mean the same, and the two spellings tell the
  reader which is which.
- `{name}` puts a value inside text.
- `Increase` and `Decrease` change a number.

**Next:** [3. Asking questions](learn-03-questions.md): do something only when it is true.
