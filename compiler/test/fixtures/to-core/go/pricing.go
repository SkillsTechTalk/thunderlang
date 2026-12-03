// check Subtotal: [[[199, 250, 1000]], [[]]]
// check Discount: [[15000, true], [15000, false], [9999, true]]
// check Shipping: [[0], [4999], [5000]]
// check PerPerson: [[1000, 3], [-1000, 3], [10, 0]]
// check Report: [[3, 1500]]
// check Grade: [[95], [72], [40]]
// check CountAbove: [[[1, 5, 9, 12], 4], [[], 0]]
package pricing

import "fmt"

const FreeShipping = 5000

func Subtotal(prices []int) int {
	total := 0
	for _, p := range prices {
		total += p
	}
	return total
}

func Discount(amount int, member bool) int {
	if member && amount >= 10000 {
		return amount / 10
	}
	return 0
}

func Shipping(amount int) int {
	if amount == 0 {
		return 0
	}
	if amount >= FreeShipping {
		return 0
	}
	return 499
}

func PerPerson(total int, people int) int {
	if people == 0 {
		panic("no people")
	}
	return total / people
}

func Report(items int, total int) {
	fmt.Println("items:", items)
	fmt.Println("total:", total)
}

func Grade(score int) string {
	if score >= 90 {
		return "A"
	} else if score >= 70 {
		return "B"
	}
	return "C"
}

func CountAbove(values []int, limit int) int {
	count := 0
	for i := 0; i < len(values); i++ {
		if values[i] > limit {
			count++
		}
	}
	return count
}
