"""Ask the old rule and the Thunder rule the same questions, before any customer does. Exit 1 when an answer differs."""
import sys

from delivery import _thunder_fee
from delivery_old import delivery_fee as old_fee


def answer(rule, *given):
    try:
        return rule(*given)
    except Exception as e:
        return f"stops: {e}"


asked, different = 0, []
for member in (False, True):
    for total_cents in range(-2, 10_001):
        asked += 1
        old, new = answer(old_fee, total_cents, member), answer(_thunder_fee, total_cents, member)
        if old != new:
            different.append(f"total_cents={total_cents} member={member}: old {old}, Thunder {new}")
print(f"{asked:,} asked, {len(different):,} different")
for line in different[:10]:
    print(" ", line)
sys.exit(1 if different else 0)
