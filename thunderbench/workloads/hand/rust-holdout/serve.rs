// The serve loop every handwritten Rust version shares (the same file in each crate): make the inputs, run the
// warm-up batches, say "ready", then run one batch for each "run" line on stdin and print its time and answer.
//   program --serve <workload> <seed> <size> <warmups>
use std::hint::black_box;
use std::io::{BufRead, Write};
use std::time::Instant;

pub fn serve<D>(make: impl FnOnce() -> D, work: fn(&D) -> Result<String, String>, warmups: usize) -> Result<(), String> {
    let t0 = Instant::now();
    let data = make();
    let make_ns = t0.elapsed().as_nanos();
    for _ in 0..warmups { black_box(work(black_box(&data))?); }
    let mut out = std::io::stdout();
    let say = |out: &mut std::io::Stdout, line: String| { let _ = out.write_all(line.as_bytes()); let _ = out.flush(); };
    say(&mut out, format!("{{\"ready\": true, \"make_ns\": {}}}\n", make_ns));
    let stdin = std::io::stdin();
    for line in stdin.lock().lines() {
        let line = line.map_err(|e| e.to_string())?;
        match line.trim() {
            "run" => {
                let t0 = Instant::now();
                let got = black_box(work(black_box(&data))?);
                let ns = t0.elapsed().as_nanos();
                say(&mut out, format!("{{\"ns\": {}, \"result\": \"{}\"}}\n", ns, got));
            }
            "end" => break,
            _ => {}
        }
    }
    Ok(())
}
