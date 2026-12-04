def shipping(weight, express):
    cost = 5 + weight * 2
    if express:
        cost = cost * 2
    return cost
