// A review stays quiet about a rule that was only written differently, and never about one that answers differently.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { thunderReview } from '../src/review.mjs';
import { reviewClaims } from '../src/review-claims.mjs';
import { sameAnswers, declaredKinds } from '../src/review-same.mjs';
import { CHANGES } from '../../thunderbench/changes.mjs';

const review = (path, a, b, also = []) => thunderReview([{ path, source: a }, ...also], [{ path, source: b }, ...also], { claims: reviewClaims, same: sameAnswers });
const loud = (r) => r.items.filter((i) => i.severity !== 'form');

test('every change that answers differently is shown, every safe edit is quiet (thunderbench/changes.mjs)', () => {
  for (const c of CHANGES) { const r = review(c.path ?? 'rule.py', c.before, c.after, c.also); assert.equal(loud(r).length === 0, !!c.same, `${c.id}: ${JSON.stringify(r.items.map((i) => i.says))}`); }
});

test('the quiet line says what was looked at, and shows the code', () => {
  const c = CHANGES.find((x) => x.id === 'not-moved-in'), [i] = review('rule.py', c.before, c.after).items;
  assert.match(i.says, /^Written differently, with the same answers\. Every limit .* covers every input of the kinds it declares\.$/); assert.ok(i.evidence.before && i.evidence.after);
});

const py = (body, head = 'def f(a: int, b: bool) -> str:') => `${head}\n${body.split('\n').map((l) => `    ${l}`).join('\n')}\n`;
test('not quiet when something besides the answer can differ, or when it can\'t be settled', () => {
  const x = py('if a > 1 and b:\n    return "x"\nreturn "y"'), y = py('if b and 1 < a:\n    return "x"\nreturn "y"');
  assert.deepEqual(loud(review('f.py', x, y)), []);
  assert.ok(loud(review('f.py', `@admin_only\n${x}`, y)).length, 'a decorator taken off');
  assert.ok(loud(review('f.py', x, y.replace('a: int, b: bool', 'b: bool, a: int'))).length, 'inputs in another order');
  assert.ok(loud(review('f.py', x, y.replace('a: int', 'a: int = 5'))).length, 'a default added');
  assert.equal(sameAnswers('f.py', py('return a', 'def f(a):'), py('return (a)', 'def f(a):'), 'f'), null, 'no kinds declared: not settled');
  assert.equal(sameAnswers('f.py', py('if a > c:\n    return 1\nreturn 2', 'def f(a: int, c: int):'), py('if c < a:\n    return 1\nreturn 2', 'def f(a: int, c: int):'), 'f'), null, 'two inputs compared with each other: not settled here');
  assert.ok(loud(review('f.py', py('log(a)\nreturn "x"'), py('return "x"'))).length, 'a call taken out');
});

test('limits between whole numbers: the same for int, not for float', () => {
  const f = (kind, cond) => py(`if ${cond}:\n    return "x"\nreturn "y"`, `def f(a: ${kind}) -> str:`);
  assert.equal(sameAnswers('f.py', f('int', 'a > 100'), f('int', 'a >= 101'), 'f').same, true); assert.equal(sameAnswers('f.py', f('float', 'a > 100'), f('float', 'a >= 101'), 'f').same, false);
  assert.equal(sameAnswers('f.py', f('float', 'a > 100'), f('float', 'a > 100.00000005'), 'f').same, false);
  assert.equal(sameAnswers('f.py', f('float', 'a > 1e-9'), f('float', 'a > 0'), 'f'), null, 'a number written as 1e-9: not settled');
  assert.deepEqual(declaredKinds('def f(a: int, b: str = "x", c: list[int], d, *, e: bool): pass', 'f', 'python'), { a: 'whole number', b: 'text', e: 'yes/no' });
  assert.deepEqual(declaredKinds('export const f = (a: number, b?: string, c: { d: number }) => a;', 'f', 'typescript'), { a: 'number' });
});

test('against trying everything: 400 random pairs of small rules, never "same" when some input differs', () => {
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const atom = () => [`a ${['>', '>=', '<', '<=', '==', '!='][rnd(6)]} ${rnd(4)}`, 'b', 'not b'][rnd(3)], cond = () => [atom(), `${atom()} and ${atom()}`, `${atom()} or ${atom()}`, `not (${atom()} and ${atom()})`][rnd(4)];
  const rule = () => ({ c: [cond(), cond()], r: [rnd(3), rnd(3), rnd(3)] }), src = (x) => py(`if ${x.c[0]}:\n    return ${x.r[0]}\nif ${x.c[1]}:\n    return ${x.r[1]}\nreturn ${x.r[2]}`, 'def f(a: int, b: bool) -> int:');
  const run = (x, a, b) => { const t = (c) => Function('a', 'b', `return ${c.replaceAll(' and ', ' && ').replaceAll(' or ', ' || ').replaceAll('not ', '!')}`)(a, b); return t(x.c[0]) ? x.r[0] : t(x.c[1]) ? x.r[1] : x.r[2]; };
  let same = 0, settled = 0;
  for (let i = 0; i < 400; i++) {
    const x = rule(), y = i % 2 ? rule() : { ...x, c: [x.c[0], cond()] }; let equal = true; for (let a = -2; a < 7; a++) for (const b of [true, false]) if (run(x, a, b) !== run(y, a, b)) equal = false;
    const r = sameAnswers('f.py', src(x), src(y), 'f'); if (!r) continue; settled++; if (r.same) same++; assert.equal(r.same, equal, `${src(x)}\n${src(y)}`);
  }
  assert.ok(settled > 350 && same > 20, `${settled} settled, ${same} the same`);
});
