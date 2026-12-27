// thunder_runtime.rs: written by the Thunder compiler next to compiled Rust. Standard library only, no crates.
//
// One meaning of Thunder: every value and rule here is a line-by-line port of the Thunder engine's own value code
// (compiler/src/core/engine-values.mjs), which itself follows the Python target. The same program prints the same
// output, and fails with the same words, on Python, the Thunder engine, compiled TypeScript, and compiled Rust
// (compiler/test/core-engines.mjs checks every Core test program on all of them).
//
// Values:   whole number -> Int (arbitrary size)   decimal number -> Dec (exact, like Python's Decimal)
//           money -> Money                         text -> Text   yes/no -> Bool   nothing -> Nothing
//           list -> List (shared, like Python's)   a pair from a map -> Tuple   map and set -> Map   record -> Record
//
// An error is a Rust panic carrying a TErr: it unwinds to the nearest frame, which remembers the Thunder line it
// happened on, exactly as the other targets' exceptions do.
#![allow(dead_code, clippy::all, non_snake_case, unused_variables, unused_mut)]

use std::cell::RefCell;
use std::cmp::Ordering;
use std::collections::{HashMap, VecDeque};
use std::fmt::Write as _;
use std::io::Write as _;
use std::rc::Rc;

// Speed-ups. Each keeps the meaning exactly; the compiler writes `false` for one that THUNDER_RUST_REFERENCE names when
// it writes this file, and the reference code beside it runs instead.
//   compare  decimals and money are compared without copying them, and without scaling either one when their sizes
//            already decide the order
//   fields   a record's field, asked for by its own name, is found before the other spellings of the name are made
const SPEEDUP_COMPARE: bool = true;
const SPEEDUP_FIELDS: bool = true;

// ── Whole numbers of any size ───────────────────────────────────────────────────────────────────────────────────

const BASE: u64 = 1_000_000_000;

/// A whole number of any size: sign and magnitude (base 10^9, least significant limb first).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BigInt { neg: bool, mag: Vec<u32> }

fn trim(m: &mut Vec<u32>) { while m.len() > 1 && *m.last().unwrap() == 0 { m.pop(); } if m.is_empty() { m.push(0); } }
fn mag_is_zero(m: &[u32]) -> bool { m.len() == 1 && m[0] == 0 }
fn mag_cmp(a: &[u32], b: &[u32]) -> Ordering {
    if a.len() != b.len() { return a.len().cmp(&b.len()); }
    for i in (0..a.len()).rev() { if a[i] != b[i] { return a[i].cmp(&b[i]); } }
    Ordering::Equal
}
/// The limbs without zero limbs on top (at least one).
fn mag_len(m: &[u32]) -> &[u32] { let mut n = m.len(); while n > 1 && m[n - 1] == 0 { n -= 1; } &m[..n.max(1).min(m.len())] }
fn mag_is_zero_loose(m: &[u32]) -> bool { m.iter().all(|&l| l == 0) }
/// How many decimal digits a trimmed magnitude has (1 for zero).
fn mag_ndigits(m: &[u32]) -> i64 { let (mut top, mut n) = (*m.last().unwrap_or(&0), 1); while top >= 10 { top /= 10; n += 1; } (m.len() as i64 - 1) * 9 + n }
fn mag_add(a: &[u32], b: &[u32]) -> Vec<u32> {
    let mut out = Vec::with_capacity(a.len().max(b.len()) + 1);
    let mut carry = 0u64;
    for i in 0..a.len().max(b.len()) {
        let s = *a.get(i).unwrap_or(&0) as u64 + *b.get(i).unwrap_or(&0) as u64 + carry;
        out.push((s % BASE) as u32);
        carry = s / BASE;
    }
    if carry > 0 { out.push(carry as u32); }
    trim(&mut out);
    out
}
/// a - b, where a >= b.
fn mag_sub(a: &[u32], b: &[u32]) -> Vec<u32> {
    let mut out = Vec::with_capacity(a.len());
    let mut borrow = 0i64;
    for i in 0..a.len() {
        let mut d = a[i] as i64 - *b.get(i).unwrap_or(&0) as i64 - borrow;
        if d < 0 { d += BASE as i64; borrow = 1; } else { borrow = 0; }
        out.push(d as u32);
    }
    trim(&mut out);
    out
}
fn mag_mul(a: &[u32], b: &[u32]) -> Vec<u32> {
    if mag_is_zero(a) || mag_is_zero(b) { return vec![0]; }
    let mut acc = vec![0u64; a.len() + b.len() + 1];
    for (i, &x) in a.iter().enumerate() {
        let mut carry = 0u64;
        for (j, &y) in b.iter().enumerate() {
            let t = acc[i + j] + x as u64 * y as u64 + carry;
            acc[i + j] = t % BASE;
            carry = t / BASE;
        }
        let mut k = i + b.len();
        while carry > 0 { let t = acc[k] + carry; acc[k] = t % BASE; carry = t / BASE; k += 1; }
    }
    let mut out: Vec<u32> = acc.into_iter().map(|x| x as u32).collect();
    trim(&mut out);
    out
}
fn mag_mul_small(a: &[u32], m: u32) -> Vec<u32> {
    let mut out = Vec::with_capacity(a.len() + 1);
    let mut carry = 0u64;
    for &x in a { let t = x as u64 * m as u64 + carry; out.push((t % BASE) as u32); carry = t / BASE; }
    if carry > 0 { out.push(carry as u32); }
    trim(&mut out);
    out
}
fn mag_u128(m: &[u32]) -> u128 { m.iter().rev().fold(0, |v, &l| v * BASE as u128 + l as u128) }
fn mag_of(mut u: u128) -> Vec<u32> {
    let mut mag = Vec::new();
    loop { mag.push((u % BASE as u128) as u32); u /= BASE as u128; if u == 0 { return mag; } }
}
/// (quotient, remainder) of magnitudes; b is not zero.
fn mag_divmod(a: &[u32], b: &[u32]) -> (Vec<u32>, Vec<u32>) {
    if mag_cmp(a, b) == Ordering::Less { return (vec![0], a.to_vec()); }
    if a.len() <= 4 { let (x, y) = (mag_u128(a), mag_u128(b)); return (mag_of(x / y), mag_of(x % y)); } // under 10^36
    if b.len() == 1 {
        let d = b[0] as u64;
        let mut q = vec![0u32; a.len()];
        let mut r = 0u64;
        for i in (0..a.len()).rev() { let cur = r * BASE + a[i] as u64; q[i] = (cur / d) as u32; r = cur % d; }
        trim(&mut q);
        return (q, vec![r as u32]);
    }
    let mut q = vec![0u32; a.len()];
    let mut r: Vec<u32> = vec![0];
    for i in (0..a.len()).rev() {
        // r = r * BASE + a[i]
        let mut nr = Vec::with_capacity(r.len() + 1);
        nr.push(a[i]);
        nr.extend_from_slice(&r);
        trim(&mut nr);
        r = nr;
        if mag_cmp(&r, b) == Ordering::Less { continue; }
        // The quotient digit, by binary search between estimates.
        let (mut lo, mut hi) = (0u64, BASE - 1);
        while lo < hi {
            let mid = (lo + hi + 1) / 2;
            if mag_cmp(&mag_mul_small(b, mid as u32), &r) != Ordering::Greater { lo = mid; } else { hi = mid - 1; }
        }
        q[i] = lo as u32;
        r = mag_sub(&r, &mag_mul_small(b, lo as u32));
    }
    trim(&mut q);
    (q, r)
}

impl BigInt {
    pub fn zero() -> BigInt { BigInt { neg: false, mag: vec![0] } }
    pub fn from_i64(n: i64) -> BigInt {
        let neg = n < 0;
        let mut u = n.unsigned_abs();
        let mut mag = Vec::new();
        if u == 0 { mag.push(0); }
        while u > 0 { mag.push((u % BASE) as u32); u /= BASE; }
        BigInt { neg, mag }
    }
    fn norm(mut self) -> BigInt { trim(&mut self.mag); if mag_is_zero(&self.mag) { self.neg = false; } self }
    pub fn parse(text: &str) -> Option<BigInt> {
        let t = text.trim().replace('_', "");
        let (neg, digits) = if let Some(r) = t.strip_prefix('-') { (true, r.to_string()) } else if let Some(r) = t.strip_prefix('+') { (false, r.to_string()) } else { (false, t.clone()) };
        if digits.is_empty() || !digits.bytes().all(|c| c.is_ascii_digit()) { return None; }
        let bytes = digits.as_bytes();
        let mut mag = Vec::new();
        let mut end = bytes.len();
        while end > 0 {
            let start = end.saturating_sub(9);
            mag.push(std::str::from_utf8(&bytes[start..end]).unwrap().parse::<u32>().unwrap());
            end = start;
        }
        Some(BigInt { neg, mag }.norm())
    }
    pub fn is_zero(&self) -> bool { mag_is_zero(&self.mag) }
    pub fn is_neg(&self) -> bool { self.neg }
    pub fn abs(&self) -> BigInt { BigInt { neg: false, mag: self.mag.clone() } }
    pub fn negate(&self) -> BigInt { BigInt { neg: !self.neg, mag: self.mag.clone() }.norm() }
    pub fn add(&self, o: &BigInt) -> BigInt {
        if self.neg == o.neg { return BigInt { neg: self.neg, mag: mag_add(&self.mag, &o.mag) }.norm(); }
        match mag_cmp(&self.mag, &o.mag) {
            Ordering::Equal => BigInt::zero(),
            Ordering::Greater => BigInt { neg: self.neg, mag: mag_sub(&self.mag, &o.mag) }.norm(),
            Ordering::Less => BigInt { neg: o.neg, mag: mag_sub(&o.mag, &self.mag) }.norm(),
        }
    }
    pub fn sub(&self, o: &BigInt) -> BigInt { self.add(&o.negate()) }
    pub fn mul(&self, o: &BigInt) -> BigInt { BigInt { neg: self.neg != o.neg, mag: mag_mul(&self.mag, &o.mag) }.norm() }
    pub fn mul_small(&self, m: u32) -> BigInt { BigInt { neg: self.neg, mag: mag_mul_small(&self.mag, m) }.norm() }
    /// Truncated division (toward zero), as JavaScript's BigInt / and %.
    pub fn divrem(&self, o: &BigInt) -> (BigInt, BigInt) {
        let (q, r) = mag_divmod(&self.mag, &o.mag);
        (BigInt { neg: self.neg != o.neg, mag: q }.norm(), BigInt { neg: self.neg, mag: r }.norm())
    }
    pub fn cmp(&self, o: &BigInt) -> Ordering {
        match (self.neg, o.neg) {
            (false, true) => Ordering::Greater,
            (true, false) => Ordering::Less,
            (false, false) => mag_cmp(&self.mag, &o.mag),
            (true, true) => mag_cmp(&o.mag, &self.mag),
        }
    }
    pub fn pow10(n: i64) -> BigInt {
        let mut mag = vec![0u32; (n / 9) as usize];
        mag.push(10u32.pow((n % 9) as u32));
        BigInt { neg: false, mag }
    }
    pub fn is_even(&self) -> bool { self.mag[0] % 2 == 0 }
    pub fn to_i64(&self) -> Option<i64> {
        if self.mag.len() > 3 { return None; }
        let mut v: i128 = 0;
        for &l in self.mag.iter().rev() { v = v * BASE as i128 + l as i128; }
        if self.neg { v = -v; }
        if v > i64::MAX as i128 || v < i64::MIN as i128 { None } else { Some(v as i64) }
    }
    /// As bits, 32 to a word, the lowest first: a negative number the way Python's & and >> see it (two's complement).
    fn to_words(&self) -> Vec<u32> {
        let mut w: Vec<u32> = vec![0];
        for &l in self.mag.iter().rev() {
            let mut carry = l as u64;
            for x in w.iter_mut() { let t = *x as u64 * BASE + carry; *x = t as u32; carry = t >> 32; }
            if carry > 0 { w.push(carry as u32); }
        }
        w.push(0); // room for the sign
        if self.neg { flip_sign(&mut w); }
        w
    }
    fn from_words(mut w: Vec<u32>) -> BigInt {
        let neg = w.last().map_or(false, |x| x >> 31 == 1);
        if neg { flip_sign(&mut w); }
        let mut mag: Vec<u32> = vec![0];
        for &x in w.iter().rev() {
            let mut carry = x as u64;
            for l in mag.iter_mut() { let t = ((*l as u64) << 32) + carry; *l = (t % BASE) as u32; carry = t / BASE; }
            while carry > 0 { mag.push((carry % BASE) as u32); carry /= BASE; }
        }
        BigInt { neg, mag }.norm()
    }
    fn bits(&self, o: &BigInt, f: fn(i64, i64) -> i64) -> BigInt {
        if let (Some(x), Some(y)) = (self.to_i64(), o.to_i64()) { return BigInt::from_i64(f(x, y)); }
        let (a, b) = (self.to_words(), o.to_words());
        let at = |w: &[u32], neg: bool, i: usize| *w.get(i).unwrap_or(&if neg { u32::MAX } else { 0 }) as i64;
        BigInt::from_words((0..a.len().max(b.len())).map(|i| f(at(&a, self.neg, i), at(&b, o.neg, i)) as u32).collect())
    }
    fn shift_left(&self, n: usize) -> BigInt {
        let mut w = vec![0u32; n / 32];
        w.push(1 << (n % 32));
        w.push(0);
        self.mul(&BigInt::from_words(w))
    }
    fn shift_right(&self, n: usize) -> BigInt {
        if let Some(x) = self.to_i64() { return BigInt::from_i64(x >> n.min(63)); }
        let w = self.to_words();
        let sign = if self.neg { u32::MAX } else { 0 };
        let at = |i: usize| *w.get(i).unwrap_or(&sign) as u64;
        let k = n / 32;
        BigInt::from_words((0..w.len().saturating_sub(k).max(1)).map(|i| ((at(i + k) | at(i + k + 1) << 32) >> (n % 32)) as u32).collect())
    }
    fn pow(&self, mut n: u64) -> BigInt {
        let (mut out, mut x) = (big(1), self.clone());
        while n > 0 { if n & 1 == 1 { out = out.mul(&x); } n >>= 1; if n > 0 { x = x.mul(&x); } }
        out
    }
    pub fn ndigits(&self) -> i64 {
        // The digits of the top limb, counted without writing them out (this runs after every decimal sum and product).
        let (mut top, mut n) = (*self.mag.last().unwrap(), 1);
        while top >= 10 { top /= 10; n += 1; }
        (self.mag.len() as i64 - 1) * 9 + n
    }
    pub fn digits(&self) -> String {
        let mut s = String::new();
        let mut first = true;
        for &l in self.mag.iter().rev() { if first { let _ = write!(s, "{}", l); first = false; } else { let _ = write!(s, "{:09}", l); } }
        s
    }
    pub fn to_string(&self) -> String { format!("{}{}", if self.neg { "-" } else { "" }, self.digits()) }
}

/// The same number with the other sign, in two's complement.
fn flip_sign(w: &mut [u32]) {
    let mut carry = true;
    for x in w.iter_mut() { let (v, c) = (!*x).overflowing_add(carry as u32); *x = v; carry = c; }
}
fn big(n: i64) -> BigInt { BigInt::from_i64(n) }

// ── Exact decimals: Python's Decimal with its default context (28 digits, half-even when a result is too long) ──

const PREC: i64 = 28;

/// The exponent that means infinity (larger than every number; with the sign, smaller than every number).
const INFINITE: i64 = i64::MAX;
fn no_answer(m: &str) -> ! { raise(py_err("InvalidOperation", m.into())) }

/// sign (true when negative), coefficient >= 0, exponent.
#[derive(Clone, Debug)]
pub struct Dec { pub s: bool, pub c: BigInt, pub e: i64 }

fn p10(n: i64) -> BigInt { BigInt::pow10(n) }

impl Dec {
    pub fn new(s: bool, c: BigInt, e: i64) -> Dec { Dec { s, c, e } }
    pub fn int(n: &BigInt) -> Dec { Dec { s: n.is_neg(), c: n.abs(), e: 0 } }
    pub fn infinite(s: bool) -> Dec { Dec { s, c: big(1), e: INFINITE } }
    pub fn inf(&self) -> bool { self.e == INFINITE }
    /// Decimal("text"): exact; None when the text is not a number.
    pub fn parse(text: &str) -> Option<Dec> {
        let t: String = text.trim().replace('_', "");
        let b = t.as_bytes();
        let mut i = 0;
        let mut neg = false;
        if i < b.len() && (b[i] == b'+' || b[i] == b'-') { neg = b[i] == b'-'; i += 1; }
        let s0 = i;
        while i < b.len() && b[i].is_ascii_digit() { i += 1; }
        let int_part = &t[s0..i];
        let mut frac = "";
        if i < b.len() && b[i] == b'.' { i += 1; let f0 = i; while i < b.len() && b[i].is_ascii_digit() { i += 1; } frac = &t[f0..i]; }
        if int_part.is_empty() && frac.is_empty() { return None; }
        let mut exp: i64 = 0;
        if i < b.len() && (b[i] == b'e' || b[i] == b'E') {
            i += 1;
            let e0 = i;
            if i < b.len() && (b[i] == b'+' || b[i] == b'-') { i += 1; }
            let d0 = i;
            while i < b.len() && b[i].is_ascii_digit() { i += 1; }
            if d0 == i { return None; }
            exp = t[e0..i].parse::<i64>().ok()?;
        }
        if i != b.len() { return None; }
        let digits = format!("{}{}", int_part, frac);
        let c = BigInt::parse(if digits.is_empty() { "0" } else { &digits })?;
        Some(Dec { s: neg, c, e: exp - frac.len() as i64 })
    }
    pub fn is_zero(&self) -> bool { self.c.is_zero() }
    /// _fix: round to 28 significant digits, half to even.
    pub fn fix(self) -> Dec {
        let d = self.c.ndigits() - PREC;
        if d <= 0 || self.inf() { return self; }
        let p = p10(d);
        let (mut q, r) = self.c.divrem(&p);
        let half = p10(d - 1).mul_small(5);
        let c = r.cmp(&half);
        if c == Ordering::Greater || (c == Ordering::Equal && !q.is_even()) { q = q.add(&big(1)); }
        let mut e = self.e + d;
        if q.ndigits() > PREC { q = q.divrem(&big(10)).0; e += 1; }
        Dec { s: self.s, c: q, e }
    }
    pub fn signed(&self) -> BigInt { if self.s { self.c.negate() } else { self.c.clone() } }
    pub fn add(a: &Dec, b: &Dec) -> Dec {
        if a.inf() && b.inf() && a.s != b.s { no_answer("infinity minus infinity has no answer") }
        if a.inf() || b.inf() { return if a.inf() { a.clone() } else { b.clone() }; }
        let e = a.e.min(b.e);
        // Both coefficients are lined up at the smaller exponent. One of them is already there, so only the other is
        // multiplied (by 10 to the difference), and neither is copied: the same sum, without the work of
        // multiplying by 1 and copying both coefficients.
        let scaled;
        let (x, y): (&[u32], &[u32]) = if a.e == b.e { (&a.c.mag, &b.c.mag) }
            else if a.e > e { scaled = a.c.mul(&p10(a.e - e)); (&scaled.mag, &b.c.mag) }
            else { scaled = b.c.mul(&p10(b.e - e)); (&a.c.mag, &scaled.mag) };
        // The signed sum, with a.s and b.s as the signs (what BigInt::add gives for the two signed coefficients).
        let sum = if a.s == b.s { BigInt { neg: a.s, mag: mag_add(x, y) } } else {
            match mag_cmp(x, y) {
                Ordering::Equal => BigInt::zero(),
                Ordering::Greater => BigInt { neg: a.s, mag: mag_sub(x, y) },
                Ordering::Less => BigInt { neg: b.s, mag: mag_sub(y, x) },
            }
        }.norm();
        let s = if sum.is_zero() {
            if a.s && b.s && a.c.is_zero() && b.c.is_zero() { true } else if a.c.is_zero() && b.c.is_zero() { a.s && b.s } else { false }
        } else { sum.is_neg() };
        Dec { s, c: BigInt { neg: false, mag: sum.mag }, e }.fix()
    }
    pub fn negated(&self) -> Dec { Dec { s: !self.s, c: self.c.clone(), e: self.e } }
    pub fn sub(a: &Dec, b: &Dec) -> Dec { Dec::add(a, &b.negated()) }
    pub fn mul(a: &Dec, b: &Dec) -> Dec {
        if a.inf() || b.inf() { if a.is_zero() || b.is_zero() { no_answer("zero times infinity has no answer") } return Dec::infinite(a.s != b.s); }
        Dec { s: a.s != b.s, c: a.c.mul(&b.c), e: a.e + b.e }.fix()
    }
    /// Python's Decimal division: exact when it can be, else 28 digits.
    pub fn div(a: &Dec, b: &Dec) -> Dec {
        let s = a.s != b.s;
        if a.inf() { if b.inf() { no_answer("infinity divided by infinity has no answer") } return Dec::infinite(s); }
        if b.inf() { return Dec { s, c: BigInt::zero(), e: 0 }; }
        if a.c.is_zero() { return Dec { s, c: BigInt::zero(), e: a.e - b.e }.fix(); }
        let shift = b.c.ndigits() - a.c.ndigits() + PREC + 1;
        let mut exp = a.e - b.e - shift;
        let (mut coeff, rem);
        if shift >= 0 { let n = a.c.mul(&p10(shift)); let qr = n.divrem(&b.c); coeff = qr.0; rem = qr.1; }
        else { let d = b.c.mul(&p10(-shift)); let qr = a.c.divrem(&d); coeff = qr.0; rem = qr.1; }
        if !rem.is_zero() {
            if coeff.divrem(&big(5)).1.is_zero() { coeff = coeff.add(&big(1)); }
        } else {
            let ideal = a.e - b.e;
            while exp < ideal && coeff.divrem(&big(10)).1.is_zero() { coeff = coeff.divrem(&big(10)).0; exp += 1; }
        }
        Dec { s, c: coeff, e: exp }.fix()
    }
    /// Decimal % Decimal: the remainder with the sign of the dividend.
    pub fn rem(a: &Dec, b: &Dec) -> Dec {
        if a.inf() { no_answer("infinity has no remainder") }
        if b.inf() { return a.clone(); }
        let e = a.e.min(b.e);
        let x = a.c.mul(&p10(a.e - e));
        let y = b.c.mul(&p10(b.e - e));
        Dec { s: a.s, c: x.divrem(&y).1, e }.fix()
    }
    pub fn neg(&self) -> Dec { (if self.c.is_zero() { Dec { s: false, c: BigInt::zero(), e: self.e } } else { self.negated() }).fix() }
    pub fn abs(&self) -> Dec { Dec { s: false, c: self.c.clone(), e: self.e }.fix() }
    pub fn cmp(a: &Dec, b: &Dec) -> Ordering {
        if a.inf() || b.inf() { let of = |x: &Dec| if !x.inf() { 0 } else if x.s { -1 } else { 1 }; return of(a).cmp(&of(b)); }
        if SPEEDUP_COMPARE { return Dec::cmp_finite(a, b); }
        if a.e == b.e { return if a.s == b.s && !a.s { a.c.cmp(&b.c) } else { a.signed().cmp(&b.signed()) }; }
        let e = a.e.min(b.e);
        let x = a.signed().mul(&p10(a.e - e));
        let y = b.signed().mul(&p10(b.e - e));
        x.cmp(&y)
    }
    /// The order of two finite decimals, as cmp's reference code gives it (the signed coefficients lined up at the
    /// smaller exponent), without copying either: the signs decide first (zero has none, so -0 is 0); then, for the
    /// same sign, the magnitudes, by where their first digit is when that differs, else with one side scaled.
    fn cmp_finite(a: &Dec, b: &Dec) -> Ordering {
        let (am, bm) = (mag_len(&a.c.mag), mag_len(&b.c.mag));
        let sign = |x: &Dec, m: &[u32]| if mag_is_zero_loose(m) { 0 } else if x.s { -1 } else { 1 };
        let (sa, sb) = (sign(a, am), sign(b, bm));
        if sa != sb || sa == 0 { return sa.cmp(&sb); }
        let by_mag = if a.e == b.e { mag_cmp(am, bm) } else {
            // The place of the first digit (digits + exponent): a larger one is a larger magnitude.
            let (pa, pb) = (mag_ndigits(am) + a.e, mag_ndigits(bm) + b.e);
            if pa != pb { pa.cmp(&pb) }
            else if a.e > b.e { let x = mag_mul(am, &p10(a.e - b.e).mag); mag_cmp(mag_len(&x), bm) }
            else { let y = mag_mul(bm, &p10(b.e - a.e).mag); mag_cmp(am, mag_len(&y)) }
        };
        if sa < 0 { by_mag.reverse() } else { by_mag }
    }
    /// quantize to exponent `e`, rounding half away from zero.
    pub fn quantize_half_up(&self, e: i64) -> Dec {
        if self.inf() { kind_mismatch("Infinity can't be rounded.".into()) }
        if e <= self.e { return Dec { s: self.s, c: self.c.mul(&p10(self.e - e)), e }; }
        let p = p10(e - self.e);
        let (mut q, r) = self.c.divrem(&p);
        if r.mul_small(2).cmp(&p) != Ordering::Less { q = q.add(&big(1)); }
        Dec { s: self.s, c: q, e }
    }
    pub fn is_integral(&self) -> bool { if self.inf() { return false; } if self.e >= 0 { return true; } self.c.divrem(&p10(-self.e)).1.is_zero() }
    /// int(d): toward zero.
    pub fn to_bigint(&self) -> BigInt {
        let v = if self.e >= 0 { self.c.mul(&p10(self.e)) } else { self.c.divrem(&p10(-self.e)).0 };
        if self.s { v.negate() } else { v }
    }
    /// str(Decimal): Python's to-scientific-string.
    pub fn to_sci(&self) -> String {
        if self.inf() { return if self.s { "-infinity" } else { "infinity" }.into(); }
        let digits = self.c.digits();
        let n = digits.len() as i64;
        let left = self.e + n;
        let dot = if self.e <= 0 && left > -6 { left } else { 1 };
        let (ip, fp) = if dot <= 0 { ("0".to_string(), format!(".{}{}", "0".repeat((-dot) as usize), digits)) }
            else if dot >= n { (format!("{}{}", digits, "0".repeat((dot - n) as usize)), String::new()) }
            else { (digits[..dot as usize].to_string(), format!(".{}", &digits[dot as usize..])) };
        let ex = if left == dot { String::new() } else { format!("E{}{}", if left - dot >= 0 { "+" } else { "" }, left - dot) };
        format!("{}{}{}{}", if self.s { "-" } else { "" }, ip, fp, ex)
    }
    /// format(d, "f") or format(d, ",.Nf").
    pub fn to_fixed(&self, places: Option<i64>, group: bool) -> String {
        if self.inf() { return self.to_sci(); }
        let d = match places { Some(p) => self.round_half_even(-p), None => self.clone() };
        let digits = d.c.digits();
        let n = digits.len() as i64;
        let dot = if d.is_zero() && d.e > 0 { n } else { d.e + n }; // 0E+1 is 0
        let (mut ip, fp) = if dot < 0 { ("0".to_string(), format!("{}{}", "0".repeat((-dot) as usize), digits)) }
            else if dot > n { (format!("{}{}", digits, "0".repeat((dot - n) as usize)), String::new()) }
            else { (if dot == 0 { "0".to_string() } else { digits[..dot as usize].to_string() }, digits[dot as usize..].to_string()) };
        if group {
            let b: Vec<char> = ip.chars().collect();
            let mut g = String::new();
            for (i, ch) in b.iter().enumerate() { if i > 0 && (b.len() - i) % 3 == 0 { g.push(','); } g.push(*ch); }
            ip = g;
        }
        format!("{}{}{}", if d.s { "-" } else { "" }, ip, if fp.is_empty() { String::new() } else { format!(".{}", fp) })
    }
    pub fn round_half_even(&self, e: i64) -> Dec {
        if e <= self.e { return Dec { s: self.s, c: self.c.mul(&p10(self.e - e)), e }; }
        let p = p10(e - self.e);
        let (mut q, r) = self.c.divrem(&p);
        let c = r.mul_small(2).cmp(&p);
        if c == Ordering::Greater || (c == Ordering::Equal && !q.is_even()) { q = q.add(&big(1)); }
        Dec { s: self.s, c: q, e }
    }
    /// A key equal for equal numbers (1 and 1.0 and 1.00 are the same map key, as in Python).
    pub fn key(&self) -> String {
        if self.inf() { return if self.s { "-inf" } else { "inf" }.into(); }
        if self.c.is_zero() { return "0".to_string(); }
        let mut c = self.c.clone();
        let mut e = self.e;
        loop { let (q, r) = c.divrem(&big(10)); if !r.is_zero() { break; } c = q; e += 1; }
        format!("{}{}e{}", if self.s { "-" } else { "" }, c.digits(), e)
    }
}

// ── Errors ─────────────────────────────────────────────────────────────────────────────────────────────────────

/// An error: a Thunder one (code TC5xx and its words) or one Python itself would raise (its type and message).
#[derive(Clone, Debug)]
pub struct TErr {
    pub code: Option<&'static str>,
    pub py_type: String,
    pub message: String,
    /// What a KeyError names, as Thunder shows it.
    pub arg: Option<String>,
    /// Where it happened: the frames' files and lines, outermost first.
    pub at: Option<Vec<(String, i64)>>,
}
impl TErr {
    pub fn thunder(&self) -> bool { self.code.is_some() }
}
pub fn thunder_err(code: &'static str, m: String, py_type: &str) -> TErr { TErr { code: Some(code), py_type: py_type.to_string(), message: m, arg: None, at: None } }
pub fn py_err(py_type: &str, m: String) -> TErr { TErr { code: None, py_type: py_type.to_string(), message: m, arg: None, at: None } }

/// Raise an error: it unwinds to the nearest frame (or "If this fails", or an Expect that wants it).
pub fn raise(e: TErr) -> ! {
    if !std::thread::panicking() { HOOK.call_once(say_where); }
    std::panic::panic_any(e)
}
static HOOK: std::sync::Once = std::sync::Once::new();
/// In an app of its own: say a Thunder error's line once, when it leaves Thunder, before what the app's own panic hook does.
fn say_where() {
    let before = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if let Some(e) = info.payload().downcast_ref::<TErr>() {
            if FRAMES.try_with(|f| f.try_borrow().map(|f| !f.is_empty()).unwrap_or(false)).unwrap_or(false) { return; }
            eprintln!("{}", describe_error(e));
        }
        before(info);
    }));
}
pub fn Stop(m: String) -> ! { raise(thunder_err("TC507", m, "Stop")) }
fn rule_broken(m: String) -> ! { raise(thunder_err("TC504", m, "RuleBroken")) }
fn expectation_failed(m: String) -> ! { raise(thunder_err("TC505", m, "ExpectationFailed")) }
fn kind_mismatch(m: String) -> ! { raise(thunder_err("TC506", m, "TypeError")) }
fn conversion_failed(m: String) -> ! { raise(thunder_err("TC509", m, "ValueError")) }
fn missing_value(m: String) -> ! { raise(thunder_err("TC503", m, "LookupError")) }
fn divided_by_zero() -> ! { raise(thunder_err("TC501", "You divided by zero.".to_string(), "ZeroDivisionError")) }
fn type_err(m: String) -> ! { raise(py_err("TypeError", m)) }

/// explain(error) in thunder_runtime.py: the error as a sentence.
pub fn explain_err(e: &TErr) -> String {
    if e.thunder() { return e.message.clone(); }
    let t = e.py_type.as_str();
    if t == "ZeroDivisionError" || t == "DivisionByZero" { return "You divided by zero.".to_string(); }
    if t == "InvalidOperation" { return "This calculation has no answer (for example, zero divided by zero).".to_string(); }
    if t == "KeyError" { return format!("There is no entry for {}.", e.arg.clone().unwrap_or_else(|| "nothing".to_string())); }
    if (t == "TypeError" || t == "AttributeError") && e.message.contains("NoneType") { return "A value was nothing where a value was needed.".to_string(); }
    if t == "TypeError" { return format!("Values of different kinds were mixed ({}).", e.message); }
    if t == "RecursionError" { return "A function called itself too deeply (more than 997 calls inside each other), so it was stopped. Check that it has a step that answers without calling itself and that each call comes closer to it, or use a loop (Repeat, For each) for a long count.".to_string(); }
    format!("{}: {}", t, e.message)
}

/// _code(error) in thunder_runtime.py.
pub fn code_of(e: &TErr) -> &'static str {
    if let Some(c) = e.code { return c; }
    let t = e.py_type.as_str();
    if t == "ZeroDivisionError" || t == "DivisionByZero" { return "TC501"; }
    if (t == "TypeError" || t == "AttributeError") && e.message.contains("NoneType") { return "TC502"; }
    if t == "KeyError" { return "TC503"; }
    if t == "TypeError" { return "TC506"; }
    if t == "RecursionError" { return "TC512"; }
    "TC508"
}

/// "line 3, 998 times over, then line 5": a run of three or more of one line is said once.
pub fn caller_chain(lines: &[String]) -> String {
    let mut parts: Vec<String> = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        let mut j = i;
        while j < lines.len() && lines[j] == lines[i] { j += 1; }
        if j - i >= 3 { parts.push(format!("line {}, {} times over", lines[i], j - i)); }
        else { for k in i..j { parts.push(format!("line {}", lines[k])); } }
        i = j;
    }
    parts.join(", then ")
}

/// describe_error(error): "main.thunder, line 3 (reached from line 7): … [TC501]".
pub fn describe_error(e: &TErr) -> String {
    let at = e.at.clone().unwrap_or_default();
    let mut message = explain_err(e);
    let code = code_of(e);
    if code == "TC508" && !e.thunder() { message = format!("Python code used by this line failed: {}", message); }
    let mut place = match at.last() { Some((f, l)) => format!("{}, line {}", f, l), None => "In the program".to_string() };
    if at.len() > 1 {
        let callers: Vec<String> = at[..at.len() - 1].iter().rev().map(|(_, l)| l.to_string()).collect();
        place = format!("{} (reached from {})", place, caller_chain(&callers));
    }
    format!("{}: {}  [{}]", place, message, code)
}

// ── Values ─────────────────────────────────────────────────────────────────────────────────────────────────────

/// A record's kind: its name, its fields (name and Thunder kind), and the Never rules on each field.
pub struct Kind { pub py: &'static str, pub fields: Vec<(&'static str, &'static str)>, pub rules: Vec<(&'static str, Vec<Rule>)> }
/// A Never rule: broken when `cond` is true of the new value.
pub struct Rule { pub cond: fn(Value) -> Value, pub text: &'static str, pub line: i64 }

/// A record: its kind, and its field values (in declaration order). `extra`: the fields its stored file had that
/// the record does not have, kept in the file (the program does not see them).
pub struct Rec { pub kind: Rc<Kind>, pub f: Vec<(&'static str, Value)>, pub extra: Vec<(String, Value)> }
impl Rec {
    fn get(&self, name: &str) -> Option<Value> { self.f.iter().find(|(k, _)| *k == name).map(|(_, v)| v.clone()) }
    fn has(&self, name: &str) -> bool { self.f.iter().any(|(k, _)| *k == name) }
}

/// What a list holds: its items are v[at..], so that taking the first item, or putting one before it, moves nothing.
#[derive(Clone)]
pub struct Items { v: Vec<Value>, at: usize }
impl std::ops::Deref for Items { type Target = [Value]; fn deref(&self) -> &[Value] { &self.v[self.at..] } }
impl std::ops::DerefMut for Items { fn deref_mut(&mut self) -> &mut [Value] { &mut self.v[self.at..] } }
impl From<Vec<Value>> for Items { fn from(v: Vec<Value>) -> Items { Items { v, at: 0 } } }
impl Items {
    pub fn push(&mut self, x: Value) { self.v.push(x); }
    pub fn remove(&mut self, i: usize) -> Value {
        if i > 0 { return self.v.remove(self.at + i); }
        let x = std::mem::replace(&mut self.v[self.at], Nothing);
        self.at += 1;
        if self.at > 16 && self.at > self.v.len() / 4 * 3 { self.v.drain(..self.at); self.at = 0; }
        x
    }
    pub fn insert(&mut self, i: usize, x: Value) {
        if i > 0 { self.v.insert(self.at + i, x); return; }
        if self.at == 0 { self.at = self.v.len() + 4; self.v.splice(0..0, std::iter::repeat(Nothing).take(self.at)); }
        self.at -= 1;
        self.v[self.at] = x;
    }
}

/// Whether two keys Python counts as one are one key in Thunder too. Yes/no is not a number, so true is not the key 1
/// and false is not the key 0 (in Python they are), also inside a list used as a key.
fn alike(a: &Value, b: &Value) -> bool {
    if matches!(a, Bool(_)) || matches!(b, Bool(_)) { return matches!(a, Bool(_)) && matches!(b, Bool(_)); }
    let xs: Vec<Value> = match a { Tuple(x) => x.iter().cloned().collect(), List(x) => x.borrow().iter().cloned().collect(), _ => return true };
    let ys: Vec<Value> = match b { Tuple(y) => y.iter().cloned().collect(), List(y) => y.borrow().iter().cloned().collect(), _ => return true };
    xs.iter().zip(ys.iter()).all(|(p, q)| alike(p, q))
}

/// What two equal keys share: a whole number, text, or any other key written out.
#[derive(Clone, PartialEq, Eq, Hash)]
enum Key { Num(i64), Text(Rc<String>), Other(String) }

/// A Python dict: insertion order kept; keys equal the way Python compares them (1 == 1.0 == True). A set is a map
/// whose keys are its items. `entries` keeps a gap where one was removed; nothing is kept before `first`.
#[derive(Clone, Default)]
pub struct PyDict { entries: Vec<Option<(Value, Value)>>, index: HashMap<Key, usize>, first: usize, set: bool }
impl PyDict {
    pub fn new() -> PyDict { PyDict::default() }
    /// The entry for k: the one Python finds, unless one key is yes/no and the other a number (alike).
    fn at(&self, k: &Value) -> Option<&(Value, Value)> { self.index.get(&key_of(k)).and_then(|&i| self.entries[i].as_ref()).filter(|e| alike(&e.0, k)) }
    pub fn has(&self, k: &Value) -> bool { self.at(k).is_some() }
    pub fn get(&self, k: &Value) -> Option<Value> { self.at(k).map(|(_, v)| v.clone()) }
    pub fn set(&mut self, k: Value, v: Value) {
        let id = key_of(&k);
        let is_set = self.set;
        if let Some(&i) = self.index.get(&id) {
            if let Some(e) = self.entries[i].as_mut() {
                // Yes and 1 (or no and 0) can't both be keys: not every language Thunder runs on can keep them apart here.
                if !alike(&e.0, &k) {
                    if is_set { kind_mismatch(format!("This set already holds {}, so {} can't be in it too. Keep yes/no and numbers in separate sets.", show_s(&e.0), show_s(&k))) }
                    kind_mismatch(format!("This map already has the key {}, so {} can't be a key in it too. Keep yes/no and numbers in separate maps.", show_s(&e.0), show_s(&k)))
                }
                e.1 = v;
            }
            return;
        }
        self.index.insert(id, self.entries.len());
        self.entries.push(Some((key_copy(k), v)));
    }
    pub fn delete(&mut self, k: &Value) {
        if self.at(k).is_none() { return; }
        let i = match self.index.remove(&key_of(k)) { Some(i) => i, None => return };
        self.entries[i] = None;
        while let Some(None) = self.entries.last() { self.entries.pop(); }
        while let Some(None) = self.entries.get(self.first) { self.first += 1; }
        self.first = self.first.min(self.entries.len());
        // Mostly gaps: close them up.
        if self.entries.len() > 2 * self.index.len() + 16 {
            let mut to = vec![0; self.entries.len()];
            let mut n = 0;
            for (i, e) in self.entries.iter().enumerate() { if e.is_some() { to[i] = n; n += 1; } }
            for i in self.index.values_mut() { *i = to[*i]; }
            self.entries.retain(|e| e.is_some());
            self.first = 0;
        }
    }
    pub fn len(&self) -> usize { self.index.len() }
    fn iter(&self) -> impl DoubleEndedIterator<Item = &(Value, Value)> { self.entries[self.first..].iter().flatten() }
    pub fn pairs(&self) -> Vec<(Value, Value)> { self.iter().cloned().collect() }
    pub fn keys(&self) -> Vec<Value> { self.iter().map(|(k, _)| k.clone()).collect() }
    pub fn values(&self) -> Vec<Value> { self.iter().map(|(_, v)| v.clone()).collect() }
}

#[derive(Clone)]
pub enum Value {
    Nothing,
    Bool(bool),
    Int(BigInt),
    Dec(Dec),
    Money(Dec),
    Text(Rc<String>),
    List(Rc<RefCell<Items>>),
    Tuple(Rc<Vec<Value>>),
    Map(Rc<RefCell<PyDict>>),
    /// A queue: items in a row that is quick at both ends (Python's collections.deque). The items sit in a ring of
    /// slots, so adding or taking at either end moves no other item. Held by reference, as a list is.
    Queue(Rc<RefCell<VecDeque<Value>>>),
    Record(Rc<RefCell<Rec>>),
    Date(i64, i64, i64),
    Func(Rc<FuncVal>),
    NotGiven,
}
/// A function kept as a value (the function double): what it uses of the functions around it, and how to run it.
pub struct FuncVal { id: &'static str, text: &'static str, n: usize, caps: Vec<Value>, run: fn(Vec<Value>) -> Value }
use Value::*;

pub fn make_function(id: &'static str, text: &'static str, n: usize, caps: Vec<Value>, run: fn(Vec<Value>) -> Value) -> Value { Func(Rc::new(FuncVal { id, text, n, caps, run })) }
/// check with x: calls the function a name holds.
pub fn call_function(f: Value, given: Value) -> Value {
    let xs: Vec<Value> = py_iter(given).into_iter().collect();
    let v = match &f { Func(v) => v.clone(), _ => kind_mismatch(format!("This needs a function to call, but it is {}.", describe(&f))) };
    if xs.len() != v.n { kind_mismatch(format!("\"{}\" receives {} value{}, but {} {} given.", v.text, v.n, if v.n == 1 { "" } else { "s" }, xs.len(), if xs.len() == 1 { "was" } else { "were" })) }
    let mut all = v.caps.clone(); all.extend(xs);
    (v.run)(all)
}

pub const NOT_GIVEN: Value = Value::NotGiven;
pub const NOTHING: Value = Value::Nothing;

/// A name's value, or the error for a name no line has set yet.
pub fn was_set(v: Value, py: &str) -> Value {
    if matches!(v, NotGiven) { missing_value(format!("\"{}\" has no value here: the line that sets it has not run.", py.replace('_', " ").trim())) }
    v
}

/// Values the generated code writes literally.
pub fn int(text: &str) -> Value { Int(BigInt::parse(text).expect("a whole number literal")) }
pub fn int_n(n: i64) -> Value { Int(big(n)) }
pub fn dec(text: &str) -> Value { Dec(Dec::parse(text).expect("a decimal literal")) }
pub fn money(text: &str) -> Value { money_of(&text_v(text)) }
pub fn text(s: &str) -> Value { Text(Rc::new(s.to_string())) }
pub fn text_v(s: &str) -> Value { Text(Rc::new(s.to_string())) }
pub fn string(s: String) -> Value { Text(Rc::new(s)) }
pub fn yes(b: bool) -> Value { Bool(b) }
pub fn list(items: Vec<Value>) -> Value { List(Rc::new(RefCell::new(items.into()))) }
pub fn new_map() -> Value { map_v(PyDict::new()) }
fn map_v(m: PyDict) -> Value { Map(Rc::new(RefCell::new(m))) }
fn is_set(v: &Value) -> bool { matches!(v, Map(m) if m.borrow().set) }
pub fn infinity() -> Value { Dec(Dec::infinite(false)) }
pub fn tuple(items: Vec<Value>) -> Value { Tuple(Rc::new(items)) }
pub fn date(t: &str) -> Value { match parse_date(t) { Some(d) => d, None => conversion_failed(format!("{} is not a date (write it as YYYY-MM-DD).", describe(&text(t)))) } }
pub fn today() -> Value {
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
    let (y, m, d) = civil_from_days(secs.div_euclid(86400) + local_offset_days());
    Date(y, m, d)
}
fn local_offset_days() -> i64 { 0 }
fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m, d)
}

/// date.fromisoformat for YYYY-MM-DD (and YYYYMMDD); None when it is not a date.
fn parse_date(text: &str) -> Option<Value> {
    let t = text.as_bytes();
    let digits = |s: &[u8]| s.iter().all(|c| c.is_ascii_digit());
    let (y, mo, d) = if t.len() == 10 && t[4] == b'-' && t[7] == b'-' && digits(&t[0..4]) && digits(&t[5..7]) && digits(&t[8..10]) { (&text[0..4], &text[5..7], &text[8..10]) }
        else if t.len() == 8 && digits(t) { (&text[0..4], &text[4..6], &text[6..8]) }
        else if t.len() == 9 && digits(&t[0..4]) && ((t[4] == b'-' && digits(&t[5..9])) || (t[6] == b'-' && digits(&t[0..6]) && digits(&t[7..9]))) {
            if t[4] == b'-' { (&text[0..4], &text[5..7], &text[7..9]) } else { (&text[0..4], &text[4..6], &text[7..9]) }
        } else { return None; };
    let (y, mo, d): (i64, i64, i64) = (y.parse().ok()?, mo.parse().ok()?, d.parse().ok()?);
    let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    let days = [31, if leap { 29 } else { 28 }, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if y < 1 || mo < 1 || mo > 12 || d < 1 || d > days[(mo - 1) as usize] { return None; }
    Some(Date(y, mo, d))
}
fn iso(y: i64, m: i64, d: i64) -> String { format!("{:04}-{:02}-{:02}", y, m, d) }

// ── Kinds ──────────────────────────────────────────────────────────────────────────────────────────────────────

fn is_int(v: &Value) -> bool { matches!(v, Int(_)) }
fn is_number(v: &Value) -> bool { matches!(v, Int(_) | Dec(_)) } // _is_number: never yes/no
fn is_int_like(v: &Value) -> bool { matches!(v, Int(_) | Bool(_)) }
fn is_num_like(v: &Value) -> bool { matches!(v, Int(_) | Bool(_) | Dec(_)) }
fn as_big(v: &Value) -> BigInt { match v { Int(n) => n.clone(), Bool(b) => big(if *b { 1 } else { 0 }), _ => BigInt::zero() } }
fn dec_of(v: &Value) -> Dec { match v { Dec(d) => d.clone(), Int(n) => Dec::int(n), Bool(b) => Dec::int(&big(if *b { 1 } else { 0 })), _ => Dec::int(&BigInt::zero()) } }
fn num_cmp(a: &Value, b: &Value) -> Ordering { if let (Int(x), Int(y)) = (a, b) { x.cmp(y) } else if is_int_like(a) && is_int_like(b) { as_big(a).cmp(&as_big(b)) } else { Dec::cmp(&dec_of(a), &dec_of(b)) } }

/// Python's type name, as its error messages print it.
pub fn type_name(v: &Value) -> String {
    match v {
        Nothing => "NoneType".into(),
        Bool(_) => "bool".into(),
        Int(_) => "int".into(),
        Text(_) => "str".into(),
        Dec(_) => "decimal.Decimal".into(),
        Money(_) => "Money".into(),
        List(_) => "list".into(),
        Tuple(_) => "tuple".into(),
        Queue(_) => "collections.deque".into(),
        Map(_) => if is_set(v) { "set" } else { "dict" }.into(),
        Date(..) => "datetime.date".into(),
        Record(r) => r.borrow().kind.py.to_string(),
        Func(_) => "function".into(),
        NotGiven => "_NotGiven".into(),
    }
}
fn short_name(v: &Value) -> String { match v { Dec(_) => "Decimal".into(), Date(..) => "date".into(), _ => type_name(v) } }

/// _describe(v) in thunder_runtime.py.
pub fn describe(v: &Value) -> String {
    match v {
        Nothing => "nothing".into(),
        Bool(_) => "a yes/no value".into(),
        Text(s) => format!("the text \"{}\"", s),
        Int(_) | Dec(_) => format!("the number {}", show_s(v)),
        Money(_) => money_str(v),
        Func(f) => format!("the function {}", f.text),
        Queue(_) => "a queue".into(),
        _ => format!("a value ({})", short_name(v)),
    }
}

fn money_str(v: &Value) -> String {
    if let Money(a) = v {
        let places = if a.e < 0 { 2.max(-a.e) } else { 2 };
        format!("{}{}", if a.s && !a.c.is_zero() { "-$" } else { "$" }, a.abs().to_fixed(Some(places), true))
    } else { String::new() }
}

thread_local! { static INSIDE: std::cell::Cell<usize> = const { std::cell::Cell::new(0) }; }
/// One value inside another, for as long as this is held. Records that hold each other have no end: that is an error.
struct Inside;
impl Inside {
    fn enter() -> Inside {
        let n = INSIDE.with(|d| { d.set(d.get() + 1); d.get() });
        let held = Inside;
        if n > 100_000 { raise(py_err("RecursionError", "maximum recursion depth exceeded".into())) }
        held
    }
}
impl Drop for Inside { fn drop(&mut self) { INSIDE.with(|d| d.set(d.get() - 1)); } }
fn holds_others(v: &Value) -> bool { matches!(v, List(_) | Tuple(_) | Map(_) | Record(_) | Queue(_)) }
fn each_s<'a>(items: impl Iterator<Item = &'a Value>, f: fn(&Value) -> String) -> String { items.map(f).collect::<Vec<_>>().join(", ") }

/// show(v): a value the way Thunder says it.
pub fn show_s(v: &Value) -> String {
    let _inside = if holds_others(v) { Some(Inside::enter()) } else { None };
    match v {
        Nothing => "nothing".into(),
        Bool(true) => "yes".into(),
        Bool(false) => "no".into(),
        Dec(d) => { let t = d.to_fixed(None, false); let t = if t.contains('.') { t.trim_end_matches('0').trim_end_matches('.').to_string() } else { t }; if t == "-0" { "0".to_string() } else { t } } // zero has no sign
        List(items) => format!("[{}]", each_s(items.borrow().iter(), show_s)),
        Tuple(items) => format!("[{}]", each_s(items.iter(), show_s)),
        Queue(items) => format!("[{}]", each_s(items.borrow().iter(), show_s)), // front first, as a list of the same items
        Map(m) if m.borrow().set => format!("{{{}}}", each_s(m.borrow().iter().map(|(k, _)| k), show_s)),
        Map(m) => format!("{{{}}}", m.borrow().iter().map(|(k, x)| format!("{}: {}", show_s(k), show_s(x))).collect::<Vec<_>>().join(", ")),
        Record(r) => { let r = r.borrow(); format!("{}({})", r.kind.py.trim_end_matches('_'), r.kind.fields.iter().map(|(f, _)| format!("{}: {}", f.replace('_', " ").trim(), show_s(&r.get(f).unwrap_or(Nothing)))).collect::<Vec<_>>().join(", ")) }
        Date(y, m, d) => iso(*y, *m, *d),
        Func(f) => format!("the function {}", f.text),
        _ => py_str_s(v),
    }
}

/// Python's repr(v).
pub fn py_repr(v: &Value) -> String {
    let _inside = if holds_others(v) { Some(Inside::enter()) } else { None };
    match v {
        Text(s) => {
            let q = if s.contains('\'') && !s.contains('"') { '"' } else { '\'' };
            let mut out = String::new();
            for ch in s.chars() {
                let cp = ch as u32;
                if ch == '\\' { out.push_str("\\\\"); }
                else if ch == q { out.push('\\'); out.push(q); }
                else if ch == '\n' { out.push_str("\\n"); }
                else if ch == '\r' { out.push_str("\\r"); }
                else if ch == '\t' { out.push_str("\\t"); }
                else if cp < 0x20 || cp == 0x7f { let _ = write!(out, "\\x{:02x}", cp); }
                else { out.push(ch); }
            }
            format!("{}{}{}", q, out, q)
        }
        Nothing => "None".into(),
        Bool(b) => if *b { "True".into() } else { "False".into() },
        Int(n) => n.to_string(),
        Dec(d) => format!("Decimal('{}')", d.to_sci()),
        Money(a) => format!("Money('{}')", a.to_fixed(None, false)),
        List(items) => format!("[{}]", each_s(items.borrow().iter(), py_repr)),
        Queue(items) => format!("deque([{}])", each_s(items.borrow().iter(), py_repr)),
        Tuple(items) => if items.len() == 1 { format!("({},)", py_repr(&items[0])) } else { format!("({})", each_s(items.iter(), py_repr)) },
        Map(m) if m.borrow().set => format!("{{{}}}", each_s(m.borrow().iter().map(|(k, _)| k), py_repr)),
        Map(m) => format!("{{{}}}", m.borrow().iter().map(|(k, x)| format!("{}: {}", py_repr(k), py_repr(x))).collect::<Vec<_>>().join(", ")),
        Date(y, m, d) => format!("datetime.date({}, {}, {})", y, m, d),
        Record(r) => { let r = r.borrow(); format!("{}({})", r.kind.py, r.kind.fields.iter().map(|(f, _)| format!("{}={}", f, py_repr(&r.get(f).unwrap_or(Nothing)))).collect::<Vec<_>>().join(", ")) }
        Func(f) => format!("the function {}", f.text),
        NotGiven => "not given".into(),
    }
}

/// Python's str(v).
pub fn py_str_s(v: &Value) -> String {
    match v {
        Text(s) => s.to_string(),
        Money(_) => money_str(v),
        Date(y, m, d) => iso(*y, *m, *d),
        Dec(d) => d.to_sci(),
        _ => py_repr(v),
    }
}
pub fn show(v: Value) -> Value { string(show_s(&v)) }
/// Text with holes: the parts, already turned into text, joined.
pub fn cat(parts: Vec<Value>) -> Value { let mut s = String::new(); for p in parts { if let Text(t) = p { s.push_str(&t); } } string(s) }
pub fn len_of(v: Value) -> Value { py_len(&v) }
pub fn is_nothing(v: Value) -> bool { matches!(v, Nothing) }
pub fn tuple_at(v: Value, i: usize) -> Value { match &v { Tuple(t) => t[i].clone(), List(l) => l.borrow()[i].clone(), _ => Nothing } }
/// Stop with "message".
pub fn stop_with(v: Value) -> ! { Stop(py_str_s(&v)) }
pub fn py_str(v: Value) -> Value { string(py_str_s(&v)) }

/// Python's truth value (used only where the generated Python uses it: "where" conditions and Never rules).
pub fn truthy(v: &Value) -> bool {
    match v {
        Nothing | Bool(false) => false,
        Bool(true) => true,
        Int(n) => !n.is_zero(),
        Dec(d) => !d.is_zero(),
        Text(s) => !s.is_empty(),
        List(l) => !l.borrow().is_empty(),
        Tuple(t) => !t.is_empty(),
        Map(m) => m.borrow().len() > 0,
        Queue(q) => !q.borrow().is_empty(),
        _ => true,
    }
}

/// yes_no(v): a condition needs a real yes/no value.
pub fn yes_no(v: Value) -> bool {
    if let Bool(b) = v { return b; }
    kind_mismatch(format!("This needs a yes/no value, but it is {}. Compare it instead, for example: is 0, is empty, is nothing.", describe(&v)))
}

/// _decimal(x) in thunder_runtime.py.
fn to_dec(x: &Value) -> Dec {
    match x {
        Dec(d) => d.clone(),
        Bool(_) => kind_mismatch("A yes/no value was used where a number was needed.".into()),
        Int(n) => Dec::int(n),
        Nothing => kind_mismatch("A value was nothing where a number was needed.".into()),
        _ => kind_mismatch(format!("{} was used where a number was needed.", describe(x))),
    }
}

// ── Money ──────────────────────────────────────────────────────────────────────────────────────────────────────

fn money_of(x: &Value) -> Value {
    match x {
        Money(_) => x.clone(),
        Text(s) => {
            let cleaned = s.replace(',', "").replace('$', "");
            match Dec::parse(cleaned.trim()) { Some(d) => Money(d), None => raise(py_err("InvalidOperation", "[<class 'decimal.ConversionSyntax'>]".into())) }
        }
        _ => Money(to_dec(x)),
    }
}

/// Money._other: the amount of the other side, or a clear error.
fn money_other(other: &Value, verb: &str) -> Dec {
    if let Money(a) = other { return a.clone(); }
    if is_number(other) && num_cmp(other, &Int(BigInt::zero())) == Ordering::Equal { return Dec::int(&BigInt::zero()); }
    kind_mismatch(format!("I can't {} money and {}. Write the number as money, for example $5.", verb, describe(other)))
}

// ── Map keys ───────────────────────────────────────────────────────────────────────────────────────────────────

fn key_of(k: &Value) -> Key {
    match k {
        Text(s) => Key::Text(s.clone()),
        Int(n) => match n.to_i64() { Some(i) => Key::Num(i), None => Key::Other(key_text(k)) },
        Bool(b) => Key::Num(*b as i64),
        Dec(d) if d.e.abs() < 20 && d.c.ndigits() < 40 && d.is_integral() => key_of(&Int(d.to_bigint())), // 1.0 is the same key as 1
        _ => Key::Other(key_text(k)),
    }
}
/// A key written out (text inside a group with its length, so two different groups never look the same).
fn key_text(k: &Value) -> String {
    let _inside = if holds_others(k) { Some(Inside::enter()) } else { None };
    match k {
        Nothing => "N".into(),
        Text(s) => format!("s{}:{}", s.len(), s),
        Bool(_) | Int(_) | Dec(_) => format!("n{}", dec_of(k).key()),
        Money(a) => format!("m{}", a.key()),
        Date(y, m, d) => format!("d{}", iso(*y, *m, *d)),
        Tuple(items) => format!("t({})", items.iter().map(key_text).collect::<Vec<_>>().join(",")),
        List(items) => format!("t({})", items.borrow().iter().map(key_text).collect::<Vec<_>>().join(",")),
        NotGiven => "G".into(),
        Func(_) => kind_mismatch("A function can't be a key, or be in a set.".to_string()),
        _ => type_err(format!("unhashable type: '{}'", type_name(k))),
    }
}
/// A list used as a key is kept as it was then: changing the list later does not change the key.
fn key_copy(k: Value) -> Value { if let List(l) = &k { list(l.borrow().iter().cloned().map(key_copy).collect()) } else { k } }

// ── Python operators ───────────────────────────────────────────────────────────────────────────────────────────

pub fn py_len(v: &Value) -> Value {
    match v {
        Text(s) => int_n(s.chars().count() as i64),
        List(l) => int_n(l.borrow().len() as i64),
        Tuple(t) => int_n(t.len() as i64),
        Map(m) => int_n(m.borrow().len() as i64),
        Queue(q) => int_n(q.borrow().len() as i64),
        _ => type_err(format!("object of type '{}' has no len()", type_name(v))),
    }
}

/// Iterate a value the way Python's for loop does.
pub fn py_iter(v: Value) -> Vec<Value> {
    match &v {
        List(l) => l.borrow().to_vec(),
        Tuple(t) => t.as_ref().clone(),
        Text(s) => s.chars().map(|c| string(c.to_string())).collect(),
        Map(m) => m.borrow().keys(),
        Queue(q) => q.borrow().iter().cloned().collect(),
        _ => type_err(format!("'{}' object is not iterable", type_name(&v))),
    }
}
pub fn py_list(v: Value) -> Value { list(py_iter(v)) }

/// What "For each" goes through: a list is read as it is now, at every step, the way Python's for loop does, so items
/// the steps add, change, or remove are seen. Anything else is gone through as it was when the loop began.
pub enum Each { Fixed(std::vec::IntoIter<Value>) }
impl Iterator for Each {
    type Item = Value;
    fn next(&mut self) -> Option<Value> {
        match self {
            Each::Fixed(it) => it.next(),
        }
    }
}
pub fn each(v: Value) -> Each {
    // For each walks a copy taken when the loop starts: adding to the list inside the loop changes nothing it visits.
    Each::Fixed(py_iter(v).into_iter())
}

pub fn add(a: Value, b: Value) -> Value {
    if let (Int(x), Int(y)) = (&a, &b) { return Int(x.add(y)); }
    if let Money(x) = &a { return Money(Dec::add(x, &money_other(&b, "add"))); }
    if let Money(y) = &b { return Money(Dec::add(y, &money_other(&a, "add"))); }
    if is_int_like(&a) && is_int_like(&b) { return Int(as_big(&a).add(&as_big(&b))); }
    if is_num_like(&a) && is_num_like(&b) { return Dec(Dec::add(&dec_of(&a), &dec_of(&b))); }
    match (&a, &b) {
        (Text(x), Text(y)) => return string(format!("{}{}", x, y)),
        (Text(_), _) => type_err(format!("can only concatenate str (not \"{}\") to str", type_name(&b))),
        (List(x), List(y)) => { let mut v = x.borrow().to_vec(); v.extend(y.borrow().iter().cloned()); return list(v); }
        (List(_), _) => type_err(format!("can only concatenate list (not \"{}\") to list", type_name(&b))),
        (Tuple(x), Tuple(y)) => { let mut v = x.as_ref().clone(); v.extend(y.iter().cloned()); return tuple(v); }
        (Tuple(_), _) => type_err(format!("can only concatenate tuple (not \"{}\") to tuple", type_name(&b))),
        _ => type_err(format!("unsupported operand type(s) for +: '{}' and '{}'", type_name(&a), type_name(&b))),
    }
}

pub fn sub(a: Value, b: Value) -> Value {
    if let (Int(x), Int(y)) = (&a, &b) { return Int(x.sub(y)); }
    if let Money(x) = &a { return Money(Dec::sub(x, &money_other(&b, "subtract"))); }
    if let Money(y) = &b { return Money(Dec::sub(&money_other(&a, "subtract"), y)); }
    if is_int_like(&a) && is_int_like(&b) { return Int(as_big(&a).sub(&as_big(&b))); }
    if is_num_like(&a) && is_num_like(&b) { return Dec(Dec::sub(&dec_of(&a), &dec_of(&b))); }
    type_err(format!("unsupported operand type(s) for -: '{}' and '{}'", type_name(&a), type_name(&b)))
}

fn repeat(seq: &Value, n: &Value) -> Value {
    let k = as_big(n).to_i64().unwrap_or(0);
    match seq {
        Text(s) => string(if k > 0 { s.repeat(k as usize) } else { String::new() }),
        List(l) => { let items = l.borrow(); let mut out = Vec::new(); for _ in 0..k.max(0) { out.extend(items.iter().cloned()); } list(out) }
        _ => Nothing,
    }
}

pub fn mul(a: Value, b: Value) -> Value {
    if let (Int(x), Int(y)) = (&a, &b) { return Int(x.mul(y)); }
    if let Money(x) = &a { if matches!(b, Money(_)) { kind_mismatch("Money can't be multiplied by money.".into()) } return Money(Dec::mul(x, &to_dec(&b))); }
    if let Money(y) = &b { return Money(Dec::mul(y, &to_dec(&a))); }
    if is_int_like(&a) && is_int_like(&b) { return Int(as_big(&a).mul(&as_big(&b))); }
    if is_num_like(&a) && is_num_like(&b) { return Dec(Dec::mul(&dec_of(&a), &dec_of(&b))); }
    let seq = |x: &Value| matches!(x, Text(_) | List(_));
    if seq(&a) { if is_int_like(&b) { return repeat(&a, &b); } type_err(format!("can't multiply sequence by non-int of type '{}'", type_name(&b))) }
    if seq(&b) { if is_int_like(&a) { return repeat(&b, &a); } type_err(format!("can't multiply sequence by non-int of type '{}'", type_name(&a))) }
    type_err(format!("unsupported operand type(s) for *: '{}' and '{}'", type_name(&a), type_name(&b)))
}

pub fn neg(a: Value) -> Value {
    match &a {
        Money(x) => Money(x.neg()),
        Int(_) | Bool(_) => Int(as_big(&a).negate()),
        Dec(d) => Dec(d.neg()),
        _ => type_err(format!("bad operand type for unary -: '{}'", type_name(&a))),
    }
}

/// Python's % on two whole numbers: the sign of the divisor.
pub fn int_mod(a: Value, b: Value) -> Value {
    if !is_int_like(&a) || !is_int_like(&b) {
        if is_num_like(&a) && is_num_like(&b) { return modulo(a, b); }
        type_err(format!("unsupported operand type(s) for %: '{}' and '{}'", type_name(&a), type_name(&b)))
    }
    let (x, y) = (as_big(&a), as_big(&b));
    if y.is_zero() { raise(py_err("ZeroDivisionError", "integer modulo by zero".into())) }
    let mut r = x.divrem(&y).1;
    if !r.is_zero() && r.is_neg() != y.is_neg() { r = r.add(&y); }
    Int(r)
}

fn whole_parts(a: &Value, b: &Value, words: &str) -> (BigInt, BigInt) {
    for v in [a, b] { if !matches!(v, Int(_)) { kind_mismatch(format!("\"{}\" divides whole numbers, but this is {}.", words, describe(v))) } }
    let (x, y) = (as_big(a), as_big(b));
    if y.is_zero() { divided_by_zero() }
    (x, y)
}
/// a / b without the remainder: toward zero (7 / 2 is 3, -7 / 2 is -3).
pub fn int_div(a: Value, b: Value) -> Value { let (x, y) = whole_parts(&a, &b, "without the remainder"); Int(x.divrem(&y).0) }
/// The remainder of a / b, with the sign of a: -7 / 2 leaves -1.
pub fn remainder(a: Value, b: Value) -> Value { let (x, y) = whole_parts(&a, &b, "with its remainder"); Int(x.divrem(&y).1) }
/// a / b rounded down: -7 / 2 is -4, as Python's //.
pub fn floor_div(a: Value, b: Value) -> Value {
    let (x, y) = whole_parts(&a, &b, "rounded down");
    let (q, r) = x.divrem(&y);
    Int(if !r.is_zero() && r.is_neg() != y.is_neg() { q.sub(&big(1)) } else { q })
}

/// divide(a, b) in thunder_runtime.py: always exact.
pub fn divide(a: Value, b: Value) -> Value {
    if let Money(x) = &a {
        if let Money(y) = &b { if y.is_zero() { divided_by_zero() } return Dec(Dec::div(x, y)); }
        let d = to_dec(&b);
        if d.is_zero() { divided_by_zero() }
        return Money(Dec::div(x, &d));
    }
    if matches!(b, Money(_)) { kind_mismatch("A plain number can't be divided by money.".into()) }
    let (x, y) = (to_dec(&a), to_dec(&b));
    if y.is_zero() { divided_by_zero() }
    Dec(Dec::div(&x, &y))
}

/// modulo(a, b) in thunder_runtime.py.
pub fn modulo(a: Value, b: Value) -> Value {
    let money = matches!(a, Money(_));
    let x = if let Money(m) = &a { m.clone() } else { to_dec(&a) };
    let y = if let Money(m) = &b { m.clone() } else { to_dec(&b) };
    if y.is_zero() { divided_by_zero() }
    if let (Int(m), Int(n)) = (&a, &b) {
        let r = m.divrem(n).1;
        return Int(if !r.is_zero() && y.s == (r.cmp(&big(0)) == Ordering::Greater) { r.add(n) } else { r });
    }
    if x.inf() { kind_mismatch("Infinity has no remainder.".into()) }
    if y.inf() { return if x.is_zero() || x.s == y.s { a } else { b }; }
    let mut r = Dec::rem(&x, &y);
    if !r.is_zero() && r.s != (y.s && !y.is_zero()) { r = Dec::add(&r, &y); }
    if money { return Money(r); }
    Dec(r)
}

/// round_to(x, places).
pub fn round_to(x: Value, places: Value) -> Value {
    let whole = match &places { Dec(d) if d.is_integral() => Some(d.to_bigint()), Int(n) => Some(n.clone()), Bool(_) => Some(as_big(&places)), _ => None };
    let p = match whole.and_then(|n| n.to_i64()) {
        Some(p) if (-999999..=999999).contains(&p) => p,
        _ => kind_mismatch(format!("\"round\" needs a whole number of places (at most 999999), but it is {}.", describe(&places))),
    };
    if let Money(m) = &x { return Money(m.quantize_half_up(-p)); }
    if is_int(&x) { return if p >= 0 { x } else { Int(to_dec(&x).quantize_half_up(-p).to_bigint()) }; } // to -2 places: to hundreds
    let d = to_dec(&x).quantize_half_up(-p);
    if p == 0 { Int(d.to_bigint()) } else { Dec(d) }
}

/// The whole number below x or above it.
fn whole_near(x: &Value, way: &str) -> Value { if !is_number(x) { kind_mismatch(format!("Only a number can be rounded {}, but this is {}.", way, describe(x))) } round_to(x.clone(), int_n(0)) }
pub fn round_down(x: Value) -> Value { let n = whole_near(&x, "down"); if num_cmp(&n, &x) == Ordering::Greater { sub(n, int_n(1)) } else { n } }
pub fn round_up(x: Value) -> Value { let n = whole_near(&x, "up"); if num_cmp(&n, &x) == Ordering::Less { add(n, int_n(1)) } else { n } }

fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Nothing, Nothing) | (NotGiven, NotGiven) => true,
        (Bool(x), Bool(y)) => x == y,
        (Int(x), Int(y)) => x == y,
        (Text(x), Text(y)) => x == y,
        (List(x), List(y)) => Rc::ptr_eq(x, y),
        (Tuple(x), Tuple(y)) => Rc::ptr_eq(x, y),
        (Map(x), Map(y)) => Rc::ptr_eq(x, y),
        (Queue(x), Queue(y)) => Rc::ptr_eq(x, y),
        (Record(x), Record(y)) => Rc::ptr_eq(x, y),
        (Func(x), Func(y)) => x.id == y.id && x.caps.iter().zip(y.caps.iter()).all(|(p, q)| same(p, q)),
        _ => false,
    }
}

/// Python ==.
pub fn eq_v(a: &Value, b: &Value) -> bool {
    if same(a, b) { return true; }
    if SPEEDUP_COMPARE { if let (Money(x), Money(y)) = (a, b) { return Dec::cmp(x, y) == Ordering::Equal; } }
    if matches!(a, Money(_)) || matches!(b, Money(_)) {
        let (m, o) = if let Money(m) = a { (m, b) } else if let Money(m) = b { (m, a) } else { unreachable!() };
        if matches!(o, Nothing | Text(_) | Bool(_)) { return false; }
        return Dec::cmp(m, &money_other(o, "compare")) == Ordering::Equal;
    }
    if matches!(a, Nothing) || matches!(b, Nothing) { return false; }
    if matches!(a, Bool(_)) || matches!(b, Bool(_)) { return false; } // yes/no is not a number: true is not 1 (in Python it is)
    if is_num_like(a) && is_num_like(b) { return num_cmp(a, b) == Ordering::Equal; }
    if matches!(a, Text(_)) || matches!(b, Text(_)) { return false; }
    let _inside = if holds_others(a) { Some(Inside::enter()) } else { None };
    match (a, b) {
        (List(x), List(y)) => { let (x, y) = (x.borrow(), y.borrow()); x.len() == y.len() && x.iter().zip(y.iter()).all(|(p, q)| same(p, q) || eq_v(p, q)) }
        (Tuple(x), Tuple(y)) => x.len() == y.len() && x.iter().zip(y.iter()).all(|(p, q)| eq_v(p, q)),
        // A queue equals a queue with the same items in the same order (never a list).
        (Queue(x), Queue(y)) => { let (x, y) = (x.borrow(), y.borrow()); x.len() == y.len() && x.iter().zip(y.iter()).all(|(p, q)| same(p, q) || eq_v(p, q)) }
        (Map(x), Map(y)) => { let (x, y) = (x.borrow(), y.borrow()); x.set == y.set && x.len() == y.len() && x.iter().all(|(k, v)| y.at(k).map_or(false, |(_, w)| eq_v(v, w))) }
        (Record(x), Record(y)) => { let (x, y) = (x.borrow(), y.borrow()); Rc::ptr_eq(&x.kind, &y.kind) && x.kind.fields.iter().all(|(f, _)| eq_v(&x.get(f).unwrap_or(Nothing), &y.get(f).unwrap_or(Nothing))) }
        (Date(a1, b1, c1), Date(a2, b2, c2)) => a1 == a2 && b1 == b2 && c1 == c2,
        _ => false,
    }
}
pub fn eq(a: Value, b: Value) -> Value { Bool(eq_v(&a, &b)) }

fn flip(op: &str) -> &str { match op { "<" => ">", ">" => "<", "<=" => ">=", ">=" => "<=", o => o } }
fn holds(op: &str, c: Ordering) -> bool { match op { "<" => c == Ordering::Less, ">" => c == Ordering::Greater, "<=" => c != Ordering::Greater, _ => c != Ordering::Less } }

/// Python <, >, <=, >= (and == / != through eq).
pub fn compare_v(op: &str, a: &Value, b: &Value) -> bool {
    if op == "==" { return eq_v(a, b); }
    if op == "!=" { return !eq_v(a, b); }
    if SPEEDUP_COMPARE { if let (Money(x), Money(y)) = (a, b) { return holds(op, Dec::cmp(x, y)); } }
    if matches!(a, Money(_)) || matches!(b, Money(_)) {
        let (m, o, o2) = if let Money(m) = a { (m, b, op) } else if let Money(m) = b { (m, a, flip(op)) } else { unreachable!() };
        if matches!(o, Nothing) { type_err(format!("'{}' not supported between instances of 'decimal.Decimal' and 'NoneType'", o2)) }
        return holds(o2, Dec::cmp(m, &money_other(o, "compare")));
    }
    match order(a, b) {
        Some(c) => holds(op, c),
        None => type_err(format!("'{}' not supported between instances of '{}' and '{}'", op, type_name(a), type_name(b))),
    }
}
pub fn compare(op: &str, a: Value, b: Value) -> Value { Bool(compare_v(op, &a, &b)) }

/// The order of two values, or None when Python cannot order them.
fn order(a: &Value, b: &Value) -> Option<Ordering> {
    if is_num_like(a) && is_num_like(b) { return Some(num_cmp(a, b)); }
    if let (Text(x), Text(y)) = (a, b) { return Some(x.as_str().cmp(y.as_str())); }
    if let (Date(..), Date(..)) = (a, b) { return Some(date_num(a).cmp(&date_num(b))); }
    match (a, b) {
        (List(x), List(y)) => Some(order_items(&x.borrow(), &y.borrow())),
        (Tuple(x), Tuple(y)) => Some(order_items(x, y)),
        _ => None,
    }
}
fn order_items(x: &[Value], y: &[Value]) -> Ordering {
    let _inside = Inside::enter();
    for (p, q) in x.iter().zip(y.iter()) {
        if eq_v(p, q) { continue; }
        return if compare_v("<", p, q) { Ordering::Less } else { Ordering::Greater };
    }
    x.len().cmp(&y.len())
}
fn date_num(v: &Value) -> i64 { if let Date(y, m, d) = v { y * 10000 + m * 100 + d } else { 0 } }

/// Python's `item in container`.
pub fn contains_v(container: &Value, item: &Value) -> bool {
    match container {
        Text(s) => { if let Text(t) = item { s.contains(t.as_str()) } else { type_err(format!("'in <string>' requires string as left operand, not {}", type_name(item))) } }
        Map(m) => m.borrow().has(item),
        List(l) => l.borrow().iter().any(|x| same(x, item) || eq_v(x, item)),
        Tuple(t) => t.iter().any(|x| eq_v(x, item)),
        Queue(q) => q.borrow().iter().any(|x| same(x, item) || eq_v(x, item)),
        _ => type_err(format!("argument of type '{}' is not iterable", type_name(container))),
    }
}
/// `item in container`, with the item worked out first (as Python does).
pub fn is_in(item: Value, container: Value) -> Value { Bool(contains_v(&container, &item)) }

/// Python's list.sort / sorted: stable, using < only.
pub fn py_sort_with(items: Vec<Value>, key: Option<&dyn Fn(Value) -> Value>, reverse: bool) -> Vec<Value> {
    sort_by_keys(items.into_iter().map(|v| { let k = match key { Some(f) => f(v.clone()), None => v.clone() }; (v, k) }).collect(), reverse)
}
/// Each item with the key it is sorted by.
fn sort_by_keys(items: Vec<(Value, Value)>, reverse: bool) -> Vec<Value> {
    let mut keyed: Vec<(Value, Value, usize)> = items.into_iter().enumerate().map(|(i, (v, k))| (v, k, i)).collect();
    // A merge sort that calls compare (which can fail) the way JavaScript's stable sort does with this comparator.
    let cmp = |x: &(Value, Value, usize), y: &(Value, Value, usize)| -> Ordering {
        let (l, r) = if reverse { (&y.1, &x.1) } else { (&x.1, &y.1) };
        if compare_v("<", l, r) { return Ordering::Less; }
        let (l2, r2) = if reverse { (&x.1, &y.1) } else { (&y.1, &x.1) };
        if compare_v("<", l2, r2) { return Ordering::Greater; }
        x.2.cmp(&y.2)
    };
    merge_sort(&mut keyed, &cmp);
    keyed.into_iter().map(|x| x.0).collect()
}
fn merge_sort<T: Clone>(v: &mut Vec<T>, cmp: &dyn Fn(&T, &T) -> Ordering) {
    let n = v.len();
    if n < 2 { return; }
    // Short lists, as TimSort (Python's and V8's) sorts them, comparing in the same order so that a comparison that
    // fails (mixed kinds) fails the same way: count the first run, then binary insertion for the rest.
    if n <= 64 {
        let mut run = 2;
        let descending = cmp(&v[1], &v[0]) == Ordering::Less;
        while run < n {
            let o = cmp(&v[run], &v[run - 1]);
            if descending { if o != Ordering::Less { break; } } else if o == Ordering::Less { break; }
            run += 1;
        }
        if descending { v[..run].reverse(); }
        for start in run..n {
            let pivot = v[start].clone();
            let (mut left, mut right) = (0, start);
            while left < right {
                let mid = left + ((right - left) >> 1);
                if cmp(&pivot, &v[mid]) == Ordering::Less { right = mid; } else { left = mid + 1; }
            }
            let mut k = start;
            while k > left { v[k] = v[k - 1].clone(); k -= 1; }
            v[left] = pivot;
        }
        return;
    }
    let mid = n / 2;
    let mut a = v[..mid].to_vec();
    let mut b = v[mid..].to_vec();
    merge_sort(&mut a, cmp);
    merge_sort(&mut b, cmp);
    let (mut i, mut j, mut k) = (0, 0, 0);
    while i < a.len() && j < b.len() { if cmp(&b[j], &a[i]) == Ordering::Less { v[k] = b[j].clone(); j += 1; } else { v[k] = a[i].clone(); i += 1; } k += 1; }
    while i < a.len() { v[k] = a[i].clone(); i += 1; k += 1; }
    while j < b.len() { v[k] = b[j].clone(); j += 1; k += 1; }
}
pub fn py_sort(items: Value, key: Option<Box<dyn Fn(Value) -> Value>>, reverse: bool) -> Value {
    list(py_sort_with(py_iter(items), key.as_deref(), reverse))
}

// ── Attribute-style Python calls the generated code makes on values ────────────────────────────────────────────

fn attr_err(v: &Value, name: &str) -> TErr { py_err("AttributeError", format!("'{}' object has no attribute '{}'", type_name(v), name)) }
fn str_method(v: &Value, name: &str) -> String { if let Text(s) = v { s.to_string() } else { raise(attr_err(v, name)) } }

fn is_split_line(c: char) -> bool { matches!(c, '\n' | '\r' | '\u{0b}' | '\u{0c}' | '\u{1c}' | '\u{1d}' | '\u{1e}' | '\u{85}' | '\u{2028}' | '\u{2029}') }
fn split_lines(s: &str) -> Vec<Value> {
    let chars: Vec<char> = s.chars().collect();
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if is_split_line(c) {
            out.push(string(std::mem::take(&mut cur)));
            if c == '\r' && i + 1 < chars.len() && chars[i + 1] == '\n' { i += 1; }
        } else { cur.push(c); }
        i += 1;
    }
    if !cur.is_empty() { out.push(string(cur)); }
    out
}
/// JavaScript's \s, plus the separators Python's str.split/strip also treat as space.
fn is_py_space(c: char) -> bool {
    matches!(c, '\t' | '\n' | '\u{0b}' | '\u{0c}' | '\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{1c}'..='\u{1f}' | '\u{85}')
}
fn py_split(s: &str) -> Vec<String> { s.split(is_py_space).filter(|x| !x.is_empty()).map(|x| x.to_string()).collect() }
fn py_strip(s: &str) -> String { s.trim_matches(is_py_space).to_string() }

// ── JSON, the way Python's json module reads and writes it ─────────────────────────────────────────────────────

struct JsonErr { msg: String, pos: usize }

fn json_parse(text: &str) -> Value {
    let s: Vec<char> = text.chars().collect();
    // Positions in the message are in UTF-16 units, as JavaScript counts them.
    fn ws(s: &[char], mut i: usize) -> usize { while i < s.len() && matches!(s[i], ' ' | '\t' | '\n' | '\r') { i += 1; } i }
    fn st(s: &[char], begin: usize) -> Result<(String, usize), JsonErr> {
        let mut i = begin + 1;
        let mut out = String::new();
        loop {
            if i >= s.len() { return Err(JsonErr { msg: "Unterminated string starting at".into(), pos: begin }); }
            let ch = s[i];
            if ch == '"' { return Ok((out, i + 1)); }
            if (ch as u32) < 0x20 { return Err(JsonErr { msg: "Invalid control character at".into(), pos: i }); }
            if ch != '\\' { out.push(ch); i += 1; continue; }
            if i + 1 >= s.len() { return Err(JsonErr { msg: "Unterminated string starting at".into(), pos: begin }); }
            let esc = s[i + 1];
            let simple = match esc { '"' => Some('"'), '\\' => Some('\\'), '/' => Some('/'), 'b' => Some('\u{8}'), 'f' => Some('\u{c}'), 'n' => Some('\n'), 'r' => Some('\r'), 't' => Some('\t'), _ => None };
            if let Some(c) = simple { out.push(c); i += 2; continue; }
            if esc != 'u' { return Err(JsonErr { msg: "Invalid \\escape".into(), pos: i }); }
            let hex: String = s[(i + 2).min(s.len())..(i + 6).min(s.len())].iter().collect();
            if hex.len() != 4 || !hex.chars().all(|c| c.is_ascii_hexdigit()) { return Err(JsonErr { msg: "Invalid \\uXXXX escape".into(), pos: i + 1 }); }
            let mut cp = u32::from_str_radix(&hex, 16).unwrap();
            i += 6;
            if (0xd800..=0xdbff).contains(&cp) && i + 1 < s.len() && s[i] == '\\' && s[i + 1] == 'u' {
                let lo_hex: String = s[(i + 2).min(s.len())..(i + 6).min(s.len())].iter().collect();
                if lo_hex.len() == 4 && lo_hex.chars().all(|c| c.is_ascii_hexdigit()) {
                    let lo = u32::from_str_radix(&lo_hex, 16).unwrap();
                    if (0xdc00..=0xdfff).contains(&lo) { cp = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00); i += 6; }
                }
            }
            out.push(char::from_u32(cp).unwrap_or('\u{fffd}'));
        }
    }
    fn num(s: &[char], i: usize) -> Option<(String, bool, usize)> {
        let mut j = i;
        if j < s.len() && s[j] == '-' { j += 1; }
        if j >= s.len() || !s[j].is_ascii_digit() { return None; }
        if s[j] == '0' { j += 1; } else { while j < s.len() && s[j].is_ascii_digit() { j += 1; } }
        let mut frac = false;
        if j + 1 < s.len() && s[j] == '.' && s[j + 1].is_ascii_digit() { frac = true; j += 1; while j < s.len() && s[j].is_ascii_digit() { j += 1; } }
        if j < s.len() && (s[j] == 'e' || s[j] == 'E') {
            let mut k = j + 1;
            if k < s.len() && (s[k] == '+' || s[k] == '-') { k += 1; }
            if k < s.len() && s[k].is_ascii_digit() { while k < s.len() && s[k].is_ascii_digit() { k += 1; } frac = true; j = k; }
        }
        Some((s[i..j].iter().collect(), frac, j))
    }
    fn starts(s: &[char], i: usize, w: &str) -> bool { let w: Vec<char> = w.chars().collect(); i + w.len() <= s.len() && s[i..i + w.len()] == w[..] }
    fn value(s: &[char], i: usize) -> Result<(Value, usize), JsonErr> {
        if i >= s.len() { return Err(JsonErr { msg: "Expecting value".into(), pos: i }); }
        let ch = s[i];
        if ch == '"' { let (t, j) = st(s, i)?; return Ok((string(t), j)); }
        if ch == '{' { return obj(s, i + 1); }
        if ch == '[' { return arr(s, i + 1); }
        if starts(s, i, "null") { return Ok((Nothing, i + 4)); }
        if starts(s, i, "true") { return Ok((Bool(true), i + 4)); }
        if starts(s, i, "false") { return Ok((Bool(false), i + 5)); }
        if let Some((t, frac, j)) = num(s, i) {
            // Past this, writing the number out could take all the memory there is.
            if frac && !Dec::parse(&t).map_or(false, |d| d.e.abs() <= 999999 && (d.e + d.c.digits().len() as i64 - 1).abs() <= 999999) { return Err(JsonErr { msg: "a number is too large".into(), pos: usize::MAX }); }
            return Ok((if frac { Dec(Dec::parse(&t).unwrap()) } else { Int(BigInt::parse(&t).unwrap()) }, j)); }
        Err(JsonErr { msg: "Expecting value".into(), pos: i })
    }
    fn obj(s: &[char], i: usize) -> Result<(Value, usize), JsonErr> {
        let mut d = PyDict::new();
        let mut i = ws(s, i);
        if i < s.len() && s[i] == '}' { return Ok((Map(Rc::new(RefCell::new(d))), i + 1)); }
        loop {
            if i >= s.len() || s[i] != '"' { return Err(JsonErr { msg: "Expecting property name enclosed in double quotes".into(), pos: i }); }
            let (k, j) = st(s, i)?;
            i = ws(s, j);
            if i >= s.len() || s[i] != ':' { return Err(JsonErr { msg: "Expecting ':' delimiter".into(), pos: i }); }
            i = ws(s, i + 1);
            let (v, j) = value(s, i)?;
            d.set(string(k), v);
            i = ws(s, j);
            if i < s.len() && s[i] == '}' { return Ok((Map(Rc::new(RefCell::new(d))), i + 1)); }
            if i >= s.len() || s[i] != ',' { return Err(JsonErr { msg: "Expecting ',' delimiter".into(), pos: i }); }
            let comma = i;
            i = ws(s, i + 1);
            if i < s.len() && s[i] == '}' { return Err(JsonErr { msg: "Illegal trailing comma before end of object".into(), pos: comma }); }
        }
    }
    fn arr(s: &[char], i: usize) -> Result<(Value, usize), JsonErr> {
        let mut out = Vec::new();
        let mut i = ws(s, i);
        if i < s.len() && s[i] == ']' { return Ok((list(out), i + 1)); }
        loop {
            let (v, j) = value(s, i)?;
            out.push(v);
            i = ws(s, j);
            if i < s.len() && s[i] == ']' { return Ok((list(out), i + 1)); }
            if i >= s.len() || s[i] != ',' { return Err(JsonErr { msg: "Expecting ',' delimiter".into(), pos: i }); }
            let comma = i;
            i = ws(s, i + 1);
            if i < s.len() && s[i] == ']' { return Err(JsonErr { msg: "Illegal trailing comma before end of array".into(), pos: comma }); }
        }
    }
    let result = (|| { let (v, end) = value(&s, ws(&s, 0))?; let end = ws(&s, end); if end != s.len() { return Err(JsonErr { msg: "Extra data".into(), pos: end }); } Ok(v) })();
    match result {
        Ok(v) => v,
        Err(e) if e.pos == usize::MAX => conversion_failed(format!("This is not JSON: {}.", e.msg)),
        Err(e) => {
            let before = &s[..e.pos.min(s.len())];
            let line = before.iter().filter(|c| **c == '\n').count() + 1;
            let last_nl = before.iter().rposition(|c| *c == '\n');
            let u16len = |cs: &[char]| cs.iter().map(|c| c.len_utf16()).sum::<usize>();
            let col = match last_nl { Some(p) => u16len(&before[p + 1..]) + 1, None => u16len(before) + 1 };
            conversion_failed(format!("This is not JSON: {} (line {}, column {}).", e.msg, line, col))
        }
    }
}

fn json_ready(v: &Value) -> Value {
    let _inside = if holds_others(v) { Some(Inside::enter()) } else { None };
    match v {
        Nothing | Bool(_) | Text(_) | Int(_) | Dec(_) => v.clone(),
        Money(_) => kind_mismatch("Money has no JSON form of its own: use its amount, for example price's amount.".into()),
        List(l) => list(l.borrow().iter().map(json_ready).collect()),
        Tuple(t) => list(t.iter().map(json_ready).collect()),
        Map(m) if m.borrow().set => list(m.borrow().iter().map(|(k, _)| json_ready(k)).collect()),
        Map(m) => {
            let mut out = PyDict::new();
            for (k, x) in m.borrow().pairs() { if !matches!(k, Text(_)) { kind_mismatch(format!("A JSON object's keys are text, but one is {}.", describe(&k))) } out.set(k, json_ready(&x)); }
            Map(Rc::new(RefCell::new(out)))
        }
        Record(r) => { let r = r.borrow(); let mut out = PyDict::new(); for (f, _) in &r.kind.fields { out.set(text(f), json_ready(&r.get(f).unwrap_or(Nothing))); } Map(Rc::new(RefCell::new(out))) }
        _ => kind_mismatch(format!("{} has no JSON form.", describe(v))),
    }
}

fn json_str(s: &str) -> String {
    let mut out = String::from("\"");
    for ch in s.chars() {
        let cp = ch as u32;
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{8}' => out.push_str("\\b"),
            '\u{c}' => out.push_str("\\f"),
            _ if (0x20..=0x7e).contains(&cp) => out.push(ch),
            _ if cp > 0xffff => { let v = cp - 0x10000; let _ = write!(out, "\\u{:x}\\u{:x}", 0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff)); }
            _ => { let _ = write!(out, "\\u{:04x}", cp); }
        }
    }
    out.push('"');
    out
}

fn json_text(v: &Value) -> String {
    fn w(x: &Value) -> String {
        match x {
            Nothing => "null".into(),
            Bool(true) => "true".into(),
            Bool(false) => "false".into(),
            Int(n) => n.to_string(),
            Dec(d) => { let t = d.to_sci(); if d.is_integral() && t.contains('E') { d.to_fixed(None, false) } else { t } }
            Text(s) => json_str(s),
            List(l) => format!("[{}]", l.borrow().iter().map(w).collect::<Vec<_>>().join(", ")),
            Map(m) => format!("{{{}}}", m.borrow().iter().map(|(k, y)| format!("{}: {}", json_str(&py_str_s(k)), w(y))).collect::<Vec<_>>().join(", ")),
            _ => String::new(),
        }
    }
    w(&json_ready(v))
}

// ── Frames: which Thunder line is running, for errors ──────────────────────────────────────────────────────────

pub const MAX_FRAMES: usize = 997; // as deep as the generated Python goes (recursion limit 1000, less its own frames)

thread_local! {
    static FRAMES: RefCell<Vec<(&'static str, i64)>> = RefCell::new(Vec::new());
    static OUT: RefCell<Vec<u8>> = RefCell::new(Vec::new());
    static ABORTED: RefCell<bool> = RefCell::new(false);
    static EXIT: RefCell<i32> = RefCell::new(0);
}

fn snapshot() -> Vec<(String, i64)> { FRAMES.with(|f| f.borrow().iter().map(|(file, line)| (file.to_string(), *line)).collect()) }
fn depth() -> usize { FRAMES.with(|f| f.borrow().len()) }
/// The line now running in the innermost frame.
pub fn set_line(line: i64) { FRAMES.with(|f| { if let Some(top) = f.borrow_mut().last_mut() { top.1 = line; } }) }
fn top_frame() -> (&'static str, i64) { FRAMES.with(|f| *f.borrow().last().unwrap_or(&("", 0))) }

/// Run `body`, catching a Thunder error (any other panic is a bug in the runtime, reported as one).
pub fn catch<R>(body: impl FnOnce() -> R) -> Result<R, TErr> {
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(body)) {
        Ok(v) => Ok(v),
        Err(payload) => Err(match payload.downcast::<TErr>() {
            Ok(e) => *e,
            Err(other) => {
                let msg = other.downcast_ref::<String>().cloned().or_else(|| other.downcast_ref::<&str>().map(|s| s.to_string())).unwrap_or_else(|| "the Rust runtime stopped".into());
                py_err("RuntimeError", msg)
            }
        }),
    }
}

/// An error on its way out of a frame: remember where it happened (the innermost frames first seen).
fn fail(mut e: TErr) -> TErr { if e.at.is_none() { e.at = Some(snapshot()); } e }

fn in_frame<R>(file: &'static str, line: i64, body: impl FnOnce() -> R) -> R {
    FRAMES.with(|f| f.borrow_mut().push((file, line)));
    let r = catch(body);
    match r {
        Ok(v) => { FRAMES.with(|f| { f.borrow_mut().pop(); }); v }
        Err(e) => { let e = fail(e); FRAMES.with(|f| { f.borrow_mut().pop(); }); raise(e) }
    }
}

/// A frame for a program, a test, or a kept value (as the engine's withFrame).
pub fn frame<R>(file: &'static str, line: i64, body: impl FnOnce() -> R) -> R {
    if depth() >= MAX_FRAMES { raise(py_err("RecursionError", "maximum recursion depth exceeded".into())) }
    in_frame(file, line, body)
}
/// A frame for a call; `first` is the Thunder line the function starts on (where Python stops when it is too deep).
pub fn call<R>(file: &'static str, line: i64, first: Option<i64>, body: impl FnOnce() -> R) -> R {
    if depth() >= MAX_FRAMES {
        let mut err = py_err("RecursionError", "maximum recursion depth exceeded".into());
        if let Some(fl) = first { let mut w = snapshot(); w.push((file.to_string(), fl)); err.at = Some(w); }
        raise(err)
    }
    in_frame(file, line, body)
}
/// A key for sorting by a field: it runs in a frame at the sorting line, as the generated Python's lambda does.
pub fn key_at(get: fn(Value) -> Value) -> Box<dyn Fn(Value) -> Value> {
    let (file, line) = top_frame();
    Box::new(move |item: Value| frame(file, line, || get(item)))
}
pub fn key_with(get: Box<dyn Fn(Value) -> Value>) -> Box<dyn Fn(Value) -> Value> {
    let (file, line) = top_frame();
    Box::new(move |item: Value| frame(file, line, || get(item)))
}

pub fn say(t: Value) { let s = match &t { Text(x) => x.to_string(), _ => show_s(&t) }; OUT.with(|o| { let mut o = o.borrow_mut(); o.extend_from_slice(s.as_bytes()); o.push(b'\n'); }); }
fn flush() { OUT.with(|o| { let mut o = o.borrow_mut(); let mut out = std::io::stdout(); let _ = out.write_all(&o); let _ = out.flush(); o.clear(); }) }

// ── Records ────────────────────────────────────────────────────────────────────────────────────────────────────

/// obj.name for a record field (a Python attribute), or Money's amount.
pub fn get_attr(obj: Value, name: &str) -> Value {
    if let Record(r) = &obj { if let Some(v) = r.borrow().get(name) { return v; } }
    if let Money(a) = &obj { if name == "amount" { return Dec(a.clone()); } }
    raise(attr_err(&obj, name))
}
/// obj.name = value: the record's Never rules first, as its __setattr__ does.
pub fn set_attr(obj: Value, name: &str, value: Value) {
    match &obj {
        Record(r) => {
            let kind = r.borrow().kind.clone();
            if let Some((_, rules)) = kind.rules.iter().find(|(f, _)| *f == name) { for rule in rules { never((rule.cond)(value.clone()), rule.text, rule.line, value.clone()); } }
            let mut rec = r.borrow_mut();
            if let Some(slot) = rec.f.iter_mut().find(|(k, _)| *k == name) { slot.1 = value; } else {
                let field = kind.fields.iter().find(|(f, _)| *f == name).map(|(f, _)| *f).unwrap_or("?");
                rec.f.push((field, value));
            }
        }
        Money(_) => raise(py_err("AttributeError", "Money cannot be changed; make new money instead.".into())),
        _ => raise(attr_err(&obj, name)),
    }
}
fn field_names(key: &str) -> [String; 5] { let low = key.to_lowercase(); [key.to_string(), key.replace(' ', "_"), low.clone(), low.replace(' ', "_"), format!("{}_", low.replace(' ', "_"))] }
// The calendar: the same one before and after 1582, years 1 to 9999. Day 0 is 1970-01-01.
const WEEKDAYS: [&str; 7] = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
fn day_number(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let (era, doy) = (y.div_euclid(400), (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1);
    let yoe = y - era * 400;
    era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468
}
fn date_of_day(n: i64) -> Value {
    let z = n + 719468;
    let (era, doe) = (z.div_euclid(146097), z.rem_euclid(146097));
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    Date(yoe + era * 400 + if m <= 2 { 1 } else { 0 }, m, doy - (153 * mp + 2) / 5 + 1)
}
fn date_for(v: &Value, what: &str) -> (i64, i64, i64) {
    if let Date(y, m, d) = v { (*y, *m, *d) } else { kind_mismatch(format!("{}, but this is {}.", what, describe(v))) }
}
/// 3 days after due. A month or a year later is the same day of the month, or the month's last day when it is shorter.
pub fn moved_date(n: Value, step: Value, way: Value, date: Value) -> Value {
    let (unit, way) = (py_str_s(&step), py_str_s(&way));
    let what = format!("\"{}s {}\"", unit, way);
    let count = whole_for(&n, &format!("{} moves by", what));
    let (y, m, d) = date_for(&date, &format!("{} needs a date", what));
    if let Some(steps) = count.to_i64().filter(|k| (-4000000..=4000000).contains(k)) {
        let by = steps * if way == "before" { -1 } else { 1 };
        if unit == "day" || unit == "week" {
            let to = day_number(y, m, d) + by * if unit == "week" { 7 } else { 1 };
            if (-719162..=2932896).contains(&to) { return date_of_day(to); }
        } else {
            let months = y * 12 + m - 1 + by * if unit == "year" { 12 } else { 1 };
            let (year, month) = (months.div_euclid(12), months.rem_euclid(12) + 1);
            if (1..=9999).contains(&year) {
                let leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
                let last = [31, if leap { 29 } else { 28 }, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][(month - 1) as usize];
                return Date(year, month, d.min(last));
            }
        }
    }
    conversion_failed(format!("{} {}{} {} {} is outside the calendar (the years 1 to 9999).", show_s(&n), unit, if *count == big(1) { "" } else { "s" }, way, iso(y, m, d)))
}
/// days from start to due: below 0 when due is earlier.
pub fn days_from(a: Value, b: Value) -> Value {
    let what = "\"days from … to …\" needs two dates";
    let (from, to) = (date_for(&a, what), date_for(&b, what));
    Int(big(day_number(to.0, to.1, to.2) - day_number(from.0, from.1, from.2)))
}
pub fn get_field(obj: Value, key: &str) -> Value {
    if let Date(y, m, d) = &obj {
        match key.to_lowercase().as_str() {
            "day" => return Int(big(*d)),
            "month" => return Int(big(*m)),
            "year" => return Int(big(*y)),
            "weekday" => return text(WEEKDAYS[(day_number(*y, *m, *d) + 719162).rem_euclid(7) as usize]),
            _ => {}
        }
    }
    if matches!(obj, Nothing) { missing_value(format!("This value is nothing, so it has no {}.", key)) }
    // The first name tried below is the key itself, and a record answers it before anything else is tried.
    if SPEEDUP_FIELDS { if let Record(r) = &obj { if let Some(v) = r.borrow().get(key) { return v; } } }
    let names = field_names(key);
    if let Map(m) = &obj {
        let m = m.borrow();
        for k in &names { if let Some(v) = m.get(&text(k)) { return v; } }
        for (k, v) in m.pairs() { if py_strip(&py_str_s(&k)).to_lowercase() == key.to_lowercase() { return v; } }
        missing_value(format!("There is no field \"{}\". Fields here: {}.", key, m.keys().iter().map(py_str_s).collect::<Vec<_>>().join(", ")))
    }
    for k in &names {
        if let Record(r) = &obj { if let Some(v) = r.borrow().get(k) { return v; } }
        if let Money(a) = &obj { if k == "amount" { return Dec(a.clone()); } }
    }
    missing_value(format!("{} has no field \"{}\".", describe(&obj), key))
}
pub fn set_field(obj: Value, key: &str, value: Value) {
    if let Map(m) = &obj { m.borrow_mut().set(text(key), value); return; }
    for k in field_names(key) {
        if let Record(r) = &obj {
            let (field, py) = { let rb = r.borrow(); (rb.kind.fields.iter().find(|(f, _)| *f == k).copied(), rb.kind.py) };
            if let Some((_, "alternative")) = field { kind_mismatch(format!("Which alternative a {} is can't be changed.", py)) }
            if let Some((f, _)) = field { if r.borrow().has(f) { set_attr(obj.clone(), f, value); return; } }
        }
    }
    missing_value(format!("{} has no field \"{}\".", describe(&obj), key))
}
/// A record: the fields it is given, the others defaulted; each set through its Never rules.
pub fn new_record(kind: Rc<Kind>, given: Vec<(&'static str, Value)>) -> Value {
    let rec = Rc::new(RefCell::new(Rec { kind: kind.clone(), f: Vec::new(), extra: Vec::new() }));
    let missing: Vec<&str> = kind.fields.iter().filter(|(f, k)| !given.iter().any(|(g, _)| g == f) && !["optional", "list", "map"].contains(k)).map(|(f, _)| *f).collect();
    if !missing.is_empty() {
        let names: Vec<String> = missing.iter().map(|f| format!("'{}'", f)).collect();
        type_err(format!("{}.__init__() missing {} required keyword-only argument{}: {}", kind.py, missing.len(), if missing.len() == 1 { "" } else { "s" }, names.join(if missing.len() == 2 { " and " } else { ", " })))
    }
    let obj = Record(rec);
    for (f, k) in &kind.fields {
        let v = match given.iter().find(|(g, _)| g == f) { Some((_, v)) => v.clone(), None => match *k { "optional" => Nothing, "list" => list(vec![]), _ => new_map() } };
        set_attr(obj.clone(), f, v);
    }
    obj
}

/// never(cond, text, rule, value): a broken Never rule stops the program.
pub fn never(cond: Value, text: &str, line: i64, value: Value) {
    if truthy(&cond) { rule_broken(format!("{} (the rule on line {}), but the value is {}.", text, line, show_s(&value))) }
}

// ── Helpers the generated code calls ───────────────────────────────────────────────────────────────────────────

pub fn range_int(v: Value) -> i64 {
    match &v {
        Int(n) => n.to_i64().unwrap_or(if n.is_neg() { i64::MIN } else { i64::MAX }),
        Bool(b) => if *b { 1 } else { 0 },
        _ => type_err(format!("'{}' object cannot be interpreted as an integer", match v { Dec(_) => "decimal.Decimal", Nothing => "NoneType", Money(_) => "Money", Text(_) => "str", _ => "object" })),
    }
}
pub fn unpack2(el: Value) -> (Value, Value) {
    let items: Option<Vec<Value>> = match &el { List(l) => Some(l.borrow().to_vec()), Tuple(t) => Some(t.as_ref().clone()), Text(s) => Some(s.chars().map(|c| string(c.to_string())).collect()), Map(m) => Some(m.borrow().keys()), _ => None };
    let items = match items { Some(i) => i, None => type_err(format!("cannot unpack non-iterable {} object", match el { Nothing => "NoneType", Int(_) => "int", Dec(_) => "decimal.Decimal", Bool(_) => "bool", _ => "object" })) };
    if items.len() < 2 { raise(py_err("ValueError", format!("not enough values to unpack (expected 2, got {})", items.len()))) }
    if items.len() > 2 { raise(py_err("ValueError", format!("too many values to unpack (expected 2, got {})", items.len()))) }
    (items[0].clone(), items[1].clone())
}
pub fn map_items(m: Value) -> Vec<Value> { match &m { Map(d) if !d.borrow().set => d.borrow().iter().map(|(k, v)| tuple(vec![k.clone(), v.clone()])).collect(), _ => raise(attr_err(&m, "items")) } }
pub fn pairs_of(c: Value) -> Vec<Value> { if matches!(c, Map(_)) && !is_set(&c) { map_items(c) } else { py_iter(c) } }

fn position_of_item(position: &Value) -> &BigInt { if let Int(n) = position { n } else { kind_mismatch(format!("A position in a list is a whole number, not {}.", describe(position))) } }
/// The item at a position (they start at 1), or None past either end.
fn pick(items: &[Value], position: &BigInt) -> Option<Value> { position.to_i64().filter(|&i| i >= 1 && i <= items.len() as i64).map(|i| items[i as usize - 1].clone()) }
fn no_item(position: &BigInt, n: usize, what: &str, one: &str) -> ! { missing_value(format!("There is no item {}: the {} has {} {}{}.", position.to_string(), what, n, one, if n == 1 { "" } else { "s" })) }
/// xs at index i: i counted from 0, checked against xs, then the position (i + 1) the lookup takes.
pub fn index_in(c: Value, i: Value) -> Value {
    let p = if let Int(n) = &i { n.clone() } else { kind_mismatch(format!("An index is a whole number, not {}.", describe(&i))) };
    let (n, what, one) = match &c {
        List(l) => (l.borrow().len() as i64, "list", "item"),
        Tuple(t) => (t.len() as i64, "list", "item"),
        Queue(q) => (q.borrow().len() as i64, "queue", "item"),
        Text(t) => (t.chars().count() as i64, "text", "letter"),
        _ => (-1, "list", "item"),
    };
    if n < 0 || (!p.is_neg() && p.cmp(&big(n)) == Ordering::Less) { return Int(p.add(&big(1))); }
    if n == 0 { missing_value(format!("There is no index {}: the {} is empty.", p.to_string(), what)); }
    missing_value(format!("There is no index {}: the {} has {} {}{} (indexes 0 to {}).", p.to_string(), what, n, one, if n == 1 { "" } else { "s" }, n - 1))
}
pub fn item_at(items: Value, position: Value, dflt: Option<Value>) -> Value {
    let pos = position_of_item(&position);
    // q at 1: a queue's items have positions too, front first (the item there is found without moving any).
    if let Queue(q) = &items {
        let q = q.borrow();
        let found = pos.to_i64().filter(|&i| i >= 1 && i <= q.len() as i64).map(|i| q[i as usize - 1].clone());
        return match found.or(dflt) { Some(x) => x, None => no_item(pos, q.len(), "queue", "item") };
    }
    let (found, n) = match &items {
        List(l) => { let l = l.borrow(); (pick(&l, pos), l.len()) }
        Tuple(t) => (pick(t, pos), t.len()),
        _ => type_err(format!("object of type '{}' has no len()", if matches!(items, Nothing) { "NoneType" } else { "object" })),
    };
    match found.or(dflt) { Some(x) => x, None => no_item(pos, n, "list", "item") }
}
/// word at 1: its first letter.
fn letter_at(t: &str, position: &Value, dflt: Option<Value>) -> Value {
    let pos = position_of_item(position);
    let found = pos.to_i64().filter(|&i| i >= 1).and_then(|i| if t.is_ascii() { t.as_bytes().get(i as usize - 1).map(|&b| b as char) } else { t.chars().nth(i as usize - 1) });
    match found.map(|c| string(c.to_string())).or(dflt) { Some(x) => x, None => no_item(pos, t.chars().count(), "text", "letter") }
}
pub fn set_item(items: Value, position: Value, value: Value) {
    item_at(items.clone(), position.clone(), None);
    if let (List(l), Int(n)) = (&items, &position) { l.borrow_mut()[n.to_i64().unwrap() as usize - 1] = value; }
}
pub fn map_set(m: Value, k: Value, v: Value) {
    match &m {
        Map(d) => d.borrow_mut().set(k, v),
        Nothing => type_err("'NoneType' object does not support item assignment".into()),
        List(_) => set_item(m, k, v),
        _ => type_err(format!("'{}' object does not support item assignment", if matches!(m, Money(_)) { "Money" } else { "object" })),
    }
}
pub fn set_entry(c: Value, k: Value, v: Value) {
    match &c {
        List(_) => set_item(c, k, v),
        Map(d) => d.borrow_mut().set(k, v),
        Nothing => missing_value(format!("This value is nothing, so it has no entry for {}.", show_s(&k))),
        _ => kind_mismatch(format!("{} has no entries that can be changed.", describe(&c))),
    }
}
pub fn entry(c: Value, k: Value, dflt: Option<Value>) -> Value {
    match &c {
        List(_) | Tuple(_) | Queue(_) => item_at(c, k, dflt),
        Text(t) => letter_at(t, &k, dflt),
        Map(d) => { if let Some(x) = d.borrow().get(&k).or(dflt) { return x; } missing_value(format!("There is no entry for {}.", show_s(&k))) }
        Nothing => missing_value(format!("This value is nothing, so it has no entry for {}.", show_s(&k))),
        _ => kind_mismatch(format!("{} has no entries.", describe(&c))),
    }
}
pub fn map_get(m: Value, k: Value, dflt: Option<Value>) -> Value {
    if let Map(d) = &m { if let Some(x) = d.borrow().get(&k).or(dflt) { return x; } let mut e = py_err("KeyError", py_str_s(&k)); e.arg = Some(show_s(&k)); raise(e) }
    if matches!(m, Nothing) { if dflt.is_some() { raise(attr_err(&m, "get")) } type_err("'NoneType' object is not subscriptable".into()) }
    if dflt.is_some() { raise(attr_err(&m, "get")) }
    if let (List(l), Int(n)) = (&m, &k) {
        let l = l.borrow();
        let len = l.len() as i64;
        if let Some(i) = n.to_i64() { if i >= -len && i < len { return l[(if i < 0 { len + i } else { i }) as usize].clone(); } }
        raise(py_err("IndexError", "list index out of range".into()))
    }
    if matches!(m, List(_)) { raise(py_err("IndexError", "list index out of range".into())) }
    type_err(format!("'{}' object is not subscriptable", if matches!(m, Money(_)) { "Money" } else { "object" }))
}

pub fn add_to(target: Value, value: Value) -> Value {
    if let List(l) = &target { l.borrow_mut().push(value); return target; }
    if let Queue(q) = &target { q.borrow_mut().push_back(value); return target; }
    if is_set(&target) { if let Map(d) = &target { d.borrow_mut().set(value, Bool(true)); } return target; }
    add(target, value)
}
pub fn copy_list(target: Value) -> Value { if let List(l) = &target { list(l.borrow().to_vec()) } else { raise(attr_err(&target, "append")) } }
pub fn append_to(target: Value, value: Value) { if let List(l) = &target { l.borrow_mut().push(value); } else { raise(attr_err(&target, "append")) } }
pub fn remove_from(target: Value, value: Value) {
    if let Map(d) = &target { if !d.borrow().has(&value) { missing_value(if is_set(&target) { format!("{} is not in the set, so it can't be removed.", show_s(&value)) } else { format!("There is no entry for {} to remove.", show_s(&value)) }) } d.borrow_mut().delete(&value); return; }
    if !contains_v(&target, &value) { missing_value(format!("{} is not in the list, so it can't be removed.", show_s(&value))) }
    if let List(l) = &target {
        let idx = l.borrow().iter().position(|x| same(x, &value) || eq_v(x, &value));
        if let Some(i) = idx { l.borrow_mut().remove(i); }
    } else { raise(attr_err(&target, "remove")) }
}
pub fn sort_in_place(target: Value, key: Option<Box<dyn Fn(Value) -> Value>>, desc: bool) {
    if let List(l) = &target { let items = l.borrow().to_vec(); let sorted = py_sort_with(items, key.as_deref(), desc); *l.borrow_mut() = sorted.into(); }
    else { raise(attr_err(&target, "sort")) }
}
pub fn reverse_in_place(target: Value) { if let List(l) = &target { l.borrow_mut().reverse(); } else { raise(attr_err(&target, "reverse")) } }

fn total_of(items: Vec<Value>) -> Value {
    if items.is_empty() { return int_n(0); }
    let mut it = items.into_iter();
    let mut result = it.next().unwrap();
    for x in it { result = add(result, x); }
    result
}
fn text_of(v: &Value, what: &str) -> String { if let Text(s) = v { s.to_string() } else { kind_mismatch(format!("{} needs text, but it is {}.", what, describe(v))) } }
const PUNCT: &str = ".,;:!?\"'()[]{}<>“”‘’…-";
fn strip_punct(w: &str) -> String { w.trim_matches(|c| PUNCT.contains(c)).to_string() }

/// The operations written as words: the sum of, the first of, the words of, …
pub fn apply_op(op: &str, a: Value) -> Value {
    match op {
        "sum" => total_of(py_iter(a)),
        "average" => { let items = py_iter(a); if items.is_empty() { missing_value("I can't take the average of an empty list.".into()) } let n = items.len() as i64; divide(total_of(items), int_n(n)) }
        "count" | "length" => py_len(&a),
        "min" => { let items = py_iter(a); if items.is_empty() { missing_value("An empty list has no smallest item.".into()) } let mut best = items[0].clone(); for x in items.into_iter().skip(1) { if compare_v("<", &x, &best) { best = x; } } best }
        "max" => { let items = py_iter(a); if items.is_empty() { missing_value("An empty list has no largest item.".into()) } let mut best = items[0].clone(); for x in items.into_iter().skip(1) { if compare_v(">", &x, &best) { best = x; } } best }
        "first" => { if let Queue(q) = &a { return match q.borrow().front() { Some(x) => x.clone(), None => missing_value("An empty queue has no first item.".into()) }; } let items = py_iter(a); if items.is_empty() { missing_value("An empty list has no first item.".into()) } items[0].clone() }
        "last" => { if let Queue(q) = &a { return match q.borrow().back() { Some(x) => x.clone(), None => missing_value("An empty queue has no last item.".into()) }; } let items = py_iter(a); if items.is_empty() { missing_value("An empty list has no last item.".into()) } items[items.len() - 1].clone() }
        "words" => list(py_split(&py_str_s(&a)).iter().map(|p| strip_punct(p)).filter(|p| !p.is_empty()).map(string).collect()),
        "lines" => list(split_lines(&str_method(&a, "splitlines"))),
        "lowercase" => string(str_method(&a, "lower").to_lowercase()),
        "uppercase" => string(str_method(&a, "upper").to_uppercase()),
        "trimmed" => string(py_strip(&str_method(&a, "strip"))),
        "parts" => list(py_split(&text_of(&a, "\"the parts of\"")).into_iter().map(string).collect()),
        "abs" => match &a {
            Money(m) => Money(m.abs()),
            Int(n) => Int(n.abs()),
            Dec(d) => Dec(d.abs()),
            _ => kind_mismatch(format!("\"the absolute value of\" needs a number or money, but it is {}.", describe(&a))),
        },
        "jsonText" => string(json_text(&a)),
        "jsonData" => json_parse(&text_of(&a, "\"the JSON data in\"")),
        "keys" => if let Map(d) = &a { list(d.borrow().keys()) } else { raise(attr_err(&a, "keys")) },
        "values" => if let Map(d) = &a { list(d.borrow().values()) } else { raise(attr_err(&a, "values")) },
        "code" => { let t = text_of(&a, "\"the code of\""); let mut cs = t.chars(); match (cs.next(), cs.next()) { (Some(c), None) => int_n(c as i64), _ => kind_mismatch(format!("\"the code of\" needs one letter, but it is {}.", describe(&a))) } }
        "character" => match if let Int(n) = &a { n.to_i64().and_then(|i| u32::try_from(i).ok()).and_then(char::from_u32) } else { None } { Some(c) => string(c.to_string()), None => kind_mismatch(format!("\"the character of\" needs a letter's number, but it is {}.", describe(&a))) },
        "gcd" => {
            let mut g = BigInt::zero();
            for x in py_iter(a) {
                match &x {
                    Int(n) => { let mut y = n.abs(); while !y.is_zero() { let r = g.divrem(&y).1; g = y; y = r; } }
                    _ => kind_mismatch(format!("\"the greatest common divisor of\" needs whole numbers, but one is {}.", describe(&x))),
                }
            }
            Int(g)
        }
        "binaryText" => match &a {
            Int(n) => {
                // (Halved again and again: each remainder is the next digit, from the right.)
                let mut m = n.mag.clone(); let mut bits: Vec<u8> = Vec::new();
                while !mag_is_zero(&m) {
                    let mut carry = 0u64;
                    for i in (0..m.len()).rev() { let cur = carry * BASE + m[i] as u64; m[i] = (cur / 2) as u32; carry = cur % 2; }
                    bits.push(b'0' + carry as u8);
                    trim(&mut m);
                }
                if bits.is_empty() { bits.push(b'0'); }
                bits.reverse();
                string(format!("{}{}", if n.neg && !mag_is_zero(&n.mag) { "-" } else { "" }, String::from_utf8(bits).unwrap()))
            }
            _ => kind_mismatch(format!("\"the binary text of\" needs a whole number, but it is {}.", describe(&a))),
        },
        _ => raise(py_err("NameError", format!("name '{}' is not defined", op))),
    }
}

/// "starts with" / "ends with": both sides must be text.
pub fn affix(t: Value, a: Value, end: bool) -> Value {
    let what = if end { "\"ends with\"" } else { "\"starts with\"" };
    let (x, y) = (text_of(&t, what), text_of(&a, what));
    Bool(if end { x.ends_with(&y) } else { x.starts_with(&y) })
}
/// a <= v <= hi, the way Python chains it: hi is worked out only when the first part holds.
pub fn between(lo: Value, v: Value, hi: impl FnOnce() -> Value) -> Value {
    if !compare_v("<=", &lo, &v) { return Bool(false); }
    let h = hi();
    Bool(compare_v("<=", &v, &h))
}

pub fn joined(items: Value, sep: Value) -> Value {
    let sep = text_of(&sep, "\"joined with\"");
    let mut out = Vec::new();
    for (i, x) in py_iter(items).into_iter().enumerate() {
        if let Text(s) = &x { out.push(s.to_string()); } else { kind_mismatch(format!("\"joined with\" joins text, but item {} is {}. Turn it into text first.", i + 1, describe(&x))) }
    }
    string(out.join(&sep))
}
pub fn split_at(t: Value, sep: Value) -> Value {
    let sep = text_of(&sep, "\"split at\"");
    if sep.is_empty() { kind_mismatch("\"split at\" needs something to split at, not empty text.".into()) }
    list(text_of(&t, "\"split at\"").split(sep.as_str()).map(|p| string(p.to_string())).collect())
}
pub fn replacing(t: Value, old: Value, nw: Value) -> Value {
    let old = text_of(&old, "\"replacing\"");
    if old.is_empty() { kind_mismatch("\"replacing\" needs something to replace, not empty text.".into()) }
    let x = text_of(&t, "\"replacing\"");
    let parts: Vec<&str> = x.split(old.as_str()).collect();
    string(parts.join(&text_of(&nw, "\"replacing … with\"")))
}

pub fn read_text(path: Value) -> Value {
    let p = match &path { Text(s) => s.to_string(), _ => type_err(format!("expected str, bytes or os.PathLike object, not {}", if matches!(path, Nothing) { "NoneType" } else { "object" })) };
    match std::fs::read(&p) {
        Ok(bytes) => string(String::from_utf8_lossy(&bytes).to_string()),
        Err(e) => {
            if e.kind() == std::io::ErrorKind::NotFound { missing_value(format!("There is no file \"{}\" (looked in the folder the program runs in).", p)) }
            if std::path::Path::new(&p).is_dir() { missing_value(format!("\"{}\" is a folder, not a file. Read a file inside it, like \"{}/name.txt\".", p, p.trim_end_matches(|c| c == '/' || c == '\\'))) }
            raise(py_err("OSError", e.to_string()))
        }
    }
}

// ── Files opened in a block ─────────────────────────────────────────────────────────────────────────────────────────
// Open file "log.txt" to write as log: … The value the program holds names an entry here; an entry is taken out once, by
// Close, by who the file was handed to, or when its block ends.

enum Io { In(std::io::BufReader<std::fs::File>), Out(std::fs::File) }
thread_local! {
    static OPEN: RefCell<HashMap<String, (String, Io)>> = RefCell::new(HashMap::new());
    static OPENED: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
}
pub fn open_file(path: Value, mode: Value) -> Value {
    let p = match &path { Text(s) => s.to_string(), _ => type_err(format!("expected str, bytes or os.PathLike object, not {}", if matches!(path, Nothing) { "NoneType" } else { "object" })) };
    let read = matches!(&mode, Text(m) if m.to_string() == "read");
    if std::path::Path::new(&p).is_dir() {
        missing_value(if read { format!("\"{}\" is a folder, not a file. Read a file inside it, like \"{}/name.txt\".", p, p.trim_end_matches(|c| c == '/' || c == '\\')) } else { format!("\"{}\" is a folder, so it can't be written as a file.", p) })
    }
    let opened = if read { std::fs::File::open(&p) } else { std::fs::File::create(&p) };
    match opened {
        Ok(f) => {
            let n = OPENED.with(|c| { c.set(c.get() + 1); c.get() });
            let id = format!("{}#{}", p, n);
            OPEN.with(|o| o.borrow_mut().insert(id.clone(), (p, if read { Io::In(std::io::BufReader::new(f)) } else { Io::Out(f) })));
            string(id)
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => missing_value(if read { format!("There is no file \"{}\" (looked in the folder the program runs in).", p) } else { format!("\"{}\" can't be written: there is no such folder.", p) }),
        Err(e) => raise(py_err("OSError", e.to_string())),
    }
}
fn file_id(file: &Value) -> String { if let Text(s) = file { s.to_string() } else { kind_mismatch("This is not an open file.".into()) } }
fn closed(id: &str) -> ! { kind_mismatch(format!("The file \"{}\" is already closed.", id.rsplit_once('#').map_or(id, |x| x.0))) }
pub fn next_line(file: Value) -> Value {
    use std::io::BufRead;
    let id = file_id(&file);
    let mut line = Vec::new();
    let done = OPEN.with(|o| match o.borrow_mut().get_mut(&id) { Some((_, Io::In(r))) => Some(r.read_until(b'\n', &mut line)), _ => None });
    match done {
        None => closed(&id),
        Some(Err(e)) => raise(py_err("OSError", e.to_string())),
        Some(Ok(0)) => Nothing,
        Some(Ok(_)) => {
            if line.last() == Some(&b'\n') { line.pop(); }
            if line.last() == Some(&b'\r') { line.pop(); }
            string(String::from_utf8_lossy(&line).to_string())
        }
    }
}
pub fn write_line(file: Value, v: Value) -> Value {
    let (id, text) = (file_id(&file), format!("{}\n", show_s(&v)));
    match OPEN.with(|o| match o.borrow_mut().get_mut(&id) { Some((_, Io::Out(f))) => Some(f.write_all(text.as_bytes())), _ => None }) {
        None => closed(&id),
        Some(Err(e)) => raise(py_err("OSError", e.to_string())),
        Some(Ok(())) => Nothing,
    }
}
pub fn close_file(file: Value) -> Value {
    let id = file_id(&file);
    if OPEN.with(|o| o.borrow_mut().remove(&id)).is_none() { closed(&id) }
    Nothing
}
/// The end of the block: closed if it still is open.
pub fn close_after(file: Value, _failed: bool) { let id = file_id(&file); OPEN.with(|o| { o.borrow_mut().remove(&id); }); }

// ── Parts of lists, taking and putting items, sets, and whole-number work ───────────────────────────────────────────
// Positions start at 1. Every runtime has these functions, with the same words when something is wrong.

fn whole_for<'a>(v: &'a Value, what: &str) -> &'a BigInt { if let Int(n) = v { n } else { kind_mismatch(format!("{} a whole number, not {}.", what, describe(v))) } }
fn changeable<'a>(v: &'a Value, what: &str) -> &'a RefCell<Items> { if let List(l) = v { l } else { kind_mismatch(format!("{} a list, but it is {}.", what, describe(v))) } }
/// Items lo to hi (None: to the end) of a list or text: what is there.
fn sliced(v: &Value, lo: &BigInt, hi: Option<&BigInt>, what: &str) -> Value {
    let end = |n: &BigInt| n.to_i64().unwrap_or(if n.is_neg() { i64::MIN } else { i64::MAX });
    // As [from, to), counted from 0.
    let range = |len: usize| {
        let from = (end(lo).max(1) - 1).min(len as i64);
        let to = hi.map_or(len as i64, |h| end(h).min(len as i64)).max(from);
        (from as usize, to as usize)
    };
    match v {
        Text(s) if s.is_ascii() => { let (a, b) = range(s.len()); string(s[a..b].to_string()) }
        Text(s) => { let (a, b) = range(s.chars().count()); string(s.chars().skip(a).take(b - a).collect()) }
        List(l) => { let l = l.borrow(); let (a, b) = range(l.len()); list(l[a..b].to_vec()) }
        Tuple(t) => { let (a, b) = range(t.len()); list(t[a..b].to_vec()) }
        _ => kind_mismatch(format!("{} a list or text, but it is {}.", what, describe(v))),
    }
}
/// items lo to hi of xs: a start before 1 or an end past the last is fine; an end before the start gives none.
pub fn slice(lo: Value, hi: Value, v: Value) -> Value {
    let from = whole_for(&lo, "\"items … to … of\" starts at");
    let to = if matches!(hi, Nothing) { None } else { Some(whole_for(&hi, "\"items … to … of\" ends at")) };
    sliced(&v, from, to, "\"items … to … of\" needs")
}
pub fn first_of(n: Value, v: Value) -> Value { sliced(&v, &big(1), Some(whole_for(&n, "\"the first … of\" takes")), "\"the first … of\" needs") }
pub fn last_of(n: Value, v: Value) -> Value {
    let n = whole_for(&n, "\"the last … of\" takes");
    if n.cmp(&big(0)) != Ordering::Greater { return sliced(&v, &big(1), Some(&big(0)), "\"the last … of\" needs"); }
    let len = match py_len(&v) { Int(len) => len, _ => big(0) };
    sliced(&v, &len.sub(n).add(&big(1)), None, "\"the last … of\" needs")
}
pub fn reversed(v: Value) -> Value {
    if let Text(s) = &v { return string(s.chars().rev().collect()); }
    let mut items = py_iter(v);
    items.reverse();
    list(items)
}
pub fn numbered(v: Value, start: Value) -> Value {
    let start = whole_for(&start, "\"numbered from\" starts at");
    list(py_iter(v).into_iter().enumerate().map(|(i, x)| list(vec![Int(start.add(&big(i as i64))), x])).collect())
}
pub fn paired(a: Value, b: Value) -> Value { let x = py_iter(a); list(x.into_iter().zip(py_iter(b)).map(|(p, q)| list(vec![p, q])).collect()) }
pub fn counted(lo: Value, hi: Value, by: Value, down: Value) -> Value {
    let what = "\"from … to … by\" counts with";
    let (lo, hi, by) = (whole_for(&lo, what), whole_for(&hi, what), whole_for(&by, what));
    if by.cmp(&big(1)) == Ordering::Less { kind_mismatch(format!("\"by\" needs a whole number of at least 1, not {}.", by.to_string())) }
    let (step, past) = if truthy(&down) { (by.negate(), Ordering::Less) } else { (by.clone(), Ordering::Greater) };
    let (mut out, mut i) = (Vec::new(), lo.clone());
    while i.cmp(hi) != past { let next = i.add(&step); out.push(Int(std::mem::replace(&mut i, next))); }
    list(out)
}
/// Is there an item to take? Then how many there are.
fn taking(v: &Value, which: &str) -> usize {
    if let Queue(q) = v { let n = q.borrow().len(); if n == 0 { missing_value(format!("The queue is empty, so there is no {} item to take.", which)) } return n; }
    let n = match v { Map(d) if d.borrow().set => d.borrow().len(), _ => changeable(v, "Items are taken from").borrow().len() };
    if n == 0 { missing_value(format!("The list is empty, so there is no {} item to take.", which)) }
    n
}
fn take_key(v: &Value, k: Option<Value>) -> Value { if let (Map(d), Some(k)) = (v, k) { d.borrow_mut().delete(&k); k } else { Nothing } }
pub fn take_first(v: Value) -> Value {
    taking(&v, "first");
    if let List(l) = &v { return l.borrow_mut().remove(0); }
    if let Queue(q) = &v { return q.borrow_mut().pop_front().unwrap(); }
    let k = if let Map(d) = &v { d.borrow().iter().next().map(|(k, _)| k.clone()) } else { None };
    take_key(&v, k)
}
pub fn take_last(v: Value) -> Value {
    let n = taking(&v, "last");
    if let List(l) = &v { return l.borrow_mut().remove(n - 1); }
    if let Queue(q) = &v { return q.borrow_mut().pop_back().unwrap(); }
    let k = if let Map(d) = &v { d.borrow().iter().next_back().map(|(k, _)| k.clone()) } else { None };
    take_key(&v, k)
}
fn best(items: &[Value], op: &str) -> usize { let mut b = 0; for i in 0..items.len() { if compare_v(op, &items[i], &items[b]) { b = i; } } b }
fn take_best(v: Value, op: &str) -> Value {
    if let List(l) = &v { let i = best(&l.borrow(), op); return l.borrow_mut().remove(i); }
    let mut keys = py_iter(v.clone());
    let i = best(&keys, op);
    take_key(&v, Some(keys.swap_remove(i)))
}
/// A queue gives only its first or its last item.
fn not_in_queue(v: &Value, which: &str) { if matches!(v, Queue(_)) { kind_mismatch(format!("A queue gives its first or its last item, not its {}: take it from a list (… as a list).", which)) } }
pub fn take_smallest(v: Value) -> Value { not_in_queue(&v, "smallest"); taking(&v, "smallest"); take_best(v, "<") }
pub fn take_largest(v: Value) -> Value { not_in_queue(&v, "largest"); taking(&v, "largest"); take_best(v, ">") }
pub fn take_at(k: Value, v: Value) -> Value {
    if let Map(d) = &v {
        let x = match d.borrow().get(&k) { Some(x) => x, None => missing_value(format!("There is no entry for {} to take.", show_s(&k))) };
        d.borrow_mut().delete(&k);
        return x;
    }
    let l = changeable(&v, "Items are taken from");
    let x = item_at(v.clone(), k.clone(), None);
    if let Int(n) = &k { l.borrow_mut().remove(n.to_i64().unwrap() as usize - 1); }
    x
}
pub fn insert_at(v: Value, position: Value, x: Value) -> Value {
    let l = changeable(&v, "Items are inserted into");
    let pos = whole_for(&position, "A position in a list is");
    let n = l.borrow().len();
    match pos.to_i64() {
        Some(i) if i >= 1 && i <= n as i64 + 1 => l.borrow_mut().insert(i as usize - 1, x),
        _ => missing_value(format!("Nothing can be inserted at {}: the list has {} item{}.", pos.to_string(), n, if n == 1 { "" } else { "s" })),
    }
    Nothing
}
fn is_item(y: &Value, x: &Value) -> bool { same(y, x) || eq_v(y, x) }
pub fn position_of(x: Value, v: Value) -> Value {
    let at = match (&v, &x) {
        (Text(s), Text(t)) => s.find(t.as_str()).map(|i| s[..i].chars().count()),
        (Text(_), _) => None,
        (List(l), _) => l.borrow().iter().position(|y| is_item(y, &x)),
        _ => py_iter(v.clone()).iter().position(|y| is_item(y, &x)),
    };
    match at { Some(i) => int_n(i as i64 + 1), None => missing_value(format!("{} is not in {}, so it has no position.", show_s(&x), if matches!(v, Text(_)) { "the text" } else { "the list" })) }
}
pub fn count_in(x: Value, v: Value) -> Value {
    int_n(match &v {
        Text(s) => { let t = text_of(&x, "\"the count of … in\" a text"); if t.is_empty() { s.chars().count() + 1 } else { s.matches(t.as_str()).count() } }
        List(l) => l.borrow().iter().filter(|y| is_item(y, &x)).count(),
        _ => py_iter(v).iter().filter(|y| is_item(y, &x)).count(),
    } as i64)
}
// A list in heap order, the binary search, and counting every item in one pass. Heap order: no item is smaller than
// the one it hangs under (the item at index i hangs under the one at index (i - 1) / 2), so the smallest is first.
// These are Python's heapq steps, move for move, so the list holds its items in the places Python's would.
fn heap_up(v: &mut [Value], start: usize, mut pos: usize) {
    while pos > start {
        let above = (pos - 1) >> 1;
        if !compare_v("<", &v[pos], &v[above]) { break; }
        v.swap(pos, above);
        pos = above;
    }
}
fn heap_down(v: &mut [Value], mut pos: usize) {
    let (end, start) = (v.len(), pos);
    while pos < end >> 1 {
        let mut below = 2 * pos + 1;
        if below + 1 < end && !compare_v("<", &v[below], &v[below + 1]) { below += 1; }
        v.swap(pos, below);
        pos = below;
    }
    heap_up(v, start, pos);
}
pub fn heap_add(v: Value, x: Value) -> Value {
    let mut h = changeable(&v, "Heap order is kept in").borrow_mut();
    h.push(x);
    let n = h.len();
    heap_up(&mut h, 0, n - 1);
    Nothing
}
pub fn take_heap(v: Value) -> Value {
    let mut h = changeable(&v, "Heap order is kept in").borrow_mut();
    let n = h.len();
    if n == 0 { missing_value("The list is empty, so there is no smallest item to take.".to_string()) }
    let last = h.remove(n - 1);
    if n == 1 { return last; }
    let first = std::mem::replace(&mut h[0], last);
    heap_down(&mut h, 0);
    first
}
pub fn heap_order(v: Value) -> Value {
    let mut h = changeable(&v, "Heap order is kept in").borrow_mut();
    for i in (0..h.len() / 2).rev() { heap_down(&mut h, i); }
    Nothing
}
pub fn take_heap_after(v: Value, x: Value) -> Value {
    let mut h = changeable(&v, "Heap order is kept in").borrow_mut();
    if h.len() == 0 || !compare_v("<", &h[0], &x) { return x; }
    let first = std::mem::replace(&mut h[0], x);
    heap_down(&mut h, 0);
    first
}
pub fn take_heap_before(v: Value, x: Value) -> Value {
    let mut h = changeable(&v, "Heap order is kept in").borrow_mut();
    if h.len() == 0 { missing_value("The list is empty, so there is no smallest item to take.".to_string()) }
    let first = std::mem::replace(&mut h[0], x);
    heap_down(&mut h, 0);
    first
}
fn halved(x: &Value, v: &Value, most: bool) -> Value {
    let find = |items: &[Value]| {
        let (mut lo, mut hi) = (0, items.len());
        while lo < hi {
            let mid = (lo + hi) >> 1;
            if most { if compare_v("<", x, &items[mid]) { hi = mid; } else { lo = mid + 1; } } else if compare_v("<", &items[mid], x) { lo = mid + 1; } else { hi = mid; }
        }
        int_n(lo as i64)
    };
    match v {
        List(l) => find(&l.borrow()),
        Tuple(t) => find(t),
        _ => kind_mismatch(format!("A sorted list is searched, but this is {}.", describe(v))),
    }
}
pub fn count_below(x: Value, v: Value) -> Value { halved(&x, &v, false) }
pub fn count_at_most(x: Value, v: Value) -> Value { halved(&x, &v, true) }
pub fn count_each(v: Value) -> Value {
    if !matches!(v, List(_) | Tuple(_) | Text(_)) { kind_mismatch(format!("\"the count of each item in\" counts in a list or text, but this is {}.", describe(&v))) }
    let mut out = PyDict::new();
    for x in py_iter(v) {
        let n = match out.get(&x) { Some(n) => add(n, int_n(1)), None => int_n(1) };
        out.set(x, n);
    }
    map_v(out)
}
// A queue: quick at both ends.
/// a queue of xs: the items of a list (or a set, the keys of a map, the letters of a text, another queue), first one at the front.
pub fn queue_of(v: Value) -> Value { Queue(Rc::new(RefCell::new(py_iter(v).into()))) }
/// Add x to the front of q.
pub fn add_front(v: Value, x: Value) -> Value {
    if let Queue(q) = &v { q.borrow_mut().push_front(x); return Nothing; }
    kind_mismatch(format!("Only a queue takes an item at its front (for a list: Insert x at 1 in the list): this needs a queue, but it is {}.", describe(&v)))
}
pub fn set_of(v: Value) -> Value { let mut out = PyDict::new(); out.set = true; for x in py_iter(v) { out.set(x, Bool(true)); } map_v(out) }
pub fn map_from(v: Value) -> Value { let mut out = PyDict::new(); for p in pairs_of(v) { let (k, x) = unpack2(p); out.set(k, x); } map_v(out) }
pub fn map_of(entries: Vec<(Value, Value)>) -> Value { let mut out = PyDict::new(); for (k, x) in entries { out.set(k, x); } map_v(out) }
pub fn unpack(v: Value, n: Value) -> Value {
    let want = show_s(&n);
    if !matches!(v, List(_) | Tuple(_) | Text(_)) { kind_mismatch(format!("{} names need a list of {} items, but this is {}.", want, want, describe(&v))) }
    let items = py_iter(v);
    if !eq_v(&int_n(items.len() as i64), &n) { missing_value(format!("{} names need a list of {} items, but this one has {}.", want, want, items.len())) }
    list(items)
}
/// The items sorted by their keys, worked out before (in the same order as the items).
pub fn sorted_by(v: Value, keys: Value, desc: Value) -> Value { list(sort_by_keys(py_iter(v).into_iter().zip(py_iter(keys)).collect(), truthy(&desc))) }
pub fn sort_keyed(v: Value, keys: Value, desc: Value) -> Value {
    let l = changeable(&v, "Only a list can be sorted: this needs");
    let sorted = sort_by_keys(py_iter(v.clone()).into_iter().zip(py_iter(keys)).collect(), truthy(&desc));
    *l.borrow_mut() = sorted.into();
    Nothing
}
pub fn power(a: Value, b: Value) -> Value {
    let n = whole_for(&b, "The power in \"**\" is");
    // No number is held past this many digits: 0, 1, and -1 only need to know if the power is odd.
    let times = n.abs().to_i64().unwrap_or(if n.is_even() { 2 } else { 3 }) as u64;
    if let Int(x) = &a {
        let out = Int(x.pow(if x.abs().cmp(&big(1)) != Ordering::Greater && times > 3 { 2 + times % 2 } else { times }));
        return if n.is_neg() { divide(int_n(1), out) } else { out };
    }
    let (mut out, mut x, mut k) = (Dec::int(&big(1)), to_dec(&a), times);
    while k > 0 { if k & 1 == 1 { out = Dec::mul(&out, &x); } k >>= 1; if k > 0 { x = Dec::mul(&x, &x); } }
    if n.is_neg() { divide(int_n(1), Dec(out)) } else { Dec(out) }
}
const BITS: &str = "Work on bits needs";
pub fn bit_and(a: Value, b: Value) -> Value { Int(whole_for(&a, BITS).bits(whole_for(&b, BITS), |x, y| x & y)) }
pub fn bit_or(a: Value, b: Value) -> Value { Int(whole_for(&a, BITS).bits(whole_for(&b, BITS), |x, y| x | y)) }
pub fn bit_xor(a: Value, b: Value) -> Value { Int(whole_for(&a, BITS).bits(whole_for(&b, BITS), |x, y| x ^ y)) }
fn places(n: &Value) -> usize {
    let n = whole_for(n, BITS);
    if n.is_neg() { kind_mismatch(format!("Bits are shifted by a whole number of at least 0, not {}.", n.to_string())) }
    n.to_i64().unwrap_or(i64::MAX) as usize
}
pub fn shift_left(a: Value, n: Value) -> Value { let a = whole_for(&a, BITS); let n = places(&n); Int(if a.is_zero() { big(0) } else { a.shift_left(n) }) }
pub fn shift_right(a: Value, n: Value) -> Value { Int(whole_for(&a, BITS).shift_right(places(&n))) }
pub fn is_digit(t: Value) -> Value { let s = text_of(&t, "\"is a digit\""); Bool(!s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())) }
/// What Rust calls alphabetic that is not a letter (vowel signs, letter-like numbers).
const NOT_LETTERS: [(u32, u32); 252] = [
    (0x345, 0x345), (0x5b0, 0x5bd), (0x5bf, 0x5bf), (0x5c1, 0x5c2), (0x5c4, 0x5c5), (0x5c7, 0x5c7), (0x610, 0x61a), (0x64b, 0x657), (0x659, 0x65f), (0x670, 0x670), (0x6d6, 0x6dc),
    (0x6e1, 0x6e4), (0x6e7, 0x6e8), (0x6ed, 0x6ed), (0x711, 0x711), (0x730, 0x73f), (0x7a6, 0x7b0), (0x816, 0x817), (0x81b, 0x823), (0x825, 0x827), (0x829, 0x82c), (0x8d4, 0x8df),
    (0x8e3, 0x8e9), (0x8f0, 0x903), (0x93a, 0x93b), (0x93e, 0x94c), (0x94e, 0x94f), (0x955, 0x957), (0x962, 0x963), (0x981, 0x983), (0x9be, 0x9c4), (0x9c7, 0x9c8), (0x9cb, 0x9cc),
    (0x9d7, 0x9d7), (0x9e2, 0x9e3), (0xa01, 0xa03), (0xa3e, 0xa42), (0xa47, 0xa48), (0xa4b, 0xa4c), (0xa51, 0xa51), (0xa70, 0xa71), (0xa75, 0xa75), (0xa81, 0xa83), (0xabe, 0xac5),
    (0xac7, 0xac9), (0xacb, 0xacc), (0xae2, 0xae3), (0xafa, 0xafc), (0xb01, 0xb03), (0xb3e, 0xb44), (0xb47, 0xb48), (0xb4b, 0xb4c), (0xb56, 0xb57), (0xb62, 0xb63), (0xb82, 0xb82),
    (0xbbe, 0xbc2), (0xbc6, 0xbc8), (0xbca, 0xbcc), (0xbd7, 0xbd7), (0xc00, 0xc04), (0xc3e, 0xc44), (0xc46, 0xc48), (0xc4a, 0xc4c), (0xc55, 0xc56), (0xc62, 0xc63), (0xc81, 0xc83),
    (0xcbe, 0xcc4), (0xcc6, 0xcc8), (0xcca, 0xccc), (0xcd5, 0xcd6), (0xce2, 0xce3), (0xcf3, 0xcf3), (0xd00, 0xd03), (0xd3e, 0xd44), (0xd46, 0xd48), (0xd4a, 0xd4c), (0xd57, 0xd57),
    (0xd62, 0xd63), (0xd81, 0xd83), (0xdcf, 0xdd4), (0xdd6, 0xdd6), (0xdd8, 0xddf), (0xdf2, 0xdf3), (0xe31, 0xe31), (0xe34, 0xe3a), (0xe4d, 0xe4d), (0xeb1, 0xeb1), (0xeb4, 0xeb9),
    (0xebb, 0xebc), (0xecd, 0xecd), (0xf71, 0xf83), (0xf8d, 0xf97), (0xf99, 0xfbc), (0x102b, 0x1036), (0x1038, 0x1038), (0x103b, 0x103e), (0x1056, 0x1059), (0x105e, 0x1060),
    (0x1062, 0x1064), (0x1067, 0x106d), (0x1071, 0x1074), (0x1082, 0x108d), (0x108f, 0x108f), (0x109a, 0x109d), (0x16ee, 0x16f0), (0x1712, 0x1713), (0x1732, 0x1733), (0x1752, 0x1753),
    (0x1772, 0x1773), (0x17b6, 0x17c8), (0x1885, 0x1886), (0x18a9, 0x18a9), (0x1920, 0x192b), (0x1930, 0x1938), (0x1a17, 0x1a1b), (0x1a55, 0x1a5e), (0x1a61, 0x1a74), (0x1abf, 0x1ac0),
    (0x1acc, 0x1ace), (0x1b00, 0x1b04), (0x1b35, 0x1b43), (0x1b80, 0x1b82), (0x1ba1, 0x1ba9), (0x1bac, 0x1bad), (0x1be7, 0x1bf1), (0x1c24, 0x1c36), (0x1de7, 0x1df4), (0x2160, 0x2182),
    (0x2185, 0x2188), (0x24b6, 0x24e9), (0x2de0, 0x2dff), (0x3007, 0x3007), (0x3021, 0x3029), (0x3038, 0x303a), (0xa674, 0xa67b), (0xa69e, 0xa69f), (0xa6e6, 0xa6ef), (0xa802, 0xa802),
    (0xa80b, 0xa80b), (0xa823, 0xa827), (0xa880, 0xa881), (0xa8b4, 0xa8c3), (0xa8c5, 0xa8c5), (0xa8ff, 0xa8ff), (0xa926, 0xa92a), (0xa947, 0xa952), (0xa980, 0xa983), (0xa9b4, 0xa9bf),
    (0xa9e5, 0xa9e5), (0xaa29, 0xaa36), (0xaa43, 0xaa43), (0xaa4c, 0xaa4d), (0xaa7b, 0xaa7d), (0xaab0, 0xaab0), (0xaab2, 0xaab4), (0xaab7, 0xaab8), (0xaabe, 0xaabe), (0xaaeb, 0xaaef),
    (0xaaf5, 0xaaf5), (0xabe3, 0xabea), (0xfb1e, 0xfb1e), (0x10140, 0x10174), (0x10341, 0x10341), (0x1034a, 0x1034a), (0x10376, 0x1037a), (0x103d1, 0x103d5), (0x10a01, 0x10a03),
    (0x10a05, 0x10a06), (0x10a0c, 0x10a0f), (0x10d24, 0x10d27), (0x10eab, 0x10eac), (0x11000, 0x11002), (0x11038, 0x11045), (0x11073, 0x11074), (0x11080, 0x11082), (0x110b0, 0x110b8),
    (0x110c2, 0x110c2), (0x11100, 0x11102), (0x11127, 0x11132), (0x11145, 0x11146), (0x11180, 0x11182), (0x111b3, 0x111bf), (0x111ce, 0x111cf), (0x1122c, 0x11234), (0x11237, 0x11237),
    (0x1123e, 0x1123e), (0x11241, 0x11241), (0x112df, 0x112e8), (0x11300, 0x11303), (0x1133e, 0x11344), (0x11347, 0x11348), (0x1134b, 0x1134c), (0x11357, 0x11357), (0x11362, 0x11363),
    (0x11435, 0x11441), (0x11443, 0x11445), (0x114b0, 0x114c1), (0x115af, 0x115b5), (0x115b8, 0x115be), (0x115dc, 0x115dd), (0x11630, 0x1163e), (0x11640, 0x11640), (0x116ab, 0x116b5),
    (0x1171d, 0x1172a), (0x1182c, 0x11838), (0x11930, 0x11935), (0x11937, 0x11938), (0x1193b, 0x1193c), (0x11940, 0x11940), (0x11942, 0x11942), (0x119d1, 0x119d7), (0x119da, 0x119df),
    (0x119e4, 0x119e4), (0x11a01, 0x11a0a), (0x11a35, 0x11a39), (0x11a3b, 0x11a3e), (0x11a51, 0x11a5b), (0x11a8a, 0x11a97), (0x11c2f, 0x11c36), (0x11c38, 0x11c3e), (0x11c92, 0x11ca7),
    (0x11ca9, 0x11cb6), (0x11d31, 0x11d36), (0x11d3a, 0x11d3a), (0x11d3c, 0x11d3d), (0x11d3f, 0x11d41), (0x11d43, 0x11d43), (0x11d47, 0x11d47), (0x11d8a, 0x11d8e), (0x11d90, 0x11d91),
    (0x11d93, 0x11d96), (0x11ef3, 0x11ef6), (0x11f00, 0x11f01), (0x11f03, 0x11f03), (0x11f34, 0x11f3a), (0x11f3e, 0x11f40), (0x12400, 0x1246e), (0x16f4f, 0x16f4f), (0x16f51, 0x16f87),
    (0x16f8f, 0x16f92), (0x16ff0, 0x16ff1), (0x1bc9e, 0x1bc9e), (0x1e000, 0x1e006), (0x1e008, 0x1e018), (0x1e01b, 0x1e021), (0x1e023, 0x1e024), (0x1e026, 0x1e02a), (0x1e08f, 0x1e08f),
    (0x1e947, 0x1e947), (0x1f130, 0x1f149), (0x1f150, 0x1f169), (0x1f170, 0x1f189),
];
pub fn is_letter(t: Value) -> Value {
    let letter = |c: char| c.is_alphabetic() && (c.is_ascii() || NOT_LETTERS.binary_search_by(|&(a, b)| if b < c as u32 { Ordering::Less } else if a > c as u32 { Ordering::Greater } else { Ordering::Equal }).is_err());
    let s = text_of(&t, "\"is a letter\"");
    Bool(!s.is_empty() && s.chars().all(letter))
}
/// The whole part of 3.7 is 3, and of -3.7 is -3: what is after the point is dropped.
pub fn whole_part(v: Value) -> Value {
    match &v {
        Int(_) => v,
        Dec(d) if d.inf() => kind_mismatch("Infinity has no whole part.".into()),
        Dec(d) => Int(d.to_bigint()),
        _ => kind_mismatch(format!("\"the whole part of\" needs a number, but it is {}.", describe(&v))),
    }
}
/// The very same record, list, or map; for other values (numbers, text), the same value.
/// a copy of x: a new list, map, set, or record holding the same items (a list inside it is still shared).
/// e to the power of x, as Python's Decimal(x).exp() gives it (28 digits), in the same whole-number steps as every runtime.
/// Below -1000000 the answer is 0 (Python's math.exp gives 0.0 already below -745); above 1000000 it stops.
pub fn exp(v: Value) -> Value {
    let x = to_dec(&v);
    if x.inf() { kind_mismatch("Infinity has no power of e.".to_string()); }
    if x.c.is_zero() { return Dec(Dec::int(&big(1))); }
    let ln10 = BigInt::parse("2302585092994045684017991454684364207601101488628772976033327900967572609677352480235997205089598298341967784042286248633").unwrap();
    let mut xx = if x.e >= -120 { x.c.mul(&p10(x.e + 120)) } else { x.c.divrem(&p10(-x.e - 120)).0 };
    if x.s { xx = xx.negate(); }
    let limit = big(1000000).mul(&p10(120));
    if xx.cmp(&limit.negate()) == Ordering::Less { return Dec(Dec::int(&big(0))); }
    if xx.cmp(&limit) == Ordering::Greater { kind_mismatch("e to the power of a number above 1000000 is too large to work out.".to_string()); }
    let twice = xx.mul_small(2);
    let q = (if !twice.is_neg() { twice.add(&ln10) } else { twice.sub(&ln10) }).divrem(&ln10.mul_small(2)).0;
    let s = p10(80);
    let r = xx.sub(&q.mul(&ln10)).divrem(&p10(40)).0;
    let (mut sum, mut term, mut i) = (s.clone(), s.clone(), 1i64);
    while !term.is_zero() { term = term.mul(&r).divrem(&big(i).mul(&s)).0; sum = sum.add(&term); i += 1; }
    Dec(Dec::new(false, sum, q.to_i64().unwrap() - 80).fix())
}

pub fn copy_of(v: Value) -> Value {
    match &v {
        List(x) => List(Rc::new(RefCell::new(Items::from(x.borrow().to_vec())))),
        Queue(q) => Queue(Rc::new(RefCell::new(q.borrow().clone()))),
        Map(d) => { let d = d.borrow(); let mut c = PyDict { set: d.set, ..PyDict::default() }; for (k, x) in d.pairs() { c.set(k, x); } Map(Rc::new(RefCell::new(c))) }
        Record(r) => { let r = r.borrow(); Record(Rc::new(RefCell::new(Rec { kind: r.kind.clone(), f: r.f.clone(), extra: r.extra.clone() }))) }
        _ => v,
    }
}
/// a full copy of x: every list, map, set, and record inside copied too. One table per copy (by identity): a row in
/// the grid twice is one new row twice; a list that holds itself becomes a new one that holds itself. Worked through
/// with a list of what is left to fill, so deep nesting makes no deep calls.
pub fn full_copy_of(v: Value) -> Value {
    fn id(v: &Value) -> Option<usize> {
        match v { List(x) => Some(Rc::as_ptr(x) as *const () as usize), Queue(x) => Some(Rc::as_ptr(x) as *const () as usize), Map(x) => Some(Rc::as_ptr(x) as *const () as usize), Record(x) => Some(Rc::as_ptr(x) as *const () as usize), _ => None }
    }
    fn shell(v: &Value) -> Value {
        match v {
            List(_) => List(Rc::new(RefCell::new(Items::from(Vec::new())))),
            Queue(_) => Queue(Rc::new(RefCell::new(VecDeque::new()))),
            Map(d) => Map(Rc::new(RefCell::new(PyDict { set: d.borrow().set, ..PyDict::default() }))),
            Record(r) => Record(Rc::new(RefCell::new(Rec { kind: r.borrow().kind.clone(), f: Vec::new(), extra: r.borrow().extra.clone() }))),
            _ => v.clone(),
        }
    }
    let mut made: HashMap<usize, Value> = HashMap::new();
    let mut todo: Vec<(Value, Value)> = Vec::new();
    let mut copied = |x: Value, made: &mut HashMap<usize, Value>, todo: &mut Vec<(Value, Value)>| -> Value {
        let Some(k) = id(&x) else { return x };
        if let Some(c) = made.get(&k) { return c.clone(); }
        let c = shell(&x);
        made.insert(k, c.clone());
        todo.push((x, c.clone()));
        c
    };
    let top = copied(v, &mut made, &mut todo);
    while let Some((from, to)) = todo.pop() {
        match (&from, &to) {
            (List(a), List(b)) => { let xs: Vec<Value> = a.borrow().to_vec(); for x in xs { let c = copied(x, &mut made, &mut todo); b.borrow_mut().push(c); } }
            (Queue(a), Queue(b)) => { let xs: Vec<Value> = a.borrow().iter().cloned().collect(); for x in xs { let c = copied(x, &mut made, &mut todo); b.borrow_mut().push_back(c); } }
            (Map(a), Map(b)) => { let ps = a.borrow().pairs(); for (k, x) in ps { let c = copied(x, &mut made, &mut todo); b.borrow_mut().set(k, c); } }
            (Record(a), Record(b)) => { let fs = a.borrow().f.clone(); for (k, x) in fs { let c = copied(x, &mut made, &mut todo); b.borrow_mut().f.push((k, c)); } }
            _ => {}
        }
    }
    top
}
pub fn same_one(a: Value, b: Value) -> Value { Bool(same(&a, &b) || (!matches!(a, List(_) | Map(_) | Record(_) | Queue(_)) && eq_v(&a, &b))) }

/// How the step of "If this fails" ended, when it did not fail: go on, give a value, or leave or skip in a loop around it.
pub enum Flow { Next, Give(Value), Leave, Skip }

// ── Conversions ────────────────────────────────────────────────────────────────────────────────────────────────

/// Digits (1234, 1_234), or groups of three with commas (1,234 and 12,345,678), then decimals after a point. A comma
/// anywhere else ("1,23", "1.234,5") is not read: dropping it would give a different number than the one written.
fn number_text(s: &str) -> bool {
    let b = s.as_bytes();
    let digit = |k: usize| k < b.len() && b[k].is_ascii_digit();
    let mut i = 0;
    if i < b.len() && (b[i] == b'+' || b[i] == b'-') { i += 1; }
    if !digit(i) { return false; }
    let first = i;
    while digit(i) { i += 1; }
    if i < b.len() && b[i] == b',' {
        if b[first] == b'0' || i - first > 3 { return false; }
        while i < b.len() && b[i] == b',' { if !digit(i + 1) || !digit(i + 2) || !digit(i + 3) || digit(i + 4) { return false; } i += 4; }
    } else {
        while i < b.len() && (b[i].is_ascii_digit() || b[i] == b'_') { i += 1; }
    }
    if i < b.len() && b[i] == b'.' { i += 1; let d0 = i; while digit(i) { i += 1; } if d0 == i { return false; } }
    i == b.len()
}
const COMMA_HINT: &str = " Write a comma only between groups of three digits (1,234), and a point before the decimals (12.5).";
fn comma_hint(s: &str) -> &'static str { if s.contains(',') { COMMA_HINT } else { "" } }
pub fn to_number(x: Value) -> Value {
    if is_number(&x) { return x; }
    if let Money(a) = &x { return Dec(a.clone()); }
    if let Text(t) = &x {
        let s = py_strip(t);
        if number_text(&s) { let digits = s.replace(',', "").replace('_', ""); return if s.contains('.') { Dec(Dec::parse(&digits).unwrap()) } else { Int(BigInt::parse(&digits).unwrap()) }; }
        conversion_failed(format!("{} is not a number.{}", describe(&x), comma_hint(t)))
    }
    conversion_failed(format!("{} is not a number.", describe(&x)))
}
pub fn to_whole(x: Value) -> Value {
    let n = to_number(x);
    if is_int(&n) { return n; }
    if let Dec(d) = &n { if d.is_integral() { return Int(d.to_bigint()); } }
    conversion_failed(format!("{} is not a whole number.", show_s(&n)))
}
pub fn to_money(x: Value) -> Value {
    if matches!(x, Money(_)) { return x; }
    if let Text(t) = &x {
        let mut s = py_strip(t).to_string();
        let negative = s.starts_with('-');
        s = s.trim_start_matches('-').trim_start_matches('$').to_string();
        if number_text(&s) { return money_of(&string(format!("{}{}", if negative { "-" } else { "" }, s.replace(',', "")))); }
        conversion_failed(format!("{} is not an amount of money.{}", describe(&x), comma_hint(t)))
    }
    Money(to_dec(&to_number(x)))
}
pub fn to_yes_no(x: Value) -> Value {
    if let Bool(_) = x { return x; }
    if let Text(t) = &x { let s = py_strip(t).to_lowercase(); if s == "yes" || s == "true" { return Bool(true); } if s == "no" || s == "false" { return Bool(false); } }
    conversion_failed(format!("{} is not yes or no.", describe(&x)))
}
pub fn to_date(x: Value) -> Value {
    if let Date(..) = x { return x; }
    if let Some(d) = parse_date(&py_strip(&py_str_s(&x))) { return d; }
    conversion_failed(format!("{} is not a date (write it as YYYY-MM-DD).", describe(&x)))
}

// ── Expect ─────────────────────────────────────────────────────────────────────────────────────────────────────

pub fn expect_true(v: Value, t: &str) { if !matches!(v, Bool(true)) { expectation_failed(format!("{}, but it was not true.", t)) } }
pub fn expect_failure(body: impl FnOnce(), t: &str, msg: Value) {
    match catch(body) {
        Ok(()) => expectation_failed(format!("{}, but it did not fail.", t)),
        Err(err) => {
            if !matches!(msg, Nothing) {
                let m = match &msg { Text(s) => s.to_string(), _ => type_err(format!("'in <string>' requires string as left operand, not {}", if is_int(&msg) { "int" } else { "object" })) };
                let why = explain_err(&err);
                if !why.contains(&m) { expectation_failed(format!("{}, but it failed with \"{}\".", t, why)) }
            }
        }
    }
}
fn check(name: &str, a: &Value, b: &Value) -> bool {
    match name {
        "is" => eq_v(a, b),
        "is not" => !eq_v(a, b),
        "at least" => compare_v(">=", a, b),
        "at most" => compare_v("<=", a, b),
        "more than" => compare_v(">", a, b),
        "less than" => compare_v("<", a, b),
        "nothing" => matches!(a, Nothing),
        "not nothing" => !matches!(a, Nothing),
        "empty" => eq_v(&py_len(a), &int_n(0)),
        "positive" => compare_v(">", a, &int_n(0)),
        "negative" => compare_v("<", a, &int_n(0)),
        "zero" => eq_v(a, &int_n(0)),
        "between" => { let (lo, hi) = match b { List(l) => { let l = l.borrow(); (l[0].clone(), l[1].clone()) } _ => (Nothing, Nothing) }; compare_v("<=", &lo, a) && compare_v("<=", a, &hi) }
        "in" => contains_v(b, a),
        "contains" => contains_v(a, b),
        _ => false,
    }
}
fn known_check(name: &str) -> bool { matches!(name, "is" | "is not" | "at least" | "at most" | "more than" | "less than" | "nothing" | "not nothing" | "empty" | "positive" | "negative" | "zero" | "between" | "in" | "contains") }
pub fn expect_value(actual: Value, full: &str, op: &str, want: Value, t: &str) {
    let ok = if known_check(full) { check(full, &actual, &want) } else { !check(op, &actual, &want) };
    if !ok { expectation_failed(format!("{}, but it was {}.", t, show_s(&actual))) }
}

/// "If this fails": the error, in words.
pub fn explain(e: TErr) -> Value { string(explain_err(&e)) }

// ── Stored lists (Store habits as a list of Habit): data/<name>.json, the format of store-format.mjs ─────────────
// Each field is written by its kind: whole number -> a JSON integer (text when too large for one), number and money
// -> exact text, date -> "2026-11-27", yes/no -> true/false, nothing -> null. The bytes are JavaScript's
// JSON.stringify(rows, null, 2), so Rust, Go, Python, TypeScript, and the Thunder engine take turns on one file.

/// A stored list: where it is declared, its file's name, its record kind, each field with its kind ("money", or
/// "?money" for an optional one), the alternatives of a data type with the fields each must have, and its items.
struct Store { file: &'static str, line: i64, name: &'static str, kind: Rc<Kind>, fields: Vec<(&'static str, &'static str)>, alts: Vec<(&'static str, Vec<&'static str>)>, items: Value }
impl Store {
    fn path(&self) -> String { format!("data/{}.json", self.name) }
    fn has(&self, name: &str) -> bool { self.fields.iter().any(|(f, _)| *f == name) }
    fn needs(&self, which: &Value) -> Vec<&'static str> { if let Text(w) = which { self.alts.iter().find(|(a, _)| *a == w.as_str()).map(|(_, n)| n.clone()).unwrap_or_default() } else { Vec::new() } }
}
thread_local! { static STORES: RefCell<Vec<Rc<Store>>> = RefCell::new(Vec::new()); }

/// A stored list: empty until the program runs (run fills it), saved when the program finishes well.
pub fn new_store(file: &'static str, line: i64, name: &'static str, kind: Rc<Kind>, fields: Vec<(&'static str, &'static str)>, alts: Vec<(&'static str, Vec<&'static str>)>) -> Value {
    let items = list(vec![]);
    STORES.with(|s| s.borrow_mut().push(Rc::new(Store { file, line, name, kind, fields, alts, items: items.clone() })));
    items
}

fn store_kind_words(kind: &str) -> &'static str {
    match kind { "whole" => "a whole number", "number" => "a number", "money" => "money", "text" => "text", "bool" => "yes or no", "date" => "a date", _ => "a value" }
}
/// A JSON string the way JavaScript writes one: only ", \, and control characters escaped.
fn store_json_text(out: &mut String, t: &str) {
    out.push('"');
    for ch in t.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{8}' => out.push_str("\\b"),
            '\u{c}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => { let _ = write!(out, "\\u{:04x}", c as u32); }
            c => out.push(c),
        }
    }
    out.push('"');
}
fn store_quoted(t: &str) -> String { let mut s = String::new(); store_json_text(&mut s, t); s }
/// Money as the amount, exact and never grouped: 1500.00, -0.005.
fn money_text(a: &Dec) -> String {
    let places = if a.e < 0 { 2.max(-a.e) } else { 2 };
    format!("{}{}", if a.s && !a.c.is_zero() { "-" } else { "" }, Dec::new(false, a.c.clone(), a.e).to_fixed(Some(places), false))
}
fn store_whole(n: &BigInt) -> String { if n.abs().cmp(&BigInt::from_i64(9007199254740991)) != Ordering::Greater { n.to_string() } else { format!("\"{}\"", n.to_string()) } }

/// A field's value as JSON, by its kind. A value that does not fit its field is refused.
fn store_encode(v: &Value, kind: &str, at: &str) -> String {
    let mut kind = kind;
    if let Some(k) = kind.strip_prefix('?') { if matches!(v, Nothing) { return "null".into(); } kind = k; }
    match (kind, v) {
        ("whole", Int(n)) => return store_whole(n),
        ("whole", Dec(d)) if d.is_integral() => return store_whole(&d.to_bigint()),
        ("number", Int(_) | Dec(_)) => return store_quoted(&py_str_s(v)),
        ("money", Money(a)) => return store_quoted(&money_text(a)),
        ("money", Int(n)) => return store_quoted(&money_text(&Dec::int(n))),
        ("money", Dec(d)) => return store_quoted(&money_text(d)),
        ("date", Date(y, m, d)) => return store_quoted(&iso(*y, *m, *d)),
        ("date", Text(t)) => if let Some(Date(y, m, d)) = parse_date(t) { return store_quoted(&iso(y, m, d)); },
        ("bool", Bool(b)) => return (if *b { "true" } else { "false" }).into(),
        ("text", Text(t)) => return store_quoted(t),
        _ => {}
    }
    conversion_failed(format!("{} should be {}, but it is {}.", at, store_kind_words(kind), describe(v)))
}

/// A value read from JSON, shown as JSON again (numbers as they are held).
fn shown_json(v: &Value) -> String {
    match v {
        Nothing => "null".into(),
        Bool(b) => (if *b { "true" } else { "false" }).into(),
        Text(t) => store_quoted(t),
        List(l) => format!("[{}]", l.borrow().iter().map(shown_json).collect::<Vec<_>>().join(", ")),
        Map(m) => format!("{{{}}}", m.borrow().iter().map(|(k, y)| format!("{}: {}", shown_json(k), shown_json(y))).collect::<Vec<_>>().join(", ")),
        _ => py_str_s(v),
    }
}
/// Data read from JSON, written as JavaScript's JSON.stringify(x, null, 2) writes it, `pad` deep.
fn json_lines(v: &Value, pad: &str) -> String {
    let deeper = format!("{}  ", pad);
    let (parts, open, shut): (Vec<String>, &str, &str) = match v {
        List(l) => (l.borrow().iter().map(|y| format!("{}{}", deeper, json_lines(y, &deeper))).collect(), "[", "]"),
        Map(m) => (m.borrow().iter().map(|(k, y)| format!("{}{}: {}", deeper, shown_json(k), json_lines(y, &deeper))).collect(), "{", "}"),
        _ => return shown_json(v),
    };
    if parts.is_empty() { format!("{}{}", open, shut) } else { format!("{}\n{}\n{}{}", open, parts.join(",\n"), pad, shut) }
}

/// A stored list as the text of its file.
fn store_text(st: &Store) -> String {
    let path = st.path();
    let items: Vec<Value> = if let List(l) = &st.items { l.borrow().to_vec() } else { Vec::new() };
    if items.is_empty() { return "[]\n".into(); }
    let mut rows = Vec::new();
    for (i, item) in items.iter().enumerate() {
        let at = format!("{}, item {}", path, i + 1);
        let rec = match item { Record(r) => r.clone(), _ => conversion_failed(format!("{} should be a record, but it is {}.", at, describe(item))) };
        let rec = rec.borrow();
        let which = rec.get("which").unwrap_or(Nothing);
        for f in st.needs(&which) { if matches!(rec.get(f), None | Some(Nothing)) { conversion_failed(format!("{}, \"{}\" should have a value, because it is {}, but it is nothing.", at, f, py_str_s(&which))) } }
        let mut lines: Vec<String> = st.fields.iter().map(|(f, k)| format!("    {}: {}", store_quoted(f), store_encode(&rec.get(f).unwrap_or(Nothing), k, &format!("{}, \"{}\"", at, f)))).collect();
        // Then the fields its file had that the record does not have (store_read), as they were.
        for (k, x) in &rec.extra { if !st.has(k) { lines.push(format!("    {}: {}", store_quoted(k), json_lines(x, "    "))); } }
        rows.push(if lines.is_empty() { "  {}".to_string() } else { format!("  {{\n{}\n  }}", lines.join(",\n")) });
    }
    format!("[\n{}\n]\n", rows.join(",\n"))
}

/// A field's value from its file, by its kind; a value that does not fit says where it is and what the file has.
fn store_decode(x: &Value, kind: &str, at: &str) -> Value {
    let mut kind = kind;
    if let Some(k) = kind.strip_prefix('?') { if matches!(x, Nothing) { return Nothing; } kind = k; }
    let bad = || -> ! { conversion_failed(format!("{} should be {}, but the file has {}.", at, store_kind_words(kind), shown_json(x))) };
    let fits = |d: &Dec| d.e.abs() <= 999999 && (d.e + d.c.digits().len() as i64 - 1).abs() <= 999999;
    let whole_text = |t: &str| { let b = t.strip_prefix('-').unwrap_or(t); !b.is_empty() && b.bytes().all(|c| c.is_ascii_digit()) };
    let number = |t: &str| -> Dec { match Dec::parse(t) { Some(d) if fits(&d) => d, _ => bad() } };
    match (kind, x) {
        ("whole", Int(_)) => x.clone(),
        ("whole", Text(t)) if whole_text(t) => Int(BigInt::parse(t).unwrap()),
        ("whole", Dec(d)) if fits(d) && d.is_integral() => Int(d.to_bigint()),
        ("number", Int(_)) => x.clone(),
        ("number", Text(t)) if whole_text(t) => Int(BigInt::parse(t).unwrap()),
        ("number", Text(t)) => Dec(number(t)),
        ("number", Dec(d)) if fits(d) => if d.is_integral() { Int(d.to_bigint()) } else { x.clone() },
        ("money", Int(n)) => Money(Dec::int(n)),
        ("money", Dec(d)) if fits(d) => Money(d.clone()),
        ("money", Text(t)) => Money(number(&if grouped_money(t) { t.replace(',', "") } else { t.to_string() })),
        ("text", Text(_)) | ("bool", Bool(_)) => x.clone(),
        ("date", Text(t)) => match parse_date(t) { Some(d) => d, None => bad() },
        ("whole" | "number" | "money" | "text" | "bool" | "date", _) => bad(),
        _ => x.clone(),
    }
}
/// How 2.0.0 saved money of $1,000 or more: -1,500.00.
fn grouped_money(t: &str) -> bool {
    let b = t.strip_prefix('-').unwrap_or(t);
    let Some((ip, fp)) = b.split_once('.') else { return false };
    let groups: Vec<&str> = ip.split(',').collect();
    groups.len() > 1 && (1..=3).contains(&groups[0].len()) && groups.iter().all(|g| !g.is_empty() && g.bytes().all(|c| c.is_ascii_digit())) && groups[1..].iter().all(|g| g.len() == 3)
        && fp.len() >= 2 && fp.bytes().all(|c| c.is_ascii_digit())
}

/// A file's text as Thunder values, its numbers exactly as they are written; a problem says the file can't be read.
fn read_store_json(path: &str, text: &str) -> Value {
    let unreadable = |why: &str| -> ! { conversion_failed(format!("{} is not a list Thunder can read ({}).", path, why)) };
    // Lists and objects inside each other: past 500, some targets can't read them.
    let (mut depth, mut most, mut quoted, mut escaped) = (0i64, 0i64, false, false);
    for c in text.chars() {
        if quoted { if escaped { escaped = false; } else if c == '\\' { escaped = true; } else if c == '"' { quoted = false; } continue; }
        match c { '"' => quoted = true, '[' | '{' => { depth += 1; most = most.max(depth); } ']' | '}' => depth -= 1, _ => {} }
    }
    if most > 100_000 { unreadable("it is nested too deeply") }
    let value = match catch(|| json_parse(text)) {
        Ok(v) => v,
        Err(e) if e.code.is_some() => unreadable(e.message.trim_start_matches("This is not JSON: ").trim_end_matches('.')),
        Err(_) => unreadable("it is nested too deeply"),
    };
    if most > 500 { unreadable("it is nested too deeply") }
    value
}

/// The records in a store's file; each is made through its Never rules, as in the program.
fn store_read(st: &Store, file_text: &str) -> Vec<Value> {
    let path = st.path();
    let rows = match read_store_json(&path, file_text) { List(l) => l.borrow().to_vec(), _ => conversion_failed(format!("{} should hold a list, written [ … ].", path)) };
    let mut out = Vec::new();
    for (i, r) in rows.iter().enumerate() {
        let at = format!("{}, item {}", path, i + 1);
        let row = match r { Map(m) if !m.borrow().set => m.borrow().clone(), _ => conversion_failed(format!("{} should be a record, written {{ … }}.", at)) };
        let mut given: Vec<(&'static str, Value)> = Vec::new();
        for (f, k) in &st.fields {
            match row.get(&text(f)) {
                None if k.starts_with('?') => given.push((f, Nothing)),
                None => conversion_failed(format!("{} has no \"{}\".", at, f)),
                Some(x) => given.push((f, store_decode(&x, k, &format!("{}, \"{}\"", at, f)))),
            }
        }
        // Which alternative it is, and the fields that alternative has.
        if !st.alts.is_empty() {
            let which = given.iter().find(|(f, _)| *f == "which").map(|(_, v)| v.clone()).unwrap_or(Nothing);
            if !st.alts.iter().any(|(a, _)| matches!(&which, Text(w) if w.as_str() == *a)) {
                conversion_failed(format!("{}, \"which\" should be {}, but the file has {}.", at, st.alts.iter().map(|(a, _)| *a).collect::<Vec<_>>().join(" or "), shown_json(&which)))
            }
            for f in st.needs(&which) { if given.iter().any(|(g, v)| *g == f && matches!(v, Nothing)) { conversion_failed(format!("{} is {}, so it needs \"{}\".", at, py_str_s(&which), f)) } }
        }
        let rec = new_record(st.kind.clone(), given);
        if let Record(rc) = &rec {
            let extra: Vec<(String, Value)> = row.pairs().into_iter().filter_map(|(k, x)| { let k = py_str_s(&k); if st.has(&k) { None } else { Some((k, x)) } }).collect();
            rc.borrow_mut().extra = extra; // kept in the file; the program does not see them
        }
        out.push(rec);
    }
    out
}

/// Each stored list, filled from its file (a missing file is an empty list); a problem is reported at the Store line.
fn fill_stores() {
    for st in STORES.with(|s| s.borrow().clone()) {
        let text = match std::fs::read(st.path()) {
            Ok(b) => String::from_utf8_lossy(&b).into_owned(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => raise(py_err("OSError", e.to_string())),
        };
        let items = frame(st.file, st.line, || store_read(&st, &text));
        if let List(l) = &st.items { *l.borrow_mut() = Items::from(items); }
    }
}

/// Every stored list written as text first, so one that can't be saved stops the save before any file is changed;
/// then each is written in full next to the old one before any takes the old one's place.
fn save_stores() {
    let stores = STORES.with(|s| s.borrow().clone());
    if stores.is_empty() { return; }
    let texts: Vec<String> = stores.iter().map(|st| frame(st.file, st.line, || store_text(st))).collect();
    let os = |e: std::io::Error| -> ! { raise(py_err("OSError", e.to_string())) };
    if let Err(e) = std::fs::create_dir_all("data") { os(e) }
    for (st, t) in stores.iter().zip(&texts) { if let Err(e) = std::fs::write(format!("{}.saving", st.path()), t) { os(e) } }
    for st in &stores { if let Err(e) = std::fs::rename(format!("{}.saving", st.path()), st.path()) { os(e) } }
}

// ── Running the program or its tests ───────────────────────────────────────────────────────────────────────────

fn report(e: &TErr) {
    flush();
    eprintln!("{}", describe_error(e));
    EXIT.with(|x| *x.borrow_mut() = 1);
    ABORTED.with(|a| *a.borrow_mut() = true);
}
fn aborted() -> bool { ABORTED.with(|a| *a.borrow()) }

/// Work out a file's kept values; an error stops the program with a Thunder message.
pub fn init(file: &'static str, body: impl FnOnce()) {
    if aborted() { return; }
    if let Err(e) = catch(|| frame(file, 0, body)) { report(&e); }
}
/// Run the program: stored lists are filled first, and saved only when it finishes well.
pub fn run(main: impl FnOnce()) {
    if aborted() { return; }
    if let Err(e) = catch(|| { fill_stores(); main(); save_stores(); }) { report(&e); }
}
/// Every Test block, the way run_tests.py runs them: one line per test, then the totals.
pub fn run_tests(modules: Vec<(&'static str, Vec<(&'static str, fn(), i64)>)>) {
    if aborted() { return; }
    let (mut passed, mut failed) = (0, 0);
    for (file, tests) in modules {
        for (title, f, line) in tests {
            STORES.with(|s| for st in s.borrow().iter() { if let List(l) = &st.items { *l.borrow_mut() = Items::from(Vec::new()); } }); // each Test starts with empty stored lists
            match catch(f) {
                Ok(()) => { passed += 1; say(string(format!("PASS  {} ({}, line {})", title, file, line))); }
                Err(e) => { failed += 1; say(string(format!("FAIL  {} ({}, line {})", title, file, line))); say(string(format!("      {}", describe_error(&e)))); }
            }
        }
    }
    let total = passed + failed;
    say(string(format!("{} test{}: {} passed, {} failed", total, if total == 1 { "" } else { "s" }, passed, failed)));
    if failed > 0 { EXIT.with(|x| *x.borrow_mut() = 1); }
}

/// The program's entry: on a thread with a deep stack (Thunder allows calls nested about 1000 deep), with Rust's own
/// panic messages silenced (a Thunder error is reported in Thunder words instead). `body(tests)` runs the program
/// (tests = false) or its Test blocks (tests = true, from `--tests` on the command line).
pub fn start(body: fn(bool)) {
    HOOK.call_once(|| {});
    std::panic::set_hook(Box::new(|_| {}));
    let tests = std::env::args().any(|a| a == "--tests");
    let handle = std::thread::Builder::new().stack_size(1 << 30).spawn(move || {
        body(tests);
        flush();
        EXIT.with(|x| *x.borrow())
    }).expect("start the Thunder thread");
    let code = handle.join().unwrap_or(70);
    std::process::exit(code);
}

/// A kind for records, made once per program run.
pub fn kind(py: &'static str, fields: Vec<(&'static str, &'static str)>, rules: Vec<(&'static str, Vec<Rule>)>) -> Rc<Kind> { Rc::new(Kind { py, fields, rules }) }

/// A kept value's slot: written once by init, read anywhere.
pub struct Kept(RefCell<Value>);
impl Kept {
    pub const fn new() -> Kept { Kept(RefCell::new(Value::Nothing)) }
    pub fn get(&self) -> Value { self.0.borrow().clone() }
    pub fn set(&self, v: Value) { *self.0.borrow_mut() = v; }
}
