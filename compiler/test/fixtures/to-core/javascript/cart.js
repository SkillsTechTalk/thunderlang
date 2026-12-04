// check Cart.add: [[{"items": [], "total": 0}, 250], [{"items": [100], "total": 100}, 5]]
// check Cart.isEmpty: [[{"items": [], "total": 0}], [{"items": [1], "total": 1}]]
// check Cart.label: [[{"items": [1, 2], "total": 3}]]
export class Cart {
  constructor() {
    this.items = [];
    this.total = 0;
  }

  add(price) {
    this.items.push(price);
    this.total = this.total + price;
    return this.items.length;
  }

  isEmpty() {
    return this.items.length === 0;
  }

  label() {
    return "Cart of " + this.items.length + ": " + this.total;
  }
}
