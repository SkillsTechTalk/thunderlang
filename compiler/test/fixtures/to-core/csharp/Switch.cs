// check Label: [[1], [2], [3], [7], [-1]]
// check Tier: [["gold"], ["silver"], ["x"]]
using System;

public static class Switch
{
    public static string Label(int n)
    {
        switch (n)
        {
            case 1:
                return "one";
            case 2:
            case 3:
                return "few";
            default:
                return "many";
        }
    }

    public static int Tier(string name)
    {
        switch (name)
        {
            case "gold":
                return 3;
            case "silver":
                return 2;
            default:
                return 0;
        }
    }
}
