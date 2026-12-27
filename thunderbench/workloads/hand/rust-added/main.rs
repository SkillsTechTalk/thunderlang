// The added workloads (fees, groups, search), written by hand in plain Rust (standard library only, no Thunder
// runtime).   program --serve <workload> <seed> <size> <warmups>   (see serve.rs)
//
// Money is a whole number of cents (i64); a fee is worked out in thousandths of a cent and rounded half up. Every
// money sum is checked: one that would not fit in i64 stops the program (exit 1) instead of giving a wrong number.
// The Thunder versions have no such bound. The inputs in this benchmark stay far below it.
mod serve;
use std::collections::BTreeMap;

fn next_number(x: i64) -> i64 { (x * 1103515245 + 12345) % 2147483648 }

fn dollars(cents: i64) -> String {
    let (sign, c) = if cents < 0 { ("-", -(cents as i128)) } else { ("", cents as i128) };
    let whole = (c / 100).to_string();
    let mut grouped = String::new();
    for (i, ch) in whole.chars().enumerate() {
        if i > 0 && (whole.len() - i) % 3 == 0 { grouped.push(','); }
        grouped.push(ch);
    }
    format!("{}${}.{:02}", sign, grouped, c % 100)
}

fn add(a: i64, b: i64) -> Result<i64, String> { a.checked_add(b).ok_or_else(|| "a sum is too large for i64 cents".to_string()) }

// ── Fees ──
fn make_payments(seed: i64, size: usize) -> Vec<i64> {
    let (mut out, mut x) = (Vec::with_capacity(size), seed);
    for _ in 0..size { x = next_number(x); out.push(x % 500000 + 1); }
    out
}

/// 30 cents, plus 2.9% of the first $100, 2% of the part up to $1,000, and 1% of the rest; rounded half up.
fn fee_for(cents: i64) -> i64 {
    let mut milli = 30000 + 29 * cents.min(10000); // thousandths of a cent
    if cents > 10000 { milli += 20 * (cents.min(100000) - 10000); }
    if cents > 100000 { milli += 10 * (cents - 100000); }
    (milli + 500) / 1000
}

fn total_fees(payments: &Vec<i64>) -> Result<String, String> {
    let (mut total, mut large) = (0i64, 0i64);
    for &p in payments {
        let fee = fee_for(p);
        total = add(total, fee)?;
        if fee > 2000 { large += 1; }
    }
    Ok(format!("{} above $20, {} in fees", large, dollars(total)))
}

// ── Groups ──
struct Sale { category: &'static str, cents: i64, quantity: i64 }

const CATEGORIES: [&str; 8] = ["toys", "books", "garden", "music", "office", "games", "sports", "grocery"];

fn make_sales(seed: i64, size: usize) -> Vec<Sale> {
    let (mut out, mut x) = (Vec::with_capacity(size), seed);
    for _ in 0..size {
        x = next_number(x); let category = CATEGORIES[(x % 8) as usize];
        x = next_number(x); let cents = x % 30000 + 1;
        x = next_number(x);
        out.push(Sale { category, cents, quantity: x % 4 + 1 });
    }
    out
}

fn category_totals(sales: &Vec<Sale>) -> Result<String, String> {
    let mut totals: BTreeMap<&str, i64> = BTreeMap::new();
    for s in sales {
        let worth = s.cents.checked_mul(s.quantity).ok_or_else(|| "a product is too large for i64 cents".to_string())?;
        let t = totals.entry(s.category).or_insert(0);
        *t = add(*t, worth)?;
    }
    Ok(totals.iter().map(|(name, t)| format!("{} {}", name, dollars(*t))).collect::<Vec<_>>().join(", "))
}

// ── Search ──
struct Search { values: Vec<i64>, lows: Vec<i64> }

fn make_search(seed: i64, size: usize) -> Search {
    let (mut values, mut lows, mut x) = (Vec::with_capacity(size), Vec::with_capacity(size), seed);
    for _ in 0..size {
        x = next_number(x); values.push(x % 1000000);
        x = next_number(x); lows.push(x % 1000000);
    }
    Search { values, lows }
}

fn range_counts(search: &Search) -> Result<String, String> {
    let mut ordered = search.values.clone();
    ordered.sort_unstable();
    let mut found = 0usize;
    for &low in &search.lows {
        found += ordered.partition_point(|&v| v <= low + 999) - ordered.partition_point(|&v| v < low);
    }
    Ok(format!("{} found in {} ranges", found, search.lows.len()))
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    if a.len() != 6 || a[1] != "--serve" { eprintln!("usage: program --serve <workload> <seed> <size> <warmups>"); std::process::exit(2); }
    let n = |i: usize| -> i64 { a[i].parse().expect("a whole number") };
    let (seed, size, warmups) = (n(3), n(4) as usize, n(5) as usize);
    let out = match a[2].as_str() {
        "fees" => serve::serve(|| make_payments(seed, size), total_fees, warmups),
        "groups" => serve::serve(|| make_sales(seed, size), category_totals, warmups),
        "search" => serve::serve(|| make_search(seed, size), range_counts, warmups),
        other => Err(format!("no workload called {}", other)),
    };
    if let Err(e) = out { eprintln!("{}", e); std::process::exit(1); }
}
