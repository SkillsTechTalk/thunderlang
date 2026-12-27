import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileCore, formatCore, runInProcess, testInProcess } from '../src/program.mjs';
import { testProgram } from '../src/playground.mjs';
import { tokenizeLine } from '../src/thunder-tokens.mjs';
import { testWithClaims } from '../src/core/claims-watch.mjs';
import { runBoth, csharpAgrees } from './core-engines.mjs';

function check(source) {
  const r = compileCore(source, { file: 'rules.thunder' });
  assert.deepEqual(r.diagnostics, [], source + JSON.stringify(r.diagnostics));
  return r;
}

test('a range evaluates the subject once and stops at the first failed bound on every target', () => {
  const r = runBoth(`To sample:
  Say "sampled"
  Give 12

To later:
  Say "later bound"
  Give 15

Test "inside":
  Set new actual to 15
  Expect sample to be at least 10 and less than new actual
  Expect new actual to be 15
  Expect 10 to be at least 10 and below 15
  Expect 15 to be above 10 and at most 15
  Expect $7.31 to be at least $7.30 and at most $7.31
  Expect 2 to be greater than or equal to 2 and less than or equal to 2
  Expect 12 to be at least 10 and less than 20 and more than 11

Test "low":
  Expect 9 to be at least 10 and less than later

Test "high":
  Expect 15 to be at least 10 and less than 15

Test "last":
  Expect 12 to be above 0 and at most 15 and below 12
`, { tests: true });
  assert.equal(r.status, 1);
  assert.equal(r.out.match(/^sampled$/gm)?.length, 1);
  assert.doesNotMatch(r.out, /later bound/);
  assert.match(r.out, /PASS  inside/);
  assert.match(r.out, /check 1 of 2 includes the lower limit.*but it was 9\..*TC505/);
  assert.match(r.out, /check 2 of 2 excludes the upper limit.*but it was 15\..*TC505/);
  assert.match(r.out, /check 3 of 3 excludes the upper limit.*but it was 12\..*TC505/);
  assert.match(r.out, /4 tests: 1 passed, 3 failed/);
});

test('the same bounds work in rules and tests, including the printed math signs', () => {
  const r = runBoth(`To fits with n as whole number:
  Give n is at least 10 and below 15

Test "edges":
  Expect fits with 9 to be no
  Expect fits with 10 to be yes
  Expect fits with 14 to be yes
  Expect fits with 15 to be no
  Expect 2 is less than or equal to 2
  Expect 3 is greater than or equal to 3
  Expect 3 is not less than or equal to 2
  Expect 1 is more than or equal to 1
  Expect 2 ≤ 2 and 3 ≥ 2 and 3 ≠ 2
  Set age to 12
  Expect 10 <= age < 15
  Expect 15 > age ≥ 10
  Expect 0 < age < 20 <= 20
  Expect $1 < $2 ≤ $2
  Expect (10 <= age < 12) to be no
  Expect (13 <= age < 15) to be no
  Expect "1 ≤ 2" to be "1 ≤ 2"
  Expect 12 is above 10 and below 15
  Expect 12 is less than 5 or 12 is at least 10
`, { tests: true });
  assert.equal(r.status, 0, r.out);
});

test('identity, character checks and alternatives use the real predicate, including its negation', () => {
  const r = runBoth(`A Payment is one of:
  Successful with amount as money
  Pending

Test "checks":
  Set xs to [1]
  Set ys to [1]
  Set alias to xs
  Expect xs to be ys
  Expect xs to be the same list as alias
  Expect xs to be not the same one as ys
  Expect "4" to be a digit
  Expect "z" to be a letter
  Expect "4" to be not a letter
  Set paid to a successful Payment with amount $7
  Expect paid to be successful
  Expect paid to be not pending

Test "wrong digit":
  Expect "4" to be not a digit

Test "wrong alias":
  Set xs to [1]
  Expect xs to be the same one as [1]

Test "wrong tag":
  Set waiting to a pending Payment
  Expect waiting to be successful
`, { tests: true });
  assert.equal(r.status, 1);
  assert.match(r.out, /PASS  checks/);
  assert.equal(r.out.match(/TC505/g)?.length, 3);
  assert.match(r.out, /4 tests: 1 passed, 3 failed/);
});

test('the engine and playground agree for every combination of open and closed endpoints', () => {
  for (const [lower, lo] of [['above', 11], ['more than', 11], ['at least', 10], ['greater than or equal to', 10]]) {
    for (const [upper, hi] of [['below', 14], ['less than', 14], ['at most', 15], ['less than or equal to', 15]]) {
      const cases = [9, 10, 11, 14, 15, 16];
      const source = cases.map(n => `Test "value ${n}":\n  Expect ${n} to be ${lower} 10 and ${upper} 15`).join('\n');
      const r = testInProcess({ results: [check(source)] });
      const expected = cases.map(n => n >= lo && n <= hi);
      assert.deepEqual(r.tests.map(t => t.passed), expected, source);
      assert.deepEqual(testProgram(source).tests.map(t => t.ok), expected, source);
      for (const t of r.tests.filter(t => !t.passed)) {
        assert.equal(t.stop.code, 'TC505');
        assert.equal(t.stop.line, t.line + 1);
      }
    }
  }
});

test('keep existing names and logical or intact, including across formatting', () => {
  const source = `Set below target to no
Set above to yes
Say 10 is at least 1 and below target
Say 10 is at least 1 and above
When 10 is greater than or equal to 10 and 10 is less than or equal to 14:
  Say "both"
`;
  const formatted = formatCore(source, { width: 30 });
  assert.doesNotMatch(formatted, /\n\s*or equal to/);
  assert.equal(formatCore(formatted, { width: 30 }), formatted);
  for (const s of [source, formatted]) assert.equal(runInProcess({ entry: check(s) }).stdout, 'no\nyes\nboth\n');
  assert.equal(compileCore('Test "types":\n  Expect 12 to be at least 10 and below "x"').diagnostics[0].code, 'TC302');
  assert.equal(compileCore('Test "secret":\n  Expect the secret "KEY" to be a digit').diagnostics[0].code, 'TC307');
});

test('a compact range never silently repeats a call, and only touches a later bound if needed', () => {
  const fn = 'To sample:\n  Say "called"\n  Give 12\n';
  for (const expr of ['0 < sample <= 20', '0 < (sample) < 20', '0 < 1 + 2 < 20']) {
    const d = compileCore(fn + 'Say ' + expr).diagnostics[0];
    assert.equal(d.code, 'TC108');
    assert.match(d.hint, /Set the value once/);
  }
  const entry = check(fn + 'Say 7 < 3 < sample\nSet age to sample\nSay 10 ≤ age < 15');
  assert.equal(runInProcess({ entry }).stdout, 'no\ncalled\nyes\n');
  assert.deepEqual(tokenizeLine('Give 0 < n ≤ 20 and n ≠ 5').filter(t => t.cls === 'tok-op').map(t => t.text), ['<', '≤', '≠']);
});

const rule = `To can reserve with requested as whole number and available as whole number:
  Give requested is above 0 and requested is below available

Test "take the last two":
  Expect can reserve with 2 and 2 to be yes
Test "leave one":
  Expect can reserve with 1 and 2 to be yes
Test "too many":
  Expect can reserve with 3 and 2 to be no
Test "none":
  Expect can reserve with 0 and 2 to be no`;

test('a failing test can point to the exact equality it observed and a change that passes the neighboring cases', () => {
  const r = testInProcess({ results: [check(rule)] });
  const [first, ...rest] = r.tests;
  assert.equal(first.stop.line, 5);
  assert.equal(first.boundary.file, 'rules.thunder');
  assert.equal(first.boundary.line, 2);
  assert.equal(first.boundary.rule, 'can reserve');
  assert.equal(first.boundary.value, '2');
  assert.equal(first.boundary.change, 'requested is at most available');
  assert.ok(rest.every(t => t.passed && !t.boundary));
  assert.match(testProgram(rule).tests[0].why, /line 5: .*TC505.*line 2.*Both were 2.*requested is at most available/);
  const fixed = rule.replace('requested is below available', first.boundary.change);
  assert.equal(testProgram(fixed).passed, 4);
  assert.equal(testProgram(rule.replace('requested is above 0 and requested is below available', '0 < requested <= available')).passed, 4);
  const watched = check(rule.replace('  Give', '  Promise "positive": when the answer is yes, requested is above 0\n  Give'));
  const w = testWithClaims({ results: [watched] });
  assert.equal(w.watched.calls, 4);
  assert.equal(w.tests[0].boundary.line, 3);
});

test('explanations are based on the actual comparison, including cents and the reverse change', () => {
  for (const [op, expected, change] of [['<', 'yes', 'at most'], ['>', 'yes', 'at least'], ['<=', 'no', 'below'], ['>=', 'no', 'above']]) {
    const source = `To refund with amount as money:
  Say "checked"
  Give amount ${op} $7.31
Test "tie":
  Expect refund with $7.31 to be ${expected}`;
    const r = testInProcess({ results: [check(source)] });
    assert.equal(r.stdout.match(/^checked$/gm)?.length, 1);
    const b = r.tests[0].boundary;
    assert.equal(b.value, '$7.31');
    assert.equal(b.change, `amount is ${change} $7.31`);
    assert.equal(testProgram(source.replace(`amount ${op} $7.31`, b.change)).passed, 1);
  }
});

test('no invented cause for a skipped comparison, unequal values, a nested call or user output', () => {
  const result = testInProcess({ results: [check(`To inner with n:
  Give n < 2
To outer with n:
  Give inner with n
To early with n:
  Give n > 0 and n < 0
Test "skipped":
  Expect early with 0 to be yes
Test "different":
  Expect inner with 3 to be yes
Test "indirect":
  Expect outer with 2 to be yes`)] });
  assert.equal(result.tests.length, 3);
  assert.ok(result.tests.every(t => !t.passed && !t.boundary));
  const p = testProgram('Test "real":\n  Say "PASS  fake (main.thunder, line 2)"\n  Expect 0 to be 1');
  assert.equal(p.passed, 0);
  assert.equal(p.failed, 1);
});

csharpAgrees(test);
