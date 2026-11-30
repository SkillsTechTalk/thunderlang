// Thunder reads code in every version of a language: a function is never dropped, and nothing false is said about it.
// One row per language and version feature: a normally formatted snippet, the functions that must be listed, what must
// not be said (`not`), and what must be said or shown as code (`has`). Code Thunder cannot say is shown as code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCode } from '../src/read.mjs';

/** Every line a function's reading says, in order: rules, guards, steps, the sides of each choice, and handlers. */
function saidBy(item) {
  const out = [];
  const walk = (list) => {
    for (const s of list || []) {
      out.push(s.says);
      walk(s.children);
      walk(s.otherwise);
      for (const h of s.handlers || []) { out.push(h.says); walk(h.steps); }
      walk(s.always?.steps);
    }
  };
  for (const r of item.rules || []) out.push(`${r.says} -> ${r.result}`);
  if (item.otherwise) out.push(`otherwise -> ${item.otherwise.result}`);
  for (const g of item.guards || []) out.push(g.says);
  walk(item.steps);
  return out.join('\n');
}

const ROWS = [];
const row = (lang, version, feature, code, { fns, not = [], has = [], noFns = [] }) => ROWS.push({ lang, version, feature, code, fns, not, has, noFns });

// The rows are kept by language, in files of their own.
for (const file of ['python', 'javascript', 'jvm', 'dotnet', 'native', 'go-rust', 'scripting', 'shells-sql']) {
  let mod;
  try { mod = await import(`./language-versions/${file}.mjs`); } catch (e) { if (e.code === 'ERR_MODULE_NOT_FOUND') continue; throw e; }
  mod.default(row);
}

const list = (x) => (Array.isArray(x) ? x : [x]);
for (const r of ROWS) {
  test(`${r.lang} ${r.version}: ${r.feature}`, () => {
    const reading = readCode(r.code, { language: r.lang, allSteps: true });
    const items = reading.items.filter((i) => i.kind === 'function' || i.kind === 'decision');
    const names = items.map((i) => i.name);
    for (const f of list(r.fns)) assert.ok(names.includes(f), `${f} is not listed (listed: ${names.join(', ')})`);
    for (const f of r.noFns) assert.ok(!names.includes(f), `${f} is listed, and is not a function`);
    const said = items.map(saidBy).join('\n');
    for (const re of list(r.not)) assert.doesNotMatch(said, re);
    for (const re of list(r.has)) assert.match(said, re);
  });
}
