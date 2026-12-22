#!/bin/sh
# Measures examples/experiments/Decide.thunder three ways (docs/experiments.md). Needs Node 22.6+, clang, and rustc. It writes
# only to the folder you name:   sh run.sh <an empty folder>
set -e
here=$(cd "$(dirname "$0")" && pwd); thunder="$here/../../../compiler/src/cli.mjs"
[ -n "$1" ] || { echo "Use: sh run.sh <an empty folder>"; exit 2; }
mkdir -p "$1"; cd "$1"; cp "$here/../Decide.thunder" "$here/bench.rs" "$here/bench.mjs" .
node "$thunder" experiment wasm Decide.thunder --out w
node "$thunder" experiment native Decide.thunder --out n
node "$thunder" build Decide.thunder --target rust; node "$thunder" build Decide.thunder --target typescript
rustc -O --edition 2021 --crate-type rlib --crate-name thunder_runtime generated/rust/thunder_runtime.rs
rustc -C opt-level=3 --edition 2021 --extern thunder_runtime=libthunder_runtime.rlib -C link-arg=n/Decide.o -o bench bench.rs
./bench; node bench.mjs
