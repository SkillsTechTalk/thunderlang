// A Java ArrayDeque or LinkedList arrives in the translation as a list. Putting an item at its front (addFirst,
// offerFirst) must stay the list's front insert: the queue's "Add x to the front of q" is only for a value made as a
// queue (Python's deque()), and on a list it does not compile. A Python deque still becomes a real queue.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';
import { codeToCore } from '../src/core/from-code.mjs';

const run = (src) => { const c = compileCore(src, { file: 'main.thunder' }); assert.ok(c.ok, JSON.stringify(c.diagnostics)); return runInProcess({ entry: c, cwd: '.' }); };

const JAVA = `class S {
    int f(int[] xs) {
        Deque<Integer> q = new ArrayDeque<>();
        for (int x : xs) q.addLast(x);
        q.addFirst(10);
        int first = q.pollFirst();
        int t = 0;
        while (!q.isEmpty()) t += q.pollFirst();
        return first * 100 + t;
    }
    int g(int[] xs) {
        LinkedList<Integer> q = new LinkedList<>();
        for (int x : xs) q.offerFirst(x);
        return q.peekFirst() * 10 + q.size();
    }
}
`;

test('a Java deque that takes an item at its front is translated, and gives Java\'s answer', () => {
  const r = codeToCore(JAVA, 'java');
  assert.equal(r.complete, true, r.core);
  assert.match(r.core, /Insert 10 at 1 in q/);
  assert.doesNotMatch(r.core, /to the front of/);
  // f: 10 is taken first (1000), then 1 + 2 + 3; g: 3 was put in front last, and there are 3 items.
  assert.equal(run(r.core + '\nSay f with [1, 2, 3]\nSay g with [1, 2, 3]\n').stdout, '1006\n33\n');
});

test('a Python deque still becomes a queue, with its front add', () => {
  const r = codeToCore('from collections import deque\n\ndef f(xs: list[int]) -> int:\n    q = deque(xs)\n    q.appendleft(10)\n    return q.popleft()\n', 'python');
  assert.equal(r.complete, true, r.core);
  assert.match(r.core, /a queue of xs/);
  assert.match(r.core, /Add 10 to the front of q/);
  assert.equal(run(r.core + '\nSay f with [1, 2]\n').stdout, '10\n');
});
