// The holdout workloads (reservations, limits), written by hand in plain Rust (standard library only, no Thunder
// runtime). Kept apart from the other workloads and never used to tune anything.
//   program --serve <workload> <seed> <size> <warmups>   (see serve.rs)
// Money is a whole number of cents (i64); every money sum is checked (exit 1 instead of a wrong number).
mod serve;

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

// ── Reservations ──
struct Request { product: usize, quantity: i64, returned: bool } // product counted from 0
struct Stockroom { stock: Vec<i64>, requests: Vec<Request> }

fn make_stockroom(seed: i64, size: usize) -> Stockroom {
    let mut x = seed;
    let mut stock = Vec::with_capacity(50);
    for _ in 0..50 { x = next_number(x); stock.push(x % 20 + 1); }
    let mut requests = Vec::with_capacity(size);
    for _ in 0..size {
        x = next_number(x); let product = (x % 50) as usize;
        x = next_number(x); let quantity = x % 5 + 1;
        x = next_number(x);
        requests.push(Request { product, quantity, returned: x % 4 == 0 });
    }
    Stockroom { stock, requests }
}

fn reserve_stock(room: &Stockroom) -> Result<String, String> {
    let mut stock = room.stock.clone();
    let (mut reserved, mut refused, mut units) = (0i64, 0i64, 0i64);
    for r in &room.requests {
        if r.returned { stock[r.product] += r.quantity; }
        else if stock[r.product] >= r.quantity { stock[r.product] -= r.quantity; reserved += 1; units += r.quantity; }
        else { refused += 1; }
    }
    Ok(format!("{} reserved, {} refused, {} units out, {} left", reserved, refused, units, stock.iter().sum::<i64>()))
}

// ── Limits ──
fn make_portfolios(seed: i64, size: usize) -> Vec<Vec<i64>> {
    let (mut out, mut x) = (Vec::with_capacity(size), seed);
    for _ in 0..size {
        x = next_number(x);
        let n = x % 9 + 2;
        let mut positions = Vec::with_capacity(n as usize);
        for _ in 0..n { x = next_number(x); positions.push(x % 1000000 + 1); }
        out.push(positions);
    }
    out
}

fn check_limits(portfolios: &Vec<Vec<i64>>) -> Result<String, String> {
    let (mut flagged, mut flagged_portfolios, mut grand) = (0i64, 0i64, 0i64);
    for positions in portfolios {
        let mut total = 0i64;
        for &v in positions { total = add(total, v)?; }
        grand = add(grand, total)?;
        // Above 25% of the total, exactly: value * 4 > total.
        let over = positions.iter().filter(|&&v| (v as i128) * 4 > total as i128).count() as i64;
        flagged += over;
        if over > 0 { flagged_portfolios += 1; }
    }
    Ok(format!("{} positions above 25% in {} portfolios, {} held", flagged, flagged_portfolios, dollars(grand)))
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    if a.len() != 6 || a[1] != "--serve" { eprintln!("usage: program --serve <workload> <seed> <size> <warmups>"); std::process::exit(2); }
    let n = |i: usize| -> i64 { a[i].parse().expect("a whole number") };
    let (seed, size, warmups) = (n(3), n(4) as usize, n(5) as usize);
    let out = match a[2].as_str() {
        "reservations" => serve::serve(|| make_stockroom(seed, size), reserve_stock, warmups),
        "limits" => serve::serve(|| make_portfolios(seed, size), check_limits, warmups),
        other => Err(format!("no workload called {}", other)),
    };
    if let Err(e) = out { eprintln!("{}", e); std::process::exit(1); }
}
