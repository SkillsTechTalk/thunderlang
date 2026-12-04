// Lists with a small function: filter, map, some, every, find, and the count of what is kept.
// check expensive: [[[{"name": "pen", "price": 3}, {"name": "lamp", "price": 40}], 10], [[], 10], [[{"name": "a", "price": -5}], -10]]
// check names: [[[{"name": "pen", "price": 3}, {"name": "lamp", "price": 40}]], [[]]]
// check anyFree: [[[{"name": "pen", "price": 0}]], [[{"name": "pen", "price": 3}]], [[]]]
// check allPaid: [[[{"name": "pen", "price": 3}, {"name": "x", "price": 0}]], [[{"name": "pen", "price": 3}]], [[]]]
// check howManyOver: [[[{"name": "pen", "price": 3}, {"name": "lamp", "price": 40}, {"name": "desk", "price": 90}], 30], [[], 1]]
// check firstNamed: [[[{"name": "pen", "price": 3}, {"name": "lamp", "price": 40}], "lamp"], [[{"name": "pen", "price": 3}], "desk"], [[], "pen"]]
// check cheapNames: [[[{"name": "pen", "price": 3}, {"name": "lamp", "price": 40}], 5]]
// check clash: [[[{"name": "pen", "price": 3}, {"name": "lamp", "price": 40}], 10]]
// check bySlug: [[[{"slug": "a", "n": 1}, {"slug": "b", "n": 2}], "b"], [[], "a"]]
// check total: [[[{"name": "pen", "price": 3}, {"name": "lamp", "price": 40}]], [[]], [[{"name": "a", "price": 0.1}, {"name": "b", "price": 0.2}]]]
// check inStock: [[[{"name": "pen", "qty": 0}, {"name": "cup", "qty": 2}]]]
export function expensive(items, limit) {
  return items.filter((item) => item.price > limit);
}

export function names(items) {
  return items.map((x) => x.name);
}

export function anyFree(items) {
  return items.some((x) => x.price === 0);
}

export function allPaid(items) {
  return items.every((x) => x.price > 0);
}

export function howManyOver(items, limit) {
  const over = items.filter((x) => x.price > limit);
  return over.length;
}

export function firstNamed(items, wanted) {
  const found = items.find((x) => x.name === wanted);
  return found.price;
}

export function cheapNames(items, most) {
  return items.filter((x) => x.price <= most).map((x) => x.name);
}

export function inStock(items) {
  return items.filter((x) => x.qty).map((x) => x.name);
}

// The input price has the name of the field read inside where: it is called "wanted price" in Core.
export function clash(items, price) {
  return items.filter((x) => x.price > price);
}

// Refused: the item itself, where Core does not know what the items are.
export function positives(xs) {
  return xs.filter((x) => x > 0);
}

// Refused: a small function that works something out from the item.
export function doubled(xs) {
  return xs.map((x) => x.price * 2);
}

// Refused: a small function written with { }.
export function blocky(items) {
  return items.filter((x) => { return x.price > 1; });
}

export function bySlug(entries, slug) {
  const found = entries.find((e) => e.slug === slug);
  return found.n;
}

export function total(items) {
  return items.reduce((sum, x) => sum + x.price, 0);
}

// Refused: the running total is used inside the small function in another way.
export function weird(items) {
  return items.reduce((sum, x) => sum + sum * x.price, 0);
}

// Refused: a name from elsewhere (not a value of this file) would be read as each item's field inside where.
export function overOutside(items) {
  return items.filter((x) => x.price > outsideLimit);
}
