// Programs that were once translated wrongly without a word: each is now right, refused with a reason, or covered by what
// Thunder says it takes for granted. Run by test/translation-faults.test.mjs.
export const FAULTS = {
  python: [
    ["triple-quoted text loses indentation", String.raw`def f():
    return """a
    b"""
print(f())
`],
    ["for-each sees a changed item (plain)", String.raw`def f(xs):
    out = []
    for x in xs:
        out.append(x)
        xs[-1] = 9
    return out
print(f([1, 2]))
`],
    ["enumerate running sum", String.raw`def f(xs):
    for i, x in enumerate(xs):
        if i + 1 < len(xs):
            xs[i + 1] += x
    return xs
print(f([1, 2, 3]))
`],
    ["enumerate with append", String.raw`def f(xs):
    n = 0
    for i, x in enumerate(xs):
        n += 1
        if x == 1:
            xs.append(9)
    return n
print(f([1, 2]))
`],
    ["dict items", String.raw`def f(d):
    out = []
    for k, v in d.items():
        out.append(v)
        d["b"] = 100
    return out
print(f({"a": 1, "b": 2}))
`],
    ["int of decimal text", String.raw`def f(s):
    return int(s)
print(f("1.0"))
`],
  ],
  java: [
    ["TreeMap behind Map", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static String f() { Map<String, Integer> m = new TreeMap<>(); m.put("b", 1); m.put("a", 2); String s = ""; for (String k : m.keySet()) s += k; return s; }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
    ["TreeMap values", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static String f() { TreeMap<String, Integer> m = new TreeMap<>(); m.put("b", 1); m.put("a", 2); String s = ""; for (int v : m.values()) s += v; return s; }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
    ["TreeSet join", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static String f() { TreeSet<String> t = new TreeSet<>(); t.add("b"); t.add("a"); return String.join(",", t); }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
    ["TreeSet behind Set", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static String f() { Set<Integer> t = new TreeSet<>(); t.add(2); t.add(1); String s = ""; for (int x : t) s += x; return s; }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
    ["Comparable sort", String.raw`import java.util.*;
import java.util.stream.*;

class P implements Comparable<P> { int a; P(int a) { this.a = a; } public int compareTo(P o) { return a - o.a; } }

public class Work {
  static int f() { List<P> ps = new ArrayList<>(); ps.add(new P(2)); ps.add(new P(1)); Collections.sort(ps); return ps.get(0).a; }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
    ["index before value", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static int f() { Deque<Integer> st = new ArrayDeque<>(); st.push(5); st.push(1); int[] a = new int[6]; a[st.pop()] = st.pop(); return a[1]; }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
    ["put key before value", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static int f() { Deque<Integer> q = new ArrayDeque<>(); q.add(1); q.add(2); Map<Integer, Integer> m = new HashMap<>(); m.put(q.poll(), q.poll()); return m.get(1); }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
    ["StringBuilder alias", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static String f() { StringBuilder a = new StringBuilder("x"); StringBuilder b = a; b.append("y"); return a.toString(); }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
    ["StringBuilder helper", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static void add(StringBuilder sb, String s) { sb.append(s); }

  public static void main(String[] args) {
    StringBuilder sb = new StringBuilder("a"); add(sb, "b");
    System.out.println(sb.toString());
  }
}
`],
    ["parseInt accepts more", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static int f(String s) { return Integer.parseInt(s); }

  public static void main(String[] args) {
    System.out.println(f("1.0"));
  }
}
`],
    ["parseInt space", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static int f(String s) { return Integer.parseInt(s); }

  public static void main(String[] args) {
    System.out.println(f(" 41"));
  }
}
`],
    ["Arrays.fill shares one row", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static int f() { int[][] g = new int[2][]; Arrays.fill(g, new int[1]); g[0][0] = 7; return g[1][0]; }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
    ["set of arrays", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static int f() { Set<int[]> u = new HashSet<>(); u.add(new int[]{1}); u.add(new int[]{1}); return u.size(); }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
    ["array equals", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static String f() { int[] a = {1}; int[] b = {1}; return a.equals(b) ? "same" : "different"; }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
    ["for-each with add stops in Java", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static int f() { List<Integer> xs = new ArrayList<>(List.of(1, 2, 3)); for (int x : xs) if (x == 1) xs.add(9); return xs.size(); }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
    ["List.of add", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static int f() { List<Integer> xs = List.of(1, 2); xs.add(3); return xs.size(); }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
    ["stream is lazy", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static long f() { List<Integer> xs = new ArrayList<>(List.of(1, 2, 3)); Stream<Integer> s = xs.stream().filter(x -> x > 1); xs.add(10); return s.count(); }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
    ["byte wraps", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static int f() { byte b = 127; b++; return b; }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
    ["abs of smallest int", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static int f(int x) { return Math.abs(x); }

  public static void main(String[] args) {
    System.out.println(f(-2147483648));
  }
}
`],
    ["char in a choice", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static String f(boolean b) { return "" + (b ? 'a' : 0); }

  public static void main(String[] args) {
    System.out.println(f(true));
  }
}
`],
    ["missing text from a map", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static String f() { Map<String, String> m = new HashMap<>(); String v = m.get("x"); return "v=" + v; }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
    ["chained assignment index", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static int f() { int[] a = {0, 0}; int i = 0; a[i] = i = 1; return a[0]; }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
    ["for-each snapshot", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static int f() { int[] xs = {1, 2}; int t = 0; for (int x : xs) { t += x; xs[1] = 50; } return t; }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
    ["for-each list snapshot", String.raw`import java.util.*;
import java.util.stream.*;


public class Work {
  static int f() { List<Integer> xs = new ArrayList<>(List.of(1, 2)); int t = 0; for (int x : xs) { t += x; xs.set(1, 50); } return t; }

  public static void main(String[] args) {
    System.out.println(f());
  }
}
`],
  ],
  csharp: [
    ["struct copy", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{


    public static void Main()
    {
        var a = new P { X = 1 }; var b = a; b.X = 9;
        Console.WriteLine(a.X);
    }
}
struct P { public int X; }
`],
    ["struct passed to a function", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static void Bump(P p) { p.X++; }

    public static void Main()
    {
        var a = new P { X = 1 }; Bump(a);
        Console.WriteLine(a.X);
    }
}
struct P { public int X; }
`],
    ["tuple copy", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static int F() { var a = (1, 2); var b = a; b.Item1 = 9; return a.Item1; }

    public static void Main()
    {
        Console.WriteLine(F());
    }
}
`],
    ["SortedDictionary behind IDictionary", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static string F() { IDictionary<string, int> d = new SortedDictionary<string, int>(); d["b"] = 1; d["a"] = 2; string s = ""; foreach (var kv in d) s += kv.Key; return s; }

    public static void Main()
    {
        Console.WriteLine(F());
    }
}
`],
    ["SortedDictionary values", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static string F() { var d = new SortedDictionary<string, int>(); d["b"] = 1; d["a"] = 2; string s = ""; foreach (var v in d.Values) s += v; return s; }

    public static void Main()
    {
        Console.WriteLine(F());
    }
}
`],
    ["SortedSet join", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static string F() { var s = new SortedSet<string>(); s.Add("b"); s.Add("a"); return string.Join(",", s); }

    public static void Main()
    {
        Console.WriteLine(F());
    }
}
`],
    ["grid Length", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static int F() { int[,] g = new int[2, 3]; return g.Length; }

    public static void Main()
    {
        Console.WriteLine(F());
    }
}
`],
    ["grid Clone", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static int F() { int[,] g = new int[2, 2]; int[,] k = (int[,])g.Clone(); k[1, 1] = 7; return g[1, 1]; }

    public static void Main()
    {
        Console.WriteLine(F());
    }
}
`],
    ["Keys.First", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static int F() { var d = new Dictionary<int, int>(); d[5] = 50; d[0] = 70; return d.Keys.First(); }

    public static void Main()
    {
        Console.WriteLine(F());
    }
}
`],
    ["Stack First", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static int F() { var st = new Stack<int>(); st.Push(5); st.Push(6); return st.First(); }

    public static void Main()
    {
        Console.WriteLine(F());
    }
}
`],
    ["Stack given as a sequence", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static int Head(IEnumerable<int> xs) { foreach (var x in xs) return x; return -1; }

    public static void Main()
    {
        var st = new Stack<int>(); st.Push(1); st.Push(2);
        Console.WriteLine(Head(st));
    }
}
`],
    ["LINQ is lazy", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static int F() { var xs = new List<int> { 1, 2, 3 }; var q = xs.Where(x => x > 1); xs.Add(10); return q.Count(); }

    public static void Main()
    {
        Console.WriteLine(F());
    }
}
`],
    ["copy plus initializer", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static int F() { int[] a = { 1, 2 }; var c = new List<int>(a) { 5 }; return c.Count; }

    public static void Main()
    {
        Console.WriteLine(F());
    }
}
`],
    ["set of arrays", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static int F() { var t = new HashSet<int[]>(); t.Add(new[] { 1 }); t.Add(new[] { 1 }); return t.Count; }

    public static void Main()
    {
        Console.WriteLine(F());
    }
}
`],
    ["list Equals", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static string F() { var a = new List<int> { 1 }; var b = new List<int> { 1 }; return a.Equals(b) ? "same" : "different"; }

    public static void Main()
    {
        Console.WriteLine(F());
    }
}
`],
    ["index before value", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static int F() { var st = new Stack<int>(); st.Push(5); st.Push(1); var a = new int[6]; a[st.Pop()] = st.Pop(); return a[1]; }

    public static void Main()
    {
        Console.WriteLine(F());
    }
}
`],
    ["StringBuilder alias", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static string F() { var a = new StringBuilder("x"); var b = a; b.Append("y"); return a.ToString(); }

    public static void Main()
    {
        Console.WriteLine(F());
    }
}
`],
    ["int.Parse accepts more", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static int F(string s) { return int.Parse(s); }

    public static void Main()
    {
        Console.WriteLine(F("1.0"));
    }
}
`],
    ["foreach with Add", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static int F() { var xs = new List<int> { 1, 2, 3 }; foreach (var x in xs) { if (x == 1) xs.Add(9); } return xs.Count; }

    public static void Main()
    {
        Console.WriteLine(F());
    }
}
`],
    ["foreach snapshot", String.raw`using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

public static class Work
{
    static int F() { var xs = new List<int> { 1, 2 }; int t = 0; foreach (var x in xs.ToArray()) { t += x; } int[] ys = { 1, 2 }; foreach (var y in ys) { t += y; ys[1] = 50; } return t; }

    public static void Main()
    {
        Console.WriteLine(F());
    }
}
`],
  ],
  typescript: [
    ["counting with || 0", String.raw`function f(ws: string[]): number { const c: Record<string, number> = {}; for (const w of ws) c[w] = (c[w] || 0) + 1; return c["b"]; }
console.log(f(["b", "b"]));
`],
    ["missing key compared with undefined", String.raw`function f(xs: number[]): number { const seen: Record<number, boolean> = {}; let d = 0; for (const x of xs) { if (seen[x]) d++; seen[x] = true; } return d; }
console.log(f([1, 1]));
`],
    ["list position past the end", String.raw`function f(xs: number[]): string { const v = xs[5]; return v === undefined ? "none" : "some"; }
console.log(f([1]));
`],
    ["set past the end", String.raw`function f(): number { const xs: number[] = []; xs[2] = 5; return xs.length; }
console.log(f());
`],
    ["index before value", String.raw`function f(): number { const st = [5, 1]; const a = [0, 0, 0, 0, 0, 0]; a[st.pop()!] = st.pop()!; return a[1]; }
console.log(f());
`],
    ["map key before value", String.raw`function f(): boolean { const q = [1, 2]; const m = new Map<number, number>(); m.set(q.shift()!, q.shift()!); return m.has(1); }
console.log(f() ? "has 1" : "has 2");
`],
    ["for-of snapshot", String.raw`function f(): number { const xs = [1, 2]; let t = 0; for (const x of xs) { t += x; xs[1] = 50; } return t; }
console.log(f());
`],
    ["map snapshot", String.raw`function f(): number { const m = new Map<string, number>([["a", 1], ["b", 2]]); let t = 0; for (const [k, v] of m) { t += v; m.set("b", 100); } return t; }
console.log(f());
`],
    ["set of arrays", String.raw`function f(): number { const s = new Set<number[]>(); s.add([1]); s.add([1]); return s.size; }
console.log(f());
`],
    ["map keyed by arrays", String.raw`function f(): number { const m = new Map<number[], number>(); m.set([1], 1); m.set([1], 2); return m.size; }
console.log(f());
`],
    ["number-like keys come first", String.raw`function f(): string { const o: Record<string, number> = {}; o["b"] = 1; o["2"] = 2; o["1"] = 3; return Object.keys(o).join(","); }
console.log(f());
`],
    ["forEach does not see pushed items", String.raw`function f(): number { const xs = [1, 2]; let n = 0; xs.forEach((x) => { n++; if (xs.length < 5) xs.push(0); }); return n; }
console.log(f());
`],
    ["divide by zero", String.raw`function f(a: number, b: number): string { return a / b > 100 ? "huge" : "small"; }
console.log(f(1, 0));
`],
  ],
};
