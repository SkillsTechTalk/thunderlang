// thunder_runtime.go: written by the Thunder compiler next to compiled Go. Standard library only.
//
// The values and rules here are the Thunder engine's own (compiler/src/core/engine-values.mjs), ported to Go, so
// compiled Go, the Thunder engine, compiled TypeScript, and compiled Python say the same thing for the same program.
// The compiler's conformance tests run every Core test program on all four and require the same output.
//
// Values:
//
//	whole number -> *big.Int      decimal number -> *Dec (exact, like Python's Decimal)
//	money -> *Money               text -> string      yes/no -> bool      nothing -> nil
//	list -> *List (a pair from a map is a *Tuple)     map -> *Dict        set -> *Dict (IsSet)
//	record -> *Record             date -> *Date
package thunder

import (
	"bufio"
	"fmt"
	"io"
	"math"
	"math/big"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// V is any Thunder value.
type V = interface{}

// ── Errors ─────────────────────────────────────────────────────────────────────────────────────────────────────

// Place is one frame of where an error happened: the Thunder file and line.
type Place struct {
	File string
	Line int
}

// Err is a Thunder error (Thunder: true, code TC5xx) or an error Python itself raises (PyType, Python's message).
type Err struct {
	Thunder bool
	Code    string
	PyType  string
	Message string
	Args    []V
	Where   []Place
	HasArgs bool
}

func (e *Err) Error() string { return e.Message }

func thunderErr(code, msg, pyType string) *Err {
	return &Err{Thunder: true, Code: code, PyType: pyType, Message: msg}
}

// Stop is "Stop with": TC507.
func Stop(m V) *Err                   { return thunderErr("TC507", m.(string), "Stop") }
func RuleBroken(m string) *Err        { return thunderErr("TC504", m, "RuleBroken") }
func ExpectationFailed(m string) *Err { return thunderErr("TC505", m, "ExpectationFailed") }
func KindMismatch(m string) *Err      { return thunderErr("TC506", m, "TypeError") }
func ConversionFailed(m string) *Err  { return thunderErr("TC509", m, "ValueError") }
func MissingValue(m string) *Err      { return thunderErr("TC503", m, "LookupError") }
func DividedByZero(m string) *Err     { return thunderErr("TC501", m, "ZeroDivisionError") }

// PyErr is an error Python raises, with Python's message.
func PyErr(pyType, m string) *Err { return &Err{PyType: pyType, Message: m} }
func TypeErr(m string) *Err       { return PyErr("TypeError", m) }

// Explain is explain(error) in thunder_runtime.py: the error as a sentence.
func Explain(e *Err) string {
	if e.Thunder {
		return e.Message
	}
	t := e.PyType
	switch {
	case t == "ZeroDivisionError" || t == "DivisionByZero":
		return "You divided by zero."
	case t == "InvalidOperation":
		return "This calculation has no answer (for example, zero divided by zero)."
	case t == "KeyError":
		var a V
		if len(e.Args) > 0 {
			a = e.Args[0]
		}
		return "There is no entry for " + Show(a) + "."
	case (t == "TypeError" || t == "AttributeError") && strings.Contains(e.Message, "NoneType"):
		return "A value was nothing where a value was needed."
	case t == "TypeError":
		return "Values of different kinds were mixed (" + e.Message + ")."
	case t == "RecursionError":
		return "A function called itself too deeply (more than 997 calls inside each other), so it was stopped. Check that it has a step that answers without calling itself and that each call comes closer to it, or use a loop (Repeat, For each) for a long count."
	}
	return t + ": " + e.Message
}

// callerChain: "line 3, 998 times over, then line 5"; a run of three or more of one line is said once.
func callerChain(lines []string) string {
	parts := []string{}
	for i := 0; i < len(lines); {
		j := i
		for j < len(lines) && lines[j] == lines[i] {
			j++
		}
		if j-i >= 3 {
			parts = append(parts, "line "+lines[i]+", "+strconv.Itoa(j-i)+" times over")
		} else {
			for k := i; k < j; k++ {
				parts = append(parts, "line "+lines[k])
			}
		}
		i = j
	}
	return strings.Join(parts, ", then ")
}

func codeOf(e *Err) string {
	if e.Thunder {
		return e.Code
	}
	t := e.PyType
	switch {
	case t == "ZeroDivisionError" || t == "DivisionByZero":
		return "TC501"
	case (t == "TypeError" || t == "AttributeError") && strings.Contains(e.Message, "NoneType"):
		return "TC502"
	case t == "KeyError":
		return "TC503"
	case t == "TypeError":
		return "TC506"
	case t == "RecursionError":
		return "TC512"
	}
	return "TC508"
}

// AsPyErr gives back a Thunder or Python error; anything else (a bug) goes on as it was.
func AsPyErr(r V) *Err {
	if e, ok := r.(*Err); ok {
		return e
	}
	panic(r)
}

// ── Exact decimals: Python's Decimal with its default context (28 digits, half-even when a result is too long) ──

const prec = 28

var (
	bigZero = big.NewInt(0)
	bigOne  = big.NewInt(1)
	bigTwo  = big.NewInt(2)
	bigFive = big.NewInt(5)
	bigTen  = big.NewInt(10)
)

func pow10(n int) *big.Int {
	if n <= 0 {
		return big.NewInt(1)
	}
	return new(big.Int).Exp(bigTen, big.NewInt(int64(n)), nil)
}
func ndigits(c *big.Int) int {
	if c.Sign() == 0 {
		return 1
	}
	return len(c.String())
}

// Dec is an exact decimal: sign (0 or 1), coefficient >= 0, exponent.
type Dec struct {
	S int
	C *big.Int
	E int
}

// Larger than every number, and smaller: "infinity" and "-infinity". There is one of each, known by its address.
var (
	posInf = &Dec{0, bigOne, 0}
	negInf = &Dec{1, bigOne, 0}
)

func (d *Dec) inf() bool { return d == posInf || d == negInf }

// infinite is infinity with a sign (0 or 1).
func infinite(s int) *Dec {
	if s == 1 {
		return negInf
	}
	return posInf
}

// Infinity is "infinity".
func Infinity() V { return posInf }

func decInt(n *big.Int) *Dec {
	if n.Sign() < 0 {
		return &Dec{1, new(big.Int).Neg(n), 0}
	}
	return &Dec{0, new(big.Int).Set(n), 0}
}

func decOf(x V) *Dec {
	switch v := x.(type) {
	case *Dec:
		return v
	case *big.Int:
		return decInt(v)
	case bool:
		if v {
			return decInt(bigOne)
		}
		return decInt(bigZero)
	}
	return nil
}

// ParseDec is Decimal("text"): exact; nil when the text is not a number.
func ParseDec(text string) *Dec {
	s := strings.ReplaceAll(strings.TrimSpace(text), "_", "")
	sign := 0
	if strings.HasPrefix(s, "+") || strings.HasPrefix(s, "-") {
		if s[0] == '-' {
			sign = 1
		}
		s = s[1:]
	}
	exp := 0
	if k := strings.IndexAny(s, "eE"); k >= 0 {
		ev, err := strconv.Atoi(s[k+1:])
		if err != nil || s[k+1:] == "" {
			return nil
		}
		exp = ev
		s = s[:k]
	}
	ip, fp := s, ""
	if k := strings.IndexByte(s, '.'); k >= 0 {
		ip, fp = s[:k], s[k+1:]
	}
	if ip == "" && fp == "" {
		return nil
	}
	for _, ch := range ip + fp {
		if ch < '0' || ch > '9' {
			return nil
		}
	}
	digits := ip + fp
	if digits == "" {
		digits = "0"
	}
	c, _ := new(big.Int).SetString(digits, 10)
	return &Dec{sign, c, exp - len(fp)}
}

func (d *Dec) isZero() bool { return d.C.Sign() == 0 }

// fits is whether a number's size in digits is at most most.
func (d *Dec) fits(most int) bool {
	abs := func(n int) bool { return n <= most && n >= -most }
	return abs(d.E) && abs(d.E+ndigits(d.C)-1)
}

func (d *Dec) fix() *Dec {
	if d.inf() {
		return d
	}
	n := ndigits(d.C) - prec
	if n <= 0 {
		return d
	}
	p := pow10(n)
	q, r := new(big.Int).QuoRem(d.C, p, new(big.Int))
	half := new(big.Int).Mul(bigFive, pow10(n-1))
	c := r.Cmp(half)
	if c > 0 || (c == 0 && q.Bit(0) == 1) {
		q.Add(q, bigOne)
	}
	e := d.E + n
	if ndigits(q) > prec {
		q.Quo(q, bigTen)
		e++
	}
	return &Dec{d.S, q, e}
}

func (d *Dec) signed() *big.Int {
	if d.S == 1 {
		return new(big.Int).Neg(d.C)
	}
	return new(big.Int).Set(d.C)
}

func minInt64(a, b int64) int64 {
	if a < b {
		return a
	}
	return b
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func decAdd(a, b *Dec) *Dec {
	if a.inf() || b.inf() {
		if a.inf() && b.inf() && a.S != b.S {
			panic(PyErr("InvalidOperation", "infinity minus infinity has no answer"))
		}
		if a.inf() {
			return a
		}
		return b
	}
	e := minInt(a.E, b.E)
	x := new(big.Int).Mul(a.signed(), pow10(a.E-e))
	y := new(big.Int).Mul(b.signed(), pow10(b.E-e))
	sum := new(big.Int).Add(x, y)
	var s int
	if sum.Sign() == 0 {
		if a.S == 1 && b.S == 1 && a.C.Sign() == 0 && b.C.Sign() == 0 {
			s = 1
		} else if a.C.Sign() == 0 && b.C.Sign() == 0 {
			s = minInt(a.S, b.S)
		} else {
			s = 0
		}
	} else if sum.Sign() < 0 {
		s = 1
	}
	return (&Dec{s, new(big.Int).Abs(sum), e}).fix()
}
func (d *Dec) negated() *Dec {
	if d.inf() {
		return infinite(1 - d.S)
	}
	return &Dec{1 - d.S, d.C, d.E}
}
func decSub(a, b *Dec) *Dec { return decAdd(a, b.negated()) }
func decMul(a, b *Dec) *Dec {
	if a.inf() || b.inf() {
		if a.isZero() || b.isZero() {
			panic(PyErr("InvalidOperation", "zero times infinity has no answer"))
		}
		return infinite(a.S ^ b.S)
	}
	return (&Dec{a.S ^ b.S, new(big.Int).Mul(a.C, b.C), a.E + b.E}).fix()
}

func decDiv(a, b *Dec) *Dec {
	s := a.S ^ b.S
	if a.inf() {
		if b.inf() {
			panic(PyErr("InvalidOperation", "infinity divided by infinity has no answer"))
		}
		return infinite(s)
	}
	if b.inf() {
		return &Dec{s, big.NewInt(0), 0}
	}
	if a.C.Sign() == 0 {
		return (&Dec{s, big.NewInt(0), a.E - b.E}).fix()
	}
	shift := ndigits(b.C) - ndigits(a.C) + prec + 1
	exp := a.E - b.E - shift
	var coeff, rem *big.Int
	if shift >= 0 {
		n := new(big.Int).Mul(a.C, pow10(shift))
		coeff, rem = new(big.Int).QuoRem(n, b.C, new(big.Int))
	} else {
		dd := new(big.Int).Mul(b.C, pow10(-shift))
		coeff, rem = new(big.Int).QuoRem(a.C, dd, new(big.Int))
	}
	if rem.Sign() != 0 {
		if new(big.Int).Rem(coeff, bigFive).Sign() == 0 {
			coeff.Add(coeff, bigOne)
		}
	} else {
		ideal := a.E - b.E
		for exp < ideal && new(big.Int).Rem(coeff, bigTen).Sign() == 0 {
			coeff.Quo(coeff, bigTen)
			exp++
		}
	}
	return (&Dec{s, coeff, exp}).fix()
}

func decRem(a, b *Dec) *Dec {
	if a.inf() {
		panic(PyErr("InvalidOperation", "infinity has no remainder"))
	}
	if b.inf() {
		return a
	}
	e := minInt(a.E, b.E)
	x := new(big.Int).Mul(a.C, pow10(a.E-e))
	y := new(big.Int).Mul(b.C, pow10(b.E-e))
	return (&Dec{a.S, new(big.Int).Rem(x, y), e}).fix()
}

func (d *Dec) neg() *Dec {
	if d.C.Sign() == 0 {
		return (&Dec{0, big.NewInt(0), d.E}).fix()
	}
	return d.negated().fix()
}
func (d *Dec) abs() *Dec {
	if d.inf() {
		return posInf
	}
	return (&Dec{0, d.C, d.E}).fix()
}

func decCmp(a, b *Dec) int {
	if a.inf() || b.inf() {
		of := func(x *Dec) int {
			if !x.inf() {
				return 0
			}
			return 1 - 2*x.S
		}
		return sign(of(a) - of(b))
	}
	e := minInt(a.E, b.E)
	x := new(big.Int).Mul(a.signed(), pow10(a.E-e))
	y := new(big.Int).Mul(b.signed(), pow10(b.E-e))
	return x.Cmp(y)
}

func (d *Dec) quantizeHalfUp(e int) *Dec {
	if d.inf() {
		panic(KindMismatch("Infinity can't be rounded."))
	}
	if e <= d.E {
		return &Dec{d.S, new(big.Int).Mul(d.C, pow10(d.E-e)), e}
	}
	p := pow10(e - d.E)
	q, r := new(big.Int).QuoRem(d.C, p, new(big.Int))
	if new(big.Int).Mul(r, bigTwo).Cmp(p) >= 0 {
		q.Add(q, bigOne)
	}
	return &Dec{d.S, q, e}
}

func (d *Dec) isIntegral() bool {
	if d.inf() {
		return false
	}
	if d.E >= 0 {
		return true
	}
	return new(big.Int).Rem(d.C, pow10(-d.E)).Sign() == 0
}

func (d *Dec) toBigInt() *big.Int {
	var v *big.Int
	if d.E >= 0 {
		v = new(big.Int).Mul(d.C, pow10(d.E))
	} else {
		v = new(big.Int).Quo(d.C, pow10(-d.E))
	}
	if d.S == 1 {
		v.Neg(v)
	}
	return v
}

// String is str(Decimal): Python's to-scientific-string.
func (d *Dec) String() string {
	if d == posInf {
		return "infinity"
	}
	if d == negInf {
		return "-infinity"
	}
	digits := d.C.String()
	left := d.E + len(digits)
	dot := 1
	if d.E <= 0 && left > -6 {
		dot = left
	}
	var ip, fp string
	switch {
	case dot <= 0:
		ip, fp = "0", "."+strings.Repeat("0", -dot)+digits
	case dot >= len(digits):
		ip, fp = digits+strings.Repeat("0", dot-len(digits)), ""
	default:
		ip, fp = digits[:dot], "."+digits[dot:]
	}
	ex := ""
	if left != dot {
		x := left - dot
		if x >= 0 {
			ex = "E+" + strconv.Itoa(x)
		} else {
			ex = "E" + strconv.Itoa(x)
		}
	}
	sign := ""
	if d.S == 1 {
		sign = "-"
	}
	return sign + ip + fp + ex
}

func groupThousands(ip string) string {
	if len(ip) <= 3 {
		return ip
	}
	var b strings.Builder
	first := len(ip) % 3
	if first > 0 {
		b.WriteString(ip[:first])
	}
	for i := first; i < len(ip); i += 3 {
		if b.Len() > 0 {
			b.WriteByte(',')
		}
		b.WriteString(ip[i : i+3])
	}
	return b.String()
}

// toFixed is format(d, "f") (places < 0: as it is) or format(d, ",.Nf").
func (d *Dec) toFixed(places int, group bool) string {
	if d.inf() {
		return d.String()
	}
	x := d
	if places >= 0 {
		x = d.roundHalfEven(-places)
	}
	digits := x.C.String()
	dot := x.E + len(digits)
	if x.isZero() && x.E > 0 { // 0E+1 is 0
		dot = len(digits)
	}
	var ip, fp string
	switch {
	case dot < 0:
		ip, fp = "0", strings.Repeat("0", -dot)+digits
	case dot > len(digits):
		ip, fp = digits+strings.Repeat("0", dot-len(digits)), ""
	default:
		ip, fp = digits[:dot], digits[dot:]
		if ip == "" {
			ip = "0"
		}
	}
	if group {
		ip = groupThousands(ip)
	}
	sign := ""
	if x.S == 1 {
		sign = "-"
	}
	if fp != "" {
		return sign + ip + "." + fp
	}
	return sign + ip
}

func (d *Dec) roundHalfEven(e int) *Dec {
	if e <= d.E {
		return &Dec{d.S, new(big.Int).Mul(d.C, pow10(d.E-e)), e}
	}
	p := pow10(e - d.E)
	q, r := new(big.Int).QuoRem(d.C, p, new(big.Int))
	r2 := new(big.Int).Mul(r, bigTwo)
	c := r2.Cmp(p)
	if c > 0 || (c == 0 && q.Bit(0) == 1) {
		q.Add(q, bigOne)
	}
	return &Dec{d.S, q, e}
}

// key: equal for equal numbers (1 and 1.0 and 1.00 are the same map key, as in Python).
func (d *Dec) key() string {
	if d == posInf {
		return "inf"
	}
	if d == negInf {
		return "-inf"
	}
	if d.C.Sign() == 0 {
		return "0"
	}
	c, e := new(big.Int).Set(d.C), d.E
	for new(big.Int).Rem(c, bigTen).Sign() == 0 {
		c.Quo(c, bigTen)
		e++
	}
	sign := ""
	if d.S == 1 {
		sign = "-"
	}
	return sign + c.String() + "e" + strconv.Itoa(e)
}

// ── Money ──────────────────────────────────────────────────────────────────────────────────────────────────────

// Money is an exact amount of money.
type Money struct{ Amount *Dec }

func moneyOf(x V) *Money {
	if m, ok := x.(*Money); ok {
		return m
	}
	if s, ok := x.(string); ok {
		d := ParseDec(strings.TrimSpace(strings.ReplaceAll(strings.ReplaceAll(s, ",", ""), "$", "")))
		if d == nil {
			panic(PyErr("InvalidOperation", "[<class 'decimal.ConversionSyntax'>]"))
		}
		return &Money{d}
	}
	return &Money{toDec(x)}
}

func (m *Money) String() string {
	a := m.Amount
	places := 2
	if a.E < 0 && -a.E > 2 {
		places = -a.E
	}
	prefix := "$"
	if a.S == 1 && a.C.Sign() != 0 {
		prefix = "-$"
	}
	return prefix + a.abs().toFixed(places, true)
}

func moneyOther(other V, verb string) *Dec {
	if m, ok := other.(*Money); ok {
		return m.Amount
	}
	if isNumber(other) && numCmp(other, bigZero) == 0 {
		return decInt(bigZero)
	}
	panic(KindMismatch("I can't " + verb + " money and " + describe(other) + ". Write the number as money, for example $5."))
}

// ── Other kinds ────────────────────────────────────────────────────────────────────────────────────────────────

// Date is a calendar date.
type Date struct{ Y, M, D int }

func (d *Date) iso() string { return fmt.Sprintf("%04d-%02d-%02d", d.Y, d.M, d.D) }
func (d *Date) num() int    { return d.Y*10000 + d.M*100 + d.D }

var dateRe = regexp.MustCompile(`^(\d{4})-?(\d{2})-?(\d{2})$`)

func parseDate(text string) *Date {
	m := dateRe.FindStringSubmatch(text)
	if m == nil {
		return nil
	}
	y, _ := strconv.Atoi(m[1])
	mo, _ := strconv.Atoi(m[2])
	d, _ := strconv.Atoi(m[3])
	feb := 28
	if (y%4 == 0 && y%100 != 0) || y%400 == 0 {
		feb = 29
	}
	days := []int{31, feb, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31}
	if y < 1 || mo < 1 || mo > 12 || d < 1 || d > days[mo-1] {
		return nil
	}
	return &Date{y, mo, d}
}

// Tuple is a pair (or more) of values, as a map gives them.
type Tuple struct{ Items []V }

// List is a Thunder list (it changes in place, as Python's does).
type List struct{ Items []V }

// Queue is a queue: items in a row that is quick at both ends (Python's collections.deque). The items sit in a ring:
// a block of slots (a power of two of them), with head the slot of the first item, so the item at index i is in slot
// (head + i) mod slots. Adding or taking at either end moves no other item. The block is doubled when it is full and
// halved when three quarters of it are empty: only then are the items moved (each once), which is fewer than two
// moves for each add or take however many there are.
type Queue struct {
	buf  []V
	head int
	size int
}

func newQueue() *Queue { return &Queue{buf: make([]V, 8)} }

func queueFrom(items []V) *Queue {
	q := newQueue()
	for _, x := range items {
		q.addLast(x)
	}
	return q
}

// at is the item at index i (from 0).
func (q *Queue) at(i int) V { return q.buf[(q.head+i)&(len(q.buf)-1)] }

func (q *Queue) resize(slots int) {
	b := make([]V, slots)
	for i := 0; i < q.size; i++ {
		b[i] = q.at(i)
	}
	q.buf, q.head = b, 0
}

func (q *Queue) addLast(x V) {
	if q.size == len(q.buf) {
		q.resize(q.size * 2)
	}
	q.buf[(q.head+q.size)&(len(q.buf)-1)] = x
	q.size++
}

func (q *Queue) addFirst(x V) {
	if q.size == len(q.buf) {
		q.resize(q.size * 2)
	}
	q.head = (q.head - 1) & (len(q.buf) - 1)
	q.buf[q.head] = x
	q.size++
}

// takeFirst and takeLast clear the slot they empty, so the queue does not hold on to the item.
func (q *Queue) takeFirst() V {
	x := q.buf[q.head]
	q.buf[q.head] = nil
	q.head = (q.head + 1) & (len(q.buf) - 1)
	q.size--
	q.fit()
	return x
}

func (q *Queue) takeLast() V {
	at := (q.head + q.size - 1) & (len(q.buf) - 1)
	x := q.buf[at]
	q.buf[at] = nil
	q.size--
	q.fit()
	return x
}

// fit halves the block when three quarters of it are empty (never below 8 slots).
func (q *Queue) fit() {
	if len(q.buf) > 8 && q.size*4 <= len(q.buf) {
		q.resize(len(q.buf) / 2)
	}
}

// items is a new slice of the items, front first.
func (q *Queue) items() []V {
	out := make([]V, q.size)
	for i := range out {
		out[i] = q.at(i)
	}
	return out
}

type notGiven struct{}

// NotGiven stands for an input a call left out.
var NotGiven = &notGiven{}

// WasSet gives a name's value, or the error for a name no line has set yet.
func WasSet(v V, py string) V {
	if v == NotGiven {
		panic(MissingValue("\"" + strings.TrimSpace(strings.ReplaceAll(py, "_", " ")) + "\" has no value here: the line that sets it has not run."))
	}
	return v
}

type dictEntry struct {
	k    V
	v    V
	gone bool // removed: skipped, and dropped from the order when many are
}

// Dict is a Python dict: insertion order kept; keys equal the way Python compares them (1 == 1.0 == True).
// With IsSet it is a set: its keys are the items.
type Dict struct {
	order []*dictEntry
	first int // every entry of order before this one is gone
	m     map[string]*dictEntry
	IsSet bool
}

func NewMap() V      { return newDict() }
func newDict() *Dict { return &Dict{m: map[string]*dictEntry{}} }
func newSet() *Dict  { return &Dict{m: map[string]*dictEntry{}, IsSet: true} }

// asMap is a map that is not a set.
func asMap(v V) (*Dict, bool) {
	d, ok := v.(*Dict)
	if !ok || d.IsSet {
		return nil, false
	}
	return d, true
}

func keyOf(k V) string {
	switch v := k.(type) {
	case nil:
		return "N"
	case string:
		return "s" + v
	case *big.Int: // the same key as the equal decimal: 1200 is 12e2
		if v.Sign() == 0 {
			return "n0"
		}
		t := v.String()
		c := strings.TrimRight(t, "0")
		return "n" + c + "e" + strconv.Itoa(len(t)-len(c))
	case bool, *Dec:
		return "n" + decOf(v).key()
	case *Money:
		return "m" + v.Amount.key()
	case *Date:
		return "d" + v.iso()
	case *Tuple:
		return keyOfItems(v.Items)
	case *List:
		return keyOfItems(v.Items)
	}
	if k == NotGiven {
		return "G"
	}
	if _, ok := k.(*FuncVal); ok {
		panic(KindMismatch("A function can't be a key, or be in a set."))
	}
	panic(TypeErr("unhashable type: '" + typeName(k) + "'"))
}

// keyOfItems is a list's key: each item's key after its length, so no two different lists share one.
func keyOfItems(items []V) string {
	var b strings.Builder
	b.WriteString("t")
	for _, x := range items {
		k := keyOf(x)
		b.WriteString(strconv.Itoa(len(k)))
		b.WriteByte(':')
		b.WriteString(k)
	}
	return b.String()
}

// keyCopy: a list used as a key is kept as it was then; changing the list later does not change the key.
func keyCopy(k V) V {
	l, ok := k.(*List)
	if !ok {
		return k
	}
	items := make([]V, len(l.Items))
	for i, x := range l.Items {
		items[i] = keyCopy(x)
	}
	return &List{items}
}

// alike: whether two keys Python counts as one are one key in Thunder too. Yes/no is not a number, so true is not the
// key 1 and false is not the key 0 (in Python they are), also inside a list used as a key.
func alike(a, b V) bool {
	_, aB := a.(bool)
	_, bB := b.(bool)
	if aB || bB {
		return aB && bB
	}
	items := func(k V) ([]V, bool) {
		switch x := k.(type) {
		case *List:
			return x.Items, true
		case *Tuple:
			return x.Items, true
		}
		return nil, false
	}
	xs, ok := items(a)
	if !ok {
		return true
	}
	ys, _ := items(b)
	for i := range xs {
		if i >= len(ys) || !alike(xs[i], ys[i]) {
			return false
		}
	}
	return true
}

// find: the entry for k, the one Python finds unless one key is yes/no and the other a number.
func (d *Dict) find(k V) (*dictEntry, bool) {
	e, ok := d.m[keyOf(k)]
	if !ok || !alike(e.k, k) {
		return nil, false
	}
	return e, true
}
func (d *Dict) has(k V) bool { _, ok := d.find(k); return ok }
func (d *Dict) get(k V) (V, bool) {
	e, ok := d.find(k)
	if !ok {
		return nil, false
	}
	return e.v, true
}
func (d *Dict) set(k, v V) {
	id := keyOf(k)
	if e, ok := d.m[id]; ok {
		// Yes and 1 (or no and 0) can't both be keys: not every language Thunder runs on can keep them apart here.
		if !alike(e.k, k) {
			if d.IsSet {
				panic(KindMismatch("This set already holds " + Show(e.k) + ", so " + Show(k) + " can't be in it too. Keep yes/no and numbers in separate sets."))
			}
			panic(KindMismatch("This map already has the key " + Show(e.k) + ", so " + Show(k) + " can't be a key in it too. Keep yes/no and numbers in separate maps."))
		}
		e.v = v
		return
	}
	e := &dictEntry{k: keyCopy(k), v: v}
	d.m[id] = e
	d.order = append(d.order, e)
}
func (d *Dict) del(k V) {
	id := keyOf(k)
	e, ok := d.find(k)
	if !ok {
		return
	}
	delete(d.m, id)
	e.gone = true
	for d.first < len(d.order) && d.order[d.first].gone {
		d.first++
	}
	if len(d.order) > 32 && len(d.m) < len(d.order)/2 {
		d.order, d.first = d.entries(), 0
	}
}
func (d *Dict) size() int { return len(d.m) }
func (d *Dict) entries() []*dictEntry {
	out := make([]*dictEntry, 0, len(d.m))
	for _, e := range d.order[d.first:] {
		if !e.gone {
			out = append(out, e)
		}
	}
	return out
}
func (d *Dict) keys() []V {
	out := make([]V, 0, len(d.m))
	for _, e := range d.entries() {
		out = append(out, e.k)
	}
	return out
}
func (d *Dict) values() []V {
	out := make([]V, 0, len(d.m))
	for _, e := range d.entries() {
		out = append(out, e.v)
	}
	return out
}
func (d *Dict) items() []V {
	out := make([]V, 0, len(d.m))
	for _, e := range d.entries() {
		out = append(out, &Tuple{[]V{e.k, e.v}})
	}
	return out
}

// Field is a record's field: its name and kind.
type Field struct {
	Py   string
	Kind string
}

// Rule is a Never rule on a record's field.
type Rule struct {
	Cond func(value V) V
	Text string
	Line int
}

// RecordKind is a kind of record (a Python dataclass): its name, fields, and Never rules by field.
type RecordKind struct {
	Py     string
	Fields []Field
	Rules  map[string][]Rule
	Alts   []Alt // a data type's alternatives; nil for a plain record
}

// Alt is an alternative of a data type, with the fields it must have a value for.
type Alt struct {
	Name  string
	Needs []string
}

// Record is a record value: its kind and field values.
// FuncVal: a function kept as a value (the function double): what it uses of the functions around it, and how to run it.
type FuncVal struct {
	id, text string
	n        int
	caps     []V
	run      func([]V) V
}

func MakeFunction(id, text string, n int, caps []V, run func([]V) V) V {
	return &FuncVal{id, text, n, caps, run}
}

// CallFunction: check with x, which calls the function a name holds.
func CallFunction(f, given V) V {
	xs := given.(*List).Items
	v, ok := f.(*FuncVal)
	if !ok {
		panic(KindMismatch("This needs a function to call, but it is " + describe(f) + "."))
	}
	if len(xs) != v.n {
		s, was := "s", " were"
		if v.n == 1 {
			s = ""
		}
		if len(xs) == 1 {
			was = " was"
		}
		panic(KindMismatch("\"" + v.text + "\" receives " + strconv.Itoa(v.n) + " value" + s + ", but " + strconv.Itoa(len(xs)) + was + " given."))
	}
	return v.run(append(append([]V{}, v.caps...), xs...))
}

type Record struct {
	Cls *RecordKind
	F   map[string]V
	// extra: the fields its stored file had that the record does not have, kept in the file.
	extra []Pair
}

// ── Kinds ──────────────────────────────────────────────────────────────────────────────────────────────────────

func isInt(x V) bool { _, ok := x.(*big.Int); return ok }
func isNumber(x V) bool {
	switch x.(type) {
	case *big.Int, *Dec:
		return true
	}
	return false
}
func isIntLike(x V) bool {
	switch x.(type) {
	case *big.Int, bool:
		return true
	}
	return false
}
func isNumLike(x V) bool { return isIntLike(x) || isDec(x) }
func isDec(x V) bool     { _, ok := x.(*Dec); return ok }
func asBig(x V) *big.Int {
	switch v := x.(type) {
	case bool:
		if v {
			return big.NewInt(1)
		}
		return big.NewInt(0)
	case *big.Int:
		return v
	}
	return nil
}
func numCmp(a, b V) int {
	if isIntLike(a) && isIntLike(b) {
		return asBig(a).Cmp(asBig(b))
	}
	return decCmp(decOf(a), decOf(b))
}

func typeName(v V) string {
	switch x := v.(type) {
	case *FuncVal:
		return "function"
	case nil:
		return "NoneType"
	case bool:
		return "bool"
	case *big.Int:
		return "int"
	case string:
		return "str"
	case *Dec:
		return "decimal.Decimal"
	case *Money:
		return "Money"
	case *List:
		return "list"
	case *Tuple:
		return "tuple"
	case *Queue:
		return "collections.deque"
	case *Dict:
		if x.IsSet {
			return "set"
		}
		return "dict"
	case *Date:
		return "datetime.date"
	case *Record:
		return x.Cls.Py
	}
	if v == NotGiven {
		return "_NotGiven"
	}
	return "object"
}

func shortName(v V) string {
	switch v.(type) {
	case *Dec:
		return "Decimal"
	case *Date:
		return "date"
	}
	return typeName(v)
}

func describe(v V) string {
	switch x := v.(type) {
	case *FuncVal:
		return "the function " + x.text
	case nil:
		return "nothing"
	case bool:
		return "a yes/no value"
	case string:
		return "the text \"" + x + "\""
	case *Money:
		return x.String()
	case *Queue:
		return "a queue"
	}
	if isNumber(v) {
		return "the number " + Show(v)
	}
	return "a value (" + shortName(v) + ")"
}

func trimDecimalZeros(t string) string {
	if strings.Contains(t, ".") {
		t = strings.TrimRight(t, "0")
		t = strings.TrimSuffix(t, ".")
	}
	if t == "-0" { // zero has no sign
		return "0"
	}
	return t
}

// Show is show(v): a value the way Thunder says it.
func Show(v V) string {
	switch x := v.(type) {
	case *FuncVal:
		return "the function " + x.text
	case nil:
		return "nothing"
	case bool:
		if x {
			return "yes"
		}
		return "no"
	case *Dec:
		return trimDecimalZeros(x.toFixed(-1, false))
	case *List:
		return "[" + joinShow(x.Items, Show) + "]"
	case *Tuple:
		return "[" + joinShow(x.Items, Show) + "]"
	case *Queue: // front first, as a list of the same items
		return "[" + joinShow(x.items(), Show) + "]"
	case *Dict:
		if x.IsSet {
			return "{" + joinShow(x.keys(), Show) + "}"
		}
		parts := []string{}
		for _, e := range x.entries() {
			parts = append(parts, Show(e.k)+": "+Show(e.v))
		}
		return "{" + strings.Join(parts, ", ") + "}"
	case *Record:
		parts := []string{}
		for _, f := range x.Cls.Fields {
			parts = append(parts, strings.TrimSpace(strings.ReplaceAll(f.Py, "_", " "))+": "+Show(x.F[f.Py]))
		}
		return strings.TrimRight(x.Cls.Py, "_") + "(" + strings.Join(parts, ", ") + ")"
	case *Date:
		return x.iso()
	}
	return PyStr(v)
}

func joinShow(items []V, f func(V) string) string {
	parts := make([]string, len(items))
	for i, x := range items {
		parts[i] = f(x)
	}
	return strings.Join(parts, ", ")
}

func pyRepr(v V) string {
	switch x := v.(type) {
	case string:
		q := "'"
		if strings.Contains(x, "'") && !strings.Contains(x, "\"") {
			q = "\""
		}
		var b strings.Builder
		for _, ch := range x {
			switch {
			case ch == '\\':
				b.WriteString("\\\\")
			case string(ch) == q:
				b.WriteString("\\" + q)
			case ch == '\n':
				b.WriteString("\\n")
			case ch == '\r':
				b.WriteString("\\r")
			case ch == '\t':
				b.WriteString("\\t")
			case ch < 0x20 || ch == 0x7f:
				b.WriteString(fmt.Sprintf("\\x%02x", ch))
			default:
				b.WriteRune(ch)
			}
		}
		return q + b.String() + q
	case nil:
		return "None"
	case bool:
		if x {
			return "True"
		}
		return "False"
	case *big.Int:
		return x.String()
	case *Dec:
		return "Decimal('" + x.String() + "')"
	case *Money:
		return "Money('" + x.Amount.toFixed(-1, false) + "')"
	case *List:
		return "[" + joinShow(x.Items, pyRepr) + "]"
	case *Tuple:
		if len(x.Items) == 1 {
			return "(" + pyRepr(x.Items[0]) + ",)"
		}
		return "(" + joinShow(x.Items, pyRepr) + ")"
	case *Queue:
		return "deque([" + joinShow(x.items(), pyRepr) + "])"
	case *Dict:
		if x.IsSet {
			return "{" + joinShow(x.keys(), pyRepr) + "}"
		}
		parts := []string{}
		for _, e := range x.entries() {
			parts = append(parts, pyRepr(e.k)+": "+pyRepr(e.v))
		}
		return "{" + strings.Join(parts, ", ") + "}"
	case *Date:
		return fmt.Sprintf("datetime.date(%d, %d, %d)", x.Y, x.M, x.D)
	case *Record:
		parts := []string{}
		for _, f := range x.Cls.Fields {
			parts = append(parts, f.Py+"="+pyRepr(x.F[f.Py]))
		}
		return x.Cls.Py + "(" + strings.Join(parts, ", ") + ")"
	}
	if v == NotGiven {
		return "not given"
	}
	return fmt.Sprint(v)
}

// PyStr is Python's str(v).
func PyStr(v V) string {
	switch x := v.(type) {
	case string:
		return x
	case *Money:
		return x.String()
	case *Date:
		return x.iso()
	case *Dec:
		return x.String()
	}
	return pyRepr(v)
}

// Truthy is Python's truth value (used where the generated Python uses it: "where" conditions and Never rules).
func Truthy(v V) bool {
	switch x := v.(type) {
	case nil:
		return false
	case bool:
		return x
	case *big.Int:
		return x.Sign() != 0
	case *Dec:
		return !x.isZero()
	case string:
		return len(x) > 0
	case *List:
		return len(x.Items) > 0
	case *Tuple:
		return len(x.Items) > 0
	case *Queue:
		return x.size > 0
	case *Dict:
		return x.size() > 0
	}
	return true
}

// YesNo is yes_no(v): a condition needs a real yes/no value.
func YesNo(v V) bool {
	if b, ok := v.(bool); ok {
		return b
	}
	panic(KindMismatch("This needs a yes/no value, but it is " + describe(v) + ". Compare it instead, for example: is 0, is empty, is nothing."))
}

func toDec(x V) *Dec {
	switch v := x.(type) {
	case *Dec:
		return v
	case bool:
		panic(KindMismatch("A yes/no value was used where a number was needed."))
	case *big.Int:
		return decInt(v)
	case nil:
		panic(KindMismatch("A value was nothing where a number was needed."))
	}
	panic(KindMismatch(describe(x) + " was used where a number was needed."))
}

// ── Python operators ───────────────────────────────────────────────────────────────────────────────────────────

func runes(s string) []string {
	out := make([]string, 0, len(s))
	for _, r := range s {
		out = append(out, string(r))
	}
	return out
}

func PyLen(v V) V {
	switch x := v.(type) {
	case string:
		return big.NewInt(int64(utf8.RuneCountInString(x)))
	case *List:
		return big.NewInt(int64(len(x.Items)))
	case *Tuple:
		return big.NewInt(int64(len(x.Items)))
	case *Queue:
		return big.NewInt(int64(x.size))
	case *Dict:
		return big.NewInt(int64(x.size()))
	}
	panic(TypeErr("object of type '" + typeName(v) + "' has no len()"))
}

// Iter goes through a value the way Python's for loop does (a list is read live, as it changes).
type Iter struct {
	list  *List
	items []V
}

func PyIter(v V) *Iter {
	switch x := v.(type) {
	case *List: // For each walks a copy taken when the loop starts
		return &Iter{items: append([]V{}, x.Items...)}
	case *Tuple:
		return &Iter{items: x.Items}
	case string:
		rs := runes(x)
		items := make([]V, len(rs))
		for i, r := range rs {
			items[i] = r
		}
		return &Iter{items: items}
	case *Dict:
		return &Iter{items: x.keys()}
	case *Queue: // its items when the loop starts, front first
		return &Iter{items: x.items()}
	}
	panic(TypeErr("'" + typeName(v) + "' object is not iterable"))
}

// Next is the k-th item (from 0), or false when there is none.
func (it *Iter) Next(k int) (V, bool) {
	if it.list != nil {
		if k < len(it.list.Items) {
			return it.list.Items[k], true
		}
		return nil, false
	}
	if k < len(it.items) {
		return it.items[k], true
	}
	return nil, false
}

func iterItems(v V) []V {
	it := PyIter(v)
	if it.list != nil {
		return append([]V{}, it.list.Items...)
	}
	return it.items
}

// readItems is a value's items only to look at: a list's are not copied.
func readItems(v V) []V {
	if l, ok := v.(*List); ok {
		return l.Items
	}
	return iterItems(v)
}

func PyList(v V) V { return &List{iterItems(v)} }

func NewList(items ...V) V { return &List{items} }

func Add(a, b V) V {
	if m, ok := a.(*Money); ok {
		return &Money{decAdd(m.Amount, moneyOther(b, "add"))}
	}
	if m, ok := b.(*Money); ok {
		return &Money{decAdd(m.Amount, moneyOther(a, "add"))}
	}
	if isIntLike(a) && isIntLike(b) {
		return new(big.Int).Add(asBig(a), asBig(b))
	}
	if isNumLike(a) && isNumLike(b) {
		return decAdd(decOf(a), decOf(b))
	}
	if s, ok := a.(string); ok {
		if t, ok := b.(string); ok {
			return s + t
		}
		panic(TypeErr("can only concatenate str (not \"" + typeName(b) + "\") to str"))
	}
	if l, ok := a.(*List); ok {
		if r, ok := b.(*List); ok {
			items := append(append([]V{}, l.Items...), r.Items...)
			return &List{items}
		}
		panic(TypeErr("can only concatenate list (not \"" + typeName(b) + "\") to list"))
	}
	if l, ok := a.(*Tuple); ok {
		if r, ok := b.(*Tuple); ok {
			return &Tuple{append(append([]V{}, l.Items...), r.Items...)}
		}
		panic(TypeErr("can only concatenate tuple (not \"" + typeName(b) + "\") to tuple"))
	}
	panic(TypeErr("unsupported operand type(s) for +: '" + typeName(a) + "' and '" + typeName(b) + "'"))
}

func Sub(a, b V) V {
	if m, ok := a.(*Money); ok {
		return &Money{decSub(m.Amount, moneyOther(b, "subtract"))}
	}
	if m, ok := b.(*Money); ok {
		return &Money{decSub(moneyOther(a, "subtract"), m.Amount)}
	}
	if isIntLike(a) && isIntLike(b) {
		return new(big.Int).Sub(asBig(a), asBig(b))
	}
	if isNumLike(a) && isNumLike(b) {
		return decSub(decOf(a), decOf(b))
	}
	panic(TypeErr("unsupported operand type(s) for -: '" + typeName(a) + "' and '" + typeName(b) + "'"))
}

func repeatSeq(seq V, n V) V {
	k := asBig(n).Int64()
	if s, ok := seq.(string); ok {
		if k > 0 {
			return strings.Repeat(s, int(k))
		}
		return ""
	}
	l := seq.(*List)
	out := []V{}
	for i := int64(0); i < k; i++ {
		out = append(out, l.Items...)
	}
	return &List{out}
}

func Mul(a, b V) V {
	if m, ok := a.(*Money); ok {
		if _, ok := b.(*Money); ok {
			panic(KindMismatch("Money can't be multiplied by money."))
		}
		return &Money{decMul(m.Amount, toDec(b))}
	}
	if m, ok := b.(*Money); ok {
		return &Money{decMul(m.Amount, toDec(a))}
	}
	if isIntLike(a) && isIntLike(b) {
		return new(big.Int).Mul(asBig(a), asBig(b))
	}
	if isNumLike(a) && isNumLike(b) {
		return decMul(decOf(a), decOf(b))
	}
	seq := func(x V) bool {
		switch x.(type) {
		case string, *List:
			return true
		}
		return false
	}
	if seq(a) {
		if isIntLike(b) {
			return repeatSeq(a, b)
		}
		panic(TypeErr("can't multiply sequence by non-int of type '" + typeName(b) + "'"))
	}
	if seq(b) {
		if isIntLike(a) {
			return repeatSeq(b, a)
		}
		panic(TypeErr("can't multiply sequence by non-int of type '" + typeName(a) + "'"))
	}
	panic(TypeErr("unsupported operand type(s) for *: '" + typeName(a) + "' and '" + typeName(b) + "'"))
}

func Neg(a V) V {
	if m, ok := a.(*Money); ok {
		return &Money{m.Amount.neg()}
	}
	if isIntLike(a) {
		return new(big.Int).Neg(asBig(a))
	}
	if d, ok := a.(*Dec); ok {
		return d.neg()
	}
	panic(TypeErr("bad operand type for unary -: '" + typeName(a) + "'"))
}

// IntMod is Python's % on two whole numbers: the sign of the divisor.
func IntMod(a, b V) V {
	if !isIntLike(a) || !isIntLike(b) {
		if isNumLike(a) && isNumLike(b) {
			return Modulo(a, b)
		}
		panic(TypeErr("unsupported operand type(s) for %: '" + typeName(a) + "' and '" + typeName(b) + "'"))
	}
	x, y := asBig(a), asBig(b)
	if y.Sign() == 0 {
		panic(PyErr("ZeroDivisionError", "integer modulo by zero"))
	}
	r := new(big.Int).Rem(x, y)
	if r.Sign() != 0 && (r.Sign() < 0) != (y.Sign() < 0) {
		r.Add(r, y)
	}
	return r
}

func wholeParts(a, b V, words string) (*big.Int, *big.Int) {
	for _, v := range []V{a, b} {
		if !isInt(v) {
			panic(KindMismatch("\"" + words + "\" divides whole numbers, but this is " + describe(v) + "."))
		}
	}
	x, y := a.(*big.Int), b.(*big.Int)
	if y.Sign() == 0 {
		panic(DividedByZero("You divided by zero."))
	}
	return x, y
}

// IntDiv is a / b without the remainder: toward zero (7 / 2 is 3, -7 / 2 is -3).
func IntDiv(a, b V) V {
	x, y := wholeParts(a, b, "without the remainder")
	return new(big.Int).Quo(x, y)
}

// Remainder is what is left of a / b, with the sign of a: -7 / 2 leaves -1.
func Remainder(a, b V) V {
	x, y := wholeParts(a, b, "with its remainder")
	return new(big.Int).Rem(x, y)
}

// FloorDiv is a / b rounded down: -7 / 2 is -4, as Python's //.
func FloorDiv(a, b V) V {
	x, y := wholeParts(a, b, "rounded down")
	q, r := new(big.Int).QuoRem(x, y, new(big.Int))
	if r.Sign() != 0 && (r.Sign() < 0) != (y.Sign() < 0) {
		q.Sub(q, big.NewInt(1))
	}
	return q
}

// Divide is divide(a, b) in thunder_runtime.py: always exact.
func Divide(a, b V) V {
	if m, ok := a.(*Money); ok {
		if n, ok := b.(*Money); ok {
			if n.Amount.isZero() {
				panic(DividedByZero("You divided by zero."))
			}
			return decDiv(m.Amount, n.Amount)
		}
		d := toDec(b)
		if d.isZero() {
			panic(DividedByZero("You divided by zero."))
		}
		return &Money{decDiv(m.Amount, d)}
	}
	if _, ok := b.(*Money); ok {
		panic(KindMismatch("A plain number can't be divided by money."))
	}
	x, y := toDec(a), toDec(b)
	if y.isZero() {
		panic(DividedByZero("You divided by zero."))
	}
	return decDiv(x, y)
}

// Modulo is modulo(a, b) in thunder_runtime.py.
func Modulo(a, b V) V {
	ma, money := a.(*Money)
	var x *Dec
	if money {
		x = ma.Amount
	} else {
		x = toDec(a)
	}
	var y *Dec
	if mb, ok := b.(*Money); ok {
		y = mb.Amount
	} else {
		y = toDec(b)
	}
	if y.isZero() {
		panic(DividedByZero("You divided by zero."))
	}
	if na, ok := a.(*big.Int); ok {
		if nb, ok := b.(*big.Int); ok {
			n := new(big.Int).Rem(na, nb)
			if n.Sign() != 0 && (n.Sign() < 0) != (nb.Sign() < 0) {
				n.Add(n, nb)
			}
			return n
		}
	}
	if x.inf() {
		panic(KindMismatch("Infinity has no remainder."))
	}
	if y.inf() {
		if x.isZero() || x.S == y.S {
			return a
		}
		return b
	}
	r := decRem(x, y)
	if !r.isZero() && (r.S == 1) != (y.S == 1 && !y.isZero()) {
		r = decAdd(r, y)
	}
	if money {
		return &Money{r}
	}
	return r
}

// placesOf is a number of decimal places: a whole number a program can work with.
func placesOf(places V) int {
	n, ok := places.(*big.Int)
	if d, isDec := places.(*Dec); isDec && d.isIntegral() {
		n, ok = d.toBigInt(), true
	}
	if b, isBool := places.(bool); isBool {
		n, ok = asBig(b), true
	}
	if !ok || n.CmpAbs(big.NewInt(999999)) > 0 {
		panic(KindMismatch("\"round\" needs a whole number of places (at most 999999), but it is " + describe(places) + "."))
	}
	return int(n.Int64())
}

func wholeNear(x V, way string) V {
	if !isNumber(x) {
		panic(KindMismatch("Only a number can be rounded " + way + ", but this is " + describe(x) + "."))
	}
	return RoundTo(x)
}

// RoundDown is the whole number below x.
func RoundDown(x V) V {
	n := wholeNear(x, "down")
	if numCmp(n, x) > 0 {
		return Sub(n, big.NewInt(1))
	}
	return n
}

// RoundUp is the whole number above x.
func RoundUp(x V) V {
	n := wholeNear(x, "up")
	if numCmp(n, x) < 0 {
		return Add(n, big.NewInt(1))
	}
	return n
}

// RoundTo is round_to(x, places).
func RoundTo(x V, places ...V) V {
	p := 0
	if len(places) > 0 {
		p = placesOf(places[0])
	}
	if m, ok := x.(*Money); ok {
		return &Money{m.Amount.quantizeHalfUp(-p)}
	}
	if n, ok := x.(*big.Int); ok {
		if p < 0 { // to -2 places: to hundreds
			return toDec(x).quantizeHalfUp(-p).toBigInt()
		}
		return n
	}
	d := toDec(x).quantizeHalfUp(-p)
	if p == 0 {
		return d.toBigInt()
	}
	return d
}

// Eq is Python ==.
func Eq(a, b V) bool {
	if _, isD := a.(*Dec); !isD && sameRef(a, b) {
		return true
	}
	ma, aM := a.(*Money)
	mb, bM := b.(*Money)
	if aM || bM {
		m, o := ma, b
		if !aM {
			m, o = mb, a
		}
		switch o.(type) {
		case nil, string, bool:
			return false
		}
		return decCmp(m.Amount, moneyOther(o, "compare")) == 0
	}
	if fa, ok := a.(*FuncVal); ok {
		fb, ok := b.(*FuncVal)
		if !ok || fa.id != fb.id {
			return false
		}
		for i, x := range fa.caps {
			if !SameOne(x, fb.caps[i]) {
				return false
			}
		}
		return true
	}
	if a == nil || b == nil {
		return false
	}
	// Yes/no is not a number: true is not 1 (in Python it is).
	if _, isB := a.(bool); isB {
		return false
	}
	if _, isB := b.(bool); isB {
		return false
	}
	if isNumLike(a) && isNumLike(b) {
		return numCmp(a, b) == 0
	}
	sa, aS := a.(string)
	sb, bS := b.(string)
	if aS || bS {
		return aS && bS && sa == sb
	}
	switch x := a.(type) {
	case *List:
		y, ok := b.(*List)
		if !ok || len(x.Items) != len(y.Items) {
			return false
		}
		for i := range x.Items {
			if !(sameRef(x.Items[i], y.Items[i]) || Eq(x.Items[i], y.Items[i])) {
				return false
			}
		}
		return true
	case *Tuple:
		y, ok := b.(*Tuple)
		if !ok || len(x.Items) != len(y.Items) {
			return false
		}
		for i := range x.Items {
			if !Eq(x.Items[i], y.Items[i]) {
				return false
			}
		}
		return true
	case *Queue: // item by item; a queue is never equal to a list
		y, ok := b.(*Queue)
		if !ok || x.size != y.size {
			return false
		}
		for i := 0; i < x.size; i++ {
			if p, q := x.at(i), y.at(i); !(sameRef(p, q) || Eq(p, q)) {
				return false
			}
		}
		return true
	case *Dict:
		y, ok := b.(*Dict)
		if !ok || x.IsSet != y.IsSet || x.size() != y.size() {
			return false
		}
		for _, e := range x.entries() {
			v2, ok := y.get(e.k)
			if !ok || !Eq(e.v, v2) {
				return false
			}
		}
		return true
	case *Record:
		y, ok := b.(*Record)
		if !ok || x.Cls != y.Cls {
			return false
		}
		for _, f := range x.Cls.Fields {
			if !Eq(x.F[f.Py], y.F[f.Py]) {
				return false
			}
		}
		return true
	case *Date:
		y, ok := b.(*Date)
		return ok && x.num() == y.num()
	}
	return false
}

// sameRef is JavaScript's ===: the same value for plain values, the same object for the rest.
func sameRef(a, b V) bool {
	switch x := a.(type) {
	case nil:
		return b == nil
	case bool:
		y, ok := b.(bool)
		return ok && x == y
	case string:
		y, ok := b.(string)
		return ok && x == y
	case *big.Int:
		y, ok := b.(*big.Int)
		return ok && x.Cmp(y) == 0
	case *Dec, *Money, *List, *Tuple, *Queue, *Dict, *Record, *Date:
		return a == b
	}
	return a == b
}

func flip(op string) string {
	switch op {
	case "<":
		return ">"
	case ">":
		return "<"
	case "<=":
		return ">="
	case ">=":
		return "<="
	}
	return op
}

func holds(op string, c int) bool {
	switch op {
	case "<":
		return c < 0
	case ">":
		return c > 0
	case "<=":
		return c <= 0
	}
	return c >= 0
}

// Compare is Python's <, >, <=, >= (and == / != through Eq).
func Compare(op string, a, b V) bool {
	if op == "==" {
		return Eq(a, b)
	}
	if op == "!=" {
		return !Eq(a, b)
	}
	ma, aM := a.(*Money)
	mb, bM := b.(*Money)
	if aM || bM {
		m, o, o2 := ma, b, op
		if !aM {
			m, o, o2 = mb, a, flip(op)
		}
		if o == nil {
			panic(TypeErr("'" + o2 + "' not supported between instances of 'decimal.Decimal' and 'NoneType'"))
		}
		return holds(o2, decCmp(m.Amount, moneyOther(o, "compare")))
	}
	c, ok := order(a, b)
	if !ok {
		panic(TypeErr("'" + op + "' not supported between instances of '" + typeName(a) + "' and '" + typeName(b) + "'"))
	}
	return holds(op, c)
}

func sign(n int) int {
	if n < 0 {
		return -1
	}
	if n > 0 {
		return 1
	}
	return 0
}

func order(a, b V) (int, bool) {
	if isNumLike(a) && isNumLike(b) {
		return numCmp(a, b), true
	}
	if sa, ok := a.(string); ok {
		if sb, ok := b.(string); ok {
			return cmpStr(sa, sb), true
		}
	}
	if da, ok := a.(*Date); ok {
		if db, ok := b.(*Date); ok {
			return sign(da.num() - db.num()), true
		}
	}
	seqA, aSeq, aList := seqOf(a)
	seqB, bSeq, bList := seqOf(b)
	if aSeq && bSeq && aList == bList {
		n := minInt(len(seqA), len(seqB))
		for i := 0; i < n; i++ {
			if Eq(seqA[i], seqB[i]) {
				continue
			}
			if Compare("<", seqA[i], seqB[i]) {
				return -1, true
			}
			return 1, true
		}
		return sign(len(seqA) - len(seqB)), true
	}
	return 0, false
}

func seqOf(x V) ([]V, bool, bool) {
	switch v := x.(type) {
	case *List:
		return v.Items, true, true
	case *Tuple:
		return v.Items, true, false
	}
	return nil, false, false
}

func isTuple(x V) bool { _, ok := x.(*Tuple); return ok }

func cmpStr(a, b string) int {
	x, y := []rune(a), []rune(b)
	n := minInt(len(x), len(y))
	for i := 0; i < n; i++ {
		if d := int(x[i]) - int(y[i]); d != 0 {
			return sign(d)
		}
	}
	return sign(len(x) - len(y))
}

func contains(container, item V) bool {
	switch c := container.(type) {
	case string:
		s, ok := item.(string)
		if !ok {
			panic(TypeErr("'in <string>' requires string as left operand, not " + typeName(item)))
		}
		return strings.Contains(c, s)
	case *Dict:
		return c.has(item)
	case *List:
		for _, x := range c.Items {
			if sameRef(x, item) || Eq(x, item) {
				return true
			}
		}
		return false
	case *Tuple:
		for _, x := range c.Items {
			if Eq(x, item) {
				return true
			}
		}
		return false
	case *Queue:
		for i := 0; i < c.size; i++ {
			if x := c.at(i); sameRef(x, item) || Eq(x, item) {
				return true
			}
		}
		return false
	}
	panic(TypeErr("argument of type '" + typeName(container) + "' is not iterable"))
}

// pySort is Python's list.sort / sorted: stable, using < only. It makes the same comparisons in the same order as
// the Thunder engine (JavaScript's sort: a run, then binary insertion), so a list that can't be ordered fails on the
// same pair of values.
func pySort(items []V, key func(V) V, reverse bool) []V {
	keys := items
	if key != nil {
		keys = make([]V, len(items))
		for i, v := range items {
			keys[i] = key(v)
		}
	}
	return sortWith(items, keys, reverse)
}

// sortWith sorts items by the key of each (keys[i] is the key of items[i]).
func sortWith(items, keys []V, reverse bool) []V {
	type keyed struct {
		v V
		k V
		i int
	}
	a := make([]keyed, len(items))
	for i, v := range items {
		a[i] = keyed{v, keys[i], i}
	}
	cmp := func(x, y keyed) int {
		if reverse {
			if Compare("<", y.k, x.k) {
				return -1
			}
			if Compare("<", x.k, y.k) {
				return 1
			}
		} else {
			if Compare("<", x.k, y.k) {
				return -1
			}
			if Compare("<", y.k, x.k) {
				return 1
			}
		}
		return x.i - y.i
	}
	n := len(a)
	sorted := false
	if n > 32 {
		// A long list: Go's own sort first. When two keys can't be ordered, the steps below say which.
		b := append([]keyed{}, a...)
		if Try(func() { sort.Slice(b, func(i, j int) bool { return cmp(b[i], b[j]) < 0 }) }) == nil {
			a, sorted = b, true
		}
	}
	if n >= 2 && !sorted {
		// The first run: ascending, or strictly descending (then reversed).
		run := 2
		desc := cmp(a[1], a[0]) < 0
		prev := a[1]
		for idx := 2; idx < n; idx++ {
			c := cmp(a[idx], prev)
			if desc {
				if c >= 0 {
					break
				}
			} else if c < 0 {
				break
			}
			prev = a[idx]
			run++
		}
		if desc {
			for i, j := 0, run-1; i < j; i, j = i+1, j-1 {
				a[i], a[j] = a[j], a[i]
			}
		}
		// Binary insertion of the rest.
		for start := run; start < n; start++ {
			pivot := a[start]
			left, right := 0, start
			for left < right {
				mid := left + ((right - left) >> 1)
				if cmp(pivot, a[mid]) < 0 {
					right = mid
				} else {
					left = mid + 1
				}
			}
			copy(a[left+1:start+1], a[left:start])
			a[left] = pivot
		}
	}
	out := make([]V, n)
	for i, x := range a {
		out[i] = x.v
	}
	return out
}

// PySort sorts a list's items (a new list).
func PySort(list V, key func(V) V, reverse bool) V {
	return &List{pySort(iterItems(list), key, reverse)}
}

// ── Attribute-style Python calls ───────────────────────────────────────────────────────────────────────────────

func attrErr(v V, name string) *Err {
	return PyErr("AttributeError", "'"+typeName(v)+"' object has no attribute '"+name+"'")
}
func strMethod(v V, name string) string {
	s, ok := v.(string)
	if !ok {
		panic(attrErr(v, name))
	}
	return s
}

func isLineBreak(r rune) bool {
	switch r {
	case '\n', '\r', '\v', '\f', 0x1c, 0x1d, 0x1e, 0x85, 0x2028, 0x2029:
		return true
	}
	return false
}

func splitLines(s string) []V {
	out := []V{}
	rs := []rune(s)
	start := 0
	for i := 0; i < len(rs); i++ {
		if isLineBreak(rs[i]) {
			out = append(out, string(rs[start:i]))
			if rs[i] == '\r' && i+1 < len(rs) && rs[i+1] == '\n' {
				i++
			}
			start = i + 1
		}
	}
	if start < len(rs) {
		out = append(out, string(rs[start:]))
	}
	return out
}

// isPySpace is what Python's str.split and strip take as space.
func isPySpace(r rune) bool {
	switch r {
	case '\t', '\n', '\v', '\f', '\r', ' ', 0xa0, 0x1680, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0x1c, 0x1d, 0x1e, 0x1f, 0x85:
		return true
	}
	return r >= 0x2000 && r <= 0x200a
}

func pySplit(s string) []V {
	out := []V{}
	for _, p := range strings.FieldsFunc(s, isPySpace) {
		out = append(out, p)
	}
	return out
}
func pyStrip(s string) string { return strings.TrimFunc(s, isPySpace) }

// ── JSON, the way Python's json module reads and writes it ─────────────────────────────────────────────────────

type jsonError struct {
	msg string
	pos int
}

func jsonParse(text string) V {
	s := []rune(text)
	n := len(s)
	ws := func(i int) int {
		for i < n && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r') {
			i++
		}
		return i
	}
	fail := func(msg string, pos int) { panic(&jsonError{msg, pos}) }
	startsWith := func(i int, w string) bool { return i+len(w) <= n && string(s[i:i+len(w)]) == w }
	isHex := func(i int) bool {
		if i+4 > n {
			return false
		}
		for _, ch := range s[i : i+4] {
			if !strings.ContainsRune("0123456789abcdefABCDEF", ch) {
				return false
			}
		}
		return true
	}
	var str func(begin int) (string, int)
	str = func(begin int) (string, int) {
		i := begin + 1
		var b strings.Builder
		for {
			if i >= n {
				fail("Unterminated string starting at", begin)
			}
			ch := s[i]
			if ch == '"' {
				return b.String(), i + 1
			}
			if ch < 0x20 {
				fail("Invalid control character at", i)
			}
			if ch != '\\' {
				b.WriteRune(ch)
				i++
				continue
			}
			if i+1 >= n {
				fail("Unterminated string starting at", begin)
			}
			esc := s[i+1]
			simple := map[rune]string{'"': "\"", '\\': "\\", '/': "/", 'b': "\b", 'f': "\f", 'n': "\n", 'r': "\r", 't': "\t"}
			if v, ok := simple[esc]; ok {
				b.WriteString(v)
				i += 2
				continue
			}
			if esc != 'u' {
				fail("Invalid \\escape", i)
			}
			if !isHex(i + 2) {
				fail("Invalid \\uXXXX escape", i+1)
			}
			cp64, _ := strconv.ParseInt(string(s[i+2:i+6]), 16, 32)
			cp := rune(cp64)
			i += 6
			if cp >= 0xd800 && cp <= 0xdbff && i+1 < n && s[i] == '\\' && s[i+1] == 'u' && isHex(i+2) {
				lo64, _ := strconv.ParseInt(string(s[i+2:i+6]), 16, 32)
				lo := rune(lo64)
				if lo >= 0xdc00 && lo <= 0xdfff {
					cp = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00)
					i += 6
				}
			}
			b.WriteRune(cp)
		}
	}
	var value func(i int) (V, int)
	number := func(i int) (V, int, bool) {
		j := i
		if j < n && s[j] == '-' {
			j++
		}
		if j >= n || s[j] < '0' || s[j] > '9' {
			return nil, 0, false
		}
		if s[j] == '0' {
			j++
		} else {
			for j < n && s[j] >= '0' && s[j] <= '9' {
				j++
			}
		}
		frac, exp := false, false
		if j+1 < n && s[j] == '.' && s[j+1] >= '0' && s[j+1] <= '9' {
			frac = true
			j++
			for j < n && s[j] >= '0' && s[j] <= '9' {
				j++
			}
		}
		if j < n && (s[j] == 'e' || s[j] == 'E') {
			k := j + 1
			if k < n && (s[k] == '+' || s[k] == '-') {
				k++
			}
			if k < n && s[k] >= '0' && s[k] <= '9' {
				exp = true
				for k < n && s[k] >= '0' && s[k] <= '9' {
					k++
				}
				j = k
			}
		}
		t := string(s[i:j])
		if frac || exp {
			d := ParseDec(t)
			// Past this, writing the number out could take all the memory there is.
			if d == nil || !d.fits(999999) {
				panic(ConversionFailed("This is not JSON: a number is too large."))
			}
			return d, j, true
		}
		v, _ := new(big.Int).SetString(t, 10)
		return v, j, true
	}
	var obj, arr func(i int) (V, int)
	value = func(i int) (V, int) {
		if i >= n {
			fail("Expecting value", i)
		}
		ch := s[i]
		switch {
		case ch == '"':
			v, j := str(i)
			return v, j
		case ch == '{':
			return obj(i + 1)
		case ch == '[':
			return arr(i + 1)
		case startsWith(i, "null"):
			return nil, i + 4
		case startsWith(i, "true"):
			return true, i + 4
		case startsWith(i, "false"):
			return false, i + 5
		}
		if v, j, ok := number(i); ok {
			return v, j
		}
		fail("Expecting value", i)
		return nil, 0
	}
	obj = func(i int) (V, int) {
		d := newDict()
		i = ws(i)
		if i < n && s[i] == '}' {
			return d, i + 1
		}
		for {
			if i >= n || s[i] != '"' {
				fail("Expecting property name enclosed in double quotes", i)
			}
			var k string
			k, i = str(i)
			i = ws(i)
			if i >= n || s[i] != ':' {
				fail("Expecting ':' delimiter", i)
			}
			i = ws(i + 1)
			var v V
			v, i = value(i)
			d.set(k, v)
			i = ws(i)
			if i < n && s[i] == '}' {
				return d, i + 1
			}
			if i >= n || s[i] != ',' {
				fail("Expecting ',' delimiter", i)
			}
			comma := i
			i = ws(i + 1)
			if i < n && s[i] == '}' {
				fail("Illegal trailing comma before end of object", comma)
			}
		}
	}
	arr = func(i int) (V, int) {
		out := []V{}
		i = ws(i)
		if i < n && s[i] == ']' {
			return &List{out}, i + 1
		}
		for {
			var v V
			v, i = value(i)
			out = append(out, v)
			i = ws(i)
			if i < n && s[i] == ']' {
				return &List{out}, i + 1
			}
			if i >= n || s[i] != ',' {
				fail("Expecting ',' delimiter", i)
			}
			comma := i
			i = ws(i + 1)
			if i < n && s[i] == ']' {
				fail("Illegal trailing comma before end of array", comma)
			}
		}
	}
	var result V
	func() {
		defer func() {
			if r := recover(); r != nil {
				je, ok := r.(*jsonError)
				if !ok {
					panic(r)
				}
				before := s[:je.pos]
				line := 1
				last := -1
				for k, ch := range before {
					if ch == '\n' {
						line++
						last = k
					}
				}
				col := je.pos - last
				panic(ConversionFailed(fmt.Sprintf("This is not JSON: %s (line %d, column %d).", je.msg, line, col)))
			}
		}()
		v, end := value(ws(0))
		end = ws(end)
		if end != n {
			fail("Extra data", end)
		}
		result = v
	}()
	return result
}

func jsonReady(v V) V {
	switch x := v.(type) {
	case nil, bool, string, *big.Int, *Dec:
		return v
	case *Money:
		panic(KindMismatch("Money has no JSON form of its own: use its amount, for example price's amount."))
	case *List:
		out := make([]V, len(x.Items))
		for i, y := range x.Items {
			out[i] = jsonReady(y)
		}
		return &List{out}
	case *Tuple:
		out := make([]V, len(x.Items))
		for i, y := range x.Items {
			out[i] = jsonReady(y)
		}
		return &List{out}
	case *Dict:
		if x.IsSet {
			return jsonReady(&List{x.keys()})
		}
		out := newDict()
		for _, e := range x.entries() {
			if _, ok := e.k.(string); !ok {
				panic(KindMismatch("A JSON object's keys are text, but one is " + describe(e.k) + "."))
			}
			out.set(e.k, jsonReady(e.v))
		}
		return out
	case *Record:
		out := newDict()
		for _, f := range x.Cls.Fields {
			out.set(f.Py, jsonReady(x.F[f.Py]))
		}
		return out
	}
	panic(KindMismatch(describe(v) + " has no JSON form."))
}

func jsonStr(s string) string {
	var b strings.Builder
	b.WriteByte('"')
	for _, ch := range s {
		switch {
		case ch == '"':
			b.WriteString("\\\"")
		case ch == '\\':
			b.WriteString("\\\\")
		case ch == '\n':
			b.WriteString("\\n")
		case ch == '\r':
			b.WriteString("\\r")
		case ch == '\t':
			b.WriteString("\\t")
		case ch == '\b':
			b.WriteString("\\b")
		case ch == '\f':
			b.WriteString("\\f")
		case ch >= 0x20 && ch <= 0x7e:
			b.WriteRune(ch)
		case ch > 0xffff:
			v := ch - 0x10000
			b.WriteString(fmt.Sprintf("\\u%x\\u%x", 0xd800+(v>>10), 0xdc00+(v&0x3ff)))
		default:
			b.WriteString(fmt.Sprintf("\\u%04x", ch))
		}
	}
	b.WriteByte('"')
	return b.String()
}

func jsonText(v V) string {
	var w func(x V) string
	w = func(x V) string {
		switch y := x.(type) {
		case nil:
			return "null"
		case bool:
			if y {
				return "true"
			}
			return "false"
		case *big.Int:
			return y.String()
		case *Dec:
			t := y.String()
			if y.isIntegral() && strings.Contains(t, "E") {
				return y.toFixed(-1, false)
			}
			return t
		case string:
			return jsonStr(y)
		case *List:
			parts := make([]string, len(y.Items))
			for i, z := range y.Items {
				parts[i] = w(z)
			}
			return "[" + strings.Join(parts, ", ") + "]"
		case *Dict:
			parts := []string{}
			for _, e := range y.entries() {
				parts = append(parts, jsonStr(e.k.(string))+": "+w(e.v))
			}
			return "{" + strings.Join(parts, ", ") + "}"
		}
		return ""
	}
	return w(jsonReady(v))
}

// ── Helpers the generated code calls ───────────────────────────────────────────────────────────────────────────

const maxFrames = 997 // as deep as the generated Python goes (recursion limit 1000, less its own frames)

// RangeInt is a whole number for counting (range, repeat).
func RangeInt(v V) int64 {
	switch x := v.(type) {
	case *big.Int:
		if !x.IsInt64() { // more than any loop can count to
			return int64(x.Sign()) * math.MaxInt64
		}
		return x.Int64()
	case bool:
		if x {
			return 1
		}
		return 0
	}
	name := "object"
	switch v.(type) {
	case *Dec:
		name = "decimal.Decimal"
	case nil:
		name = "NoneType"
	case *Money:
		name = "Money"
	case string:
		name = "str"
	}
	panic(TypeErr("'" + name + "' object cannot be interpreted as an integer"))
}

// Range is the numbers from one whole number up to (not including) another, however large they are.
type Range struct {
	N    int64 // how many
	lo   *big.Int
	from int64
	far  bool // some of them do not fit an int64
}

func RangeOf(lo, hi V) Range {
	RangeInt(lo)
	RangeInt(hi)
	a, b := asBig(lo), asBig(hi)
	n := new(big.Int).Sub(b, a)
	r := Range{N: math.MaxInt64, lo: a, from: a.Int64(), far: !a.IsInt64() || !b.IsInt64()}
	if n.IsInt64() {
		r.N = n.Int64()
	} else if n.Sign() < 0 {
		r.N = 0
	}
	return r
}

// At is the k-th number, from 0.
func (r Range) At(k int64) V {
	if r.far {
		return new(big.Int).Add(r.lo, big.NewInt(k))
	}
	return big.NewInt(r.from + k)
}

// I is a whole number from a Go number; Int from its digits.
func I(n int64) V { return big.NewInt(n) }
func Int(digits string) V {
	v, _ := new(big.Int).SetString(digits, 10)
	return v
}

// Unpack2 splits a pair into its two values, as Python's `a, b = el` does.
func Unpack2(el V) (V, V) {
	var items []V
	switch x := el.(type) {
	case *List:
		items = x.Items
	case *Tuple:
		items = x.Items
	case string:
		for _, r := range runes(x) {
			items = append(items, r)
		}
		if items == nil {
			items = []V{}
		}
	case *Dict:
		items = x.keys()
	}
	if items == nil {
		name := "object"
		switch el.(type) {
		case nil:
			name = "NoneType"
		case *big.Int:
			name = "int"
		case *Dec:
			name = "decimal.Decimal"
		case bool:
			name = "bool"
		}
		panic(TypeErr("cannot unpack non-iterable " + name + " object"))
	}
	if len(items) < 2 {
		panic(PyErr("ValueError", fmt.Sprintf("not enough values to unpack (expected 2, got %d)", len(items))))
	}
	if len(items) > 2 {
		panic(PyErr("ValueError", fmt.Sprintf("too many values to unpack (expected 2, got %d)", len(items))))
	}
	return items[0], items[1]
}

func MapItems(m V) V {
	d, ok := asMap(m)
	if !ok {
		panic(attrErr(m, "items"))
	}
	return &List{d.items()}
}
func PairsOf(c V) V {
	if d, ok := asMap(c); ok {
		return &List{d.items()}
	}
	return PyList(c)
}

func plural(n int) string {
	if n == 1 {
		return ""
	}
	return "s"
}

// IndexIn is "xs at index i": i counted from 0, checked against xs, then the position (i + 1) the lookup takes.
func IndexIn(c V, i V) V {
	p, ok := i.(*big.Int)
	if !ok {
		panic(KindMismatch("An index is a whole number, not " + describe(i) + "."))
	}
	n, what, one := -1, "list", "item"
	switch x := c.(type) {
	case *List:
		n = len(x.Items)
	case *Tuple:
		n = len(x.Items)
	case *Queue:
		n, what = x.size, "queue"
	case string:
		n, what, one = utf8.RuneCountInString(x), "text", "letter"
	}
	if n < 0 || (p.Sign() >= 0 && p.Cmp(big.NewInt(int64(n))) < 0) {
		return new(big.Int).Add(p, bigOne)
	}
	if n == 0 {
		panic(MissingValue(fmt.Sprintf("There is no index %s: the %s is empty.", p.String(), what)))
	}
	panic(MissingValue(fmt.Sprintf("There is no index %s: the %s has %d %s%s (indexes 0 to %d).", p.String(), what, n, one, plural(n), n-1)))
}

// ItemAt is "list at position": positions start at 1. dflt (optional) is given back when there is no such item.
func ItemAt(items V, position V, dflt ...V) V {
	p, ok := position.(*big.Int)
	if !ok {
		panic(KindMismatch("A position in a list is a whole number, not " + describe(position) + "."))
	}
	if q, ok := items.(*Queue); ok {
		if p.Cmp(bigOne) >= 0 && p.Cmp(big.NewInt(int64(q.size))) <= 0 {
			return q.at(int(p.Int64()) - 1)
		}
		if len(dflt) > 0 {
			return dflt[0]
		}
		panic(MissingValue(fmt.Sprintf("There is no item %s: the queue has %d item%s.", p.String(), q.size, plural(q.size))))
	}
	var list []V
	switch x := items.(type) {
	case *List:
		list = x.Items
	case *Tuple:
		list = x.Items
	default:
		name := "object"
		if items == nil {
			name = "NoneType"
		}
		panic(TypeErr("object of type '" + name + "' has no len()"))
	}
	if p.Cmp(bigOne) >= 0 && p.Cmp(big.NewInt(int64(len(list)))) <= 0 {
		return list[p.Int64()-1]
	}
	if len(dflt) > 0 {
		return dflt[0]
	}
	panic(MissingValue(fmt.Sprintf("There is no item %s: the list has %d item%s.", p.String(), len(list), plural(len(list)))))
}

func SetItem(items V, position V, value V) {
	ItemAt(items, position)
	items.(*List).Items[position.(*big.Int).Int64()-1] = value
}

func MapSet(m, k, v V) {
	switch x := m.(type) {
	case *Dict:
		x.set(k, v)
		return
	case nil:
		panic(TypeErr("'NoneType' object does not support item assignment"))
	case *List:
		SetItem(x, k, v)
		return
	case *Money:
		panic(TypeErr("'Money' object does not support item assignment"))
	}
	panic(TypeErr("'object' object does not support item assignment"))
}

func SetEntry(c, k, v V) {
	switch x := c.(type) {
	case *List:
		SetItem(x, k, v)
	case *Dict:
		x.set(k, v)
	case nil:
		panic(MissingValue("This value is nothing, so it has no entry for " + Show(k) + "."))
	default:
		panic(KindMismatch(describe(c) + " has no entries that can be changed."))
	}
}

// letterAt is word at 1: its first letter.
func letterAt(t string, position V, dflt ...V) V {
	p, ok := position.(*big.Int)
	if !ok {
		panic(KindMismatch("A position in a list is a whole number, not " + describe(position) + "."))
	}
	if p.Sign() > 0 && p.Cmp(big.NewInt(int64(len(t)))) <= 0 {
		k := p.Int64()
		for _, r := range t {
			if k--; k == 0 {
				return string(r)
			}
		}
	}
	if len(dflt) > 0 {
		return dflt[0]
	}
	n := utf8.RuneCountInString(t)
	panic(MissingValue(fmt.Sprintf("There is no item %s: the text has %d letter%s.", p.String(), n, plural(n))))
}

func Entry(c, k V, dflt ...V) V {
	switch x := c.(type) {
	case *List, *Tuple, *Queue:
		return ItemAt(c, k, dflt...)
	case string:
		return letterAt(x, k, dflt...)
	case *Dict:
		if v, ok := x.get(k); ok {
			return v
		}
		if len(dflt) > 0 {
			return dflt[0]
		}
		panic(MissingValue("There is no entry for " + Show(k) + "."))
	case nil:
		panic(MissingValue("This value is nothing, so it has no entry for " + Show(k) + "."))
	}
	panic(KindMismatch(describe(c) + " has no entries."))
}

func MapGet(m, k V, dflt ...V) V {
	switch x := m.(type) {
	case *Dict:
		if v, ok := x.get(k); ok {
			return v
		}
		if len(dflt) > 0 {
			return dflt[0]
		}
		panic(&Err{PyType: "KeyError", Message: PyStr(k), Args: []V{k}})
	case nil:
		if len(dflt) > 0 {
			panic(attrErr(m, "get"))
		}
		panic(TypeErr("'NoneType' object is not subscriptable"))
	}
	if len(dflt) > 0 {
		panic(attrErr(m, "get"))
	}
	if l, ok := m.(*List); ok {
		if i, ok := k.(*big.Int); ok {
			n := int64(len(l.Items))
			iv := i.Int64()
			if i.IsInt64() && iv >= -n && iv < n {
				if iv < 0 {
					iv += n
				}
				return l.Items[iv]
			}
		}
		panic(PyErr("IndexError", "list index out of range"))
	}
	if _, ok := m.(*Money); ok {
		panic(TypeErr("'Money' object is not subscriptable"))
	}
	panic(TypeErr("'object' object is not subscriptable"))
}

// GetAttr is obj.name for a record field (a Python attribute), or Money's amount.
func GetAttr(obj V, name string) V {
	if r, ok := obj.(*Record); ok {
		if v, ok := r.F[name]; ok {
			return v
		}
	}
	if m, ok := obj.(*Money); ok && name == "amount" {
		return m.Amount
	}
	panic(attrErr(obj, name))
}

func fieldNames(key string) []string {
	lower := strings.ToLower(key)
	plain := strings.ReplaceAll(lower, " ", "_")
	return []string{key, strings.ReplaceAll(key, " ", "_"), lower, plain, plain + "_"}
}

// The calendar: the same one before and after 1582, years 1 to 9999.
func dateFor(v V, what string) *Date {
	d, ok := v.(*Date)
	if !ok {
		panic(KindMismatch(what + ", but this is " + describe(v) + "."))
	}
	return d
}

func dayOf(d *Date) time.Time { return time.Date(d.Y, time.Month(d.M), d.D, 0, 0, 0, 0, time.UTC) }

// MovedDate is 3 days after due. A month or a year later is the same day of the month, or the month's last day when it is shorter.
func MovedDate(n, step, way, date V) V {
	unit, where := step.(string), way.(string)
	what := "\"" + unit + "s " + where + "\""
	count := wholeFor(n, what+" moves by")
	d := dateFor(date, what+" needs a date")
	if new(big.Int).Abs(count).Cmp(big.NewInt(4000000)) <= 0 {
		by := int(count.Int64())
		if where == "before" {
			by = -by
		}
		var to time.Time
		if unit == "day" || unit == "week" {
			if unit == "week" {
				by *= 7
			}
			to = dayOf(d).AddDate(0, 0, by)
		} else {
			if unit == "year" {
				by *= 12
			}
			first := time.Date(d.Y, time.Month(d.M), 1, 0, 0, 0, 0, time.UTC).AddDate(0, by, 0)
			day, last := d.D, first.AddDate(0, 1, -1).Day()
			if day > last {
				day = last
			}
			to = first.AddDate(0, 0, day-1)
		}
		if to.Year() >= 1 && to.Year() <= 9999 {
			return &Date{to.Year(), int(to.Month()), to.Day()}
		}
	}
	if count.Cmp(bigOne) != 0 {
		unit += "s"
	}
	panic(ConversionFailed(count.String() + " " + unit + " " + where + " " + d.iso() + " is outside the calendar (the years 1 to 9999)."))
}

// DaysFrom counts the days from start to due: below 0 when due is earlier.
func DaysFrom(a, b V) V {
	what := "\"days from … to …\" needs two dates"
	from := dateFor(a, what)
	return big.NewInt((dayOf(dateFor(b, what)).Unix() - dayOf(from).Unix()) / 86400)
}

func GetField(obj V, key string) V {
	if at, ok := obj.(*Date); ok {
		switch strings.ToLower(key) {
		case "day":
			return big.NewInt(int64(at.D))
		case "month":
			return big.NewInt(int64(at.M))
		case "year":
			return big.NewInt(int64(at.Y))
		case "weekday":
			return dayOf(at).Weekday().String()
		}
	}
	if obj == nil {
		panic(MissingValue("This value is nothing, so it has no " + key + "."))
	}
	names := fieldNames(key)
	if d, ok := obj.(*Dict); ok {
		for _, k := range names {
			if v, ok := d.get(k); ok {
				return v
			}
		}
		for _, e := range d.entries() {
			if strings.ToLower(pyStrip(PyStr(e.k))) == strings.ToLower(key) {
				return e.v
			}
		}
		ks := []string{}
		for _, k := range d.keys() {
			ks = append(ks, PyStr(k))
		}
		panic(MissingValue("There is no field \"" + key + "\". Fields here: " + strings.Join(ks, ", ") + "."))
	}
	for _, k := range names {
		if r, ok := obj.(*Record); ok {
			if v, ok := r.F[k]; ok {
				return v
			}
		}
		if m, ok := obj.(*Money); ok && k == "amount" {
			return m.Amount
		}
	}
	panic(MissingValue(describe(obj) + " has no field \"" + key + "\"."))
}

// SetAttr is obj.name = value: a record's Never rules run first, as its __setattr__ does.
func SetAttr(obj V, name string, value V) {
	if r, ok := obj.(*Record); ok {
		for _, rule := range r.Cls.Rules[name] {
			Never(rule.Cond(value), rule.Text, rule.Line, value)
		}
		r.F[name] = value
		return
	}
	if _, ok := obj.(*Money); ok {
		panic(PyErr("AttributeError", "Money cannot be changed; make new money instead."))
	}
	panic(attrErr(obj, name))
}

func SetField(obj V, key string, value V) {
	if d, ok := obj.(*Dict); ok {
		d.set(key, value)
		return
	}
	for _, k := range fieldNames(key) {
		if r, ok := obj.(*Record); ok {
			if _, has := r.F[k]; has {
				if k == "which" && r.Cls.Alts != nil {
					panic(KindMismatch("Which alternative a " + r.Cls.Py + " is can't be changed."))
				}
				SetAttr(obj, k, value)
				return
			}
		}
	}
	panic(MissingValue(describe(obj) + " has no field \"" + key + "\"."))
}

func AddTo(target, value V) V {
	if l, ok := target.(*List); ok {
		l.Items = append(l.Items, value)
		return l
	}
	if q, ok := target.(*Queue); ok {
		q.addLast(value)
		return q
	}
	if d, ok := target.(*Dict); ok && d.IsSet {
		d.set(value, true)
		return d
	}
	return Add(target, value)
}

// CopyList: a new list with the same items (a watched list is changed on a copy).
func CopyList(target V) V {
	l, ok := target.(*List)
	if !ok {
		panic(attrErr(target, "append"))
	}
	return &List{append([]V(nil), l.Items...)}
}
func AppendTo(target, value V) {
	l, ok := target.(*List)
	if !ok {
		panic(attrErr(target, "append"))
	}
	l.Items = append(l.Items, value)
}
func RemoveFrom(target, value V) {
	if d, ok := target.(*Dict); ok {
		if !d.has(value) {
			if d.IsSet {
				panic(MissingValue(Show(value) + " is not in the set, so it can't be removed."))
			}
			panic(MissingValue("There is no entry for " + Show(value) + " to remove."))
		}
		d.del(value)
		return
	}
	if !contains(target, value) {
		panic(MissingValue(Show(value) + " is not in the list, so it can't be removed."))
	}
	l, ok := target.(*List)
	if !ok {
		panic(attrErr(target, "remove"))
	}
	for i, x := range l.Items {
		if sameRef(x, value) || Eq(x, value) {
			l.take(i)
			return
		}
	}
}
func SortInPlace(target V, key func(V) V, desc bool) {
	l, ok := target.(*List)
	if !ok {
		panic(attrErr(target, "sort"))
	}
	l.Items = pySort(l.Items, key, desc)
}
func ReverseInPlace(target V) {
	l, ok := target.(*List)
	if !ok {
		panic(attrErr(target, "reverse"))
	}
	for i, j := 0, len(l.Items)-1; i < j; i, j = i+1, j-1 {
		l.Items[i], l.Items[j] = l.Items[j], l.Items[i]
	}
}

// Kind makes a kind of record.
func Kind(py string, fields []Field, rules map[string][]Rule) *RecordKind {
	if rules == nil {
		rules = map[string][]Rule{}
	}
	return &RecordKind{py, fields, rules, nil}
}

// KindWithAlts is a data type with alternatives.
func KindWithAlts(py string, fields []Field, alts []Alt) *RecordKind {
	kind := Kind(py, fields, nil)
	kind.Alts = alts
	return kind
}

// Pair is a field given when a record is made.
type Pair struct {
	Py string
	V  V
}

// NewRecord makes a record: the fields it is given, the others defaulted; each set through its Never rules.
func NewRecord(cls *RecordKind, given ...Pair) V {
	g := map[string]V{}
	for _, p := range given {
		g[p.Py] = p.V
	}
	missing := []string{}
	for _, f := range cls.Fields {
		if _, ok := g[f.Py]; !ok && f.Kind != "optional" && f.Kind != "list" && f.Kind != "map" {
			missing = append(missing, "'"+f.Py+"'")
		}
	}
	if len(missing) > 0 {
		sep := ", "
		if len(missing) == 2 {
			sep = " and "
		}
		panic(TypeErr(fmt.Sprintf("%s.__init__() missing %d required keyword-only argument%s: %s", cls.Py, len(missing), plural(len(missing)), strings.Join(missing, sep))))
	}
	rec := &Record{Cls: cls, F: map[string]V{}}
	for _, f := range cls.Fields {
		v, ok := g[f.Py]
		if !ok {
			switch f.Kind {
			case "optional":
				v = nil
			case "list":
				v = &List{[]V{}}
			default:
				v = newDict()
			}
		}
		SetAttr(rec, f.Py, v)
	}
	return rec
}

// Never is never(cond, text, rule, value): a broken Never rule stops the program.
func Never(cond V, text string, line int, value V) {
	if Truthy(cond) {
		panic(RuleBroken(fmt.Sprintf("%s (the rule on line %d), but the value is %s.", text, line, Show(value))))
	}
}

// ApplyOp is an operation written as words: the sum of, the first of, the words of, ...
func ApplyOp(op string, a V) V {
	switch op {
	case "sum":
		return totalOf(readItems(a))
	case "average":
		items := readItems(a)
		if len(items) == 0 {
			panic(MissingValue("I can't take the average of an empty list."))
		}
		return Divide(totalOf(items), big.NewInt(int64(len(items))))
	case "count", "length":
		return PyLen(a)
	case "min", "max":
		items := readItems(a)
		if len(items) == 0 {
			if op == "min" {
				panic(MissingValue("An empty list has no smallest item."))
			}
			panic(MissingValue("An empty list has no largest item."))
		}
		best := items[0]
		cmp := "<"
		if op == "max" {
			cmp = ">"
		}
		for _, x := range items[1:] {
			if Compare(cmp, x, best) {
				best = x
			}
		}
		return best
	case "first", "last":
		if q, ok := a.(*Queue); ok {
			if q.size == 0 {
				panic(MissingValue("An empty queue has no " + op + " item."))
			}
			if op == "first" {
				return q.at(0)
			}
			return q.at(q.size - 1)
		}
		items := readItems(a)
		if len(items) == 0 {
			panic(MissingValue("An empty list has no " + op + " item."))
		}
		if op == "first" {
			return items[0]
		}
		return items[len(items)-1]
	case "words":
		out := []V{}
		for _, p := range pySplit(PyStr(a)) {
			if w := stripPunct(p.(string)); w != "" {
				out = append(out, w)
			}
		}
		return &List{out}
	case "lines":
		return &List{splitLines(strMethod(a, "splitlines"))}
	case "lowercase":
		return pyLower(strMethod(a, "lower"))
	case "uppercase":
		return pyUpper(strMethod(a, "upper"))
	case "trimmed":
		return pyStrip(strMethod(a, "strip"))
	case "parts":
		return &List{pySplit(textOf(a, "\"the parts of\""))}
	case "abs":
		if m, ok := a.(*Money); ok {
			return &Money{m.Amount.abs()}
		}
		if _, ok := a.(bool); ok || !isNumber(a) {
			panic(KindMismatch("\"the absolute value of\" needs a number or money, but it is " + describe(a) + "."))
		}
		if n, ok := a.(*big.Int); ok {
			return new(big.Int).Abs(n)
		}
		return a.(*Dec).abs()
	case "jsonText":
		return jsonText(a)
	case "jsonData":
		return jsonParse(textOf(a, "\"the JSON data in\""))
	case "keys":
		d, ok := a.(*Dict)
		if !ok {
			panic(attrErr(a, "keys"))
		}
		return &List{d.keys()}
	case "values":
		d, ok := a.(*Dict)
		if !ok {
			panic(attrErr(a, "values"))
		}
		return &List{d.values()}
	case "code":
		t := textOf(a, "\"the code of\"")
		if utf8.RuneCountInString(t) != 1 {
			panic(KindMismatch("\"the code of\" needs one letter, but it is " + describe(a) + "."))
		}
		r, _ := utf8.DecodeRuneInString(t)
		return big.NewInt(int64(r))
	case "character":
		n, ok := a.(*big.Int)
		if !ok || n.Sign() < 0 || !n.IsInt64() || !utf8.ValidRune(rune(minInt64(n.Int64(), utf8.MaxRune+1))) {
			panic(KindMismatch("\"the character of\" needs a letter's number, but it is " + describe(a) + "."))
		}
		return string(rune(n.Int64()))
	case "gcd":
		g := new(big.Int)
		for _, x := range readItems(a) {
			n, ok := x.(*big.Int)
			if !ok {
				panic(KindMismatch("\"the greatest common divisor of\" needs whole numbers, but one is " + describe(x) + "."))
			}
			y := new(big.Int).Abs(n)
			for y.Sign() != 0 {
				g, y = y, new(big.Int).Mod(g, y)
			}
		}
		return g
	case "binaryText":
		n, ok := a.(*big.Int)
		if !ok {
			panic(KindMismatch("\"the binary text of\" needs a whole number, but it is " + describe(a) + "."))
		}
		return n.Text(2)
	}
	panic(PyErr("NameError", "name '"+op+"' is not defined"))
}

// pyLower / pyUpper: Unicode case mapping, with the special cases JavaScript and Python share.
func pyLower(s string) string {
	var b strings.Builder
	rs := []rune(s)
	for i, r := range rs {
		if r == 'İ' {
			b.WriteString("i̇")
			continue
		}
		if r == 'Σ' && finalSigma(rs, i) {
			b.WriteRune('ς')
			continue
		}
		b.WriteRune(unicode.ToLower(r))
	}
	return b.String()
}

// finalSigma: Unicode's Final_Sigma rule, as Python and JavaScript apply it: a cased letter comes before (skipping
// case-ignorable characters) and none comes after.
func finalSigma(rs []rune, i int) bool {
	cased := func(r rune) bool { return unicode.IsUpper(r) || unicode.IsLower(r) || unicode.IsTitle(r) }
	ignorable := func(r rune) bool {
		return unicode.In(r, unicode.Mn, unicode.Me, unicode.Cf, unicode.Lm, unicode.Sk) || r == '\'' || r == '.' || r == ':' || r == '’' || r == '·'
	}
	before := false
	for j := i - 1; j >= 0; j-- {
		if ignorable(rs[j]) {
			continue
		}
		before = cased(rs[j])
		break
	}
	if !before {
		return false
	}
	for j := i + 1; j < len(rs); j++ {
		if ignorable(rs[j]) {
			continue
		}
		return !cased(rs[j])
	}
	return true
}

// upperLong is the letters whose uppercase is more than one letter (Unicode's SpecialCasing): each, then its uppercase.
var upperLong = func() map[rune]string {
	m := map[rune]string{}
	for _, w := range strings.Fields("\u00dfSS \u0149\u02bcN \u01f0J\u030c \u0390\u0399\u0308\u0301 \u03b0\u03a5\u0308\u0301 \u0587\u0535\u0552 \u1e96H\u0331 \u1e97T\u0308 \u1e98W\u030a \u1e99Y\u030a \u1e9aA\u02be \u1f50\u03a5\u0313 \u1f52\u03a5\u0313\u0300 \u1f54\u03a5\u0313\u0301 \u1f56\u03a5\u0313\u0342 \u1f80\u1f08\u0399 \u1f81\u1f09\u0399 \u1f82\u1f0a\u0399 \u1f83\u1f0b\u0399 \u1f84\u1f0c\u0399 \u1f85\u1f0d\u0399 \u1f86\u1f0e\u0399 \u1f87\u1f0f\u0399 \u1f88\u1f08\u0399 \u1f89\u1f09\u0399 \u1f8a\u1f0a\u0399 \u1f8b\u1f0b\u0399 \u1f8c\u1f0c\u0399 \u1f8d\u1f0d\u0399 \u1f8e\u1f0e\u0399 \u1f8f\u1f0f\u0399 \u1f90\u1f28\u0399 \u1f91\u1f29\u0399 \u1f92\u1f2a\u0399 \u1f93\u1f2b\u0399 \u1f94\u1f2c\u0399 \u1f95\u1f2d\u0399 \u1f96\u1f2e\u0399 \u1f97\u1f2f\u0399 \u1f98\u1f28\u0399 \u1f99\u1f29\u0399 \u1f9a\u1f2a\u0399 \u1f9b\u1f2b\u0399 \u1f9c\u1f2c\u0399 \u1f9d\u1f2d\u0399 \u1f9e\u1f2e\u0399 \u1f9f\u1f2f\u0399 \u1fa0\u1f68\u0399 \u1fa1\u1f69\u0399 \u1fa2\u1f6a\u0399 \u1fa3\u1f6b\u0399 \u1fa4\u1f6c\u0399 \u1fa5\u1f6d\u0399 \u1fa6\u1f6e\u0399 \u1fa7\u1f6f\u0399 \u1fa8\u1f68\u0399 \u1fa9\u1f69\u0399 \u1faa\u1f6a\u0399 \u1fab\u1f6b\u0399 \u1fac\u1f6c\u0399 \u1fad\u1f6d\u0399 \u1fae\u1f6e\u0399 \u1faf\u1f6f\u0399 \u1fb2\u1fba\u0399 \u1fb3\u0391\u0399 \u1fb4\u0386\u0399 \u1fb6\u0391\u0342 \u1fb7\u0391\u0342\u0399 \u1fbc\u0391\u0399 \u1fc2\u1fca\u0399 \u1fc3\u0397\u0399 \u1fc4\u0389\u0399 \u1fc6\u0397\u0342 \u1fc7\u0397\u0342\u0399 \u1fcc\u0397\u0399 \u1fd2\u0399\u0308\u0300 \u1fd3\u0399\u0308\u0301 \u1fd6\u0399\u0342 \u1fd7\u0399\u0308\u0342 \u1fe2\u03a5\u0308\u0300 \u1fe3\u03a5\u0308\u0301 \u1fe4\u03a1\u0313 \u1fe6\u03a5\u0342 \u1fe7\u03a5\u0308\u0342 \u1ff2\u1ffa\u0399 \u1ff3\u03a9\u0399 \u1ff4\u038f\u0399 \u1ff6\u03a9\u0342 \u1ff7\u03a9\u0342\u0399 \u1ffc\u03a9\u0399 \ufb00FF \ufb01FI \ufb02FL \ufb03FFI \ufb04FFL \ufb05ST \ufb06ST \ufb13\u0544\u0546 \ufb14\u0544\u0535 \ufb15\u0544\u053b \ufb16\u054e\u0546 \ufb17\u0544\u053d") {
		r, n := utf8.DecodeRuneInString(w)
		m[r] = w[n:]
	}
	return m
}()

func pyUpper(s string) string {
	var b strings.Builder
	for _, r := range s {
		if t, ok := upperLong[r]; ok {
			b.WriteString(t)
		} else {
			b.WriteRune(unicode.ToUpper(r))
		}
	}
	return b.String()
}

// Affix is "starts with" / "ends with": both sides must be text.
func Affix(t, a V, end bool) bool {
	what := "\"starts with\""
	if end {
		what = "\"ends with\""
	}
	ts := textOf(t, what)
	as := textOf(a, what)
	if end {
		return strings.HasSuffix(ts, as)
	}
	return strings.HasPrefix(ts, as)
}

// Between is lo <= v <= hi, the way Python chains it: hi is worked out only when the first part holds.
func Between(lo, v V, hi func() V) bool {
	if !Compare("<=", lo, v) {
		return false
	}
	return Compare("<=", v, hi())
}

// IsIn is `item in container`, with the item worked out first (as Python does).
func IsIn(item, container V) bool { return contains(container, item) }

// ReadText reads a file the program names, from the folder it runs in.
func ReadText(path V) V {
	p, ok := path.(string)
	if !ok {
		name := "object"
		if path == nil {
			name = "NoneType"
		}
		panic(TypeErr("expected str, bytes or os.PathLike object, not " + name))
	}
	wd, _ := os.Getwd()
	full := p
	if !filepath.IsAbs(p) {
		full = filepath.Join(wd, p)
	}
	st, err := os.Stat(full)
	if err != nil {
		if os.IsNotExist(err) {
			panic(MissingValue("There is no file \"" + p + "\" (looked in the folder the program runs in)."))
		}
		panic(PyErr("OSError", err.Error()))
	}
	if st.IsDir() {
		panic(MissingValue("\"" + p + "\" is a folder, not a file. Read a file inside it, like \"" + strings.TrimRight(p, "/\\") + "/name.txt\"."))
	}
	data, err := os.ReadFile(full)
	if err != nil {
		panic(PyErr("OSError", err.Error()))
	}
	return string(data)
}

// openFile is a file opened in a block: Open file "log.txt" to write as log. Closed once: by Close, by who it was
// handed to, or when its block ends.
type openFile struct {
	path string
	f    *os.File
	r    *bufio.Reader
	open bool
}

func inUse(v V) *openFile {
	o := v.(*openFile)
	if !o.open {
		panic(KindMismatch("The file \"" + o.path + "\" is already closed."))
	}
	return o
}

// OpenFile opens a file to read or to write.
func OpenFile(path V, mode V) V {
	p, ok := path.(string)
	if !ok {
		name := "object"
		if path == nil {
			name = "NoneType"
		}
		panic(TypeErr("expected str, bytes or os.PathLike object, not " + name))
	}
	read := mode == "read"
	if st, err := os.Stat(p); err == nil && st.IsDir() {
		if read {
			panic(MissingValue("\"" + p + "\" is a folder, not a file. Read a file inside it, like \"" + strings.TrimRight(p, "/\\") + "/name.txt\"."))
		}
		panic(MissingValue("\"" + p + "\" is a folder, so it can't be written as a file."))
	}
	var f *os.File
	var err error
	if read {
		f, err = os.Open(p)
	} else {
		f, err = os.Create(p)
	}
	if err != nil {
		if os.IsNotExist(err) {
			if read {
				panic(MissingValue("There is no file \"" + p + "\" (looked in the folder the program runs in)."))
			}
			panic(MissingValue("\"" + p + "\" can't be written: there is no such folder."))
		}
		panic(PyErr("OSError", err.Error()))
	}
	return &openFile{path: p, f: f, r: bufio.NewReader(f), open: true}
}

// NextLine is the next line of an open file, or nothing after the last one.
func NextLine(file V) V {
	o := inUse(file)
	line, err := o.r.ReadString('\n')
	if err != nil && err != io.EOF {
		panic(PyErr("OSError", err.Error()))
	}
	if line == "" {
		return nil
	}
	return strings.ToValidUTF8(strings.TrimSuffix(strings.TrimSuffix(line, "\n"), "\r"), "\uFFFD")
}

// WriteLine writes one line to an open file.
func WriteLine(file V, v V) V {
	o := inUse(file)
	if _, err := o.f.WriteString(Show(v) + "\n"); err != nil {
		panic(PyErr("OSError", err.Error()))
	}
	return nil
}

// CloseFile closes an open file.
func CloseFile(file V) V {
	o := inUse(file)
	o.open = false
	if err := o.f.Close(); err != nil {
		panic(PyErr("OSError", err.Error()))
	}
	return nil
}

// CloseAfter is the end of the block. After a problem (failed), that problem is told, not one from closing.
func CloseAfter(file V, failed bool) {
	if !file.(*openFile).open {
		return
	}
	if err := Try(func() { CloseFile(file) }); err != nil && !failed {
		panic(err)
	}
}

// Try runs `run`; a Thunder or Python error it raises is given back (anything else goes on).
func Try(run func()) (failure *Err) {
	defer func() {
		if r := recover(); r != nil {
			failure = AsPyErr(r)
		}
	}()
	run()
	return nil
}

// ExpectTrue / ExpectFailure / ExpectValue: the checks, the way thunder_runtime.py's expect_* do them.
func ExpectTrue(v V, text string) {
	if b, ok := v.(bool); !ok || !b {
		panic(ExpectationFailed(text + ", but it was not true."))
	}
}

func ExpectFailure(run func(), text string, msg V) {
	if err := Try(run); err != nil {
		if msg != nil {
			m, ok := msg.(string)
			if !ok {
				name := "object"
				if isInt(msg) {
					name = "int"
				}
				panic(TypeErr("'in <string>' requires string as left operand, not " + name))
			}
			if why := Explain(err); !strings.Contains(why, m) {
				panic(ExpectationFailed(text + ", but it failed with \"" + why + "\"."))
			}
		}
		return
	}
	panic(ExpectationFailed(text + ", but it did not fail."))
}

var checks = map[string]func(a, b V) bool{
	"is":          func(a, b V) bool { return Eq(a, b) },
	"is not":      func(a, b V) bool { return !Eq(a, b) },
	"at least":    func(a, b V) bool { return Compare(">=", a, b) },
	"at most":     func(a, b V) bool { return Compare("<=", a, b) },
	"more than":   func(a, b V) bool { return Compare(">", a, b) },
	"less than":   func(a, b V) bool { return Compare("<", a, b) },
	"nothing":     func(a, b V) bool { return a == nil },
	"not nothing": func(a, b V) bool { return a != nil },
	"empty":       func(a, b V) bool { return Eq(PyLen(a), bigZero) },
	"positive":    func(a, b V) bool { return Compare(">", a, bigZero) },
	"negative":    func(a, b V) bool { return Compare("<", a, bigZero) },
	"zero":        func(a, b V) bool { return Eq(a, bigZero) },
	"between": func(a, b V) bool {
		lh := b.(*List).Items
		return Compare("<=", lh[0], a) && Compare("<=", a, lh[1])
	},
	"in":       func(a, b V) bool { return contains(b, a) },
	"contains": func(a, b V) bool { return contains(a, b) },
}

func ExpectValue(actual V, full, op string, want V, text string) {
	var ok bool
	if known, has := checks[full]; has {
		ok = known(actual, want)
	} else {
		ok = !checks[op](actual, want)
	}
	if !ok {
		panic(ExpectationFailed(text + ", but it was " + Show(actual) + "."))
	}
}

func describeError(e *Err) string {
	where := e.Where
	message := Explain(e)
	code := codeOf(e)
	if code == "TC508" && !e.Thunder {
		message = "Python code used by this line failed: " + message
	}
	place := "In the program"
	if len(where) > 0 {
		inner := where[len(where)-1]
		place = fmt.Sprintf("%s, line %d", inner.File, inner.Line)
		if len(where) > 1 {
			callers := []string{}
			for i := len(where) - 2; i >= 0; i-- {
				callers = append(callers, strconv.Itoa(where[i].Line))
			}
			place += " (reached from " + callerChain(callers) + ")"
		}
	}
	return place + ": " + message + "  [" + code + "]"
}

// Values the generated code writes literally.
func D(text string) V { return ParseDec(text) }
func M(text string) V { return moneyOf(text) }
func Today() V        { t := time.Now(); return &Date{t.Year(), int(t.Month()), t.Day()} }
func DateOf(text string) V {
	d := parseDate(text)
	if d == nil {
		panic(ConversionFailed(describe(text) + " is not a date (write it as YYYY-MM-DD)."))
	}
	return d
}

// isNumberText: digits (1234, 1_234), or groups of three with commas (1,234 and 12,345,678), then decimals after a
// point. A comma anywhere else ("1,23", "1.234,5") is not read: dropping it would give a different number than the
// one written.
func isNumberText(s string) bool {
	digit := func(k int) bool { return k < len(s) && s[k] >= '0' && s[k] <= '9' }
	i := 0
	if i < len(s) && (s[i] == '+' || s[i] == '-') {
		i = 1
	}
	if !digit(i) {
		return false
	}
	first := i
	for digit(i) {
		i++
	}
	if i < len(s) && s[i] == ',' {
		if s[first] == '0' || i-first > 3 {
			return false
		}
		for i < len(s) && s[i] == ',' {
			if !digit(i+1) || !digit(i+2) || !digit(i+3) || digit(i+4) {
				return false
			}
			i += 4
		}
	} else {
		for i < len(s) && (digit(i) || s[i] == '_') {
			i++
		}
	}
	if i == len(s) {
		return true
	}
	if s[i] != '.' || !digit(i+1) {
		return false
	}
	i++
	for digit(i) {
		i++
	}
	return i == len(s)
}

const commaHintText = " Write a comma only between groups of three digits (1,234), and a point before the decimals (12.5)."

func commaHint(s string) string {
	if strings.Contains(s, ",") {
		return commaHintText
	}
	return ""
}

func ToNumber(x V) V {
	if isNumber(x) {
		return x
	}
	if m, ok := x.(*Money); ok {
		return m.Amount
	}
	if s, ok := x.(string); ok {
		t := pyStrip(s)
		if isNumberText(t) {
			digits := strings.ReplaceAll(strings.ReplaceAll(t, ",", ""), "_", "")
			if strings.Contains(t, ".") {
				return ParseDec(digits)
			}
			v, _ := new(big.Int).SetString(strings.TrimPrefix(digits, "+"), 10)
			return v
		}
		panic(ConversionFailed(describe(x) + " is not a number." + commaHint(s)))
	}
	panic(ConversionFailed(describe(x) + " is not a number."))
}

func ToWhole(x V) V {
	n := ToNumber(x)
	if i, ok := n.(*big.Int); ok {
		return i
	}
	d := n.(*Dec)
	if d.isIntegral() {
		return d.toBigInt()
	}
	panic(ConversionFailed(Show(d) + " is not a whole number."))
}

func ToMoney(x V) V {
	if m, ok := x.(*Money); ok {
		return m
	}
	if s, ok := x.(string); ok {
		t := pyStrip(s)
		negative := strings.HasPrefix(t, "-")
		t = strings.TrimLeft(t, "-")
		t = strings.TrimLeft(t, "$")
		if isNumberText(t) {
			t = strings.ReplaceAll(t, ",", "")
			if negative {
				t = "-" + t
			}
			return moneyOf(t)
		}
		panic(ConversionFailed(describe(x) + " is not an amount of money." + commaHint(s)))
	}
	return &Money{toDec(ToNumber(x))}
}

func ToYesNo(x V) V {
	if b, ok := x.(bool); ok {
		return b
	}
	if s, ok := x.(string); ok {
		t := strings.ToLower(pyStrip(s))
		if t == "yes" || t == "true" {
			return true
		}
		if t == "no" || t == "false" {
			return false
		}
	}
	panic(ConversionFailed(describe(x) + " is not yes or no."))
}

func ToDate(x V) V {
	if d, ok := x.(*Date); ok {
		return d
	}
	if d := parseDate(pyStrip(PyStr(x))); d != nil {
		return d
	}
	panic(ConversionFailed(describe(x) + " is not a date (write it as YYYY-MM-DD)."))
}

func totalOf(items []V) V {
	if len(items) == 0 {
		return big.NewInt(0)
	}
	result := items[0]
	for _, x := range items[1:] {
		result = Add(result, x)
	}
	return result
}

func textOf(v V, what string) string {
	s, ok := v.(string)
	if !ok {
		panic(KindMismatch(what + " needs text, but it is " + describe(v) + "."))
	}
	return s
}

func Joined(items, sep V) V {
	sp := textOf(sep, "\"joined with\"")
	out := []string{}
	for i, x := range iterItems(items) {
		s, ok := x.(string)
		if !ok {
			panic(KindMismatch(fmt.Sprintf("\"joined with\" joins text, but item %d is %s. Turn it into text first.", i+1, describe(x))))
		}
		out = append(out, s)
	}
	return strings.Join(out, sp)
}

func SplitAt(text, sep V) V {
	sp := textOf(sep, "\"split at\"")
	if sp == "" {
		panic(KindMismatch("\"split at\" needs something to split at, not empty text."))
	}
	parts := strings.Split(textOf(text, "\"split at\""), sp)
	out := make([]V, len(parts))
	for i, p := range parts {
		out[i] = p
	}
	return &List{out}
}

func Replacing(text, old, nw V) V {
	o := textOf(old, "\"replacing\"")
	if o == "" {
		panic(KindMismatch("\"replacing\" needs something to replace, not empty text."))
	}
	t := textOf(text, "\"replacing\"")
	return strings.ReplaceAll(t, o, textOf(nw, "\"replacing … with\""))
}

const punct = ".,;:!?\"'()[]{}<>“”‘’…-"

func stripPunct(w string) string {
	rs := []rune(w)
	i, j := 0, len(rs)
	for i < j && strings.ContainsRune(punct, rs[i]) {
		i++
	}
	for j > i && strings.ContainsRune(punct, rs[j-1]) {
		j--
	}
	return string(rs[i:j])
}

// Filter / Pick: "where" and "from" over a list (items read as Python's comprehension does).
func Filter(list V, keep func(item V) bool) V {
	out := []V{}
	for _, x := range iterItems(list) {
		if keep(x) {
			out = append(out, x)
		}
	}
	return &List{out}
}
func Pick(list V, get func(item V) V) V {
	items := iterItems(list)
	out := make([]V, len(items))
	for i, x := range items {
		out[i] = get(x)
	}
	return &List{out}
}

// EntryAt is one item of a map's entry (0: the key, 1: the value), for sorting a map.
func EntryAt(entry V, k int) V { return entry.(*Tuple).Items[k] }

// Cmp / IsNothing / Not / And: small helpers for the generated conditions.
func Cmp(op string, a, b V) V { return Compare(op, a, b) }
func IsNothing(v V) bool      { return v == nil }
func EqLen0(v V) V            { return Eq(PyLen(v), bigZero) }

// When is "a when cond otherwise b": only the one it gives is worked out.
func When(cond bool, yes, no func() V) V {
	if cond {
		return yes()
	}
	return no()
}

// ── Parts of lists, taking and putting items, sets, and whole-number work ──────────────────────────────────────
// Positions start at 1. Every runtime has these functions, with the same words when something is wrong.

func wholeFor(v V, what string) *big.Int {
	n, ok := v.(*big.Int)
	if !ok {
		panic(KindMismatch(what + " a whole number, not " + describe(v) + "."))
	}
	return n
}

func changeable(v V, what string) *List {
	l, ok := v.(*List)
	if !ok {
		panic(KindMismatch(what + " a list, but it is " + describe(v) + "."))
	}
	return l
}

// within is n as a Go number, kept between lo and hi.
func within(n *big.Int, lo, hi int) int {
	if n.Cmp(big.NewInt(int64(lo))) < 0 {
		return lo
	}
	if n.Cmp(big.NewInt(int64(hi))) > 0 {
		return hi
	}
	return int(n.Int64())
}

// sliced is items lo to hi (nil: to the end) of a list or text: what is there.
func sliced(v V, lo, hi *big.Int, what string) V {
	var items []V
	text, isText := v.(string)
	n := 0
	switch x := v.(type) {
	case string:
		n = utf8.RuneCountInString(x)
	case *List:
		items, n = x.Items, len(x.Items)
	case *Tuple:
		items, n = x.Items, len(x.Items)
	default:
		panic(KindMismatch(what + " a list or text, but it is " + describe(v) + "."))
	}
	from, to := within(lo, 1, n+1)-1, n
	if hi != nil {
		to = within(hi, 0, n)
	}
	if to < from {
		to = from
	}
	if !isText {
		return &List{append([]V{}, items[from:to]...)}
	}
	if n == len(text) { // every letter is one byte
		return text[from:to]
	}
	a, b, k := len(text), len(text), 0
	for i := range text {
		if k == from {
			a = i
		}
		if k == to {
			b = i
			break
		}
		k++
	}
	return text[a:b]
}

// Slice is items lo to hi of a list or text (hi nothing: to the end).
func Slice(lo, hi, v V) V {
	a := wholeFor(lo, "\"items … to … of\" starts at")
	var b *big.Int
	if hi != nil {
		b = wholeFor(hi, "\"items … to … of\" ends at")
	}
	return sliced(v, a, b, "\"items … to … of\" needs")
}

// FirstOf is the first n of a list or text.
func FirstOf(n, v V) V {
	return sliced(v, bigOne, wholeFor(n, "\"the first … of\" takes"), "\"the first … of\" needs")
}

// LastOf is the last n of a list or text.
func LastOf(n, v V) V {
	k := wholeFor(n, "\"the last … of\" takes")
	if k.Sign() <= 0 {
		return sliced(v, bigOne, bigZero, "\"the last … of\" needs")
	}
	from := new(big.Int).Sub(PyLen(v).(*big.Int), k)
	return sliced(v, from.Add(from, bigOne), nil, "\"the last … of\" needs")
}

// Reversed is a new list or text, last item first.
func Reversed(v V) V {
	if s, ok := v.(string); ok {
		rs := []rune(s)
		for i, j := 0, len(rs)-1; i < j; i, j = i+1, j-1 {
			rs[i], rs[j] = rs[j], rs[i]
		}
		return string(rs)
	}
	items := readItems(v)
	out := make([]V, len(items))
	for i, x := range items {
		out[len(items)-1-i] = x
	}
	return &List{out}
}

// Numbered is each item with its number: (1, first), (2, second), …
func Numbered(v, start V) V {
	n := wholeFor(start, "\"numbered from\" starts at")
	items := readItems(v)
	out := make([]V, len(items))
	for i, x := range items {
		out[i] = &List{[]V{new(big.Int).Add(n, big.NewInt(int64(i))), x}}
	}
	return &List{out}
}

// Paired is two lists side by side, as long as the shorter one.
func Paired(a, b V) V {
	x := readItems(a)
	y := readItems(b)
	out := make([]V, minInt(len(x), len(y)))
	for i := range out {
		out[i] = &List{[]V{x[i], y[i]}}
	}
	return &List{out}
}

// Counted is the whole numbers from lo to hi, by steps of by, up or down.
func Counted(lo, hi, by, down V) V {
	for _, v := range []V{lo, hi, by} {
		wholeFor(v, "\"from … to … by\" counts with")
	}
	i, end, step := lo.(*big.Int), hi.(*big.Int), by.(*big.Int)
	if step.Sign() < 1 {
		panic(KindMismatch("\"by\" needs a whole number of at least 1, not " + step.String() + "."))
	}
	past := 1
	if Truthy(down) {
		past, step = -1, new(big.Int).Neg(step)
	}
	out := []V{}
	for i.Cmp(end) != past {
		out = append(out, i)
		i = new(big.Int).Add(i, step)
	}
	return &List{out}
}

// take takes out the item at i (from 0).
func (l *List) take(i int) V {
	x := l.Items[i]
	if i == 0 { // the first: nothing has to move, so a list works as a queue
		l.Items[0] = nil
		l.Items = l.Items[1:]
		return x
	}
	last := len(l.Items) - 1
	copy(l.Items[i:], l.Items[i+1:])
	l.Items[last] = nil
	l.Items = l.Items[:last]
	return x
}

// taking checks that there is an item to take from a list or set.
func taking(v V, which string) {
	if q, ok := v.(*Queue); ok {
		if q.size == 0 {
			panic(MissingValue("The queue is empty, so there is no " + which + " item to take."))
		}
		return
	}
	n := 0
	if d, ok := v.(*Dict); ok && d.IsSet {
		n = d.size()
	} else {
		n = len(changeable(v, "Items are taken from").Items)
	}
	if n == 0 {
		panic(MissingValue("The list is empty, so there is no " + which + " item to take."))
	}
}

// takeBest takes the first item that no other one beats.
func takeBest(v V, op string) V {
	d, isSet := v.(*Dict)
	items := readItems(v)
	best := 0
	for i, x := range items {
		if Compare(op, x, items[best]) {
			best = i
		}
	}
	if isSet {
		d.del(items[best])
		return items[best]
	}
	return v.(*List).take(best)
}

func TakeFirst(v V) V {
	taking(v, "first")
	if q, ok := v.(*Queue); ok {
		return q.takeFirst()
	}
	if d, ok := v.(*Dict); ok {
		k := d.order[d.first].k
		d.del(k)
		return k
	}
	return v.(*List).take(0)
}

func TakeLast(v V) V {
	taking(v, "last")
	if q, ok := v.(*Queue); ok {
		return q.takeLast()
	}
	if d, ok := v.(*Dict); ok {
		for d.order[len(d.order)-1].gone {
			d.order = d.order[:len(d.order)-1]
		}
		k := d.order[len(d.order)-1].k
		d.del(k)
		return k
	}
	l := v.(*List)
	return l.take(len(l.Items) - 1)
}

// notInQueue refuses to take the smallest or largest item from a queue: it gives only its first or its last.
func notInQueue(v V, which string) {
	if _, ok := v.(*Queue); ok {
		panic(KindMismatch("A queue gives its first or its last item, not its " + which + ": take it from a list (… as a list)."))
	}
}

func TakeSmallest(v V) V {
	notInQueue(v, "smallest")
	taking(v, "smallest")
	return takeBest(v, "<")
}

func TakeLargest(v V) V {
	notInQueue(v, "largest")
	taking(v, "largest")
	return takeBest(v, ">")
}

// TakeAt takes out a list's item at a position, or a map's entry.
func TakeAt(k, v V) V {
	if d, ok := v.(*Dict); ok {
		x, has := d.get(k)
		if !has {
			panic(MissingValue("There is no entry for " + Show(k) + " to take."))
		}
		d.del(k)
		return x
	}
	l := changeable(v, "Items are taken from")
	ItemAt(l, k)
	return l.take(int(k.(*big.Int).Int64()) - 1)
}

// InsertAt puts an item into a list, at a position.
func InsertAt(v, position, x V) V {
	l := changeable(v, "Items are inserted into")
	p := wholeFor(position, "A position in a list is")
	n := len(l.Items)
	if p.Sign() < 1 || p.Cmp(big.NewInt(int64(n)+1)) > 0 {
		panic(MissingValue(fmt.Sprintf("Nothing can be inserted at %s: the list has %d item%s.", p.String(), n, plural(n))))
	}
	i := int(p.Int64()) - 1
	l.Items = append(l.Items, nil)
	copy(l.Items[i+1:], l.Items[i:])
	l.Items[i] = x
	return nil
}

// PositionOf is where an item first is in a list, or a text in a text.
func PositionOf(x, v V) V {
	if t, ok := v.(string); ok {
		if s, ok := x.(string); ok {
			if i := strings.Index(t, s); i >= 0 {
				return big.NewInt(int64(utf8.RuneCountInString(t[:i])) + 1)
			}
		}
		panic(MissingValue(Show(x) + " is not in the text, so it has no position."))
	}
	for i, y := range readItems(v) {
		if sameRef(y, x) || Eq(y, x) {
			return big.NewInt(int64(i) + 1)
		}
	}
	panic(MissingValue(Show(x) + " is not in the list, so it has no position."))
}

// CountIn is how many times an item is in a list, or a text in a text.
func CountIn(x, v V) V {
	if t, ok := v.(string); ok {
		return big.NewInt(int64(strings.Count(t, textOf(x, "\"the count of … in\" a text"))))
	}
	n := int64(0)
	for _, y := range readItems(v) {
		if sameRef(y, x) || Eq(y, x) {
			n++
		}
	}
	return big.NewInt(n)
}

// A list in heap order, the binary search, and counting every item in one pass. Heap order: no item is smaller than
// the one it hangs under (the item at index i hangs under the one at index (i-1)/2), so the smallest is first. These
// are Python's heapq steps, move for move, so the list holds its items in the places Python's would.

func heapUp(v []V, start, pos int) {
	for pos > start {
		above := (pos - 1) >> 1
		if !Compare("<", v[pos], v[above]) {
			break
		}
		v[pos], v[above] = v[above], v[pos]
		pos = above
	}
}

func heapDown(v []V, pos int) {
	end, start := len(v), pos
	for pos < end>>1 {
		below := 2*pos + 1
		if below+1 < end && !Compare("<", v[below], v[below+1]) {
			below++
		}
		v[pos], v[below] = v[below], v[pos]
		pos = below
	}
	heapUp(v, start, pos)
}

// HeapAdd is: Add x to h in heap order.
func HeapAdd(v, x V) V {
	l := changeable(v, "Heap order is kept in")
	l.Items = append(l.Items, x)
	heapUp(l.Items, 0, len(l.Items)-1)
	return nil
}

// TakeHeap is: the smallest taken from h in heap order.
func TakeHeap(v V) V {
	l := changeable(v, "Heap order is kept in")
	n := len(l.Items)
	if n == 0 {
		panic(MissingValue("The list is empty, so there is no smallest item to take."))
	}
	last := l.Items[n-1]
	l.Items[n-1] = nil
	l.Items = l.Items[:n-1]
	if n == 1 {
		return last
	}
	first := l.Items[0]
	l.Items[0] = last
	heapDown(l.Items, 0)
	return first
}

// HeapOrder is: Put h in heap order.
func HeapOrder(v V) V {
	l := changeable(v, "Heap order is kept in")
	for i := len(l.Items)/2 - 1; i >= 0; i-- {
		heapDown(l.Items, i)
	}
	return nil
}

// TakeHeapAfter is: the smallest taken from h after adding x in heap order (x itself when nothing in h is smaller).
func TakeHeapAfter(v, x V) V {
	l := changeable(v, "Heap order is kept in")
	if len(l.Items) == 0 || !Compare("<", l.Items[0], x) {
		return x
	}
	first := l.Items[0]
	l.Items[0] = x
	heapDown(l.Items, 0)
	return first
}

// TakeHeapBefore is: the smallest taken from h before adding x in heap order.
func TakeHeapBefore(v, x V) V {
	l := changeable(v, "Heap order is kept in")
	if len(l.Items) == 0 {
		panic(MissingValue("The list is empty, so there is no smallest item to take."))
	}
	first := l.Items[0]
	l.Items[0] = x
	heapDown(l.Items, 0)
	return first
}

func searched(v V) []V {
	switch l := v.(type) {
	case *List:
		return l.Items
	case *Tuple:
		return l.Items
	}
	panic(KindMismatch("A sorted list is searched, but this is " + describe(v) + "."))
}

// CountBelow is: count below x in sorted xs, found by halving.
func CountBelow(x, v V) V {
	items := searched(v)
	lo, hi := 0, len(items)
	for lo < hi {
		mid := (lo + hi) >> 1
		if Compare("<", items[mid], x) {
			lo = mid + 1
		} else {
			hi = mid
		}
	}
	return big.NewInt(int64(lo))
}

// CountAtMost is: count at most x in sorted xs, found by halving.
func CountAtMost(x, v V) V {
	items := searched(v)
	lo, hi := 0, len(items)
	for lo < hi {
		mid := (lo + hi) >> 1
		if Compare("<", x, items[mid]) {
			hi = mid
		} else {
			lo = mid + 1
		}
	}
	return big.NewInt(int64(lo))
}

// CountEach is: count of each item in xs, a map from each different item to how many times it is there.
func CountEach(v V) V {
	switch v.(type) {
	case *List, *Tuple, string:
	default:
		panic(KindMismatch("\"the count of each item in\" counts in a list or text, but this is " + describe(v) + "."))
	}
	out := newDict()
	one := big.NewInt(1)
	for _, x := range readItems(v) {
		if n, has := out.get(x); has {
			out.set(x, new(big.Int).Add(n.(*big.Int), one))
		} else {
			out.set(x, big.NewInt(1))
		}
	}
	return out
}

// ── A queue ──

// QueueOf is "a queue of xs": the items of a list (or a set, the keys of a map, the letters of a text, another
// queue), first one at the front.
func QueueOf(v V) V { return queueFrom(iterItems(v)) }

// AddFront is: Add x to the front of q.
func AddFront(v, x V) V {
	q, ok := v.(*Queue)
	if !ok {
		panic(KindMismatch("Only a queue takes an item at its front (for a list: Insert x at 1 in the list): this needs a queue, but it is " + describe(v) + "."))
	}
	q.addFirst(x)
	return nil
}

// SetOf is a set of the items of a list.
func SetOf(v V) V {
	out := newSet()
	for _, x := range readItems(v) {
		out.set(x, true)
	}
	return out
}

// MapFrom is a map made from a list of pairs: (key, value).
func MapFrom(v V) V {
	out := newDict()
	for _, p := range readItems(PairsOf(v)) {
		k, x := Unpack2(p)
		out.set(k, x)
	}
	return out
}

// MapOf is {key: value, …}.
func MapOf(kv ...V) V {
	out := newDict()
	for i := 0; i < len(kv); i += 2 {
		out.set(kv[i], kv[i+1])
	}
	return out
}

// Unpack is the items of a list for as many names: it must hold exactly that many.
func Unpack(v, n V) V {
	switch v.(type) {
	case *List, *Tuple, string:
	default:
		panic(KindMismatch(fmt.Sprintf("%v names need a list of %v items, but this is %s.", n, n, describe(v))))
	}
	items := iterItems(v)
	if big.NewInt(int64(len(items))).Cmp(n.(*big.Int)) != 0 {
		panic(MissingValue(fmt.Sprintf("%v names need a list of %v items, but this one has %d.", n, n, len(items))))
	}
	return &List{items}
}

// SortedBy is a list sorted by the key of each item, worked out before.
func SortedBy(v, keys, desc V) V {
	return &List{sortWith(readItems(v), readItems(keys), Truthy(desc))}
}

// SortKeyed sorts a list in place by the key of each item.
func SortKeyed(v, keys, desc V) V {
	l := changeable(v, "Only a list can be sorted: this needs")
	l.Items = sortWith(l.Items, readItems(keys), Truthy(desc))
	return nil
}

// Power is a ** b: exact for whole numbers; a negative power divides 1 by it.
func Power(a, b V) V {
	n := wholeFor(b, "The power in \"**\" is")
	times := new(big.Int).Abs(n)
	if x, ok := a.(*big.Int); ok {
		y := new(big.Int).Exp(x, times, nil)
		if n.Sign() < 0 {
			return Divide(bigOne, y)
		}
		return y
	}
	result, x := decInt(bigOne), toDec(a)
	for i, bits := 0, times.BitLen(); i < bits; i++ {
		if times.Bit(i) == 1 {
			result = decMul(result, x)
		}
		if i < bits-1 {
			x = decMul(x, x)
		}
	}
	if n.Sign() < 0 {
		return Divide(bigOne, result)
	}
	return result
}

const bitsNeed = "Work on bits needs"

func BitAnd(a, b V) V {
	x := wholeFor(a, bitsNeed)
	return new(big.Int).And(x, wholeFor(b, bitsNeed))
}
func BitOr(a, b V) V {
	x := wholeFor(a, bitsNeed)
	return new(big.Int).Or(x, wholeFor(b, bitsNeed))
}
func BitXor(a, b V) V {
	x := wholeFor(a, bitsNeed)
	return new(big.Int).Xor(x, wholeFor(b, bitsNeed))
}

// shiftPlaces is how many places to shift by; more than most is most.
func shiftPlaces(v V, most int) uint {
	n := wholeFor(v, bitsNeed)
	if n.Sign() < 0 {
		panic(KindMismatch("Bits are shifted by a whole number of at least 0, not " + n.String() + "."))
	}
	return uint(within(n, 0, most))
}
func ShiftLeft(a, n V) V {
	x := wholeFor(a, bitsNeed)
	return new(big.Int).Lsh(x, shiftPlaces(n, math.MaxInt32))
}
func ShiftRight(a, n V) V {
	x := wholeFor(a, bitsNeed)
	return new(big.Int).Rsh(x, shiftPlaces(n, x.BitLen()+1))
}

// everyLetter is whether a text has letters and each one passes.
func everyLetter(t string, is func(r rune) bool) bool {
	for _, r := range t {
		if !is(r) {
			return false
		}
	}
	return t != ""
}
func IsDigit(t V) bool {
	return everyLetter(textOf(t, "\"is a digit\""), func(r rune) bool { return r >= '0' && r <= '9' })
}
func IsLetter(t V) bool {
	return everyLetter(textOf(t, "\"is a letter\""), unicode.IsLetter)
}

// WholePart is a number without what is after the point: 3.7 is 3, and -3.7 is -3.
func WholePart(v V) V {
	if isInt(v) {
		return v
	}
	d, ok := v.(*Dec)
	if !ok {
		panic(KindMismatch("\"the whole part of\" needs a number, but it is " + describe(v) + "."))
	}
	if d.inf() {
		panic(KindMismatch("Infinity has no whole part."))
	}
	return d.toBigInt()
}

// CopyOf is "a copy of x": a new list, map, set, or record holding the same items (a list inside it is still shared).
var ln10x120, _ = new(big.Int).SetString("2302585092994045684017991454684364207601101488628772976033327900967572609677352480235997205089598298341967784042286248633", 10)

// Exp is e to the power of x, as Python's Decimal(x).exp() gives it (28 digits), in the same whole-number steps as
// every runtime: x = q·ln 10 + r, e^r from its series at 80 digits, times 10^q, rounded once. Below -1000000 the
// answer is 0 (Python's math.exp gives 0.0 already below -745); above 1000000 it stops.
func Exp(v V) V {
	x := toDec(v)
	if x.inf() {
		panic(KindMismatch("Infinity has no power of e."))
	}
	if x.C.Sign() == 0 {
		return decInt(big.NewInt(1))
	}
	X := new(big.Int)
	if x.E >= -120 {
		X.Mul(x.C, pow10(x.E+120))
	} else {
		X.Quo(x.C, pow10(-x.E-120))
	}
	if x.S == 1 {
		X.Neg(X)
	}
	limit := new(big.Int).Mul(big.NewInt(1000000), pow10(120))
	if X.Cmp(new(big.Int).Neg(limit)) < 0 {
		return decInt(big.NewInt(0))
	}
	if X.Cmp(limit) > 0 {
		panic(KindMismatch("e to the power of a number above 1000000 is too large to work out."))
	}
	twice := new(big.Int).Lsh(X, 1)
	if twice.Sign() >= 0 {
		twice.Add(twice, ln10x120)
	} else {
		twice.Sub(twice, ln10x120)
	}
	q := new(big.Int).Quo(twice, new(big.Int).Lsh(ln10x120, 1))
	S := pow10(80)
	R := new(big.Int).Sub(X, new(big.Int).Mul(q, ln10x120))
	R.Quo(R, pow10(40))
	sum, term := new(big.Int).Set(S), new(big.Int).Set(S)
	for i := int64(1); term.Sign() != 0; i++ {
		term.Mul(term, R)
		term.Quo(term, new(big.Int).Mul(big.NewInt(i), S))
		sum.Add(sum, term)
	}
	return (&Dec{0, sum, int(q.Int64()) - 80}).fix()
}

func CopyOf(v V) V { return copyShell(v, func(x V) V { return x }) }

// FullCopyOf is "a full copy of x": every list, map, set, and record inside is copied too. One table per copy: a row
// that is in the grid twice is one new row twice, and a list that holds itself becomes a new one that holds itself.
// Worked through with a list of what is left to fill, so deep nesting makes no deep calls.
func FullCopyOf(v V) V {
	if !copyable(v) {
		return v
	}
	made := map[V]V{}
	type job struct{ from, to V }
	todo := []job{}
	copied := func(x V) V {
		if !copyable(x) {
			return x
		}
		if c, ok := made[x]; ok {
			return c
		}
		c := copyShell(x, nil)
		made[x] = c
		todo = append(todo, job{x, c})
		return c
	}
	top := copied(v)
	for len(todo) > 0 {
		j := todo[len(todo)-1]
		todo = todo[:len(todo)-1]
		switch a := j.from.(type) {
		case *List:
			b := j.to.(*List)
			for _, x := range a.Items {
				b.Items = append(b.Items, copied(x))
			}
		case *Queue:
			b := j.to.(*Queue)
			for i := 0; i < a.size; i++ {
				b.addLast(copied(a.at(i)))
			}
		case *Dict:
			b := j.to.(*Dict)
			for _, e := range a.entries() {
				b.set(e.k, copied(e.v))
			}
		case *Record:
			b := j.to.(*Record)
			for k, x := range a.F {
				b.F[k] = copied(x)
			}
		}
	}
	return top
}

func copyable(v V) bool {
	switch v.(type) {
	case *List, *Queue, *Dict, *Record:
		return true
	}
	return false
}

// copyShell is a new container of v's kind, each part as part gives it, or empty (part nil) to be filled later.
func copyShell(v V, part func(V) V) V {
	switch a := v.(type) {
	case *List:
		b := &List{Items: make([]V, 0, len(a.Items))}
		if part != nil {
			for _, x := range a.Items {
				b.Items = append(b.Items, part(x))
			}
		}
		return b
	case *Queue:
		b := newQueue()
		if part != nil {
			for i := 0; i < a.size; i++ {
				b.addLast(part(a.at(i)))
			}
		}
		return b
	case *Dict:
		b := newDict()
		b.IsSet = a.IsSet
		if part != nil {
			for _, e := range a.entries() {
				b.set(e.k, part(e.v))
			}
		}
		return b
	case *Record:
		b := &Record{Cls: a.Cls, F: map[string]V{}, extra: append([]Pair(nil), a.extra...)}
		if part != nil {
			for k, x := range a.F {
				b.F[k] = part(x)
			}
		}
		return b
	}
	return v
}

// SameOne is the very same record, list, or map; for other values (numbers, text), the same value.
func SameOne(a, b V) bool {
	if sameRef(a, b) {
		return true
	}
	switch a.(type) {
	case *List, *Queue, *Dict, *Record:
		return false
	}
	return Eq(a, b)
}

// ── Running: frames (for error lines), output, and the program or its tests ────────────────────────────────────

// Frame is where a program, test, call, or kept value is running: its Thunder file and current line.
type Frame struct {
	File string
	Line int
}

var frames []*Frame
var aborted bool
var exitCode int
var out = bufio.NewWriterSize(os.Stdout, 1<<16)

func snapshot() []Place {
	p := make([]Place, len(frames))
	for i, f := range frames {
		p[i] = Place{f.File, f.Line}
	}
	return p
}

// EnterFrame is a frame for a program, a test, or a kept value.
func EnterFrame(file string, line int) *Frame {
	if len(frames) >= maxFrames {
		panic(PyErr("RecursionError", "maximum recursion depth exceeded"))
	}
	f := &Frame{file, line}
	frames = append(frames, f)
	return f
}

// EnterCall is a frame for a call; first is the Thunder line the function starts on (0: none).
func EnterCall(file string, line int, first int) *Frame {
	if len(frames) >= maxFrames {
		err := PyErr("RecursionError", "maximum recursion depth exceeded")
		if first != 0 {
			err.Where = append(snapshot(), Place{file, first})
		}
		panic(err)
	}
	f := &Frame{file, line}
	frames = append(frames, f)
	return f
}

// Exit leaves the innermost frame. Called as `defer func() { T.Exit(recover()) }()`: an error on its way out
// remembers where it happened (the innermost frames first seen) and goes on.
func Exit(r V) {
	if r != nil {
		err := AsPyErr(r)
		if err.Where == nil {
			err.Where = snapshot()
		}
		frames = frames[:len(frames)-1]
		panic(err)
	}
	frames = frames[:len(frames)-1]
}

// TopFrame is the innermost frame (a record's Never rule runs in its caller's frame).
func TopFrame() *Frame { return frames[len(frames)-1] }

func withFrame(frame *Frame, fn func() V) (v V) {
	if len(frames) >= maxFrames {
		panic(PyErr("RecursionError", "maximum recursion depth exceeded"))
	}
	frames = append(frames, frame)
	defer func() { Exit(recover()) }()
	return fn()
}

// KeyAt is a key for sorting by a field: it runs in a frame at the sorting line, as the generated Python's lambda does.
func KeyAt(F *Frame, get func(item V) V) func(V) V {
	frame := &Frame{F.File, F.Line}
	return func(item V) V { return withFrame(&Frame{frame.File, frame.Line}, func() V { return get(item) }) }
}

// Say writes a line.
func Say(text string) { out.WriteString(text); out.WriteByte('\n') }

func report(r V) {
	out.Flush()
	fmt.Fprintln(os.Stderr, describeError(AsPyErr(r)))
	exitCode = 1
	aborted = true
}

// Init works out a file's kept values; an error stops the program with a Thunder message.
func Init(file string, fn func(F *Frame)) {
	if aborted {
		return
	}
	F := &Frame{file, 0}
	func() {
		defer func() {
			if r := recover(); r != nil {
				report(r)
			}
		}()
		withFrame(F, func() V { fn(F); return nil })
	}()
}

// ── Stored lists (Store habits as a list of Habit): data/<name>.json, the format of store-format.mjs ─────────────
// Each field is written by its kind: whole number -> a JSON integer (text when too large for one), number and money
// -> exact text, date -> "2026-11-27", yes/no -> true/false, nothing -> null. The bytes are JavaScript's
// JSON.stringify(rows, null, 2), so Go, Python, TypeScript, and the Thunder engine take turns on one file.

// StoreField is a stored record's field and its kind ("money", or "?money" for an optional one).
type StoreField struct {
	Py   string
	Kind string
}

type store struct {
	file   string
	line   int
	name   string
	cls    *RecordKind
	fields []StoreField
	items  *List
}

var stores []*store

// NewStore is a stored list: empty until the program runs (Run fills it), saved when the program finishes well.
func NewStore(file string, line int, name string, cls *RecordKind, fields []StoreField) V {
	items := &List{[]V{}}
	stores = append(stores, &store{file, line, name, cls, fields, items})
	return items
}

var storeKinds = map[string]string{"whole": "a whole number", "number": "a number", "money": "money", "text": "text", "bool": "yes or no", "date": "a date"}
var wholeText = regexp.MustCompile(`^-?\d+$`)
var maxSafe = big.NewInt(9007199254740991)

// storeJSONText is a JSON string the way JavaScript writes one: only ", \, and control characters escaped.
func storeJSONText(b *strings.Builder, t string) {
	b.WriteByte('"')
	for _, r := range t {
		switch r {
		case '"':
			b.WriteString(`\"`)
		case '\\':
			b.WriteString(`\\`)
		case '\b':
			b.WriteString(`\b`)
		case '\f':
			b.WriteString(`\f`)
		case '\n':
			b.WriteString(`\n`)
		case '\r':
			b.WriteString(`\r`)
		case '\t':
			b.WriteString(`\t`)
		default:
			if r < 0x20 {
				fmt.Fprintf(b, `\u%04x`, r)
			} else {
				b.WriteRune(r)
			}
		}
	}
	b.WriteByte('"')
}

// moneyText is money as the amount, exact and never grouped: 1500.00, -0.005.
func moneyText(a *Dec) string {
	places := 2
	if a.E < 0 && -a.E > 2 {
		places = -a.E
	}
	sign := ""
	if a.S == 1 && a.C.Sign() != 0 {
		sign = "-"
	}
	return sign + (&Dec{0, a.C, a.E}).toFixed(places, false)
}

func storeWhole(b *strings.Builder, n *big.Int) {
	if new(big.Int).Abs(n).Cmp(maxSafe) <= 0 {
		b.WriteString(n.String())
	} else {
		b.WriteString(`"` + n.String() + `"`)
	}
}

// storeEncode writes a field's value as JSON, by its kind. A value that does not fit its field is refused.
func storeEncode(b *strings.Builder, v V, kind, where string) {
	if strings.HasPrefix(kind, "?") {
		if v == nil {
			b.WriteString("null")
			return
		}
		kind = kind[1:]
	}
	switch kind {
	case "whole":
		switch x := v.(type) {
		case *big.Int:
			storeWhole(b, x)
			return
		case *Dec:
			if x.isIntegral() {
				storeWhole(b, x.toBigInt())
				return
			}
		}
	case "number":
		if isNumber(v) {
			storeJSONText(b, PyStr(v))
			return
		}
	case "money":
		if m, ok := v.(*Money); ok {
			storeJSONText(b, moneyText(m.Amount))
			return
		}
		switch x := v.(type) {
		case *big.Int:
			storeJSONText(b, moneyText(decInt(x)))
			return
		case *Dec:
			storeJSONText(b, moneyText(x))
			return
		}
	case "date":
		if t, ok := v.(string); ok {
			if d := parseDate(t); d != nil {
				v = d
			}
		}
		if d, ok := v.(*Date); ok {
			storeJSONText(b, d.iso())
			return
		}
	case "bool":
		if x, ok := v.(bool); ok {
			b.WriteString(strconv.FormatBool(x))
			return
		}
	case "text":
		if t, ok := v.(string); ok {
			storeJSONText(b, t)
			return
		}
	}
	panic(ConversionFailed(fmt.Sprintf("%s should be %s, but it is %s.", where, storeKindWords(kind), describe(v))))
}

func storeKindWords(kind string) string {
	if w, ok := storeKinds[kind]; ok {
		return w
	}
	return "a value"
}

// needs is the fields an alternative of a data type must have a value for (none for a plain record).
func (k *RecordKind) needs(which V) []string {
	for _, a := range k.Alts {
		if which == a.Name {
			return a.Needs
		}
	}
	return nil
}

// has says whether the stored record has a field of this name.
func (st *store) has(name string) bool {
	for _, f := range st.fields {
		if f.Py == name {
			return true
		}
	}
	return false
}

// jsonLines is data read from JSON, written as JavaScript's JSON.stringify(x, null, 2) writes it, pad deep.
func jsonLines(v V, pad string) string {
	parts := []string{}
	open, shut := "[", "]"
	switch x := v.(type) {
	case *List:
		for _, y := range x.Items {
			parts = append(parts, pad+"  "+jsonLines(y, pad+"  "))
		}
	case *Dict:
		open, shut = "{", "}"
		for _, k := range x.keys() {
			y, _ := x.get(k)
			parts = append(parts, pad+"  "+shownJSON(k)+": "+jsonLines(y, pad+"  "))
		}
	default:
		return shownJSON(v)
	}
	if len(parts) == 0 {
		return open + shut
	}
	return open + "\n" + strings.Join(parts, ",\n") + "\n" + pad + shut
}

func storeText(st *store, path string) string {
	if len(st.items.Items) == 0 {
		return "[]\n"
	}
	var b strings.Builder
	b.WriteString("[\n")
	for i, item := range st.items.Items {
		where := fmt.Sprintf("%s, item %d", path, i+1)
		rec, ok := item.(*Record)
		if !ok {
			panic(ConversionFailed(fmt.Sprintf("%s should be a record, but it is %s.", where, describe(item))))
		}
		for _, f := range st.cls.needs(rec.F["which"]) {
			if rec.F[f] == nil {
				panic(ConversionFailed(fmt.Sprintf("%s, \"%s\" should have a value, because it is %s, but it is nothing.", where, f, rec.F["which"])))
			}
		}
		lines := []string{}
		for _, f := range st.fields {
			var l strings.Builder
			storeJSONText(&l, f.Py)
			l.WriteString(": ")
			storeEncode(&l, rec.F[f.Py], f.Kind, fmt.Sprintf("%s, \"%s\"", where, f.Py))
			lines = append(lines, "    "+l.String())
		}
		// Then the fields its file had that the record does not have (storeRead), as they were.
		for _, f := range rec.extra {
			if !st.has(f.Py) {
				lines = append(lines, "    "+shownJSON(f.Py)+": "+jsonLines(f.V, "    "))
			}
		}
		if len(lines) > 0 {
			b.WriteString("  {\n" + strings.Join(lines, ",\n") + "\n  }")
		} else {
			b.WriteString("  {}")
		}
		if i < len(st.items.Items)-1 {
			b.WriteByte(',')
		}
		b.WriteByte('\n')
	}
	b.WriteString("]\n")
	return b.String()
}

// shownJSON is a value read from JSON, shown as JSON again.
func shownJSON(v V) string {
	var b strings.Builder
	switch x := v.(type) {
	case nil:
		return "null"
	case bool:
		return strconv.FormatBool(x)
	case string:
		storeJSONText(&b, x)
		return b.String()
	case *List:
		parts := make([]string, len(x.Items))
		for i, y := range x.Items {
			parts[i] = shownJSON(y)
		}
		return "[" + strings.Join(parts, ", ") + "]"
	case *Dict:
		parts := []string{}
		for _, k := range x.keys() {
			y, _ := x.get(k)
			parts = append(parts, shownJSON(k)+": "+shownJSON(y))
		}
		return "{" + strings.Join(parts, ", ") + "}"
	}
	return PyStr(v)
}

// groupedMoney is how 2.0.0 saved money of $1,000 or more.
var groupedMoney = regexp.MustCompile(`^-?\d{1,3}(,\d{3})+\.\d{2,}$`)

func storeDecode(x V, kind, where string) V {
	if strings.HasPrefix(kind, "?") {
		if x == nil {
			return nil
		}
		kind = kind[1:]
	}
	bad := func() V {
		panic(ConversionFailed(fmt.Sprintf("%s should be %s, but the file has %s.", where, storeKindWords(kind), shownJSON(x))))
	}
	n, isInt := x.(*big.Int)
	d, isDec := x.(*Dec)
	str, isStr := x.(string)
	number := func(text string) *Dec {
		d := ParseDec(text)
		if d == nil || !d.fits(999999) {
			bad()
		}
		return d
	}
	switch kind {
	case "whole":
		if isInt {
			return n
		}
		if isStr && wholeText.MatchString(str) {
			n, _ := new(big.Int).SetString(str, 10)
			return n
		}
		if isDec && d.isIntegral() {
			return d.toBigInt()
		}
	case "number":
		if isInt {
			return n
		}
		if isStr {
			if wholeText.MatchString(str) {
				n, _ := new(big.Int).SetString(str, 10)
				return n
			}
			return number(str)
		}
		if isDec {
			if d.isIntegral() {
				return d.toBigInt()
			}
			return d
		}
	case "money":
		if isInt {
			return &Money{decInt(n)}
		}
		if isDec {
			return &Money{d}
		}
		if isStr {
			if groupedMoney.MatchString(str) {
				str = strings.ReplaceAll(str, ",", "")
			}
			return &Money{number(str)}
		}
	case "text":
		if isStr {
			return str
		}
	case "bool":
		if v, ok := x.(bool); ok {
			return v
		}
	case "date":
		if isStr {
			if d := parseDate(str); d != nil {
				return d
			}
		}
	default:
		return x
	}
	return bad()
}

func storeRead(st *store, path, text string) []V {
	raw := readStoreJSON(path, text)
	rows, ok := raw.(*List)
	if !ok {
		panic(ConversionFailed(path + " should hold a list, written [ … ]."))
	}
	out := []V{}
	for i, r := range rows.Items {
		where := fmt.Sprintf("%s, item %d", path, i+1)
		row, ok := r.(*Dict)
		if !ok {
			panic(ConversionFailed(where + " should be a record, written { … }."))
		}
		given := []Pair{}
		values := map[string]V{}
		for _, f := range st.fields {
			x, has := row.get(f.Py)
			if !has {
				if strings.HasPrefix(f.Kind, "?") {
					given = append(given, Pair{f.Py, nil})
					continue
				}
				panic(ConversionFailed(fmt.Sprintf("%s has no \"%s\".", where, f.Py)))
			}
			values[f.Py] = storeDecode(x, f.Kind, fmt.Sprintf("%s, \"%s\"", where, f.Py))
			given = append(given, Pair{f.Py, values[f.Py]})
		}
		// Which alternative it is, and the fields that alternative has.
		if st.cls.Alts != nil {
			which := values["which"]
			names := []string{}
			known := false
			for _, a := range st.cls.Alts {
				names = append(names, a.Name)
				known = known || which == a.Name
			}
			if !known {
				panic(ConversionFailed(fmt.Sprintf("%s, \"which\" should be %s, but the file has %s.", where, strings.Join(names, " or "), shownJSON(which))))
			}
			for _, f := range st.cls.needs(which) {
				if values[f] == nil {
					panic(ConversionFailed(fmt.Sprintf("%s is %s, so it needs \"%s\".", where, which, f)))
				}
			}
		}
		rec := NewRecord(st.cls, given...)
		if r, ok := rec.(*Record); ok {
			for _, k := range row.keys() {
				name, _ := k.(string)
				if x, _ := row.get(k); !st.has(name) {
					r.extra = append(r.extra, Pair{name, x}) // kept in the file; the program does not see it
				}
			}
		}
		out = append(out, rec)
	}
	return out
}

// readStoreJSON is a file's text as Thunder values, its numbers exactly as they are written.
func readStoreJSON(path, text string) (result V) {
	defer func() {
		if r := recover(); r != nil {
			e, ok := r.(*Err)
			if !ok {
				panic(r)
			}
			why := strings.TrimSuffix(strings.TrimPrefix(e.Message, "This is not JSON: "), ".")
			if !e.Thunder {
				why = "it is nested too deeply"
			}
			panic(ConversionFailed(fmt.Sprintf("%s is not a list Thunder can read (%s).", path, why)))
		}
	}()
	result = jsonParse(text)
	depth, most, quoted := 0, 0, false
	for i := 0; i < len(text); i++ {
		switch c := text[i]; {
		case quoted && c == '\\':
			i++
		case c == '"':
			quoted = !quoted
		case !quoted && (c == '[' || c == '{'):
			depth++
			if depth > most {
				most = depth
			}
		case !quoted && (c == ']' || c == '}'):
			depth--
		}
	}
	if most > 500 {
		panic(PyErr("RecursionError", "nested"))
	}
	return result
}

// fillStores fills each stored list from its file (a missing file is an empty list); a problem is reported at the
// Store line.
func fillStores() {
	for _, st := range stores {
		path := "data/" + st.name + ".json"
		data, err := os.ReadFile(path)
		if err != nil {
			if os.IsNotExist(err) {
				continue
			}
			panic(PyErr("OSError", err.Error()))
		}
		withFrame(&Frame{st.file, st.line}, func() V { st.items.Items = storeRead(st, path, string(data)); return nil })
	}
}

// saveStores writes each stored list to a new file next to the old one, then renames it, so a file is never left
// half written.
func saveStores() {
	// Every list is written as text first, so one that can't be saved stops the save before any file is changed.
	texts := make([]string, len(stores))
	for i, st := range stores {
		withFrame(&Frame{st.file, st.line}, func() V { texts[i] = storeText(st, "data/"+st.name+".json"); return nil })
	}
	for i, st := range stores {
		path := filepath.Join("data", st.name+".json")
		if err := os.MkdirAll("data", 0o755); err != nil {
			panic(PyErr("OSError", err.Error()))
		}
		if err := os.WriteFile(path+".saving", []byte(texts[i]), 0o644); err != nil {
			panic(PyErr("OSError", err.Error()))
		}
		if err := os.Rename(path+".saving", path); err != nil {
			panic(PyErr("OSError", err.Error()))
		}
	}
}

// Run runs a program's main part, then ends the process with Python's exit status. Stored lists are filled first
// and saved only when it finishes well.
func Run(main func()) {
	if !aborted {
		func() {
			defer func() {
				if r := recover(); r != nil {
					report(r)
				}
			}()
			fillStores()
			main()
			saveStores()
		}()
	}
	out.Flush()
	os.Exit(exitCode)
}

// Test is one Test block: its title, its code, and its line.
type Test struct {
	Title string
	Run   func()
	Line  int
}

// Suite is a file's Test blocks.
type Suite struct {
	File  string
	Tests []Test
}

// RunTests runs every Test block, the way run_tests.py does: one line per test, then the totals.
func RunTests(suites []Suite) {
	if !aborted {
		passed, failed := 0, 0
		for _, s := range suites {
			for _, t := range s.Tests {
				for _, st := range stores { // each Test starts with empty stored lists
					st.items.Items = []V{}
				}
				if err := Try(t.Run); err != nil {
					failed++
					Say(fmt.Sprintf("FAIL  %s (%s, line %d)", t.Title, s.File, t.Line))
					Say("      " + describeError(err))
				} else {
					passed++
					Say(fmt.Sprintf("PASS  %s (%s, line %d)", t.Title, s.File, t.Line))
				}
			}
		}
		total := passed + failed
		Say(fmt.Sprintf("%d test%s: %d passed, %d failed", total, plural(total), passed, failed))
		if failed > 0 {
			exitCode = 1
		}
	}
	out.Flush()
	os.Exit(exitCode)
}

// Str / Shown: the text of a value inside {holes} and in say.
func Str(v V) string   { return PyStr(v) }
func Shown(v V) string { return Show(v) }
