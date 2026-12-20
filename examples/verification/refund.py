def refund(amount_cents: int, days: int) -> str:
    if 0 <= amount_cents <= 10_000 and 0 <= days <= 30:
        return "approve"
    return "review"
