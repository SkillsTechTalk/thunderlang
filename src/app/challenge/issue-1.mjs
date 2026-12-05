// Thunder Challenge, issue 1: one rule, four versions, one of them quietly different. The answer is computed by the
// compiler (thunderReview against the Python version) at build time, never written by hand.
export const ISSUE_1 = {
  number: 1,
  title: "Free shipping",
  rule: "Orders of $50 or more ship free. Members always ship free. Everyone else pays $5.",
  reference: "python",
  // Why the different answer breaks the rule, in the rule's own words.
  why: "The rule says an order of $50 or more ships free, so an order of exactly $50 should be free.",
  versions: [
    {
      key: "python", label: "Python", path: "shipping.py",
      source: `def shipping_fee(total, is_member):
    if is_member:
        return 0
    if total >= 50:
        return 0
    return 5
`,
    },
    {
      key: "typescript", label: "TypeScript", path: "shipping.ts",
      source: `export function shippingFee(total: number, isMember: boolean): number {
  if (isMember || total >= 50) {
    return 0;
  }
  return 5;
}
`,
    },
    {
      key: "java", label: "Java", path: "Shipping.java",
      source: `public class Shipping {
    public static int shippingFee(double total, boolean isMember) {
        if (isMember) {
            return 0;
        }
        if (total > 50) {
            return 0;
        }
        return 5;
    }
}
`,
    },
    {
      key: "go", label: "Go", path: "shipping.go",
      source: `package shipping

func ShippingFee(total float64, isMember bool) int {
	if total < 50 && !isMember {
		return 5
	}
	return 0
}
`,
    },
  ],
};
