// A list or table written out in the code says what it is made of; a return says it only when every part is named.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCode } from '../src/read.mjs';

const js = (stmt) => readCode(`function q(a: any, b: any, x: any, out: any, s: any) {\n  ${stmt};\n  go2(a);\n}`, { language: 'typescript' }).items[0].steps[0].says;
const py = (stmt) => readCode(`def q(a, b, c, xs):\n    ${stmt}\n    go(a)\n`, { language: 'python' }).items[0].steps[0].says;

test('lists made of others say what is in them', () => {
  const cases = {
    'const s = [...a, ...b]': 'Works out s: everything in a, then everything in b',
    'const s = [...a, b]': 'Works out s: everything in a, then b',
    'const s = [...out.map((o) => o.a), ...(x ?? []).map((y) => y.b)]': 'Works out s: the a of each item in out, then everything in another list',
    'const s = [...f(a), "x"]': 'Works out s: everything in the result of f, then a text',
    "const s = ['one', '--two', b, ...(x ? ['y'] : []), ...a]": 'Works out s: texts, then b, then values in some cases, then everything in a',
    'const s = [...(a ?? []), ...(b ?? []).map((r) => r.c)]': 'Works out s: everything in a if it is set, then everything in another list',
    'const s = [...new Set(a)]': 'Works out s: each value in a once',
    'const s = [...new Set([...a, ...b])]': 'Works out s: everything in a, then everything in b, each once',
    'const s = [...new Set(a.map((e) => e.f))]': 'Works out s: the f of each item in a, each once',
    'const s = [...new Set(f(a))]': 'const s = [...new Set(f(a))];',
    'const s = [...f(a.l), ...f(a.r)]': 'const s = [...f(a.l), ...f(a.r)];',
    'const s = [...new Set<string>(a), b]': 'Works out s: each value in a once, then b',
    'const s = [...a.b(), ...x.c()]': 'const s = [...a.b(), ...x.c()];',
    'const s = [...(x ? [1] : [])]': 'const s = [...(x ? [1] : [])];',
    'const s = [...a, ...b, ...x, ...out, 1]': 'Works out s: everything in a, then everything in b, then everything in x, and more',
    'const s = [f(a), g(b)]': 'Works out s: a list of 2 items',
    'const s = [a, b]': 'Sets s to a list of a and b',
  };
  for (const [stmt, says] of Object.entries(cases)) assert.equal(js(stmt).replace(/^`|`$/g, ''), says, stmt);
  // (A comma inside `<…>` or a pattern is never counted as another item.)
  for (const stmt of ['const s = [new Map<string, number>(), x.y()]', 'const s = [/a,b/, f(a)]']) assert.doesNotMatch(js(stmt), /3 items/, stmt);
  assert.equal(py('s = [*a, *b]'), 'Works out s: everything in a, then everything in b');
  assert.equal(py('s = [f(x) for x in xs]'), 'Works out s: one f for each item in xs');
});

test('tables say their names', () => {
  assert.equal(js('const s = { a: 1, b: 2 }'), 'Works out s: a table with a and b');
  assert.equal(js('const s = { ...a, b: 1 }'), 'Works out s: a table with everything in a, then b');
  assert.equal(py('s = {**a, "b": 1}'), 'Works out s: a table with everything in a, then b');
  const php = readCode("<?php\nfunction q($x) {\n  $s = ['one' => f($x), 'two' => g($x)];\n  go($s);\n}", { language: 'php' }).items[0].steps[0].says;
  assert.doesNotMatch(php, /list of/);
});

test('a return says what it gives back only when every part is named', () => {
  assert.equal(js('return [...a, ...b]'), 'Returns everything in a, then everything in b');
  assert.doesNotMatch(js('return [...f(a.l), ...f(a.r)]'), /result of/);
  assert.doesNotMatch(js('return [f(a), g(b)]'), /list of 2 items/);
  assert.doesNotMatch(js('return [...f(a), b]'), /another list/);
});
