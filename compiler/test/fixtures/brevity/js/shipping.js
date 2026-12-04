function shipping(weight, express) {
  let cost = 5 + weight * 2;
  if (express) cost *= 2;
  return cost;
}
