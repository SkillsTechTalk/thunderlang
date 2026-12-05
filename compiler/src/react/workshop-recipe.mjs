import { createElement as h, useEffect, useState } from 'react';
import { recipeOf, setRecipeNotes, addRecipeExample, useRecipeTemplate } from '../workshop-recipe.mjs';
import { Code, CodeEditor } from './workshop-code.mjs';

const steps = ['Purpose', 'Data', 'Examples', 'Template', 'Code', 'Test'];
const button = (text, onClick, props = {}) => h('button', { type: 'button', onClick, ...props }, text);
const field = (label, value, set, props = {}) => h('label', { className: 'tws-field' }, label, h('input', { value, onChange: e => set(e.target.value), ...props }));
const code = source => h('pre', { className: 'tws-source' }, h(Code, { source }));

export function DesignRecipe({ source, commit, edit, execute, fullEditor, onWrite }) {
  const info = recipeOf(source);
  const [writing, setWriting] = useState(false), [step, setStep] = useState(0);
  const [purpose, setPurpose] = useState(''), [output, setOutput] = useState('');
  const [stock, setStock] = useState('20'), [minimum, setMinimum] = useState('30'), [expected, setExpected] = useState('');
  const [notice, setNotice] = useState(''), [tests, setTests] = useState(null), [checking, setChecking] = useState(false);
  const [run, setRun] = useState(0);
  useEffect(() => { if (fullEditor) setWriting(false); }, [fullEditor]);
  useEffect(() => { const r = recipeOf(source); setPurpose(r?.purpose ?? ''); setOutput(r?.output ?? ''); setTests(null); }, [source]);
  useEffect(() => {
    if (!writing || step !== 5) return;
    let live = true; setChecking(true); setTests(null);
    const run = execute({ op: 'test', source });
    run.then(r => { if (live) { setTests(r); setChecking(false); } }, e => { if (live) { setTests({ ok: false, error: e.message }); setChecking(false); } });
    return () => { live = false; try { run.cancel?.(); } catch { /* finished */ } };
  }, [writing, step, source, execute, run]);
  const apply = (fn, message) => { try { commit(fn()); setNotice(message); return true; } catch (e) { setNotice(e.message); return false; } };
  const examples = info?.examples ?? [];
  const showExamples = () => examples.length ? h('ul', { className: 'tws-examples' }, ...examples.map(x => h('li', { key: x.line }, h('code', null, h(Code, { source: x.source }))))) : h('p', null, 'No examples yet.');
  const inputs = info?.inputs.map(i => `${i.name}: ${i.kind}`).join(' · ') || 'Inputs not declared';
  return h('div', { className: 'tws-recipe' },
    h('div', { className: 'tws-tabs', 'aria-label': 'Read or write' },
      button('Read rule', () => setWriting(false), { 'aria-pressed': !writing }),
      button('Write with recipe', () => { onWrite(); setWriting(true); }, { 'aria-pressed': writing })),
    !writing ? h('div', null,
      h('p', { className: 'tws-purpose' }, info?.purpose || 'Purpose not stated. Add it with the recipe.'),
      h('p', { className: 'tws-small' }, inputs, ' → ', info?.output || 'result not stated'),
      h('details', { className: 'tws-example-details' }, h('summary', null, `${examples.length} examples`), showExamples(), button('Run tests', () => { setWriting(true); setStep(5); })),
      code(info?.rule ?? source),
      h('p', { className: 'tws-small' }, 'Purpose and result describe intent; tests check examples.')) : h('div', null,
      h('nav', { className: 'tws-recipe-steps', 'aria-label': 'Design recipe' }, ...steps.map((label, i) => button(`${i + 1} ${label}`, () => { setStep(i); setNotice(''); }, { key: label, 'aria-current': step === i ? 'step' : undefined }))),
      h('div', { className: 'tws-recipe-step' },
        h('h4', null, `${step + 1}. ${steps[step]}`),
        step === 0 && h('form', { onSubmit: e => { e.preventDefault(); apply(() => setRecipeNotes(source, purpose, output), 'Purpose saved in the program.'); } },
          field('What should this rule do?', purpose, setPurpose, { required: true, maxLength: 200, placeholder: 'Suggest units when stock is below its minimum.' }),
          field('What should it return?', output, setOutput, { required: true, maxLength: 200, placeholder: 'Whole number of units, or a reason to stop.' }),
          h('button', { type: 'submit' }, 'Save purpose')),
        step === 1 && h('div', null,
          h('p', null, inputs),
          h('p', { className: 'tws-small' }, info?.template ? 'Counts are whole numbers. Try zero, a boundary, and invalid inputs.' : 'Use the declared types to choose examples and edge cases.'),
          info?.data && code(info.data),
          button('Edit data definitions', () => setStep(4))),
        step === 2 && h('div', null, showExamples(),
          h('form', { onSubmit: e => { e.preventDefault(); apply(() => addRecipeExample(source, stock, minimum, expected), 'Example added as a test. Run tests to check it.'); } },
            h('p', { className: 'tws-small' }, 'Choose the expected answer yourself, before changing the rule.'),
            h('div', { className: 'tws-inputs' },
              field('Example stock', stock, setStock, { required: true, type: 'number', step: 1 }),
              field('Example minimum', minimum, setMinimum, { required: true, type: 'number', step: 1 }),
              field('Expected units', expected, setExpected, { required: true, type: 'number', step: 1 })),
            h('button', { type: 'submit' }, 'Add test'))),
        step === 3 && h('div', null,
          h('p', null, 'Outline the cases before filling in the answers.'),
          info?.template ? code(info.template) : h('p', null, 'Inputs changed. Outline the cases in your code.'),
          info?.template && button('Use this outline', () => { if (apply(() => useRecipeTemplate(source), 'Outline applied. Complete the rule; Undo restores it.')) setStep(4); }),
          h('p', { className: 'tws-small' }, 'Replaces this rule only. The unfinished outline stops the app. Undo is available.')),
        step === 4 && h('div', null,
          h('p', { className: 'tws-small' }, 'Fill in the rule using your purpose and examples.'),
          h(CodeEditor, { value: source, onChange: edit })),
        step === 5 && h('div', { 'aria-busy': checking },
          checking ? h('p', { role: 'status' }, 'Running tests…') : !tests?.ok ? h('p', { role: 'alert', className: 'tws-problem' }, tests?.error || 'Fix the program before running tests.') : tests.tests.none ? h('p', null, 'No tests yet. Add an example first.') : h('div', null,
            h('p', { role: 'status' }, `${tests.tests.passed} passed · ${tests.tests.failed} failed`),
            h('ul', { className: 'tws-test-results' }, ...tests.tests.tests.map((t, i) => h('li', { key: i, className: t.ok ? '' : 'tws-problem' }, h('strong', null, t.ok ? 'Pass' : 'Fail'), ' · ', t.title, t.why && h('p', null, t.why)))),
            h('p', { className: 'tws-small' }, 'These examples are checked, not every possible input.')),
          button('Run tests again', () => setRun(n => n + 1), { disabled: checking }))),
      h('div', { className: 'tws-recipe-next' }, step > 0 && button('Back', () => { setStep(n => n - 1); setNotice(''); }), step < 5 && button(`Next: ${steps[step + 1]}`, () => { setStep(n => n + 1); setNotice(''); })),
      h('p', { role: 'status', className: 'tws-notice' }, notice)));
}
