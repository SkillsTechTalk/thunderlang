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
