// check subtotal: [[[{"price": 19.99, "qty": 2}, {"price": 5, "qty": 1}]], [[]]]
// check discount: [[150, true], [150, false], [99, true]]
// check shipping: [[0], [49.99], [50], [120]]
// check label: [["Ada", 3], ["Grace", 1]]
// check countPaid: [[[{"paid": true}, {"paid": false}, {"paid": true}]], [[]]]
// check firstName: [[["Ada", "Grace"]], [[]]]
// check checkout: [[[{"price": 10, "qty": 2}], true], [[{"price": 100, "qty": 1}], false]]
const FREE_SHIPPING = 50;

function subtotal(lines) {
  let total = 0;
  for (const line of lines) {
    total += line.price * line.qty;
  }
  return total;
}

function discount(amount, member) {
  if (member === true && amount >= 100) {
    return amount * 0.1;
  }
  return 0;
}

function shipping(amount) {
  if (amount === 0) {
    return 0;
  }
  if (amount >= FREE_SHIPPING) {
    return 0;
  }
  return 4.99;
}

function label(name, count) {
  return name + " bought " + count + " items";
}

function countPaid(orders) {
  let paid = 0;
  for (const order of orders) {
    if (order.paid === true) {
      paid++;
    }
  }
  return paid;
}

function firstName(names) {
  if (names.length === 0) {
    throw new Error("no names");
  }
  return names[0];
}

function checkout(lines, member) {
  const sub = subtotal(lines);
  const off = discount(sub, member);
  const total = sub - off + shipping(sub - off);
  console.log("total", total);
  return total;
}
