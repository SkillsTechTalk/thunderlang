// The Thunder syntax sheet: every everyday form of the language on one page, each with a short program, what it
// prints, and the same program in Python. Shipped in @skillstech/thunderlang/learn so thunderlang.dev and every
// course built on the package show the same sheet for the language they run. thunderSyntax() runs each example on
// the Thunder engine and throws if what it prints is not what the sheet says, so a release cannot carry a wrong row.
//
// learn: the tutorial chapter that teaches the form (docs/learn-NN-*.md, thunderlang.dev/learn/<chapter>).
// dsa:   a module of the in-depth algorithms course where the form does real work (its readable address).
// Browser-safe.

export const SYNTAX_SCHEMA = 'thunder-syntax-v1';

/** Sections in reading order: fundamentals first, then the forms that algorithms lean on. */
export const SYNTAX_SECTIONS = [
  { id: 'values', title: 'Names and values', level: 'fundamentals', idea: 'Give a name a value with Set. Change it with becomes. A value that never changes is kept.' },
  { id: 'choosing', title: 'Choosing', level: 'fundamentals', idea: 'When a condition holds, do one thing; otherwise, another. Conditions read as questions.' },
  { id: 'lists', title: 'Lists', level: 'fundamentals', idea: 'A list keeps items in order. Positions start at 1, as people count.' },
  { id: 'repeating', title: 'Repeating', level: 'fundamentals', idea: 'For each goes through a list or a range. While repeats until a condition stops holding.' },
  { id: 'functions', title: 'Functions', level: 'fundamentals', idea: 'To names a piece of work. Receive takes its inputs; Give hands back the answer.' },
  { id: 'maps', title: 'Maps and counting', level: 'fundamentals', idea: 'A map finds a value by its key. Set gives a key its first value; becomes changes it.' },
  { id: 'records', title: 'Records and rules', level: 'fundamentals', idea: 'A record gives data a shape. A Never allow rule is checked on every change.' },
  { id: 'tests', title: 'Tests and problems', level: 'fundamentals', idea: 'Test blocks state what must be true. If this fails handles a failure in words.' },
  { id: 'structures', title: 'Stacks, queues, heaps, and sets', level: 'in-depth', idea: 'The same list, used by its ends: a stack takes from the end, a queue from the front, a heap always gives the smallest.' },
  { id: 'searching', title: 'Sorting and searching', level: 'in-depth', idea: 'Sort in place or make a sorted copy. In a sorted list, count by halving instead of looking at every item.' },
];

const F = (section, id, title, thunder, python, prints, more = {}) => ({ section, id, title, thunder, python, prints, ...more });

/** The forms. `prints` is exactly what the Thunder program says, line by line. */
export const SYNTAX_FORMS = [
  // Names and values
  F('values', 'say', 'Show a value', 'say "Hello, world!"', 'print("Hello, world!")', 'Hello, world!', { learn: 'learn-01-first-program' }),
  F('values', 'set', 'Give a name a value', 'Set name to "Ada"\nsay "Nice to meet you, {name}."', 'name = "Ada"\nprint(f"Nice to meet you, {name}.")', 'Nice to meet you, Ada.', { learn: 'learn-02-names', note: 'Names may be several words: tax rate, best so far.' }),
  F('values', 'becomes', 'Change a value', 'Set total to 10\ntotal becomes total + 5\nsay total', 'total = 10\ntotal = total + 5\nprint(total)', '15', { learn: 'learn-02-names', note: 'Set gives a first value; becomes changes one that is already there.' }),
  F('values', 'increase', 'Count up or down', 'Set steps to 3\nIncrease steps by 2\nDecrease steps by 1\nsay steps', 'steps = 3\nsteps += 2\nsteps -= 1\nprint(steps)', '4', { learn: 'learn-02-names' }),
  F('values', 'keep', 'A value that never changes', 'Keep tax rate at 7%\nsay tax rate * 200', 'TAX_RATE = 0.07\nprint(TAX_RATE * 200)', '14', { learn: 'learn-02-names', pythonPrints: '14.000000000000002', note: 'Thunder numbers are exact decimals. Python floats are not, so Python prints 14.000000000000002.' }),
  F('values', 'money', 'Money is exact', 'Set price to $1.10\nsay price + $2.20', 'from decimal import Decimal\nprint(f"${Decimal(\'1.10\') + Decimal(\'2.20\')}")', '$3.30', { learn: 'learn-02-names', note: 'Numbers with a point are exact decimals too: 0.1 + 0.2 is 0.3.' }),
  F('values', 'swap', 'Swap two values', 'Set a to 1\nSet b to 2\nSwap a with b\nsay "{a} {b}"', 'a, b = 1, 2\na, b = b, a\nprint(f"{a} {b}")', '2 1', { learn: 'learn-02-names', dsa: 'iterative-sorting' }),
  F('values', 'divide', 'Whole-number division', 'say 17 / 5 rounded down\nsay 17 mod 5', 'print(17 // 5)\nprint(17 % 5)', '3\n2', { learn: 'learn-02-names', dsa: 'python-foundations-and-complexity' }),

  // Choosing
  F('choosing', 'when', 'Choose', 'Set age to 20\nWhen age is below 13:\n  say "child"\nOtherwise when age is below 18:\n  say "teen"\nOtherwise:\n  say "adult"',
    'age = 20\nif age < 13:\n    print("child")\nelif age < 18:\n    print("teen")\nelse:\n    print("adult")', 'adult', { learn: 'learn-03-questions' }),
  F('choosing', 'compare', 'Questions about values', 'Set score to 85\nWhen score is between 80 and 89 and score is not 84:\n  say "B"', 'score = 85\nif 80 <= score <= 89 and score != 84:\n    print("B")', 'B', { learn: 'learn-03-questions', note: 'Also: is at least, is at most, is above, is below, is in, contains, is empty, exists.' }),

  // Lists
  F('lists', 'list', 'A list, counted from 1', 'Set scores to [70, 85, 90]\nsay scores at 1\nsay count of scores', 'scores = [70, 85, 90]\nprint(scores[0])\nprint(len(scores))', '70\n3', { learn: 'learn-04-lists', dsa: 'arrays-dynamic-arrays-recursion', note: 'scores at index 0 counts from 0, as Python does.' }),
  F('lists', 'add', 'Add and remove', 'Set cart to ["tea"]\nAdd "jam" to cart\nRemove "tea" from cart\nsay count of cart', 'cart = ["tea"]\ncart.append("jam")\ncart.remove("tea")\nprint(len(cart))', '1', { learn: 'learn-04-lists', dsa: 'arrays-dynamic-arrays-recursion' }),
  F('lists', 'where', 'Keep the items that fit', 'Set nums to [1, 4, 2, 5]\nsay sum of (nums where it is more than 3)', 'nums = [1, 4, 2, 5]\nprint(sum(x for x in nums if x > 3))', '9', { learn: 'learn-04-lists' }),
  F('lists', 'each-of', 'A new list from each item', 'Set nums to [1, 2, 3]\nSet doubled to x * 2 for each x in nums\nsay sum of doubled', 'nums = [1, 2, 3]\ndoubled = [x * 2 for x in nums]\nprint(sum(doubled))', '12', { learn: 'learn-04-lists', dsa: 'python-for-coding-interviews' }),
  F('lists', 'parts', 'Part of a list', 'Set nums to [5, 6, 7, 8]\nsay sum of (items 2 to 3 of nums)\nsay sum of (the first 2 of nums)', 'nums = [5, 6, 7, 8]\nprint(sum(nums[1:3]))\nprint(sum(nums[:2]))', '13\n11', { learn: 'learn-04-lists', dsa: 'arrays-dynamic-arrays-recursion', note: 'Both ends are kept. Past the end gives fewer items, never an error.' }),
  F('lists', 'built-ins', 'Sum, smallest, largest, average', 'Set nums to [4, 8, 6]\nsay largest of nums\nsay average of nums', 'nums = [4, 8, 6]\nprint(max(nums))\nprint(sum(nums) / len(nums))', '8\n6', { learn: 'learn-04-lists', pythonPrints: '8\n6.0' }),
  F('lists', 'separate', 'Several new lists', 'Set rows to 3 separate lists\nAdd 1 to rows at 1\nsay count of (rows at 2)', 'rows = [[] for _ in range(3)]\nrows[0].append(1)\nprint(len(rows[1]))', '0', { learn: 'learn-10-sharing', dsa: 'graphs-and-shortest-paths', note: 'Each list is its own. [[]] * 3 in Python makes three names for one list.' }),

  // Repeating
  F('repeating', 'for-each', 'Go through a list', 'Set total to 0\nFor each price in [3, 4, 5]:\n  total becomes total + price\nsay total', 'total = 0\nfor price in [3, 4, 5]:\n    total = total + price\nprint(total)', '12', { learn: 'learn-05-repeating' }),
  F('repeating', 'from-to', 'Count, including both ends', 'Set total to 0\nFor each n from 1 to 4:\n  Increase total by n\nsay total', 'total = 0\nfor n in range(1, 5):\n    total += n\nprint(total)', '10', { learn: 'learn-05-repeating' }),
  F('repeating', 'below', 'Count from 0, stopping before n', 'Set squares to i * i for each i below 4\nsay sum of squares', 'squares = [i * i for i in range(4)]\nprint(sum(squares))', '14', { learn: 'learn-05-repeating', dsa: 'dynamic-programming' }),
  F('repeating', 'while', 'Repeat while a condition holds', 'Set n to 20\nSet steps to 0\nWhile n is above 1:\n  n becomes n / 2 rounded down\n  Increase steps by 1\nsay steps', 'n = 20\nsteps = 0\nwhile n > 1:\n    n = n // 2\n    steps += 1\nprint(steps)', '4', { learn: 'learn-05-repeating', dsa: 'python-foundations-and-complexity' }),
  F('repeating', 'repeat', 'Repeat a number of times', 'Repeat 2 times:\n  say "hip"\nsay "hooray"', 'for _ in range(2):\n    print("hip")\nprint("hooray")', 'hip\nhip\nhooray', { learn: 'learn-05-repeating' }),
  F('repeating', 'skip-leave', 'Skip one, or leave the loop', 'For each x in [1, 2, 3, 4, 5]:\n  Skip to the next one when x is 2\n  Leave the loop when x is 4\n  say x', 'for x in [1, 2, 3, 4, 5]:\n    if x == 2:\n        continue\n    if x == 4:\n        break\n    print(x)', '1\n3', { learn: 'learn-05-repeating' }),

  // Functions
  F('functions', 'to', 'A function', 'To area:\n  Receive width and height\n  Give width * height\n\nsay area with 3 and 4', 'def area(width, height):\n    return width * height\n\nprint(area(3, 4))', '12', { learn: 'learn-06-functions' }),
  F('functions', 'short', 'One line per case', 'To grade with score:\n  Give "A" when score is at least 90\n  Give "B" when score is at least 80\n  Give "F" otherwise\n\nsay grade with 85', 'def grade(score):\n    if score >= 90:\n        return "A"\n    if score >= 80:\n        return "B"\n    return "F"\n\nprint(grade(85))', 'B', { learn: 'learn-06-functions' }),
  F('functions', 'default', 'An input with a default', 'To taxed price:\n  Receive price and rate (7% if not given)\n  Give price + price * rate\n\nsay taxed price with 100\nsay taxed price with 100 and 20%', 'def taxed_price(price, rate=0.07):\n    return price + price * rate\n\nprint(taxed_price(100))\nprint(taxed_price(100, 0.20))', '107\n120', { learn: 'learn-06-functions', pythonPrints: '107.0\n120.0' }),
  F('functions', 'recursion', 'A function that calls itself', 'To factorial with n:\n  Give 1 when n is at most 1\n  Give n * (factorial with n - 1)\n\nsay factorial with 5', 'def factorial(n):\n    if n <= 1:\n        return 1\n    return n * factorial(n - 1)\n\nprint(factorial(5))', '120', { learn: 'learn-06-functions', dsa: 'arrays-dynamic-arrays-recursion' }),

  // Maps and counting
  F('maps', 'map', 'Count with a map', 'Set counts to an empty map\nFor each word in ["a", "b", "a"]:\n  Set counts at word to (counts at word otherwise 0) + 1\nsay counts at "a"', 'counts = {}\nfor word in ["a", "b", "a"]:\n    counts[word] = counts.get(word, 0) + 1\nprint(counts["a"])', '2', { learn: 'learn-09-maps', dsa: 'hash-tables', note: 'otherwise 0 gives a value for a key that is not there yet.' }),
  F('maps', 'count-each', 'Count every item in one pass', 'Set counts to count of each item in ["tea", "eat", "tea"]\nsay counts at "tea"\nsay counts at "pie" otherwise 0', 'from collections import Counter\ncounts = Counter(["tea", "eat", "tea"])\nprint(counts["tea"])\nprint(counts.get("pie", 0))', '2\n0', { learn: 'learn-09-maps', dsa: 'hash-tables' }),
  F('maps', 'map-each', 'Go through keys and values', 'Set stock to an empty map\nSet stock at "tea" to 3\nSet stock at "jam" to 5\nFor each item and left in stock:\n  say "{item}: {left}"', 'stock = {}\nstock["tea"] = 3\nstock["jam"] = 5\nfor item, left in stock.items():\n    print(f"{item}: {left}")', 'tea: 3\njam: 5', { learn: 'learn-09-maps', dsa: 'hash-tables' }),

  // Records and rules
  F('records', 'record', 'A record with a rule', 'A Account has:\n  Owner is text\n  Balance is money\n  Never allow a negative balance\n\nSet acct to a Account with owner "Ada" and balance $10\nacct\'s balance becomes acct\'s balance - $50\nIf this fails:\n  say "Not allowed"\nsay acct\'s balance',
    'from dataclasses import dataclass\nfrom decimal import Decimal\n\n@dataclass\nclass Account:\n    owner: str\n    balance: Decimal\n\nacct = Account("Ada", Decimal("10.00"))\nif acct.balance - 50 < 0:\n    print("Not allowed")\nelse:\n    acct.balance -= 50\nprint(f"${acct.balance}")', 'Not allowed\n$10.00', { learn: 'learn-08-records', note: 'A change that breaks the rule fails, and the old value stays.' }),
  F('records', 'nothing', 'A value that may be nothing', 'Set found to nothing\nWhen found exists:\n  say found\nOtherwise:\n  say "none yet"', 'found = None\nif found is not None:\n    print(found)\nelse:\n    print("none yet")', 'none yet', { learn: 'learn-07-nothing', dsa: 'linked-lists' }),

  // Tests and problems
  F('tests', 'test', 'A test', 'To area:\n  Receive width and height\n  Give width * height\n\nTest "area multiplies the sides":\n  Expect area with 3 and 4 to be 12', 'def area(width, height):\n    return width * height\n\ndef test_area_multiplies_the_sides():\n    assert area(3, 4) == 12', 'PASS area multiplies the sides', { learn: 'learn-11-tests', test: true, note: 'thunder test runs every Test block and reports PASS or FAIL with the Thunder line.' }),
  F('tests', 'promise', 'What a function needs and promises', 'To refund with amount as money:\n  Needs amount is at least $0\n  Promise "nothing above $100 is approved":\n    when the answer is "approve", amount is at most $100\n  Give "approve" when amount is at most $100\n  Give "review"\n\nsay refund with $40\nsay refund with $250', 'def refund(amount):\n    assert amount >= 0, "needs amount >= 0"\n    answer = "approve" if amount <= 100 else "review"\n    assert answer != "approve" or amount <= 100, "nothing above $100 is approved"\n    return answer\n\nprint(refund(40))\nprint(refund(250))', 'approve\nreview', { learn: 'learn-11-tests', note: 'Needs is the caller\'s job; Promise is the function\'s. They change nothing it does: thunder test checks them on every call, and thunder prove checks every input.' }),
  F('tests', 'stop', 'Stop with a message, and handle it', 'To withdraw with balance and amount:\n  Stop with "not enough money" when amount is more than balance\n  Give balance - amount\n\nSet left to withdraw with 10 and 50\nIf this fails:\n  say "Stopped: {error}"', 'def withdraw(balance, amount):\n    if amount > balance:\n        raise ValueError("not enough money")\n    return balance - amount\n\ntry:\n    left = withdraw(10, 50)\nexcept ValueError as error:\n    print(f"Stopped: {error}")', 'Stopped: not enough money', { learn: 'learn-12-problems' }),

  // Stacks, queues, heaps, sets
  F('structures', 'stack', 'A stack: last in, first out', 'Set stack to [1, 2]\nAdd 3 to stack\nsay the last taken from stack\nsay count of stack', 'stack = [1, 2]\nstack.append(3)\nprint(stack.pop())\nprint(len(stack))', '3\n2', { dsa: 'stacks-queues-and-deques' }),
  F('structures', 'queue', 'A queue: quick at both ends', 'Set waiting to a queue of ["Ann", "Ben"]\nAdd "Cy" to waiting\nAdd "Di" to the front of waiting\nsay the first taken from waiting\nsay the last taken from waiting\nsay count of waiting', 'from collections import deque\nwaiting = deque(["Ann", "Ben"])\nwaiting.append("Cy")\nwaiting.appendleft("Di")\nprint(waiting.popleft())\nprint(waiting.pop())\nprint(len(waiting))', 'Di\nCy\n2', { dsa: 'stacks-queues-and-deques', note: 'Taking from the front of a plain list moves every item; a queue moves none.' }),
  F('structures', 'heap', 'A heap: the smallest comes next', 'Set waiting to []\nFor each minutes in [30, 10, 20, 5]:\n  Add minutes to waiting in heap order\nsay the smallest taken from waiting in heap order\nsay first of waiting', 'import heapq\nwaiting = []\nfor minutes in [30, 10, 20, 5]:\n    heapq.heappush(waiting, minutes)\nprint(heapq.heappop(waiting))\nprint(waiting[0])', '5\n10', { dsa: 'priority-queues-and-heaps', note: 'Adding or taking walks one path: about 10 steps in 1,000 items.' }),
  F('structures', 'set-of', 'A set: each value once', 'Set seen to an empty set\nFor each n in [3, 1, 3, 2, 1]:\n  Add n to seen\nsay count of seen\nsay 2 is in seen', 'seen = set()\nfor n in [3, 1, 3, 2, 1]:\n    seen.add(n)\nprint(len(seen))\nprint(2 in seen)', '3\nyes', { dsa: 'hash-tables', pythonPrints: '3\nTrue', note: 'Thunder says yes and no where Python says True and False.' }),

  // Sorting and searching
  F('searching', 'sort', 'Sort in place, or a sorted copy', 'Set scores to [70, 95, 85]\nSort scores descending\nsay scores at 1\nsay first of ([3, 1, 2] sorted)', 'scores = [70, 95, 85]\nscores.sort(reverse=True)\nprint(scores[0])\nprint(sorted([3, 1, 2])[0])', '95\n1', { dsa: 'iterative-sorting' }),
  F('searching', 'sorted-by', 'Sort by something worked out', 'Set names to ["Bea", "Al", "Cyd"]\nSet shortest to first of (names sorted by (length of it))\nsay shortest', 'names = ["Bea", "Al", "Cyd"]\nshortest = sorted(names, key=len)[0]\nprint(shortest)', 'Al', { dsa: 'divide-and-conquer-sorting-and-selection' }),
  F('searching', 'count-below', 'Count in a sorted list by halving', 'Set arrivals to [10, 20, 20, 20, 30]\nsay count below 20 in sorted arrivals\nsay count at most 20 in sorted arrivals', 'from bisect import bisect_left, bisect_right\narrivals = [10, 20, 20, 20, 30]\nprint(bisect_left(arrivals, 20))\nprint(bisect_right(arrivals, 20))', '1\n4', { dsa: 'divide-and-conquer-sorting-and-selection', note: 'About 10 comparisons in 1,000 items instead of 1,000.' }),
  F('searching', 'position', 'Where an item is', 'Set nums to [4, 8, 15]\nsay the position of 8 in nums\nsay 15 is in nums', 'nums = [4, 8, 15]\nprint(nums.index(8) + 1)\nprint(15 in nums)', '2\nyes', { dsa: 'arrays-dynamic-arrays-recursion', pythonPrints: '2\nTrue', note: 'Positions count from 1. The position of an item that is not there stops the program.' }),
];

/** What one example prints on the Thunder engine (a test example: one "PASS name" line per passing test). */
export function runSyntaxExample(form, { compileCore, runInProcess, testInProcess }) {
  const r = compileCore(form.thunder, { file: `${form.id}.thunder` });
  if (!r.ok) return { ok: false, out: r.diagnostics.map((d) => `${d.code} line ${d.line}: ${d.message}`).join('\n') };
  if (form.test) {
    const t = testInProcess({ results: [{ ...r, kind: 'src' }] });
    const tests = t.tests ?? [];
    return { ok: tests.length > 0 && tests.every((x) => x.passed), out: tests.map((x) => `${x.passed ? "PASS" : "FAIL"} ${x.title}`).join('\n') };
  }
  const run = runInProcess({ entry: r });
  return { ok: run.status === 0, out: String(run.stdout ?? '').replace(/\n$/, ''), err: run.stderr };
}
