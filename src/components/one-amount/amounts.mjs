// Reading and writing the amounts in "Find the amount". Nothing from the compiler: the home page loads this at once.
import { readAmount } from '../../lib/amount.mjs';

export const SENDER = 50, RECIPIENT = 5;

/** "7.31", "$7.31", or "7" as cents; null when it is not an amount from 1 cent to what the sender has. */
export function centsOf(text) {
  const r = readAmount(text), cents = r.ok ? r.cents ?? null : null;
  return cents != null && cents >= 1 && cents <= SENDER * 100 ? cents : null;
}
/** Why `centsOf` gave nothing, as a sentence for the person; '' when the amount can be sent. */
export function whyNot(text) {
  const r = readAmount(text); if (!r.ok) return r.why;
  return centsOf(text) == null ? `Type an amount from $0.01 to $${SENDER}.00.` : '';
}
export const dollars = (cents) => `$${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
