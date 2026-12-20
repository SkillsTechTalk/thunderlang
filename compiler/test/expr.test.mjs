import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evalExpr, compileExpr, ExprError } from '../src/expr.mjs';
import { evaluateDecision } from '../src/runtime.mjs';
import { findDecisionCases } from '../src/decision-cases.mjs';
import { parseIntent } from '../src/parse.mjs';

test('comparisons with numeric coercion', () => {
  assert.equal(evalExpr('age >= 18', { age: 20 }), true);
  assert.equal(evalExpr('age >= 18', { age: 17 }), false);
  assert.equal(evalExpr('age < 18', { age: '17' }), true); // string input coerced
  assert.equal(evalExpr('score == 70', { score: '70' }), true);
});

test('only plain decimal text is a number: the rule and the code made from it agree', () => {
  // Number() reads these as 16, 5 and 100; no target language reads a text that way, so the code was false.
  assert.equal(evalExpr('code == 16', { code: '0x10' }), false);
  assert.equal(evalExpr('qty == 5', { qty: ' 5 ' }), false);
  assert.equal(evalExpr('count == 100', { count: '1e2' }), false);
  assert.equal(evalExpr('n > 3', { n: 'Infinity' }), false);
  // Two texts are compared as written, as every target compares them.
  assert.equal(evalExpr('x == y', { x: '1.0', y: '1' }), false);
  assert.equal(evalExpr('x == y', { x: '01', y: '1' }), false);
  // The one that matters is kept: a value that arrives as text matches its number.
  assert.equal(evalExpr('age >= 18', { age: '17.5' }), false);
  assert.equal(evalExpr('x == y', { x: '5', y: 5 }), true);
  assert.equal(evalExpr('x == y', { x: 5, y: '5.0' }), true);
  // A plain decimal text and its number are one value in order as in equality.
  assert.equal(evalExpr('x >= 5', { x: '5.0' }), true);
  assert.equal(evalExpr('x <= 5', { x: '5.0' }), true);
  assert.equal(evalExpr('age <= 18', { age: '17.5' }), true);
});

test('a text that is not a plain decimal cannot be put in order with a number either', () => {
  // Equality and order agree: "1e2" == 100 is false above, so "1e2" >= 100 is false here. Before, order was
  // left to JavaScript, which reads these texts as 16, 5, 100 and infinity, and every one of these was true.
  for (const [text, number] of [['0x10', 16], [' 5 ', 5], ['1e2', 100], ['Infinity', 999999]]) {
    for (const op of ['>', '>=', '<', '<=']) {
      assert.equal(evalExpr(`n ${op} 3`, { n: text }), false, `'${text}' ${op} 3`);
      assert.equal(evalExpr(`3 ${op} n`, { n: text }), false, `3 ${op} '${text}'`);
    }
    assert.equal(evalExpr('n != v', { n: text, v: number }), true, `${text} != ${number}`);
    assert.equal(evalExpr(`n + 0 == ${number}`, { n: text }), false, `${text} + 0 == ${number}`);
  }
});

test('two texts are compared as written, in equality, in order and in a list', () => {
  // "10" comes before "9", as text does, and as the code made from the rule orders two texts.
  assert.equal(evalExpr('x > y', { x: '10', y: '9' }), false);
  assert.equal(evalExpr('x < y', { x: '10', y: '9' }), true);
  assert.equal(evalExpr('x >= y', { x: '1.0', y: '1' }), true);
  assert.equal(evalExpr('x >= y', { x: 'abc', y: 'abd' }), false);
  // A text written in quotes in the rule is text: "1.0" is not "1", "01" is not "1".
  assert.equal(evalExpr('x == "1.0"', { x: '1' }), false);
  assert.equal(evalExpr('x != "01"', { x: '1' }), true);
  assert.equal(evalExpr('x in ["1.0", "01"]', { x: '1' }), false);
  assert.equal(evalExpr('x in ["1.0", "01"]', { x: '01' }), true);
  // Next to a number, a plain decimal text is still that number.
  assert.equal(evalExpr('x in [1, 2]', { x: '1.0' }), true);
  assert.equal(evalExpr('x in ["1.0", 2]', { x: 1 }), true);
  // A comparison is a value like any other on the left of "in".
  assert.equal(evalExpr('(x == y) in [true]', { x: 1, y: 1 }), true);
  assert.equal(evalExpr('(x == y) in [true]', { x: 1, y: 2 }), false);
});

test('each input is read as its type: the type the code made from the decision gives it', () => {
  const decision = (inputs, when, tests = []) => {
    const ast = parseIntent(['mission Pay', 'decision Pay', '  inputs', ...inputs.map((i) => `    ${i}`),
      '  rule more', `    when ${when}`, '    return Review', '  default', '    return Approve', ...tests].join('\n'));
    return (given) => evaluateDecision(ast.decisions[0], given, { ast }).matched;
  };
  // Money and numbers: 10.00 and 10 are one amount, also when both arrive as text.
  for (const inputs of [['total: Money', 'limit: Money'], ['total: Number', 'limit: Int'], ['total', 'limit']]) {
    const run = decision(inputs, 'total > limit');
    assert.equal(run({ total: '10.00', limit: '10' }), 'default', inputs[0]);
    assert.equal(run({ total: '9', limit: '10' }), 'default', inputs[0]);
    assert.equal(run({ total: '10.00', limit: '9' }), 'more', inputs[0]);
    assert.equal(run({ total: 10, limit: '10.00' }), 'default', inputs[0]);
  }
  // Two text inputs keep the text order, and a number given for one is its text.
  const text = decision(['memo: Text', 'key: Text'], 'memo > key');
  assert.equal(text({ memo: '10', key: '9' }), 'default');
  assert.equal(text({ memo: '9', key: '10' }), 'more');
  assert.equal(text({ memo: 9, key: '10' }), 'more');
  // Nothing in "a == b" says what a and b are, so they are text; the mission's examples say they are numbers, and
  // then they are numbers here as they are in the code made from the decision.
  assert.equal(decision(['a', 'b'], 'a == b')({ a: '1.0', b: '1' }), 'default');
  assert.equal(decision(['a', 'b'], 'a == b', ['test Pay', '  case one', '    given a 2, b 2', '    expect Review'])({ a: '1.0', b: '1' }), 'more');
});

test('a text literal that is not plain decimal is tried as written, so its rule is not reported as never applying', () => {
  const gate = (literal) => parseIntent(['mission Gate', 'decision Gate', '  inputs', '    code',
    '  rule special', `    when code == "${literal}"`, '    return Approve', '  default', '    return Deny'].join('\n')).decisions[0];
  for (const literal of ['1e2', '0x10', '1.10', '01']) {
    const dec = gate(literal);
    assert.equal(evaluateDecision(dec, { code: literal }).matched, 'special', literal);
    assert.equal(evaluateDecision(dec, { code: 100 }).matched, 'default', literal);
    assert.deepEqual(findDecisionCases(dec).findings, [], literal);
  }
});

test('a missing input never reads a value it inherits', () => {
  // hasOwnProperty is not an input: before, this read the host function's length (1) and the rule was true.
  assert.equal(evalExpr('a.hasOwnProperty.length == 1', { a: {} }), false);
  assert.equal(evalExpr('a.constructor.name == Object', { a: {} }), false);
  assert.equal(evalExpr('a.constructor == a.constructor', { a: {} }), true); // two names, both unknown
  assert.equal(evalExpr('a.hasOwnProperty', { a: {} }), undefined); // no value: not its own name either
});

test('boolean logic: and / or / not (words and symbols)', () => {
  assert.equal(evalExpr('age >= 18 and score >= 70', { age: 18, score: 70 }), true);
  assert.equal(evalExpr('age >= 18 and score >= 70', { age: 18, score: 60 }), false);
  assert.equal(evalExpr('a || b', { a: false, b: true }), true);
  assert.equal(evalExpr('not done', { done: false }), true);
  assert.equal(evalExpr('!(age < 18)', { age: 20 }), true);
});

test('bare identifiers on the RHS act as enum literals', () => {
  assert.equal(evalExpr('status == active', { status: 'active' }), true);
  assert.equal(evalExpr('status == active', { status: 'closed' }), false);
});

test('membership: in [list]', () => {
  assert.equal(evalExpr('region in [US, CA, UK]', { region: 'CA' }), true);
  assert.equal(evalExpr('region in [US, CA]', { region: 'FR' }), false);
  assert.equal(evalExpr('n in [1, 2, 3]', { n: 2 }), true);
});

test('arithmetic and precedence', () => {
  assert.equal(evalExpr('a + b * 2', { a: 1, b: 3 }), 7);
  assert.equal(evalExpr('(a + b) * 2', { a: 1, b: 3 }), 8);
  assert.equal(evalExpr('total - used >= 0', { total: 10, used: 4 }), true);
});

test('dotted paths resolve into nested inputs', () => {
  assert.equal(evalExpr('candidate.age >= 18', { candidate: { age: 21 } }), true);
});

test('string literals with quotes', () => {
  assert.equal(evalExpr('country == "United States"', { country: 'United States' }), true);
});

test('compileExpr reuses a parsed predicate', () => {
  const p = compileExpr('age >= 21');
  assert.equal(p({ age: 25 }), true);
  assert.equal(p({ age: 20 }), false);
});

test('malformed expressions throw ExprError', () => {
  assert.throws(() => evalExpr('age >= ', {}), ExprError);
  assert.throws(() => evalExpr('age @ 3', {}), ExprError);
});

test('evaluation is deterministic', () => {
  const inputs = { age: 19, score: 88, region: 'US' };
  const expr = 'age >= 18 and score >= 70 and region in [US, CA]';
  assert.equal(evalExpr(expr, inputs), evalExpr(expr, inputs));
});
