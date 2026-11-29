// What OpenThunder asked ThunderLang to provide (so OT can delete its stopgaps): labels, plumbing inputs, a note apart
// from says, completeness with reasons, fail error/message fields, Fastify route() handlers, color tokens for
// Thunder Text, and browser-safe /core exports for the card and editor help.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCode } from '../src/read.mjs';
import { thunderTokens } from '../src/visual.mjs';
import * as core from '../src/core.mjs';

const PY = 'def save_order(order, db):\n    if not order.items:\n        raise EmptyOrder("Add at least one pizza")\n    db.add(order)\n    return order\n\n\ndef odd(x):\n    return (x * 17 + 3) % 5\n';
const items = () => readCode(PY, { language: 'python' }).items;
const byName = (n) => items().find((i) => i.name === n);

test('items carry a display label, a headline, and a note apart from says', () => {
  const it = byName('save_order');
  assert.equal(it.label, 'Save order');
  assert.equal(it.headline, 'Save order takes order, db.');
  assert.equal(it.note, undefined, 'it has a check first, so there is something to show');
  assert.equal(byName('odd').note, 'Its body does more than choose between fixed answers, so no rules are shown.');
});

test('framework plumbing inputs are marked', () => {
  assert.deepEqual(byName('save_order').inputs, [{ name: 'order', type: null }, { name: 'db', type: null, plumbing: true }]);
});

test('completeness says how much is explained, and why not', () => {
  assert.deepEqual(byName('save_order').completeness, { level: 'explained', reasons: [] });
  const odd = byName('odd').completeness;
  assert.equal(odd.level, 'partly explained');
  assert.match(odd.reasons[0], /only restate the code/);
});

test('a Stop step carries its error and message as fields', () => {
  const fail = byName('save_order').steps[0].children[0];
  assert.deepEqual([fail.error, fail.message], ['EmptyOrder', 'Add at least one pizza']);
});

test('Fastify route({ method, url, handler }) is read as an action', () => {
  const r = readCode('fastify.route({\n  method: "POST",\n  url: "/orders",\n  handler: async (request, reply) => {\n    return reply.send(1);\n  },\n});\n', { language: 'typescript' });
  assert.deepEqual(r.items.find((i) => i.kind === 'function').route, { method: 'POST', path: '/orders' });
});

test('thunderTokens tags every word with a color role and joins back to the line', () => {
  for (const line of ['  - Ask: Is days late more than 0?  (line 35)', '      - Stop: NotBorrowed: "This student does not have this book"', '    Yes:', '  - Answer: Small fee', '  You give it: student, book']) {
    const t = thunderTokens(line);
    assert.equal(t.map((x) => x.text).join(''), line);
  }
  const ask = thunderTokens('  - Ask: Is days late more than 0?');
  assert.ok(ask.some((x) => x.role === 'comparison' && x.text === 'more than'));
  assert.ok(ask.some((x) => x.role === 'amount' && x.text === '0'));
  assert.ok(thunderTokens('    Yes:').some((x) => x.role === 'structure' && x.text === 'Yes:'));
  assert.ok(thunderTokens('  - Stop: X: "why"').some((x) => x.role === 'failure'));
});

test('thunderTokens colors a whole rule like an IDE: title, question, outcomes, facts, comparisons, amounts, examples', () => {
  const roles = (line) => { const t = thunderTokens(line); assert.equal(t.map((x) => x.text).join(''), line); return t.filter((x) => x.role).map((x) => `${x.role}=${x.text}`); };
  assert.deepEqual(roles('Refund policy'), ['question=Refund policy']);
  assert.deepEqual(roles('Shipping tier: a rule'), ['question=Shipping tier', 'structure=: a rule']);
  assert.deepEqual(roles('When do we approve a refund?'), ['question=When do we approve a refund?']);
  assert.deepEqual(roles('Approve when all of these are true:'), ['outcome=Approve', 'structure=when', 'structure=all of these are true:']);
  assert.deepEqual(roles('  it is on time'), ['structure=it is', 'fact=on time']);
  assert.deepEqual(roles('  the amount is at most 100'), ['fact=the amount', 'comparison=is at most', 'amount=100']);
  assert.deepEqual(roles('Otherwise, Review.'), ['structure=Otherwise,', 'outcome=Review']);
  assert.deepEqual(roles('  - Free when total is at least $1,000 and user is not nothing'), ['structure=- ', 'outcome=Free', 'structure=when', 'fact=total', 'comparison=is at least', 'amount=$1,000', 'structure=and', 'fact=user', 'comparison=is not', 'amount=nothing']);
  assert.deepEqual(roles('  - If order is None'), ['structure=- ', 'question=If', 'fact=order', 'comparison=is', 'amount=None']);
  assert.deepEqual(roles('  - Sets total to the price times 2'), ['structure=- ', 'structure=Sets', 'fact=total', 'structure=to', 'fact=the price times ', 'amount=2']);
  assert.deepEqual(roles('  - For each item in orders'), ['structure=- ', 'structure=For each', 'fact=item', 'structure=in', 'fact=orders']);
  assert.deepEqual(roles('When someone calls POST /refunds'), ['structure=When someone calls', 'fact=POST /refunds']);
  assert.deepEqual(roles('  - Works out decision from refund decision'), ['structure=- ', 'structure=Works out', 'fact=decision', 'structure=from', 'outcome=refund decision']);
  assert.deepEqual(roles('    - Adds item price to total'), ['structure=- ', 'structure=Adds', 'fact=item price', 'structure=to', 'fact=total']);
  assert.deepEqual(roles('  - Subtracts 5 from total'), ['structure=- ', 'structure=Subtracts', 'amount=5', 'structure=from', 'fact=total']);
  assert.deepEqual(roles('  - Saves order'), ['structure=- ', 'structure=Saves', 'outcome=order']);
  assert.deepEqual(roles('    If ShelfFull goes wrong:'), ['question=If', 'failure=ShelfFull', 'structure=goes wrong']);
  assert.deepEqual(roles('Thing Library'), ['structure=Thing', 'question=Library']);
  assert.deepEqual(roles('    max books: a number, 3 at first'), ['fact=max books', 'amount=3']);
  assert.deepEqual(roles('  One of: on shelf, borrowed'), ['structure=One of:', 'outcome=on shelf', 'outcome=borrowed']);
  assert.deepEqual(roles('  You get back: payment; or it stops with EmptyOrder or TooFar'), ['structure=You get back:', 'outcome=payment', 'structure=or it stops with', 'failure=EmptyOrder', 'failure=TooFar']);
  assert.deepEqual(roles('  TooFar when the distance km is over 15.'), ['outcome=TooFar', 'structure=when', 'fact=the distance km', 'comparison=is over', 'amount=15']);
  assert.deepEqual(roles('  Review otherwise'), ['outcome=Review', 'structure=otherwise']);
  assert.deepEqual(roles('  - Calls audit'), ['structure=- ', 'structure=Calls', 'outcome=audit']);
  assert.deepEqual(roles('  Takes order, days since'), ['structure=Takes', 'fact=order', 'fact=days since']);
  assert.deepEqual(roles('  whether it is on time or late'), ['structure=whether it is', 'fact=on time', 'structure=or', 'fact=late']);
  assert.deepEqual(roles('  the amount, in dollars'), ['fact=the amount', 'structure=in dollars']);
  assert.deepEqual(roles('  $100, on time   gives Approve   (at the limit)'), ['amount=$100', 'fact=on time', 'structure=gives', 'outcome=Approve', 'name=   (at the limit)']);
  // A plain sentence stays plain, and green and red are never used: they mean only passed and failed.
  assert.deepEqual(roles('Nothing here decides anything.'), []);
  for (const l of ['Refund policy', '  - Stop: X: "why"', '  it is on time']) assert.ok(!thunderTokens(l).some((x) => x.role === 'pass' || x.role === 'fail'));
});

test('/core exports what OpenThunder imported from internal files', () => {
  for (const k of ['plainFromReading', 'getCompletions', 'getHover', 'autocorrectSource', 'getCodeActions', 'SEMANTIC_TYPES', 'thunderTokens', 'completenessOf', 'displayLabel', 'thunderModel', 'sameMeaning', 'thunderizeFiles', 'READ_SKIP_DIRS']) assert.ok(k in core, k);
});
