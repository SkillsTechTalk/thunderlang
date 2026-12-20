// "Find the amount": the transfer rule, and the same rule with one wrong amount hidden in it, run by Thunder in the browser.
// The story around it (113 tests, the line the proof names) is a real run: examples/verification/one-amount.mjs --json, kept in
// src/lib/one-amount.json. src/lib/one-amount.test.mjs checks that both still match.
import { compileCore } from '../../../compiler/src/core/index.mjs';
import { runInProcess } from '../../../compiler/src/core/engine-core.mjs';
import { dollars, RECIPIENT, SENDER } from './amounts.mjs';

export const RULE = `An Outcome has:
  accepted is yes or no
  sender is money
  recipient is money

To transfer with amount as money, sender as money, recipient as money:
  If amount is at most $0 or amount is more than sender:
    Give an Outcome with accepted no and sender sender and recipient recipient
  Give an Outcome with accepted yes and sender sender - amount and recipient recipient + amount
`;
const LAST = '  Give an Outcome with accepted yes and sender sender - amount';
/** The change made to the Python, said in Thunder so that a browser can run it. */
export const CHANGED = RULE.replace(LAST, `  If amount is $7.31:\n    Give an Outcome with accepted yes and sender sender and recipient recipient\n${LAST}`);
/** Runs the changed rule once, here: what each side has afterwards, and whether that is what the rule says. */
export function transfer(cents, source = CHANGED) {
  const program = compileCore(`${source}\nSet done to transfer with ${dollars(cents)}, $${SENDER}, and $${RECIPIENT}\nSay done's sender\nSay done's recipient\n`, { file: 'Transfer.thunder' });
  const r = program.ok ? runInProcess({ entry: program, cwd: '.' }) : { status: 1 }; if (r.status !== 0) throw new Error('The transfer did not run.');
  const [sender, recipient] = r.stdout.trim().split('\n');
  return { sender, recipient, right: sender === dollars(SENDER * 100 - cents) && recipient === dollars(RECIPIENT * 100 + cents) };
}
