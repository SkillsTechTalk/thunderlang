// Slices made in the function and grown with append.
// check Evens: [[[1, 2, 3, 4]], [[]], [[-2, -3]]]
// check Squares: [[3], [0]]
// check Pair: [[5, 6]]
// check Words: [["a", "b"]]
package slices

func Evens(xs []int) []int {
	out := []int{}
	for _, x := range xs {
		if x%2 == 0 {
			out = append(out, x)
		}
	}
	return out
}

func Squares(n int) []int {
	var out []int
	for i := 0; i < n; i++ {
		out = append(out, i*i)
	}
	return out
}

func Pair(a int, b int) []int {
	out := make([]int, 0, 2)
	out = append(out, a, b)
	return out
}

func Words(a string, b string) int {
	var words []string
	words = append(words, a)
	words = append(words, b)
	return len(words)
}

// Refused: xs is the caller's slice.
func AddTo(xs []int, v int) []int {
	xs = append(xs, v)
	return xs
}

// Refused: another name holds the same slice.
func Shared() []int {
	out := []int{1}
	keep := out
	out = append(out, 2)
	return keep
}

// Refused: a nil slice is not Core's empty list.
func IsNil() bool {
	var out []int
	return out == nil
}
