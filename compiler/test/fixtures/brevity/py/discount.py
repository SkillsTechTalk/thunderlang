def discount(price, is_member):
    if is_member:
        return price * 0.8
    return price
