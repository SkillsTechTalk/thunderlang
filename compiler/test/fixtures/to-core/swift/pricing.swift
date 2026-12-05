// check subtotal: [[[199, 250, 1000]], [[]]]
// check discount: [[15000, true], [15000, false], [9999, true]]
// check shipping: [[0], [4999], [5000]]
// check grade: [[95], [72], [40]]
// check report: [[3, 1500]]
// check perPerson: [[1000, 3], [-1000, 3], [10, 0]]
// check bucket: [[7], [-7]]
// check label: [["Ada", 2]]
// check validUsername: [["ada"], [""], ["ab"]]
// check big: [[5000000000, 5000000000], [3, 4]]
// check countAbove: [[[1, 5, 9, 12], 4], [[], 0]]
// check average: [[[1.5, 2.5, 3.0]]]
let freeShipping = 5000

func subtotal(_ prices: [Int]) -> Int {
    var total = 0
    for p in prices {
        total += p
    }
    return total
}

func discount(amount: Int, member: Bool) -> Int {
    if member && amount >= 10000 {
        return amount / 10
    }
    return 0
}

func shipping(_ amount: Int) -> Int {
    if amount == 0 {
        return 0
    }
    if amount >= freeShipping {
        return 0
    }
    return 499
}

func grade(score: Int) -> String {
    if score >= 90 {
        return "A"
    } else if score >= 70 {
        return "B"
    }
    return "C"
}

func report(items: Int, total: Int) {
    print("items: \(items)")
    print("total:", total)
}

func perPerson(total: Int, people: Int) -> Int {
    if people == 0 {
        fatalError("no people")
    }
    return total / people
}

func bucket(_ n: Int) -> Int {
    return n % 3
}

func label(name: String, count: Int) -> String {
    return name + " x\(count)"
}

func validUsername(_ name: String) -> Bool {
    if name.isEmpty {
        return false
    }
    return name.count >= 3
}

func big(_ a: Int, _ b: Int) -> Int {
    return a * b
}

func countAbove(_ values: [Int], limit: Int) -> Int {
    var count = 0
    for i in 0..<values.count {
        if values[i] > limit {
            count += 1
        }
    }
    return count
}

func average(_ values: [Double]) -> Double {
    var sum = 0.0
    for v in values {
        sum += v
    }
    return sum / Double(values.count)
}
