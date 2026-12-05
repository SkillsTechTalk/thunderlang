// A small HtDP design recipe for the workshop's selected rule. Notes describe intent;
// declarations and tests come from source. No inferred purpose or synthesized passing tests.
import { parseCore } from './core/index.mjs';

const NAME = 'suggested order';
function parts(source) {
  const parsed = parseCore(source), lines = source.split('\n');
  const functions = (parsed.body ?? []).filter(n => n.k === 'func' && n.name === NAME);
  if (functions.length !== 1) return null;
  const fn = functions[0], start = fn.line - 1;
  let end = start + 1;
  while (end < lines.length && (!lines[end].trim() || /^\s/.test(lines[end]))) end++;
  return { parsed, lines, fn, start, end };
}
const typeName = t => t?.k === 'whole' ? 'whole number' : t?.k === 'record' ? t.text : t?.k ?? 'not declared';
export function recipeOf(source) {
  const p = parts(source);
  if (!p) return null;
  const { lines, fn, start, end, parsed } = p;
  const notes = lines.slice(0, start);
  const note = key => notes.find(l => l.startsWith(`# ${key}: `))?.slice(key.length + 4) ?? '';
  const inputs = fn.params.map(n => ({ name: n.text, kind: typeName(n.type) }));
  const examples = (parsed.body ?? []).filter(n => n.k === 'test').flatMap(t => t.body
    .filter(n => n.k === 'expect' && n.e?.k === 'call' && n.e.name === NAME)
    .map(n => ({ title: t.title, line: n.line, source: n.raw })));
  const standard = inputs.length === 2 && inputs[0].name === 'stock' && inputs[1].name === 'minimum' && inputs.every(i => i.kind === 'whole number');
  const template = standard ? `To suggested order:\n  Receive stock as whole number and minimum as whole number\n  # Invalid counts: stop with a reason.\n  # Below minimum: use stock, minimum and reserve.\n  # At or above minimum: no order.\n  Stop with "Complete this rule."` : null;
  const record = (parsed.body ?? []).find(n => n.k === 'record' && n.text === 'Supply');
  let data = '';
  if (record) { let stop = record.line; while (stop < lines.length && (!lines[stop].trim() || /^\s/.test(lines[stop]))) stop++; data = lines.slice(record.line - 1, stop).join('\n').trimEnd(); }
  return { name: fn.text, purpose: note('Purpose'), output: note('Produces'), inputs, examples, data, template, rule: lines.slice(start, end).join('\n').trimEnd(), line: fn.line };
}
export function setRecipeNotes(source, purpose, output) {
  if (!parts(source)) throw new Error('Keep one suggested order rule before adding its purpose.');
  if (![purpose, output].every(x => typeof x === 'string' && x.trim() && x.length <= 200 && !/[\r\n]/.test(x))) throw new Error('Use one short line for the purpose and result.');
  const p = parts(source);
  const head = p.lines.slice(0, p.start).filter(l => !/^# (Purpose|Produces):/.test(l));
  return [`# Purpose: ${purpose.trim()}`, `# Produces: ${output.trim()}`, ...head, ...p.lines.slice(p.start)].join('\n');
}
export function addRecipeExample(source, stock, minimum, expected) {
  if (!recipeOf(source)?.template) throw new Error('The inputs changed. Add the test in the full program.');
  const values = [stock, minimum, expected];
  if (!values.every(v => /^-?\d+$/.test(String(v)) && Number.isSafeInteger(Number(v)))) throw new Error('Enter whole numbers for both inputs and the expected result.');
  const [s, m, n] = values.map(Number);
  const title = `stock ${s}, minimum ${m}: expect ${n}`;
  const test = `Test "${title}":\n  Expect suggested order with ${s} and ${m} to be ${n}`;
  if (source.includes(test)) throw new Error('That example is already in the program.');
  return `${source.trimEnd()}\n\n${test}\n`;
}
export function useRecipeTemplate(source) {
  const p = parts(source), template = recipeOf(source)?.template;
  if (!p || !template) throw new Error('The inputs changed. Edit the full program.');
  return [...p.lines.slice(0, p.start), template, '', ...p.lines.slice(p.end)].join('\n');
}
