// One legend for the website, editors, and native lessons. Color describes syntax, never correctness.
export const CODE_MEANINGS = [
  { id: 'action', label: 'Action', color: '#C4B5FD', example: 'Say', meaning: 'What the computer does.', classes: ['tok-key', 'tok-key-soft'] },
  { id: 'name', label: 'Name', color: '#93C5FD', example: 'boxes', meaning: 'A value, field, rule, or ID you name.', classes: ['tok-fn', 'tok-field', 'tok-name', 'tok-interp', 'tok-id'] },
  { id: 'value', label: 'Value', color: '#FDBA74', example: '5', meaning: 'A number, or yes or no.', classes: ['tok-num'] },
  { id: 'math', label: 'Calculation', color: '#FCD34D', example: '*', meaning: 'Arithmetic: + adds, - subtracts, * multiplies, / divides.', classes: ['tok-math'] },
  { id: 'text', label: 'Text', color: '#BEF264', example: '"Ready"', meaning: 'Words inside quotes, used as text.', classes: ['tok-str'] },
  { id: 'decision', label: 'Decision', color: '#F9A8D4', example: '<', meaning: 'A comparison (<, less than, is) or a condition word (and, or, not).', classes: ['tok-logic', 'tok-op'] },
  { id: 'kind', label: 'Kind of value', color: '#67E8F9', example: 'whole number', meaning: 'What kind of value an input accepts.', classes: ['tok-type'] },
  { id: 'note', label: 'Note', color: '#AAB6C8', example: '# Purpose:', meaning: 'A note for people. It does not run.', classes: ['tok-comment'] },
];
export const TOKEN_COLORS = Object.fromEntries(CODE_MEANINGS.flatMap(m => m.classes.map(c => [c, m.color])));
export function meaningOf(cls) { return CODE_MEANINGS.find(m => m.classes.includes(cls)); }

export { tokenizeLine } from './thunder-tokens.mjs';
