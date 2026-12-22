// ThunderLibraries.java: written by the Thunder compiler next to compiled Java when a program uses a Java class
// (Use "<class>" from Java as <name>, or from Maven). The boundary between Thunder values and Java values.
//
// Thunder -> Java, to fit the method's parameter: a whole number becomes int, long, short, byte, double, float,
// BigInteger, or BigDecimal (whichever the parameter is, when it fits exactly); a decimal number becomes double, float, or
// BigDecimal; money becomes its amount; text a String (or a char, for one letter); yes/no a boolean; nothing null; a list
// a List, Set, or array; a map a Map; a date a LocalDate. A value that came from Java goes back unchanged.
// Java -> Thunder: the same the other way; a double becomes the decimal it prints as, so 0.1 stays 0.1; an Optional its
// value or nothing. Anything else stays a library value: its methods can be called, and it can be handed back.
package thunder;

import java.lang.reflect.Array;
import java.lang.reflect.Executable;
import java.lang.reflect.Constructor;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

public final class ThunderLibraries extends ThunderRuntime {
  private ThunderLibraries() {}
  // Libraries may write numbers, words, and dates the way a country does. The same everywhere, whatever the computer is set to.
  static { Locale.setDefault(Locale.US); }

  /** A class named in a Use line, found when a line first uses it, so one that is missing is reported at that line. */
  public static final class Library {
    final String name; private Class<?> found;
    Library(String name) { this.name = name; }
    Class<?> type() {
      if (found != null) return found;
      String at = name;
      while (true) { // (a class inside a class: java.util.Map.Entry is java.util.Map$Entry)
        try { return found = Class.forName(at); } catch (ClassNotFoundException e) { int dot = at.lastIndexOf('.'); if (dot < 0) break; at = at.substring(0, dot) + "$" + at.substring(dot + 1); if (!at.contains(".")) break; }
        catch (LinkageError e) { throw failed(e); }
      }
      throw library("There is no Java class called \"" + name + "\". Write it with its package, as in \"java.lang.Math\"; a class from a package of its own needs its Maven line.");
    }
  }
  public static Library library(Object name) { return new Library((String) name); }
  private static TErr library(String m) { return thunderErr("TC508", m, "LibraryError"); }
  private static TErr failed(Throwable e) {
    while ((e instanceof InvocationTargetException || e instanceof ExceptionInInitializerError) && e.getCause() != null) e = e.getCause();
    if (e instanceof TErr) return (TErr) e;
    return library("Java code used by this line failed: " + e.getClass().getSimpleName() + (e.getMessage() == null ? "" : ": " + e.getMessage()));
  }

  private static final Object NO_FIT = new Object();
  private static Class<?> boxed(Class<?> p) { return p == int.class ? Integer.class : p == long.class ? Long.class : p == double.class ? Double.class : p == boolean.class ? Boolean.class : p == char.class ? Character.class : p == float.class ? Float.class : p == short.class ? Short.class : p == byte.class ? Byte.class : p; }
  private static Type part(Type g, int i) { return g instanceof ParameterizedType && ((ParameterizedType) g).getActualTypeArguments().length > i ? ((ParameterizedType) g).getActualTypeArguments()[i] : Object.class; }
  private static Class<?> raw(Type g) { return g instanceof Class ? (Class<?>) g : g instanceof ParameterizedType ? (Class<?>) ((ParameterizedType) g).getRawType() : Object.class; }

  /** A Thunder value for a parameter, or NO_FIT. cost: how far it had to be bent, to choose between overloads. */
  private static Object to(Object v, Class<?> p, Type g, int[] cost) {
    Class<?> u = boxed(p);
    if (v == null || v == NOT_GIVEN) return p.isPrimitive() ? NO_FIT : null;
    if (v instanceof Money) v = ((Money) v).amount;
    if (u == Object.class) { cost[0] += 5; return plain(v); }
    if (v instanceof Boolean || v instanceof String) {
      if (u.isInstance(v)) { if (u != v.getClass()) cost[0] += 1; return v; }
      if (v instanceof String && u == Character.class && ((String) v).length() == 1) { cost[0] += 1; return ((String) v).charAt(0); }
      return NO_FIT;
    }
    if (v instanceof BigInteger) {
      BigInteger n = (BigInteger) v; int bits = n.bitLength();
      if (u == Integer.class && bits < 32) return n.intValue();
      if (u == Long.class && bits < 64) { cost[0] += 1; return n.longValue(); }
      if (u == BigInteger.class) { cost[0] += 2; return n; }
      if (u == Short.class && bits < 16) { cost[0] += 3; return n.shortValue(); }
      if (u == Byte.class && bits < 8) { cost[0] += 3; return n.byteValue(); }
      if (u == BigDecimal.class) { cost[0] += 2; return new BigDecimal(n); }
      if (u == Double.class && new BigDecimal(n.doubleValue()).toBigInteger().equals(n)) { cost[0] += 3; return n.doubleValue(); }
      if (u == Float.class && bits <= 24) { cost[0] += 4; return n.floatValue(); }
      if (u == Number.class) { cost[0] += 4; return n; }
      return NO_FIT;
    }
    if (v instanceof Dec) {
      Dec d = (Dec) v;
      if (d.inf) return u == Double.class ? (d.s == 1 ? Double.NEGATIVE_INFINITY : Double.POSITIVE_INFINITY) : NO_FIT;
      if (u == BigDecimal.class) return new BigDecimal(d.toString());
      if (u == Double.class) { cost[0] += 1; return Double.parseDouble(d.toString()); }
      if (u == Float.class) { cost[0] += 2; return Float.parseFloat(d.toString()); }
      return NO_FIT;
    }
    if (v instanceof PyDate) return u == LocalDate.class || u.isAssignableFrom(LocalDate.class) ? LocalDate.of(((PyDate) v).y, ((PyDate) v).m, ((PyDate) v).d) : NO_FIT;
    if (v instanceof ArrayList || v instanceof PySet) {
      List<Object> items = v instanceof PySet ? ((PySet) v).keys() : asList(v);
      if (u.isArray()) {
        Object out = Array.newInstance(u.getComponentType(), items.size());
        for (int i = 0; i < items.size(); i++) { Object x = to(items.get(i), u.getComponentType(), u.getComponentType(), cost); if (x == NO_FIT) return NO_FIT; Array.set(out, i, x); }
        return out;
      }
      Collection<Object> out = u.isAssignableFrom(ArrayList.class) ? new ArrayList<>() : u.isAssignableFrom(LinkedHashSet.class) ? new LinkedHashSet<>() : null;
      if (out == null) return NO_FIT;
      for (Object item : items) { Object x = to(item, raw(part(g, 0)), part(g, 0), cost); if (x == NO_FIT) return NO_FIT; out.add(x); }
      return out;
    }
    if (v instanceof PyDict) {
      if (!u.isAssignableFrom(LinkedHashMap.class)) return NO_FIT;
      Map<Object, Object> out = new LinkedHashMap<>();
      for (Object k : ((PyDict) v).keys()) { Object a = to(k, raw(part(g, 0)), part(g, 0), cost), b = to(((PyDict) v).get(k), raw(part(g, 1)), part(g, 1), cost); if (a == NO_FIT || b == NO_FIT) return NO_FIT; out.put(a, b); }
      return out;
    }
    return u.isInstance(v) && !(v instanceof RecordVal) && !(v instanceof FuncVal) && !(v instanceof Library) ? v : NO_FIT;
  }

  /** A Thunder value as the plainest Java value, for a parameter that takes anything. */
  private static Object plain(Object v) {
    if (v instanceof BigInteger) return ((BigInteger) v).bitLength() < 32 ? (Object) ((BigInteger) v).intValue() : ((BigInteger) v).bitLength() < 64 ? (Object) ((BigInteger) v).longValue() : v;
    if (v instanceof Dec) return Double.parseDouble(v.toString());
    if (v instanceof Money) return new BigDecimal(((Money) v).amount.toString());
    if (v instanceof PyDate) return LocalDate.of(((PyDate) v).y, ((PyDate) v).m, ((PyDate) v).d);
    if (v instanceof PySet) { Set<Object> out = new LinkedHashSet<>(); for (Object x : ((PySet) v).keys()) out.add(plain(x)); return out; }
    if (v instanceof ArrayList) { List<Object> out = new ArrayList<>(); for (Object x : asList(v)) out.add(plain(x)); return out; }
    if (v instanceof PyDict) { Map<Object, Object> out = new LinkedHashMap<>(); for (Object k : ((PyDict) v).keys()) out.put(plain(k), plain(((PyDict) v).get(k))); return out; }
    return v;
  }

  /** A Java value as a Thunder value. */
  private static Object from(Object v) {
    if (v == null || v instanceof String || v instanceof Boolean || v instanceof BigInteger) return v;
    if (v instanceof Integer || v instanceof Long || v instanceof Short || v instanceof Byte) return BigInteger.valueOf(((Number) v).longValue());
    if (v instanceof Double || v instanceof Float) {
      double n = ((Number) v).doubleValue();
      if (Double.isNaN(n) || Double.isInfinite(n)) throw thunderErr("TC509", "The library gave back " + v + ", which is not a number Thunder can use.", "ValueError");
      return Dec.parse(new BigDecimal(v.toString()).toPlainString());
    }
    if (v instanceof BigDecimal) return Dec.parse(((BigDecimal) v).toPlainString());
    if (v instanceof Character) return v.toString();
    if (v instanceof LocalDate) return new PyDate(((LocalDate) v).getYear(), ((LocalDate) v).getMonthValue(), ((LocalDate) v).getDayOfMonth());
    if (v instanceof Optional) return from(((Optional<?>) v).orElse(null));
    if (v instanceof Set) { PySet out = new PySet(); for (Object x : (Set<?>) v) { Object k = from(x); out.set(k, k); } return out; }
    if (v instanceof Collection) { ArrayList<Object> out = new ArrayList<>(); for (Object x : (Collection<?>) v) out.add(from(x)); return out; }
    if (v.getClass().isArray()) { ArrayList<Object> out = new ArrayList<>(); for (int i = 0; i < Array.getLength(v); i++) out.add(from(Array.get(v, i))); return out; }
    if (v instanceof Map) { PyDict out = new PyDict(); for (Map.Entry<?, ?> e : ((Map<?, ?>) v).entrySet()) out.set(from(e.getKey()), from(e.getValue())); return out; }
    return v;
  }

  private static Object[] fit(Executable m, Object[] args, int[] cost) {
    Class<?>[] ps = m.getParameterTypes(); Type[] gs = m.getGenericParameterTypes(); if (gs.length != ps.length) gs = ps;
    if (ps.length == args.length) {
      Object[] out = new Object[ps.length]; boolean ok = true;
      for (int i = 0; i < ps.length && ok; i++) { out[i] = to(args[i], ps[i], gs[i], cost); ok = out[i] != NO_FIT; }
      if (ok) return out;
    }
    if (!m.isVarArgs() || args.length < ps.length - 1) return null;
    cost[0] = 10; int fixed = ps.length - 1; Class<?> each = ps[fixed].getComponentType(); Object[] out = new Object[ps.length];
    for (int i = 0; i < fixed; i++) { out[i] = to(args[i], ps[i], gs[i], cost); if (out[i] == NO_FIT) return null; }
    Object rest = Array.newInstance(each, args.length - fixed);
    for (int i = fixed; i < args.length; i++) { Object x = to(args[i], each, each, cost); if (x == NO_FIT) return null; Array.set(rest, i - fixed, x); }
    out[fixed] = rest; return out;
  }

  /** <library>.<method>(<args>), or <library value>.<method>(<args>): the overload every value fits best. "new" makes one. */
  public static Object call(Object on, String method, Object... args) {
    if (args == null) args = new Object[] { null };
    boolean isLibrary = on instanceof Library;
    if (on == null || !isLibrary && (on instanceof String || on instanceof BigInteger || on instanceof Dec || on instanceof Money || on instanceof Boolean || on instanceof ArrayList || on instanceof PyDict || on instanceof PyDate || on instanceof RecordVal)) throw library("\"" + method + "\" with a dot reaches into a library, but this is " + (on == null ? "nothing" : "a Thunder value (" + typeName(on) + ")") + ".");
    Class<?> type = isLibrary ? ((Library) on).type() : on.getClass(); String name = isLibrary ? ((Library) on).name : type.getName();
    List<Executable> all = new ArrayList<>();
    if (isLibrary && method.equals("new")) all.addAll(Arrays.asList(type.getConstructors()));
    else for (Method m : type.getMethods()) if (m.getName().equals(method) && (!isLibrary || Modifier.isStatic(m.getModifiers())) && !m.isBridge()) all.add(m);
    if (all.isEmpty()) throw library("The Java class \"" + name + "\" has no method named \"" + method + "\"" + (isLibrary ? " that can be called on the class itself." : "."));
    Executable best = null; Object[] with = null; int least = Integer.MAX_VALUE;
    for (Executable m : all) { int[] cost = { 0 }; Object[] a = fit(m, args, cost); if (a != null && cost[0] < least) { best = m; with = a; least = cost[0]; } }
    if (best == null) {
      List<String> kinds = new ArrayList<>(), takes = new ArrayList<>(); for (Object a : args) kinds.add(typeName(a));
      for (Executable m : all) { List<String> ps = new ArrayList<>(); for (Class<?> p : m.getParameterTypes()) ps.add(p.getSimpleName()); takes.add("(" + String.join(", ", ps) + ")"); }
      takes.sort(null);
      throw library("No \"" + name + "." + method + "\" takes " + (args.length == 0 ? "no values" : "these values (" + String.join(", ", kinds) + ")") + ". It takes: " + String.join("; ", takes) + ".");
    }
    try {
      if (best instanceof Constructor) return from(((Constructor<?>) best).newInstance(with));
      Method m = (Method) best; if (!isLibrary) m = open(m);
      return from(m.invoke(isLibrary ? null : on, with));
    } catch (InvocationTargetException | ExceptionInInitializerError e) { throw failed(e); }
    catch (ReflectiveOperationException | LinkageError e) { throw failed(e); }
  }
  /** The same method where it was declared in public: a hidden class often carries out a public interface. */
  private static Method open(Method m) {
    if (Modifier.isPublic(m.getDeclaringClass().getModifiers())) return m;
    for (Class<?> c = m.getDeclaringClass(); c != null; c = c.getSuperclass()) {
      for (Class<?> i : c.getInterfaces()) try { return i.getMethod(m.getName(), m.getParameterTypes()); } catch (NoSuchMethodException e) { /* not this one */ }
      if (Modifier.isPublic(c.getModifiers())) try { return c.getMethod(m.getName(), m.getParameterTypes()); } catch (NoSuchMethodException e) { /* not this one */ }
    }
    return m;
  }

  /** Open readers.new("a.txt") as page: what a library opened. Java closes it with close (AutoCloseable). */
  public static Object openLibrary(Object v) {
    if (!(v instanceof AutoCloseable)) throw library("This can't be opened for a block: " + (v == null ? "nothing" : v.getClass().getSimpleName()) + " has nothing that closes it. Use Set instead.");
    return v;
  }
  private static final ThreadLocal<Map<Object, Object>> done = ThreadLocal.withInitial(java.util.IdentityHashMap::new);
  /** The end of the block. After a problem (failed), that problem is told, not one from closing; the block's own end comes right after and has nothing left to do. */
  public static void closeLibrary(Object v, boolean failed) {
    if (failed) done.get().put(v, v); else if (done.get().remove(v) != null) return;
    try { ((AutoCloseable) v).close(); } catch (Exception e) { if (!failed) throw failed(e); }
  }

  /** <library>.<name> without a call: a public constant or field. */
  public static Object get(Object on, String name) {
    if (on instanceof Library) try { java.lang.reflect.Field f = ((Library) on).type().getField(name); if (Modifier.isStatic(f.getModifiers())) return from(f.get(null)); } catch (NoSuchFieldException e) { /* said below */ } catch (IllegalAccessException | LinkageError e) { throw failed(e); }
    throw library(on instanceof Library ? "The Java class \"" + ((Library) on).name + "\" has nothing named \"" + name + "\". A method is called with parentheses: " + name + "()." : "\"" + name + "\" with a dot reaches into a library.");
  }
}
