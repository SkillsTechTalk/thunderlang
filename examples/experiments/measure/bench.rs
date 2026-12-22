#![allow(dead_code, unused)]
use std::alloc::{GlobalAlloc, Layout, System}; use std::hint::black_box; use std::sync::atomic::{AtomicU64, Ordering::Relaxed}; use std::time::Instant;
struct Count; static N: AtomicU64 = AtomicU64::new(0);
unsafe impl GlobalAlloc for Count { unsafe fn alloc(&self, l: Layout) -> *mut u8 { N.fetch_add(1, Relaxed); System.alloc(l) } unsafe fn dealloc(&self, p: *mut u8, l: Layout) { System.dealloc(p, l) } }
#[global_allocator] static A: Count = Count;
#[path = "generated/rust/m_decide.rs"] mod m_decide; use thunder_runtime as T;
#[repr(C)] struct Run { rounds: i64, value: i64, site: i32 }
extern "C" { fn thunder_refund(a: i64, d: i64, out: *mut i32, r: *mut Run) -> i32; fn thunder_compound(c: i64, y: i64, out: *mut i64, r: *mut Run) -> i32; }
#[derive(Clone, Copy, PartialEq)] enum Say { Approve, Review }
#[inline(never)] fn refund(cents: i64, days: i64) -> Say { if (0..=10_000).contains(&cents) && (0..=30).contains(&days) { Say::Approve } else { Say::Review } }
#[inline(never)] fn compound(cents: i64, years: i64) -> Option<i64> { let mut total = cents; for _ in 0..years { total = total.checked_add(total.checked_mul(5)?.div_euclid(100))?; } Some(total) }
fn time<I, O>(name: &str, xs: &[I], mut f: impl FnMut(&I) -> O) {
  for x in xs { black_box(f(black_box(x))); }
  let before = N.load(Relaxed); for x in xs { black_box(f(black_box(x))); } let allocs = (N.load(Relaxed) - before) as f64 / xs.len() as f64;
  let mut s: Vec<f64> = (0..400).map(|_| { let t = Instant::now(); for x in xs { black_box(f(black_box(x))); } t.elapsed().as_nanos() as f64 / xs.len() as f64 }).collect(); s.sort_by(|a, b| a.total_cmp(b));
  println!("{name:34} median {:9.2} ns   p99 {:9.2} ns   allocations/call {allocs}", s[200], s[395]);
}
fn main() {
  let mut z = 12345u64; let mut next = || { z ^= z << 13; z ^= z >> 7; z ^= z << 17; z }; let xs: Vec<(i64, i64)> = (0..2048).map(|_| ((next() % 20000) as i64, (next() % 60) as i64)).collect();
  let vs: Vec<(T::Value, T::Value, T::Value)> = xs.iter().map(|(a, d)| (T::money(&format!("{}.{:02}", a / 100, a % 100)), T::int(&d.to_string()), T::int(&a.to_string()))).collect();
  for (a, d) in &xs { let mut r = Run { rounds: 1 << 40, value: 0, site: 0 }; let mut o = 9; let mut c = 0; unsafe { assert_eq!(thunder_refund(*a, *d, &mut o, &mut r), 0); assert_eq!(o == 0, refund(*a, *d) == Say::Approve); assert_eq!(thunder_compound(*a, *d, &mut c, &mut r), 0); assert_eq!(Some(c), compound(*a, *d)); } }
  time("refund, handwritten Rust", &xs, |x| refund(x.0, x.1));
  time("refund, Thunder machine code", &xs, |x| { let mut r = Run { rounds: 1 << 40, value: 0, site: 0 }; let mut o = 0; unsafe { thunder_refund(x.0, x.1, &mut o, &mut r) }; o });
  time("refund, Thunder's generated Rust", &vs, |x| m_decide::refund(x.0.clone(), x.1.clone()));
  time("compound, handwritten Rust", &xs, |x| compound(x.0, x.1));
  time("compound, Thunder machine code", &xs, |x| { let mut r = Run { rounds: 1 << 40, value: 0, site: 0 }; let mut o = 0; unsafe { thunder_compound(x.0, x.1, &mut o, &mut r) }; o });
  time("compound, Thunder's generated Rust", &vs[..256], |x| m_decide::compound(x.2.clone(), x.1.clone()));
}
