// The expected answers for the added workloads (fees, groups, search), worked out without Thunder, in whole numbers
// (BigInt cents, or thousandths of a cent for a fee), from the rules as they are written in words in the manifest.
// Nothing here imports the compiler, so a mistake in the engine, a target, or a runtime cannot make its own expected
// answer. Inputs come from the same formula as reference.mjs: next = (x * 1103515245 + 12345) mod 2^31.
import { dollars } from './reference.mjs';

const next = (x) => (x * 1103515245n + 12345n) % 2147483648n;
const min = (a, b) => (a < b ? a : b);

/** A payment fee: 30 cents, 2.9% of the first $100, 2% of the part up to $1,000, 1% of the rest, rounded half up. */
export function feeCents(cents) {
  // In thousandths of a cent: 2.9% of c cents is 29 * c thousandths.
  let milli = 30000n + 29n * min(cents, 10000n);
  if (cents > 10000n) milli += 20n * (min(cents, 100000n) - 10000n);
  if (cents > 100000n) milli += 10n * (cents - 100000n);
  return (milli + 500n) / 1000n;
}

export function fees(seed, size) {
  let x = BigInt(seed), total = 0n, large = 0n;
  for (let i = 0; i < size; i++) {
    x = next(x);
    const fee = feeCents(x % 500000n + 1n);
    total += fee;
    if (fee > 2000n) large += 1n;
  }
  return { result: `${large} above $20, ${dollars(total)} in fees` };
}

const CATEGORIES = ['toys', 'books', 'garden', 'music', 'office', 'games', 'sports', 'grocery'];

export function groups(seed, size) {
  let x = BigInt(seed);
  const totals = new Map();
  for (let i = 0; i < size; i++) {
    x = next(x); const category = CATEGORIES[Number(x % 8n)];
    x = next(x); const cents = x % 30000n + 1n;
    x = next(x); const quantity = x % 4n + 1n;
    totals.set(category, (totals.get(category) ?? 0n) + cents * quantity);
  }
  // Sorted by category name, letter by letter (every name here is plain lowercase a to z).
  const names = [...totals.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return { result: names.map((n) => `${n} ${dollars(totals.get(n))}`).join(', ') };
}

/** How many items of a sorted list are below v (or at most v, with orEqual). */
function countBelow(sorted, v, orEqual) {
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (orEqual ? sorted[mid] <= v : sorted[mid] < v) lo = mid + 1; else hi = mid; }
  return lo;
}

export function search(seed, size) {
  let x = BigInt(seed);
  const values = [], lows = [];
  for (let i = 0; i < size; i++) {
    x = next(x); values.push(Number(x % 1000000n));
    x = next(x); lows.push(Number(x % 1000000n));
  }
  const sorted = Float64Array.from(values).sort();
  let found = 0;
  for (const low of lows) found += countBelow(sorted, low + 999, true) - countBelow(sorted, low, false);
  return { result: `${found} found in ${size} ranges` };
}

export const ADDED = {
  fees: { make: 'make_payments', work: 'total_fees', expected: fees },
  groups: { make: 'make_sales', work: 'category_totals', expected: groups },
  search: { make: 'make_search', work: 'range_counts', expected: search },
};
