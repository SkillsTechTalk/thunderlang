import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIntent } from '../src/parse.mjs';
import { runProperties } from '../src/property.mjs';

const source = `mission Limits
decision Gate
  inputs
    n
  rule nonnegative
    when n >= 0
    return Yes
  default
    return No
property CheckGate
  forAll
    n: Integer where n >= 0
  decide Gate
  expect
    result == Yes
`;
const check = (src, options = {}) => runProperties(parseIntent(src), { cases: 8, ...options }).results[0];
const withDomain = (where) => source.replace('where n >= 0', 'where ' + where);

test('an empty, mistyped or partially readable expectation cannot pass', () => {
  for (const clause of ['', 'result = Unknown', 'rsult == Yes', 'result !== No', 'result != Yes and Yes', 'result == Yes\n    broken']) {
    const r = check(source.replace('result == Yes', clause));
    assert.equal(r.ok, false, clause);
    assert.match(r.error, /expect/);
    assert.equal(r.cases, 0);
  }
  assert.ok(check(source + '    rule == nonnegative\n    matchedRule != default\n').ok);
});

test('invalid constraints and rejected samples never reach a decision', () => {
  for (const where of ['n >= (', 'other >= 0', 'n != n', 'n == 1 and n == 2', 'n >= 1 and n <= 0']) {
    const r = check(withDomain(where));
    assert.equal(r.ok, false, where);
    assert.equal(r.cases, 0);
    assert.match(r.error, /where|constraint/);
  }
  assert.match(check(withDomain('n >= 1 and n <= 0')).error, /unsatisfiable constraint/);
  const impossibleBool = source.replace('Integer where n >= 0', 'Boolean where n and not n');
  assert.equal(check(impossibleBool).ok, false);
});

test('negative, high and open-ended integer bounds are sampled and failures shrink inside the domain', () => {
  for (const where of ['n >= -7 and n <= -3', 'n < -1000', '-3 >= n and -7 <= n', 'n == -2']) {
    const src = withDomain(where);
    assert.equal(check(src.replace('result == Yes', 'result == No')).ok, true, where);
    const failed = check(src);
    assert.equal(failed.cases, 1);
    assert.equal(failed.failure.actual, 'No');
    assert.ok(failed.failure.inputs.n < 0);
    assert.deepEqual(failed, check(src));
  }
  assert.equal(check(withDomain('n > 2000')).ok, true);
  assert.equal(check(withDomain('n >= -7 and n <= -3')).failure.inputs.n, -7);
  assert.equal(check(withDomain('n >= -7 and n <= -3 and n != -7')).failure.inputs.n, -6);
  assert.equal(check(withDomain('n >= 9007199254740990 and n <= 9007199254740991')).ok, true);
  assert.equal(check(withDomain('n > 9007199254740991')).ok, false);
});

test('a rule error or missing result cannot be rescued by the default or an inequality', () => {
  assert.match(check(source.replace('when n >= 0', 'when n >= (').replace('== Yes', '== No')).error, /condition/);
  assert.equal(check(source.replace('    return Yes', '').replace('== Yes', '!= No')).ok, false);
  assert.equal(check(source.replace('when n >= 0', 'when n < 0').replace('  default\n    return No\n', '').replace('== Yes', '!= No')).ok, false);
});

test('sampling refuses ignored decision lines and misspelled exclusions', () => {
  for (const edit of ['    when false\n    when', '    whem false\n    when']) {
    assert.match(check(source.replace('    when', edit)).error, /decision syntax/);
  }
  assert.match(check(source.replace('result == Yes', 'result != N0')).error, /expect/);
  assert.ok(check(source.replace('result == Yes', 'result != No')).ok);
});

test('sampling requires valid bindings, a positive bounded case count and a unique decision', () => {
  for (const cases of [0, -1, 0.1, Infinity, 100001]) assert.equal(check(source, { cases }).ok, false);
  for (const src of [source.replace('n: Integer', 'x: Integer'), source.replace('Integer', 'Widget'), source.replace('  decide', '    n: Integer\n  decide'), source + 'decision Gate\n']) {
    assert.equal(check(src).ok, false);
  }
  const ast = parseIntent(source);
  ast.properties[0] = { ...ast.properties[0], propertyIssues: ['malformed declaration'] };
  assert.equal(runProperties(ast).results[0].error, 'malformed declaration');
});
