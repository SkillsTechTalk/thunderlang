// The /learn tutorial promises specific outcomes. Prove every lesson compiles, its examples pass,
// all six languages translate, and each "Try this" edit does exactly what the lesson says.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewHumanContract, compileHumanContract } from '../src/human-contract.mjs';
import { parseIntent } from '../src/parse.mjs';
import { translateDecisions, TRANSLATE_LANGUAGES } from '../src/translate.mjs';
import { LESSONS, applyTry, checkedSummary } from '../../src/app/learn/lessons.mjs';

for (const lesson of LESSONS) {
  test(`lesson "${lesson.slug}": compiles, examples pass, six languages translate`, () => {
    const report = previewHumanContract(lesson.source);
    assert.equal(report.tests.failed, 0, JSON.stringify(report.tests.results.filter((r) => !r.pass)));
    assert.ok(report.tests.total >= 2);
    const ast = parseIntent(compileHumanContract(lesson.source));
    for (const { key } of TRANSLATE_LANGUAGES) assert.doesNotMatch(translateDecisions(ast, key), /\bif \(?false\)?/);
  });

  test(`lesson "${lesson.slug}": "Try this" does what it says`, () => {
    assert.equal(lesson.source.split(lesson.tryThis.find).length, 2, 'find text must occur exactly once');
    const edited = lesson.source.replace(lesson.tryThis.find, lesson.tryThis.replace);
    const report = previewHumanContract(edited);
    assert.equal(report.tests.failed > 0, lesson.tryThis.breaksExamples, JSON.stringify(report.tests.results.map((r) => [r.case, r.actual])));
    if (lesson.tryThis.breaksExamples) {
      // The lesson names the example that breaks; it must be exactly the one that fails.
      const named = lesson.tryThis.expect.match(/"([^"]+)"/)[1];
      assert.deepEqual(report.tests.results.filter((r) => !r.pass).map((r) => r.case), [named]);
    }
  });
}

// What a lesson writes in its purpose line is a promise the examples do not check. These tests check it for the
// lessons we ship, so a guided edit can never leave the words saying one thing and the rule another.
const answerAt = (source, name, total) => {
  const report = previewHumanContract(`${source.trimEnd()}\n  case "probe": (${name}: ${total}) -> Free\n`);
  return report.tests.results.at(-1).actual;
};
const edited = (lesson) => applyTry(lesson.source, lesson.tryThis);

test('the guided edit is one replacement, and the page applies the same one', () => {
  for (const lesson of LESSONS) assert.equal(edited(lesson), lesson.source.replace(lesson.tryThis.find, lesson.tryThis.replace), lesson.slug);
});

test('shipping lesson: the purpose, the rule, and the examples on the line move from $50 to $75 together', () => {
  const lesson = LESSONS.find((l) => l.slug === 'a-rule');
  const after = edited(lesson);
  assert.match(lesson.source, /^purpose Orders of \$50 or more ship free\.$/m);
  assert.match(after, /^purpose Orders of \$75 or more ship free\.$/m);
  assert.doesNotMatch(after, /\b50\b/, 'nothing in the edited lesson still says 50');
  const fee = (source) => Object.fromEntries([49, 50, 74, 75, 76].map((total) => [total, answerAt(source, 'total', total)]));
  assert.deepEqual(fee(lesson.source), { 49: 'Standard', 50: 'Free', 74: 'Free', 75: 'Free', 76: 'Free' });
  assert.deepEqual(fee(after), { 49: 'Standard', 50: 'Standard', 74: 'Standard', 75: 'Free', 76: 'Free' });
  // Each version carries an example exactly on its line and one just under it, and they are run.
  for (const [source, line] of [[lesson.source, 50], [after, 75]]) {
    const report = previewHumanContract(source);
    assert.equal(report.tests.failed, 0);
    assert.deepEqual(report.tests.results.slice(0, 2).map((r) => [r.case, r.actual]), [[`exactly $${line}`, 'Free'], [`just under $${line}`, 'Standard']]);
  }
  // What the lesson says happened, did: every language now compares with 75.
  const ast = parseIntent(compileHumanContract(after));
  for (const { key } of TRANSLATE_LANGUAGES) { const code = translateDecisions(ast, key); assert.match(code, /75/, key); assert.doesNotMatch(code, /\b50\b/, key); }
});

test('a purpose that names an amount names the amount its rule uses, before and after a guided edit that keeps the examples passing', () => {
  for (const lesson of LESSONS) for (const source of lesson.tryThis.breaksExamples ? [lesson.source] : [lesson.source, edited(lesson)]) {
    const purpose = source.match(/^purpose (.*)$/m)[1], rules = source.split('\n').filter((l) => /^\s+when /.test(l)).join('\n');
    for (const [, amount] of purpose.matchAll(/\$(\d+)/g)) {
      assert.match(rules, new RegExp(`\\b${amount}\\b`), `${lesson.slug}: the purpose says $${amount}`);
      // "$N or more" is a promise about N itself: the rule must give the favorable answer exactly there.
      if (new RegExp(`\\$${amount} or more ship free`).test(purpose) && /decision ShippingFee\(total: number\)/.test(source)) assert.equal(answerAt(source, 'total', amount), 'Free', lesson.slug);
    }
  }
});

test('the status line says how many examples ran, and never that the purpose was checked', () => {
  assert.deepEqual(checkedSummary({ total: 4, failed: 0 }), { ok: true, headline: 'All 4 examples passed.', note: 'Thunder ran the rule on these 4 examples. It does not check the purpose sentence: that is yours to keep true.' });
  assert.equal(checkedSummary({ total: 1, failed: 0 }).headline, 'The 1 example passed.');
  assert.equal(checkedSummary({ total: 4, failed: 1 }).headline, '1 of 4 examples failed.');
  assert.equal(checkedSummary({ total: 3, failed: 2 }).headline, '2 of 3 examples failed.');
  assert.equal(checkedSummary({ total: 0, failed: 0 }).ok, false);
  assert.match(checkedSummary({ total: 0, failed: 0 }).headline, /No examples/);
  for (const lesson of LESSONS) {
    const tests = previewHumanContract(lesson.source).tests;
    assert.equal(checkedSummary(tests).headline, `All ${tests.total} examples passed.`);
    assert.doesNotMatch(lesson.tryThis.expect, /does what you said/);
  }
});
