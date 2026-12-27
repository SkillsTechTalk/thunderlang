# The added workloads (fees, groups, search), written by hand in plain Python (no Thunder runtime).
# Money is decimal.Decimal, rounded half away from zero (ROUND_HALF_UP), as Thunder rounds; whole numbers are int.
# The same function names as the Thunder program (added.thunder), so one harness runs both.

from bisect import bisect_left, bisect_right
from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP

CENT = Decimal("0.01")


def next_number(seed):
    return (seed * 1103515245 + 12345) % 2147483648


def dollars(amount):
    """$12,440.62, as Thunder shows money with two places."""
    sign = "-" if amount < 0 else ""
    return f"{sign}${abs(amount):,.2f}"


# ── Fees ──
def make_payments(seed, size):
    payments, x = [], seed
    for _ in range(size):
        x = next_number(x)
        payments.append(CENT * (x % 500000 + 1))
    return payments


def fee_for(amount):
    """30 cents, plus 2.9% of the first $100, 2% of the part up to $1,000, and 1% of the rest; rounded to the cent."""
    fee = Decimal("0.30") + Decimal("0.029") * min(amount, Decimal(100))
    if amount > 100:
        fee += Decimal("0.02") * (min(amount, Decimal(1000)) - 100)
    if amount > 1000:
        fee += Decimal("0.01") * (amount - 1000)
    return fee.quantize(CENT, ROUND_HALF_UP)


def total_fees(payments):
    total, large = Decimal(0), 0
    for amount in payments:
        fee = fee_for(amount)
        total += fee
        if fee > 20:
            large += 1
    return f"{large} above $20, {dollars(total)} in fees"


# ── Groups ──
@dataclass
class Sale:
    category: str
    amount: Decimal
    quantity: int


CATEGORIES = ["toys", "books", "garden", "music", "office", "games", "sports", "grocery"]


def make_sales(seed, size):
    sales, x = [], seed
    for _ in range(size):
        x = next_number(x)
        category = CATEGORIES[x % 8]
        x = next_number(x)
        amount = CENT * (x % 30000 + 1)
        x = next_number(x)
        sales.append(Sale(category, amount, x % 4 + 1))
    return sales


def category_totals(sales):
    totals = {}
    for sale in sales:
        totals[sale.category] = totals.get(sale.category, Decimal(0)) + sale.amount * sale.quantity
    return ", ".join(f"{name} {dollars(total)}" for name, total in sorted(totals.items()))


# ── Search ──
@dataclass
class Search:
    values: list
    lows: list


def make_search(seed, size):
    values, lows, x = [], [], seed
    for _ in range(size):
        x = next_number(x)
        values.append(x % 1000000)
        x = next_number(x)
        lows.append(x % 1000000)
    return Search(values, lows)


def range_counts(search):
    ordered = sorted(search.values)
    found = sum(bisect_right(ordered, low + 999) - bisect_left(ordered, low) for low in search.lows)
    return f"{found} found in {len(search.lows)} ranges"
