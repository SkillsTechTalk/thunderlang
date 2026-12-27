// The expected answers for the holdout workloads (reservations, limits), worked out without Thunder, in whole
// numbers, from the rules as they are written in words in the manifest. Kept apart from the other workloads: these
// are never used to tune the compiler or the benchmark. Nothing here imports the compiler.
// Inputs come from the same formula as reference.mjs: next = (x * 1103515245 + 12345) mod 2^31.
import { dollars } from './reference.mjs';

const next = (x) => (x * 1103515245n + 12345n) % 2147483648n;

export function reservations(seed, size) {
  let x = BigInt(seed);
  const stock = [];
  for (let i = 0; i < 50; i++) { x = next(x); stock.push(x % 20n + 1n); }
  let reserved = 0n, refused = 0n, units = 0n;
  for (let i = 0; i < size; i++) {
    x = next(x); const product = Number(x % 50n); // counted from 0 here; from 1 in the Thunder program
    x = next(x); const quantity = x % 5n + 1n;
    x = next(x); const returned = x % 4n === 0n;
    if (returned) stock[product] += quantity;
    else if (stock[product] >= quantity) { stock[product] -= quantity; reserved += 1n; units += quantity; }
    else refused += 1n;
  }
  const left = stock.reduce((a, b) => a + b, 0n);
  return { result: `${reserved} reserved, ${refused} refused, ${units} units out, ${left} left` };
}

export function limits(seed, size) {
  let x = BigInt(seed), flagged = 0n, flaggedPortfolios = 0n, grand = 0n;
  for (let i = 0; i < size; i++) {
    x = next(x);
    const n = Number(x % 9n) + 2;
    const positions = [];
    for (let k = 0; k < n; k++) { x = next(x); positions.push(x % 1000000n + 1n); }
    const total = positions.reduce((a, b) => a + b, 0n);
    grand += total;
    // Above 25% of the total, exactly: value * 4 > total (whole cents, no rounding).
    const over = BigInt(positions.filter((v) => v * 4n > total).length);
    flagged += over;
    if (over > 0n) flaggedPortfolios += 1n;
  }
  return { result: `${flagged} positions above 25% in ${flaggedPortfolios} portfolios, ${dollars(grand)} held` };
}

export const HOLDOUT = {
  reservations: { make: 'make_stockroom', work: 'reserve_stock', expected: reservations },
  limits: { make: 'make_portfolios', work: 'check_limits', expected: limits },
};
