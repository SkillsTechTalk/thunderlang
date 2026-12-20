// What a `!` or a `not` applies to is kept when code is read, said, and edited.
//
//   !status === "cancelled"      `!` holds `status` alone: a yes/no is compared with a text (never true)
//   !(status === "cancelled")    the whole comparison is negated: status is not "cancelled"
//
// The two were read as the same rule. Here each reading is checked against the code itself: the fixed JavaScript
// below is run (never code a person pasted), and Thunder's reading must agree with what ran.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { readCode, toThunderCondition, conditionLimit, sayCondition } from '../src/read.mjs';
import { writeRule } from '../src/write.mjs';
import { evalExpr } from '../src/expr.mjs';
import { thunderModel, modelText } from '../src/model.mjs';

const BARE = 'function shipping(status) {\n  if (!status === "cancelled") return "free";\n  return "paid";\n}\n';
const GROUPED = BARE.replace('!status === "cancelled"', '!(status === "cancelled")');
const run = (source, call, given) => runInNewContext(`${source}\n${call}`, { ...given }, { timeout: 1000 });
const shipping = (source, status) => run(source, 'shipping(statusInput)', { statusInput: status });
const first = (source, language = 'javascript') => readCode(source, { language }).items[0];
const STATUSES = ['active', 'cancelled', 'on hold', 'pending', ''];

test('the code itself: the two conditions give different answers', () => {
  assert.deepEqual(STATUSES.map((s) => shipping(BARE, s)), ['paid', 'paid', 'paid', 'paid', 'paid']);
  assert.deepEqual(STATUSES.map((s) => shipping(GROUPED, s)), ['free', 'paid', 'free', 'free', 'free']);
});

test('!(status === "cancelled") is read as a rule, and the rule answers as the code does', () => {
  const d = first(GROUPED);
  assert.equal(d.kind, 'decision');
  assert.equal(d.completeness.level, 'explained');
  assert.deepEqual(d.rules.map((r) => [r.when, r.result]), [['not status == "cancelled"', 'free']]);
  assert.equal(d.says, 'If status is not "cancelled", the answer is free. Otherwise, the answer is paid.');
  for (const s of STATUSES) assert.equal(evalExpr(d.rules[0].when, { status: s }) ? d.rules[0].result : d.otherwise.result, shipping(GROUPED, s), s);
});

test('!status === "cancelled" is not read as "status is not cancelled": the line and the reason are given', () => {
  const f = first(BARE);
  assert.notEqual(f.kind, 'decision', 'no rule is made from a condition Thunder cannot say');
  assert.equal(f.thunder, undefined);
  assert.equal(f.completeness.level, 'partly explained');
  const stopped = f.unread.find((u) => u.line === 2);
  assert.match(stopped.text, /!status === "cancelled"/);
  assert.match(stopped.reason, /`!` applies to `status` alone, before the comparison/);
  assert.match(stopped.reason, /brackets: `!\(…\)`/);
  // Its step shows the condition as code, never in words that read as the other condition.
  assert.equal(f.steps[0].says, 'If `!status === "cancelled"`');
  assert.doesNotMatch(JSON.stringify(f), /status is not/);
  const m = thunderModel([{ path: 'rule.js', source: BARE }]);
  assert.match(modelText(m, m.members[0].id), /Ask: `!status === "cancelled"`\? \(code, not explained\)/);
});

test('the same holds for other names, values, and languages', () => {
  const cases = [
    ['javascript', 'function tier(plan) {\n  if (!plan == "trial") return "bill";\n  return "skip";\n}\n', /`!` applies to `plan` alone/],
    ['typescript', 'function fee(kind: string): string {\n  return !kind !== "gift" ? "charge" : "none";\n}\n', /`!` applies to `kind` alone/],
    ['php', '<?php\nfunction tier($plan) {\n  if (!$plan == "trial") return "bill";\n  return "skip";\n}\n', /`!` applies to `plan` alone/],
    ['ruby', 'def tier(plan)\n  return "bill" if !plan == "trial"\n  "skip"\nend\n', /`!` applies to `plan` alone/],
    ['javascript', 'function late(days) {\n  if (!days > 30) return "ok";\n  return "late";\n}\n', /`!` applies to `days` alone/],
  ];
  for (const [language, source, why] of cases) {
    const f = first(source, language);
    assert.notEqual(f.kind, 'decision', source);
    assert.ok(f.unread.some((u) => why.test(u.reason)), `${language}: ${JSON.stringify(f.unread)}`);
  }
});

test('a yes/no compared with a yes/no keeps its grouping, in every language that writes `!`', () => {
  // (!ready) == done, as each language groups it. Checked against the JavaScript, run on all four cases.
  const js = 'function next(ready, done) {\n  if (!ready == done) return "go";\n  return "wait";\n}\n';
  const sources = {
    javascript: js,
    csharp: 'class A {\n  static string Next(bool ready, bool done) {\n    if (!ready == done) return "go";\n    return "wait";\n  }\n}\n',
    java: 'class A {\n  static String next(boolean ready, boolean done) {\n    if (!ready == done) return "go";\n    return "wait";\n  }\n}\n',
    go: 'package a\nfunc next(ready bool, done bool) string {\n\tif !ready == done {\n\t\treturn "go"\n\t}\n\treturn "wait"\n}\n',
    rust: 'fn next(ready: bool, done: bool) -> &\'static str {\n    if !ready == done { return "go"; }\n    "wait"\n}\n',
    kotlin: 'fun next(ready: Boolean, done: Boolean): String {\n    if (!ready == done) return "go"\n    return "wait"\n}\n',
    swift: 'func next(ready: Bool, done: Bool) -> String {\n    if !ready == done { return "go" }\n    return "wait"\n}\n',
  };
  for (const [language, source] of Object.entries(sources)) {
    const d = first(source, language);
    assert.equal(d.kind, 'decision', language);
    assert.equal(d.rules[0].when, '(not ready) == done', language);
    assert.equal(sayCondition(d.rules[0].when), '(not ready) is done', language);
    for (const ready of [true, false]) for (const done of [true, false]) {
      assert.equal(evalExpr(d.rules[0].when, { ready, done }) ? 'go' : 'wait', run(js, 'next(a, b)', { a: ready, b: done }), `${language} ${ready} ${done}`);
    }
  }
});

test('the word `not` is looser than a comparison, as in Thunder; Ruby and PHP words are looser than their signs', () => {
  assert.equal(first('def shipping(status):\n    if not status == "cancelled":\n        return "free"\n    return "paid"\n', 'python').rules[0].when, 'not status == "cancelled"');
  assert.equal(first('def pick(a, b, c):\n    if a or b and c:\n        return "x"\n    return "y"\n', 'python').rules[0].when, 'a or (b and c)');
  // Ruby: `and` and `or` have one strength, from the left; `not` is looser than `&&`.
  assert.equal(first('def pick(a, b, c)\n  return "x" if a or b and c\n  "y"\nend\n', 'ruby').rules[0].when, '(a or b) and c');
  assert.equal(first('def pick(a, b)\n  return "x" if not a && b\n  "y"\nend\n', 'ruby').rules[0].when, 'not (a and b)');
  assert.equal(first('def shipping(status)\n  return "free" unless status == "cancelled"\n  "paid"\nend\n', 'ruby').rules[0].when, 'not status == "cancelled"');
  // PHP: `and` is looser than `||`.
  assert.equal(first('<?php\nfunction pick($a, $b, $c) {\n  if ($a || $b and $c) return "x";\n  return "y";\n}\n', 'php').rules[0].when, '(a or b) and c');
});

test('other groupings: kept when Thunder can say them, refused with a reason when it cannot', () => {
  const kept = [
    ['!a && b', 'not a and b'], ['!a || b && c', 'not a or (b and c)'], ['a || b && c', 'a or (b and c)'], ['(a || b) && c', '(a or b) and c'],
    ['!(a > 1) == b', '(not a > 1) == b'], ['a == !b', 'a == (not b)'], ['a && !b == c', 'a and (not b) == c'], ['!a.equals(b)', 'not a == b'],
    ['x.equals("a") == false', '(x == "a") == false'], ['!!a', 'a'], ['not not a == b', 'a == b'], ['status !== "cancelled"', 'status != "cancelled"'],
  ];
  for (const [code, when] of kept) assert.equal(toThunderCondition(code), when, code);
  // The JavaScript, run: each kept reading answers as the code does for every yes/no input.
  for (const [code, when] of kept.slice(0, 4)) for (const a of [true, false]) for (const b of [true, false]) for (const c of [true, false]) {
    assert.equal(!!evalExpr(when, { a, b, c }), !!run('', code, { a, b, c }), `${code} ${a} ${b} ${c}`);
  }
  const refused = [
    ['!a > b', /`!` applies to `a` alone/], ['!a < 3 && !(b)', /`!` applies to `a` alone/], ['"x" == !a', /compared with "x"/], ['!(a && b) === "x"', /what follows it alone/],
    ['!!a == b', /`!!` turns `a` into a yes or no/], ['x == 1 or 2', /2 stands alone beside `or`/], ['a and "yes"', /"yes" stands alone beside `and`/],
  ];
  for (const [code, why] of refused) { assert.equal(toThunderCondition(code), null, code); assert.match(conditionLimit(code), why, code); }
  // Not conditions Thunder reads at all, as before: nothing is guessed, and no special reason is claimed.
  for (const code of ['!a in obj', '-x ** 2', 'a ? b : c', 'a & b', 'a | b', 'a ^ b', 'a ?? b', '1 < x < 5', 'a == b == c', 'typeof a === "string"']) {
    assert.equal(toThunderCondition(code), null, code);
    assert.equal(conditionLimit(code), null, code);
  }
});

test('steps: a comparison of a yes/no is shown as code, not as words that read like a range or a negation', () => {
  const says = (source, language) => first(source, language).steps[0].says;
  assert.equal(says('function f(x) {\n  if (1 < x < 5) {\n    notify(x);\n  }\n  save(x);\n}\n', 'javascript'), 'If `1 < x < 5`');
  // Python really chains: the same text there is "x is more than 1 and less than 5".
  assert.equal(says('def f(x):\n    if 1 < x < 5:\n        notify(x)\n    save(x)\n', 'python'), 'If x is more than 1 and less than 5');
  assert.equal(says('def f(x):\n    if x == 1 or 2:\n        notify(x)\n    save(x)\n', 'python'), 'If `x == 1 or 2`');
  assert.equal(says('function f(status) {\n  if (!status === "cancelled") {\n    notify(status);\n  }\n  save(status);\n}\n', 'javascript'), 'If `!status === "cancelled"`');
  assert.equal(says('function f(status) {\n  if (!(status === "cancelled")) {\n    notify(status);\n  }\n  save(status);\n}\n', 'javascript'), 'If status is not "cancelled"');
});

test('thunder write: the condition Thunder cannot say is not edited, and the reason names the line', () => {
  const edit = writeRule({ source: BARE, language: 'javascript', decision: 'shipping', rule: 1, when: 'not status == "on hold"' });
  assert.equal(edit.ok, false);
  assert.equal(edit.source, BARE, 'nothing changed');
  assert.match(edit.problems.join(' '), /Line 2 of shipping was not read as a rule/);
  assert.match(edit.problems.join(' '), /`!` applies to `status` alone/);
  // What the edit would have done, run for real: changing only the text changes no answer at all.
  const edited = BARE.replace('"cancelled"', '"on hold"');
  assert.deepEqual(STATUSES.filter((s) => shipping(BARE, s) !== shipping(edited, s)), []);
});

test('thunder write: the grouped condition is edited, and the preview names exactly the answers that change', () => {
  const edit = writeRule({ source: GROUPED, language: 'javascript', decision: 'shipping', rule: 1, when: 'not status == "on hold"' });
  assert.equal(edit.ok, true, JSON.stringify(edit.problems));
  // Only the text changed. (This exact, fixed result is what is run below.)
  assert.equal(edit.source, GROUPED.replace('"cancelled"', '"on hold"'));
  assert.deepEqual(edit.change, [{ line: 2, column: 20, before: '"cancelled"', after: '"on hold"' }]);
  assert.deepEqual(edit.cases.changed, [
    { inputs: { status: 'cancelled' }, before: 'paid', after: 'free' },
    { inputs: { status: 'on hold' }, before: 'free', after: 'paid' },
  ]);
  // The code, run before and after on the same inputs and on ones the preview did not try: the same two change.
  const real = STATUSES.filter((s) => shipping(GROUPED, s) !== shipping(edit.source, s)).map((s) => ({ inputs: { status: s }, before: shipping(GROUPED, s), after: shipping(edit.source, s) }));
  assert.deepEqual(real, edit.cases.changed);
  // The preview is worked out from the reading, and says so.
  assert.equal(edit.cases.basis, 'reading');
  assert.match(edit.cases.note, /Worked out from Thunder's reading of the rule before and after: the code itself was not run\./);
  assert.match(edit.cases.note, /not every possible input/);
});

test('thunder write: other values and a moved limit, checked against the code', () => {
  const source = 'function fee(plan, seats) {\n  if (!(plan === "trial")) return "bill";\n  if (seats > 5) return "quote";\n  return "skip";\n}\n';
  const call = (src, plan, seats) => run(src, 'fee(p, s)', { p: plan, s: seats });
  const edit = writeRule({ source, language: 'javascript', decision: 'fee', rule: 1, when: 'not plan == "team"' });
  assert.equal(edit.ok, true, JSON.stringify(edit.problems));
  assert.equal(edit.source, source.replace('"trial"', '"team"'));
  for (const c of edit.cases.changed) {
    assert.equal(call(source, c.inputs.plan, c.inputs.seats), c.before, JSON.stringify(c));
    assert.equal(call(edit.source, c.inputs.plan, c.inputs.seats), c.after, JSON.stringify(c));
  }
  assert.ok(edit.cases.changed.length > 0);
  // No input left out: every plan and seat count tried here that really changes is in the preview.
  const plans = ['trial', 'team', 'solo'], seats = [4, 5, 6];
  const real = plans.flatMap((p) => seats.filter((s) => call(source, p, s) !== call(edit.source, p, s)).map((s) => `${p}/${s}`)).sort();
  assert.deepEqual(edit.cases.changed.map((c) => `${c.inputs.plan}/${c.inputs.seats}`).filter((k) => plans.includes(k.split('/')[0]) && seats.includes(Number(k.split('/')[1]))).sort(), real);
});
