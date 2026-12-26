// The harness for the Rust Thunder generates: it takes the place of the generated main.rs and calls the generated
// functions directly, with the generated runtime (thunder_runtime.rs) as it is.
//   program <workload> <seed> <size> <warmups> <samples>
// Prints one JSON line: the answer, the time to make the inputs, and one time per measured batch (ns). A Thunder
// error is reported in Thunder words on stderr by the runtime, and the program exits 1.
#![allow(unused_imports)]
mod m_workloads;

use std::hint::black_box;
use std::io::Write as _;
use std::time::Instant;
use thunder_runtime as T;

fn main() { T::start(run); }

fn text_of(v: &T::Value) -> String { match v { T::Value::Text(s) => s.to_string(), other => T::show_s(other) } }

fn run(_tests: bool) {
    T::run(|| {
        let a: Vec<String> = std::env::args().collect();
        let n = |i: usize| -> i64 { a[i].parse().expect("a whole number") };
        let (workload, seed, size, warmups, samples) = (a[1].clone(), n(2), n(3), n(4) as usize, n(5) as usize);
        let (make, work): (fn(T::Value, T::Value) -> T::Value, fn(T::Value) -> T::Value) = match workload.as_str() {
            "refunds" => (m_workloads::make_requests, m_workloads::decide_refunds),
            "invoices" => (m_workloads::make_invoices, m_workloads::total_invoices),
            "orders" => (m_workloads::make_orders, m_workloads::sum_orders),
            other => panic!("no workload called {}", other),
        };
        m_workloads::init();
        let t0 = Instant::now();
        let data = make(T::int_n(seed), T::int_n(size));
        let make_ns = t0.elapsed().as_nanos();
        let mut answer: Option<String> = None;
        for _ in 0..warmups { answer = Some(text_of(&work(black_box(data.clone())))); }
        let mut times = Vec::with_capacity(samples);
        for _ in 0..samples {
            let t0 = Instant::now();
            let got = black_box(work(black_box(data.clone())));
            times.push(t0.elapsed().as_nanos());
            // Every answer is kept and compared, so no batch can be skipped as unused.
            let got = text_of(&got);
            if let Some(prev) = &answer { if *prev != got { eprintln!("batches gave different answers: {} and {}", prev, got); std::process::exit(1); } }
            answer = Some(got);
        }
        let line = format!("{{\"result\": \"{}\", \"make_ns\": {}, \"samples_ns\": [{}]}}\n", answer.unwrap_or_default(), make_ns, times.iter().map(|t| t.to_string()).collect::<Vec<_>>().join(", "));
        let mut out = std::io::stdout();
        let _ = out.write_all(line.as_bytes());
        let _ = out.flush();
    });
}
