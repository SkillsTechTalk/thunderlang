# Experiments: WebAssembly and machine code

Thunder usually writes Python, TypeScript, C#, Java, Go, or Rust. Each brings a runtime along: numbers with no largest one,
decimals, lists, files. A small decision needs none of that. This experiment writes such a decision directly as the
instructions a browser or a processor runs.

```
                            ┌──▶ Python, TypeScript, C#, Java, Go, Rust     all of Thunder
  your .thunder file ───────┤
                            └──▶ WebAssembly, machine code                  small decisions only (this page)
```

**It is an experiment.** The command, the files, and their layout can change or go away in any version. The six languages are
how to ship a program.

## Try it

`examples/experiments/Decide.thunder` has three functions. One of them:

```thunder
To refund with amount as money and days as whole number:
  Give "approve" when amount is between $0 and $100 and days is between 0 and 30
  Give "review"
```

```
thunder experiment wasm Decide.thunder                       compare it with Thunder's reference, write nothing
thunder experiment wasm Decide.thunder --out web             write Decide.wasm, Decide.json, and thunder-run.mjs
thunder experiment native Decide.thunder --out native        write Decide.o, Decide.ll, thunder_small.h, and Decide.json
```

In a browser or in Node:

```js
import { runWasm } from './thunder-run.mjs';
const bytes = await (await fetch('Decide.wasm')).arrayBuffer(), about = await (await fetch('Decide.json')).json();
const { call } = await runWasm(bytes, about);
call('refund', [{ money: '99.50' }, 12n]);   // { gives: 'approve', says: 'approve', kind: 'text' }
```

Machine code needs `clang`, which comes with Xcode's command line tools and with LLVM. Thunder uses the one you have and
downloads nothing.

## What fits

| Fits | Does not fit yet |
| --- | --- |
| Whole numbers, up to 64 bits | Decimal numbers, and dividing with `/` |
| Money in whole cents | A part of a cent, such as $0.005 |
| yes/no | `nothing`, and values that may be nothing |
| Fixed texts: `"approve"`, and comparing them | Text put together while running, or put in order |
| If, When, loops that count, Repeat while, calls | Lists, maps, records, and functions that call themselves |
| `Stop with`, and Never rules on inputs | `Say`, files, services, dates |

A function that does not fit is left out, with the line and the reason. It is never made to fit by changing what it means.

## What happens at the edges

- **A number too big for 64 bits stops the function.** Thunder's own whole numbers have no largest one, so this is a limit of
  the experiment. It says "too big" and the line. It never gives a wrong number.
- **Stopping**: dividing by zero, `Stop with`, and a broken rule give the same code, words, and line as Thunder does.
- **Loops** stop after a number of rounds you can set (`rounds`), so a loop that never ends can't freeze a page.
- **The module can't reach anything.** The WebAssembly imports nothing and has no memory. It only takes values and gives one back.
- **No memory is asked for**, so there is nothing to free, in either form.

How values are held: whole numbers and money are 64-bit signed numbers (money in cents), yes/no is 1 or 0, and a text is its
number in the list `texts` in the .json file. `thunder_small.h` has the functions for C, C++, Rust, or Swift. A function gives
0 and fills in the answer, or gives 1 and says where it stopped.

The machine code carries its Thunder lines, so a debugger can set a breakpoint on `Decide.thunder:2`.

## How it is checked

`--check` (also what runs when you write nothing) gives the same inputs to Thunder's reference evaluator ([ir](./ir.md)) and
to the module, and compares the answer, or the code, words, and line where it stopped. The inputs include the limits in your
function and the largest and smallest 64-bit numbers. This is **testing, not a proof**.

While building this we also compared random programs: 1,500 as WebAssembly (about 153,000 runs) and 250 as machine code
(30,000 runs). There was no difference left. One came up on the way: Thunder's *reference* named the wrong line when a called
function stopped. It is fixed.

## What it costs

Measured on 19 December 2026: Apple M5 Pro, macOS 26.7.3, Node 22.23.1, Rust 1.96.1 (`opt-level=3`), Apple clang 21 (`-O2`).
Each time is the middle of 400 rounds of 2,048 calls (256 for the slowest one); we ran it twice and show the second. To
repeat it: `sh examples/experiments/measure/run.sh <an empty folder>`.

| One call | `refund` | `compound` (a loop, up to 59 rounds) | Memory requests |
| --- | --- | --- | --- |
| Rust written by hand, 64-bit, checked | 0.5 ns | 83 ns | 0 |
| Thunder machine code | 0.9 ns | 94 ns | 0 |
| Thunder WebAssembly, from JavaScript | 4 ns | 189 ns | not measured |
| Rust that Thunder writes | 865 ns | 8,675 ns | 43 and 469 |

| | Size | Making it |
| --- | --- | --- |
| WebAssembly, three functions | 749 bytes, and 3.6 KB for `thunder-run.mjs` | 51 ms, with starting Node (23 ms) |
| Machine code, three functions | 276 bytes of code and tables | 76 ms, of which clang 22 ms |
| Rust that Thunder writes | 545 KB program | 63 ms, then rustc: 1.8 s the first time, 83 ms after that |

Loading the WebAssembly and making the first call took 241 µs the first time, and 43 µs in the middle of 200 times.

Read these with care:

- **They are two tiny functions on one computer.** They say nothing about a whole program.
- **The Rust that Thunder writes does more.** Its numbers have no largest one and its decimals are exact. That is most of the difference.
- `thunder-run.mjs` checks and turns every value into Thunder's, which takes about 150 ns a call. Calling the module directly skips that.

## Why LLVM

The other choice was Cranelift. LLVM's text form can be written without a library, and `clang` was already on the computer, so
the whole step is one file (`core/to-llvm.mjs`). Cranelift would be a Rust program of its own with packages to download. We did
not build it, so we have no numbers for it.

## Not done

- It was built and run only on an Apple computer (arm64). Linux, Windows, and Intel were not tried.
- The breakpoint was placed by a debugger on the right line. Stepping through was not tried.
- It ran in Chrome and Node. Firefox and Safari were not tried.
