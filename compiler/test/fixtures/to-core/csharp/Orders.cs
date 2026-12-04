// Lists with a small function: LINQ Where, Select, Any, All, Count, First, worked out at once.
// check Big: [[[{"Name": "pen", "Price": 3, "Paid": true}, {"Name": "lamp", "Price": 40, "Paid": false}], 10], [[], 1]]
// check Names: [[[{"Name": "pen", "Price": 3, "Paid": true}, {"Name": "lamp", "Price": 40, "Paid": false}]], [[]]]
// check AnyUnpaid: [[[{"Name": "pen", "Price": 3, "Paid": true}]], [[{"Name": "pen", "Price": 3, "Paid": false}]], [[]]]
// check AllPaid: [[[{"Name": "pen", "Price": 3, "Paid": true}]], [[{"Name": "pen", "Price": 3, "Paid": false}]], [[]]]
// check CountOver: [[[{"Name": "pen", "Price": 3, "Paid": true}, {"Name": "lamp", "Price": 40, "Paid": false}], 2], [[], -1]]
// check Named: [[[{"Name": "pen", "Price": 3, "Paid": true}], "pen"], [[{"Name": "pen", "Price": 3, "Paid": true}], "cup"]]
// check CountCheap: [[[{"Price": 3, "Qty": 2}, {"Price": 30, "Qty": 1}], 5]]
// check NamedClash: [[[{"Name": "pen", "Price": 3, "Paid": true}], "pen"]]
// check TotalPrice: [[[{"Name": "pen", "Price": 3.5, "Paid": true}, {"Name": "cup", "Price": 2, "Paid": false}]], [[]]]
// check Units: [[[{"Price": 3, "Qty": 2}, {"Price": 30, "Qty": 5}]], [[]]]
// check MostPaid: [[[{"Name": "pen", "Price": 3.5, "Paid": true}, {"Name": "cup", "Price": 9, "Paid": false}]], [[]]]
// check SumAll: [[[1, -2, 3]], [[]]]
// check HasAny: [[[]], [[{"Name": "pen", "Price": 3, "Paid": true}]]]
// check Positive: [[[3, -1, 0, 7]], [[]]]
// check CountNamed: [[["a", "b", "a"], "a"]]
using System;
using System.Collections.Generic;
using System.Linq;

public class Order
{
    public string Name { get; set; }
    public decimal Price { get; set; }
    public bool Paid { get; set; }
}

public class Line
{
    public decimal Price;
    public int Qty;
    public decimal Total => Price * Qty;
}

public static class Orders
{
    public static List<Order> Big(List<Order> orders, decimal least)
    {
        return orders.Where(o => o.Price >= least).ToList();
    }

    public static List<string> Names(List<Order> orders)
    {
        return orders.Select(o => o.Name).ToList();
    }

    public static bool AnyUnpaid(List<Order> orders) => orders.Any(o => !o.Paid);

    public static bool AllPaid(List<Order> orders)
    {
        return orders.All(o => o.Paid);
    }

    public static int CountOver(List<Order> orders, decimal least)
    {
        return orders.Count(o => o.Price > least);
    }

    public static decimal Named(List<Order> orders, string wanted)
    {
        Order found = orders.First(o => o.Name == wanted);
        return found.Price;
    }

    // Refused: a field of a value worked out on the same line.
    public static decimal NamedAtOnce(List<Order> orders, string wanted)
    {
        return orders.First(o => o.Name == wanted).Price;
    }

    // Inside where, Name would be read as the input name (Core names ignore case): the input is "wanted name" in Core.
    public static decimal NamedClash(List<Order> orders, string name)
    {
        Order found = orders.First(o => o.Name == name);
        return found.Price;
    }

    // Refused: Total is worked out when read, so it is not a stored field.
    public static int CountTotal(List<Line> lines)
    {
        return lines.Count(l => l.Total > 10);
    }

    public static int CountCheap(List<Line> lines, decimal most)
    {
        return lines.Count(l => l.Price <= most && l.Qty > 0);
    }

    public static decimal TotalPrice(List<Order> orders)
    {
        return orders.Sum(o => o.Price);
    }

    public static int Units(List<Line> lines) => lines.Sum(l => l.Qty);

    public static decimal MostPaid(List<Order> orders)
    {
        return orders.Max(o => o.Price);
    }

    public static int SumAll(List<int> numbers)
    {
        return numbers.Sum();
    }

    public static bool HasAny(List<Order> orders)
    {
        return orders.Any();
    }

    public static List<int> Positive(List<int> numbers)
    {
        return numbers.Where(n => n > 0).ToList();
    }

    public static int CountNamed(string[] words, string word)
    {
        return words.Count(w => w == word);
    }

    // Refused: a query that is not worked out (it would see later changes to the list).
    public static IEnumerable<Order> Lazy(List<Order> orders)
    {
        return orders.Where(o => o.Paid);
    }

    // Refused: FirstOrDefault gives null when nothing matches.
    public static Order Maybe(List<Order> orders)
    {
        return orders.FirstOrDefault(o => o.Paid);
    }
}
