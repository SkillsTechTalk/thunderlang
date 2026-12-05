// Readings in the terminal (src/term-reading.mjs): color only, never a changed word.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { paintReading, paintSentences, paintItemHead, quiet } from '../src/term-reading.mjs';
import { paintThunder, plain } from '../src/term.mjs';
import { thunderModel } from '../src/model.mjs';
import { readLevel, renderLevel } from '../src/read-level.mjs';

const SRC = readFileSync(new URL('./fixtures/write-steps/refunds.py', import.meta.url), 'utf8');

test('coloring a reading never changes its words, and off means exactly the same text', () => {
  const model = thunderModel([{ path: 'refunds.py', source: SRC }], { name: 'refunds.py' });
  const focus = model.members.find((m) => m.kind === 'rule' || m.label === 'Shipping tier');
  for (const level of ['text', 'flow', 'details', 'big-picture']) {
    const text = renderLevel(readLevel(model, level, focus.id), { file: 'refunds.py' });
    assert.equal(plain(paintReading(text, true)), text, level);
    assert.equal(paintReading(text, false), text);
    assert.notEqual(paintReading(text, true), text, `${level} has color`);
  }
});

test('a rule written out in a sentence is colored clause by clause', () => {
  const s = 'If country is not "US", the answer is International. Otherwise, if total is at least 100, the answer is Free. Otherwise, the answer is Standard.';
  const c = paintSentences(s, true);
  assert.equal(plain(c), s);
  for (const t of ['\x1b[1;36mInternational\x1b[0m', '\x1b[95mis at least\x1b[0m', '\x1b[93m100\x1b[0m', '\x1b[33mtotal\x1b[0m', '\x1b[1;36mStandard\x1b[0m']) assert.ok(c.includes(t), t);
  assert.equal(paintSentences(s, false), s);
});

test('the rule source, its heading, and what was not read', () => {
  const src = 'decision RefundPolicy\n  inputs\n    amount\n  rule approve\n    when amount >= 0 and amount <= 100\n    return Approve\n  default\n    return Review';
  assert.equal(plain(paintThunder(src, true)), src);
  assert.ok(paintThunder(src, true).includes('\x1b[1;35mreturn\x1b[0m'));
  assert.equal(plain(paintItemHead('decision', 'tier', '  (line 3)', true)), '[decision] tier  (line 3)');
  assert.equal(paintItemHead('decision', 'tier', '  (line 3)', false), '[decision] tier  (line 3)');
  assert.equal(quiet('not read', false), 'not read');
  const human = 'Decision: Refund policy\nInputs: amount, on time\n1. If amount is at least 0 and amount is at most 100, choose Approve.\nOtherwise choose Review.\n\nPassing examples check those contract inputs only.';
  assert.equal(plain(paintReading(human, true)), human);
  assert.ok(!paintReading(human, true).includes('\x1b[31m') && !paintReading(human, true).includes('\x1b[32m'), 'no pass or fail colors in a reading');
});

test('thunder try: marks keep green and red, the condition and the answer are colored, the words never change', () => {
  const t = 'Answer: Big\nWhy:\n  ✓ days is more than 7  (it is 9)\n  ✗ member is true';
  const c = paintReading(t, true);
  assert.equal(plain(c), t);
  for (const x of ['\x1b[1;36mBig\x1b[0m', '\x1b[32m✓\x1b[0m', '\x1b[31m✗\x1b[0m', '\x1b[95mis more than\x1b[0m']) assert.ok(c.includes(x), x);
});
