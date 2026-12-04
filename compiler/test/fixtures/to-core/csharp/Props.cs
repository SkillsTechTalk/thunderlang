// Properties written with =>, and { get; set; } properties as fields.
// check Names.Home: [[]]
// check Line.Total: [[{"Price": 2.5, "Units": 3}], [{"Price": 0, "Units": 9}]]
// check Line.Discount: [[{"Price": 2.5, "Units": 3}]]
// check Line.Big: [[{"Price": 20, "Units": 3}], [{"Price": 1, "Units": 1}]]
using System;
using System.Collections.Generic;

public static class Names
{
    public static string Home => "Home";
}

public class Line
{
    public decimal Price { get; set; }
    public int Units { get; set; }
    public decimal Discount => 0;
    public decimal Total => Price * Units;
    public bool Big => Total > 50;
}
