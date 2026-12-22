// A value keeps its name beside a record of the same name (node beside Node). Core tells them apart by where they
// stand: a record is named after "a", "an" or "new", in a kind, or right before "with"; a value's name is everywhere
// else. No grammar changed: every line here was accepted before, with the same meaning. A translation now uses that,
// and checks what it printed; where a clash is real (the two written the same way, a value that holds a function, a
// function with the record's name, two names Core reads as one, a value an inner function would change) the name is
// still changed.
// Every language Thunder writes gives the same output; one whose tools are not installed is skipped and said.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';
import { codeToCore } from '../src/core/from-code.mjs';
import { readAsRecord } from '../src/core/from-python.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs');
const NOT_INSTALLED = /needs (?:a |the )?(?:JDK|Go|Rust|cargo|\.NET|dotnet|Python)|none was found|is not installed|was not found on the PATH/i;
const run = (src) => { const c = compileCore(src, { file: 'main.thunder' }); assert.ok(c.ok, JSON.stringify(c.diagnostics)); return runInProcess({ entry: c, cwd: '.' }); };
const problem = (src) => compileCore(src, { file: 'main.thunder' }).diagnostics[0]?.message ?? null;
const core = (py) => { const r = codeToCore(py, 'python'); assert.ok(r.functions.every((f) => f.exact), JSON.stringify(r.functions.filter((f) => !f.exact))); return r.core; };

// Written by hand: node as a value, an input, a loop's name, and a name inside a built list, beside the record Node.
const PROGRAM = `A Node has:
  val is whole number
  next is a Node or nothing

To chain with values:
  Set node to nothing
  For each v in values reversed:
    node becomes a Node with val v and next node
  Give node

To total with node:
  Set sum to 0
  While node exists:
    Increase sum by node's val
    node becomes node's next
  Give sum

Set node to chain with [1, 2, 3]
Say total with node
Say node's val
Set nodes to [a Node with val 7 and next nothing, a Node with val 8 and next node]
For each node in nodes:
  Say node's val
Say (node's val * 2 for each node in nodes) as list
Say total with (the last of nodes)
`;
const WANT = '6\n1\n7\n8\n[14, 16]\n14\n';

test('a value called node beside a record called Node: each means what it meant', () => {
  assert.equal(run(PROGRAM).stdout, WANT);
  // The same program with the value under another name gives the same output: sharing the name changes nothing.
  assert.equal(run(PROGRAM.replace(/\bnode\b/g, 'place')).stdout, WANT);
});

test('the record is still the one named after "a", and before "with"', () => {
  // (Core names ignore case, so "a node with val 4" makes a Node too: that is why a translation checks what it printed.)
  assert.equal(run('A Node has:\n  val is whole number\n\nSet node to a Node with val 3\nSet other to a node with val 4\nSay other\'s val + node\'s val\n').stdout, '7\n');
  // A function called node would be read as the record before "with": refused, as before.
  assert.match(problem('A Node has:\n  val is whole number\n\nTo node with x:\n  Give x + 1\n\nSay node with 3\n'), /field name after "with"/);
  // One name keeps one kind of value, also when it is written Node.
  assert.match(problem('A Node has:\n  val is whole number\n\nSet node to a Node with val 3\nSet Node to 5\n'), /keeps one kind of value/);
});

// A linked bag, written for this test: a class with a method it keeps to itself, and node as a value in three functions.
const PY = `class _Node:
    def __init__(self, val, next=None):
        self.val = val
        self.next = next


class Bag:
    def __init__(self):
        self.head = None
        self.size = 0

    def _find(self, val):
        node = self.head
        while node is not None and node.val != val:
            node = node.next
        return node

    def add(self, val):
        if self._find(val) is None:
            self.head = _Node(val, self.head)
            self.size += 1

    def values(self):
        out = []
        node = self.head
        while node is not None:
            out.append(node.val)
            node = node.next
        return out


def largest(node):
    best = node.val
    while node is not None:
        best = max(best, node.val)
        node = node.next
    return best


bag = Bag()
for v in [4, 9, 4, 2]:
    bag.add(v)
print(bag.values())
print(bag.size)
print(largest(bag.head))
print([node * 2 for node in bag.values()])
`;
const PY_WANT = '[2, 9, 4]\n3\n9\n[4, 18, 8]\n';

test('a translation keeps node beside the record Node, and it runs the same', () => {
  const c = core(PY);
  assert.doesNotMatch(c, /node\d/);
  for (const want of ['A Node has:', 'Set node to self\'s head', 'node becomes node\'s next', 'To largest with node:', 'a Node with val val and next self\'s head', 'for each node in']) assert.ok(c.includes(want), `${want}\n${c}`);
  assert.equal(run(c).stdout, PY_WANT);
});

test('a value written exactly as the record, or one that holds a function, is still renamed', () => {
  // Written the same way, a line could not be checked for which one it means.
  const same = core('class Node:\n    def __init__(self, val):\n        self.val = val\n\ndef weigh(a, b):\n    Node = a + b\n    return Node\n\nprint(weigh(1, 2))\n');
  assert.match(same, /Set Node2 to a \+ b\n {2}Give Node2/);
  assert.equal(run(same).stdout, '3\n');
  // "node with v" would make a Node, not call what node holds: the whole file goes back to the older naming.
  const called = core('class Node:\n    def __init__(self, val):\n        self.val = val\n\ndef double(x):\n    return x * 2\n\ndef apply(v):\n    node = double\n    return node(v)\n\ndef wrap(v):\n    node = Node(v)\n    return node.val\n\nprint(apply(4))\nprint(wrap(5))\n');
  assert.match(called, /Set node2 to the function double\n {2}Give node2 with v/);
  assert.match(called, /Set node2 to a Node with val v/);
  assert.equal(run(called).stdout, '8\n5\n');
});

test('clashes that are real still change the name', () => {
  // A function with the record's name (Core would read "node with 5" as the record).
  const fn = core('class Node:\n    def __init__(self, val):\n        self.val = val\n\ndef node(v):\n    return Node(v)\n\nprint(node(5).val)\n');
  assert.doesNotMatch(fn, /^To node with/m);
  assert.equal(run(fn).stdout, '5\n');
  // Two names Core reads as one (W and w), and a value an inner function would change (node in both).
  const two = core('class Node:\n    def __init__(self, val):\n        self.val = val\n\ndef weigh(W, w):\n    return W * 10 + w\n\ndef last(head):\n    node = head\n    def step(k):\n        node = k + 1\n        return node\n    return step(node.val) + node.val\n\nprint(weigh(1, 2))\nprint(last(Node(5)))\n');
  assert.match(two, /To weigh with W and w2:/);
  assert.match(two, /Set node to head/);
  assert.match(two, /Set node2 to k \+ 1\n {4}Give node2/);
  assert.equal(run(two).stdout, '12\n11\n');
  // A module value called node, read by one function while another has its own node: the module value is the one
  // renamed (as before), and the function's own keeps the name.
  const mod = core('class Node:\n    def __init__(self, val):\n        self.val = val\n\nnode = 3\n\ndef g():\n    return node + 1\n\ndef f(x):\n    node = Node(x)\n    return node.val\n\nprint(f(4) + g())\n');
  assert.match(mod, /Keep node module at 3/);
  assert.match(mod, /Set node to a Node with val x/);
  assert.equal(run(mod).stdout, '8\n');
});

test('what was printed is checked: a place Core reads as the record must be written as the record', () => {
  const ok = 'A Node has:\n  val is whole number\n\nTo f with v:\n  Set node to a Node with val v\n  Give node\'s val\n';
  assert.equal(readAsRecord(ok, new Set(['node'])), false);
  assert.equal(readAsRecord(ok.replace('a Node with', 'a node with'), new Set(['node'])), true); // (the value's spelling, read as the record)
  assert.equal(readAsRecord(ok.replace('Give node\'s val', 'Give node with'), new Set(['node'])), true); // (does not compile: not trusted)
  assert.equal(readAsRecord(ok.replace('a Node with', 'a node with'), new Set(['other'])), false); // (only the shared names are looked at)
});

// ── every language ──

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the same output in ${target}`, { timeout: 900000 }, (t) => {
    const cases = [[PROGRAM, WANT], [core(PY), PY_WANT]];
    for (const [src, want] of cases) {
      const dir = mkdtempSync(join(tmpdir(), 'thunder-names-'));
      try {
        writeFileSync(join(dir, 'main.thunder'), src);
        const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 300000 });
        if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
        assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, want);
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }
  });
}
