// thunder_libraries.go: written by the Thunder compiler next to compiled Go when a program uses a Go package
// (Use "<path>" from Go as <name>). The boundary between Thunder values and Go values.
//
// Thunder -> Go, to fit the parameter: a whole number becomes any whole-number or float type it fits exactly; a decimal
// number a float; money its amount; text a string (one letter also a rune); yes/no a bool; nothing a nil; a list a slice
// or array; a map a map; a date a time.Time at midnight, UTC. A value that came from Go goes back unchanged.
// Go -> Thunder: the same the other way; a float becomes the decimal it prints as, so 0.1 stays 0.1. An error that a
// function gives back stops the line with its words; several values become a list. Anything else stays a library value: its
// methods can be called, its fields read, and it can be handed back.
package thunder

import (
	"errors"
	"fmt"
	"math"
	"math/big"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// Library is one Go package: the names this program uses from it.
type Library struct {
	path  string
	names map[string]interface{}
}

// NewLibrary is a Use line. A name that does not exist is found when the Go is built, at its Thunder line.
func NewLibrary(path string, names map[string]interface{}) V { return &Library{path, names} }

func libraryErr(m string) *Err { return thunderErr("TC508", m, "LibraryError") }

var (
	errorType = reflect.TypeOf((*error)(nil)).Elem()
	timeType  = reflect.TypeOf(time.Time{})
	bigType   = reflect.TypeOf((*big.Int)(nil))
)

// toGo gives a Thunder value as a value of type t, and whether it fits.
func toGo(v V, t reflect.Type) (reflect.Value, bool) {
	no := reflect.Value{}
	if v == nil || v == NotGiven {
		switch t.Kind() {
		case reflect.Ptr, reflect.Interface, reflect.Slice, reflect.Map, reflect.Func, reflect.Chan:
			return reflect.Zero(t), true
		}
		return no, false
	}
	if m, ok := v.(*Money); ok {
		v = m.Amount
	}
	if t.Kind() == reflect.Interface && t.NumMethod() == 0 {
		return reflect.ValueOf(plainGo(v)), true
	}
	if d, ok := v.(*Date); ok && t == timeType {
		return reflect.ValueOf(time.Date(d.Y, time.Month(d.M), d.D, 0, 0, 0, 0, time.UTC)), true
	}
	switch x := v.(type) {
	case bool:
		if t.Kind() == reflect.Bool {
			return reflect.ValueOf(x).Convert(t), true
		}
		return no, false
	case string:
		if t.Kind() == reflect.String {
			return reflect.ValueOf(x).Convert(t), true
		}
		if t.Kind() == reflect.Int32 && utf8.RuneCountInString(x) == 1 {
			r, _ := utf8.DecodeRuneInString(x)
			return reflect.ValueOf(r).Convert(t), true
		}
		if t.Kind() == reflect.Slice && t.Elem().Kind() == reflect.Uint8 {
			return reflect.ValueOf([]byte(x)).Convert(t), true
		}
		return no, false
	case *big.Int:
		z := reflect.New(t).Elem()
		switch t.Kind() {
		case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
			if x.IsInt64() && !z.OverflowInt(x.Int64()) {
				z.SetInt(x.Int64())
				return z, true
			}
		case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Uintptr:
			if x.IsUint64() && !z.OverflowUint(x.Uint64()) {
				z.SetUint(x.Uint64())
				return z, true
			}
		case reflect.Float32, reflect.Float64:
			f, exact := new(big.Float).SetInt(x).Float64()
			if exact == big.Exact && (t.Kind() == reflect.Float64 || float64(float32(f)) == f) {
				z.SetFloat(f)
				return z, true
			}
		}
		if t == bigType {
			return reflect.ValueOf(new(big.Int).Set(x)), true
		}
		return no, false
	case *Dec:
		if t.Kind() != reflect.Float32 && t.Kind() != reflect.Float64 {
			return no, false
		}
		z := reflect.New(t).Elem()
		z.SetFloat(decFloat(x))
		return z, true
	case *List, *Dict:
		if d, ok := v.(*Dict); ok && !d.IsSet {
			if t.Kind() != reflect.Map {
				return no, false
			}
			out := reflect.MakeMapWithSize(t, d.size())
			for _, e := range d.entries() {
				k, ok1 := toGo(e.k, t.Key())
				w, ok2 := toGo(e.v, t.Elem())
				if !ok1 || !ok2 {
					return no, false
				}
				out.SetMapIndex(k, w)
			}
			return out, true
		}
		var items []V
		if l, ok := v.(*List); ok {
			items = l.Items
		} else {
			items = v.(*Dict).keys()
		}
		var out reflect.Value
		if t.Kind() == reflect.Slice {
			out = reflect.MakeSlice(t, len(items), len(items))
		} else if t.Kind() == reflect.Array && t.Len() == len(items) {
			out = reflect.New(t).Elem()
		} else {
			return no, false
		}
		for i, item := range items {
			x, ok := toGo(item, t.Elem())
			if !ok {
				return no, false
			}
			out.Index(i).Set(x)
		}
		return out, true
	case *Record, *FuncVal, *Library, *Tuple, *Date:
		return no, false
	}
	r := reflect.ValueOf(v)
	if r.Type().AssignableTo(t) {
		return r, true
	}
	return no, false
}

func decFloat(d *Dec) float64 {
	if d.inf() {
		return math.Inf(1 - 2*d.S)
	}
	f, _ := strconv.ParseFloat(d.String(), 64)
	return f
}

// plainGo is a Thunder value as the plainest Go value, for a parameter that takes anything.
func plainGo(v V) interface{} {
	switch x := v.(type) {
	case *big.Int:
		if x.IsInt64() && int64(int(x.Int64())) == x.Int64() {
			return int(x.Int64())
		}
		return x
	case *Dec:
		return decFloat(x)
	case *Money:
		return decFloat(x.Amount)
	case *Date:
		return time.Date(x.Y, time.Month(x.M), x.D, 0, 0, 0, 0, time.UTC)
	case *List:
		out := make([]interface{}, len(x.Items))
		for i, item := range x.Items {
			out[i] = plainGo(item)
		}
		return out
	case *Dict:
		if x.IsSet {
			return plainGo(&List{x.keys()})
		}
		out := map[string]interface{}{}
		for _, e := range x.entries() {
			out[PyStr(e.k)] = plainGo(e.v)
		}
		return out
	}
	return v
}

// fromGo is a Go value as a Thunder value.
func fromGo(v reflect.Value) V {
	if !v.IsValid() {
		return nil
	}
	if v.Type() == bigType && !v.IsNil() {
		return new(big.Int).Set(v.Interface().(*big.Int))
	}
	if v.Type() == timeType {
		t := v.Interface().(time.Time)
		if h, m, s := t.Clock(); h == 0 && m == 0 && s == 0 && t.Nanosecond() == 0 {
			return &Date{t.Year(), int(t.Month()), t.Day()}
		}
		return t
	}
	switch v.Kind() {
	case reflect.Interface, reflect.Ptr, reflect.Func, reflect.Chan:
		if v.IsNil() {
			return nil
		}
		if v.Kind() == reflect.Interface {
			return fromGo(v.Elem())
		}
	case reflect.Bool, reflect.String, reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64, reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Float32, reflect.Float64:
		// A type of the package's own, with methods (a time.Duration, a time.Month), stays what it is.
		if v.Type().PkgPath() != "" && v.Type().NumMethod() > 0 {
			return v.Interface()
		}
	}
	switch v.Kind() {
	case reflect.Bool:
		return v.Bool()
	case reflect.String:
		return v.String()
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		return big.NewInt(v.Int())
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Uintptr:
		return new(big.Int).SetUint64(v.Uint())
	case reflect.Float32, reflect.Float64:
		f := v.Float()
		if math.IsNaN(f) || math.IsInf(f, 0) {
			panic(thunderErr("TC509", "The library gave back "+strconv.FormatFloat(f, 'g', -1, 64)+", which is not a number Thunder can use.", "ValueError"))
		}
		return ParseDec(strconv.FormatFloat(f, 'f', -1, v.Type().Bits()))
	case reflect.Slice, reflect.Array:
		if v.Type().PkgPath() != "" && v.Type().NumMethod() > 0 {
			return v.Interface() // (a uuid.UUID is 16 bytes with methods of its own)
		}
		out := make([]V, v.Len())
		for i := range out {
			out[i] = fromGo(v.Index(i))
		}
		return &List{out}
	case reflect.Map:
		if v.Type().PkgPath() != "" && v.Type().NumMethod() > 0 {
			return v.Interface()
		}
		// Go gives a map's keys in no order. They are put in order, so a program says the same thing every time.
		keys := v.MapKeys()
		sort.Slice(keys, func(i, j int) bool { return lessKey(keys[i], keys[j]) })
		out := newDict()
		for _, k := range keys {
			out.set(fromGo(k), fromGo(v.MapIndex(k)))
		}
		return out
	}
	return v.Interface()
}

func lessKey(a, b reflect.Value) bool {
	switch a.Kind() {
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		return a.Int() < b.Int()
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64:
		return a.Uint() < b.Uint()
	case reflect.Float32, reflect.Float64:
		return a.Float() < b.Float()
	}
	return fmt.Sprint(a.Interface()) < fmt.Sprint(b.Interface())
}

// CallLibrary is <library>.<name>(<args>) or <library value>.<method>(<args>).
func CallLibrary(on V, name string, args ...V) V {
	var f reflect.Value
	full := name
	if l, ok := on.(*Library); ok {
		full = l.path + "." + name
		f = reflect.ValueOf(l.names[name])
	} else {
		f = methodOf(on, name)
	}
	if f.Kind() != reflect.Func {
		panic(libraryErr("\"" + full + "\" is not something to call: it is a value. Write it without parentheses."))
	}
	t := f.Type()
	fixed := t.NumIn()
	if t.IsVariadic() {
		fixed--
	}
	in := make([]reflect.Value, len(args))
	ok := len(args) == fixed || t.IsVariadic() && len(args) >= fixed
	for i := 0; i < len(args) && ok; i++ {
		p := t.In(min2(i, t.NumIn()-1))
		if t.IsVariadic() && i >= fixed {
			p = p.Elem()
		}
		in[i], ok = toGo(args[i], p)
	}
	if !ok {
		kinds := make([]string, len(args))
		for i, a := range args {
			kinds[i] = typeName(a)
		}
		given := "these values (" + strings.Join(kinds, ", ") + ")"
		if len(args) == 0 {
			given = "no values"
		}
		takes := strings.TrimPrefix(t.String(), "func")
		panic(libraryErr("\"" + full + "\" does not take " + given + ". In Go it is: " + takes + "."))
	}
	out := func() []reflect.Value {
		defer func() {
			if r := recover(); r != nil {
				if e, ok := r.(*Err); ok {
					panic(e)
				}
				panic(libraryErr("Go code used by this line failed: " + fmt.Sprint(r)))
			}
		}()
		return f.Call(in)
	}()
	if n := len(out); n > 0 && t.Out(n-1) == errorType {
		if err, _ := out[n-1].Interface().(error); err != nil {
			var own *Err
			if errors.As(err, &own) {
				panic(own)
			}
			panic(libraryErr("Go code used by this line failed: " + err.Error()))
		}
		out = out[:n-1]
	}
	if len(out) == 0 {
		return nil
	}
	if len(out) == 1 {
		return fromGo(out[0])
	}
	items := make([]V, len(out))
	for i, x := range out {
		items[i] = fromGo(x)
	}
	return &List{items}
}

func min2(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func methodOf(on V, name string) reflect.Value {
	switch on.(type) {
	case nil, string, bool, *big.Int, *Dec, *Money, *List, *Dict, *Tuple, *Date, *Record, *FuncVal:
		what := "a Thunder value (" + typeName(on) + ")"
		if on == nil {
			what = "nothing"
		}
		panic(libraryErr("\"" + name + "\" with a dot reaches into a library, but this is " + what + "."))
	}
	v := reflect.ValueOf(on)
	m := v.MethodByName(name)
	if !m.IsValid() && v.Kind() != reflect.Ptr { // a method that changes the value is the pointer's
		p := reflect.New(v.Type())
		p.Elem().Set(v)
		m = p.MethodByName(name)
	}
	if !m.IsValid() {
		panic(libraryErr("The Go value (" + v.Type().String() + ") has no method named \"" + name + "\"."))
	}
	return m
}

// OpenLibrary is Open files.Open("a.txt") as page: what a library opened. Go closes it with Close.
func OpenLibrary(v V) V {
	if v != nil {
		if m := reflect.ValueOf(v).MethodByName("Close"); m.IsValid() && m.Type().NumIn() == 0 {
			return v
		}
	}
	what := "nothing"
	if v != nil {
		what = reflect.TypeOf(v).String()
	}
	panic(libraryErr("This can't be opened for a block: " + what + " has nothing that closes it. Use Set instead."))
}

// CloseLibrary is the end of the block. After a problem (failed), that problem is told, not one from closing.
func CloseLibrary(v V, failed bool) {
	if err := Try(func() { CallLibrary(v, "Close") }); err != nil && !failed {
		panic(err)
	}
}

// GetLibrary is <library>.<name> without a call: a constant or variable of the package, or a field of a library value.
func GetLibrary(on V, name string) V {
	if l, ok := on.(*Library); ok {
		v := reflect.ValueOf(l.names[name])
		if v.Kind() == reflect.Func {
			panic(libraryErr("\"" + l.path + "." + name + "\" is a function. Call it with parentheses: " + name + "(…)."))
		}
		return fromGo(v)
	}
	v := reflect.Indirect(reflect.ValueOf(on))
	if v.IsValid() && v.Kind() == reflect.Struct {
		if f := v.FieldByName(name); f.IsValid() && f.CanInterface() {
			return fromGo(f)
		}
	}
	panic(libraryErr("\"" + name + "\" with a dot reaches into a library, and this has nothing by that name."))
}
