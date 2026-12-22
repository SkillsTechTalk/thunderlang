// The parts of Core that real programs lean on: lists built from other lists, inner functions, sets, parts of lists,
// groups, queues, leaving a loop, several names at once. Every program runs on every engine and target, with the same
// output and the same errors (core-engines.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runBoth, csharpAgrees } from './core-engines.mjs';
import { compileCore } from '../src/core/index.mjs';

const lines = (src) => { const r = runBoth(src); assert.equal(r.err, ''); return r.out.split('\n'); };
const stops = (src, why) => { const r = runBoth(src); assert.notEqual(r.status, 0); assert.match(r.err, why); };

test('a list made from other lists; "for any" and "for every" ask instead', () => {
  assert.deepEqual(lines([
    'Set nums to [5, 3, 8, 1]',
    'say x * 2 for each x in nums where x is more than 2',
    'say (x, y) for each x from 1 to 3 for each y from 1 to x',
    'say ((r * c) for each c from 1 to 3) for each r from 1 to 2',
    'say x is more than 7 for any x in nums',
    'say x is more than 7 for every x in nums',
    'say the sum of (x for each x in nums)',
    'say a map of ((x, x * x) for each x in nums)',
    'say a set of (x mod 2 for each x in nums)',
    'say nums where it is more than 3',
    'say "big" when the count of nums is more than 3 otherwise "small"',
  ].join('\n')), ['[10, 6, 16]', '[[1, 1], [2, 1], [2, 2], [3, 1], [3, 2], [3, 3]]', '[[1, 2, 3], [2, 4, 6]]', 'yes', 'no', '17', '{5: 25, 3: 9, 8: 64, 1: 1}', '{1, 0}', '[5, 8]', 'big']);
});

test('parts of a list or text, and where something is', () => {
  assert.deepEqual(lines([
    'Set nums to [5, 3, 8, 1]',
    'say items 2 to 3 of nums',
    'say items 2 to the end of nums',
    'say the first 2 of nums',
    'say the last 2 of "hello"',
    'say the first 9 of nums',
    'say items 4 to 2 of nums',
    'say nums reversed',
    'say "abc" reversed',
    'say nums numbered',
    'say nums numbered from 0',
    'say nums paired with ["p", "q", "r"]',
    'say the position of 8 in nums',
    'say the count of 1 in [1, 1, 2]',
    'say "word" at 1',
    'say [0] * 3',
    'say nums at 9 otherwise 0',
  ].join('\n')), ['[3, 8]', '[3, 8, 1]', '[5, 3]', 'lo', '[5, 3, 8, 1]', '[]', '[1, 8, 3, 5]', 'cba', '[[1, 5], [2, 3], [3, 8], [4, 1]]', '[[0, 5], [1, 3], [2, 8], [3, 1]]', '[[5, p], [3, q], [8, r]]', '3', '2', 'w', '[0, 0, 0]', '0']);
  stops('say [1, 2] at 3', /There is no item 3: the list has 2 items\./);
  stops('say "ab" at 3', /There is no item 3: the text has 2 letters\./);
  stops('say the position of 9 in [1, 2]', /./);
});

test('taking items out, putting them in, and queues', () => {
  assert.deepEqual(lines([
    'Set nums to [5, 3, 8, 1, 9]',
    'say the first taken from nums',
    'say the last taken from nums',
    'say the smallest taken from nums',
    'say item 2 taken from nums',
    'say nums',
    'Insert 7 at 1 in nums',
    'Add each of [4, 4] to nums',
    'Remove the first from nums',
    'Remove item 1 from nums',
    'say nums',
    'Set heap to [(3, "c"), (1, "a"), (2, "b")]',
    'say the smallest taken from heap',
    'say heap sorted',
  ].join('\n')), ['5', '9', '1', '8', '[3]', '[4, 4]', '[1, a]', '[[2, b], [3, c]]']);
  stops('Set xs to [1]\nRemove the first from xs\nsay the first taken from xs', /./);
});

test('sets, and groups and lists as keys', () => {
  assert.deepEqual(lines([
    'Set seen to an empty set',
    'Add 3 to seen', 'Add (1, 2) to seen', 'Add (1, 2) to seen', 'Add "x" to seen',
    'say the count of seen',
    'say seen',
    'say "in" when (1, 2) is in seen',
    'Remove 3 from seen',
    'say 3 is in seen',
    'Set best to {(0, 0): 1}',
    'Set best at (2, 3) to 5',
    'say best at (2, 3)',
    'say best at (9, 9) otherwise 0',
    'say (1, 2) is less than (1, 3)',
    'say [1, 5] is more than [1, 4]',
    'say the count of (a map of [(["a,sb"], 1), (["a", "b"], 2)])',
  ].join('\n')), ['3', '{3, [1, 2], x}', 'in', 'no', '5', '0', 'yes', 'yes', '2']);
});

test('several names at once, leaving a loop, skipping, counting down', () => {
  assert.deepEqual(lines([
    'Set a1, b1 to 1, 2',
    'Set a1, b1 to b1, a1',
    'say "{a1} {b1}"',
    'Set c, d to [7, 8]',
    'say c + d',
    'For each i from 10 down to 1 by 3:', '  say i',
    'For each p, q, r in [(1, 2, 3), (4, 5, 6)]:', '  say p + q + r',
    'For each i from 1 to 9:', '  Skip to the next one when i is 2', '  Leave the loop when i is 4', '  say i',
  ].join('\n')), ['2 1', '15', '10', '7', '4', '1', '6', '15', '1', '3']);
  stops('Set p, q to [1, 2, 3]', /./);
});

test('a function inside a function sees and changes the names around it', () => {
  assert.deepEqual(lines([
    'To count up with n:',
    '  Set total to 0',
    '  Set seen to []',
    '  To go:',
    '    Receive k',
    '    Give 0 when k is 0',
    '    Increase total by k',
    '    Add k to seen',
    '    Give go with k - 1',
    '  Set ignored to go with n',
    '  Give (total, seen)',
    '',
    'To shout with words:',
    '  To louder with w:',
    '    Give w + "!"',
    '  Give (louder with w) for each w in words',
    '',
    'say count up with 4',
    'say shout with ["a", "b"]',
  ].join('\n')), ['[10, [4, 3, 2, 1]]', '[a!, b!]']);
});

test('records that point at each other, and the same one', () => {
  assert.deepEqual(lines([
    'A Node has:', '  val is anything', '  next is a Node or nothing', '',
    'To make list with nums:', '  Set head to nothing', '  For each n in nums reversed:', '    Set head to a Node with val n and next head', '  Give head', '',
    'To total:', '  Receive head as Node or nothing', '  Set t to 0', '  Set cur to head', '  Repeat while cur is not nothing:', '    Set t to t + cur\'s val', '    Set cur to cur\'s next', '  Give t', '',
    'Set first to make list with [1, 2, 3]',
    'say total with first',
    'say total with nothing',
    'Set other to a Node with val 1 and next nothing',
    'Set twin to a Node with val 1 and next nothing',
    'Set again to other',
    'say other is the same one as twin',
    'say other is the same one as again',
    'say other is not the same one as twin',
    'Set pair to [other, twin]',
    'Set (pair at 1)\'s val to 9',
    'say again\'s val',
  ].join('\n')), ['6', '0', 'no', 'yes', 'yes', '9']);
});

test('numbers: infinity, powers, bits; letters and their codes', () => {
  assert.deepEqual(lines([
    'say infinity', 'say the smallest of [infinity, 3]', 'say -infinity is less than 0',
    'say 2 ** 10', 'say 2 ** 100', 'say (-3) ** 3', 'say 2 ** -1',
    'say 6 bits and 3', 'say 6 bits or 3', 'say 6 bits xor 3', 'say 1 shifted left by 70', 'say 300 shifted right by 4', 'say -5 bits and 3',
    'say the whole part of 3.7', 'say the whole part of -3.7',
    'say "7" is a digit', 'say "x" is a letter', 'say "7" is a letter',
    'say the code of "a"', 'say the character of 98',
  ].join('\n')), ['infinity', '3', 'yes', '1024', '1267650600228229401496703205376', '-27', '0.5', '2', '7', '5', '1180591620717411303424', '18', '3', '3', '-3', 'yes', 'yes', 'no', '97', 'b']);
  stops('say 1 shifted left by -1', /./);
  stops('say the code of "ab"', /./);
  stops('say the whole part of infinity', /Infinity has no whole part\./);
});

test('sorting by something worked out from each item', () => {
  assert.deepEqual(lines([
    'A Point has:', '  x is whole number', '  y is whole number', '',
    'say ["bb", "a", "ccc"] sorted by (the count of it) descending',
    'say [(1, "b"), (1, "a"), (0, "z")] sorted by (it at 1, it at 2)',
    'say [3, 1, 2] sorted by (-it)',
    'Set ps to [a Point with x 3 and y 1, a Point with x 1 and y 2]',
    'say p\'s x for each p in (ps sorted by (it\'s y * -1))',
  ].join('\n')), ['[ccc, bb, a]', '[[0, z], [1, a], [1, b]]', '[3, 2, 1]', '[1, 3]']);
});

test('the remainder keeps the sign of what is divided; sorted downward; positions from the end', () => {
  assert.deepEqual(lines([
    'say the remainder of 7 / 2',
    'say the remainder of -7 / 2',
    'say -7 mod 2',
    'say the remainder of 7 / -2',
    'say the remainder of -6 / 3',
    'say [2.5 rounded down, -2.5 rounded down, 2.5 rounded up, -2.5 rounded up]',
    'say [7 / 2 rounded up, -7 / 2 rounded up, 6 / 3 rounded up, 3 rounded down, 2 * 1.4 rounded up, 0.1 rounded down]',
    'Set xs to [3, 1, 2]',
    'Sort xs descending',
    'say xs',
    'Set grid to [[1, 2], [3, 4]]',
    'say grid at (the count of grid) at 2',
  ].join('\n')), ['1', '-1', '1', '1', '0', '[2, -3, 3, -2]', '[4, -3, 2, 3, 3, 0]', '[3, 2, 1]', '4']);
  stops('say the remainder of 1 / 0', /./);
  stops('To f with x:\n  Give x rounded down\n\nsay f with ("a" as text)', /Only a number can be rounded down/);
});

test('one value asked about twice, said once: is at least 18 and less than 65', () => {
  const src = 'To ok with age and n:\n  Give age is at least 18 and less than 65 or n is 3\n\nsay ok with 18, 1\nsay ok with 65, 1\nsay ok with 65, 3\nsay the count of [1, 2, 3] is more than 2 and at most 3\n';
  assert.equal(runBoth(src).out, 'yes\nno\nyes\nyes');
  const bad = compileCore('To twice with n:\n  Give n * 2\n\nsay (twice with 3) is more than 1 and less than 9\n');
  assert.equal(bad.ok, false); assert.match(bad.diagnostics[0].message, /would run twice/);
});

csharpAgrees(test);

test('a function kept as a value: given to another, kept in a name, a field, or a list, and called with "with"', () => {
  assert.deepEqual(lines([
    'A Heap has:', '  items is list', '  less is a function', '',
    'To double with x:', '  Give x * 2', '',
    'To check big with x:', '  Give x is more than 10', '',
    'To keep with xs and check:', '  Give x for each x in xs where check with x', '',
    'To twice with step and x:', '  Give step with (step with x)', '',
    'To before with p and q:', '  Give p is less than q', '',
    'To go with f:', '  f with 3', '',
    'To show it with x:', '  say "got {x}"', '',
    'Set f to the function double',
    'say f with 4',
    'say keep with [4, 20, 11] and the function check big',
    'say twice with the function double and 3',
    'go with the function show it',
    'Set h to a Heap with items [] and less the function before',
    'say h\'s less with 5 and 2',
    'Set steps to [(the function double), (the function check big)]',
    'say (steps at 2) with 11',
    'say f',
    'say f is the function double',
    'say f is the function check big',
    'say "abc" replacing "b" with "x"',
  ].join('\n')), ['8', '[20, 11]', '12', 'got 3', 'no', 'yes', 'the function double', 'yes', 'no', 'axc']);
});

test('a function made inside another keeps the names it uses, with their latest values', () => {
  assert.deepEqual(lines([
    'To counter with start:', '  Set n to start', '  To next up:', '    Increase n by 1', '    Give n', '  Give the function next up', '',
    'To outer with n:', '  Set k to 1', '  To add k with x:', '    Give x + k', '  Set f to the function add k', '  Set k to n', '  Give f with 10', '',
    'Set c to counter with 5', 'Set d to counter with 100',
    'say c()', 'say c()', 'say d()', 'say c()', 'say c is d',
    'say outer with 5',
  ].join('\n')), ['6', '7', '101', '8', 'no', '15']);
});

test('calling something that is not a function, with too few values, or as a key, stops in words', () => {
  const p = 'To two with p and q:\n  Give p + q\nTo go with f:\n  Give f with 3\n';
  stops(`${p}say go with 4`, /line 4 \(reached from line 5\): This needs a function to call, but it is the number 4\.  \[TC506\]/);
  stops(`${p}say go with nothing`, /This needs a function to call, but it is nothing\./);
  stops(`${p}say go with the function two`, /"two" receives 2 values, but 1 was given\./);
  stops(`${p}say a set of [(the function two)]`, /A function can't be a key, or be in a set\./);
  stops(`${p}say the JSON text of (the function two)`, /the function two has no JSON form\./);
  stops('To go with f and n:\n  Give f with f and n + 1\nsay go with the function go and 1', /996 times over/);
});

test('a value the program itself named "function double" keeps its meaning', () => {
  assert.deepEqual(lines('To double with x:\n  Give x * 2\nSet function double to 5\nsay the function double'), ['5']);
});

test('inside "where" and "sorted by", a field named like a record is the field', () => {
  const program = `A Technique has:
  Id is text

A Link has:
  Technique is text
  Needs is whole number

To links for with wanted as text, links as list of Links:
  Give links where technique is wanted

Test "a field named like a record":
  Set one to a Link with technique "a" and needs 2
  Set two to a Link with technique "b" and needs 1
  Expect links for with "a", [one, two] to be [one]
  Expect [one, two] sorted by technique descending to be [two, one]
`;
  const c = compileCore(program, { file: 'm.thunder' });
  assert.deepEqual(c.diagnostics, []);
  assert.equal(compileCore('A Technique has:\n  Id is text\n\nGive nothing\nSay Technique\n', { file: 'm.thunder' }).diagnostics.some((d) => d.code === 'TC210'), true, 'elsewhere it still makes a record');
});

test('"is before" and "is after" compare two dates, and nothing else', async () => {
  const program = `To late with due as date, paid on as optional date, now as date:
  When paid on is nothing:
    Give due is before now
  Give paid on is after due

Set due to date "2026-12-19"
say late with due, nothing, date "2026-12-20"
say late with due, nothing, due
say late with due, date "2026-12-20", due
say due is not before date "2026-12-19"
say due is after 1 day before due and due is before date "2027-01-01"
`;
  const outputs = lines(program);
  assert.deepEqual(outputs, ['yes', 'no', 'yes', 'yes', 'yes']);
  assert.deepEqual(compileCore('Set x to 3\nsay x is before 4\n', { file: 'm.thunder' }).diagnostics.map((d) => `${d.code} ${d.message} ${d.hint}`), ['TC305 "is before" compares two dates, but this is a whole number. For numbers and money, write "is less than".']);
  assert.deepEqual(compileCore('Set before tax to 3\nsay 3 is before tax\n', { file: 'm.thunder' }).diagnostics, [], 'a name of yours keeps its meaning');
});

test('names of yours next to Thunder\'s words: a value "new day" with a Day record, and a function "open shop" with "Open … as"', () => {
  assert.deepEqual(lines('A Day has:\n  Name is text\n\nSet new day to "Monday"\nsay new day\nsay (a Day with name new day)\'s name\nSet other to a new Day with name "Friday"\nsay other\'s name\n'), ['Monday', 'Monday', 'Friday']);
  const codes = (src) => compileCore(src, { file: 'm.thunder' }).diagnostics.map((d) => d.code);
  assert.deepEqual(codes('Use sqlite3 from Python as sqlite\n\nTo open shop with name as text:\n  say name\n\nOpen sqlite.connect(":memory:") as db:\n  say "in"\nopen shop with "a"\n'), []);
});
