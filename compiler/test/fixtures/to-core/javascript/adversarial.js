// check concat: [["a", 1], ["total: ", 2.5]]
// check half: [[7], [-7], [0.5]]
// check orNothing: [[null], [3]]
// check strictText: [["5"], [5]]
// check pick: [[["x", "y", "z"], 1], [["x"], 3], [["x"], -1]]
// check average: [[[0.1, 0.2]], [[1, 2, 3, 4]]]
// check validEmail: [["ada@example.com"], ["ada"], ["@x"]]
// check bump: [[{"count": 1}], [{"count": 41}]]
function concat(label, n) {
  return label + n;
}

function half(n) {
  return n / 2;
}

function orNothing(x) {
  if (x == null) {
    return "nothing";
  }
  return "something";
}

function strictText(x) {
  return x === "5";
}

function pick(items, i) {
  return items[i];
}

function average(values) {
  let total = 0;
  for (const v of values) {
    total += v;
  }
  return total / values.length;
}

function validEmail(text) {
  if (!text.includes("@")) {
    return false;
  }
  if (text.startsWith("@")) {
    return false;
  }
  return true;
}

function bump(counter) {
  counter.count = counter.count + 1;
  return counter.count;
}
