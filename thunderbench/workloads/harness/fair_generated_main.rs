// The fair comparison's harness for the Rust Thunder generates (fair.mjs fills in the module name and the table of workloads): it
// takes the place of the generated main.rs and calls the generated functions directly, with the generated runtime
// (thunder_runtime.rs) as it is. Makes the inputs, runs the warm-up batches, says "ready", then runs one batch for
// each "run" line on stdin.
//   program --serve <workload> <seed> <size> <warmups>
// Prints one JSON line per batch: its time (ns) and its answer. A Thunder error is reported in Thunder words on
// stderr by the runtime, and the program exits 1.
#![allow(unused_imports)]
mod __MODULE__;

use std::hint::black_box;
use std::io::{BufRead, Write as _};
use std::time::Instant;
use thunder_runtime as T;

fn main() { T::start(run); }

fn text_of(v: &T::Value) -> String { match v { T::Value::Text(s) => s.to_string(), other => T::show_s(other) } }

fn run(_tests: bool) {
    T::run(|| {
        let a: Vec<String> = std::env::args().collect();
        let n = |i: usize| -> i64 { a[i].parse().expect("a whole number") };
        let (seed, size, warmups) = (n(3), n(4), n(5) as usize);
        let (make, work): (fn(T::Value, T::Value) -> T::Value, fn(T::Value) -> T::Value) = match a[2].as_str() {
__TABLE__
            other => panic!("no workload called {}", other),
        };
        __MODULE__::init();
        let t0 = Instant::now();
        let data = make(T::int_n(seed), T::int_n(size));
        let make_ns = t0.elapsed().as_nanos();
        for _ in 0..warmups { black_box(work(black_box(data.clone()))); }
        let mut out = std::io::stdout();
        let _ = out.write_all(format!("{{\"ready\": true, \"make_ns\": {}}}\n", make_ns).as_bytes());
        let _ = out.flush();
        for line in std::io::stdin().lock().lines() {
            let line = line.unwrap_or_default();
            match line.trim() {
                "run" => {
                    let t0 = Instant::now();
                    let got = black_box(work(black_box(data.clone())));
                    let ns = t0.elapsed().as_nanos();
                    let _ = out.write_all(format!("{{\"ns\": {}, \"result\": \"{}\"}}\n", ns, text_of(&got)).as_bytes());
                    let _ = out.flush();
                }
                "end" => break,
                _ => {}
            }
        }
    });
}
