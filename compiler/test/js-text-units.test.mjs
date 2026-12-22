// JavaScript counts text in UTF-16 units (an emoji is two). Translated TypeScript keeps those places exactly:
// "😀A".indexOf("A") is 2, and a search that starts inside an emoji finds what JavaScript finds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeToCore } from '../src/core/from-code.mjs';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';

const src = `function inc(s: string, t: string, k: number): boolean { return s.includes(t, k); }
function sw(s: string, t: string, k: number): boolean { return s.startsWith(t, k); }
function ew(s: string, t: string, k: number): boolean { return s.endsWith(t, k); }
function idx(s: string, t: string): number { return s.indexOf(t); }
function found(s: string): string { return s.includes("A", 2) ? "found" : "absent"; }
function after(s: string): string { const p = s.indexOf("A"); return p > 1 ? "late" : "early"; }
`;
const js = { inc: (s, t, k) => s.includes(t, k), sw: (s, t, k) => s.startsWith(t, k), ew: (s, t, k) => s.endsWith(t, k), idx: (s, t) => s.indexOf(t) };
const shown = (v) => (typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v));
function run(calls) {
  const r = codeToCore(src, 'typescript');
  const c = compileCore(`${r.core}\n${calls.join('\n')}\n`, { file: 'main.thunder' });
  assert.ok(c.ok, `${r.core}\n${JSON.stringify(c.diagnostics)}`);
  return runInProcess({ entry: c, cwd: '.' }).stdout.trim().split('\n');
}

test('the witnessed cases: "😀A".includes("A", 2) finds A, indexOf gives 2, and the place is used in a decision', () => {
  assert.deepEqual(run(['say found with "😀A"', 'say idx with "😀A", "A"', 'say idx with "😀🚀Z", "Z"', 'say inc with "😀A", "😀", 1', 'say after with "😀A"', 'say after with "xA"']),
    ['found', '2', '4', 'no', 'late', 'early']);
});

test('includes, startsWith, endsWith, and indexOf agree with JavaScript on emoji, accents, empty text, and odd places', () => {
  const S = ['', 'A', 'abc', '😀A', '😀🚀Z', 'e\u0301A', 'a😀b😀c', '😀', 'xA😀A'];
  const T = ['', 'A', '😀', 'Z', '\u0301', 'AA'];
  const K = [-2, 0, 1, 2, 3, 4, 9];
  const cases = [];
  for (const s of S) for (const t of T) { for (const k of K) for (const f of ['inc', 'sw', 'ew']) cases.push([f, s, t, k]); cases.push(['idx', s, t]); }
  const got = run(cases.map(([f, s, t, k]) => `say ${f} with ${JSON.stringify(s)}, ${JSON.stringify(t)}${k === undefined ? '' : `, ${k}`}`));
  const wrong = cases.filter(([f, s, t, k], i) => got[i] !== shown(js[f](s, t, k)));
  assert.deepEqual(wrong, []);
});

test('the helpers are added only when a program uses them, and read as Thunder', () => {
  const plain = codeToCore('function n(s: string): boolean { return s.startsWith("A"); }\n', 'typescript').core;
  assert.doesNotMatch(plain, /js place|js rest|js begins|js finishes/);
  const used = codeToCore('function n(s: string): number { return s.indexOf("A"); }\n', 'typescript').core;
  assert.match(used, /^To js place with s and t:/m);
  assert.match(used, /Give js place with s and "A"/);
});
