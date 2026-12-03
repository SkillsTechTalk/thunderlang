// check Subtotal: [[1999, 3], [0, 2]]
// check Discount: [[15000, true], [15000, false]]
// check Shipping: [[0], [4999], [5000]]
// check PerItem: [[1000, 3], [-1000, 3]]
// check Label: [["Ada", 2]]
// check SameName: [["Ada", "Ada"], ["Ada", "ada"]]
// check SumAll: [[[1, 2, 3]], [[]]]
public static class Pricing
{
    const int FreeShipping = 5000;

    public static int Subtotal(int price, int quantity)
    {
        return price * quantity;
    }

    public static int Discount(int amount, bool member)
    {
        if (member && amount >= 10000)
        {
            return amount / 10;
        }
        return 0;
    }

    public static int Shipping(int amount)
    {
        if (amount == 0)
        {
            return 0;
        }
        if (amount >= FreeShipping)
        {
            return 0;
        }
        return 499;
    }

    public static int PerItem(int total, int items)
    {
        return total / items;
    }

    public static string Label(string name, int count)
    {
        return name + " x" + count;
    }

    public static bool SameName(string a, string b)
    {
        return a == b;
    }

    public static int SumAll(int[] values)
    {
        int total = 0;
        foreach (var v in values)
        {
            total += v;
        }
        return total;
    }
}
