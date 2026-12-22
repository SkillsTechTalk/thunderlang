// In JavaScript and TypeScript, 1 and 1.00 are one number: a review says the answers are the same and finds no
// example where they differ. A real change (text, sign, another number, a moved limit) is still said, with its example.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { thunderReview } from '../src/review.mjs';
import { sameAnswers } from '../src/review-same.mjs';
import { reviewClaims } from '../src/review-claims.mjs';
import { jsNumber } from '../src/js-number.mjs';

const options = { same: sameAnswers, claims: reviewClaims };
const file = (answer, path = 'price.js', limit = 10) => [{ path, source: `function price(qty) {\n  if (qty > ${limit}) return ${answer};\n  return 0;\n}\n` }];
const review = (a, b, path, la, lb) => thunderReview(file(a, path, la), file(b, path, lb), options);

test('the same JavaScript number spelled another way: no change in meaning and no example', () => {
  for (const [a, b, path] of [['1', '1.00'], ['7', '7.00'], ['-1', '-1.00'], ['7', '7.0', 'price.ts'], ['1.5', '1.50'], ['1000', '1e3'], ['1', '1e0']]) {
    const r = review(a, b, path);
    assert.deepEqual([r.summary.meaning, r.summary.risk], [0, 0], `${a} -> ${b}: ${r.items.map((x) => x.says).join(' | ')}`);
    assert.ok(!r.items.some((x) => x.evidence?.counterexample), `${a} -> ${b}: an example was invented`);
  }
});

test('a real change next to those is still said: text, another number, -0, yes/no, case, spaces, names, Python', () => {
  for (const [a, b, path] of [['1', '1.01'], ['0', '-0'], ['"1"', '1'], ['"false"', 'false'], ['"00"', '"0"'], ['"OK"', '"Ok"'], ['"a b"', '"a  b"'], ['"1"', '"1.00"'], ['"priority_delivery"', '"priorityDelivery"'], ['1', '1.00', 'price.py']]) {
    const r = review(a, b, path);
    assert.ok(r.summary.meaning + r.summary.risk > 0, `${a} -> ${b} (${path ?? 'price.js'}) was not said`);
  }
});

test('a spelling change made together with a moved limit: the limit is said, the spelling is not', () => {
  const r = review('7', '7.00', 'price.js', 10, 12);
  assert.equal(r.summary.meaning, 1, r.items.map((x) => x.says).join(' | '));
  assert.match(r.items[0].says, /limit between 0 and 7 moved from 10 to 12/);
  assert.doesNotMatch(r.items.map((x) => x.says).join(' '), /7\.00/);
});

test('jsNumber gives the number JavaScript prints, and leaves anything else as written', () => {
  const cases = { '1.00': '1', '-1.00': '-1', '7.0': '7', '1.50': '1.5', '1e3': '1000', '2.50e1': '25', '.5': '0.5', '1_000.50': '1000.5', '100': '100', '1e21': '1e21', '0x10': '0x10', '10n': '10n', '"1.00"': '"1.00"', 'x.0': 'x.0' };
  for (const [text, want] of Object.entries(cases)) assert.equal(jsNumber(text), want, text);
});
