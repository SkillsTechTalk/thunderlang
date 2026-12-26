# The refund rule from RefundPromises.thunder in Python. Python has no Needs or Promise lines:
# the closest are asserts, which run on every call and check only that call.


def refund(amount_cents: int, days: int) -> str:
    assert amount_cents >= 0, "Needs amount is at least $0"
    assert days >= 0, "Needs days is at least 0"
    answer = "approve" if amount_cents <= 10_000 and days <= 30 else "review"
    assert answer != "approve" or days <= 30, "only eligible requests are approved"
    assert answer != "approve" or amount_cents <= 10_000, "nothing is approved above $100"
    assert answer in ("approve", "review"), "the answer is approve or review"
    eligible = amount_cents <= 10_000 and days <= 30
    assert not eligible or answer == "approve", "every eligible refund is approved"
    return answer


if __name__ == "__main__":
    assert refund(4_000, 3) == "approve"
    assert refund(25_000, 3) == "review"
    assert refund(4_000, 45) == "review"
    # The edges, in exact cents: the same table as RefundPromises.thunder.
    for amount_cents, row in {0: "AAAR", 9_999: "AAAR", 10_000: "AAAR", 10_001: "RRRR"}.items():
        for days, want in zip((0, 29, 30, 31), row):
            assert refund(amount_cents, days) == ("approve" if want == "A" else "review"), (amount_cents, days)
    print("19 checks: 19 passed")
