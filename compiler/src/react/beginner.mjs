import { createElement as h, useEffect, useRef, useState } from 'react';
import { BEGINNER_COPY as copy, BEGINNER_LESSONS, BEGINNER_VERSION, CODE_MEANINGS, restoreBeginner } from '../beginner.mjs';
import { Code, CodeEditor, ColorKey, Problem } from './workshop-code.mjs';
const button = (label, onClick, props = {}) => h('button', { type: 'button', onClick, ...props }, label);
function ExampleChecks({ cases }) {
  return h('div', { className: 'tws-example-checks' },
    h('strong', null, 'Try the same code with different inputs'),
    h('p', { className: 'tws-small' }, 'Thunder changed the input for each check. Your code stays as you wrote it.'),
    h('ul', { 'aria-label': 'Example checks' }, ...cases.map(c =>
      h('li', { key: c.value },
        h('code', null, c.name + ' = ' + c.value),
        h('span', null, '→ ', c.actual === null ? 'Stopped' : c.actual ? c.actual.slice(0, 80) : 'No output'),
        h('strong', null, c.passed ? 'Matches' : 'Expected ' + c.expected)))));
}
export function BeginnerTutorial({ execute, storageKey = 'thunder-beginner-v1', onOpenApp, appHref = '/playground' }) {
  const [state, setState] = useState({ version: BEGINNER_VERSION, lessonId: BEGINNER_LESSONS[0].id, drafts: {} });
  const [ready, setReady] = useState(false), [saved, setSaved] = useState('');
  const [result, setResult] = useState(null), [busy, setBusy] = useState(false), [undo, setUndo] = useState(null);
  const run = useRef(0);
  const index = BEGINNER_LESSONS.findIndex(l => l.id === state.lessonId), lesson = BEGINNER_LESSONS[index];
  const source = state.drafts[lesson.id] ?? lesson.source;
  useEffect(() => { try { const data = restoreBeginner(localStorage.getItem(storageKey)); if (data) setState(data); } catch { /* usable without storage */ } setReady(true); }, [storageKey]);
  useEffect(() => { if (!ready) return; try { localStorage.setItem(storageKey, JSON.stringify(state)); setSaved('Draft saved on this device.'); } catch { setSaved('Storage is unavailable. Copy your code before leaving.'); } }, [state, ready, storageKey]);
  useEffect(() => () => { run.current++; }, []);
  // Undo returns to the code before the current round of typing (or before Start again), not one keystroke back.
  const typing = useRef(false);
  const invalidate = () => { run.current++; setResult(null); setBusy(false); };
  const edit = (value, { replace = false } = {}) => { invalidate(); if (replace || !typing.current) setUndo(source); typing.current = !replace; setState(s => ({ ...s, drafts: { ...s.drafts, [lesson.id]: value } })); };
  const select = id => { invalidate(); typing.current = false; setUndo(null); setState(s => ({ ...s, lessonId: id })); };
  const check = async () => {
    typing.current = false;
    const request = ++run.current; setBusy(true); setResult(null);
    try { const value = await execute({ op: 'beginner', lessonId: lesson.id, source }); if (request === run.current) setResult(value); }
    catch (err) { if (request === run.current) setResult({ ok: false, problem: { message: err?.message || copy.stopped, hint: copy.stoppedHint } }); }
    finally { if (request === run.current) setBusy(false); }
  };
  const failedTests = !!result?.ok && !!result.tests && !result.tests.passed;
  return h('section', { className: 'tws tws-beginner', 'aria-label': 'Learn Thunder from scratch' },
    h('header', { className: 'tws-head' }, h('div', null, h('p', { className: 'tws-eyebrow' }, copy.eyebrow), h('h2', null, copy.title), h('p', null, copy.intro)), h('span', { className: 'tws-badge' }, copy.count)),
    h('label', { className: 'tws-lesson-select' }, 'Choose a lesson', h('select', { value: lesson.id, onChange: ev => select(ev.target.value) }, ...BEGINNER_LESSONS.map((l,i) => h('option', { key: l.id, value: l.id }, `${i + 1}. ${l.title}`)))),
    h('nav', { className: 'tws-lesson-nav', 'aria-label': 'Beginner lessons' }, ...BEGINNER_LESSONS.map((l, i) => button(`${i + 1}. ${l.title}`, () => select(l.id), { key: l.id, 'aria-current': l.id === lesson.id ? 'step' : undefined }))),
    h('div', { className: 'tws-layout' },
      h('div', null, h('p', { className: 'tws-eyebrow' }, copy.lessonOf(index + 1)), h('h3', null, lesson.title), h('p', null, lesson.idea),
        h('ol', { className: 'tws-picture', 'aria-label': 'How this example works' }, ...lesson.picture.map((s,i) => h('li', { key: s }, h('span', { className: 'tws-small' }, `${i + 1}`), ' ', s))),
        h('p', { className: 'tws-task' }, lesson.task),
        h('div', { className: 'tws-meaning-chips' }, ...CODE_MEANINGS.filter(m => lesson.colors.includes(m.id)).map(m => h('span', { key: m.id }, h('code', { style: { color: m.color } }, m.example), ' · ', m.label))),
        h(ColorKey),
        h('details', { key: lesson.id }, h('summary', null, 'Show a hint'), h('p', null, lesson.hint)),
        lesson.id === 'rule' && h('p', { className: 'tws-small' }, copy.recipe)),
      h('div', null,
        h(CodeEditor, { value: source, onChange: edit, label: 'Your Thunder code', rows: Math.max(4, Math.min(10, source.split('\n').length + 1)) }),
        h('div', { className: 'tws-actions' }, button(busy ? 'Running…' : 'Run my code', check, { disabled: busy || !ready, className: 'tws-primary' }), button('Start this lesson again', () => edit(lesson.source, { replace: true })), undo !== null && button('Undo edit', () => { edit(undo, { replace: true }); typing.current = false; setUndo(null); })),
        h('div', { 'aria-live': 'polite', 'aria-busy': busy, className: 'tws-lesson-result' },
          !result && h('p', { className: 'tws-small' }, busy ? 'Running on the Thunder engine…' : 'Your result will appear here.'),
          // A failing test comes first: it is the reason the lesson is not checked, whatever the program displayed.
          result?.ok && h('div', null, h('strong', null, result.complete ? 'Lesson checked' : 'Keep going'),
            failedTests && h('p', { className: 'tws-problem' }, result.feedback),
            failedTests && h('pre', { className: 'tws-source', 'aria-label': 'Test results' }, result.tests.output),
            (!failedTests || result.output) && h('pre', { className: 'tws-source', 'aria-label': 'Program result' }, result.output || (result.tests ? 'Test passed' : 'Nothing displayed.')),
            !failedTests && h('p', null, result.feedback), result.cases?.length > 0 && h(ExampleChecks, { cases: result.cases })),
          result && !result.ok && h(Problem, { problem: result.problem ?? result.error ?? copy.stopped, source })),
        result?.complete && (index < BEGINNER_LESSONS.length - 1 ? button(`Next: ${BEGINNER_LESSONS[index + 1].title}`, () => select(BEGINNER_LESSONS[index + 1].id), { className: 'tws-primary' }) : h('div', null, h('p', null, copy.finished), onOpenApp ? button(copy.openApp, onOpenApp, { className: 'tws-primary' }) : h('a', { href: appHref, className: 'tws-primary' }, copy.openApp))))),
    h('footer', { className: 'tws-footer' }, h('p', { role: 'status' }, saved), h('p', { className: 'tws-small' }, copy.footer)));
}
