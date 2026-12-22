"""The one place the app asks for a delivery fee. DELIVERY_RULE says who answers:

    old       the old code, and Thunder is not even loaded (this is also what happens when nothing is set)
    compare   the old code answers; Thunder is asked too, and a different answer is written down
    thunder   Thunder answers
"""
import logging
import os
import sys
from decimal import Decimal
from pathlib import Path

from delivery_old import delivery_fee as old_fee

log = logging.getLogger("delivery")


def _thunder_fee(total_cents: int, member: bool) -> int:
    folder = str(Path(__file__).parent / "generated" / "python")
    if folder not in sys.path:
        sys.path.append(folder)
    from delivery_rule import delivery_fee as rule
    from thunder_runtime import Money

    cents = rule(Money(Decimal(total_cents) / 100), member).amount * 100  # Thunder's money is exact: no cent is lost
    if cents != int(cents):
        raise ValueError(f"{cents} is not whole cents")
    return int(cents)


def delivery_fee(total_cents: int, member: bool) -> int:
    who = os.environ.get("DELIVERY_RULE", "old")
    if who == "thunder":
        return _thunder_fee(total_cents, member)
    if who != "compare":
        return old_fee(total_cents, member)
    old, problem = None, None
    try:
        old = old_fee(total_cents, member)
    except ValueError as e:
        problem = e
    try:  # nothing that happens here reaches the customer
        new = _thunder_fee(total_cents, member)
        if problem or new != old:
            log.warning("delivery differs: total_cents=%s member=%s old=%s thunder=%s", total_cents, member, problem or old, new)
    except Exception as e:
        if not problem:
            log.warning("delivery differs: total_cents=%s member=%s old=%s thunder stopped: %s", total_cents, member, old, e)
    if problem:
        raise problem
    return old
