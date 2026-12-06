// Experiences and patterns in Thunder's sentences, and kinds you can't count written without an article.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseIntent } from '../src/parse.mjs';
import { fileKind } from '../src/core/kind.mjs';
import { getCompletions } from '../src/intellisense.mjs';
import { tokenizeLine } from '../src/thunder-tokens.mjs';
import { upgradeMission, isSentenceMission } from '../src/mission-sentences.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const model = (src) => JSON.parse(JSON.stringify(parseIntent(src), (k, v) => (k === 'line' || k === 'sourceSpan' ? undefined : v)));
const OLDER = fs.readFileSync(path.join(HERE, 'fixtures', 'older-missions', 'UploadStudyMaterial.thunder'), 'utf8');
const NOW = fs.readFileSync(path.join(ROOT, 'examples', 'UploadStudyMaterial.thunder'), 'utf8');

test('an older experience file upgrades to Experience: and Pattern:, with the same meaning and no profile line', () => {
  const up = upgradeMission(OLDER);
  assert.ok(up.changed);
  assert.deepEqual(up.kept, []);
  assert.match(up.source, /^Experience: Upload study material$/m);
  assert.match(up.source, /^Pattern: Recoverable upload$/m);
  assert.ok(!/^\s*[Uu]se experience/m.test(up.source), 'the profile is worked out, not written');
  assert.deepEqual(model(up.source), model(OLDER));
  assert.equal(up.source, NOW, 'the example is the upgraded file');
});

test('a sentence experience reads the same journey, states, screens and accessibility', () => {
  const ast = parseIntent(NOW);
  assert.deepEqual(ast.profiles, ['experience']);
  const [e] = ast.experiences;
  assert.equal(e.name, 'UploadStudyMaterial');
  assert.equal(e.actor, 'Learner');
  assert.equal(e.journeys[0].steps[0], 'start at MaterialUpload');
  assert.deepEqual(e.states.map((s) => s.name), ['Empty', 'UploadFailure', 'ProcessingFailure']);
  assert.deepEqual(e.responsive, ['Mobile', 'Tablet', 'Desktop']);
  assert.equal(e.accessible.target, 'WCAG_2_2_AA');
  assert.deepEqual(e.follows, ['RecoverableUpload']);
  assert.equal(ast.patterns[0].name, 'RecoverableUpload');
  assert.ok(isSentenceMission(NOW));
  assert.equal(fileKind(NOW).kind, 'mission');
  assert.match(fileKind('Experience: Checkout flow\n  Actor Shopper\n').reason, /Experience: …/);
});

test('Experience: inside a mission names the same experience as the older line', () => {
  const older = 'Mission: Storefront\n\nExperience CheckoutFlow:\n  Goal "pay"\n  State Paying\n';
  const now = 'Mission: Storefront\n\nExperience: Checkout flow\n  Goal "pay"\n  State Paying\n';
  assert.deepEqual(model(now), model(older));
});

test('kinds you can\'t count take no article; things you can count keep a or an', () => {
  const up = upgradeMission('mission Pay\ninput\n  total: Money\n  memo: Text\n  count: Int\n  paid: Boolean\n  rate: Number\n  due: Date\n  order: Order\n  money: Money\n');
  for (const words of ['total as money', 'memo as text', 'count as a whole number', 'paid as yes/no', 'rate as a number', 'due as a date', 'an Order', 'money as money']) {
    assert.ok(up.source.includes(words), `${words} in:\n${up.source}`);
  }
  assert.ok(!/as an? (Money|Text)\b/.test(up.source));
  assert.deepEqual(model(up.source), model('mission Pay\ninput\n  total: Money\n  memo: Text\n  count: Int\n  paid: Boolean\n  rate: Number\n  due: Date\n  order: Order\n  money: Money\n'));
});

test('both forms of a kind still read the same', () => {
  const a = model('Mission: Pay\nReceive total as money and memo as text and due as a date\n');
  const b = model('Mission: Pay\nReceive total as a Money and memo as a Text and due as a Date\n');
  assert.deepEqual(a, b);
  assert.deepEqual(a.inputs.map((i) => i.type), ['Money', 'Text', 'Date']);
  const ev = parseIntent('Event: Invoice created\n  Payload: total as money\n');
  assert.equal(ev.events[0].payload[0].type, 'Money');
});

test('the editor offers the words under Experience:, and colors the header', () => {
  const labels = getCompletions('Experience: Upload study material\n  ', { line: 2, character: 2 }).items.map((i) => i.label);
  for (const w of ['Actor', 'Journey', 'State', 'Responsive:', 'Accessible:', 'Follows']) assert.ok(labels.includes(w), w);
  assert.ok(getCompletions('Mission: X\n', { line: 2, character: 0 }).items.some((i) => i.label === 'Experience:'));
  assert.equal(tokenizeLine('Experience: Upload study material')[0].cls, 'tok-key');
  assert.equal(tokenizeLine('Pattern: Recoverable upload')[0].cls, 'tok-key');
});
