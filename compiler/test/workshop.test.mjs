import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SUPPLY_PLANNER, reserveOf, changeReserve, workshopJob, reviewWorkshop, reviewMarkdown, restoreWorkshop } from '../src/workshop.mjs';
import { compileCore, screenApp, screenOutline } from '../src/program.mjs';
import { createWorkshopExecutor } from '../src/workshop-worker.mjs';
const press = label => ({ kind: 'press', label, nth: 1 });
const type = (label, value) => ({ kind: 'type', label, value, nth: 1 });

test('the downloadable CLI app and shared starter are identical and executable', () => {
  assert.equal(SUPPLY_PLANNER, readFileSync(new URL('../../examples/apps/supply-planner/main.thunder', import.meta.url), 'utf8'));
  const r = compileCore(SUPPLY_PLANNER, { file: 'supply-planner.thunder' }); assert.equal(r.ok, true);
  const a = screenApp({ entry: r }); assert.match(screenOutline(a.render()), /Gloves: 20/);
  assert.match(screenOutline(a.press('Add supply').tree), /Aprons: 5/);
});

test('read, change, run, trace and review agree on the actual rule', () => {
  const changed = changeReserve(SUPPLY_PLANNER, 20);
  assert.equal(reserveOf(changed), 20);
  const run = workshopJob({ source: changed, values: ['20', '30'] });
  assert.equal(run.call.value, '30');
  assert.match(screenOutline(run.tree), /Suggested order: 30 units/);
  const give = run.trace.steps.find(s => s.says === 'gives 30');
  assert.equal(changed.split('\n')[give.line - 1].trim(), give.code);
  assert.ok(run.trace.steps.some(s => s.says === 'Followed the branch to line 12'));
  const review = reviewWorkshop(SUPPLY_PLANNER, changed);
  assert.equal(review.cases.find(c => c.label === 'Below minimum').after.value, '30');
  assert.equal(review.cases.find(c => c.label === 'Exactly at minimum').changed, false);
  assert.equal(review.afterTests.failed, 0);
  assert.match(reviewMarkdown(review), /Not checked/);
  assert.match(reviewMarkdown(review), /No PR was submitted/);
});

test('boundary inputs, explicit errors, and changed tests remain visible', () => {
  const review = reviewWorkshop(SUPPLY_PLANNER, SUPPLY_PLANNER);
  assert.equal(review.cases.filter(c => c.changed).length, 0);
  assert.equal(review.cases.find(c => c.label === 'One below minimum').after.value, '11');
  assert.equal(review.cases.find(c => c.label === 'Negative stock').after.ok, false);
  assert.equal(reviewWorkshop(SUPPLY_PLANNER, 'Not a program').ok, false);
  const broken = SUPPLY_PLANNER.replace('Give 0', 'Give 1');
  assert.equal(reviewWorkshop(SUPPLY_PLANNER, broken).afterTests.failed, 1);
  assert.throws(() => changeReserve(SUPPLY_PLANNER, -1));
  assert.throws(() => changeReserve(SUPPLY_PLANNER, 1.1));
});

test('saved sessions replay app data and can undo without a second business-logic implementation', () => {
  const actions = [type('Supply name', 'Gauze'), type('In stock', '2'), press('Add supply')];
  const draft = restoreWorkshop(JSON.stringify({ version: 1, source: SUPPLY_PLANNER, before: SUPPLY_PLANNER, actions }));
  assert.ok(draft);
  const run = workshopJob(draft); assert.match(screenOutline(run.tree), /Gauze: 2/);
  const edited = workshopJob({ ...draft, source: changeReserve(draft.source, 20) });
  assert.match(screenOutline(edited.tree), /Suggested order: 28 units/);
  const undone = workshopJob({ ...draft, actions: actions.slice(0, -1) }); assert.doesNotMatch(screenOutline(undone.tree), /Gauze: 2/);
  assert.equal(restoreWorkshop('{broken'), null);
  assert.equal(restoreWorkshop(JSON.stringify({ ...draft, actions: [{ kind: 'shell', label: 'oops', nth: 1 }] })), null);
});

test('a rejected interaction is reported and later valid input can recover', () => {
  const r = workshopJob({ source: SUPPLY_PLANNER, actions: [type('In stock', '-1'), press('Add supply'), type('In stock', '5'), press('Add supply')] });
  assert.equal(r.failures.length, 1);
  assert.match(screenOutline(r.tree), /Aprons: 5/);
});

test('worker failures and non-terminating programs are stopped without hanging the host', async () => {
  let stopped = 0;
  const execute = createWorkshopExecutor(() => ({ terminate() { stopped++; }, postMessage() {} }), 10);
  await assert.rejects(execute({ source: 'Repeat forever:' }), /Stopped/);
  assert.equal(stopped, 1);
});

test('comments and line movement cannot manufacture a behavioral change', () => {
  const review = reviewWorkshop(SUPPLY_PLANNER, '# a note\n' + SUPPLY_PLANNER);
  assert.equal(review.cases.filter(c => c.changed).length, 0);
});
test('typing into an app box is one interaction; partial numbers are not recorded', async () => {
  const { recordAction, compactActions } = await import('../src/workshop.mjs');
  const T = value => ({ kind: 'type', label: 'In stock', nth: 1, value });
  let actions = [];
  for (const v of ['', '-', '1', '12']) actions = recordAction(actions, T(v), { numeric: true });
  assert.deepEqual(actions, [T('12')]);
  actions = recordAction(actions, { kind: 'press', label: 'Add supply', nth: 1 });
  actions = recordAction(actions, T('7'), { numeric: true });
  assert.equal(actions.length, 3);
  const r = workshopJob({ source: SUPPLY_PLANNER, actions });
  assert.equal(r.ok, true); assert.deepEqual(r.failures, []);
  // A session saved before this change: its keystrokes become the last value typed.
  const old = ['', '1', '-', '-3', '3'].map(T);
  assert.deepEqual(compactActions(old), [T('3')]);
  const restored = restoreWorkshop(JSON.stringify({ version: 1, source: SUPPLY_PLANNER, before: SUPPLY_PLANNER, actions: old }));
  assert.deepEqual(restored.actions, [T('3')]);
  assert.deepEqual(workshopJob({ source: SUPPLY_PLANNER, actions: restored.actions }).failures, []);
});
test('a review needs a comparison version', () => {
  assert.equal(workshopJob({ op: 'review', source: SUPPLY_PLANNER }).ok, false);
  assert.equal(workshopJob({ op: 'review', source: SUPPLY_PLANNER, before: 5 }).ok, false);
  assert.match(workshopJob({ op: 'review', source: SUPPLY_PLANNER, before: 'x'.repeat(100001) }).error, /100,000/);
  assert.equal(workshopJob({ op: 'review', source: SUPPLY_PLANNER, before: SUPPLY_PLANNER }).ok, true);
});
