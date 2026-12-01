// A statement that comes again in a file is worked out once: its words must still follow the function it is in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCode } from '../src/read.mjs';

const steps = (src, language) => Object.fromEntries(readCode(src, { language }).items.map((i) => [i.name, (i.steps ?? []).map((s) => s.says)]));
const alone = (src, language) => Object.values(steps(src, language))[0];

test('the same statements in functions with different inputs read as they do alone', () => {
  const cases = {
    javascript: ['function a(req, res, next) {\n  if (request.body.x) { go(); }\n  next();\n  next(err);\n}', 'function b(next) {\n  if (request.body.x) { go(); }\n  next();\n  next(err);\n}', 'function c(request) {\n  if (request.body.x) { go(); }\n  next();\n  next(err);\n}'],
    typescript: ['function a(req: Request, res: Response, next: NextFunction) {\n  next();\n  const x = request.headers.y;\n}', 'function b(request: Order) {\n  next();\n  const x = request.headers.y;\n}'],
    go: ['func a(n int) {\n\tfor i := range n {\n\t\tgo1(i)\n\t}\n}', 'func b(n []string) {\n\tfor i := range n {\n\t\tgo1(i)\n\t}\n}'],
    cpp: ['void A::a(int size) {\n  this->size = size;\n  run();\n}', 'void A::b() {\n  this->size = size;\n  run();\n}'],
    ruby: ['def a(x)\n  halt 404\n  x\nend', 'def b\n  halt 404\n  1\nend'],
  };
  for (const [language, fns] of Object.entries(cases)) {
    const head = language === 'go' ? 'package p\n' : '';
    for (const order of [fns, [...fns].reverse()]) {
      const together = Object.values(steps(head + order.join('\n\n'), language));
      order.forEach((f, i) => assert.deepEqual(together[i], alone(head + f, language), `${language}: ${f.split('\n')[0]}`));
    }
  }
});

test('a function read on its own and inside another reads the same both times, and again after another file', () => {
  const src = 'function outer(a) {\n  function inner(b) {\n    if (b > 1) { return run(b); }\n    items.push(b);\n    return null;\n  }\n  items.push(b);\n  return inner(a);\n}';
  const first = JSON.stringify(readCode(src, { language: 'javascript' }));
  readCode('def f(b):\n    items.append(b)\n    return None\n', { language: 'python' });
  assert.equal(JSON.stringify(readCode(src, { language: 'javascript' })), first);
});

test('a file on one long line is read in one pass', () => {
  const one = (n) => `(function(){${Array.from({ length: n }, (_, i) => `function f${i}(a,b){if(a>${i}){return b}go(a);return a+b}`).join('')}})();`;
  const cpu = (n) => Math.min(...[0, 1, 2].map(() => { const t = process.cpuUsage(); readCode(one(n), { language: 'javascript' }); return process.cpuUsage(t).user / 1000; }));
  readCode(one(50), { language: 'javascript' });
  const a = cpu(150), b = cpu(300);
  assert.ok(b < a * 4 + 60, `150 functions took ${Math.round(a)} ms and 300 took ${Math.round(b)} ms`);
});
