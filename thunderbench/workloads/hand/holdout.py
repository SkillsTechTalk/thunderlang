# The holdout workloads (reservations, limits), written by hand in plain Python (no Thunder runtime). Kept apart from
# the other workloads and never used to tune anything. Money is decimal.Decimal; whole numbers are int.
# The same function names as the Thunder program (holdout.thunder), so one harness runs both.

from dataclasses import dataclass
from decimal import Decimal

CENT = Decimal("0.01")


def next_number(seed):
    return (seed * 1103515245 + 12345) % 2147483648


def dollars(amount):
    """$12,440.62, as Thunder shows money with two places."""
    sign = "-" if amount < 0 else ""
    return f"{sign}${abs(amount):,.2f}"


# ── Reservations ──
@dataclass
class Request:
    product: int  # counted from 0
    quantity: int
    returned: bool


@dataclass
class Stockroom:
    stock: list
    requests: list


def make_stockroom(seed, size):
    stock, requests, x = [], [], seed
    for _ in range(50):
        x = next_number(x)
        stock.append(x % 20 + 1)
    for _ in range(size):
        x = next_number(x)
        product = x % 50
        x = next_number(x)
        quantity = x % 5 + 1
        x = next_number(x)
        requests.append(Request(product, quantity, x % 4 == 0))
    return Stockroom(stock, requests)


def reserve_stock(room):
    stock = list(room.stock)
    reserved = refused = units = 0
    for r in room.requests:
        if r.returned:
            stock[r.product] += r.quantity
        elif stock[r.product] >= r.quantity:
            stock[r.product] -= r.quantity
            reserved += 1
            units += r.quantity
        else:
            refused += 1
    return f"{reserved} reserved, {refused} refused, {units} units out, {sum(stock)} left"


# ── Limits ──
def make_portfolios(seed, size):
    portfolios, x = [], seed
    for _ in range(size):
        positions = []
        x = next_number(x)
        for _ in range(x % 9 + 2):
            x = next_number(x)
            positions.append(CENT * (x % 1000000 + 1))
        portfolios.append(positions)
    return portfolios


QUARTER = Decimal("0.25")


def check_limits(portfolios):
    flagged = flagged_portfolios = 0
    grand = Decimal(0)
    for positions in portfolios:
        total = sum(positions, Decimal(0))
        grand += total
        over = sum(1 for value in positions if value > QUARTER * total)
        flagged += over
        if over:
            flagged_portfolios += 1
    return f"{flagged} positions above 25% in {flagged_portfolios} portfolios, {dollars(grand)} held"
