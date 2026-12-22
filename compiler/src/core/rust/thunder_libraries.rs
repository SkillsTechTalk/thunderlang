// thunder_libraries.rs: written by the Thunder compiler next to compiled Rust when a program uses a Rust library
// (Use "<path>" from Cargo … as <name>). The boundary between Thunder values and Rust values.
//
// Rust has no way to look at a function while a program runs, so what a function takes and gives is settled when the Rust
// is built: plain numbers, yes/no, text, lists, maps, and Option or Result of those. A function that takes or gives
// anything else does not build, and Thunder says so at the line that calls it.
//
// Thunder -> Rust: a whole number becomes any number type it fits exactly; a decimal number f64 or f32; money its amount;
// text a String, a &str, or (one letter) a char; nothing None. Rust -> Thunder: the same the other way; a float becomes
// the decimal it prints as, so 0.1 stays 0.1; Err stops the line with its words.
use std::borrow::Cow;
use std::any::Any;
use std::cell::OnceCell;
use std::collections::{BTreeMap, HashMap};
use std::fmt::Display;
use std::hash::Hash;
use thunder_runtime::{self as T, Value};

fn failed(m: String) -> ! { T::raise(T::thunder_err("TC508", m, "LibraryError")) }

/// A value handed over, with room for what a reference to it points at.
pub struct Held { v: Value, text: OnceCell<String>, slot: OnceCell<Box<dyn Any>> }

/// What can be made from a Thunder value and kept.
pub trait Own: Sized + 'static { fn own(v: &Value) -> Option<Self>; }
/// What a parameter can be: something kept, or a reference to it.
pub trait Take<'a>: Sized { fn take(h: &'a Held) -> Option<Self>; }
macro_rules! take { ($([$($g:tt)*] $t:ty),* $(,)?) => { $(impl<'a, $($g)*> Take<'a> for $t { fn take(h: &'a Held) -> Option<$t> { <$t>::own(&h.v) } })* } }
take!([] bool, [] char, [] String, [] f32, [] f64, [] i8, [] i16, [] i32, [] i64, [] i128, [] isize, [] u8, [] u16, [] u32, [] u64, [] u128, [] usize,
    [X: Own] Vec<X>, [X: Own] Option<X>, [K: Own + Eq + Hash, X: Own] HashMap<K, X>, [K: Own + Ord, X: Own] BTreeMap<K, X>);
impl<'a> Take<'a> for &'a str { fn take(h: &'a Held) -> Option<&'a str> { let s = String::own(&h.v)?; Some(h.text.get_or_init(|| s)) } }
impl<'a, X: Own> Take<'a> for &'a X { fn take(h: &'a Held) -> Option<&'a X> { let x = X::own(&h.v)?; h.slot.get_or_init(|| Box::new(x)).downcast_ref::<X>() } }
impl<'a> Take<'a> for Option<&'a str> { fn take(h: &'a Held) -> Option<Option<&'a str>> { if matches!(h.v, Value::Nothing | Value::NotGiven) { Some(None) } else { <&'a str>::take(h).map(Some) } } }
impl<'a, X: Own> Take<'a> for &'a [X] { fn take(h: &'a Held) -> Option<&'a [X]> { <&'a Vec<X>>::take(h).map(|v| v.as_slice()) } }

fn number(v: &Value) -> Option<String> { match v { Value::Int(n) => Some(n.to_string()), Value::Dec(d) | Value::Money(d) => Some(d.to_sci()), _ => None } }
macro_rules! whole { ($($t:ty),*) => { $(
    impl Own for $t { fn own(v: &Value) -> Option<$t> { match v { Value::Int(n) => n.to_string().parse().ok(), _ => None } } }
    impl Give for $t { fn give(self) -> Value { T::int(&self.to_string()) } }
)* } }
whole!(i8, i16, i32, i64, i128, isize, u8, u16, u32, u64, u128, usize);
macro_rules! float { ($($t:ty),*) => { $(
    impl Own for $t { fn own(v: &Value) -> Option<$t> { let f: $t = number(v)?.parse().ok()?; if matches!(v, Value::Int(_)) && format!("{}", f) != number(v)? { None } else { Some(f) } } }
    impl Give for $t { fn give(self) -> Value {
        if !self.is_finite() { T::raise(T::thunder_err("TC509", format!("The library gave back {}, which is not a number Thunder can use.", self), "ValueError")) }
        T::dec(&format!("{}", self))
    } }
)* } }
float!(f32, f64);
impl Own for bool { fn own(v: &Value) -> Option<bool> { match v { Value::Bool(b) => Some(*b), _ => None } } }
impl Own for String { fn own(v: &Value) -> Option<String> { match v { Value::Text(s) => Some(s.to_string()), _ => None } } }
impl Own for char { fn own(v: &Value) -> Option<char> { let s = String::own(v)?; let mut c = s.chars(); match (c.next(), c.next()) { (Some(x), None) => Some(x), _ => None } } }
impl<X: Own> Own for Option<X> { fn own(v: &Value) -> Option<Option<X>> { match v { Value::Nothing | Value::NotGiven => Some(None), _ => X::own(v).map(Some) } } }
impl<X: Own> Own for Vec<X> { fn own(v: &Value) -> Option<Vec<X>> { match v { Value::List(l) => l.borrow().to_vec().iter().map(X::own).collect(), _ => None } } }
fn pairs<K: Own, X: Own>(v: &Value) -> Option<Vec<(K, X)>> {
    match v { Value::Map(m) if T::type_name(v) == "dict" => m.borrow().pairs().iter().map(|(k, x)| Some((K::own(k)?, X::own(x)?))).collect(), _ => None }
}
impl<K: Own + Eq + Hash, X: Own> Own for HashMap<K, X> { fn own(v: &Value) -> Option<Self> { Some(pairs(v)?.into_iter().collect()) } }
impl<K: Own + Ord, X: Own> Own for BTreeMap<K, X> { fn own(v: &Value) -> Option<Self> { Some(pairs(v)?.into_iter().collect()) } }

/// What a function can give back.
pub trait Give { fn give(self) -> Value; }
impl Give for () { fn give(self) -> Value { Value::Nothing } }
impl Give for bool { fn give(self) -> Value { Value::Bool(self) } }
impl Give for String { fn give(self) -> Value { T::text(&self) } }
impl Give for char { fn give(self) -> Value { T::text(&self.to_string()) } }
impl Give for Cow<'_, str> { fn give(self) -> Value { T::text(&self) } }
impl Give for &str { fn give(self) -> Value { T::text(self) } }
impl<X: Give + Clone> Give for &[X] { fn give(self) -> Value { self.to_vec().give() } }
impl<X: Give> Give for Option<X> { fn give(self) -> Value { self.map_or(Value::Nothing, Give::give) } }
impl<X: Give> Give for Vec<X> { fn give(self) -> Value { T::list(self.into_iter().map(Give::give).collect()) } }
impl<X: Give, E: Display> Give for Result<X, E> { fn give(self) -> Value { match self { Ok(x) => x.give(), Err(e) => failed(format!("Rust code used by this line failed: {}", e)) } } }
impl<A: Give, B: Give> Give for (A, B) { fn give(self) -> Value { T::list(vec![self.0.give(), self.1.give()]) } }
impl<A: Give, B: Give, C: Give> Give for (A, B, C) { fn give(self) -> Value { T::list(vec![self.0.give(), self.1.give(), self.2.give()]) } }
impl<K: Give, X: Give> Give for BTreeMap<K, X> { fn give(self) -> Value { T::map_of(self.into_iter().map(|(k, x)| (k.give(), x.give())).collect()) } }
// A HashMap has no order. Its keys are put in order, so a program says the same thing every time.
impl<K: Give + Ord, X: Give> Give for HashMap<K, X> { fn give(self) -> Value { self.into_iter().collect::<BTreeMap<K, X>>().give() } }

/// A Rust function that can be called with Thunder values. M is what it takes.
pub trait Call<'a, M> { fn go(self, args: &'a [Held]) -> Option<Value>; }
macro_rules! call { ($($a:ident $i:tt),*) => {
    impl<'a, F, R: Give, $($a: Take<'a>),*> Call<'a, ($($a,)*)> for F where F: Fn($($a),*) -> R {
        #[allow(unused_variables)]
        fn go(self, args: &'a [Held]) -> Option<Value> { if args.len() != 0 $(+ { let _ = $i; 1 })* { return None } Some(self($($a::take(&args[$i])?),*).give()) }
    }
} }
call!();
call!(A0 0);
call!(A0 0, A1 1);
call!(A0 0, A1 1, A2 2);
call!(A0 0, A1 1, A2 2, A3 3);
call!(A0 0, A1 1, A2 2, A3 3, A4 4);
call!(A0 0, A1 1, A2 2, A3 3, A4 4, A5 5);

pub fn held(args: Vec<Value>) -> Vec<Held> { args.into_iter().map(|v| Held { v, text: OnceCell::new(), slot: OnceCell::new() }).collect() }
/// <library>.<name>(<args>).
pub fn call<'a, M, F: Call<'a, M>>(name: &str, f: F, args: &'a [Held]) -> Value {
    match T::catch(move || f.go(args)) {
        Ok(Some(v)) => v,
        Ok(None) => {
            let kinds: Vec<String> = args.iter().map(|h| T::type_name(&h.v)).collect(); let sig = std::any::type_name::<M>().replace("alloc::string::", "").replace("alloc::vec::", "").replace("core::option::", "").replace(",)", ")");
            failed(format!("\"{}\" does not take {}. In Rust it takes {}.", name, if kinds.is_empty() { "no values".to_string() } else { format!("these values ({})", kinds.join(", ")) }, if sig == "()" { "none".to_string() } else { sig }))
        }
        Err(e) => if e.thunder() { T::raise(e) } else { failed(format!("Rust code used by this line failed: {}", e.message)) },
    }
}
/// A name reached for in something that is not a library.
pub fn no_library(v: Value, name: &str) -> Value { failed(format!("\"{}\" with a dot reaches into a library, but this is a Thunder value ({}).", name, T::type_name(&v))) }
