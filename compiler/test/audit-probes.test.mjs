// The design review's probes, as assertions: each translated program gives JavaScript's own answer, a review of a
// number spelled another way finds no change, and a condition a translation depends on is written in its Core.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeToCore } from '../src/core/from-code.mjs';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';
import { thunderReview } from '../src/review.mjs';
import { sameAnswers } from '../src/review-same.mjs';
import { reviewClaims } from '../src/review-claims.mjs';

const sample = '😀🚀Z';
for (const [id, s, body, want] of [
  ['U1', sample, 's.includes("Z", 4) ? "present" : "absent"', sample.includes('Z', 4) ? 'present' : 'absent'],
  ['U2', sample, 's.indexOf("Z")', String(sample.indexOf('Z'))],
  ['N1', '9007199254740995', 'parseInt(s,10) === 9007199254740996 ? "same" : "other"', parseInt('9007199254740995', 10) === 9007199254740996 ? 'same' : 'other'],
]) test(`${id}: ${body} for ${s} gives JavaScript's answer, ${want}`, () => {
  const r = codeToCore(`function lookup(s: string) { return ${body}; }\nconsole.log(lookup(${JSON.stringify(s)}));\n`, 'typescript');
  const c = compileCore(r.core, { file: 'main.thunder' });
  assert.ok(c.ok, r.core);
  assert.equal(runInProcess({ entry: c, steps: 200000, cwd: '.' }).stdout.trim(), want);
  const f = r.functions[0];
  assert.deepEqual([f.name, f.exact], ['lookup', true]);
  if (f.conditional) assert.match(r.core, /^To lookup with [^\n]*\n {2}# assumes: /m, r.core);
});

const fee = (n) => [{ path: 'fee.js', source: `function fee(count) {\n  if (count > 20) return ${n};\n  return 0;\n}\n` }];
test('V1: 7 and 7.00 are one JavaScript number (no change, no example); 7 and "7" are not', () => {
  const same = thunderReview(fee('7'), fee('7.00'), { same: sameAnswers, claims: reviewClaims });
  assert.equal(same.summary.meaning, 0);
  assert.equal(same.items.find((i) => i.evidence?.counterexample), undefined);
  const text = thunderReview(fee('7'), fee('"7"'), { same: sameAnswers, claims: reviewClaims });
  assert.equal(text.summary.meaning, 1);
  assert.match(text.items[0].says, /now gives the text "7" \(was the number 7\)/);
});

test('A1: endsWith with a length is exact; isdigit says what it assumes in the Core', () => {
  const ts = codeToCore('function ends(label: string) { return label.endsWith("X",3); }\n', 'typescript');
  assert.deepEqual(ts.functions.map((f) => [f.name, f.exact, f.conditional]), [['ends', true, false]]);
  const py = codeToCore('def valid(label):\n    return label.isdigit()\n', 'python');
  assert.match(py.core, /^To valid with label:\n {2}# assumes: the digits are 0 to 9\n/m);
});
