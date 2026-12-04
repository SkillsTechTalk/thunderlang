// check ValidUsername: [["ada"], [""], ["ab"], ["  ada  "]]
// check AgeGroup: [[3], [13], [19], [20], [65], [-2]]
// check Halve: [[7], [-7]]
// check Remainder: [[7, 3], [-7, 3]]
// check First: [[[4, 5]], [[]]]
// check Ratio: [[1.0, 4.0], [1.0, 3.0]]
// check Shout: [["hi"]]
// check CountLong: [[["a", "abcd", "abcdef"], 3]]
using System;
using System.Collections.Generic;

public static class Validation
{
    public static bool ValidUsername(string name)
    {
        string trimmed = name.Trim();
        if (trimmed.Length == 0)
        {
            return false;
        }
        return trimmed.Length >= 3;
    }

    public static string AgeGroup(int age)
    {
        if (age < 0)
        {
            throw new ArgumentException("age cannot be negative");
        }
        if (age < 13)
        {
            return "child";
        }
        else if (age < 20)
        {
            return "teen";
        }
        else if (age < 65)
        {
            return "adult";
        }
        return "senior";
    }

    public static int Halve(int n)
    {
        return n / 2;
    }

    public static int Remainder(int a, int b)
    {
        return a % b;
    }

    public static int First(int[] xs)
    {
        return xs[0];
    }

    public static double Ratio(double a, double b)
    {
        return a / b;
    }

    public static string Shout(string s)
    {
        return s.ToUpper() + "!";
    }

    public static int CountLong(List<string> words, int min)
    {
        int count = 0;
        foreach (string w in words)
        {
            if (w.Length > min)
            {
                count++;
            }
        }
        return count;
    }
}
