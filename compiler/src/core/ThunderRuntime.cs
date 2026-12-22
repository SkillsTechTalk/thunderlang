// ThunderRuntime.cs: written by the Thunder compiler next to compiled C#. Base class library only.
// The values and rules here are the Thunder engine's own (compiler/src/core/engine-values.mjs), ported line by line,
// so compiled C#, compiled TypeScript, the Thunder engine, and compiled Python say the same thing for the same program.
//
// Values:   whole number -> BigInteger      decimal number -> Dec (exact, like Python's Decimal)
//           money -> Money                  text -> string      yes/no -> bool      nothing -> null
//           list -> List<object> (a pair from a map is a Tuple)      map -> PyDict      set -> PySet
//           record -> RecordVal             date -> PyDate      queue -> Queue (a ring, quick at both ends)
#nullable disable
#pragma warning disable CS0162, CS0168, CS0219, CS8321
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Numerics;
using System.Text;
using System.Threading;

namespace Thunder
{
    public sealed class Where { public string file; public int line; public Where(string f, int l) { file = f; line = l; } }

    /** Every error a Thunder program can raise: a Thunder error (TC5xx) or one Python itself would raise. */
    public abstract class TErr : Exception
    {
        public List<Where> where;
        public string pyType;
        public bool thunder;
        protected TErr(string message) : base(message) { }
        /** In an app's own log: the Thunder line first, then .NET's stack trace. */
        public override string ToString() => where == null ? base.ToString() : T.describeError(this) + System.Environment.NewLine + base.ToString();
    }
    public sealed class ThunderErr : TErr
    {
        public string code;
        public ThunderErr(string code, string message, string pyType = "ThunderError") : base(message) { this.code = code; this.pyType = pyType; thunder = true; }
    }
    public sealed class PyErr : TErr
    {
        public object[] args;
        public PyErr(string pyType, string message, object[] args = null) : base(message) { this.pyType = pyType; this.args = args ?? new object[] { message }; }
    }

    public sealed class Frame { public string file; public int line; public Frame(string f, int l) { file = f; line = l; } }

    // ── Exact decimals: Python's Decimal with its default context (28 digits, half-even when a result is too long) ──
    public sealed class Dec
    {
        public readonly int s; public readonly BigInteger c; public readonly int e; // sign (0 or 1), coefficient >= 0, exponent
        const int PREC = 28;
        static readonly BigInteger TEN = 10;
        public readonly bool inf; // larger than every number (or, negative, smaller): "infinity"
        public Dec(int s, BigInteger c, int e) { this.s = s; this.c = c; this.e = e; }
        Dec(int s) { this.s = s; c = BigInteger.One; inf = true; }
        public static Dec Infinite(int s) => new Dec(s);
        static PyErr NoAnswer(string m) => new PyErr("InvalidOperation", m);
        public static BigInteger Pow10(int n) => BigInteger.Pow(TEN, n);
        static int Ndigits(BigInteger c) => c.IsZero ? 1 : c.ToString().Length;
        public static Dec Of(object x) => x is Dec d ? d : x is BigInteger b ? Int(b) : x is bool t ? Int(t ? BigInteger.One : BigInteger.Zero) : null;
        public static Dec Int(BigInteger n) => new Dec(n.Sign < 0 ? 1 : 0, BigInteger.Abs(n), 0);
        static readonly System.Text.RegularExpressions.Regex NUM = new System.Text.RegularExpressions.Regex(@"^([+-]?)([0-9]*)(?:\.([0-9]*))?(?:[eE]([+-]?[0-9]+))?$");
        public static Dec Parse(string text)
        {
            var m = NUM.Match(T.jsTrim(text).Replace("_", ""));
            if (!m.Success || (m.Groups[2].Value == "" && !m.Groups[3].Success)) return null;
            var frac = m.Groups[3].Success ? m.Groups[3].Value : "";
            var digits = (m.Groups[2].Value + frac);
            if (digits == "") digits = "0";
            return new Dec(m.Groups[1].Value == "-" ? 1 : 0, BigInteger.Parse(digits), (m.Groups[4].Success ? int.Parse(m.Groups[4].Value) : 0) - frac.Length);
        }
        public bool IsZero() => c.IsZero;
        public Dec Fix()
        {
            if (inf) return this;
            int d = Ndigits(c) - PREC;
            if (d <= 0) return this;
            var p = Pow10(d);
            var q = BigInteger.Divide(c, p);
            var r = BigInteger.Remainder(c, p);
            var half = 5 * Pow10(d - 1);
            if (r > half || (r == half && !q.IsEven)) q += 1;
            int ee = e + d;
            if (Ndigits(q) > PREC) { q /= TEN; ee += 1; }
            return new Dec(s, q, ee);
        }
        public BigInteger Signed() => s == 1 ? -c : c;
        public static Dec Add(Dec a, Dec b)
        {
            if (a.inf || b.inf) { if (a.inf && b.inf && a.s != b.s) throw NoAnswer("infinity minus infinity has no answer"); return a.inf ? a : b; }
            int ee = Math.Min(a.e, b.e);
            var x = a.Signed() * Pow10(a.e - ee); var y = b.Signed() * Pow10(b.e - ee);
            var sum = x + y;
            int sg;
            if (sum.IsZero) sg = a.s == 1 && b.s == 1 && a.c.IsZero && b.c.IsZero ? 1 : (a.c.IsZero && b.c.IsZero ? Math.Min(a.s, b.s) : 0);
            else sg = sum.Sign < 0 ? 1 : 0;
            return new Dec(sg, BigInteger.Abs(sum), ee).Fix();
        }
        public Dec Negated() => inf ? new Dec(s == 1 ? 0 : 1) : new Dec(s == 1 ? 0 : 1, c, e);
        public static Dec Sub(Dec a, Dec b) => Add(a, b.Negated());
        public static Dec Mul(Dec a, Dec b)
        {
            if (a.inf || b.inf) { if ((!a.inf && a.c.IsZero) || (!b.inf && b.c.IsZero)) throw NoAnswer("zero times infinity has no answer"); return new Dec(a.s ^ b.s); }
            return new Dec(a.s ^ b.s, a.c * b.c, a.e + b.e).Fix();
        }
        public static Dec Div(Dec a, Dec b)
        {
            int sg = a.s ^ b.s;
            if (a.inf) { if (b.inf) throw NoAnswer("infinity divided by infinity has no answer"); return new Dec(sg); }
            if (b.inf) return new Dec(sg, BigInteger.Zero, 0);
            if (a.c.IsZero) return new Dec(sg, BigInteger.Zero, a.e - b.e).Fix();
            int shift = Ndigits(b.c) - Ndigits(a.c) + PREC + 1;
            int exp = a.e - b.e - shift;
            BigInteger coeff, rem;
            if (shift >= 0) { var n = a.c * Pow10(shift); coeff = BigInteger.DivRem(n, b.c, out rem); }
            else { var d = b.c * Pow10(-shift); coeff = BigInteger.DivRem(a.c, d, out rem); }
            if (!rem.IsZero) { if ((coeff % 5).IsZero) coeff += 1; }
            else { int ideal = a.e - b.e; while (exp < ideal && (coeff % TEN).IsZero) { coeff /= TEN; exp += 1; } }
            return new Dec(sg, coeff, exp).Fix();
        }
        public static Dec Rem(Dec a, Dec b)
        {
            if (a.inf) throw NoAnswer("infinity has no remainder");
            if (b.inf) return a;
            int ee = Math.Min(a.e, b.e);
            var x = a.c * Pow10(a.e - ee); var y = b.c * Pow10(b.e - ee);
            return new Dec(a.s, x % y, ee).Fix();
        }
        public Dec Neg() => inf ? Negated() : (c.IsZero ? new Dec(0, BigInteger.Zero, e) : Negated()).Fix();
        public Dec Abs() => inf ? new Dec(0) : new Dec(0, c, e).Fix();
        public static int Cmp(Dec a, Dec b)
        {
            if (a.inf || b.inf) { static int side(Dec x) => x.inf ? (x.s == 1 ? -1 : 1) : 0; return Math.Sign(side(a) - side(b)); }
            int ee = Math.Min(a.e, b.e);
            var x = a.Signed() * Pow10(a.e - ee); var y = b.Signed() * Pow10(b.e - ee);
            return x < y ? -1 : x > y ? 1 : 0;
        }
        public Dec QuantizeHalfUp(int ee)
        {
            if (inf) throw T.KindMismatch("Infinity can't be rounded.");
            if (ee <= e) return new Dec(s, c * Pow10(e - ee), ee);
            var p = Pow10(ee - e);
            var q = BigInteger.Divide(c, p);
            if ((c % p) * 2 >= p) q += 1;
            return new Dec(s, q, ee);
        }
        public bool IsIntegral() { if (inf) return false; if (e >= 0) return true; return (c % Pow10(-e)).IsZero; }
        public BigInteger ToBigInt() { var v = e >= 0 ? c * Pow10(e) : BigInteger.Divide(c, Pow10(-e)); return s == 1 ? -v : v; }
        public override string ToString()
        {
            if (inf) return s == 1 ? "-infinity" : "infinity";
            var digits = c.ToString();
            int left = e + digits.Length;
            int dot = e <= 0 && left > -6 ? left : 1;
            string ip, fp;
            if (dot <= 0) { ip = "0"; fp = "." + new string('0', -dot) + digits; }
            else if (dot >= digits.Length) { ip = digits + new string('0', dot - digits.Length); fp = ""; }
            else { ip = digits.Substring(0, dot); fp = "." + digits.Substring(dot); }
            var ex = left == dot ? "" : "E" + (left - dot >= 0 ? "+" : "") + (left - dot);
            return (s == 1 ? "-" : "") + ip + fp + ex;
        }
        public string ToFixed(int? places = null, bool group = false)
        {
            if (inf) return ToString();
            var d = this;
            if (places != null) d = d.RoundHalfEven(-places.Value);
            var digits = d.c.ToString();
            int dot = (d.c.IsZero && d.e > 0 ? 0 : d.e) + digits.Length; // 0E+1 is 0
            string ip, fp;
            if (dot < 0) { ip = "0"; fp = new string('0', -dot) + digits; }
            else if (dot > digits.Length) { ip = digits + new string('0', dot - digits.Length); fp = ""; }
            else { ip = digits.Substring(0, dot); if (ip == "") ip = "0"; fp = digits.Substring(dot); }
            if (group) ip = T.groupThousands(ip);
            return (d.s == 1 ? "-" : "") + ip + (fp != "" ? "." + fp : "");
        }
        public Dec RoundHalfEven(int ee)
        {
            if (ee <= e) return new Dec(s, c * Pow10(e - ee), ee);
            var p = Pow10(ee - e);
            var q = BigInteger.Divide(c, p);
            var r = BigInteger.Remainder(c, p);
            if (r * 2 > p || (r * 2 == p && !q.IsEven)) q += 1;
            return new Dec(s, q, ee);
        }
        public string Key()
        {
            if (inf) return s == 1 ? "-inf" : "inf";
            if (c.IsZero) return "0";
            var cc = c; int ee = e;
            while ((cc % TEN).IsZero) { cc /= TEN; ee += 1; }
            return (s == 1 ? "-" : "") + cc.ToString() + "e" + ee;
        }
        /** The same for equal numbers, whole or not (1 and 1.0): a whole number of everyday size hashes as a long. */
        public static int Hash(object x)
        {
            if (x is BigInteger n) return n >= long.MinValue && n <= long.MaxValue ? ((long)n).GetHashCode() : Int(n).Key().GetHashCode();
            var d = Of(x);
            if (d.c.IsZero) return 0L.GetHashCode();
            if (!d.inf && d.e <= 18 && (d.e >= 0 || -d.e < Ndigits(d.c)) && d.IsIntegral()) { var v = d.ToBigInt(); if (v >= long.MinValue && v <= long.MaxValue) return ((long)v).GetHashCode(); }
            return d.Key().GetHashCode();
        }
    }

    public sealed class Money
    {
        public readonly Dec amount;
        public Money(Dec amount) { this.amount = amount; }
        public static Money Of(object x)
        {
            if (x is Money m) return m;
            if (x is string str)
            {
                var d = Dec.Parse(str.Replace(",", "").Replace("$", "").Trim());
                if (d == null) throw new PyErr("InvalidOperation", "[<class 'decimal.ConversionSyntax'>]");
                return new Money(d);
            }
            return new Money(T.toDec(x));
        }
        public override string ToString()
        {
            var a = amount;
            int places = a.e < 0 ? Math.Max(2, -a.e) : 2;
            return (a.s == 1 && !a.c.IsZero ? "-$" : "$") + a.Abs().ToFixed(places, true);
        }
    }

    public sealed class PyDate
    {
        public readonly int y, m, d;
        public PyDate(int y, int m, int d) { this.y = y; this.m = m; this.d = d; }
        public string Iso() => y.ToString().PadLeft(4, '0') + "-" + m.ToString().PadLeft(2, '0') + "-" + d.ToString().PadLeft(2, '0');
        public int Num() => y * 10000 + m * 100 + d;
        public static PyDate Today() { var t = DateTime.Now; return new PyDate(t.Year, t.Month, t.Day); }
        static readonly System.Text.RegularExpressions.Regex DATE = new System.Text.RegularExpressions.Regex(@"^([0-9]{4})-?([0-9]{2})-?([0-9]{2})$");
        public static PyDate Parse(string text)
        {
            var mm = DATE.Match(text);
            if (!mm.Success) return null;
            int yy = int.Parse(mm.Groups[1].Value), mo = int.Parse(mm.Groups[2].Value), dd = int.Parse(mm.Groups[3].Value);
            int[] days = { 31, (yy % 4 == 0 && yy % 100 != 0) || yy % 400 == 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31 };
            if (yy < 1 || mo < 1 || mo > 12 || dd < 1 || dd > days[mo - 1]) return null;
            return new PyDate(yy, mo, dd);
        }
    }

    public sealed class Tuple { public readonly List<object> items; public Tuple(List<object> items) { this.items = items; } }

    /// <summary>
    /// A queue: items in a row that is quick at both ends (Python's collections.deque). The items sit in a ring: a block
    /// of slots (a power of two of them), with head the slot of the first item, so the item at index i is in slot
    /// (head + i) mod slots. Adding or taking at either end moves no other item. The block is doubled when it is full and
    /// halved when three quarters of it are empty: only then are the items moved (each once), which is fewer than two
    /// moves for each add or take however many there are. A taken slot is cleared, so it does not keep its item alive.
    /// Not a list: a queue never equals a list, and list-only steps refuse it.
    /// </summary>
    public sealed class Queue
    {
        object[] buf = new object[8];
        int head;
        public int Size { get; private set; }
        public static Queue Of(IEnumerable<object> items) { var q = new Queue(); foreach (var x in items) q.AddLast(x); return q; }
        public object At(int i) => buf[(head + i) & (buf.Length - 1)];
        void Resize(int slots)
        {
            var b = new object[slots];
            for (int i = 0; i < Size; i++) b[i] = At(i);
            buf = b; head = 0;
        }
        public void AddLast(object x) { if (Size == buf.Length) Resize(Size * 2); buf[(head + Size) & (buf.Length - 1)] = x; Size++; }
        public void AddFirst(object x) { if (Size == buf.Length) Resize(Size * 2); head = (head - 1) & (buf.Length - 1); buf[head] = x; Size++; }
        public object TakeFirst() { var x = buf[head]; buf[head] = null; head = (head + 1) & (buf.Length - 1); Size--; Fit(); return x; }
        public object TakeLast() { int at = (head + Size - 1) & (buf.Length - 1); var x = buf[at]; buf[at] = null; Size--; Fit(); return x; }
        void Fit() { if (buf.Length > 8 && Size * 4 <= buf.Length) Resize(buf.Length / 2); }
        /// <summary>The items front first, as a new list (changing the queue later does not change it).</summary>
        public List<object> Items() { var out_ = new List<object>(Size); for (int i = 0; i < Size; i++) out_.Add(At(i)); return out_; }
    }

    public sealed class NotGiven { }

    /** When two keys are the same: the way Python compares them (1 == 1.0 == True); a list by its items. */
    sealed class SameKey : IEqualityComparer<object>
    {
        public static readonly SameKey It = new SameKey();
        public static readonly object NOTHING = new object(); // a Dictionary takes no null key
        static bool num(object k) => k is BigInteger || k is Dec || k is bool;
        static List<object> items(object k) => k is List<object> l ? l : k is Tuple t ? t.items : null;
        public int GetHashCode(object k)
        {
            if (k is string s) return s.GetHashCode();
            if (num(k)) return Dec.Hash(k);
            if (k == null || k == NOTHING) return 1;
            if (k is Money m) return Dec.Hash(m.amount) ^ 0x5bd1e995;
            if (k is PyDate d) return d.Num();
            if (k is NotGiven) return 2;
            var xs = items(k);
            if (k is FuncVal) throw T.KindMismatch("A function can't be a key, or be in a set.");
            if (xs == null) throw T.TypeErr("unhashable type: '" + T.typeName(k) + "'");
            var h = new HashCode();
            foreach (var x in xs) h.Add(GetHashCode(x));
            return h.ToHashCode();
        }
        public new bool Equals(object a, object b)
        {
            if (ReferenceEquals(a, b)) return true;
            if (a is string s) return b is string t && string.Equals(s, t, StringComparison.Ordinal);
            if (num(a)) return num(b) && (a is BigInteger x && b is BigInteger y ? x == y : Dec.Of(a).Key() == Dec.Of(b).Key());
            if (a is Money m) return b is Money n && m.amount.Key() == n.amount.Key();
            if (a is PyDate d) return b is PyDate e && d.Num() == e.Num();
            var xs = items(a); var ys = items(b);
            if (xs == null || ys == null || xs.Count != ys.Count) return false;
            for (int i = 0; i < xs.Count; i++) if (!Equals(xs[i], ys[i])) return false;
            return true;
        }
    }

    /** A Python dict: the order its keys were added is kept. Finding, adding, and removing take the same time at any size. */
    public class PyDict
    {
        sealed class Node { public object k, v; public Node before, after; }
        readonly Dictionary<object, Node> m = new Dictionary<object, Node>(SameKey.It);
        Node first, last;
        /** A list used as a key is kept as it was then: changing the list later does not change the key. */
        static object KeyCopy(object k) => k is List<object> l ? l.Select(KeyCopy).ToList() : k is Tuple t ? new Tuple(t.items.Select(KeyCopy).ToList()) : k;
        Node Slot(object k)
        {
            k ??= SameKey.NOTHING;
            if (m.Count == 0) SameKey.It.GetHashCode(k); // a value that can't be a key is an error in an empty map too
            return m.TryGetValue(k, out var n) ? n : null;
        }
        /**
         * Whether two keys Python counts as one are one key in Thunder too. Yes/no is not a number, so true is not the
         * key 1 and false is not the key 0 (in Python they are), also inside a list used as a key.
         */
        static bool Alike(object a, object b)
        {
            if (a is bool || b is bool) return a is bool && b is bool;
            var xs = a is List<object> l ? l : a is Tuple t ? t.items : null;
            if (xs == null) return true;
            var ys = b is List<object> l2 ? l2 : ((Tuple)b).items;
            for (int i = 0; i < xs.Count; i++) if (!Alike(xs[i], ys[i])) return false;
            return true;
        }
        /** The entry for k: the one Python finds, unless one key is yes/no and the other a number. */
        Node Find(object k) { var n = Slot(k); return n != null && Alike(n.k, k) ? n : null; }
        public bool Has(object k) => Find(k) != null;
        public bool TryGet(object k, out object v) { var n = Find(k); v = n?.v; return n != null; }
        public object Get(object k) => Find(k)?.v;
        public void Set(object k, object v)
        {
            var n = Slot(k);
            if (n != null)
            {
                // Yes and 1 (or no and 0) can't both be keys: not every language Thunder runs on can keep them apart here.
                if (!Alike(n.k, k)) throw T.KindMismatch(this is PySet
                    ? "This set already holds " + T.show(n.k) + ", so " + T.show(k) + " can't be in it too. Keep yes/no and numbers in separate sets."
                    : "This map already has the key " + T.show(n.k) + ", so " + T.show(k) + " can't be a key in it too. Keep yes/no and numbers in separate maps.");
                n.v = v; return;
            }
            n = new Node { k = KeyCopy(k), v = v, before = last };
            m[n.k ?? SameKey.NOTHING] = n;
            if (last == null) first = n; else last.after = n;
            last = n;
        }
        public void Delete(object k)
        {
            var n = Find(k);
            if (n == null) return;
            m.Remove(n.k ?? SameKey.NOTHING);
            if (n.before == null) first = n.after; else n.before.after = n.after;
            if (n.after == null) last = n.before; else n.after.before = n.before;
        }
        public int Size => m.Count;
        public object FirstKey => first.k;
        public object LastKey => last.k;
        public IEnumerable<object[]> Entries() { for (var n = first; n != null; n = n.after) yield return new[] { n.k, n.v }; }
        public List<object> Keys() { var out_ = new List<object>(m.Count); for (var n = first; n != null; n = n.after) out_.Add(n.k); return out_; }
        public List<object> Values() { var out_ = new List<object>(m.Count); for (var n = first; n != null; n = n.after) out_.Add(n.v); return out_; }
        public List<object> Items() => Entries().Select(e => (object)new Tuple(e.ToList())).ToList();
    }

    /** A set: a map whose keys are its items (each once, in the order they were added). */
    public sealed class PySet : PyDict { }

    public sealed class FieldDef { public string py; public string k; public FieldDef(string py, string k) { this.py = py; this.k = k; } }
    public sealed class Rule { public Func<object, object> cond; public string text; public int line; public Rule(Func<object, object> c, string t, int l) { cond = c; text = t; line = l; } }
    public sealed class RecordKind
    {
        public string py; public List<FieldDef> fields; public Dictionary<string, Rule[]> rules;
    }
    /// A function kept as a value (the function double): what it uses of the functions around it, and how to run it.
    public sealed class FuncVal { public string id, text; public int n; public object[] caps; public Func<object[], object> run; }

    public sealed class RecordVal
    {
        public readonly RecordKind cls;
        public readonly Dictionary<string, object> f = new Dictionary<string, object>();
        public RecordVal(RecordKind cls) { this.cls = cls; }
    }

    /** Sorting the way V8's Array.prototype.sort does (TimSort), so a comparison that fails fails on the same pair. */
    static class V8Sort
    {
        public static void Sort<TItem>(TItem[] a, Func<TItem, TItem, int> cmp)
        {
            int length = a.Length;
            if (length < 2) return;
            int remaining = length, low = 0;
            int minRun = MinRun(remaining);
            var runs = new List<(int, int)>();
            while (remaining != 0)
            {
                int run = CountAndMakeRun(a, low, low + remaining, cmp);
                if (run < minRun)
                {
                    int forced = Math.Min(minRun, remaining);
                    BinaryInsertion(a, low, low + run, low + forced, cmp);
                    run = forced;
                }
                runs.Add((low, run));
                low += run; remaining -= run;
            }
            // Longer arrays (64 or more items): merge the runs in order (stable).
            while (runs.Count > 1)
            {
                var (b1, l1) = runs[0]; var (b2, l2) = runs[1];
                var merged = new TItem[l1 + l2];
                int i = b1, j = b2, k = 0;
                while (i < b1 + l1 && j < b2 + l2) merged[k++] = cmp(a[j], a[i]) < 0 ? a[j++] : a[i++];
                while (i < b1 + l1) merged[k++] = a[i++];
                while (j < b2 + l2) merged[k++] = a[j++];
                Array.Copy(merged, 0, a, b1, merged.Length);
                runs.RemoveAt(1); runs[0] = (b1, l1 + l2);
            }
        }
        static int MinRun(int n) { int r = 0; while (n >= 64) { r |= n & 1; n >>= 1; } return n + r; }
        static int CountAndMakeRun<TItem>(TItem[] a, int lowArg, int high, Func<TItem, TItem, int> cmp)
        {
            int low = lowArg + 1;
            if (low == high) return 1;
            int runLength = 2;
            var elementLow = a[low]; var elementLowPre = a[low - 1];
            int order = cmp(elementLow, elementLowPre);
            bool desc = order < 0;
            var previous = elementLow;
            for (int idx = low + 1; idx < high; ++idx)
            {
                var current = a[idx];
                order = cmp(current, previous);
                if (desc) { if (order >= 0) break; }
                else { if (order < 0) break; }
                previous = current;
                ++runLength;
            }
            if (desc) Array.Reverse(a, lowArg, runLength);
            return runLength;
        }
        static void BinaryInsertion<TItem>(TItem[] a, int low, int startArg, int high, Func<TItem, TItem, int> cmp)
        {
            int start = low == startArg ? startArg + 1 : startArg;
            for (; start < high; ++start)
            {
                int left = low, right = start;
                var pivot = a[start];
                while (left < right)
                {
                    int mid = left + ((right - left) >> 1);
                    int order = cmp(pivot, a[mid]);
                    if (order < 0) right = mid; else left = mid + 1;
                }
                for (int p = start; p > left; --p) a[p] = a[p - 1];
                a[left] = pivot;
            }
        }
    }

    public static partial class T
    {
        public static readonly object NOT_GIVEN = new NotGiven();
        public const int MAX_FRAMES = 997;

        // ── Errors ──────────────────────────────────────────────────────────────────────────────────────────────
        public static ThunderErr Stop(object m) => new ThunderErr("TC507", (string)m, "Stop");
        public static ThunderErr RuleBroken(string m) => new ThunderErr("TC504", m, "RuleBroken");
        public static ThunderErr ExpectationFailed(string m) => new ThunderErr("TC505", m, "ExpectationFailed");
        public static ThunderErr KindMismatch(string m) => new ThunderErr("TC506", m, "TypeError");
        public static ThunderErr ConversionFailed(string m) => new ThunderErr("TC509", m, "ValueError");
        /// <summary>A name's value, or the error for a name no line has set yet.</summary>
        public static object wasSet(object v, string py) { if (v is NotGiven) throw MissingValue("\"" + py.Replace('_', ' ').Trim() + "\" has no value here: the line that sets it has not run."); return v; }
        public static ThunderErr MissingValue(string m) => new ThunderErr("TC503", m, "LookupError");
        public static ThunderErr DividedByZero(string m) => new ThunderErr("TC501", m, "ZeroDivisionError");
        public static PyErr TypeErr(string m) => new PyErr("TypeError", m);

        public static string explain(TErr e)
        {
            if (e.thunder) return e.Message;
            var t = e.pyType;
            if (t == "ZeroDivisionError" || t == "DivisionByZero") return "You divided by zero.";
            if (t == "InvalidOperation") return "This calculation has no answer (for example, zero divided by zero).";
            if (t == "KeyError") return "There is no entry for " + show(((PyErr)e).args.Length > 0 ? ((PyErr)e).args[0] : null) + ".";
            if ((t == "TypeError" || t == "AttributeError") && e.Message.Contains("NoneType")) return "A value was nothing where a value was needed.";
            if (t == "TypeError") return "Values of different kinds were mixed (" + e.Message + ").";
            if (t == "RecursionError") return "A function called itself too deeply (more than 997 calls inside each other), so it was stopped. Check that it has a step that answers without calling itself and that each call comes closer to it, or use a loop (Repeat, For each) for a long count.";
            return t + ": " + e.Message;
        }
        /** "line 3, 998 times over, then line 5": a run of three or more of one line is said once. */
        public static string callerChain(List<string> lines)
        {
            var parts = new List<string>();
            for (int i = 0; i < lines.Count;)
            {
                int j = i;
                while (j < lines.Count && lines[j] == lines[i]) j++;
                if (j - i >= 3) parts.Add("line " + lines[i] + ", " + (j - i) + " times over");
                else for (int k = i; k < j; k++) parts.Add("line " + lines[k]);
                i = j;
            }
            return string.Join(", then ", parts);
        }
        public static string codeOf(TErr e)
        {
            if (e is ThunderErr te) return te.code;
            var t = e.pyType;
            if (t == "ZeroDivisionError" || t == "DivisionByZero") return "TC501";
            if ((t == "TypeError" || t == "AttributeError") && e.Message.Contains("NoneType")) return "TC502";
            if (t == "KeyError") return "TC503";
            if (t == "TypeError") return "TC506";
            if (t == "RecursionError") return "TC512";
            return "TC508";
        }
        public static TErr asPyErr(Exception e)
        {
            if (e is TErr t) return t;
            if (e is InsufficientExecutionStackException) return new PyErr("RecursionError", "maximum recursion depth exceeded");
            System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(e).Throw();
            return null;
        }

        // ── JavaScript string behavior the engine relies on ───────────────────────────────────────────────────────
        /** Code points, the way JavaScript's Array.from(string) splits text (a lone surrogate stays itself). */
        public static List<string> chars(string s)
        {
            var out_ = new List<string>(s.Length);
            for (int i = 0; i < s.Length;)
            {
                if (char.IsHighSurrogate(s[i]) && i + 1 < s.Length && char.IsLowSurrogate(s[i + 1])) { out_.Add(s.Substring(i, 2)); i += 2; }
                else { out_.Add(s[i].ToString()); i++; }
            }
            return out_;
        }
        /** No letter here takes two UTF-16 units (an emoji does), so a position in the text is an index. */
        static bool plain(string s) => s.AsSpan().IndexOfAnyInRange('\ud800', '\udfff') < 0;
        static int strLen(string s)
        {
            int n = s.Length;
            if (!plain(s)) for (int i = 1; i < s.Length; i++) if (char.IsLowSurrogate(s[i]) && char.IsHighSurrogate(s[i - 1])) n--;
            return n;
        }
        static int cp(string ch) => ch.Length == 2 ? char.ConvertToUtf32(ch[0], ch[1]) : ch[0];
        /** JavaScript's \s (with the u flag). */
        static bool jsSpace(char ch) => ch == '\t' || ch == '\n' || ch == '\v' || ch == '\f' || ch == '\r' || ch == ' ' || ch == '\u00a0' || ch == '\u1680' || (ch >= '\u2000' && ch <= '\u200a') || ch == '\u2028' || ch == '\u2029' || ch == '\u202f' || ch == '\u205f' || ch == '\u3000' || ch == '\ufeff';
        static bool pySpace(char ch) => (jsSpace(ch) && ch != '\ufeff') || (ch >= '\x1c' && ch <= '\x1f') || ch == '\x85';
        public static string jsTrim(string s) { int i = 0, j = s.Length; while (i < j && jsSpace(s[i])) i++; while (j > i && jsSpace(s[j - 1])) j--; return s.Substring(i, j - i); }
        public static string pyStrip(string s) { int i = 0, j = s.Length; while (i < j && pySpace(s[i])) i++; while (j > i && pySpace(s[j - 1])) j--; return s.Substring(i, j - i); }
        public static List<object> pySplit(string s)
        {
            var out_ = new List<object>(); var sb = new StringBuilder();
            foreach (var ch in s) { if (pySpace(ch)) { if (sb.Length > 0) { out_.Add(sb.ToString()); sb.Clear(); } } else sb.Append(ch); }
            if (sb.Length > 0) out_.Add(sb.ToString());
            return out_;
        }
        public static List<object> splitLines(string s)
        {
            var out_ = new List<object>(); int start = 0, i = 0;
            while (i < s.Length)
            {
                char ch = s[i];
                if (ch == '\r' && i + 1 < s.Length && s[i + 1] == '\n') { out_.Add(s.Substring(start, i - start)); i += 2; start = i; continue; }
                if (ch == '\n' || ch == '\r' || ch == '\v' || ch == '\f' || ch == '\x1c' || ch == '\x1d' || ch == '\x1e' || ch == '\x85' || ch == '\u2028' || ch == '\u2029') { out_.Add(s.Substring(start, i - start)); i++; start = i; continue; }
                i++;
            }
            if (start < s.Length) out_.Add(s.Substring(start));
            return out_;
        }
        public static string groupThousands(string ip)
        {
            var sb = new StringBuilder();
            for (int i = 0; i < ip.Length; i++) { if (i > 0 && (ip.Length - i) % 3 == 0) sb.Append(','); sb.Append(ip[i]); }
            return sb.ToString();
        }
        // Lowercase as Python and JavaScript do, including Unicode's Final_Sigma rule (.NET's ToLowerInvariant has no
        // context, so a word-final Σ would become σ instead of ς).
        static string jsLower(string s)
        {
            // ToLowerInvariant maps one UTF-16 unit to one, so positions line up for the Σ pass. It leaves İ as it is;
            // Python and JavaScript give i followed by a combining dot, so that is done last.
            var sb = new StringBuilder(s.ToLowerInvariant());
            if (s.IndexOf('Σ') >= 0) for (int i = 0; i < s.Length; i++) if (s[i] == 'Σ' && finalSigma(s, i)) sb[i] = 'ς';
            return sb.ToString().Replace("İ", "i\u0307");
        }
        static bool finalSigma(string s, int i)
        {
            static bool cased(char c) => char.IsUpper(c) || char.IsLower(c) || CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.TitlecaseLetter;
            static bool ignorable(char c) { var k = CharUnicodeInfo.GetUnicodeCategory(c); return k == UnicodeCategory.NonSpacingMark || k == UnicodeCategory.EnclosingMark || k == UnicodeCategory.Format || k == UnicodeCategory.ModifierLetter || k == UnicodeCategory.ModifierSymbol || c == '\'' || c == '.' || c == ':' || c == '’' || c == '·'; }
            bool before = false;
            for (int j = i - 1; j >= 0; j--) { if (ignorable(s[j])) continue; before = cased(s[j]); break; }
            if (!before) return false;
            for (int j = i + 1; j < s.Length; j++) { if (ignorable(s[j])) continue; return !cased(s[j]); }
            return true;
        }
        // The letters whose uppercase is more than one letter (Unicode's SpecialCasing): each, then its uppercase.
        static readonly Dictionary<char, string> upperLong = "\u00dfSS \u0149\u02bcN \u01f0J\u030c \u0390\u0399\u0308\u0301 \u03b0\u03a5\u0308\u0301 \u0587\u0535\u0552 \u1e96H\u0331 \u1e97T\u0308 \u1e98W\u030a \u1e99Y\u030a \u1e9aA\u02be \u1f50\u03a5\u0313 \u1f52\u03a5\u0313\u0300 \u1f54\u03a5\u0313\u0301 \u1f56\u03a5\u0313\u0342 \u1f80\u1f08\u0399 \u1f81\u1f09\u0399 \u1f82\u1f0a\u0399 \u1f83\u1f0b\u0399 \u1f84\u1f0c\u0399 \u1f85\u1f0d\u0399 \u1f86\u1f0e\u0399 \u1f87\u1f0f\u0399 \u1f88\u1f08\u0399 \u1f89\u1f09\u0399 \u1f8a\u1f0a\u0399 \u1f8b\u1f0b\u0399 \u1f8c\u1f0c\u0399 \u1f8d\u1f0d\u0399 \u1f8e\u1f0e\u0399 \u1f8f\u1f0f\u0399 \u1f90\u1f28\u0399 \u1f91\u1f29\u0399 \u1f92\u1f2a\u0399 \u1f93\u1f2b\u0399 \u1f94\u1f2c\u0399 \u1f95\u1f2d\u0399 \u1f96\u1f2e\u0399 \u1f97\u1f2f\u0399 \u1f98\u1f28\u0399 \u1f99\u1f29\u0399 \u1f9a\u1f2a\u0399 \u1f9b\u1f2b\u0399 \u1f9c\u1f2c\u0399 \u1f9d\u1f2d\u0399 \u1f9e\u1f2e\u0399 \u1f9f\u1f2f\u0399 \u1fa0\u1f68\u0399 \u1fa1\u1f69\u0399 \u1fa2\u1f6a\u0399 \u1fa3\u1f6b\u0399 \u1fa4\u1f6c\u0399 \u1fa5\u1f6d\u0399 \u1fa6\u1f6e\u0399 \u1fa7\u1f6f\u0399 \u1fa8\u1f68\u0399 \u1fa9\u1f69\u0399 \u1faa\u1f6a\u0399 \u1fab\u1f6b\u0399 \u1fac\u1f6c\u0399 \u1fad\u1f6d\u0399 \u1fae\u1f6e\u0399 \u1faf\u1f6f\u0399 \u1fb2\u1fba\u0399 \u1fb3\u0391\u0399 \u1fb4\u0386\u0399 \u1fb6\u0391\u0342 \u1fb7\u0391\u0342\u0399 \u1fbc\u0391\u0399 \u1fc2\u1fca\u0399 \u1fc3\u0397\u0399 \u1fc4\u0389\u0399 \u1fc6\u0397\u0342 \u1fc7\u0397\u0342\u0399 \u1fcc\u0397\u0399 \u1fd2\u0399\u0308\u0300 \u1fd3\u0399\u0308\u0301 \u1fd6\u0399\u0342 \u1fd7\u0399\u0308\u0342 \u1fe2\u03a5\u0308\u0300 \u1fe3\u03a5\u0308\u0301 \u1fe4\u03a1\u0313 \u1fe6\u03a5\u0342 \u1fe7\u03a5\u0308\u0342 \u1ff2\u1ffa\u0399 \u1ff3\u03a9\u0399 \u1ff4\u038f\u0399 \u1ff6\u03a9\u0342 \u1ff7\u03a9\u0342\u0399 \u1ffc\u03a9\u0399 \ufb00FF \ufb01FI \ufb02FL \ufb03FFI \ufb04FFL \ufb05ST \ufb06ST \ufb13\u0544\u0546 \ufb14\u0544\u0535 \ufb15\u0544\u053b \ufb16\u054e\u0546 \ufb17\u0544\u053d".Split(' ').ToDictionary(w => w[0], w => w.Substring(1));
        static string jsUpper(string s)
        {
            var sb = new StringBuilder();
            foreach (var c in s.ToUpperInvariant()) { if (upperLong.TryGetValue(c, out var t)) sb.Append(t); else sb.Append(c); }
            return sb.ToString();
        }

        // ── Kinds ───────────────────────────────────────────────────────────────────────────────────────────────
        public static bool isInt(object x) => x is BigInteger;
        public static bool isNumber(object x) => x is BigInteger || x is Dec;
        static bool isIntLike(object x) => x is BigInteger || x is bool;
        static bool isNumLike(object x) => isIntLike(x) || x is Dec;
        static BigInteger asBig(object x) => x is bool b ? (b ? BigInteger.One : BigInteger.Zero) : (BigInteger)x;
        static int numCmp(object a, object b)
        {
            if (isIntLike(a) && isIntLike(b)) { var x = asBig(a); var y = asBig(b); return x < y ? -1 : x > y ? 1 : 0; }
            return Dec.Cmp(Dec.Of(a), Dec.Of(b));
        }
        /** JavaScript's a === b: equal primitives, or the same object. */
        static bool same(object a, object b)
        {
            if (a == null || b == null) return a == null && b == null;
            if (a is BigInteger x && b is BigInteger y) return x == y;
            if (a is string s1 && b is string s2) return string.Equals(s1, s2, StringComparison.Ordinal);
            if (a is bool b1 && b is bool b2) return b1 == b2;
            return ReferenceEquals(a, b);
        }

        public static FuncVal makeFunction(string id, string text, int n, object[] caps, Func<object[], object> run) => new FuncVal { id = id, text = text, n = n, caps = caps, run = run };
        /// check with x: calls the function a name holds.
        public static object callFunction(object f, object given)
        {
            var xs = (List<object>)given;
            if (!(f is FuncVal v)) throw KindMismatch("This needs a function to call, but it is " + describe(f) + ".");
            if (xs.Count != v.n) throw KindMismatch("\"" + v.text + "\" receives " + v.n + " value" + (v.n == 1 ? "" : "s") + ", but " + xs.Count + (xs.Count == 1 ? " was" : " were") + " given.");
            return v.run(v.caps.Concat(xs).ToArray());
        }

        public static string typeName(object v)
        {
            if (v is FuncVal) return "function";
            if (v == null) return "NoneType";
            if (v is bool) return "bool";
            if (v is BigInteger) return "int";
            if (v is string) return "str";
            if (v is Dec) return "decimal.Decimal";
            if (v is Money) return "Money";
            if (v is List<object>) return "list";
            if (v is Tuple) return "tuple";
            if (v is Queue) return "collections.deque";
            if (v is PySet) return "set";
            if (v is PyDict) return "dict";
            if (v is PyDate) return "datetime.date";
            if (v is RecordVal r) return r.cls.py;
            if (v is NotGiven) return "_NotGiven";
            return "object";
        }
        static string shortName(object v) => v is Dec ? "Decimal" : v is PyDate ? "date" : typeName(v);

        public static string describe(object v)
        {
            if (v == null) return "nothing";
            if (v is bool) return "a yes/no value";
            if (v is string s) return "the text \"" + s + "\"";
            if (isNumber(v)) return "the number " + show(v);
            if (v is Money m) return m.ToString();
            if (v is FuncVal fv) return "the function " + fv.text;
            if (v is Queue) return "a queue";
            return "a value (" + shortName(v) + ")";
        }

        public static string show(object v)
        {
            if (v == null) return "nothing";
            if (v is bool b) return b ? "yes" : "no";
            if (v is Dec d) { var t = d.ToFixed(); t = t.Contains('.') ? t.TrimEnd('0').TrimEnd('.') : t; return t == "-0" ? "0" : t; } // zero has no sign
            if (v is List<object> l) return "[" + string.Join(", ", l.Select(show)) + "]";
            if (v is Tuple tu) return "[" + string.Join(", ", tu.items.Select(show)) + "]";
            if (v is Queue qu) return "[" + string.Join(", ", qu.Items().Select(show)) + "]"; // front first, as a list of the same items
            if (v is PySet set) return "{" + string.Join(", ", set.Keys().Select(show)) + "}";
            if (v is PyDict m) return "{" + string.Join(", ", m.Entries().Select(e => show(e[0]) + ": " + show(e[1]))) + "}";
            if (v is RecordVal r) return r.cls.py.TrimEnd('_') + "(" + string.Join(", ", r.cls.fields.Select(f => f.py.Replace("_", " ").Trim() + ": " + show(r.f.TryGetValue(f.py, out var x) ? x : null))) + ")";
            if (v is PyDate dt) return dt.Iso();
            if (v is FuncVal fv) return "the function " + fv.text;
            return pyStr(v);
        }

        public static string pyRepr(object v)
        {
            if (v is string str)
            {
                char q = str.Contains('\'') && !str.Contains('"') ? '"' : '\'';
                var sb = new StringBuilder();
                foreach (var ch in chars(str))
                {
                    int c = cp(ch);
                    if (ch == "\\") sb.Append("\\\\");
                    else if (ch == q.ToString()) sb.Append('\\').Append(q);
                    else if (ch == "\n") sb.Append("\\n");
                    else if (ch == "\r") sb.Append("\\r");
                    else if (ch == "\t") sb.Append("\\t");
                    else if (c < 0x20 || c == 0x7f) sb.Append("\\x").Append(c.ToString("x2"));
                    else sb.Append(ch);
                }
                return q + sb.ToString() + q;
            }
            if (v == null) return "None";
            if (v is bool b) return b ? "True" : "False";
            if (v is BigInteger i) return i.ToString();
            if (v is Dec d) return "Decimal('" + d.ToString() + "')";
            if (v is Money mo) return "Money('" + mo.amount.ToFixed() + "')";
            if (v is List<object> l) return "[" + string.Join(", ", l.Select(pyRepr)) + "]";
            if (v is Tuple t) return t.items.Count == 1 ? "(" + pyRepr(t.items[0]) + ",)" : "(" + string.Join(", ", t.items.Select(pyRepr)) + ")";
            if (v is Queue qu) return "deque([" + string.Join(", ", qu.Items().Select(pyRepr)) + "])";
            if (v is PySet set) return "{" + string.Join(", ", set.Keys().Select(pyRepr)) + "}";
            if (v is PyDict m) return "{" + string.Join(", ", m.Entries().Select(e => pyRepr(e[0]) + ": " + pyRepr(e[1]))) + "}";
            if (v is PyDate dt) return "datetime.date(" + dt.y + ", " + dt.m + ", " + dt.d + ")";
            if (v is RecordVal r) return r.cls.py + "(" + string.Join(", ", r.cls.fields.Select(f => f.py + "=" + pyRepr(r.f.TryGetValue(f.py, out var x) ? x : null))) + ")";
            if (v is NotGiven) return "not given";
            return v.ToString();
        }

        public static string pyStr(object v)
        {
            if (v is string s) return s;
            if (v is Money m) return m.ToString();
            if (v is PyDate d) return d.Iso();
            if (v is Dec dc) return dc.ToString();
            return pyRepr(v);
        }

        public static bool truthy(object v)
        {
            if (v == null) return false;
            if (v is bool b) return b;
            if (v is BigInteger i) return !i.IsZero;
            if (v is Dec d) return !d.IsZero();
            if (v is string s) return s.Length > 0;
            if (v is List<object> l) return l.Count > 0;
            if (v is Tuple t) return t.items.Count > 0;
            if (v is PyDict m) return m.Size > 0;
            if (v is Queue q) return q.Size > 0;
            return true;
        }

        public static bool yesNo(object v)
        {
            if (v is bool b) return b;
            throw KindMismatch("This needs a yes/no value, but it is " + describe(v) + ". Compare it instead, for example: is 0, is empty, is nothing.");
        }
        /** A value the compiler knows is yes/no. */
        public static bool B(object v) => (bool)v;

        public static Dec toDec(object x)
        {
            if (x is Dec d) return d;
            if (x is bool) throw KindMismatch("A yes/no value was used where a number was needed.");
            if (x is BigInteger i) return Dec.Int(i);
            if (x == null) throw KindMismatch("A value was nothing where a number was needed.");
            throw KindMismatch(describe(x) + " was used where a number was needed.");
        }

        static Dec moneyOther(object other, string verb)
        {
            if (other is Money m) return m.amount;
            if (isNumber(other) && numCmp(other, BigInteger.Zero) == 0) return Dec.Int(BigInteger.Zero);
            throw KindMismatch("I can't " + verb + " money and " + describe(other) + ". Write the number as money, for example $5.");
        }

        // ── Python operators ──────────────────────────────────────────────────────────────────────────────────────
        public static object pyLen(object v)
        {
            if (v is string s) return new BigInteger(strLen(s));
            if (v is List<object> l) return new BigInteger(l.Count);
            if (v is Tuple t) return new BigInteger(t.items.Count);
            if (v is PyDict m) return new BigInteger(m.Size);
            if (v is Queue q) return new BigInteger(q.Size);
            throw TypeErr("object of type '" + typeName(v) + "' has no len()");
        }

        /** Iterate the way the engine does: a list as it grows (Python's list iterator), text by code point, a map's keys. */
        public static IEnumerable<object> pyIter(object v)
        {
            if (v is List<object> l) return ListIter(l);
            if (v is Tuple t) return ListIter(t.items);
            if (v is string s) return chars(s).Cast<object>().ToList();
            if (v is PyDict m) return m.Keys();
            if (v is Queue q) return q.Items();
            throw TypeErr("'" + typeName(v) + "' object is not iterable");
        }
        static IEnumerable<object> ListIter(List<object> l) { for (int i = 0; i < l.Count; i++) yield return l[i]; }
        public static List<object> pyList(object v) => pyIter(v).ToList();

        public static object add(object a, object b)
        {
            if (a is Money ma) return new Money(Dec.Add(ma.amount, moneyOther(b, "add")));
            if (b is Money mb) return new Money(Dec.Add(mb.amount, moneyOther(a, "add")));
            if (isIntLike(a) && isIntLike(b)) return asBig(a) + asBig(b);
            if (isNumLike(a) && isNumLike(b)) return Dec.Add(Dec.Of(a), Dec.Of(b));
            if (a is string sa) { if (b is string sb) return sa + sb; throw TypeErr("can only concatenate str (not \"" + typeName(b) + "\") to str"); }
            if (a is List<object> la) { if (b is List<object> lb) { var r = new List<object>(la); r.AddRange(lb); return r; } throw TypeErr("can only concatenate list (not \"" + typeName(b) + "\") to list"); }
            if (a is Tuple ta) { if (b is Tuple tb) { var r = new List<object>(ta.items); r.AddRange(tb.items); return new Tuple(r); } throw TypeErr("can only concatenate tuple (not \"" + typeName(b) + "\") to tuple"); }
            throw TypeErr("unsupported operand type(s) for +: '" + typeName(a) + "' and '" + typeName(b) + "'");
        }
        public static object sub(object a, object b)
        {
            if (a is Money ma) return new Money(Dec.Sub(ma.amount, moneyOther(b, "subtract")));
            if (b is Money mb) return new Money(Dec.Sub(moneyOther(a, "subtract"), mb.amount));
            if (isIntLike(a) && isIntLike(b)) return asBig(a) - asBig(b);
            if (isNumLike(a) && isNumLike(b)) return Dec.Sub(Dec.Of(a), Dec.Of(b));
            throw TypeErr("unsupported operand type(s) for -: '" + typeName(a) + "' and '" + typeName(b) + "'");
        }
        static object repeat(object seq, object n)
        {
            var big = asBig(n);
            int k = big > int.MaxValue ? int.MaxValue : big < 0 ? 0 : (int)big;
            if (seq is string s) { if (k <= 0) return ""; var sb = new StringBuilder(); for (int i = 0; i < k; i++) sb.Append(s); return sb.ToString(); }
            var l = (List<object>)seq; var out_ = new List<object>(); for (int i = 0; i < k; i++) out_.AddRange(l); return out_;
        }
        public static object mul(object a, object b)
        {
            if (a is Money ma) { if (b is Money) throw KindMismatch("Money can't be multiplied by money."); return new Money(Dec.Mul(ma.amount, toDec(b))); }
            if (b is Money mb) return new Money(Dec.Mul(mb.amount, toDec(a)));
            if (isIntLike(a) && isIntLike(b)) return asBig(a) * asBig(b);
            if (isNumLike(a) && isNumLike(b)) return Dec.Mul(Dec.Of(a), Dec.Of(b));
            bool seq(object x) => x is string || x is List<object>;
            if (seq(a)) { if (isIntLike(b)) return repeat(a, b); throw TypeErr("can't multiply sequence by non-int of type '" + typeName(b) + "'"); }
            if (seq(b)) { if (isIntLike(a)) return repeat(b, a); throw TypeErr("can't multiply sequence by non-int of type '" + typeName(a) + "'"); }
            throw TypeErr("unsupported operand type(s) for *: '" + typeName(a) + "' and '" + typeName(b) + "'");
        }
        public static object neg(object a)
        {
            if (a is Money m) return new Money(m.amount.Neg());
            if (isIntLike(a)) return -asBig(a);
            if (a is Dec d) return d.Neg();
            throw TypeErr("bad operand type for unary -: '" + typeName(a) + "'");
        }
        public static object intMod(object a, object b)
        {
            if (!isIntLike(a) || !isIntLike(b))
            {
                if (isNumLike(a) && isNumLike(b)) return modulo(a, b);
                throw TypeErr("unsupported operand type(s) for %: '" + typeName(a) + "' and '" + typeName(b) + "'");
            }
            var x = asBig(a); var y = asBig(b);
            if (y.IsZero) throw new PyErr("ZeroDivisionError", "integer modulo by zero");
            var r = BigInteger.Remainder(x, y);
            if (!r.IsZero && (r.Sign < 0) != (y.Sign < 0)) r += y;
            return r;
        }
        // a / b without the remainder (toward zero) and a / b rounded down (floor): whole numbers only.
        static void wholeParts(object a, object b, string words)
        {
            foreach (var v in new[] { a, b }) if (!(v is BigInteger)) throw KindMismatch("\"" + words + "\" divides whole numbers, but this is " + describe(v) + ".");
            if (((BigInteger)b).IsZero) throw DividedByZero("You divided by zero.");
        }
        public static object intDiv(object a, object b) { wholeParts(a, b, "without the remainder"); return BigInteger.Divide((BigInteger)a, (BigInteger)b); }
        public static object remainder(object a, object b) { wholeParts(a, b, "with its remainder"); return BigInteger.Remainder((BigInteger)a, (BigInteger)b); }
        public static object floorDiv(object a, object b)
        {
            wholeParts(a, b, "rounded down");
            var q = BigInteger.DivRem((BigInteger)a, (BigInteger)b, out var r);
            return !r.IsZero && (r.Sign < 0) != (((BigInteger)b).Sign < 0) ? q - 1 : q;
        }
        public static object divide(object a, object b)
        {
            if (a is Money ma)
            {
                if (b is Money mb) { if (mb.amount.IsZero()) throw DividedByZero("You divided by zero."); return Dec.Div(ma.amount, mb.amount); }
                var d = toDec(b);
                if (d.IsZero()) throw DividedByZero("You divided by zero.");
                return new Money(Dec.Div(ma.amount, d));
            }
            if (b is Money) throw KindMismatch("A plain number can't be divided by money.");
            var x = toDec(a); var y = toDec(b);
            if (y.IsZero()) throw DividedByZero("You divided by zero.");
            return Dec.Div(x, y);
        }
        public static object modulo(object a, object b)
        {
            bool money = a is Money;
            var x = money ? ((Money)a).amount : toDec(a);
            var y = b is Money mb ? mb.amount : toDec(b);
            if (y.IsZero()) throw DividedByZero("You divided by zero.");
            if (a is BigInteger na && b is BigInteger nb)
            {
                var n = BigInteger.Remainder(na, nb);
                return !n.IsZero && (n.Sign < 0) != (nb.Sign < 0) ? n + nb : n;
            }
            if (x.inf) throw KindMismatch("Infinity has no remainder.");
            if (y.inf) return x.IsZero() || x.s == y.s ? a : b;
            var r = Dec.Rem(x, y);
            if (!r.IsZero() && (r.s == 1) != (y.s == 1 && !y.IsZero())) r = Dec.Add(r, y);
            if (money) return new Money(r);
            return r;
        }
        public static object roundTo(object x) => roundTo(x, BigInteger.Zero);
        public static object roundTo(object x, object places)
        {
            BigInteger? pb = places is Dec pd && pd.IsIntegral() ? pd.ToBigInt() : places is BigInteger || places is bool ? asBig(places) : (BigInteger?)null;
            if (pb == null || BigInteger.Abs(pb.Value) > 999999) throw KindMismatch("\"round\" needs a whole number of places (at most 999999), but it is " + describe(places) + ".");
            int p = (int)pb.Value;
            if (x is Money m) return new Money(m.amount.QuantizeHalfUp(-p));
            if (x is BigInteger) return p >= 0 ? x : (object)toDec(x).QuantizeHalfUp(-p).ToBigInt(); // to -2 places: to hundreds
            var d = toDec(x).QuantizeHalfUp(-p);
            return p == 0 ? (object)d.ToBigInt() : d;
        }

        // The whole number below x or above it.
        static BigInteger wholeNear(object x, string way) { if (!isNumber(x)) throw KindMismatch("Only a number can be rounded " + way + ", but this is " + describe(x) + "."); return (BigInteger)roundTo(x); }
        public static object roundDown(object x) { var n = wholeNear(x, "down"); return numCmp(n, x) > 0 ? n - 1 : n; }
        public static object roundUp(object x) { var n = wholeNear(x, "up"); return numCmp(n, x) < 0 ? n + 1 : n; }

        public static bool eq(object a, object b)
        {
            if (same(a, b) && !(a is Dec)) return true;
            if (a is Money || b is Money)
            {
                var m = a is Money ? (Money)a : (Money)b; var o = a is Money ? b : a;
                if (o == null || o is string || o is bool) return false;
                return Dec.Cmp(m.amount, moneyOther(o, "compare")) == 0;
            }
            if (a == null || b == null) return false;
            if (a is bool || b is bool) return false; // yes/no is not a number: true is not 1 (in Python it is)
            if (isNumLike(a) && isNumLike(b)) return numCmp(a, b) == 0;
            if (a is string || b is string) return same(a, b);
            if (a is List<object> la && b is List<object> lb) { if (la.Count != lb.Count) return false; for (int i = 0; i < la.Count; i++) if (!(same(la[i], lb[i]) || eq(la[i], lb[i]))) return false; return true; }
            if (a is FuncVal fa && b is FuncVal fb) return fa.id == fb.id && fa.caps.Zip(fb.caps, sameOne).All(x => x);
            if (a is Tuple ta && b is Tuple tb) { if (ta.items.Count != tb.items.Count) return false; for (int i = 0; i < ta.items.Count; i++) if (!eq(ta.items[i], tb.items[i])) return false; return true; }
            if (a is Queue qa && b is Queue qb) { if (qa.Size != qb.Size) return false; for (int i = 0; i < qa.Size; i++) { object x = qa.At(i), y = qb.At(i); if (!(same(x, y) || eq(x, y))) return false; } return true; }
            if (a is PyDict da && b is PyDict db) return da is PySet == db is PySet && da.Size == db.Size && da.Entries().All(e => db.TryGet(e[0], out var other) && eq(e[1], other));
            if (a is RecordVal ra && b is RecordVal rb) return ReferenceEquals(ra.cls, rb.cls) && ra.cls.fields.All(f => eq(ra.f.TryGetValue(f.py, out var x) ? x : null, rb.f.TryGetValue(f.py, out var y) ? y : null));
            if (a is PyDate pa && b is PyDate pb) return pa.Num() == pb.Num();
            return false;
        }

        static string flip(string op) => op == "<" ? ">" : op == ">" ? "<" : op == "<=" ? ">=" : op == ">=" ? "<=" : op;
        static bool holds(string op, int c) => op == "<" ? c < 0 : op == ">" ? c > 0 : op == "<=" ? c <= 0 : c >= 0;

        public static bool compare(string op, object a, object b)
        {
            if (op == "==") return eq(a, b);
            if (op == "!=") return !eq(a, b);
            if (a is Money || b is Money)
            {
                Money m; object o; string o2;
                if (a is Money am) { m = am; o = b; o2 = op; } else { m = (Money)b; o = a; o2 = flip(op); }
                if (o == null) throw TypeErr("'" + o2 + "' not supported between instances of 'decimal.Decimal' and 'NoneType'");
                return holds(o2, Dec.Cmp(m.amount, moneyOther(o, "compare")));
            }
            var c = order(a, b);
            if (c == null) throw TypeErr("'" + op + "' not supported between instances of '" + typeName(a) + "' and '" + typeName(b) + "'");
            return holds(op, c.Value);
        }
        static int? order(object a, object b)
        {
            if (isNumLike(a) && isNumLike(b)) return numCmp(a, b);
            if (a is string sa && b is string sb) return cmpStr(sa, sb);
            if (a is PyDate da && b is PyDate db) return Math.Sign(da.Num() - db.Num());
            var seqA = a is List<object> la ? la : a is Tuple ta ? ta.items : null;
            var seqB = b is List<object> lb ? lb : b is Tuple tb ? tb.items : null;
            if (seqA != null && seqB != null && (a is List<object>) == (b is List<object>))
            {
                for (int i = 0; i < Math.Min(seqA.Count, seqB.Count); i++)
                {
                    if (eq(seqA[i], seqB[i])) continue;
                    return compare("<", seqA[i], seqB[i]) ? -1 : 1;
                }
                return Math.Sign(seqA.Count - seqB.Count);
            }
            return null;
        }
        static int cmpStr(string a, string b)
        {
            int i = 0, n = Math.Min(a.Length, b.Length);
            while (i < n && a[i] == b[i]) i++;
            if (i == n) return Math.Sign(a.Length - b.Length);
            if (i > 0 && char.IsHighSurrogate(a[i - 1]) && (char.IsLowSurrogate(a[i]) || char.IsLowSurrogate(b[i]))) i--; // the letter starts one unit back
            static int at(string s, int k) => char.IsSurrogatePair(s, k) ? char.ConvertToUtf32(s[k], s[k + 1]) : s[k];
            return Math.Sign(at(a, i) - at(b, i));
        }

        public static bool contains(object container, object item)
        {
            if (container is string s)
            {
                if (!(item is string si)) throw TypeErr("'in <string>' requires string as left operand, not " + typeName(item));
                return s.Contains(si, StringComparison.Ordinal);
            }
            if (container is PyDict m) return m.Has(item);
            if (container is List<object> l) return l.Any(x => same(x, item) || eq(x, item));
            if (container is Tuple t) return t.items.Any(x => eq(x, item));
            if (container is Queue q) { for (int i = 0; i < q.Size; i++) { var x = q.At(i); if (same(x, item) || eq(x, item)) return true; } return false; }
            throw TypeErr("argument of type '" + typeName(container) + "' is not iterable");
        }

        sealed class Keyed { public object v; public object k; public int i; }
        public static List<object> pySort(List<object> items, Func<object, object> key, bool reverse) =>
            sortKeys(items.Select((v, i) => new Keyed { v = v, k = key != null ? key(v) : v, i = i }).ToArray(), reverse);
        static List<object> sortKeys(Keyed[] keyed, bool reverse)
        {
            V8Sort.Sort(keyed, (x, y) =>
            {
                if (compare("<", reverse ? y.k : x.k, reverse ? x.k : y.k)) return -1;
                if (compare("<", reverse ? x.k : y.k, reverse ? y.k : x.k)) return 1;
                return x.i - y.i;
            });
            return keyed.Select(x => x.v).ToList();
        }

        public static PyErr attrErr(object v, string name) => new PyErr("AttributeError", "'" + typeName(v) + "' object has no attribute '" + name + "'");
        public static string strMethod(object v, string name) { if (!(v is string s)) throw attrErr(v, name); return s; }

        // ── JSON, the way Python's json module reads and writes it ──────────────────────────────────────────────────
        sealed class JsonError : Exception { public int pos; public JsonError(string m, int p) : base(m) { pos = p; } }
        static readonly System.Text.RegularExpressions.Regex JNUM = new System.Text.RegularExpressions.Regex(@"\G-?(?:0|[1-9][0-9]*)(\.[0-9]+)?([eE][-+]?[0-9]+)?");
        static bool isHex4(string s, int at) { if (at + 4 > s.Length) return false; for (int k = at; k < at + 4; k++) if (!Uri.IsHexDigit(s[k])) return false; return true; }
        static string fromCodePoint(int c) => c >= 0xd800 && c <= 0xdfff ? "\ufffd" : // half of a surrogate pair is not text
             char.ConvertFromUtf32(c);
        public static object jsonParse(string s)
        {
            int n = s.Length;
            int ws(int i) { while (i < n && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r')) i++; return i; }
            (string, int) str(int begin)
            {
                int i = begin + 1; var sb = new StringBuilder();
                for (; ; )
                {
                    if (i >= n) throw new JsonError("Unterminated string starting at", begin);
                    char ch = s[i];
                    if (ch == '"') return (sb.ToString(), i + 1);
                    if (ch < 0x20) throw new JsonError("Invalid control character at", i);
                    if (ch != '\\') { sb.Append(ch); i++; continue; }
                    if (i + 1 >= n) throw new JsonError("Unterminated string starting at", begin);
                    char esc = s[i + 1];
                    string simple = esc == '"' ? "\"" : esc == '\\' ? "\\" : esc == '/' ? "/" : esc == 'b' ? "\b" : esc == 'f' ? "\f" : esc == 'n' ? "\n" : esc == 'r' ? "\r" : esc == 't' ? "\t" : null;
                    if (simple != null) { sb.Append(simple); i += 2; continue; }
                    if (esc != 'u') throw new JsonError("Invalid \\escape", i);
                    if (!isHex4(s, i + 2)) throw new JsonError("Invalid \\uXXXX escape", i + 1);
                    int c = Convert.ToInt32(s.Substring(i + 2, 4), 16);
                    i += 6;
                    if (c >= 0xd800 && c <= 0xdbff && i + 1 < n && s[i] == '\\' && s[i + 1] == 'u' && isHex4(s, i + 2))
                    {
                        int lo = Convert.ToInt32(s.Substring(i + 2, 4), 16);
                        if (lo >= 0xdc00 && lo <= 0xdfff) { c = 0x10000 + ((c - 0xd800) << 10) + (lo - 0xdc00); i += 6; }
                    }
                    sb.Append(fromCodePoint(c));
                }
            }
            (object, int) value(int i)
            {
                if (i >= n) throw new JsonError("Expecting value", i);
                char ch = s[i];
                if (ch == '"') { var (v, e) = str(i); return (v, e); }
                if (ch == '{') return obj(i + 1);
                if (ch == '[') return arr(i + 1);
                if (string.CompareOrdinal(s, i, "null", 0, 4) == 0) return (null, i + 4);
                if (string.CompareOrdinal(s, i, "true", 0, 4) == 0) return (true, i + 4);
                if (string.CompareOrdinal(s, i, "false", 0, 5) == 0) return (false, i + 5);
                var m = JNUM.Match(s, i);
                if (m.Success && m.Index == i && m.Length > 0)
                {
                    if (m.Groups[1].Success || m.Groups[2].Success)
                    {
                        // Past this, writing the number out could take all the memory there is.
                        var d = m.Groups[2].Success && m.Groups[2].Value.TrimStart('e', 'E', '+', '-', '0').Length > 7 ? null : Dec.Parse(m.Value);
                        if (d == null || Math.Abs(d.e) > 999999 || Math.Abs(d.e + d.c.ToString().Length - 1) > 999999) throw ConversionFailed("This is not JSON: a number is too large.");
                        return (d, i + m.Length);
                    }
                    return (BigInteger.Parse(m.Value), i + m.Length);
                }
                throw new JsonError("Expecting value", i);
            }
            (object, int) obj(int i)
            {
                var d = new PyDict();
                i = ws(i);
                if (i < n && s[i] == '}') return (d, i + 1);
                for (; ; )
                {
                    if (i >= n || s[i] != '"') throw new JsonError("Expecting property name enclosed in double quotes", i);
                    var (k, i2) = str(i); i = ws(i2);
                    if (i >= n || s[i] != ':') throw new JsonError("Expecting ':' delimiter", i);
                    i = ws(i + 1);
                    var (v, i3) = value(i); i = i3;
                    d.Set(k, v);
                    i = ws(i);
                    if (i < n && s[i] == '}') return (d, i + 1);
                    if (i >= n || s[i] != ',') throw new JsonError("Expecting ',' delimiter", i);
                    int comma = i;
                    i = ws(i + 1);
                    if (i < n && s[i] == '}') throw new JsonError("Illegal trailing comma before end of object", comma);
                }
            }
            (object, int) arr(int i)
            {
                var out_ = new List<object>();
                i = ws(i);
                if (i < n && s[i] == ']') return (out_, i + 1);
                for (; ; )
                {
                    var (v, i2) = value(i); i = i2;
                    out_.Add(v);
                    i = ws(i);
                    if (i < n && s[i] == ']') return (out_, i + 1);
                    if (i >= n || s[i] != ',') throw new JsonError("Expecting ',' delimiter", i);
                    int comma = i;
                    i = ws(i + 1);
                    if (i < n && s[i] == ']') throw new JsonError("Illegal trailing comma before end of array", comma);
                }
            }
            try
            {
                var (v, end) = value(ws(0));
                end = ws(end);
                if (end != n) throw new JsonError("Extra data", end);
                return v;
            }
            catch (JsonError e)
            {
                var before = s.Substring(0, Math.Min(e.pos, s.Length));
                int line = before.Count(ch => ch == '\n') + 1;
                int col = e.pos - before.LastIndexOf('\n');
                throw ConversionFailed("This is not JSON: " + e.Message + " (line " + line + ", column " + col + ").");
            }
        }
        static object jsonReady(object v)
        {
            if (v == null || v is bool || v is string || v is BigInteger || v is Dec) return v;
            if (v is Money) throw KindMismatch("Money has no JSON form of its own: use its amount, for example price's amount.");
            if (v is List<object> l) return l.Select(jsonReady).ToList();
            if (v is Tuple t) return t.items.Select(jsonReady).ToList();
            if (v is PySet set) return set.Keys().Select(jsonReady).ToList();
            if (v is PyDict m)
            {
                var out_ = new PyDict();
                foreach (var e in m.Entries()) { if (!(e[0] is string)) throw KindMismatch("A JSON object's keys are text, but one is " + describe(e[0]) + "."); out_.Set(e[0], jsonReady(e[1])); }
                return out_;
            }
            if (v is RecordVal r) { var out_ = new PyDict(); foreach (var f in r.cls.fields) out_.Set(f.py, jsonReady(r.f.TryGetValue(f.py, out var x) ? x : null)); return out_; }
            throw KindMismatch(describe(v) + " has no JSON form.");
        }
        static string jsonStr(string s)
        {
            var sb = new StringBuilder("\"");
            foreach (var ch in chars(s))
            {
                int c = cp(ch);
                if (ch == "\"") sb.Append("\\\"");
                else if (ch == "\\") sb.Append("\\\\");
                else if (ch == "\n") sb.Append("\\n");
                else if (ch == "\r") sb.Append("\\r");
                else if (ch == "\t") sb.Append("\\t");
                else if (ch == "\b") sb.Append("\\b");
                else if (ch == "\f") sb.Append("\\f");
                else if (c >= 0x20 && c <= 0x7e) sb.Append(ch);
                else if (c > 0xffff) { int v = c - 0x10000; sb.Append("\\u").Append((0xd800 + (v >> 10)).ToString("x")).Append("\\u").Append((0xdc00 + (v & 0x3ff)).ToString("x")); }
                else sb.Append("\\u").Append(c.ToString("x4"));
            }
            return sb.Append('"').ToString();
        }
        public static string jsonText(object v)
        {
            string w(object x)
            {
                if (x == null) return "null";
                if (x is bool b) return b ? "true" : "false";
                if (x is BigInteger i) return i.ToString();
                if (x is Dec d) { var t = d.ToString(); return d.IsIntegral() && t.Contains('E') ? d.ToFixed() : t; }
                if (x is string s) return jsonStr(s);
                if (x is List<object> l) return "[" + string.Join(", ", l.Select(w)) + "]";
                var m = (PyDict)x;
                return "{" + string.Join(", ", m.Entries().Select(e => jsonStr((string)e[0]) + ": " + w(e[1]))) + "}";
            }
            return w(jsonReady(v));
        }

        // ── Helpers the generated code calls ─────────────────────────────────────────────────────────────────────
        public static object I(string text) => BigInteger.Parse(text);
        public static object dec(string text) => Dec.Parse(text);
        public static object money(string text) => Money.Of(text);
        public static object today() => PyDate.Today();
        public static object date(string text) { var d = PyDate.Parse(text); if (d == null) throw ConversionFailed(describe(text) + " is not a date (write it as YYYY-MM-DD)."); return d; }
        public static object newMap() => new PyDict();
        public static object list(params object[] items) => items == null ? new List<object> { null } : new List<object>(items);
        public static List<object> filter(IEnumerable<object> items, Func<object, bool> keep) { var out_ = new List<object>(); foreach (var x in items) if (keep(x)) out_.Add(x); return out_; }
        public static List<object> map(IEnumerable<object> items, Func<object, object> get) { var out_ = new List<object>(); foreach (var x in items) out_.Add(get(x)); return out_; }
        public static void discard(object v) { }
        public static bool at(Frame F, int line) { F.line = line; return true; }

        public static BigInteger rangeInt(object v)
        {
            if (v is BigInteger i) return i;
            if (v is bool b) return b ? BigInteger.One : BigInteger.Zero;
            throw TypeErr("'" + (v is Dec ? "decimal.Decimal" : v == null ? "NoneType" : v is Money ? "Money" : v is string ? "str" : "object") + "' object cannot be interpreted as an integer");
        }
        public static List<object> unpack2(object el)
        {
            List<object> items = el is List<object> l ? l : el is Tuple t ? t.items : el is string s ? chars(s).Cast<object>().ToList() : el is PyDict m ? m.Keys() : null;
            if (items == null) throw TypeErr("cannot unpack non-iterable " + (el == null ? "NoneType" : isInt(el) ? "int" : el is Dec ? "decimal.Decimal" : el is bool ? "bool" : "object") + " object");
            if (items.Count < 2) throw new PyErr("ValueError", "not enough values to unpack (expected 2, got " + items.Count + ")");
            if (items.Count > 2) throw new PyErr("ValueError", "too many values to unpack (expected 2, got " + items.Count + ")");
            return items;
        }
        public static List<object> mapItems(object m) { if (!(m is PyDict d) || m is PySet) throw attrErr(m, "items"); return d.Items(); }
        public static List<object> pairsOf(object c) => c is PyDict d && !(c is PySet) ? d.Items() : pyList(c);
        public static object tupleAt(object t, int i) => ((Tuple)t).items[i];

        /// <summary>xs at index i: i counted from 0, checked against xs, then the position (i + 1) the lookup takes.</summary>
        public static object indexIn(object c, object i)
        {
            if (!(i is BigInteger p)) throw KindMismatch("An index is a whole number, not " + describe(i) + ".");
            int n = c is List<object> l ? l.Count : c is Tuple t ? t.items.Count : c is Queue q ? q.Size : c is string s ? strLen(s) : -1;
            if (n < 0 || (p.Sign >= 0 && p < n)) return p + 1;
            string what = c is string ? "text" : c is Queue ? "queue" : "list", one = c is string ? "letter" : "item";
            if (n == 0) throw MissingValue("There is no index " + p + ": the " + what + " is empty.");
            throw MissingValue("There is no index " + p + ": the " + what + " has " + n + " " + one + (n == 1 ? "" : "s") + " (indexes 0 to " + (n - 1) + ").");
        }
        static readonly object NO_DEFAULT = new object();
        public static object itemAt(object items, object position) => itemAt(items, position, NO_DEFAULT);
        public static object itemAt(object items, object position, object dflt)
        {
            if (!(position is BigInteger pos)) throw KindMismatch("A position in a list is a whole number, not " + describe(position) + ".");
            if (items is Queue q)
            {
                if (pos >= 1 && pos <= q.Size) return q.At((int)pos - 1);
                if (!ReferenceEquals(dflt, NO_DEFAULT)) return dflt;
                throw MissingValue("There is no item " + pos + ": the queue has " + q.Size + " item" + (q.Size == 1 ? "" : "s") + ".");
            }
            var list_ = items is List<object> l ? l : items is Tuple t ? t.items : null;
            if (list_ == null) throw TypeErr("object of type '" + (items == null ? "NoneType" : "object") + "' has no len()");
            if (pos >= 1 && pos <= list_.Count) return list_[(int)pos - 1];
            if (!ReferenceEquals(dflt, NO_DEFAULT)) return dflt;
            throw MissingValue("There is no item " + pos + ": the list has " + list_.Count + " item" + (list_.Count == 1 ? "" : "s") + ".");
        }
        public static void setItem(object items, object position, object value) { itemAt(items, position); ((List<object>)items)[(int)(BigInteger)position - 1] = value; }
        public static void mapSet(object m, object k, object v)
        {
            if (m is PyDict d) { d.Set(k, v); return; }
            if (m == null) throw TypeErr("'NoneType' object does not support item assignment");
            if (m is List<object>) { setItem(m, k, v); return; }
            throw TypeErr("'" + (m is Money ? "Money" : "object") + "' object does not support item assignment");
        }
        public static void setEntry(object c, object k, object v)
        {
            if (c is List<object>) setItem(c, k, v);
            else if (c is PyDict d) d.Set(k, v);
            else if (c == null) throw MissingValue("This value is nothing, so it has no entry for " + show(k) + ".");
            else throw KindMismatch(describe(c) + " has no entries that can be changed.");
        }
        /** word at 1: its first letter. */
        static object letterAt(string t, object position, object dflt)
        {
            if (!(position is BigInteger pos)) throw KindMismatch("A position in a list is a whole number, not " + describe(position) + ".");
            int n = strLen(t);
            if (pos >= 1 && pos <= n) return n == t.Length ? t[(int)pos - 1].ToString() : chars(t)[(int)pos - 1];
            if (!ReferenceEquals(dflt, NO_DEFAULT)) return dflt;
            throw MissingValue("There is no item " + pos + ": the text has " + n + " letter" + (n == 1 ? "" : "s") + ".");
        }
        public static object entry(object c, object k) => entry(c, k, NO_DEFAULT);
        public static object entry(object c, object k, object dflt)
        {
            if (c is List<object> || c is Tuple || c is Queue) return itemAt(c, k, dflt);
            if (c is string s) return letterAt(s, k, dflt);
            if (c is PyDict d) { if (d.TryGet(k, out var v)) return v; if (!ReferenceEquals(dflt, NO_DEFAULT)) return dflt; throw MissingValue("There is no entry for " + show(k) + "."); }
            if (c == null) throw MissingValue("This value is nothing, so it has no entry for " + show(k) + ".");
            throw KindMismatch(describe(c) + " has no entries.");
        }
        public static object mapGet(object m, object k) => mapGet(m, k, NO_DEFAULT);
        public static object mapGet(object m, object k, object dflt)
        {
            bool has = !ReferenceEquals(dflt, NO_DEFAULT);
            if (m is PyDict d) { if (d.TryGet(k, out var v)) return v; if (has) return dflt; throw new PyErr("KeyError", pyStr(k), new[] { k }); }
            if (m == null) throw has ? (Exception)attrErr(m, "get") : TypeErr("'NoneType' object is not subscriptable");
            if (has) throw attrErr(m, "get");
            if (m is List<object> l)
            {
                if (k is BigInteger kb && kb >= -l.Count && kb < l.Count) { int i = (int)kb; return l[i < 0 ? l.Count + i : i]; }
                throw new PyErr("IndexError", "list index out of range");
            }
            throw TypeErr("'" + (m is Money ? "Money" : "object") + "' object is not subscriptable");
        }

        public static object getAttr(object obj, string name)
        {
            if (obj is RecordVal r && r.f.ContainsKey(name)) return r.f[name];
            if (obj is Money m && name == "amount") return m.amount;
            throw attrErr(obj, name);
        }
        public static void setAttr(object obj, string name, object value)
        {
            if (obj is RecordVal rec)
            {
                if (rec.cls.rules != null && rec.cls.rules.TryGetValue(name, out var rs)) foreach (var r in rs) never(r.cond(value), r.text, r.line, value);
                rec.f[name] = value; return;
            }
            if (obj is Money) throw new PyErr("AttributeError", "Money cannot be changed; make new money instead.");
            throw attrErr(obj, name);
        }
        static string[] fieldNames(string key) => new[] { key, key.Replace(" ", "_"), key.ToLowerInvariant(), key.ToLowerInvariant().Replace(" ", "_"), key.ToLowerInvariant().Replace(" ", "_") + "_" };
        // The calendar: the same one before and after 1582, years 1 to 9999.
        static PyDate dateFor(object v, string what) => v as PyDate ?? throw KindMismatch(what + ", but this is " + describe(v) + ".");
        static DateTime dayOf(PyDate d) => new DateTime(d.y, d.m, d.d);
        /** 3 days after due. A month or a year later is the same day of the month, or the month's last day when it is shorter. */
        public static object movedDate(object n, object step, object way, object date)
        {
            string unit = (string)step, what = "\"" + unit + "s " + way + "\"";
            BigInteger count = wholeFor(n, what + " moves by"); var d = dateFor(date, what + " needs a date");
            var by = (string)way == "before" ? -count : count;
            if (count <= 4000000 && count >= -4000000)
            {
                if (unit == "day" || unit == "week")
                {
                    long to = (long)(dayOf(d) - DateTime.MinValue).TotalDays + (long)by * (unit == "week" ? 7 : 1);
                    if (to >= 0 && to <= 3652058) { var t = DateTime.MinValue.AddDays(to); return new PyDate(t.Year, t.Month, t.Day); }
                }
                else
                {
                    long months = d.y * 12L + d.m - 1 + (long)by * (unit == "year" ? 12 : 1);
                    if (months >= 12 && months < 120000) { int y = (int)(months / 12), m = (int)(months % 12) + 1; return new PyDate(y, m, Math.Min(d.d, DateTime.DaysInMonth(y, m))); }
                }
            }
            throw ConversionFailed(count + " " + unit + (count.IsOne ? "" : "s") + " " + way + " " + d.Iso() + " is outside the calendar (the years 1 to 9999).");
        }
        /** days from start to due: below 0 when due is earlier. */
        public static object daysFrom(object a, object b)
        {
            const string WHAT = "\"days from … to …\" needs two dates";
            var from = dateFor(a, WHAT); return new BigInteger((dayOf(dateFor(b, WHAT)) - dayOf(from)).TotalDays);
        }
        public static object getField(object obj, string key)
        {
            if (obj is PyDate at) switch (key.ToLowerInvariant())
            {
                case "day": return new BigInteger(at.d);
                case "month": return new BigInteger(at.m);
                case "year": return new BigInteger(at.y);
                case "weekday": return dayOf(at).DayOfWeek.ToString();
            }
            if (obj == null) throw MissingValue("This value is nothing, so it has no " + key + ".");
            var names = fieldNames(key);
            if (obj is PyDict d)
            {
                foreach (var k in names) if (d.Has(k)) return d.Get(k);
                foreach (var e in d.Entries()) if (pyStrip(pyStr(e[0])).ToLowerInvariant() == key.ToLowerInvariant()) return e[1];
                throw MissingValue("There is no field \"" + key + "\". Fields here: " + string.Join(", ", d.Keys().Select(pyStr)) + ".");
            }
            foreach (var k in names)
            {
                if (obj is RecordVal r && r.f.ContainsKey(k)) return r.f[k];
                if (obj is Money m && k == "amount") return m.amount;
            }
            throw MissingValue(describe(obj) + " has no field \"" + key + "\".");
        }
        public static void setField(object obj, string key, object value)
        {
            if (obj is PyDict d) { d.Set(key, value); return; }
            foreach (var k in fieldNames(key)) if (obj is RecordVal r && r.f.ContainsKey(k))
                {
                    foreach (var f in r.cls.fields) if (f.py == k && f.k == "alternative") throw KindMismatch("Which alternative a " + r.cls.py + " is can't be changed.");
                    setAttr(obj, k, value);
                    return;
                }
            throw MissingValue(describe(obj) + " has no field \"" + key + "\".");
        }

        public static object addTo(object target, object value) { if (target is List<object> l) { l.Add(value); return l; } if (target is Queue q) { q.AddLast(value); return q; } if (target is PySet s) { s.Set(value, true); return s; } return add(target, value); }
        public static List<object> copyList(object target) { if (!(target is List<object> l)) throw attrErr(target, "append"); return new List<object>(l); }
        public static void appendTo(object target, object value) { if (!(target is List<object> l)) throw attrErr(target, "append"); l.Add(value); }
        public static void removeFrom(object target, object value)
        {
            if (target is PyDict d) { if (!d.Has(value)) throw MissingValue(d is PySet ? show(value) + " is not in the set, so it can't be removed." : "There is no entry for " + show(value) + " to remove."); d.Delete(value); return; }
            if (!contains(target, value)) throw MissingValue(show(value) + " is not in the list, so it can't be removed.");
            if (!(target is List<object> l)) throw attrErr(target, "remove");
            l.RemoveAt(l.FindIndex(x => same(x, value) || eq(x, value)));
        }
        public static void sortInPlace(object target, Func<object, object> key, bool desc)
        {
            if (!(target is List<object> l)) throw attrErr(target, "sort");
            var sorted = pySort(l, key, desc);
            l.Clear(); l.AddRange(sorted);
        }
        public static void reverseInPlace(object target) { if (!(target is List<object> l)) throw attrErr(target, "reverse"); l.Reverse(); }

        public static RecordKind recordKind(string py, FieldDef[] fields, Dictionary<string, Rule[]> rules = null) => new RecordKind { py = py, fields = fields.ToList(), rules = rules ?? new Dictionary<string, Rule[]>() };
        public static FieldDef field(string py, string k) => new FieldDef(py, k);
        public static object newRecord(object kind, params object[] pairs)
        {
            var cls = (RecordKind)kind;
            var given = new Dictionary<string, object>();
            for (int i = 0; i + 1 < pairs.Length; i += 2) given[(string)pairs[i]] = pairs[i + 1];
            var rec = new RecordVal(cls);
            var missing = cls.fields.Where(f => !given.ContainsKey(f.py) && f.k != "optional" && f.k != "list" && f.k != "map").ToList();
            if (missing.Count > 0) throw TypeErr(cls.py + ".__init__() missing " + missing.Count + " required keyword-only argument" + (missing.Count == 1 ? "" : "s") + ": " + string.Join(missing.Count == 2 ? " and " : ", ", missing.Select(f => "'" + f.py + "'")));
            foreach (var f in cls.fields)
            {
                object v = given.ContainsKey(f.py) ? given[f.py] : f.k == "optional" ? null : f.k == "list" ? new List<object>() : (object)new PyDict();
                setAttr(rec, f.py, v);
            }
            return rec;
        }

        public static void never(object cond, string text, int line, object value)
        {
            if (truthy(cond)) throw RuleBroken(text + " (the rule on line " + line + "), but the value is " + show(value) + ".");
        }

        public static object applyOp(string op, object a)
        {
            switch (op)
            {
                case "sum": return totalOf(pyList(a));
                case "average": { var items = pyList(a); if (items.Count == 0) throw MissingValue("I can't take the average of an empty list."); return divide(totalOf(items), new BigInteger(items.Count)); }
                case "count": case "length": return pyLen(a);
                case "min": { var items = pyList(a); if (items.Count == 0) throw MissingValue("An empty list has no smallest item."); var best = items[0]; for (int i = 1; i < items.Count; i++) if (compare("<", items[i], best)) best = items[i]; return best; }
                case "max": { var items = pyList(a); if (items.Count == 0) throw MissingValue("An empty list has no largest item."); var best = items[0]; for (int i = 1; i < items.Count; i++) if (compare(">", items[i], best)) best = items[i]; return best; }
                case "first": { if (a is Queue q) { if (q.Size == 0) throw MissingValue("An empty queue has no first item."); return q.At(0); } var items = pyList(a); if (items.Count == 0) throw MissingValue("An empty list has no first item."); return items[0]; }
                case "last": { if (a is Queue q) { if (q.Size == 0) throw MissingValue("An empty queue has no last item."); return q.At(q.Size - 1); } var items = pyList(a); if (items.Count == 0) throw MissingValue("An empty list has no last item."); return items[items.Count - 1]; }
                case "words": return pySplit(pyStr(a)).Select(p => (object)stripPunct((string)p)).Where(p => (string)p != "").ToList();
                case "lines": return splitLines(strMethod(a, "splitlines"));
                case "lowercase": return jsLower(strMethod(a, "lower"));
                case "uppercase": return jsUpper(strMethod(a, "upper"));
                case "trimmed": return pyStrip(strMethod(a, "strip"));
                case "parts": return pySplit(textOf(a, "\"the parts of\""));
                case "abs":
                    {
                        if (a is Money m) return new Money(m.amount.Abs());
                        if (a is bool || !isNumber(a)) throw KindMismatch("\"the absolute value of\" needs a number or money, but it is " + describe(a) + ".");
                        return a is BigInteger i ? (object)BigInteger.Abs(i) : ((Dec)a).Abs();
                    }
                case "jsonText": return jsonText(a);
                case "jsonData": return jsonParse(textOf(a, "\"the JSON data in\""));
                case "keys": if (!(a is PyDict dk)) throw attrErr(a, "keys"); return dk.Keys();
                case "values": if (!(a is PyDict dv)) throw attrErr(a, "values"); return dv.Values();
                case "code": { var cs = chars(textOf(a, "\"the code of\"")); if (cs.Count != 1) throw KindMismatch("\"the code of\" needs one letter, but it is " + describe(a) + "."); return new BigInteger(cp(cs[0])); }
                case "character": { if (!(a is BigInteger n) || n < 0 || n > 1114111 || (n >= 55296 && n <= 57343)) throw KindMismatch("\"the character of\" needs a letter's number, but it is " + describe(a) + "."); return char.ConvertFromUtf32((int)n); }
                case "gcd":
                    {
                        var g = BigInteger.Zero;
                        foreach (var x in pyList(a)) { if (!(x is BigInteger n)) throw KindMismatch("\"the greatest common divisor of\" needs whole numbers, but one is " + describe(x) + "."); g = BigInteger.GreatestCommonDivisor(g, n); }
                        return g;
                    }
                case "binaryText":
                    {
                        if (!(a is BigInteger w)) throw KindMismatch("\"the binary text of\" needs a whole number, but it is " + describe(a) + ".");
                        var m = BigInteger.Abs(w); var bits = new StringBuilder();
                        if (m.IsZero) bits.Append('0');
                        while (!m.IsZero) { bits.Insert(0, m.IsEven ? '0' : '1'); m >>= 1; }
                        return (w.Sign < 0 ? "-" : "") + bits.ToString();
                    }
                default: throw new PyErr("NameError", "name '" + op + "' is not defined");
            }
        }
        public static bool affix(object t, object a, bool end)
        {
            var what = end ? "\"ends with\"" : "\"starts with\"";
            var ts = textOf(t, what); var as_ = textOf(a, what);
            return end ? ts.EndsWith(as_, StringComparison.Ordinal) : ts.StartsWith(as_, StringComparison.Ordinal);
        }
        public static bool between(object lo, object v, Func<object> hi) { if (!compare("<=", lo, v)) return false; return compare("<=", v, hi()); }
        public static bool isIn(object item, object container) => contains(container, item);

        public static object readText(object path)
        {
            if (!(path is string p)) throw TypeErr("expected str, bytes or os.PathLike object, not " + (path == null ? "NoneType" : "object"));
            var full = Path.GetFullPath(Path.Combine(Directory.GetCurrentDirectory(), p));
            if (Directory.Exists(full)) throw MissingValue("\"" + p + "\" is a folder, not a file. Read a file inside it, like \"" + p.TrimEnd('/', '\\') + "/name.txt\".");
            if (!File.Exists(full)) throw MissingValue("There is no file \"" + p + "\" (looked in the folder the program runs in).");
            try { return new UTF8Encoding(false).GetString(File.ReadAllBytes(full)); }
            catch (Exception e) { throw new PyErr("OSError", e.Message); }
        }

        // Open file "log.txt" to write as log: ... Closed once: by Close, by who it was handed to, or when its block ends.
        sealed class OpenFile
        {
            public string path; public Stream io; public bool open = true;
            public Stream use() { if (!open) throw KindMismatch("The file \"" + path + "\" is already closed."); return io; }
        }
        public static object openFile(object path, object mode)
        {
            if (!(path is string p)) throw TypeErr("expected str, bytes or os.PathLike object, not " + (path == null ? "NoneType" : "object"));
            bool read = (string)mode == "read";
            var full = Path.GetFullPath(Path.Combine(Directory.GetCurrentDirectory(), p));
            if (Directory.Exists(full)) throw MissingValue(read ? "\"" + p + "\" is a folder, not a file. Read a file inside it, like \"" + p.TrimEnd('/', '\\') + "/name.txt\"." : "\"" + p + "\" is a folder, so it can't be written as a file.");
            if (read && !File.Exists(full)) throw MissingValue("There is no file \"" + p + "\" (looked in the folder the program runs in).");
            if (!read && !Directory.Exists(Path.GetDirectoryName(full))) throw MissingValue("\"" + p + "\" can't be written: there is no such folder.");
            try { return new OpenFile { path = p, io = read ? new FileStream(full, FileMode.Open, FileAccess.Read, FileShare.ReadWrite) : new FileStream(full, FileMode.Create, FileAccess.Write, FileShare.ReadWrite) }; }
            catch (Exception e) { throw new PyErr("OSError", e.Message); }
        }
        public static object nextLine(object file)
        {
            var io = ((OpenFile)file).use();
            try
            {
                var line = new MemoryStream();
                int b = io.ReadByte();
                if (b < 0) return null;
                for (; b >= 0 && b != '\n'; b = io.ReadByte()) line.WriteByte((byte)b);
                var text = new UTF8Encoding(false).GetString(line.ToArray());
                return text.EndsWith("\r", StringComparison.Ordinal) ? text.Substring(0, text.Length - 1) : text;
            }
            catch (IOException e) { throw new PyErr("OSError", e.Message); }
        }
        public static object writeLine(object file, object v)
        {
            var io = ((OpenFile)file).use();
            var bytes = new UTF8Encoding(false).GetBytes(show(v) + "\n");
            try { io.Write(bytes, 0, bytes.Length); io.Flush(); } catch (IOException e) { throw new PyErr("OSError", e.Message); }
            return null;
        }
        public static object closeFile(object file)
        {
            var f = (OpenFile)file;
            var io = f.use();
            f.open = false;
            try { io.Dispose(); } catch (IOException e) { throw new PyErr("OSError", e.Message); }
            return null;
        }
        // The end of the block. After a problem (failed), that problem is told, not one from closing.
        public static void closeAfter(object file, bool failed)
        {
            if (!((OpenFile)file).open) return;
            try { closeFile(file); } catch (Exception) { if (!failed) throw; }
        }

        public static void expectTrue(object v, string text) { if (!(v is bool b && b)) throw ExpectationFailed(text + ", but it was not true."); }
        public static void expectFailure(Action run, string text, object msg)
        {
            try { run(); }
            catch (Exception e)
            {
                var err = asPyErr(e);
                if (msg != null)
                {
                    if (!(msg is string ms)) throw TypeErr("'in <string>' requires string as left operand, not " + (msg is BigInteger ? "int" : "object"));
                    string why = explain(err);
                    if (!why.Contains(ms, StringComparison.Ordinal)) throw ExpectationFailed(text + ", but it failed with \"" + why + "\".");
                }
                return;
            }
            throw ExpectationFailed(text + ", but it did not fail.");
        }
        static readonly Dictionary<string, Func<object, object, bool>> CHECKS = new Dictionary<string, Func<object, object, bool>>
        {
            ["is"] = (a, b) => eq(a, b),
            ["is not"] = (a, b) => !eq(a, b),
            ["at least"] = (a, b) => compare(">=", a, b),
            ["at most"] = (a, b) => compare("<=", a, b),
            ["more than"] = (a, b) => compare(">", a, b),
            ["less than"] = (a, b) => compare("<", a, b),
            ["nothing"] = (a, b) => a == null,
            ["not nothing"] = (a, b) => a != null,
            ["empty"] = (a, b) => eq(pyLen(a), BigInteger.Zero),
            ["positive"] = (a, b) => compare(">", a, BigInteger.Zero),
            ["negative"] = (a, b) => compare("<", a, BigInteger.Zero),
            ["zero"] = (a, b) => eq(a, BigInteger.Zero),
            ["between"] = (a, b) => compare("<=", ((List<object>)b)[0], a) && compare("<=", a, ((List<object>)b)[1]),
            ["in"] = (a, b) => contains(b, a),
            ["contains"] = (a, b) => contains(a, b),
        };
        public static void expectValue(object actual, string full, string op, object want, string text)
        {
            bool ok = CHECKS.TryGetValue(full, out var known) ? known(actual, want) : !CHECKS[op](actual, want);
            if (!ok) throw ExpectationFailed(text + ", but it was " + show(actual) + ".");
        }

        public static string describeError(TErr e)
        {
            var where_ = e.where ?? new List<Where>();
            var inner = where_.Count > 0 ? where_[where_.Count - 1] : null;
            var message = explain(e);
            var code = codeOf(e);
            if (code == "TC508" && !e.thunder) message = "Python code used by this line failed: " + message;
            var place = inner != null ? inner.file + ", line " + inner.line : "In the program";
            var callers = where_.Take(Math.Max(0, where_.Count - 1)).Select(f => f.line.ToString()).ToList();
            if (callers.Count > 0 && inner != null) { callers.Reverse(); place += " (reached from " + callerChain(callers) + ")"; }
            return place + ": " + message + "  [" + code + "]";
        }

        // ── conversions and text helpers ────────────────────────────────────────────────────────────────────────────
        // Digits (1234, 1_234), or groups of three with commas (1,234 and 12,345,678), then decimals after a point. A comma
        // anywhere else ("1,23", "1.234,5") is not read: dropping it would give a different number than the one written.
        static readonly System.Text.RegularExpressions.Regex NUMBER = new System.Text.RegularExpressions.Regex(@"^[+-]?([0-9][0-9_]*|[1-9][0-9]{0,2}(,[0-9]{3})+)(\.[0-9]+)?$");
        const string COMMA_HINT = " Write a comma only between groups of three digits (1,234), and a point before the decimals (12.5).";
        static string commaHint(string x) => x.Contains(',') ? COMMA_HINT : "";
        public static object toNumber(object x)
        {
            if (isNumber(x)) return x;
            if (x is Money m) return m.amount;
            if (x is string str)
            {
                var s = pyStrip(str);
                if (NUMBER.IsMatch(s)) { var digits = s.Replace(",", "").Replace("_", ""); return s.Contains('.') ? (object)Dec.Parse(digits) : BigInteger.Parse(digits); }
                throw ConversionFailed(describe(x) + " is not a number." + commaHint(str));
            }
            throw ConversionFailed(describe(x) + " is not a number.");
        }
        public static object toWhole(object x)
        {
            var n = toNumber(x);
            if (n is BigInteger) return n;
            var d = (Dec)n;
            if (d.IsIntegral()) return d.ToBigInt();
            throw ConversionFailed(show(d) + " is not a whole number.");
        }
        public static object toMoney(object x)
        {
            if (x is Money) return x;
            if (x is string str)
            {
                var s = pyStrip(str);
                bool negative = s.StartsWith("-");
                s = s.TrimStart('-').TrimStart('$');
                if (NUMBER.IsMatch(s)) return Money.Of((negative ? "-" : "") + s.Replace(",", ""));
                throw ConversionFailed(describe(x) + " is not an amount of money." + commaHint(str));
            }
            return new Money(toDec(toNumber(x)));
        }
        public static object toYesNo(object x)
        {
            if (x is bool) return x;
            if (x is string s) { var t = pyStrip(s).ToLowerInvariant(); if (t == "yes" || t == "true") return true; if (t == "no" || t == "false") return false; }
            throw ConversionFailed(describe(x) + " is not yes or no.");
        }
        public static object toDate(object x)
        {
            if (x is PyDate) return x;
            var d = PyDate.Parse(pyStrip(pyStr(x)));
            if (d != null) return d;
            throw ConversionFailed(describe(x) + " is not a date (write it as YYYY-MM-DD).");
        }
        public static object totalOf(List<object> items)
        {
            if (items.Count == 0) return BigInteger.Zero;
            var result = items[0];
            for (int i = 1; i < items.Count; i++) result = add(result, items[i]);
            return result;
        }
        public static string textOf(object v, string what)
        {
            if (!(v is string s)) throw KindMismatch(what + " needs text, but it is " + describe(v) + ".");
            return s;
        }
        public static object joined(object items, object sep)
        {
            var sp = textOf(sep, "\"joined with\"");
            var out_ = new List<string>(); int i = 0;
            foreach (var x in pyIter(items))
            {
                if (!(x is string s)) throw KindMismatch("\"joined with\" joins text, but item " + (i + 1) + " is " + describe(x) + ". Turn it into text first.");
                out_.Add(s); i++;
            }
            return string.Join(sp, out_);
        }
        public static object splitAt(object text, object sep)
        {
            var sp = textOf(sep, "\"split at\"");
            if (sp == "") throw KindMismatch("\"split at\" needs something to split at, not empty text.");
            return textOf(text, "\"split at\"").Split(sp).Cast<object>().ToList();
        }
        public static object replacing(object text, object old, object nw)
        {
            var o = textOf(old, "\"replacing\"");
            if (o == "") throw KindMismatch("\"replacing\" needs something to replace, not empty text.");
            var t = textOf(text, "\"replacing\"");
            return string.Join(textOf(nw, "\"replacing … with\""), t.Split(o));
        }
        static readonly HashSet<string> PUNCT = new HashSet<string>(chars(".,;:!?\"'()[]{}<>“”‘’…-"));
        public static string stripPunct(string w)
        {
            var a = chars(w); int i = 0, j = a.Count;
            while (i < j && PUNCT.Contains(a[i])) i++;
            while (j > i && PUNCT.Contains(a[j - 1])) j--;
            return string.Concat(a.Skip(i).Take(j - i));
        }

        // ── parts of lists, taking and putting items, sets, and whole-number work ───────────────────────────────────
        // Positions start at 1. The names and the words are engine-values.mjs's.
        static BigInteger wholeFor(object v, string what) => v is BigInteger n ? n : throw KindMismatch(what + " a whole number, not " + describe(v) + ".");
        static List<object> changeable(object v, string what) => v is List<object> l ? l : throw KindMismatch(what + " a list, but it is " + describe(v) + ".");
        /** Items lo to hi that are there; hi null means to the end. */
        static object sliced(object v, BigInteger lo, BigInteger? hi, string what)
        {
            var s = v as string;
            var items = v is List<object> l ? l : v is Tuple t ? t.items : null;
            if (s == null && items == null) throw KindMismatch(what + " a list or text, but it is " + describe(v) + ".");
            var letters = s != null && !plain(s) ? chars(s) : null;
            int n = letters != null ? letters.Count : s != null ? s.Length : items.Count;
            var from = lo < 1 ? BigInteger.One : lo; var to = hi == null || hi > n ? n : hi.Value;
            if (to < from) return s != null ? "" : new List<object>();
            int at = (int)from - 1, count = (int)to - at;
            return letters != null ? string.Concat(letters.GetRange(at, count)) : s != null ? s.Substring(at, count) : items.GetRange(at, count);
        }
        public static object slice(object lo, object hi, object v) => sliced(v, wholeFor(lo, "\"items … to … of\" starts at"), hi == null ? null : wholeFor(hi, "\"items … to … of\" ends at"), "\"items … to … of\" needs");
        public static object firstOf(object n, object v) => sliced(v, BigInteger.One, wholeFor(n, "\"the first … of\" takes"), "\"the first … of\" needs");
        public static object lastOf(object n, object v)
        {
            var k = wholeFor(n, "\"the last … of\" takes");
            return k <= 0 ? sliced(v, BigInteger.One, BigInteger.Zero, "\"the last … of\" needs") : sliced(v, (BigInteger)pyLen(v) - k + 1, null, "\"the last … of\" needs");
        }
        public static object reversed(object v)
        {
            if (v is string s) { var letters = chars(s); letters.Reverse(); return string.Concat(letters); }
            var items = pyList(v); items.Reverse(); return items;
        }
        static object pair(object a, object b) => new List<object> { a, b };
        public static object numbered(object v, object start) { var at = wholeFor(start, "\"numbered from\" starts at"); return pyList(v).Select((x, i) => pair(at + i, x)).ToList(); }
        public static object paired(object a, object b) => pyList(a).Zip(pyList(b), pair).ToList();
        public static object counted(object lo, object hi, object by, bool down)
        {
            const string WHAT = "\"from … to … by\" counts with";
            BigInteger a = wholeFor(lo, WHAT), b = wholeFor(hi, WHAT), step = wholeFor(by, WHAT);
            if (step < 1) throw KindMismatch("\"by\" needs a whole number of at least 1, not " + step + ".");
            var out_ = new List<object>();
            if (down) for (var i = a; i >= b; i -= step) out_.Add(i); else for (var i = a; i <= b; i += step) out_.Add(i);
            return out_;
        }
        /** The list or set an item is taken from, which must have one. */
        static object taking(object v, string which)
        {
            if (v is Queue q) return q.Size > 0 ? v : throw MissingValue("The queue is empty, so there is no " + which + " item to take.");
            int n = v is PySet s ? s.Size : changeable(v, "Items are taken from").Count;
            return n > 0 ? v : throw MissingValue("The list is empty, so there is no " + which + " item to take.");
        }
        static object takeFrom(object v, int i)
        {
            if (v is PySet s) { var k = i == 0 ? s.FirstKey : i == s.Size - 1 ? s.LastKey : s.Keys()[i]; s.Delete(k); return k; }
            var l = (List<object>)v; var x = l[i]; l.RemoveAt(i); return x;
        }
        static object takeBest(object v, string op)
        {
            var items = v is PySet s ? s.Keys() : (List<object>)v;
            int best = 0;
            for (int i = 1; i < items.Count; i++) if (compare(op, items[i], items[best])) best = i;
            return takeFrom(v, best);
        }
        public static object takeFirst(object v) { taking(v, "first"); return v is Queue q ? q.TakeFirst() : takeFrom(v, 0); }
        public static object takeLast(object v) { taking(v, "last"); return v is Queue q ? q.TakeLast() : takeFrom(v, (v is PySet s ? s.Size : ((List<object>)v).Count) - 1); }
        /** A queue is taken from at its ends only. */
        static void notInQueue(object v, string which) { if (v is Queue) throw KindMismatch("A queue gives its first or its last item, not its " + which + ": take it from a list (… as a list)."); }
        public static object takeSmallest(object v) { notInQueue(v, "smallest"); return takeBest(taking(v, "smallest"), "<"); }
        public static object takeLargest(object v) { notInQueue(v, "largest"); return takeBest(taking(v, "largest"), ">"); }
        public static object takeAt(object k, object v)
        {
            if (v is PyDict m) { if (!m.TryGet(k, out var x)) throw MissingValue("There is no entry for " + show(k) + " to take."); m.Delete(k); return x; }
            itemAt(changeable(v, "Items are taken from"), k);
            return takeFrom(v, (int)(BigInteger)k - 1);
        }
        public static object insertAt(object v, object position, object x)
        {
            var l = changeable(v, "Items are inserted into");
            var at = wholeFor(position, "A position in a list is");
            if (at < 1 || at > l.Count + 1) throw MissingValue("Nothing can be inserted at " + at + ": the list has " + l.Count + " item" + (l.Count == 1 ? "" : "s") + ".");
            l.Insert((int)at - 1, x);
            return null;
        }
        public static object positionOf(object x, object v)
        {
            var s = v as string;
            int i = s != null ? (x is string t ? s.IndexOf(t, StringComparison.Ordinal) : -1) : (v as List<object> ?? pyList(v)).FindIndex(y => same(y, x) || eq(y, x));
            if (i < 0) throw MissingValue(show(x) + " is not in " + (s != null ? "the text" : "the list") + ", so it has no position.");
            return new BigInteger(s != null ? strLen(s.Substring(0, i)) : i) + 1;
        }
        public static object countIn(object x, object v)
        {
            if (v is string s) { var t = textOf(x, "\"the count of … in\" a text"); return new BigInteger(t == "" ? strLen(s) + 1 : s.Split(t).Length - 1); }
            return new BigInteger(pyIter(v).Count(y => same(y, x) || eq(y, x)));
        }
        // A list in heap order, the binary search, and counting every item in one pass. Heap order: no item is smaller
        // than the one it hangs under (the item at index i hangs under the one at index (i - 1) / 2), so the smallest is
        // first. These are Python's heapq steps, move for move, so the list holds its items in the places Python's would.
        static void heapUp(List<object> v, int start, int pos)
        {
            while (pos > start)
            {
                int above = (pos - 1) >> 1;
                if (!compare("<", v[pos], v[above])) break;
                (v[pos], v[above]) = (v[above], v[pos]);
                pos = above;
            }
        }
        static void heapDown(List<object> v, int pos)
        {
            int end = v.Count, start = pos;
            while (pos < end >> 1)
            {
                int below = 2 * pos + 1;
                if (below + 1 < end && !compare("<", v[below], v[below + 1])) below++;
                (v[pos], v[below]) = (v[below], v[pos]);
                pos = below;
            }
            heapUp(v, start, pos);
        }
        public static object heapAdd(object v, object x) { var h = changeable(v, "Heap order is kept in"); h.Add(x); heapUp(h, 0, h.Count - 1); return null; }
        public static object takeHeap(object v)
        {
            var h = changeable(v, "Heap order is kept in");
            if (h.Count == 0) throw MissingValue("The list is empty, so there is no smallest item to take.");
            var last = h[h.Count - 1];
            h.RemoveAt(h.Count - 1);
            if (h.Count == 0) return last;
            var first = h[0];
            h[0] = last;
            heapDown(h, 0);
            return first;
        }
        public static object heapOrder(object v) { var h = changeable(v, "Heap order is kept in"); for (int i = h.Count / 2 - 1; i >= 0; i--) heapDown(h, i); return null; }
        public static object takeHeapAfter(object v, object x)
        {
            var h = changeable(v, "Heap order is kept in");
            if (h.Count == 0 || !compare("<", h[0], x)) return x;
            var first = h[0];
            h[0] = x;
            heapDown(h, 0);
            return first;
        }
        public static object takeHeapBefore(object v, object x)
        {
            var h = changeable(v, "Heap order is kept in");
            if (h.Count == 0) throw MissingValue("The list is empty, so there is no smallest item to take.");
            var first = h[0];
            h[0] = x;
            heapDown(h, 0);
            return first;
        }
        static List<object> searched(object v) => v is List<object> l ? l : v is Tuple t ? t.items : throw KindMismatch("A sorted list is searched, but this is " + describe(v) + ".");
        public static object countBelow(object x, object v)
        {
            var items = searched(v);
            int lo = 0, hi = items.Count;
            while (lo < hi) { int mid = (lo + hi) >> 1; if (compare("<", items[mid], x)) lo = mid + 1; else hi = mid; }
            return new BigInteger(lo);
        }
        public static object countAtMost(object x, object v)
        {
            var items = searched(v);
            int lo = 0, hi = items.Count;
            while (lo < hi) { int mid = (lo + hi) >> 1; if (compare("<", x, items[mid])) hi = mid; else lo = mid + 1; }
            return new BigInteger(lo);
        }
        public static object countEach(object v)
        {
            if (!(v is List<object> || v is Tuple || v is string)) throw KindMismatch("\"the count of each item in\" counts in a list or text, but this is " + describe(v) + ".");
            var out_ = new PyDict();
            foreach (var x in pyIter(v)) out_.Set(x, out_.Has(x) ? (BigInteger)out_.Get(x) + 1 : BigInteger.One);
            return out_;
        }
        // ── a queue ────────────────────────────────────────────────────────────────────────────────────────────────
        static Queue queueFor(object v, string what) => v as Queue ?? throw KindMismatch(what + " a queue, but it is " + describe(v) + ".");
        /** a queue of xs: the items of a list (or a set, the keys of a map, the letters of a text, another queue), first one at the front. */
        public static object queueOf(object v) => Queue.Of(pyIter(v));
        /** Add x to the front of q. */
        public static object addFront(object v, object x) { queueFor(v, "Only a queue takes an item at its front (for a list: Insert x at 1 in the list): this needs").AddFirst(x); return null; }
        public static object setOf(object v) { var out_ = new PySet(); foreach (var x in pyIter(v)) out_.Set(x, true); return out_; }
        public static object mapFrom(object v) { var out_ = new PyDict(); foreach (var p in pairsOf(v)) { var kv = unpack2(p); out_.Set(kv[0], kv[1]); } return out_; }
        public static object mapOf(params object[] kv) { var out_ = new PyDict(); for (int i = 0; i < kv.Length; i += 2) out_.Set(kv[i], kv[i + 1]); return out_; }
        /** The items of one list for that many names. */
        public static object unpack(object v, object n)
        {
            if (!(v is List<object> || v is Tuple || v is string)) throw KindMismatch(n + " names need a list of " + n + " items, but this is " + describe(v) + ".");
            var items = pyList(v);
            if (items.Count != (BigInteger)n) throw MissingValue(n + " names need a list of " + n + " items, but this one has " + items.Count + ".");
            return items;
        }
        /** The items sorted by their keys, worked out before. */
        public static object sortedBy(object v, object keys, bool desc) { var ks = (List<object>)keys; return sortKeys(pyList(v).Select((x, i) => new Keyed { v = x, k = ks[i], i = i }).ToArray(), desc); }
        public static object sortKeyed(object v, object keys, bool desc) { var l = changeable(v, "Only a list can be sorted: this needs"); var sorted = (List<object>)sortedBy(l, keys, desc); l.Clear(); l.AddRange(sorted); return null; }
        static BigInteger wholePower(BigInteger a, BigInteger b) => a.IsZero || a.IsOne ? (b.IsZero ? BigInteger.One : a) : a == BigInteger.MinusOne ? (b.IsEven ? BigInteger.One : a) : BigInteger.Pow(a, checked((int)b));
        public static object power(object a, object b)
        {
            var times = wholeFor(b, "The power in \"**\" is");
            if (a is BigInteger w) return times.Sign >= 0 ? wholePower(w, times) : divide(BigInteger.One, wholePower(w, -times));
            var out_ = Dec.Int(BigInteger.One); var x = toDec(a);
            for (var n = BigInteger.Abs(times); !n.IsZero;) { if (!n.IsEven) out_ = Dec.Mul(out_, x); n >>= 1; if (!n.IsZero) x = Dec.Mul(x, x); }
            return times.Sign < 0 ? divide(BigInteger.One, out_) : out_;
        }
        const string BITS = "Work on bits needs";
        public static object bitAnd(object a, object b) => wholeFor(a, BITS) & wholeFor(b, BITS);
        public static object bitOr(object a, object b) => wholeFor(a, BITS) | wholeFor(b, BITS);
        public static object bitXor(object a, object b) => wholeFor(a, BITS) ^ wholeFor(b, BITS);
        static BigInteger shiftPlaces(object n) { var k = wholeFor(n, BITS); return k.Sign >= 0 ? k : throw KindMismatch("Bits are shifted by a whole number of at least 0, not " + k + "."); }
        public static object shiftLeft(object a, object n) { var x = wholeFor(a, BITS); var k = shiftPlaces(n); return x.IsZero ? x : x << checked((int)k); }
        public static object shiftRight(object a, object n) { var x = wholeFor(a, BITS); var k = shiftPlaces(n); return k > int.MaxValue ? (x.Sign < 0 ? BigInteger.MinusOne : BigInteger.Zero) : x >> (int)k; }
        public static bool isDigit(object t) { var s = textOf(t, "\"is a digit\""); return s != "" && s.All(char.IsAsciiDigit); }
        public static bool isLetter(object t)
        {
            var s = textOf(t, "\"is a letter\"");
            for (int i = 0; i < s.Length; i += char.IsSurrogatePair(s, i) ? 2 : 1) if (!char.IsLetter(s, i)) return false;
            return s != "";
        }
        /** The whole part of 3.7 is 3, and of -3.7 is -3: what is after the point is dropped. */
        public static object wholePart(object v)
        {
            if (v is BigInteger) return v;
            if (!(v is Dec d)) throw KindMismatch("\"the whole part of\" needs a number, but it is " + describe(v) + ".");
            if (d.inf) throw KindMismatch("Infinity has no whole part.");
            return d.ToBigInt();
        }
        /** The very same record, list, or map; for other values (numbers, text), the same value. */
        /// <summary>a copy of x: a new list, map, set, or record holding the same items (a list inside it is still shared).</summary>
        static readonly BigInteger LN10_120 = BigInteger.Parse("2302585092994045684017991454684364207601101488628772976033327900967572609677352480235997205089598298341967784042286248633");
        /// <summary>e to the power of x, as Python's Decimal(x).exp() gives it (28 digits), in the same whole-number steps as every
        /// runtime. Below -1000000 the answer is 0 (Python's math.exp gives 0.0 already below -745); above 1000000 it stops.</summary>
        public static object exp(object v)
        {
            var x = toDec(v);
            if (x.inf) throw KindMismatch("Infinity has no power of e.");
            if (x.c.IsZero) return Dec.Int(BigInteger.One);
            var X = x.e >= -120 ? x.c * BigInteger.Pow(10, x.e + 120) : BigInteger.Divide(x.c, BigInteger.Pow(10, -x.e - 120));
            if (x.s == 1) X = -X;
            var limit = 1000000 * BigInteger.Pow(10, 120);
            if (X < -limit) return Dec.Int(BigInteger.Zero);
            if (X > limit) throw KindMismatch("e to the power of a number above 1000000 is too large to work out.");
            var twice = X * 2;
            var q = BigInteger.Divide(twice.Sign >= 0 ? twice + LN10_120 : twice - LN10_120, LN10_120 * 2);
            BigInteger S = BigInteger.Pow(10, 80), R = BigInteger.Divide(X - q * LN10_120, BigInteger.Pow(10, 40)), sum = S, term = S;
            for (long i = 1; !term.IsZero; i++) { term = BigInteger.Divide(term * R, i * S); sum += term; }
            return new Dec(0, sum, (int)q - 80).Fix();
        }
        public static object copyOf(object v) => CopyShell(v, x => x);
        /// <summary>
        /// a full copy of x: every list, map, set, and record inside copied too. One table per copy (by identity): a row in
        /// the grid twice is one new row twice; a list that holds itself becomes a new one that holds itself. Worked through
        /// with a list of what is left to fill, so deep nesting makes no deep calls.
        /// </summary>
        public static object fullCopyOf(object v)
        {
            if (!Copyable(v)) return v;
            var made = new Dictionary<object, object>(ReferenceEqualityComparer.Instance);
            var todo = new Stack<(object from, object to)>();
            object Copied(object x)
            {
                if (!Copyable(x)) return x;
                if (made.TryGetValue(x, out var c)) return c;
                c = CopyShell(x, null);
                made[x] = c;
                todo.Push((x, c));
                return c;
            }
            var top = Copied(v);
            while (todo.Count > 0)
            {
                var (from, to) = todo.Pop();
                if (from is List<object> xs) { var ys = (List<object>)to; foreach (var x in xs) ys.Add(Copied(x)); }
                else if (from is Queue fq) { var tq = (Queue)to; foreach (var x in fq.Items()) tq.AddLast(Copied(x)); }
                else if (from is PyDict d) { var e2 = (PyDict)to; foreach (var e in d.Entries()) e2.Set(e[0], Copied(e[1])); }
                else { var r = (RecordVal)from; var r2 = (RecordVal)to; foreach (var kv in r.f) r2.f[kv.Key] = Copied(kv.Value); }
            }
            return top;
        }
        static bool Copyable(object v) => v is List<object> || v is PyDict || v is RecordVal || v is Queue;
        static object CopyShell(object v, Func<object, object> part)
        {
            switch (v)
            {
                case List<object> xs: return part == null ? new List<object>(xs.Count) : xs.Select(part).ToList();
                case Queue q: return part == null ? new Queue() : Queue.Of(q.Items().Select(part));
                case PyDict d: { var c = d is PySet ? new PySet() : new PyDict(); if (part != null) foreach (var e in d.Entries()) c.Set(e[0], part(e[1])); return c; }
                case RecordVal r: { var c = new RecordVal(r.cls); if (part != null) foreach (var kv in r.f) c.f[kv.Key] = part(kv.Value); return c; }
                default: return v;
            }
        }
        public static bool sameOne(object a, object b) => same(a, b) || (!(a is List<object>) && !(a is PyDict) && !(a is RecordVal) && !(a is Queue) && eq(a, b));
        public static object infinity() => Dec.Infinite(0);

        // ── Running compiled C#: frames (for error lines), output, and the program or its tests ────────────────────
        static readonly List<Frame> frames = new List<Frame>();
        static bool aborted;
        static StreamWriter stdout, stderr;
        static int exitCode;
        static List<Where> snapshot() => frames.Select(f => new Where(f.file, f.line)).ToList();

        public static Frame enterFrame(string file, int line)
        {
            if (frames.Count >= MAX_FRAMES) throw new PyErr("RecursionError", "maximum recursion depth exceeded");
            var f = new Frame(file, line); frames.Add(f); return f;
        }
        public static Frame enterCall(string file, int line, int first)
        {
            if (frames.Count >= MAX_FRAMES)
            {
                var err = new PyErr("RecursionError", "maximum recursion depth exceeded");
                if (first >= 0) { var w = snapshot(); w.Add(new Where(file, first)); err.where = w; }
                throw err;
            }
            var f = new Frame(file, line); frames.Add(f); return f;
        }
        public static void leave() { frames.RemoveAt(frames.Count - 1); }
        public static Frame topFrame() => frames[frames.Count - 1];
        public static Exception fail(Exception e) { var err = asPyErr(e); if (err.where == null) err.where = snapshot(); return err; }
        static object withFrame(Frame frame, Func<object> fn)
        {
            if (frames.Count >= MAX_FRAMES) throw new PyErr("RecursionError", "maximum recursion depth exceeded");
            frames.Add(frame);
            try { return fn(); } catch (Exception e) { throw fail(e); } finally { frames.RemoveAt(frames.Count - 1); }
        }
        public static Func<object, object> keyAt(Frame F, Func<object, object> get)
        {
            var frame = new Frame(F.file, F.line);
            return item => withFrame(frame, () => get(item));
        }

        public static void say(string text) { stdout.Write(text); stdout.Write('\n'); }
        static void report(Exception e) { stderr.Write(describeError(asPyErr(e))); stderr.Write('\n'); exitCode = 1; aborted = true; }

        /** Work out a file's kept values; an error stops the program with a Thunder message. */
        public static void init(string file, Action<Frame> fn)
        {
            if (aborted) return;
            var F = new Frame(file, 0);
            try { withFrame(F, () => { fn(F); return null; }); } catch (Exception e) { report(e); }
        }
        public static void run(Action main) { if (aborted) return; try { main(); } catch (Exception e) { report(e); } }
        public static void runTests((string file, (string title, Action fn, int line)[] tests)[] modules)
        {
            if (aborted) return;
            int passed = 0, failed = 0;
            foreach (var (file, tests) in modules)
                foreach (var (title, fn, line) in tests)
                {
                    try { fn(); passed++; say("PASS  " + title + " (" + file + ", line " + line + ")"); }
                    catch (Exception e) { failed++; say("FAIL  " + title + " (" + file + ", line " + line + ")"); say("      " + describeError(asPyErr(e))); }
                }
            int total = passed + failed;
            say(total + " test" + (total == 1 ? "" : "s") + ": " + passed + " passed, " + failed + " failed");
            if (failed > 0) exitCode = 1;
        }

        /** Run a program on a thread with a deep stack (as deep as Python lets calls nest), then exit with its status. */
        public static int Start(Action body)
        {
            stdout = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = false };
            stderr = new StreamWriter(Console.OpenStandardError(), new UTF8Encoding(false)) { AutoFlush = false };
            frames.Clear(); aborted = false; exitCode = 0;
            Exception crash = null;
            var th = new Thread(() => { try { body(); } catch (Exception e) { crash = e; } }, 1024 * 1024 * 1024);
            th.Start(); th.Join();
            stdout.Flush(); stderr.Flush();
            if (crash != null) { Console.Error.WriteLine("The compiled program failed: " + crash); return 70; }
            return exitCode;
        }
    }
}
