// A review compares answers as the values the code writes, and makes their readable names only to show them.
//
//   return "false"  ->  return false               the text became a yes/no value: a caller's `if` now goes the other way
//   "priority_delivery" -> "priorityDelivery"      both read as "Priority delivery": the two texts are shown as written
//
// The fixed JavaScript below is run to show the change is real; the review must then say so, in its items, its words,
// its JSON, and from the command line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { thunderReview, renderReview } from '../src/review.mjs';
import { sameAnswers } from '../src/review-same.mjs';
import { sameMeaning } from '../src/same.mjs';
import { readCode } from '../src/read.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.mjs');
const review = (before, after, path = 'rule.js') => thunderReview([{ path, source: before }], [{ path, source: after }], { same: sameAnswers });
const rule = (answer, otherwise = 'true', name = 'flag') => `function ${name}(days) {\n  if (days > 10) return ${answer};\n  return ${otherwise};\n}\n`;
const only = (r) => { assert.equal(r.items.length, 1, JSON.stringify(r.items)); return r.items[0]; };

test('the text "false" became the value false: a change in meaning, with both values and their kinds', () => {
  const before = rule('"false"'), after = rule('false');
  // The code, run: what a caller sees at 11 days goes from yes to no.
  assert.equal(runInNewContext(`${before}\nBoolean(flag(11))`), true);
  assert.equal(runInNewContext(`${after}\nBoolean(flag(11))`), false);
  const r = review(before, after), x = only(r);
  assert.deepEqual([r.summary.meaning, r.summary.risk, r.summary.form], [1, 0, 0]);
  assert.equal(x.kind, 'rule-answer');
  assert.equal(x.says, 'Flag?: when days is more than 10, it now gives No, a yes/no value (was the text "false").');
  assert.deepEqual(x.evidence.counterexample, { facts: 'days is more than 10', before: 'the text "false"', after: 'No, a yes/no value', beforeValue: { type: 'text', value: 'false' }, afterValue: { type: 'yes/no', value: false } });
  assert.doesNotMatch(JSON.stringify(r), /answers are the same|Only the form changed/);
  // The reading keeps them apart too.
  const read = (s) => readCode(s, { language: 'javascript' }).items[0];
  assert.equal(read(before).rules[0].result, '"false"');
  assert.equal(read(after).rules[0].result, 'false');
  assert.notEqual(read(before).thunder, read(after).thunder);
  assert.notEqual(sameMeaning([{ path: 'rule.js', source: before }], [{ path: 'rule.js', source: after }]).verdict, 'same');
});

test('two texts with one readable name are shown as written, in the words and in the counterexample', () => {
  const before = 'function shipping(days) {\n  if (days > 10) return "priority_delivery";\n  return "standard";\n}\n', after = before.replace('priority_delivery', 'priorityDelivery');
  const x = only(review(before, after)), c = x.evidence.counterexample;
  assert.equal(x.says, 'Shipping: when days is 11, it now gives the text "priorityDelivery" (was the text "priority_delivery").');
  assert.notEqual(c.before, c.after);
  assert.deepEqual([c.before, c.after], ['the text "priority_delivery"', 'the text "priorityDelivery"']);
  assert.deepEqual([c.beforeValue, c.afterValue], [{ type: 'text', value: 'priority_delivery' }, { type: 'text', value: 'priorityDelivery' }]);
  assert.deepEqual(c.values, { days: 11 });
  // The lists of answers do not read alike either.
  assert.notDeepEqual(x.evidence.before, x.evidence.after);
  assert.deepEqual(x.evidence.before, ['priority_delivery when days is more than 10', 'standard otherwise']);
  const md = renderReview(review(before, after));
  assert.match(md, /before: \*\*the text "priority_delivery"\*\*, after: \*\*the text "priorityDelivery"\*\*/);
});

test('other values that read alike: each pair is told apart by value and by kind', () => {
  const cases = [
    [rule('"x"', 'true'), rule('"x"', '"true"'), { type: 'yes/no', value: true }, { type: 'text', value: 'true' }, /it now gives the text "true" \(was Yes, a yes\/no value\)/],
    [rule('0', '1'), rule('"0"', '1'), { type: 'number', value: '0' }, { type: 'text', value: '0' }, /it now gives the text "0" \(was the number 0\)/],
    [rule('"user_id"', '"none"', 'key'), rule('"userId"', '"none"', 'key'), { type: 'text', value: 'user_id' }, { type: 'text', value: 'userId' }, /the text "userId" \(was the text "user_id"\)/],
    [rule('"next-day"', '"none"', 'speed'), rule('"next_day"', '"none"', 'speed'), { type: 'text', value: 'next-day' }, { type: 'text', value: 'next_day' }, /the text "next_day" \(was the text "next-day"\)/],
    [rule('"Gold"', '"none"', 'tier'), rule('"gold"', '"none"', 'tier'), { type: 'text', value: 'Gold' }, { type: 'text', value: 'gold' }, /the text "gold" \(was the text "Gold"\)/],
    [rule('"Active"', '"Closed"', 'state'), rule('Status.Active', '"Closed"', 'state'), { type: 'text', value: 'Active' }, { type: 'name', value: 'Status.Active' }, /the name Status\.Active \(was the text "Active"\)/],
  ];
  for (const [before, after, was, now, says] of cases) {
    const r = review(before, after), x = r.items.find((i) => i.kind === 'rule-answer');
    assert.ok(x, JSON.stringify(r.items));
    assert.equal(r.summary.form, 0, before);
    assert.match(x.says, says);
    assert.deepEqual([x.evidence.counterexample.beforeValue, x.evidence.counterexample.afterValue], [was, now]);
  }
  // Answers with different names keep their short readable form, with the values beside them.
  const plain = review(rule('"Approve"', '"Deny"', 'refund'), rule('"Review"', '"Deny"', 'refund'));
  assert.deepEqual(plain.items.map((x) => x.says), ['Refund: can now answer Review.', 'Refund: no longer answers Approve.']);
  const fee = (a, b) => `function fee(plan) {\n  if (plan == "team") return "${a}";\n  return "${b}";\n}\n`;
  const moved = review(fee('Quote', 'Free'), fee('Free', 'Quote')).items[0];
  assert.match(moved.says, /it now gives Free \(was Quote\)/);
  assert.deepEqual([moved.evidence.counterexample.beforeValue, moved.evidence.counterexample.afterValue], [{ type: 'text', value: 'Quote' }, { type: 'text', value: 'Free' }]);
});

test('typed code and other languages: the same change is caught', () => {
  const ts = (v) => `function flag(days: number): string | boolean {\n  if (days > 10) return ${v};\n  return true;\n}\n`;
  assert.match(only(review(ts('"false"'), ts('false'), 'rule.ts')).says, /it now gives No, a yes\/no value \(was the text "false"\)/);
  const py = (v) => `def flag(days: int):\n    if days > 10:\n        return ${v}\n    return True\n`;
  assert.match(only(review(py('"False"'), py('False'), 'rule.py')).says, /it now gives No, a yes\/no value \(was the text "False"\)/);
});

test('values compared in a condition, a starting value, and a list keep their kind', () => {
  const cond = (v) => `function f(code) {\n  if (code == ${v}) return "a";\n  return "b";\n}\n`;
  for (const [a, b] of [['"1"', '1'], ['"true"', 'true'], ['"ACTIVE"', 'ACTIVE']]) {
    const r = review(cond(a), cond(b));
    assert.ok(r.summary.meaning + r.summary.risk > 0 && r.summary.form === 0, `${a} -> ${b}: ${JSON.stringify(r.items)}`);
  }
  const starts = (v) => `function f(code = ${v}) {\n  if (code == 1) return "a";\n  return "b";\n}\n`;
  assert.match(only(review(starts('1'), starts('"1"'))).says, /the values its inputs start with changed/);
  const list = (v) => `function f(code) {\n  if ([${v}, 2].includes(code)) return "a";\n  return "b";\n}\n`;
  const r = review(list('1'), list('"1"'));
  assert.ok(r.summary.meaning > 0 && r.summary.form === 0, JSON.stringify(r.items));
  // null is not the text "null".
  const none = review(rule('"null"', '"x"', 'pick'), rule('null', '"x"', 'pick'));
  assert.ok(none.summary.meaning > 0 && none.summary.form === 0, JSON.stringify(none.items));
});

test('edits that change no value stay quiet', () => {
  const before = rule('false');
  // Spacing, a line break, and a comment.
  const spaced = review(before, before.replace('if (days > 10) return', 'if (days > 10)\n    return').replace('  return true', '  // the usual answer\n  return true'));
  assert.deepEqual([spaced.summary.meaning, spaced.summary.risk], [0, 0]);
  assert.match(only(spaced).says, /Only the form changed: spacing, line breaks, or comments/);
  // A local name.
  const renamed = review(before, before.replace(/days/g, 'age'));
  assert.deepEqual([renamed.summary.meaning, renamed.summary.risk], [0, 0]);
  // The quotes around a text.
  const quotes = review(rule('"late"', '"early"', 'timing'), rule("'late'", "'early'", 'timing'));
  assert.deepEqual([quotes.summary.meaning, quotes.summary.risk], [0, 0]);
  // The same yes/no value, with the rule written another way.
  for (const again of ['function flag(days) {\n  if (days > 10) {\n    return false;\n  }\n  return true;\n}\n', 'function flag(days) {\n  if (days > 10) {\n    return false;\n  } else {\n    return true;\n  }\n}\n']) {
    const rewritten = review(before, again);
    assert.deepEqual([rewritten.summary.meaning, rewritten.summary.risk], [0, 0], again);
    assert.match(only(rewritten).says, /the answers are the same: Tested on all 4 edge cases/);
  }
  // Nothing at all.
  assert.equal(review(before, before).items.length, 0);
});

test('thunder review, from the command line: the JSON and the Markdown both keep the two values apart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tl-review-typed-'));
  const git = (...a) => { const r = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  git('init', '-q');
  writeFileSync(join(dir, 'flag.js'), rule('"false"'));
  writeFileSync(join(dir, 'shipping.js'), rule('"priority_delivery"', '"standard"', 'shipping'));
  git('add', '-A'); git('commit', '-qm', 'one');
  writeFileSync(join(dir, 'flag.js'), rule('false'));
  writeFileSync(join(dir, 'shipping.js'), rule('"priorityDelivery"', '"standard"', 'shipping'));
  git('add', '-A'); git('commit', '-qm', 'two');
  const run = (...a) => spawnSync(process.execPath, [CLI, 'review', 'HEAD~1', 'HEAD', ...a], { cwd: dir, encoding: 'utf8' });
  const json = run('--format', 'json');
  assert.equal(json.status, 0, json.stderr);
  const r = JSON.parse(json.stdout);
  assert.deepEqual([r.summary.meaning, r.summary.form], [2, 0]);
  const values = r.items.map((x) => [x.evidence.counterexample.beforeValue, x.evidence.counterexample.afterValue]);
  assert.deepEqual(values, [[{ type: 'text', value: 'false' }, { type: 'yes/no', value: false }], [{ type: 'text', value: 'priority_delivery' }, { type: 'text', value: 'priorityDelivery' }]]);
  const md = run();
  assert.equal(md.status, 0, md.stderr);
  assert.match(md.stdout, /\*\*2 changes in meaning, 0 risks, 0 form-only\.\*\*/);
  assert.match(md.stdout, /it now gives No, a yes\/no value \(was the text "false"\)/);
  assert.match(md.stdout, /it now gives the text "priorityDelivery" \(was the text "priority_delivery"\)/);
});
