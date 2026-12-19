// Code that builds on earlier code: what it needs is found, translated with it, and kept apart from its own part.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeToCore, compileCore, runInProcess } from '../src/program.mjs';
import { neededFrom } from '../src/core/earlier.mjs';

const NODE = { python: 'class Node:\n    def __init__(self, val, next=None):\n        self.val = val\n        self.next = next\n\ndef build(xs):\n    head = None\n    for x in reversed(xs):\n        head = Node(x, head)\n    return head\n\ntotal = 5\nprint(total)\n',
  java: 'class Node { int val; Node next; Node(int v, Node n) { val = v; next = n; } }\nstatic Node build(int[] xs) { Node head = null; for (int i = xs.length - 1; i >= 0; i--) head = new Node(xs[i], head); return head; }\nstatic int total(int[] xs) { return xs.length; }\n',
  typescript: 'class Node {\n  val: number\n  next: Node | null\n  constructor(val: number, next: Node | null = null) { this.val = val; this.next = next }\n}\nfunction build(xs: number[]): Node | null {\n  let head: Node | null = null\n  for (let i = xs.length - 1; i >= 0; i--) head = new Node(xs[i], head)\n  return head\n}\nfunction total(xs: number[]): number { return xs.length }\n' };
const USE = { python: 'def add_all(head):\n    # walk to the end\n    total = 0\n    while head is not None:\n        total += head.val\n        head = head.next\n    return total\n\nprint(add_all(build([1, 2, 3])))\n',
  java: 'static int addAll(Node head) { int total = 0; while (head != null) { total += head.val; head = head.next; } return total; }\nSystem.out.println(addAll(build(new int[] {1, 2, 3})));\n',
  typescript: 'function addAll(head: Node | null): number {\n  let total = 0\n  while (head !== null) { total += head.val; head = head.next }\n  return total\n}\nconsole.log(addAll(build([1, 2, 3])))\n' };
const missing = (r) => [...r.functions.flatMap((f) => f.notTranslated), ...r.module.notTranslated, ...(r.needs?.notTranslated ?? [])];
const run = (r) => { const k = compileCore(`${r.needs?.core ?? ''}\n${r.core}`, { file: 'm.thunder' }); assert.ok(k.ok, JSON.stringify(k.diagnostics)); return runInProcess({ entry: k, cwd: '.' }).stdout; };

for (const language of ['python', 'java', 'typescript']) test(`${language}: a class and a function from earlier code`, () => {
  const r = codeToCore(USE[language], language, { earlier: [NODE[language]] });
  assert.deepEqual(missing(r), []);
  assert.deepEqual([...r.needs.names].sort(), ['Node', 'build']); // (total here is a value of its own, not the earlier one)
  assert.match(r.needs.core, /^A Node has:/m); assert.match(r.needs.core, /^To build /m);
  assert.doesNotMatch(r.core, /A Node has:|^To build /m); assert.match(r.core, /^To add_all /m);
  assert.equal(r.functions.length, 1); assert.equal(r.functions[0].line, 1);
  assert.equal(run(r), '6\n');
});
test('the newest definition before the code is meant, and each definition keeps what it meant where it was written', () => {
  const one = 'LIMIT = 1\ndef cap(x):\n    return min(x, LIMIT)\n', two = 'LIMIT = 2\ndef big(x):\n    return x > LIMIT\n';
  assert.deepEqual(neededFrom('print(big(3))\n', 'python', [one, two]).map((n) => [n.names[0], n.from]), [['LIMIT', 1], ['big', 1]]);
  assert.deepEqual(neededFrom('print(cap(3))\n', 'python', [one, two]).map((n) => [n.names[0], n.from]), [['LIMIT', 0], ['cap', 0]]);
});
test('a refused line keeps its own line number, and one from earlier code is told apart', () => {
  const r = codeToCore('def g(x):\n    assert x\n    return f(x)\n', 'python', { earlier: ['def f(x):\n    return x + 1\n'] });
  assert.equal(r.functions[0].notTranslated[0].line, 2); assert.match(r.core, /line 2/i); assert.deepEqual(r.needs.notTranslated, []);
  const e = codeToCore('print(f(1))\n', 'python', { earlier: ['def f(x):\n    assert x\n    return x + 1\n'] });
  assert.equal(e.needs.notTranslated.length, 1);
});
test('a value the earlier code went on to change is not taken as it was first written', () => {
  const r = codeToCore('def has(x):\n    return x in seen\nprint(has(1))\n', 'python', { earlier: ['seen = []\nseen.append(1)\n'] });
  assert.ok(missing(r).length > 0); assert.equal(r.needs, undefined);
});
test('nothing needed: the same as without earlier code', () => {
  const s = 'def f(x):\n    return x + 1  # one more\n';
  assert.equal(codeToCore(s, 'python', { earlier: ['def g(x):\n    return x\n'] }).core, codeToCore(s, 'python').core);
});
