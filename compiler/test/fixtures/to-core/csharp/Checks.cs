// Null and empty checks: string.IsNullOrEmpty and IsNullOrWhiteSpace.
// check Missing: [[null], [""], ["a"], [" "]]
// check Blank: [[null], [""], ["  "], [" a "]]
// check Label: [[null, "x"], ["", "x"], ["Ada", "x"]]
// check BothGiven: [["a", "b"], ["a", null], [null, ""]]
using System;
using System.Collections.Generic;

public static class Checks
{
    public static bool Missing(string name)
    {
        return string.IsNullOrEmpty(name);
    }

    public static bool Blank(string text) => string.IsNullOrWhiteSpace(text);

    public static string Label(string name, string fallback)
    {
        if (String.IsNullOrEmpty(name))
        {
            return fallback;
        }
        return name;
    }

    public static bool BothGiven(string a, string b)
    {
        return !string.IsNullOrEmpty(a) && !string.IsNullOrEmpty(b);
    }
}
