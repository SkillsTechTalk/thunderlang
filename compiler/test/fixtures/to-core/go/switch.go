// check Label: [[1], [2], [3], [7], [-1]]
// check Kind: [[-5], [0], [9]]
// check Tier: [["gold"], ["silver"], ["x"]]
// check Fee: [[1, 1000], [2, 1000], [3, 1000]]
package main

func Label(n int) string {
	switch n {
	case 1:
		return "one"
	case 2, 3:
		return "few"
	default:
		return "many"
	}
}

func Kind(x int) string {
	switch {
	case x < 0:
		return "neg"
	case x == 0:
		return "zero"
	}
	return "pos"
}

func Tier(name string) int {
	switch name {
	case "gold":
		return 3
	case "silver":
		return 2
	}
	return 0
}

func Fee(kind int, amount int) int {
	fee := 0
	switch kind {
	case 1:
		fee = amount / 100
	case 2:
		fee = 50
	}
	return fee
}
