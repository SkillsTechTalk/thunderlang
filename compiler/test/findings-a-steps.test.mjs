// Review findings on how statements are worded (group a-steps). Each test is the smallest code that shows the finding.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCode } from '../src/read.mjs';

/** Every step of the first function in the code, in reading order, children and other sides included. */
function steps(code, language, name = null) {
  const fn = readCode(code, { language }).items.find((i) => i.steps && (!name || i.name === name));
  const out = [];
  const walk = (list) => {
    for (const s of list || []) {
      out.push(s);
      walk(s.children); walk(s.otherwise);
      for (const h of s.handlers || []) walk(h.steps);
      walk(s.always?.steps);
    }
  };
  walk(fn?.steps);
  return out;
}
/** The worded steps only ("code, not explained" steps as their code in backticks). */
const said = (code, language, name) => steps(code, language, name).map((s) => (s.explained === false ? `\`${s.code}\`` : s.says));
const js = (body, args = 'a, b, items, order') => `function f(${args}) {\n${body.split('\n').map((l) => `  ${l}`).join('\n')}\n}\n`;
const py = (body, args = 'a, b, items, order') => `def f(${args}):\n${body.split('\n').map((l) => `    ${l}`).join('\n')}\n`;
const cls = (body) => `class C {\n${body.split('\n').map((l) => `  ${l}`).join('\n')}\n}\n`;

test('F020: text inside quotes is shown exactly, whatever code it looks like', () => {
  const body = 'console.log("is a?.b ok");\nconst s = "a(b as c)";\nconst t = \'wow!.x\';\nsend("x as y");\nthrow new Error("bad (x as y)");';
  for (const lang of ['javascript', 'typescript']) {
    assert.deepEqual(said(js(body), lang), ['Writes a log or message: "is a?.b ok"', 'Sets s to "a(b as c)"', 'Sets t to "wow!.x"', 'Calls send (with "x as y")', 'Fails with Error: "bad (x as y)"']);
  }
});

test('F224, F250: what is done with a value after its TypeScript type stays', () => {
  const one = (stmt) => said(`function f(value: any, other: any) {\n  ${stmt}\n}\n`, 'typescript')[0];
  assert.equal(one('const x = value as number ?? 42;'), 'Sets x to value, or 42 when that has no value');
  assert.equal(one('const x = value as number + 1;'), 'Sets x to value plus 1');
  assert.equal(one('const x = value as number > 3;'), 'Works out x: whether value is more than 3');
  assert.equal(one('const x = value as string ? 1 : 2;'), 'Sets x to 1 if value is set, otherwise 2');
  assert.equal(one('go(value as number + 1);'), 'Calls go');
  for (const tail of ['?? 42', '+ 1', '* 2', '|| other', '&& other', 'instanceof Foo', 'in other']) assert.notEqual(one(`return value as number ${tail};`), 'Returns value', tail);
  assert.match(one('if (value as boolean && other) { go(value); }'), /^If value and other/);
  // A type that is only a type still goes away whole.
  for (const type of ['number', 'A | B', 'A & B', '() => number', 'Map<string, number[]>', "'a' | 'b'", 'typeof other[number]', '{ a: string }']) assert.equal(one(`return value as ${type};`), 'Returns value', type);
  // Taking this type away would change what is multiplied: the code is shown.
  assert.match(one('const x = value + other as number * 2;'), /^`/);
});

test('F017: a method called inside a callback is not a step of the outer chain', () => {
  const one = (stmt) => said(js(stmt), 'javascript')[0];
  assert.doesNotMatch(one('return items.map((x) => x.tags.some((t) => t.ok));'), /whether any/);
  assert.equal(one('return items.map((x) => x.tags);'), 'Returns one for each item in items');
  assert.equal(one('const r = items.map((x) => x.tags.filter((t) => t.ok));'), 'Works out r: one for each item in items');
  assert.equal(one('return items.filter((x) => x.tags.some((t) => t.ok));'), 'Returns the items in items that match');
  // Mapping only what a filter kept is not "one for each item".
  assert.doesNotMatch(one('return items.filter((x) => x.ok).map((x) => x.id);'), /^Returns one for each item in items$/);
  // What is done with the result is not dropped.
  assert.doesNotMatch(one('return items.map((x) => x.id)[0];'), /one for each/);
});

test('F042: "has no items" only where an empty list counts as no', () => {
  for (const lang of ['javascript', 'typescript']) {
    const s = said(js('if (!order.items) return fail(a);\nif (order.items) go(a);\nreturn b.c();'), lang);
    assert.ok(!s.some((x) => /has (?:no )?items/.test(x)), s.join('\n'));
    assert.match(s[0], /^If the order's items is not set$/);
  }
  assert.match(said(py('if not order.items:\n    go(a)'), 'python')[0], /^If order has no items$/);
});

test('F063: pop(i) removes what is at i, not the value i', () => {
  assert.ok(!said(py('items.pop(i)\nitems.pop(0)\norder.pop(key)'), 'python').some((s) => /Removes (?:i|0|key) from/.test(s)));
  assert.equal(said(py('order.pop(key)'), 'python')[0], 'Removes the item at key from order');
  assert.ok(!said(cls('void f(List<String> items, int i) {\n  items.remove(0);\n  items.remove(i);\n}'), 'java').some((s) => /Removes/.test(s) && !/item at/.test(s)));
});
