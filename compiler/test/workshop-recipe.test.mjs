import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SUPPLY_PLANNER, workshopJob, changeReserve } from '../src/workshop.mjs';
import { recipeOf, setRecipeNotes, addRecipeExample, useRecipeTemplate } from '../src/workshop-recipe.mjs';
import { tokenizeLine, highlightToHtml } from '../src/thunder-tokens.mjs';

test('the reading recipe comes from current declarations, intent notes and tests', () => {
  const r = recipeOf(SUPPLY_PLANNER);
  assert.equal(r.inputs[0].kind, 'whole number');
  assert.equal(r.purpose, 'Suggest units when stock is below its minimum.');
  assert.equal(r.examples.length, 3);
  assert.match(r.data, /Stock is whole number/);
  assert.equal(SUPPLY_PLANNER.split('\n')[r.line - 1], r.rule.split('\n')[0]);
  assert.equal(recipeOf(SUPPLY_PLANNER.replace(/^# Purpose:.*\n/m, '')).purpose, '');
  assert.equal(recipeOf('Not a program'), null);
  assert.equal(recipeOf(SUPPLY_PLANNER.replace('Receive stock as whole number', 'Receive stock as number')).template, null);
});

test('the person defines the expectation; a wrong answer fails until the implementation changes', () => {
  const source = addRecipeExample(SUPPLY_PLANNER, '20', '30', '30');
  let r = workshopJob({ op: 'test', source });
  assert.equal(r.ok, true);
  assert.equal(r.tests.failed, 1);
  assert.match(r.tests.tests.at(-1).why, /30/);
  r = workshopJob({ op: 'test', source: changeReserve(source, 20) });
  assert.equal(r.tests.failed, 0);
  assert.equal(r.tests.passed, 4);
  assert.throws(() => addRecipeExample(source, '20', '30', '30'), /already/);
  assert.throws(() => addRecipeExample(source, '', '30', '30'), /whole/);
  assert.throws(() => addRecipeExample(source, '20\nSay 1', '30', '30'), /whole/);
});

test('purpose edits preserve behavior; a template preserves the rest of the app and fails visibly', () => {
  const changed = setRecipeNotes(SUPPLY_PLANNER, 'Plan an order.', 'Units.');
  assert.equal(recipeOf(changed).purpose, 'Plan an order.');
  assert.equal(workshopJob({ op: 'test', source: changed }).tests.passed, 3);
  assert.throws(() => setRecipeNotes(changed, 'One\nTwo', 'Units.'), /one short line/);
  const template = useRecipeTemplate(changed);
  assert.equal(template.slice(template.indexOf('A Supply has:')), changed.slice(changed.indexOf('A Supply has:')));
  assert.equal(workshopJob({ op: 'test', source: template }).tests.failed, 3);
  assert.match(workshopJob({ source: template }).tree.text, /Complete this rule/);
});

test('IDE colors preserve every character and escape markup', () => {
  for (const line of SUPPLY_PLANNER.split('\n')) assert.equal(tokenizeLine(line).map(t => t.text).join(''), line);
  assert.equal(tokenizeLine('Show "Hello"')[0].cls, 'tok-key');
  assert.equal(tokenizeLine('Receive stock as whole number').find(t => t.text === 'whole').cls, 'tok-type');
  assert.equal(tokenizeLine('# Keep reserve at 10')[0].cls, 'tok-comment');
  assert.doesNotMatch(highlightToHtml('Say "<img src=x onerror=alert(1)>"'), /<img/);
});
