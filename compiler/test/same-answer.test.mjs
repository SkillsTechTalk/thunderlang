// The promise: a rule gives the same answer in Thunder's runtime and in the code made from it. This file runs
// both: the runtime (evaluateDecision), the generated JavaScript (the TypeScript target, in this process) and the
// generated Python (python3, when it is installed), over a grid of operators and values.
//
// Each value is handed to the generated code the way the runtime reads it: as its input's type (readInput in
// target-types.mjs). A plain decimal text given for a number input is that number on both sides.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { parseIntent } from '../src/parse.mjs';
import { evaluateDecision } from '../src/runtime.mjs';
import { runTests } from '../src/testing.mjs';
import { evalExpr } from '../src/expr.mjs';
import { inferInputTypes, inputNames, readInput } from '../src/target-types.mjs';
import { emitDecisionModule, runTypescriptTarget } from '../src/target-ts.mjs';
import { emitPythonModule, runPythonTarget, pythonAvailable } from '../src/target-py.mjs';

const HAVE_PY = pythonAvailable();
const MISSING = Symbol('missing');

// One decision per (inputs, condition): Yes when the condition holds, No otherwise.
const KINDS = {
  number: {
    inputs: [['x', 'y'], ['x: Number', 'y: Number']],
    conditions: ['x == 5', 'x != 5', 'x < 5', 'x <= 5', 'x > 5', 'x >= 5', '5 < x', 'x == y', 'x != y', 'x < y', 'x >= y',
      'x in [1, 5, 100]', 'not (x in [1, 5, 100])', 'x > 1 and x < 10', 'x < 1 or x > 10', 'not (x > 5)', 'not x > 5 or y == 5',
      'x + 1 == 6', 'x - y < 0', 'x * 2 >= y', 'x / 2 > 1', 'x % 2 == 0', '-x < -1', 'x + y * 2 > 12', '(x + y) * 2 > 12'],
    values: [5, 0, 1, 6, 100, -3, 17.5, 0.5, '5', '5.0', '1.0', '01', '-3', '17.5'],
    // Not numbers: none of these is 5, 16 or 100, above or below anything, or something to add to.
    others: [' 5 ', '1e2', '0x10', 'Infinity', '', 'five', 'constructor', '__proto__', 'toString', true, false, null, MISSING],
    y: [5, '5', 2.5],
  },
  text: {
    inputs: [['x: Text', 'y: Text'], ['x: String', 'y: String']],
    conditions: ['x == "5"', 'x != "5"', 'x == "1.0"', 'x == five', 'x == constructor', 'x != toString', 'x == y', 'x != y', 'x < y', 'x >= y',
      'x < "b"', 'x in ["5", "1.0", "01", five]', 'not (x in [__proto__, toString, constructor])', 'x == "" or x == " 5 "',
      'x == "1e2" or x == "0x10" or x == "Infinity"', 'not (x == y) and x != five'],
    values: ['5', '5.0', '1.0', '1', '01', ' 5 ', '1e2', '0x10', 'Infinity', '', 'five', 'constructor', '__proto__', 'toString', 'true', 5, 1, 17.5],
    others: [true, null, MISSING],
    y: ['5', '1', 'five', ''],
  },
  yesNo: {
    inputs: [['x', 'y'], ['x: Flag', 'y: Boolean']],
    conditions: ['x', 'not x', 'x and y', 'x or y', 'not x and not y', 'not (x or y)', 'x == true', 'x != true', 'x == false', 'x == y', 'x != y'],
    values: [true, false, 'true', 'false'],
    others: [null, MISSING],
    y: [true, false, 'true'],
  },
};
const kindType = { number: 'number', text: 'string', yesNo: 'bool' };

const decisions = [];
for (const [kind, k] of Object.entries(KINDS)) for (const inputs of k.inputs) for (const when of k.conditions) {
  decisions.push({ name: `D${decisions.length}`, kind, inputs, when });
}
const ast = parseIntent(['mission SameAnswer', ...decisions.flatMap((d) => [`decision ${d.name}`, '  inputs', ...d.inputs.map((i) => `    ${i}`),
  '  rule holds', `    when ${d.when}`, '    return Yes', '  default', '    return No'])].join('\n'));

// Every cell of the grid: the runtime's answer, and the arguments the generated code is called with.
const cells = [];
for (const d of decisions) {
  const dec = ast.decisions.find((x) => x.name === d.name);
  const types = inferInputTypes(ast, dec);
  // Without a declared type, how the rule uses an input says what it is; "x == y" alone says text, so it is left to the declared rows.
  if (types.x !== kindType[d.kind] || (/\by\b/.test(d.when) && types.y !== types.x)) { assert.ok(!d.inputs[0].includes(':'), d.when); continue; }
  const k = KINDS[d.kind];
  for (const x of [...k.values, ...k.others]) for (const y of k.y) {
    const given = x === MISSING ? { y } : { x, y };
    const args = inputNames(dec).map((n) => (Object.hasOwn(given, n) ? readInput(types[n], given[n]) : undefined));
    cells.push({ d, x, y, args, typed: k.values.includes(x), runtime: evaluateDecision(dec, given, { ast }).result });
  }
}
const label = (c) => `${c.d.inputs.join(', ')} | ${c.d.when} | x=${c.x === MISSING ? 'missing' : JSON.stringify(c.x)} y=${JSON.stringify(c.y)}`;

// The generated JavaScript, run in this process.
function javascriptAnswers() {
  const fns = new Function(`${emitDecisionModule(ast).replace(/^export /gm, '')}\nreturn { ${decisions.map((d) => d.name).join(', ')} };`)();
  return cells.map((c) => { try { return fns[c.d.name](...c.args); } catch (e) { return `threw ${e.name}`; } });
}

// The generated Python, run by python3: one process for the whole grid.
function pythonAnswers() {
  const lit = (v) => (v == null ? 'None' : typeof v === 'boolean' ? (v ? 'True' : 'False') : typeof v === 'number' ? String(v) : JSON.stringify(v));
  const program = ['import json', emitPythonModule(ast), 'out = []', 'def run(f, *a):', '    try: out.append(f(*a))', '    except Exception as e: out.append("threw " + type(e).__name__)',
    ...cells.map((c) => `run(${c.d.name}, ${c.args.map(lit).join(', ')})`), 'print(json.dumps(out))'].join('\n');
  const res = spawnSync('python3', ['-'], { input: program, encoding: 'utf8', timeout: 60000, maxBuffer: 64 * 1024 * 1024 });
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout);
}

// Where a target's own language decides differently and Thunder's runtime keeps the answer a person reads in the
// rule. Each is a difference in the language, not in the translation; `known` names it or returns null.
function known(c, target, answer) {
  const { when } = c.d;
  // Typed targets (C#, Java, Go, Rust) cannot be given a value of another type at all; JavaScript and Python can.
  if (!c.typed) {
    if (answer.startsWith('threw')) return 'Python raises when a value of the wrong type is ordered or added';
    if (target === 'python' && typeof c.x === 'boolean') return 'Python counts True as 1 and False as 0';
    if (target === 'javascript' && /[<>+*/%-]/.test(when)) return 'JavaScript reads a text or a yes/no in order or arithmetic as a number ("1e2" > 5, null < 5, true + 1)';
  }
  return null; // a value of its input's own type never differs
}

function compare(target, answers) {
  const unexplained = []; const reasons = new Map();
  cells.forEach((c, i) => {
    if (answers[i] === c.runtime) return;
    const why = known(c, target, String(answers[i]));
    if (why) reasons.set(why, (reasons.get(why) ?? 0) + 1);
    else unexplained.push(`${label(c)} | runtime ${c.runtime}, ${target} ${answers[i]}`);
  });
  assert.deepEqual(unexplained, [], `${unexplained.length} of ${cells.length} cases differ in ${target}`);
  return reasons;
}

test('the runtime and the generated JavaScript give the same answer over the grid', () => {
  const answers = javascriptAnswers();
  const reasons = compare('javascript', answers);
  assert.deepEqual([...reasons.keys()].sort(), ['JavaScript reads a text or a yes/no in order or arithmetic as a number ("1e2" > 5, null < 5, true + 1)']);
});

test('the runtime and the generated Python give the same answer over the grid', { skip: !HAVE_PY && 'python3 is not installed' }, () => {
  const answers = pythonAnswers();
  const reasons = compare('python', answers);
  assert.deepEqual([...reasons.keys()].sort(), ['Python counts True as 1 and False as 0', 'Python raises when a value of the wrong type is ordered or added']);
});

test('the runtime answers for a value that is not of its input\'s type as a person reads the rule', () => {
  const run = (when, x, inputs = ['x']) => evaluateDecision(parseIntent(['mission M', 'decision D', '  inputs', ...inputs.map((i) => `    ${i}`),
    '  rule holds', `    when ${when}`, '    return Yes', '  default', '    return No'].join('\n')).decisions[0], x === MISSING ? {} : { x }).result;
  for (const x of [' 5 ', '1e2', '0x10', 'Infinity', '', 'five', 'toString', true, null, MISSING]) {
    for (const when of ['x == 5', 'x == 16', 'x == 100', 'x > 3', 'x < 3', 'x >= 0', 'x + 0 == 5', 'x * 1 > 3', 'x in [5, 16, 100]']) {
      if (x === true && /[+*]/.test(when)) continue; // a yes counts as 1 in arithmetic, in JavaScript and Python too
      assert.equal(run(when, x), 'No', `${when} with ${String(x)}`);
    }
    assert.equal(run('x != 5', x), 'Yes', String(x));
  }
  // An input that was not given has no value: it is not a yes, and not the text of its own name.
  assert.equal(run('x', MISSING), 'No');
  assert.equal(run('not x', MISSING), 'Yes');
  assert.equal(run('x + 1 == 1', MISSING), 'No');
  assert.equal(run('x == x', MISSING, ['x: Text']), 'Yes');
  assert.equal(run('x == "x"', MISSING, ['x: Text']), 'No');
});

// ── The examples written in a mission ────────────────────────────────────────────────────────────────────────────

const mission = (inputs, when, givens) => parseIntent(['mission M', 'decision D', '  inputs', ...inputs.map((i) => `    ${i}`),
  '  rule holds', `    when ${when}`, '    return Yes', '  default', '    return No', 'test D',
  ...givens.flatMap((g, i) => [`  case c${i}`, `    given ${g}`, '    expect Yes'])].join('\n'));
// The answers for every example: [runtime, TypeScript, Python], each a list in the order the examples were written.
function answersOf(m) {
  const of = (run) => m.tests[0].cases.map((c) => { const r = run.results[`D / ${c.name}`]; return r.status === 'ok' ? r.value : r.kind; });
  return [runTests(m).results.map((r) => r.actual), of(runTypescriptTarget(m)), ...(HAVE_PY ? [of(runPythonTarget(m))] : [])];
}
const same = (m, expected, note) => { for (const got of answersOf(m)) assert.deepEqual(got, expected, note); };

test('an example value is read once, for the runtime and for every target', () => {
  // Plain decimals are numbers however they are written; 1e2, 0x10 and Infinity are text, so they are not 100 or 16.
  same(mission(['x'], 'x == 5 or x == 100 or x == 16', ['x 5', 'x 5.0', 'x +5', 'x 5.', 'x 05', 'x 100']), ['Yes', 'Yes', 'Yes', 'Yes', 'Yes', 'Yes']);
  same(mission(['x'], 'x == 5 or x == 100 or x == 16', ['x 1e2', 'x 0x10', 'x Infinity', 'x five']), ['No', 'No', 'No', 'No']);
  same(mission(['x'], 'x > 0.25', ['x .5', 'x 0.5', 'x -3', 'x 0.25']), ['Yes', 'Yes', 'No', 'No']);
  // Quotes say text and are not part of the value.
  same(mission(['region'], 'region == US', ['region US', 'region "US"', "region 'US'", 'region "us"']), ['Yes', 'Yes', 'Yes', 'No']);
  same(mission(['note'], 'note == ""', ['note ""', 'note "x"']), ['Yes', 'No']);
  same(mission(['on'], 'on', ['on true', 'on false']), ['Yes', 'No']);
  // An input the rule compares with text is text, even when its examples look like numbers: 02134 keeps its zero.
  same(mission(['zip'], 'zip == "02134"', ['zip 02134', 'zip "02134"', 'zip 2134']), ['Yes', 'Yes', 'No']);
  same(mission(['code'], 'code in ["1.0", "01", "5"]', ['code 1.0', 'code 01', 'code 5', 'code 1', 'code 5.0']), ['Yes', 'Yes', 'Yes', 'No', 'No']);
  same(mission(['zip: Text'], 'zip == "02134"', ['zip 02134', 'zip 2134']), ['Yes', 'No']);
  // A declared number given in quotes is still that number; two number inputs compare as numbers.
  same(mission(['a: Number', 'b: Number'], 'a == b', ['a "10.00", b 10', 'a 1.0, b 1', 'a 01, b 1', 'a 2, b 1']), ['Yes', 'Yes', 'Yes', 'No']);
  same(mission(['a', 'b'], 'a > b', ['a 10, b 9', 'a 9, b 10', 'a 10.0, b 10']), ['Yes', 'No', 'No']);
  // Two text inputs compare as written, in every target.
  same(mission(['a: Text', 'b: Text'], 'a == b', ['a 1.0, b 1', 'a 01, b 1', 'a 1, b 1']), ['No', 'No', 'Yes']);
  same(mission(['a: Text', 'b: Text'], 'a > b', ['a 10, b 9', 'a 9, b 10']), ['No', 'Yes']);
});

test('money examples: 10.00 and 10 are one amount in the runtime and in exact Money code', () => {
  same(mission(['total: Money', 'limit: Money'], 'total > limit', ['total 10.00, limit 10', 'total 10.01, limit 10.00', 'total 9, limit 10.00']), ['No', 'Yes', 'No']);
  same(mission(['total: Money', 'limit: Money'], 'total == limit', ['total 10.00, limit 10', 'total 10.10, limit 10.1', 'total 0.30, limit 0.3']), ['Yes', 'Yes', 'Yes']);
  same(mission(['total: Money'], 'total + 0.10 >= 10.00', ['total 9.90', 'total 9.89']), ['Yes', 'No']);
});

test('differences that remain, written down so a change to any of them is noticed', () => {
  // 1. A rule that compares a text input with a number (or a number input with quoted text) is a type error in a
  //    typed target. The runtime still reads the plain decimal text as its number; generated code does not.
  const [runtime, typescript] = answersOf(mission(['x: Text'], 'x == 5', ['x 5']));
  assert.deepEqual([runtime, typescript], [['Yes'], ['No']]);
  const [runtime2, typescript2] = answersOf(mission(['x: Number'], 'x == "5"', ['x 5']));
  assert.deepEqual([runtime2, typescript2], [['Yes'], ['No']]);
  // 2. Thunder numbers are decimals: the runtime adds them exactly; a target number is binary floating point.
  assert.deepEqual(answersOf(mission(['a', 'b'], 'a + b == 0.3', ['a 0.1, b 0.2'])).slice(0, 2), [['Yes'], ['No']]);
  // 3. Dividing by zero has no answer in the runtime, so nothing compared with it is true. JavaScript says Infinity.
  assert.deepEqual(answersOf(mission(['a', 'b'], 'a / b > 1', ['a 10, b 0'])).slice(0, 2), [['No'], ['Yes']]);
  // 4. The remainder of a negative number keeps its sign in the runtime, as in JavaScript, C#, Java, Go and Rust.
  //    Python's takes the sign of the divisor.
  assert.deepEqual(answersOf(mission(['a'], 'a % 2 == -1', ['a -3'])), [['Yes'], ['Yes'], ...(HAVE_PY ? [['No']] : [])]);
  // 5. An example that gives text for a number input ("1e2" where the other examples are numbers): the runtime
  //    reads text, which is not above 3; JavaScript reads it as 100.
  assert.deepEqual(answersOf(mission(['x'], 'x > 3', ['x 5', 'x 1e2'])).slice(0, 2), [['Yes', 'No'], ['Yes', 'Yes']]);
  // 6. With no decision around it (evalExpr), nothing says what type an input has: a plain decimal text next to a
  //    number is that number, and two texts are compared as written.
  assert.equal(evalExpr('x == y', { x: '5', y: 5 }), true);
  assert.equal(evalExpr('x > y', { x: '10', y: '9' }), false);
});

test('a field that was not given has no value: it is never its own name, which would read as a yes', () => {
  const answer = (inputs, when, given) => {
    const ast = parseIntent(`mission M\n  goal\n    G\n\ndecision D\n  inputs\n    ${inputs}\n  rule "r"\n    when ${when}\n    return Yes\n  default No\n`);
    return evaluateDecision(ast.decisions[0], given, { ast }).result;
  };
  for (const inputs of ['user', 'user.vip']) {
    for (const given of [{}, { user: {} }, { user: null }]) {
      assert.equal(answer(inputs, 'user.vip', given), 'No', JSON.stringify({ inputs, given }));
      assert.equal(answer(inputs, 'not user.vip', given), 'Yes');
      assert.equal(answer(inputs, 'user.vip == "user.vip"', given), 'No');
    }
    assert.equal(answer(inputs, 'user.vip', { user: { vip: true } }), 'Yes');
    assert.equal(answer(inputs, 'user.vip', { user: { vip: false } }), 'No');
  }
  // A dotted word whose first part is not an input is still a name to compare with.
  assert.equal(answer('status', 'status == Status.Active', { status: 'Status.Active' }), 'Yes');
});

test('an example can give a field by its path', () => {
  const ast = parseIntent('mission M\n  goal\n    G\n\ndecision D\n  inputs\n    user.vip\n  rule "r"\n    when user.vip\n    return Yes\n  default No\n\ntest D\n  case "a"\n    given user.vip true\n    expect Yes\n  case "b"\n    given user.vip false\n    expect No\n');
  assert.deepEqual(runTests(ast).results.map((r) => [r.actual, r.pass]), [['Yes', true], ['No', true]]);
});
