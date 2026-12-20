// The shared workshop component (the page thunderlang.dev/playground and OpenThunder draw), rendered in memory
// with the real engine behind it. In memory means: no browser, no layout, no real focus. What it does check is
// the data flow from a box to the saved rows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { workshopJob } from '../src/workshop.mjs';

// React lives at the repository root, not beside the compiler: where it is missing (the npm publish job), skip.
let createElement, AppWorkshop, act, create;
try {
  ({ createElement } = await import('react'));
  ({ AppWorkshop } = await import('../src/react/workshop.mjs'));
  ({ act, create } = createRequire(import.meta.url)('react-test-renderer'));
} catch { createElement = null; }
const skip = createElement ? false : 'react and react-test-renderer are not installed here (run npm ci at the repository root)';
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// A worker stand-in that answers after `delay` ms and can be cancelled, as the real executor can.
const executor = (delay = 0) => job => {
  let timer;
  const run = new Promise((resolve, reject) => { timer = setTimeout(() => { try { resolve(workshopJob(job)); } catch (err) { reject(err); } }, delay); });
  run.cancel = () => clearTimeout(timer);
  return run;
};
const pause = ms => act(() => new Promise(r => setTimeout(r, ms)));
async function open(delay = 0) {
  let app;
  await act(async () => { app = create(createElement(AppWorkshop, { execute: executor(delay), storageKey: 'test' })); });
  await pause(260 + delay);
  const box = label => app.root.findAll(n => n.type === 'label' && n.props.className === 'tws-field' && n.children[0] === label)[0].findByType('input');
  const button = label => app.root.findAll(n => n.type === 'button' && n.children[0] === label)[0];
  const rows = () => app.root.findAll(n => n.type === 'li' && n.parent.props.className === 'tws-supplies').map(li => li.findAllByType('p')[0].children.join(''));
  const typeInto = (label, text) => act(async () => { box(label).props.onChange({ target: { value: text } }); });
  const blur = label => act(async () => { box(label).props.onBlur(); });
  const enter = label => act(async () => { box(label).props.onKeyDown({ key: 'Enter', preventDefault() {} }); });
  const press = label => act(async () => { button(label).props.onClick(); });
  const alerts = () => app.root.findAll(n => n.props?.role === 'alert' && typeof n.type === 'string').map(n => n.children.join(''));
  return { app, box, button, rows, typeInto, blur, enter, press, alerts, settle: () => pause(260 + delay), close: () => act(async () => app.unmount()) };
}

test('7.5 in a whole-number box: the box keeps 7.5, says why at the box, and Add saves nothing', { skip }, async () => {
  const w = await open();
  assert.equal(w.rows().length, 2);
  await w.typeInto('In stock', '7.5');
  await w.blur('In stock');
  await w.press('Add supply'); // at once, before the engine has answered
  await w.settle();
  assert.equal(w.rows().length, 2, 'no row was added');
  assert.equal(w.box('In stock').props.value, '7.5');
  assert.equal(w.box('In stock').props['aria-invalid'], true);
  const note = w.app.root.findAll(n => n.props?.id === w.box('In stock').props['aria-describedby'])[0];
  assert.match(note.children.join(''), /7\.5 is not a whole number\. Nothing is saved until you correct it\./);
  assert.equal(note.props.role, 'alert');
  // Pressing again, now that the answer is back, still saves nothing.
  await w.press('Add supply'); await w.settle();
  assert.equal(w.rows().length, 2);
  // Correct it: one press, one row, with 7.
  await w.typeInto('In stock', '7'); await w.blur('In stock'); await w.settle();
  assert.equal(w.box('In stock').props['aria-invalid'], undefined);
  await w.press('Add supply'); await w.settle();
  assert.deepEqual(w.rows().filter(r => /Aprons/.test(r)), ['Aprons: 7 in stock; minimum 10']);
  assert.equal(w.rows().length, 3);
  await w.close();
});

test('Enter sends the entry like leaving the box does; a slow engine answer cannot let a press through', { skip }, async () => {
  const w = await open(150);
  await w.typeInto('In stock', 'seven');
  await w.enter('In stock');
  await w.press('Add supply'); await w.press('Add supply'); // two quick presses while the answer is on its way
  await w.settle();
  assert.equal(w.rows().length, 2);
  assert.equal(w.box('In stock').props.value, 'seven');
  assert.ok(w.alerts().some(t => /not a number/.test(t)));
  await w.typeInto('In stock', '7'); await w.enter('In stock');
  await w.press('Add supply'); await w.press('Add supply'); // quick presses on a good entry: pressed once
  await w.settle(); await w.settle();
  assert.deepEqual(w.rows().filter(r => /Aprons/.test(r)), ['Aprons: 7 in stock; minimum 10']);
  await w.close();
});

test('an emptied number box is refused too, and a text box takes any text', { skip }, async () => {
  const w = await open();
  await w.typeInto('In stock', ''); await w.blur('In stock'); await w.settle();
  assert.equal(w.box('In stock').props.value, '');
  assert.ok(w.alerts().some(t => /empty/.test(t)));
  await w.press('Add supply'); await w.settle();
  assert.equal(w.rows().length, 2);
  await w.typeInto('In stock', '12'); await w.blur('In stock');
  await w.typeInto('Supply name', '7.5 mm tape'); await w.blur('Supply name'); await w.settle();
  await w.press('Add supply'); await w.settle();
  assert.deepEqual(w.rows().at(-1), '7.5 mm tape: 12 in stock; minimum 10');
  await w.close();
});
