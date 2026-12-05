function discount(price, isMember) {
  return isMember ? price * 0.8 : price;
}
