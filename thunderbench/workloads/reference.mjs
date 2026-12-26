// The expected answers for the workload benchmark, worked out without Thunder: whole numbers of hundred-thousandths
// of a cent (BigInt), from the rules as they are written in words in README.md. Nothing here imports the compiler,
// so a mistake in the engine, a target, or a runtime cannot make its own expected answer.
//
// Inputs come from one fixed formula, the same in every version: next = (seed * 1103515245 + 12345) mod 2^31.

const next = (x) => (x * 1103515245n + 12345n) % 2147483648n;

/** "$12,440.62" from a whole number of cents (what Thunder shows for money with two places). */
export function dollars(cents) {
  const neg = cents < 0n, c = neg ? -cents : cents;
  const whole = (c / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}$${whole}.${(c % 100n).toString().padStart(2, '0')}`;
}

/** n / d for a non-negative n, rounded half up (half away from zero, for values that are not negative). */
const roundDiv = (n, d) => (n + d / 2n) / d;

export function refunds(seed, size) {
  let x = BigInt(seed), approved = 0n, total = 0n;
  for (let i = 0; i < size; i++) {
    x = next(x); const cents = (x % 801n) * 25n;
    x = next(x); const days = x % 61n;
    x = next(x); const refunded = x % 10n === 0n;
    if (!refunded && cents <= 10000n && days <= 30n) { approved += 1n; total += cents; }
  }
  return { result: `${approved} approved, ${dollars(total)}` };
}

// Rates in hundred-thousandths: 7.25%, 8%, 8.875%, 6.5%.
const RATES = [7250n, 8000n, 8875n, 6500n];

export function invoices(seed, size) {
  let x = BigInt(seed), grand = 0n, large = 0n;
  for (let i = 0; i < size; i++) {
    x = next(x); const n = Number(x % 8n) + 1;
    let subtotal = 0n; // cents
    for (let k = 0; k < n; k++) { x = next(x); subtotal += x % 20000n + 1n; }
    x = next(x); const rate = RATES[Number(x % 4n)];
    // In tenths of a cent: 10% off at $200 or more can leave a tenth of a cent.
    const sub10 = subtotal >= 20000n ? subtotal * 9n : subtotal * 10n;
    // tax = round(subtotal * rate, 2 places): tenths of a cent times hundred-thousandths is 10^-6 cents.
    const taxCents = roundDiv(sub10 * rate, 1000000n);
    // total = round(subtotal + tax, 2 places), from tenths of a cent.
    const totalCents = roundDiv(sub10 + taxCents * 10n, 10n);
    grand += totalCents;
    if (totalCents > 50000n) large += 1n;
  }
  return { result: `${large} above $500, ${dollars(grand)}` };
}

const REGIONS = ['north', 'south', 'east', 'west'];

export function orders(seed, size) {
  let x = BigInt(seed), kept = 0n, revenue = 0n, largest = null;
  for (let i = 0; i < size; i++) {
    x = next(x); const region = REGIONS[Number(x % 4n)];
    x = next(x); const price = x % 50000n + 1n;
    x = next(x); const quantity = x % 20n + 1n;
    if (region === 'north' && quantity >= 5n) { kept += 1n; revenue += price * quantity; if (largest === null || price > largest) largest = price; }
  }
  // The largest price of no orders does not exist: every version must stop, not give a number.
  if (largest === null) return { error: 'the largest of an empty list' };
  return { result: `${kept} kept, ${dollars(revenue)}, largest ${dollars(largest)}` };
}

export const WORKLOADS = {
  refunds: { make: 'make_requests', work: 'decide_refunds', expected: refunds, about: 'refund requests: approve at most $100 and at most 30 days old, unless already refunded; count and add up the approved ones' },
  invoices: { make: 'make_invoices', work: 'total_invoices', expected: invoices, about: 'invoices of 1 to 8 prices: 10% off at $200 or more, tax rounded to the cent (half up), total rounded to the cent; add them up' },
  orders: { make: 'make_orders', work: 'sum_orders', expected: orders, about: 'orders: keep those from "north" with at least 5 items, add up price times quantity, find the largest price' },
};
