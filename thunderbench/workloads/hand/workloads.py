# The workload benchmark's three batches, written by hand in plain Python (no Thunder runtime).
# Money is decimal.Decimal, rounded half away from zero (ROUND_HALF_UP), as Thunder rounds; whole numbers are int.
# The same names as the Thunder program, so one harness runs both.

from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP

CENT = Decimal("0.01")


def next_number(seed):
    return (seed * 1103515245 + 12345) % 2147483648


def dollars(amount):
    """$12,440.62, as Thunder shows money with two places."""
    sign = "-" if amount < 0 else ""
    return f"{sign}${abs(amount):,.2f}"


@dataclass
class Request:
    amount: Decimal
    days: int
    refunded: bool


def make_requests(seed, size):
    requests, x = [], seed
    for _ in range(size):
        x = next_number(x)
        cents = (x % 801) * 25
        x = next_number(x)
        days = x % 61
        x = next_number(x)
        requests.append(Request(CENT * cents, days, x % 10 == 0))
    return requests


def decide_refund(request):
    if request.refunded:
        return "review"
    if request.amount <= 100 and request.days <= 30:
        return "approve"
    return "review"


def decide_refunds(requests):
    approved, total = 0, Decimal(0)
    for request in requests:
        if decide_refund(request) == "approve":
            approved += 1
            total += request.amount
    return f"{approved} approved, {dollars(total)}"


@dataclass
class Invoice:
    prices: list
    rate: Decimal


RATES = [Decimal("0.0725"), Decimal("0.08"), Decimal("0.08875"), Decimal("0.065")]


def make_invoices(seed, size):
    invoices, x = [], seed
    for _ in range(size):
        prices = []
        x = next_number(x)
        for _ in range(x % 8 + 1):
            x = next_number(x)
            prices.append(CENT * (x % 20000 + 1))
        x = next_number(x)
        invoices.append(Invoice(prices, RATES[x % 4]))
    return invoices


def total_invoice(invoice):
    subtotal = sum(invoice.prices, Decimal(0))
    if subtotal >= 200:
        subtotal -= subtotal * Decimal("0.1")
    tax = (subtotal * invoice.rate).quantize(CENT, ROUND_HALF_UP)
    return (subtotal + tax).quantize(CENT, ROUND_HALF_UP)


def total_invoices(invoices):
    grand, large = Decimal(0), 0
    for invoice in invoices:
        total = total_invoice(invoice)
        grand += total
        if total > 500:
            large += 1
    return f"{large} above $500, {dollars(grand)}"


@dataclass
class Order:
    region: str
    price: Decimal
    quantity: int


REGIONS = ["north", "south", "east", "west"]


def make_orders(seed, size):
    orders, x = [], seed
    for _ in range(size):
        x = next_number(x)
        region = REGIONS[x % 4]
        x = next_number(x)
        price = CENT * (x % 50000 + 1)
        x = next_number(x)
        orders.append(Order(region, price, x % 20 + 1))
    return orders


def sum_orders(orders):
    kept = [o for o in orders if o.region == "north" and o.quantity >= 5]
    revenue = sum((o.price * o.quantity for o in kept), Decimal(0))
    return f"{len(kept)} kept, {dollars(revenue)}, largest {dollars(max(o.price for o in kept))}"
