// One amount reader for the whole site: a box never answers for an amount it did not understand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAmount } from './amount.mjs';
import { centsOf, whyNot } from '../components/one-amount/amounts.mjs';

test('amounts as people write them are read as the number they mean', () => {
  for (const [text, value] of [['1000', 1000], ['1,000', 1000], ['$250', 250], ['1,234.50', 1234.5], ['$1,234,567.89', 1234567.89], [' 99.5 ', 99.5], ['0', 0], ['-5', -5], ['-$5', -5], ['.5', 0.5], ['5.', 5], ['007', 7]]) {
    const r = readAmount(text); assert.equal(r.ok, true, text); assert.equal(r.value, value, text);
  }
  assert.equal(readAmount('1,234.50').cents, 123450); assert.equal(readAmount('0.07').cents, 7); assert.equal(readAmount('-0.1').cents, -10);
});

test('anything else is not read, and the reason says what to type', () => {
  for (const text of ['1,23', '1,0000', '12,34,567', ',5', '1,000,00', '1.234,5', 'two hundred', '', '   ', '$', '-', '.', '1e3', '0x10', 'Infinity', 'NaN', '1 000', '1_000', '12abc', '$$5', '5$', '--5', '1.2.3', '１２', '5%']) {
    const r = readAmount(text); assert.equal(r.ok, false, JSON.stringify(text)); assert.equal('value' in r, false); assert.ok(r.why.length > 10 && /[.]$/.test(r.why), r.why);
  }
  assert.match(readAmount('').why, /^Type an amount/);
  assert.match(readAmount('1,23').why, /groups of three/); assert.match(readAmount('7,31').why, /point/);
  assert.match(readAmount('two hundred').why, /"two hundred"/); assert.match(readAmount('two hundred').why, /digits/);
  assert.match(readAmount('7.310').why, /two digits after the point/);
  assert.match(readAmount('1'.repeat(16)).why, /15 digits/);
});

test('a plain number takes any decimals and no dollar sign', () => {
  assert.equal(readAmount('2.125', { money: false }).value, 2.125); assert.equal(readAmount('1,000', { money: false }).value, 1000);
  assert.match(readAmount('$5', { money: false }).why, /leave out the \$/); assert.match(readAmount('', { money: false }).why, /^Type a number/);
});

test('what was read is the number written, digit for digit', () => {
  // A different check from the reader: build the text from the number, read it back.
  let seed = 7; const next = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let i = 0; i < 2000; i++) {
    const whole = next(10) < 3 ? next(1000) : next(2000000000), cents = next(100);
    const grouped = String(whole).replace(/\B(?=(\d{3})+$)/g, ','), tail = `.${String(cents).padStart(2, '0')}`;
    for (const text of [`${whole}${tail}`, `${grouped}${tail}`, `$${grouped}${tail}`, `$${whole}`]) {
      const r = readAmount(text); assert.equal(r.ok, true, text); assert.equal(r.cents, text.includes('.') ? whole * 100 + cents : whole * 100, text);
    }
    // One comma moved one place is never a different amount: it is not read.
    if (whole >= 1000) { const bad = grouped.replace(/,(\d)/, '$1,'); assert.equal(readAmount(bad).ok, false, bad); }
  }
});

test('the home demo says the real reason', () => {
  for (const [t, c] of [['7.31', 731], ['$7.31', 731], [' 10 ', 1000], ['7.5', 750], ['50', 5000], ['50.00', 5000]]) { assert.equal(centsOf(t), c); assert.equal(whyNot(t), ''); }
  assert.match(whyNot('7.310'), /two digits after the point/); assert.match(whyNot('7,31'), /point/);
  for (const t of ['0', '50.01', '1,000', '-3']) { assert.equal(centsOf(t), null, t); assert.match(whyNot(t), /from \$0\.01 to \$50\.00/, t); }
  for (const t of ['', 'ten', '1e3']) { assert.equal(centsOf(t), null, t); assert.ok(whyNot(t), t); }
});

// Every box on the site where a person types an amount goes through the one reader.
test('no page turns typed text into a number on its own', () => {
  const root = fileURLToPath(new URL('..', import.meta.url)), found = [];
  const own = /(Number|parseFloat|parseInt)\((e|ev|event)\.(target|currentTarget)\.value|Number\(raw\)|Number\(d\.value\)|Number\(value\)|type="number"/;
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) { if (name !== 'gallery') walk(p); continue; }
      if (!/\.tsx$/.test(name)) continue;
      readFileSync(p, 'utf8').split('\n').forEach((line, i) => { if (own.test(line) && !/type="range"|limits\.find/.test(line)) found.push(`${p.slice(root.length)}:${i + 1}`); });
    }
  };
  walk(root); assert.deepEqual(found, []);
});

test("a comma after a 0 is not read, as in the language: 0,123 is not 123", () => {
  for (const t of ["0,123", "000,123", "0,50"]) assert.equal(readAmount(t).ok, false, t);
  assert.equal(readAmount("1,000").value, 1000);
});
