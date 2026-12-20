// Reading and writing the amounts in "Find the amount". Nothing from the compiler: the home page loads this at once.
export const SENDER = 50, RECIPIENT = 5;

/** "7.31", "$7.31", or "7" as cents; null when it is not an amount from 1 cent to what the sender has. */
export function centsOf(text) {
  const m = /^\s*\$?\s*(\d{1,3})(?:\.(\d{1,2}))?\s*$/.exec(text); if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')); return cents >= 1 && cents <= SENDER * 100 ? cents : null;
}
export const dollars = (cents) => `$${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
