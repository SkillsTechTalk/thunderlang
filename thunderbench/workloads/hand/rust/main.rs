// The workload benchmark's three batches, written by hand in plain Rust (standard library only, no Thunder runtime).
//   program <workload> <seed> <size> <warmups> <samples>
// Prints one JSON line: the answer, the time to make the inputs, and one time per measured batch (ns).
//   program --serve <workload> <seed> <size> <warmups>
// The fair comparison's mode (fair.mjs): one batch for each "run" line on stdin (see serve.rs).
//
// Money is a whole number of cents (i64); a tax is worked out in millionths of a cent (i128) and rounded half up.
// Bounds: every amount, sum, and product must fit in i64 cents (about 92 million million dollars). Every sum is
// checked: one that would not fit stops the program (exit 1) instead of giving a wrong number. The Thunder
// versions have no such bound (their whole numbers have no limit). The inputs in this benchmark stay far below it.
mod serve;
use std::hint::black_box;
use std::time::Instant;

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
fn mul(a: i64, b: i64) -> Result<i64, String> { a.checked_mul(b).ok_or_else(|| "a product is too large for i64 cents".to_string()) }

// ── Refunds ──
struct Request { cents: i64, days: i64, refunded: bool }

fn make_requests(seed: i64, size: usize) -> Vec<Request> {
    let (mut out, mut x) = (Vec::with_capacity(size), seed);
    for _ in 0..size {
        x = next_number(x); let cents = (x % 801) * 25;
        x = next_number(x); let days = x % 61;
        x = next_number(x);
        out.push(Request { cents, days, refunded: x % 10 == 0 });
    }
    out
}

fn decide_refund(r: &Request) -> &'static str {
    if r.refunded { return "review"; }
    if r.cents <= 10000 && r.days <= 30 { return "approve"; }
    "review"
}

fn decide_refunds(requests: &[Request]) -> Result<String, String> {
    let (mut approved, mut total) = (0i64, 0i64);
    for r in requests {
        if decide_refund(r) == "approve" { approved += 1; total = add(total, r.cents)?; }
    }
    Ok(format!("{} approved, {}", approved, dollars(total)))
}

// ── Invoices ──
struct Invoice { prices: Vec<i64>, rate: i64 } // rate in hundred-thousandths: 7.25% is 7250

const RATES: [i64; 4] = [7250, 8000, 8875, 6500];

fn make_invoices(seed: i64, size: usize) -> Vec<Invoice> {
    let (mut out, mut x) = (Vec::with_capacity(size), seed);
    for _ in 0..size {
        x = next_number(x);
        let n = x % 8 + 1;
        let mut prices = Vec::with_capacity(n as usize);
        for _ in 0..n { x = next_number(x); prices.push(x % 20000 + 1); }
        x = next_number(x);
        out.push(Invoice { prices, rate: RATES[(x % 4) as usize] });
    }
    out
}

/// Half up, for a value that is not negative.
fn round_div(n: i128, d: i128) -> i128 { (n + d / 2) / d }

fn total_invoice(inv: &Invoice) -> Result<i64, String> {
    let mut subtotal = 0i64;
    for &p in &inv.prices { subtotal = add(subtotal, p)?; }
    // In tenths of a cent: 10% off at $200 or more can leave a tenth of a cent.
    let sub10 = if subtotal >= 20000 { mul(subtotal, 9)? } else { mul(subtotal, 10)? } as i128;
    let tax = round_div(sub10 * inv.rate as i128, 1_000_000);
    let total = round_div(sub10 + tax * 10, 10);
    i64::try_from(total).map_err(|_| "an invoice total is too large for i64 cents".to_string())
}

fn total_invoices(invoices: &[Invoice]) -> Result<String, String> {
    let (mut grand, mut large) = (0i64, 0i64);
    for inv in invoices {
        let t = total_invoice(inv)?;
        grand = add(grand, t)?;
        if t > 50000 { large += 1; }
    }
    Ok(format!("{} above $500, {}", large, dollars(grand)))
}

// ── Orders ──
struct Order { region: &'static str, cents: i64, quantity: i64 }

const REGIONS: [&str; 4] = ["north", "south", "east", "west"];

fn make_orders(seed: i64, size: usize) -> Vec<Order> {
    let (mut out, mut x) = (Vec::with_capacity(size), seed);
    for _ in 0..size {
        x = next_number(x); let region = REGIONS[(x % 4) as usize];
        x = next_number(x); let cents = x % 50000 + 1;
        x = next_number(x);
        out.push(Order { region, cents, quantity: x % 20 + 1 });
    }
    out
}

fn sum_orders(orders: &[Order]) -> Result<String, String> {
    let kept: Vec<&Order> = orders.iter().filter(|o| o.region == "north" && o.quantity >= 5).collect();
    let mut revenue = 0i64;
    for o in &kept { revenue = add(revenue, mul(o.cents, o.quantity)?)?; }
    let largest = kept.iter().map(|o| o.cents).max().ok_or_else(|| "the largest of an empty list".to_string())?;
    Ok(format!("{} kept, {}, largest {}", kept.len(), dollars(revenue), dollars(largest)))
}

fn measure<D>(data: D, work: fn(&D) -> Result<String, String>, warmups: usize, samples: usize, make_ns: u128) -> Result<String, String> {
    let mut answer: Option<String> = None;
    for _ in 0..warmups { answer = Some(work(black_box(&data))?); }
    let mut times = Vec::with_capacity(samples);
    for _ in 0..samples {
        let t0 = Instant::now();
        let got = black_box(work(black_box(&data))?);
        times.push(t0.elapsed().as_nanos());
        // Every answer is kept and compared, so no batch can be skipped as unused.
        if let Some(a) = &answer { if *a != got { return Err(format!("batches gave different answers: {} and {}", a, got)); } }
        answer = Some(got);
    }
    let result = answer.unwrap_or_default();
    Ok(format!("{{\"result\": \"{}\", \"make_ns\": {}, \"samples_ns\": [{}]}}", result, make_ns, times.iter().map(|t| t.to_string()).collect::<Vec<_>>().join(", ")))
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let n = |i: usize| -> i64 { a[i].parse().expect("a whole number") };
    if a.len() == 6 && a[1] == "--serve" {
        let (seed, size, warmups) = (n(3), n(4) as usize, n(5) as usize);
        let out = match a[2].as_str() {
            "refunds" => serve::serve(|| make_requests(seed, size), |d| decide_refunds(d), warmups),
            "invoices" => serve::serve(|| make_invoices(seed, size), |d| total_invoices(d), warmups),
            "orders" => serve::serve(|| make_orders(seed, size), |d| sum_orders(d), warmups),
            other => Err(format!("no workload called {}", other)),
        };
        if let Err(e) = out { eprintln!("{}", e); std::process::exit(1); }
        return;
    }
    let (workload, seed, size, warmups, samples) = (a[1].as_str(), n(2), n(3) as usize, n(4) as usize, n(5) as usize);
    let t0 = Instant::now();
    let out = match workload {
        "refunds" => { let d = make_requests(seed, size); let m = t0.elapsed().as_nanos(); measure(d, |d| decide_refunds(d), warmups, samples, m) }
        "invoices" => { let d = make_invoices(seed, size); let m = t0.elapsed().as_nanos(); measure(d, |d| total_invoices(d), warmups, samples, m) }
        "orders" => { let d = make_orders(seed, size); let m = t0.elapsed().as_nanos(); measure(d, |d| sum_orders(d), warmups, samples, m) }
        other => Err(format!("no workload called {}", other)),
    };
    match out {
        Ok(line) => println!("{}", line),
        Err(e) => { eprintln!("{}", e); std::process::exit(1); }
    }
}
