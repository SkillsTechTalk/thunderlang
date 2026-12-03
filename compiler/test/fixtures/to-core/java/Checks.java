// Null and empty checks.
// check missing: [[null], [""], ["a"]]
// check label: [[null, "x"], ["", "x"], ["Ada", "x"]]
public class Checks {
  static boolean missing(String name) {
    return name == null || name.isEmpty();
  }

  static String label(String name, String fallback) {
    if (name == null || name.isEmpty()) {
      return fallback;
    }
    return name;
  }
}
