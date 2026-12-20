// The same bounded, browser-safe workflow in ThunderLang and OpenThunder. Hosts execute it in a Web Worker.
import { compileCore, parseCore } from './core/index.mjs';
import { screenApp } from './core/engine-core.mjs';
import { problemsOf, tryCall, definitionsOnly, stepsOf, testProgram } from './playground.mjs';
import { SUPPLY_PLANNER } from './supply-planner.mjs';
export { SUPPLY_PLANNER };
export const WORKSHOP_FILE = 'supply-planner.thunder';
export const WORKSHOP_LIMITS = 'Checked examples run on the Thunder engine. They do not prove every possible input. External services, deployment, and React equivalence were not checked.';
export const WORKSHOP_CASES = [
  { label: 'Empty stock', values: ['0', '30'] },
  { label: 'Below minimum', values: ['20', '30'] },
  { label: 'One below minimum', values: ['29', '30'] },
  { label: 'Exactly at minimum', values: ['30', '30'] },
  { label: 'Above minimum', values: ['31', '30'] },
  { label: 'Nothing required', values: ['0', '0'] },
  { label: 'Negative stock', values: ['-1', '30'] },
];
export function reserveOf(source) {
  const keeps = (parseCore(source, { file: WORKSHOP_FILE }).body ?? []).filter(s => s.k === 'keep' && s.text === 'reserve');
  // Only offer the control for the recognizable literal declaration; arbitrary expressions stay editable as text.
  const matches = [...source.matchAll(/^Keep reserve at (\d+)[ \t]*$/gm)];
  return matches.length === 1 && keeps.length === 1 ? Number(matches[0][1]) : null;
}
export function changeReserve(source, value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 10000) throw new Error('Choose a whole number from 0 to 10,000.');
  if (reserveOf(source) === null) throw new Error('The reserve rule has changed. Edit it in the program below.');
  return source.replace(/^Keep reserve at \d+[ \t]*$/m, `Keep reserve at ${value}`);
}
export function callTrace(source, values) {
  const call = tryCall(source, 'suggested order', values);
  if (!call.ok) return { call, trace: null };
  const driver = `${definitionsOnly(source, { preserveLines: true })}\n\nsay suggested order with (${values[0]}) and (${values[1]})\n`;
  return { call, trace: stepsOf(driver) };
}
// A box that could not hold what was typed keeps its last value in the engine. Replay remembers the entry, so a
// press cannot save that older value as if it were the entry: no button is pressed until the box is corrected.
const boxKey = a => `${a.label}\u0000${a.nth ?? 1}`;
const eachNode = (n, visit) => { visit(n); for (const c of n.children ?? []) eachNode(c, visit); for (const item of n.items ?? []) for (const c of item) eachNode(c, visit); };
function runApp(source, actions = []) {
  const app = screenApp({ entry: compileCore(source, { file: WORKSHOP_FILE }) });
  const failures = [], held = new Map();
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i];
    try {
      if (a.kind === 'type') {
        const { problem } = app.type(a.label, a.value, a.nth ?? 1);
        if (problem === null) held.delete(boxKey(a)); else held.set(boxKey(a), { label: a.label, text: String(a.value), message: problem });
      } else if (a.kind === 'press') {
        if (held.size) {
          const [box] = held.values();
          failures.push({ at: i, blocked: true, message: `“${a.label}” was not pressed. Correct “${box.label}” first: ${box.message}` });
          continue;
        }
        app.press(a.label, a.nth ?? 1);
      } else throw new Error('Unknown app action.');
      const problems = [];
      eachNode(app.render(), n => { if (n.k === 'problem' || n.k === 'failed') problems.push(n.text); });
      if (problems.length) failures.push({ at: i, message: problems.join(' ') });
    } catch (e) { failures.push({ at: i, message: e.message }); }
  }
  const tree = app.render();
  if (!held.size) return { tree, failures };
  // Mark each box that still holds a refused entry, counted as the hosts count boxes: by label, in screen order.
  const counts = new Map();
  const mark = n => {
    let node = n;
    if (n.k === 'textbox' || n.k === 'numberbox') {
      const nth = (counts.get(n.label) ?? 0) + 1;
      counts.set(n.label, nth);
      const entry = held.get(boxKey({ label: n.label, nth }));
      if (entry) node = { ...n, invalid: { text: entry.text, message: entry.message } };
    }
    return { ...node, ...(n.children ? { children: n.children.map(mark) } : {}), ...(n.items ? { items: n.items.map(item => item.map(mark)) } : {}) };
  };
  return { tree: mark(tree), failures };
}
export function reviewWorkshop(before, after, values = ['20', '30']) {
  const problems = [...problemsOf(before), ...problemsOf(after)];
  if (problems.length) return { ok: false, problems, error: 'Fix the program before comparing it. No successful review was recorded.' };
  const cases = [...WORKSHOP_CASES, { label: 'Your example', values }].map(c => {
    const old = tryCall(before, 'suggested order', c.values), current = tryCall(after, 'suggested order', c.values);
    return { ...c, before: old, after: current, changed: JSON.stringify(old) !== JSON.stringify(current) };
  });
  return { ok: true, before, after, cases, beforeTests: testProgram(before), afterTests: testProgram(after), limits: WORKSHOP_LIMITS };
}
// A number box's text is recorded only once it is a whole number written out (not "", "-", or "1."), and typing
// into the same box again replaces the last value instead of adding an interaction per keystroke.
export const isNumberText = v => /^-?\d+(\.\d+)?$/.test(String(v ?? '').trim());
export function recordAction(actions, a, { numeric = false } = {}) {
  if (a.kind === 'type') {
    if (numeric && !isNumberText(a.value)) return actions;
    const last = actions[actions.length - 1];
    if (last?.kind === 'type' && last.label === a.label && last.nth === a.nth) return [...actions.slice(0, -1), a];
  }
  return [...actions, a];
}
/** Saved sessions from before recordAction: consecutive typing into one box becomes its last value. */
export const compactActions = actions => actions.reduce((acc, a) => recordAction(acc, a), []);
export function workshopJob(job) {
  if (typeof job.source !== 'string' || job.source.length > 100000) return { ok: false, error: 'The program must be less than 100,000 characters.' };
  if (job.op === 'review' && (typeof job.before !== 'string' || job.before.length > 100000)) return { ok: false, error: 'The comparison version is missing or longer than 100,000 characters. Use the current program as the comparison and try again.' };
  if ((job.actions?.length ?? 0) > 500) return { ok: false, error: 'This example has reached 500 interactions. Download your session, then restart the sample data.' };
  if (job.op === 'review') return reviewWorkshop(job.before, job.source, job.values);
  const problems = problemsOf(job.source);
  if (problems.length) return { ok: false, problems };
  if (job.op === 'test') return { ok: true, tests: testProgram(job.source) };
  try {
    const app = runApp(job.source, job.actions);
    return { ok: true, ...callTrace(job.source, job.values ?? ['20', '30']), ...app };
  } catch (e) { return { ok: false, error: e.message }; }
}
export function reviewMarkdown(r) {
  if (!r?.ok || !r.cases) throw new Error('Run the comparison successfully before exporting it.');
  const cell = v => String(v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  const answer = a => a.ok ? a.value : `Stopped: ${a.error}`;
  return ['# Supply planner change review', '', `Measured: ${r.cases.filter(c => c.changed).length} of ${r.cases.length} examples changed.`, '',
    '| Example (stock, minimum) | Before | After |', '| --- | --- | --- |',
    ...r.cases.map(c => `| ${cell(c.label)} (${c.values.join(', ')}) | ${cell(answer(c.before))} | ${cell(answer(c.after))} |`), '',
    `Program tests before: ${r.beforeTests.passed ?? 0} passed, ${r.beforeTests.failed ?? 0} failed.`,
    `Program tests after: ${r.afterTests.passed ?? 0} passed, ${r.afterTests.failed ?? 0} failed.`, '',
    '## Not checked', r.limits, '', '## Before', '```thunder', r.before, '```', '', '## Proposed program', '```thunder', r.after, '```', '',
    'Attach this record and the proposed .thunder file to your pull request. No PR was submitted and no approval is implied.', ''].join('\n');
}
// Bound and validate stored data before replay. Browser storage is an input, not trusted executable state.
export function restoreWorkshop(raw) {
  try {
    if (!raw || raw.length > 250000) return null;
    const x = JSON.parse(raw);
    if (x.version !== 1 || typeof x.source !== 'string' || typeof x.before !== 'string' || x.source.length > 100000 || x.before.length > 100000) return null;
    if (!Array.isArray(x.actions) || x.actions.length > 500 || !x.actions.every(a => a && ['press','type'].includes(a.kind) && typeof a.label === 'string' && a.label.length < 200 && Number.isInteger(a.nth) && a.nth > 0 && a.nth <= 500 && (a.kind !== 'type' || typeof a.value === 'string' && a.value.length <= 10000))) return null;
    return { version: 1, source: x.source, before: x.before, actions: compactActions(x.actions) };
  } catch { return null; }
}
