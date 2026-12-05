// check Twice: [[21], [2000000000]]
// check Label: [["Ada", 2]]
// check Big: [[11], [3]]
// check Half: [[7], [-7]]
// check Sign: [[5], [-5], [0]]
using System;

public static class Arrow
{
    public static int Twice(int x) => x * 2;

    public static string Label(string name, int n) =>
        name + " x" + n;

    public static bool Big(int x) => x > 10;

    public static int Half(int x) => x / 2;

    public static int Sign(int x) => x switch
    {
        > 0 => 1,
        < 0 => -1,
        _ => 0,
    };
}
