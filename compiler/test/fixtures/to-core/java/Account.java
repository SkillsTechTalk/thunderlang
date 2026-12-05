// check Account.canWithdraw: [[{"balance": 100, "owner": "Ada"}, 30], [{"balance": 100, "owner": "Ada"}, 300], [{"balance": 100, "owner": "Ada"}, -1]]
// check Account.withdraw: [[{"balance": 100, "owner": "Ada"}, 30], [{"balance": 100, "owner": "Ada"}, 300]]
// check Account.deposit: [[{"balance": 2000000000, "owner": "Ada"}, 2000000000], [{"balance": 5, "owner": "Ada"}, 7]]
// check Account.describe: [[{"balance": 70, "owner": "Ada"}]]
// check Account.share: [[{"balance": 100, "owner": "Ada"}, 3], [{"balance": -100, "owner": "Ada"}, 3]]
public final class Account {
    private int balance;
    private final String owner;

    public Account(String owner, int balance) {
        this.owner = owner;
        this.balance = balance;
    }

    public boolean canWithdraw(int amount) {
        return amount > 0 && amount <= balance;
    }

    public int withdraw(int amount) {
        if (!canWithdraw(amount)) {
            throw new IllegalArgumentException("insufficient funds");
        }
        this.balance -= amount;
        return balance;
    }

    public void deposit(int amount) {
        balance = balance + amount;
    }

    public String describe() {
        return owner + ": " + balance;
    }

    public int share(int people) {
        return balance / people;
    }
}
