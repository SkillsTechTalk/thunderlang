// Lists with a small function: streams that filter, map, match, and count, collected at once.
// check inStock: [[[{"name": "pen", "qty": 2, "price": 3.5}, {"name": "cup", "qty": 0, "price": 1.0}]], [[]]]
// check anyOut: [[[{"name": "pen", "qty": 2, "price": 3.5}]], [[{"name": "cup", "qty": 0, "price": 1.0}]], [[]]]
// check allCheap: [[[{"name": "pen", "qty": 2, "price": 3.5}], 4.0], [[{"name": "pen", "qty": 2, "price": 3.5}], 3.0], [[], 1.0]]
// check noneNamed: [[[{"name": "pen", "qty": 2, "price": 3.5}], "pen"], [[{"name": "pen", "qty": 2, "price": 3.5}], "cup"]]
// check countLow: [[[{"name": "pen", "qty": 2, "price": 3.5}, {"name": "cup", "qty": 0, "price": 1.0}], 1], [[], 5]]
// check bigOnes: [[[5, -2, 12, 0], 3], [[], 0]]
// check units: [[[{"name": "pen", "qty": 2, "price": 3.5}, {"name": "cup", "qty": 0, "price": 1.0}]], [[]]]
// check codes: [[[{"code": "A1", "amount": 5}, {"code": "B2", "amount": -1}]]]
import java.util.List;
import java.util.stream.Collectors;

class Item {
  String name;
  int qty;
  double price;
}

record Entry(String code, int amount) {}

public class Stock {
  static List<String> inStock(List<Item> items) {
    return items.stream().filter(i -> i.qty > 0).map(i -> i.name).collect(Collectors.toList());
  }

  static boolean anyOut(List<Item> items) {
    return items.stream().anyMatch(i -> i.qty == 0);
  }

  static boolean allCheap(List<Item> items, double most) {
    return items.stream().allMatch(i -> i.price <= most);
  }

  static boolean noneNamed(List<Item> items, String wanted) {
    return items.stream().noneMatch(i -> i.name.equals(wanted));
  }

  static long countLow(List<Item> items, int least) {
    return items.stream().filter(i -> i.qty < least).count();
  }

  static List<Integer> bigOnes(List<Integer> numbers, int least) {
    return numbers.stream().filter(n -> n > least).collect(Collectors.toList());
  }

  static int units(List<Item> items) {
    return items.stream().mapToInt(i -> i.qty).sum();
  }

  static List<String> codes(List<Entry> entries) {
    return entries.stream().filter(e -> e.amount() > 0).map(e -> e.code()).collect(Collectors.toList());
  }

  // Refused: a stream given back is worked out only when something reads it.
  static java.util.stream.Stream<Item> lazy(List<Item> items) {
    return items.stream().filter(i -> i.qty > 0);
  }

  // Refused: == on two Strings asks whether they are the same object.
  static boolean sameName(List<Item> items, String wanted) {
    return items.stream().anyMatch(i -> i.name == wanted);
  }
}
