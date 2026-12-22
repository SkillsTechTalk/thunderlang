// A translation keeps the author's comments where they were: a comment at the end of a block stays in that block,
// and commented-out code keeps its indentation (a starter whose steps are comments, then "pass", is the common case).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pythonToCore, codeToCore } from '../src/program.mjs';

test('comments before "pass" stay in the function, with their indentation', () => {
  const core = pythonToCore('def cold(t, alpha):\n    # steps = 0\n    # while t > 1:\n    #     t = t * alpha\n    # return steps\n    pass\n').core;
  assert.equal(core.trim(), 'To cold with t and alpha:\n  # steps = 0\n  # while t > 1:\n  #     t = t * alpha\n  # return steps\n  Give nothing');
});
test('a comment after the last line of a function stays in it; a comment at the left goes with what follows', () => {
  const core = pythonToCore('def f(n):\n    x = n\n    # last\n\n# about the call\nprint(f(1))\n').core;
  // (f gives nothing back, so Python prints None and Thunder says nothing: the print says what it assumes.)
  assert.equal(core.trim(), 'To f with n:\n  Set x to n\n  # last\n\n# assumes: a value here is text or a whole number where it is printed\n# about the call\nsay f with 1');
});
test('a comment inside a loop body, after its last line, stays in the loop', () => {
  const core = pythonToCore('def f(xs):\n    total = 0\n    for x in xs:\n        total += x\n        # one more\n    return total\n').core;
  assert.match(core, / {4}Increase total by x\n {4}# one more\n {2}Give total/);
});
test('the same from Java: a comment at the end of a method stays in it', () => {
  const r = codeToCore('class A {\n  static int f(int n) {\n    int x = n;\n    return x;\n    // done\n  }\n}\n', 'java');
  assert.match(r.core, /Give x\n {2}# done/);
});
