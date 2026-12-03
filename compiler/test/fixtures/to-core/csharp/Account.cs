// check Account.CanWithdraw: [[{"balance": 100, "owner": "Ada"}, 30], [{"balance": 100, "owner": "Ada"}, 300]]
// check Account.Withdraw: [[{"balance": 100, "owner": "Ada"}, 30], [{"balance": 100, "owner": "Ada"}, 300]]
// check Account.Deposit: [[{"balance": 2000000000, "owner": "Ada"}, 2000000000], [{"balance": 5, "owner": "Ada"}, 7]]
// check Account.Describe: [[{"balance": 70, "owner": "Ada"}]]
using System;

public sealed class Account
{
    private int balance;
    private readonly string owner;

    public Account(string owner, int balance)
    {
        this.owner = owner;
        this.balance = balance;
    }

    public bool CanWithdraw(int amount)
    {
        return amount > 0 && amount <= balance;
    }

    public int Withdraw(int amount)
    {
        if (!CanWithdraw(amount))
        {
            throw new ArgumentException("insufficient funds");
        }
        balance -= amount;
        return balance;
    }

    public void Deposit(int amount)
    {
        this.balance = this.balance + amount;
    }

    public string Describe() => owner + ": " + balance;
}
