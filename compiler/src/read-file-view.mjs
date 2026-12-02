// thunder read <file>: the whole file in plain words, for a person who does not read code.
// First what the file lets people do (one line each), then every action as a small yes/no diagram. Everything comes
// from thunderModel and readLevel, the same model OpenThunder draws, so the terminal never says something the
// picture doesn't. No AI: the same code always reads the same way. A step Thunder could not put into words is shown
// as the code it is, marked "?", never guessed at.
import { readLevel } from './model.mjs';
import { flowLines } from './read-level.mjs';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const arg = (s) => (/^[\w@%+=:,./-]+$/.test(String(s)) ? String(s) : `'${String(s).replace(/'/g, `'\\''`)}'`);

const nameWords = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase().trim();

/**
 * Fixed values the file names in capitals (`static final double MAX_DAILY_DOSE_MG = 4000.0;`, `const LIMIT = 3`,
 * `#define MAX 10`, `MAX_TRIES = 5`): a person needs the number, not the name. Only names set once in the file to a
 * plain number or quoted text; anything worked out is left alone.
 */
export function fixedValues(source) {
  const seen = new Map();
  const re = /(?:^|[\s;(,{])(?:#define\s+([A-Z][A-Z0-9_]{2,})\s+(-?\d[\d_]*(?:\.\d+)?)[a-zA-Z]{0,2}\s*$|([A-Z][A-Z0-9_]{2,})\s*(?::\s*[\w.<>[\]| ]+)?\s*:?=\s*(-?\d[\d_]*(?:\.\d+)?|"[^"\n]{0,60}"|'[^'\n]{0,60}')[a-zA-Z]{0,2}\s*[;,]?\s*(?:\/\/.*|#.*)?$)/gm;
  for (const m of String(source).matchAll(re)) {
    const name = m[1] ?? m[3], raw = m[2] ?? m[4];
    seen.set(name, seen.has(name) ? null : raw.replace(/_/g, '').replace(/^(-?\d+)\.0+$/, '$1').replace(/^'(.*)'$/, '"$1"'));
  }
  return new Map([...seen].filter(([, v]) => v != null));
}

/** A diagram line with each fixed value shown beside its name, and + - * / in a question said as words. */
function plainLine(line, values) {
  if (/^\s*\? /.test(line)) return line; // code stays exactly as written
  const parts = line.split(/("[^"]*")/);
  return parts.map((p, i) => {
    if (i % 2) return p;
    let t = p;
    for (const [name, v] of values) t = t.replace(new RegExp(`\\b${name}\\b`, 'g'), `${nameWords(name)} (${v})`);
    if (/^\s*◆/.test(line)) t = t.replace(/ \* /g, ' times ').replace(/ \+ /g, ' plus ').replace(/ - /g, ' minus ').replace(/ \/ /g, ' divided by ');
    return t;
  }).join('');
}

/** What a person calls it: the route as written, else the function's name in words. */
const title = (m) => m.route ?? m.label;

/** The members worth showing a person: actions, rules and steps (not class set-up, callbacks or code Thunder skipped). */
export function readableMembers(model) {
  return model.members.filter((m) => ['action', 'rule', 'steps', 'setup'].includes(m.kind) && !m.callback);
}

/**
 * The file as plain-words text. `file` is the path the person typed (used in the "Next" commands).
 * Returns { text, counts } where counts says how much of the file was put into words.
 */
export function renderFileReading(model, { file, name, readAs = null, source = '' }) {
  const members = readableMembers(model);
  const routes = members.filter((m) => m.route);
  const others = members.filter((m) => !m.route);
  const L = [`${name} · What it does`, 'Read from the code by Thunder, the same way every time (no AI). Check anything important against the code.', ...(readAs ? [`Read as ${readAs}.`] : []), ''];
  if (!members.length) {
    L.push('Thunder found nothing in this file that runs: no functions, rules or requests.');
    return { text: L.join('\n'), counts: { members: 0, steps: 0, inWords: 0 } };
  }
  const width = Math.min(48, Math.max(...members.map((m) => title(m).length)));
  const line = (m) => `  ${title(m).padEnd(width)}  ${m.doc ?? ''}`.trimEnd();
  if (routes.length) { L.push(`It answers ${plural(routes.length, 'request')} from the web:`); for (const m of routes) L.push(line(m)); }
  if (others.length) {
    if (routes.length) L.push('');
    L.push(routes.length ? `It also has ${plural(others.length, 'helper')}:` : `It can do ${plural(others.length, 'thing')}:`);
    for (const m of others) L.push(line(m));
  }
  const values = fixedValues(source);
  if (values.size) { L.push('', 'Fixed values it uses:'); for (const [n, v] of values) L.push(`  ${nameWords(n)} = ${v}`); }
  const unread = model.members.filter((m) => m.kind === 'not-read');
  if (unread.length) L.push('', `Not read yet: ${unread.map((m) => `${m.label} (line ${m.lines?.[0] ?? '?'})`).join(', ')}. See them with --list.`);
  L.push('', 'How to read the diagrams:  ▶ start   ◆ a question (yes / no)   • a step   ✗ stops with an error   ■ the answer   ? shown as code: Thunder could not put it into words');

  let steps = 0, inWords = 0;
  for (const m of [...routes, ...others]) {
    let r;
    try { r = readLevel(model, 'flow', m.id); } catch { r = null; }
    L.push('', `── ${title(m)}${m.doc ? ` · ${m.doc}` : ''}  (line ${m.lines?.[0] ?? '?'})`);
    if (!r?.flow) { L.push('  Thunder cannot draw this one yet. See it as code:', `  thunder read ${arg(file)} --level original --focus ${arg(m.id)}`); continue; }
    const drawn = flowLines(r.flow);
    // Counted from what is drawn, so the sentence at the end is about the lines the person sees.
    for (const l of drawn) { const mark = /^\s*([•◆✗■↻?])\s/.exec(l)?.[1]; if (mark) { steps++; if (mark !== '?') inWords++; } }
    L.push(...drawn.map((l) => plainLine(l, values)));
  }
  L.push('', !steps ? '' : inWords === steps ? `All ${plural(steps, 'step')} put into words.` : `${inWords} of ${plural(steps, 'step')} put into words; the rest (marked ?) are shown as code.`);
  L.push(`More: thunder read ${arg(file)} --level details --focus "<name>"   ·   data for OpenThunder and other tools: --json`);
  return { text: L.join('\n').replace(/\n{3,}/g, '\n\n'), counts: { members: members.length, steps, inWords } };
}
