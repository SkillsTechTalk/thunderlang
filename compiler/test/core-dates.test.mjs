// Steps on the calendar: 3 days after due, 1 month before due, days from start to due, and a date's day, month, year, and weekday.
// The expected answers come from JavaScript's own calendar, not from any of Thunder's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileCore } from '../src/core/index.mjs';
import { formatCore } from '../src/core/format.mjs';
import { testEverywhere } from '../src/core/everywhere.mjs';
import { runBoth } from './core-engines.mjs';

const DAY = 86400000, at = (y, m, d) => { const t = new Date(0); t.setUTCFullYear(y, m - 1, d); return t; }, iso = (t) => `${String(t.getUTCFullYear()).padStart(4, '0')}-${t.toISOString().slice(-19, -14).replace(/^-/, '')}`;
const WORDS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const move = (t, n, unit) => {
  if (unit === 'day' || unit === 'week') return new Date(+t + n * (unit === 'week' ? 7 : 1) * DAY);
  const first = at(t.getUTCFullYear(), t.getUTCMonth() + 1 + n * (unit === 'year' ? 12 : 1), 1), last = at(first.getUTCFullYear(), first.getUTCMonth() + 2, 0).getUTCDate();
  return at(first.getUTCFullYear(), first.getUTCMonth() + 1, Math.min(t.getUTCDate(), last));
};
let seed = 7; const whole = (a, b) => { seed = (seed * 1103515245 + 12345) % 2147483648; return a + Math.floor(seed / 2147483648 * (b - a + 1)); };

test('300 steps between the years 1600 and 2400, month ends and leap days among them: the calendar\'s answer on the engine and in every language', { timeout: 600000 }, () => {
  const lines = [], special = [[2027, 1, 31], [2028, 2, 29], [2000, 2, 29], [1900, 2, 28], [2100, 3, 1], [2026, 12, 31], [1600, 2, 29]];
  for (let i = 0; i < 300; i++) {
    const [y, m, d] = i < 140 ? special[i % special.length] : [whole(1600, 2400), whole(1, 12), whole(1, 28)], from = at(y, m, d), unit = ['day', 'week', 'month', 'year'][i % 4], n = whole(0, unit === 'year' ? 150 : 400), back = whole(0, 1) === 1, to = move(from, back ? -n : n, unit);
    lines.push(`  Expect ${n} ${unit}${n === 1 ? '' : 's'} ${back ? 'before' : 'after'} date "${iso(from)}" to be date "${iso(to)}"`, `  Expect days from date "${iso(from)}" to date "${iso(to)}" to be ${Math.round((to - from) / DAY)}`, `  Set there to date "${iso(to)}"`, `  Expect "{there's weekday} {there's day} {there's month} {there's year}" to be "${WORDS[to.getUTCDay()]} ${to.getUTCDate()} ${to.getUTCMonth() + 1} ${to.getUTCFullYear()}"`);
  }
  const dir = mkdtempSync(join(tmpdir(), 'thunder-dates-')), file = join(dir, 'dates.thunder');
  try {
    writeFileSync(file, `Test "the calendar":\n${lines.join('\n')}\n`);
    const r = testEverywhere({ root: null, single: file, cwd: dir }); assert.deepEqual([r.problems, r.tests?.failed], [undefined, []]);
    for (const t of r.targets) assert.ok(['agrees', 'not installed'].includes(t.state), `${t.name}: ${t.state} ${t.why ?? ''} ${JSON.stringify(t.differences ?? '')}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('counting from the first date keeps the 31st; a step from the last answer loses it', () => {
  const r = runBoth('Set start to date "2027-01-31"\nFor each n from 1 to 3:\n  Say n months after start\nSet due to start\nRepeat 3 times:\n  Set due to 1 month after due\n  Say due\nSay 1 day after 1 month after start\nSay (1 + 1) weeks before start\n');
  assert.deepEqual((r.out ?? r.stdout).trim().split('\n'), ['2027-02-28', '2027-03-31', '2027-04-30', '2027-02-28', '2027-03-28', '2027-04-28', '2027-03-01', '2027-01-17']);
});
test('what doesn\'t fit is said before it runs, and the words stay free for your own names', () => {
  const problems = (src) => compileCore(src, { file: 'm.thunder' }).diagnostics.map((d) => `${d.code} ${d.message}`);
  assert.match(problems('Say 3 days after 5\n')[0], /^TC305 "days after" needs a date/); assert.match(problems('Say 1.5 months after today\n')[0], /^TC305 "months after" moves by a whole number/);
  assert.match(problems('Set due to today\nSay due\'s hour\n')[0], /^TC206 A date has no field "hour"/); assert.match(problems('Say days from today to "x"\n')[0], /^TC305 "days from … to …" needs two dates/);
  assert.deepEqual(problems('Set days to 3\nSet month to 2\nSay days + month\nSay days days after date "2027-01-01"\n'), []);
  const src = 'Set due to date "2027-01-31"\nSay 3 days after due\nSay days from due to today\n'; assert.equal(formatCore(src).text ?? formatCore(src), src);
});
test('"list of whole numbers" and "list of dates" name a kind, and a date\'s parts work when its kind is only known while it runs', () => {
  const r = runBoth('To add up with counts as list of whole numbers:\n  Give the sum of counts\n\nTo latest with days as list of dates:\n  Give the largest of days\n\nSay add up with [1, 2, 3]\nSay latest with [date "2027-01-31", date "2026-12-19"]\nSet bill to {"due": date "2028-02-29"}\nSay bill\'s due\'s weekday\n');
  assert.deepEqual((r.out ?? r.stdout).trim().split('\n'), ['6', '2027-01-31', 'Tuesday']);
});
test('several of a record are named the way people name them: a list of Activities, Boxes, Orders', () => {
  const r = runBoth('An Activity has:\n  Quantity is whole number\n\nA Box has:\n  Size is whole number\n\nTo total with activities as list of Activities, boxes as list of Boxes:\n  Give (the sum of quantities from activities) + (the sum of sizes from boxes)\n\nSay total with [an Activity with Quantity 2, an Activity with Quantity 3] and [a Box with Size 4]\n');
  assert.deepEqual((r.out ?? r.stdout).trim().split('\n'), ['9']);
});
test('a call compared without parentheses is said once, with the way to write it', () => {
  const d = compileCore('To rank with size as whole number:\n  Give size * 2\n\nWhen rank with 3 is more than 5:\n  Say "big"\n', { file: 'm.thunder' }).diagnostics;
  assert.deepEqual(d.map((x) => [x.code, x.line]), [['TC303', 4]]); assert.match(d[0].hint, /\(rank with …\) is more than 3/);
});
test('"is passed" means the alternative, even when a value of your own is called passed', () => {
  const r = runBoth('An Outcome is one of:\n  Passed\n  Skipped\n\nTo tally with outcomes as list of Outcomes:\n  Set passed to 0\n  Set skipped to no\n  For each outcome in outcomes:\n    Increase passed by 1 when outcome is passed\n    Set skipped to yes when outcome is not passed\n  Give "{passed} {skipped}"\n\nTo good with outcome as Outcome:\n  Give outcome is passed\n\nSay tally with [a passed Outcome, a skipped Outcome, a passed Outcome]\nSay good with a skipped Outcome\n');
  assert.deepEqual((r.out ?? r.stdout).trim().split('\n'), ['2 yes', 'no']);
  // A value of the same kind is still the value.
  const own = runBoth('An Outcome is one of:\n  Passed\n  Skipped\n\nTo same with outcome as Outcome, passed as Outcome:\n  Give outcome is passed\n\nSay same with (a skipped Outcome) and (a skipped Outcome)\n');
  assert.equal((own.out ?? own.stdout).trim(), 'yes');
  assert.match(compileCore('An Outcome is one of:\n  Passed\n  Failed\n\nTo good with outcome as Outcome:\n  Give outcome is done\n', { file: 'm.thunder' }).diagnostics[0].message, /^An Outcome is passed or failed; "done" isn't one of them/);
});
test('does not start with, does not end with', () => {
  const r = runBoth('Set code to "0123"\nSay code does not start with "0"\nSay code does not end with "0" and code starts with "0"\n');
  assert.deepEqual((r.out ?? r.stdout).trim().split('\n'), ['no', 'yes']);
});
