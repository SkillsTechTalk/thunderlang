// check divide: [[-7, 2], [7, -2], [7, 2]]
// check remainder: [[-7, 3], [7, -3]]
// check same: [["e\u0301", "\u00e9"], ["a", "a"]]
// check letters: [["e\u0301"], ["abc"]]
// check showDouble: [[{"$float": 3}]]
// check at: [[[10, 20, 30], 1], [[10, 20], 5]]
// check shout: [["straße"]]
// check smallest: [[3, 9], [-1, -5]]
// check flag: [[true]]
// check fresh: [[7]]
func divide(_ a: Int, _ b: Int) -> Int {
    return a / b
}

func remainder(_ a: Int, _ b: Int) -> Int {
    return a % b
}

func same(_ a: String, _ b: String) -> Bool {
    return a == b
}

func letters(_ s: String) -> Int {
    return s.count
}

func showDouble(_ x: Double) {
    print(x)
}

func at(_ xs: [Int], _ i: Int) -> Int {
    return xs[i]
}

func shout(_ s: String) -> String {
    return s.uppercased()
}

func smallest(_ a: Int, _ b: Int) -> Int {
    return min(a, b)
}

func flag(_ b: Bool) {
    print(b)
}

// A list made here and changed here: the same in Swift and Core.
func fresh(_ n: Int) -> Int {
    var ys = [0, 0]
    ys[1] = n
    return ys[1]
}

// Refused: ys is a copy of xs in Swift (arrays are values), and in Core both names would hold one list.
func copied(_ xs: [Int]) -> Int {
    var ys = xs
    ys[0] = 9
    return xs[0]
}
