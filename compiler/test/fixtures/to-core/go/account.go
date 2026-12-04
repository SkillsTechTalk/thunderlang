// check Account.Withdraw: [[{"Balance": 100, "Owner": "Ada"}, 30], [{"Balance": 100, "Owner": "Ada"}, 300]]
// check Account.Describe: [[{"Balance": 70, "Owner": "Ada"}]]
// check Account.Rich: [[{"Balance": 5000, "Owner": "Ada"}], [{"Balance": 5, "Owner": "Ada"}]]
package main

type Account struct {
	Balance int
	Owner   string
}

func (a *Account) Withdraw(amount int) int {
	if amount > a.Balance {
		panic("insufficient funds")
	}
	a.Balance -= amount
	return a.Balance
}

func (a Account) Describe() string {
	return a.Owner + " has money"
}

func (a Account) Rich() bool {
	return a.Balance > 1000
}

func (a Account) Spend(n int) {
	a.Balance -= n
}
