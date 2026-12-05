// check sumTo: [[0], [1], [10]]
// check evens: [[[1, 2, 3, 4, 6]], [[]]]
// check fizz: [[3], [5], [15], [7]]
// check remainder: [[7, 3], [-7, 3]]
// check maxOf: [[[3, 9, 2]], [[-4, -2]]]
// check looseEqual: [[1, "1"]]
// check positionOf: [[["a", "b", "c"], "c"], [["a"], "z"]]
function sumTo(n) {
  let total = 0;
  for (let i = 1; i <= n; i++) {
    total += i;
  }
  return total;
}

function evens(xs) {
  const out = [];
  for (const x of xs) {
    if (x % 2 === 0) {
      out.push(x);
    }
  }
  return out;
}

function fizz(n) {
  if (n % 15 === 0) {
    return "FizzBuzz";
  } else if (n % 3 === 0) {
    return "Fizz";
  } else if (n % 5 === 0) {
    return "Buzz";
  }
  return String(n);
}

function remainder(a, b) {
  return a % b;
}

function maxOf(xs) {
  let best = xs[0];
  for (const x of xs) {
    best = Math.max(best, x);
  }
  return best;
}

function looseEqual(a, b) {
  return a == b;
}

function positionOf(items, wanted) {
  for (let i = 0; i < items.length; i++) {
    if (items[i] === wanted) {
      return i;
    }
  }
  return -1;
}
