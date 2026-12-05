// check Account.rich: [[{"balance": 5000, "owner": "Ada"}], [{"balance": 5, "owner": "Ada"}]]
// check Account.withdraw: [[{"balance": 100, "owner": "Ada"}, 30], [{"balance": -5, "owner": "Ada"}, -1]]
pub struct Account {
    pub balance: i64,
    pub owner: String,
}

impl Account {
    pub fn withdraw(&mut self, amount: i64) -> i64 {
        self.balance -= amount;
        self.balance
    }

    pub fn rich(&self) -> bool {
        self.balance > 1000
    }

    pub fn forget(&self) {
        let _ = 1;
    }
}
