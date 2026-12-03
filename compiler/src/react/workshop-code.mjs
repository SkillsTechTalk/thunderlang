import { createElement as h, useId, useRef } from 'react';
import { tokenizeLine } from '../thunder-tokens.mjs';
import { CODE_MEANINGS, meaningOf, TOKEN_COLORS } from '../code-meaning.mjs';
import { friendlyProblem } from '../friendly-problem.mjs';

export function Code({ source }) {
  return source.split('\n').flatMap((line, i) => [i ? '\n' : '', ...tokenizeLine(line).map((t, j) => h('span', { key: `${i}-${j}`, className: t.cls, style: TOKEN_COLORS[t.cls] ? { color: TOKEN_COLORS[t.cls] } : undefined, title: meaningOf(t.cls)?.label }, t.text))]);
}
export function ColorKey() {
  return h('details', { className: 'tws-color-key' }, h('summary', null, 'What the colors mean'),
    h('p', null, 'Color tells you a word’s job, not whether the code is correct.'),
    h('dl', null, ...CODE_MEANINGS.map(m => h('div', { key: m.id }, h('dt', null, h('code', { style: { color: m.color } }, m.example), ' · ', m.label), h('dd', null, m.meaning)))));
}
export function Problem({ problem, source, role = 'alert' }) {
  const p = friendlyProblem(problem, source);
  return h('div', { role, className: 'tws-problem' },
    h('strong', null, p.line ? `Check line ${p.line}` : 'The program stopped'),
    h('p', null, p.message), p.excerpt && h('pre', { className: 'tws-source' }, h(Code, { source: p.excerpt })),
    h('p', null, p.hint), p.code && h('details', null, h('summary', null, 'Compiler details'), h('code', null, p.code)));
}
export function CodeEditor({ value, onChange, label = 'Full Thunder program', rows = 18 }) {
  const layer = useRef(null);
  const id = useId();
  return h('div', { className: 'tws-field' }, h('label', { htmlFor: id }, label),
    h('div', { className: 'tws-editor' },
      h('pre', { ref: layer, 'aria-hidden': true }, h(Code, { source: value + '\n' })),
      h('textarea', { id, value, onChange: e => onChange(e.target.value), spellCheck: false, autoCapitalize: 'off', autoCorrect: 'off', wrap: 'off', maxLength: 100000, rows,
        onScroll: e => { if (layer.current) { layer.current.scrollTop = e.currentTarget.scrollTop; layer.current.scrollLeft = e.currentTarget.scrollLeft; } } })));
}
