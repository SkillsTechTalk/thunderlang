// check ValidUsername: [["ada"], [""], ["ab"], ["averyveryverylongname"]]
// check AgeGroup: [[3], [13], [19], [20], [65]]
// check SameCode: [["A1", "A1"], ["A1", "a1"]]
// check Halve: [[7], [-7]]
// check Remainder: [[7, 3], [-7, 3]]
// check Sum3: [[[1, 2, 3]], [[1]]]
// check Upper: [["ada"]]
package validation

import "strings"

func ValidUsername(name string) bool {
	if len(name) == 0 {
		return false
	}
	return len(name) >= 3 && len(name) <= 16
}

func AgeGroup(age int) string {
	if age < 13 {
		return "child"
	} else if age < 20 {
		return "teen"
	} else if age < 65 {
		return "adult"
	}
	return "senior"
}

func SameCode(a string, b string) bool {
	return a == b
}

func Halve(n int) int {
	return n / 2
}

func Remainder(a int, b int) int {
	return a % b
}

func Sum3(xs []int) int {
	return xs[0] + xs[1] + xs[2]
}

func Upper(s string) string {
	return strings.ToUpper(s)
}
