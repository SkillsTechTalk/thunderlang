#!/usr/bin/env node
// One comparison changed in a refund rule: "at most $100" becomes "less than $100", so a $100.00 refund is no longer
// approved. With three promises, every test passes and every promise is proven. `thunder prove --complete` shows the
// answer those promises leave open, and the fourth promise in examples/verification/RefundPromises.thunder catches it.
//
//   node examples/demos/refund-boundary.mjs            every step, and the tests in every installed language
//   node examples/demos/refund-boundary.mjs --quick    the same steps, without running the other languages
//
// It works in a temporary folder and changes nothing else. With Z3 on the PATH, the proofs cover every input;
// without it, they try edge cases, and the demo says so. Exit code 0: every step gave the result shown in
// examples/demos/README.md. 1: a step did not, and the demo says which.
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { has, indent, oneWay, thunder, whichThunder } from './thunder.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), STRONG = join(HERE, '../verification/RefundPromises.thunder');
const quick = process.argv.includes('--quick'), z3 = has('z3', '--version'), solver = z3 ? ['--solver', 'z3'] : [];
// With --quick, the tests run on the Thunder engine, so nothing but Node is needed. Without Z3, a promise that holds on
// every edge case is "Tested", not "Proven".
const engine = quick ? ['--engine', 'thunder'] : [], held = z3 ? 'Proven' : 'Tested', HELD = new RegExp(`✔ ${held}`, 'g');
const RIGHT = 'Give "approve" when amount is at most $100 and days is at most 30';
const WRONG = 'Give "approve" when amount is less than $100 and days is at most 30';

const problems = [];
let step = 0;
function show(title, args, cwd, expect) {
  const r = thunder(args, cwd);
  console.log(`\n${++step}. ${title}\n   $ thunder ${args.join(' ')}\n${indent(r.all, '     ')}`);
  const missing = expect.filter(([what, ok]) => !ok(r)).map(([what]) => what);
  if (missing.length) { problems.push(...missing.map((m) => `step ${step}: ${m}`)); console.log(`   ✘ Not as expected: ${missing.join('; ')}`); }
  else console.log(`   ✔ ${expect.map(([what]) => what).join('; ')}`);
  return r;
}
const exits = (code) => [`exit code ${code}`, (r) => r.status === code];
const says = (what, re) => [what, (r) => re.test(r.all)];

const dir = mkdtempSync(join(tmpdir(), 'thunder-refund-demo-'));
try {
  console.log(`Using ${whichThunder()}`);
  console.log(z3 ? 'Z3 is installed: the proofs cover every input.' : 'Z3 is not installed: the proofs try edge cases only, which can find a wrong answer but cannot rule one out. Install z3 to check every input.');
  const strong = readFileSync(STRONG, 'utf8');
  if (!strong.includes(RIGHT)) throw new Error(`${STRONG} no longer has the line this demo changes: ${RIGHT}`);
  writeFileSync(join(dir, 'RefundOneWay.thunder'), oneWay(strong).replace(RIGHT, WRONG));
  writeFileSync(join(dir, 'RefundPromises.thunder'), strong.replace(RIGHT, WRONG));
  console.log(`\nIn a temporary folder, both copies of the rule have the same one change:\n  - ${RIGHT}\n  + ${WRONG}`);

  show('With three promises, the changed rule passes every test.', ['test', 'RefundOneWay.thunder', ...engine], dir,
    [exits(0), says('3 tests pass', /3 tests: 3 passed, 0 failed/)]);
  if (!quick) show('In every installed language too.', ['test', 'RefundOneWay.thunder', '--all-targets'], dir,
    [exits(0), says('3 of 3 on the Thunder engine', /Thunder engine +3 of 3 tests pass/), ['no language disagrees', (x) => !/disagrees|differs|FAIL/.test(x.all)]]);
  show(z3 ? 'And every promise is proven.' : 'And every promise holds on every edge case.', ['prove', 'RefundOneWay.thunder', ...solver], dir,
    [exits(0), [`three promises ${held}`, (r) => (r.all.match(HELD) ?? []).length === 3], ['nothing violated', (r) => !/Violated/.test(r.all)]]);
  show('What do those promises leave open?', ['prove', 'RefundOneWay.thunder', '--complete', ...solver], dir,
    [exits(0), says('$100.00 on day 30 has two allowed answers', /More than one allowed answer[\s\S]*When amount is \$100\.00 and days is 30, refund gives "review"\. Your promises also allow "approve"\./)]);

  show('The fourth promise says what must be approved. The same change now fails a test...', ['test', 'RefundPromises.thunder', ...engine], dir,
    [exits(1), says('the $100.00 test fails', /FAIL {2}\$100\.00 is approved up to day 30/), says('the fourth promise is broken', /FAIL {2}Promise "every eligible refund is approved"/)]);
  show('...and the proof finds the input.', ['prove', 'RefundPromises.thunder', ...solver], dir,
    [exits(1), says('REFUND-4 violated at $100.00', /Violated {4}REFUND-4[\s\S]*Broken when amount is \$100\.00/)]);

  copyFileSync(STRONG, join(dir, 'RefundPromises.thunder'));
  console.log(`\nThe rule put back as it is in examples/verification/RefundPromises.thunder:\n  ${RIGHT}`);
  show(z3 ? 'All four promises are proven.' : 'All four promises hold on every edge case.', ['prove', 'RefundPromises.thunder', ...solver], dir,
    [exits(0), [`four promises ${held}`, (r) => (r.all.match(HELD) ?? []).length === 4], ['nothing violated', (r) => !/Violated/.test(r.all)]]);
  if (z3) show('The promises now decide every answer.', ['prove', 'RefundPromises.thunder', '--complete', ...solver], dir,
    [exits(0), says('one answer for every valid input', /One answer for every valid input/)]);
  else show('Edge cases find no input left open, but cannot show there is none: that needs Z3.', ['prove', 'RefundPromises.thunder', '--complete'], dir,
    [exits(3), says('not checked, with the reason', /Not checked[\s\S]*Only edge cases were tried/)]);
  if (quick) {
    show('The tests pass on the Thunder engine.', ['test', 'RefundPromises.thunder', ...engine], dir, [exits(0), says('7 tests pass', /7 tests: 7 passed, 0 failed/)]);
  } else {
    const r = show('The tests pass, and every installed language gives the same answers.', ['test', 'RefundPromises.thunder', '--all-targets'], dir,
      [exits(0), says('7 of 7 on the Thunder engine', /Thunder engine +7 of 7 tests pass/), ['no language disagrees', (x) => !/disagrees|differs|FAIL/.test(x.all)]]);
    const ran = (r.all.match(/agrees \(7 tests ran\)/g) ?? []).length, skipped = (r.all.match(/not installed/g) ?? []).length;
    console.log(`   ${ran} languages ran the tests${skipped ? `; ${skipped} not installed here, so not checked` : ''}.`);
  }
} finally { rmSync(dir, { recursive: true, force: true }); }

if (problems.length) { console.log(`\n✘ ${problems.length} result(s) were not as expected:\n${problems.map((p) => `  ${p}`).join('\n')}`); process.exit(1); }
console.log(`\n✔ Every step gave the expected result${z3 ? '' : ' (edge cases only: Z3 was not found)'}.`);
