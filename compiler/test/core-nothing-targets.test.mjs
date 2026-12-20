// What the checker says about values that may be nothing, on every target: the same output from the Thunder engine,
// Python, TypeScript (with tsc --strict), C#, Java, Go, and Rust.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileCore } from '../src/core/index.mjs';
import { runBoth, csharpAgrees } from './core-engines.mjs';

const same = (src, out) => { const r = runBoth(src); assert.equal(r.err, ''); assert.equal(r.out, out.trimEnd()); };
test('a discount that may be nothing', () => same(`A Order has:
  Discount is optional money
  Total is money

To charge with order as Order:
  Give order's total when order's discount is nothing
  Give order's total - order's discount

To label with count as optional whole number:
  If count is nothing:
    Set count to 0
  Give count + 1

To half with share as optional number:
  If share is not nothing and share * 2 is more than 1:
    Give share * 10%
  Give 0

say charge with (a Order with total $9)
say charge with (a Order with total $9 and discount $2.50)
say label with nothing
say label with 4
say half with nothing
say half with 0.75
`, '$9.00\n$6.50\n1\n5\n0\n0.075\n'));

test('a chain of records', () => same(`A Node has:
  Value is whole number
  Next is optional Node

To total with start as optional Node:
  Set sum to 0
  Set current to start
  Repeat while current is not nothing:
    Increase sum by current's value
    Set current to current's next
  Give sum

Set last to a Node with value 2
say total with (a Node with value 1 and next last)
say total with nothing
`, '3\n0\n'));

test('one function used with numbers, money, text, and dates', () => same(`To larger with one, two:
  Give one when one is more than two
  Give two

say larger with 3 and 4
say larger with $3.50 and $4
say larger with "a" and "b"
say larger with date "2026-01-02" and date "2025-12-31"
`, '4\n$4.00\nb\n2026-01-02\n'));

// Two names for one record see the same change; two records made the same way do not; a list too.
test('changes through another name, and reads that share without changing', () => same(`A Card has:
  Points is whole number

To reward:
  Receive card as Card
  Set card's points to card's points + 1

Set mine to a Card with points 1
Set same to mine
Set other to a Card with points 1
reward with same
say "{mine's points} {same's points} {other's points}"
Set xs to [1, 2]
Set ys to xs
Add 3 to ys
Set zs to xs
Set zs to [9]
say "{xs} {ys} {zs}"
`, '2 2 1\n[1, 2, 3] [1, 2, 3] [9]\n'));

const PAYMENT = `A Payment is one of:
  Successful with amount as money
  Declined with reason as text
  Pending

To describe:
  Receive payment as Payment
  Depending on payment:
    Successful:
      Give "paid"
    Declined:
      Give "declined"
    Pending:
      Give "waiting"
`;
test('the payment example: its test passes, and every alternative is described, on every target', () => {
  same(`${PAYMENT}
say describe with (a successful Payment with amount $5)
say describe with (a declined Payment with reason "no funds")
say describe with a pending Payment
`, 'paid\ndeclined\nwaiting\n');
  const r = runBoth(`${PAYMENT}
Test "pending payments are visible":
  Expect describe with a pending Payment to be "waiting"
`, { tests: true });
  assert.equal(r.status, 0, r.out + r.err);
});
test('the payment example without Pending names the missing case, at its line, and does not choose what happens', () => {
  const k = compileCore(PAYMENT.replace('    Pending:\n      Give "waiting"\n', '')), [d] = k.diagnostics;
  assert.deepEqual([k.ok, d.code, d.line, k.diagnostics.length], [false, 'TC215', 8, 1]); assert.match(d.message, /when it is pending/); assert.match(d.hint, /"Pending:" with what to do/);
  // Otherwise still means every case not listed.
  assert.ok(compileCore(PAYMENT.replace('    Pending:\n', '    Otherwise:\n')).ok);
});

test('C# gives the same', { timeout: 300000 }, (t) => csharpAgrees(t.test.bind(t)));
