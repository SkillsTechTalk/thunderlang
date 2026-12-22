"""The rule as the app has it today. Amounts are whole cents."""


def delivery_fee(total_cents: int, member: bool) -> int:
    if total_cents < 0:
        raise ValueError("a total can't be negative")
    if member or total_cents >= 5000:
        return 0
    return 495
