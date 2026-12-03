// check subtotal: [[1999, 3], [0, 5], [250, 0]]
// check discountCents: [[15000, true], [15000, false], [9999, true], [10000, true]]
// check shippingCents: [[0], [2500], [4999], [5000], [12000]]
// check total: [[1999, 3, true], [5000, 1, false], [100, 120, true]]
// check perItemCents: [[1000, 3], [999, 4], [-7, 2], [7, -2], [5, 0]]
// check describe: [[0], [1], [12]]
public class Pricing {
    static final int FREE_SHIPPING_CENTS = 5000;
    static final int FLAT_SHIPPING_CENTS = 499;

    public static int subtotal(int priceCents, int quantity) {
        return priceCents * quantity;
    }

    public static int discountCents(int subtotalCents, boolean member) {
        if (member && subtotalCents >= 10000) {
            return subtotalCents / 10;
        }
        return 0;
    }

    public static int shippingCents(int subtotalCents) {
        if (subtotalCents >= FREE_SHIPPING_CENTS) {
            return 0;
        } else if (subtotalCents == 0) {
            return 0;
        }
        return FLAT_SHIPPING_CENTS;
    }

    public static int total(int priceCents, int quantity, boolean member) {
        int sub = subtotal(priceCents, quantity);
        int discount = discountCents(sub, member);
        int afterDiscount = sub - discount;
        return afterDiscount + shippingCents(afterDiscount);
    }

    public static int perItemCents(int totalCents, int items) {
        if (items == 0) {
            throw new IllegalArgumentException("no items");
        }
        return totalCents / items;
    }

    public static String describe(int quantity) {
        if (quantity == 1) {
            return "1 item";
        }
        return quantity + " items";
    }
}
