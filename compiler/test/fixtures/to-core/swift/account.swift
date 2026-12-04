// Methods of a struct: a mutating method changes the caller's value, as a Core record's change does.
// check Account.rich: [[{"balance": 5000, "owner": "Ada"}], [{"balance": 5, "owner": "Ada"}]]
// check Account.deposit: [[{"balance": 100, "owner": "Ada"}, 30], [{"balance": -5, "owner": "Ada"}, 0]]
// check Account.label: [[{"balance": 7, "owner": "Ada"}]]
// check Account.reset: [[{"balance": 7, "owner": "Ada"}]]
struct Account {
    var balance: Int
    let owner: String

    func rich() -> Bool {
        return balance > 1000
    }

    mutating func deposit(_ amount: Int) -> Int {
        balance += amount
        return self.balance
    }

    func label() -> String {
        return "\(owner): \(balance)"
    }

    mutating func reset() {
        balance = 0
    }

    // Refused: the copy keeps the old balance in Swift; in Core it would be the same record.
    mutating func keepOld() -> Int {
        let old = self
        balance = 0
        return old.balance
    }
}

// Refused: an enum's methods.
enum Light {
    case red, green

    func next() -> Light {
        return self
    }
}
