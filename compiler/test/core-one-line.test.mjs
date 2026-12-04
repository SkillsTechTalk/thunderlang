// The short forms of Thunder Core (experimental): `To grade with score:`, `Give "A" when …`, `… otherwise`, × and ÷.
// Each means exactly what the block it stands for means, on the engine and on every target that is installed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileCore } from '../src/core/index.mjs';
import { runWithEngine } from '../src/core/engine.mjs';
import { PY, TS, GO, runPython, runCompiledTypeScript, runCompiledGo } from './core-engines.mjs';

const compiled = (src) => {
  const r = compileCore(src, { file: 'main.thunder' });
  assert.deepEqual(r.diagnostics, [], JSON.stringify(r.diagnostics));
  return [{ ...r, module: 'main' }];
};
const out = (r) => String(r.stdout ?? r.out ?? '').trim();
const TARGETS = {
  engine: (r) => out(runWithEngine({ entry: r[0] })),
  ...(PY.error ? {} : { python: (r) => out(runPython(r)) }),
  ...(TS.error ? {} : { typescript: (r) => out(runCompiledTypeScript(r)) }),
  ...(GO.error ? {} : { go: (r) => out(runCompiledGo(r)) }),
};
const everywhere = (src, expected) => {
  const r = compiled(src);
  for (const [name, run] of Object.entries(TARGETS)) assert.equal(run(r), expected, name);
};

const SHORT = `To grade with score:
  Give "A" when score is at least 90
  Give "B" when score is at least 80
  Give "F" otherwise

To withdraw with balance and amount:
  Stop with "amount must be positive" when amount is at most 0
  Stop with "insufficient funds" when amount is more than balance
  Give balance - amount

To ship with weight and express:
  Set cost to 5 + weight × 2
  Set cost to cost × 2 when express
  Give cost

say grade with 95
say grade with 85
say grade with 10
say withdraw with 100 and 30
say ship with 2 and no
say ship with 2 and yes
say 9 ÷ 3
`;

const LONG = `To grade:
  Receive score
  When score is at least 90:
    Give "A"
  Otherwise when score is at least 80:
    Give "B"
  Otherwise:
    Give "F"

To withdraw:
  Receive balance and amount
  When amount is at most 0:
    Stop with "amount must be positive"
  When amount is more than balance:
    Stop with "insufficient funds"
  Give balance - amount

To ship:
  Receive weight and express
  Set cost to 5 + weight * 2
  When express:
    Set cost to cost * 2
  Give cost

say grade with 95
say grade with 85
say grade with 10
say withdraw with 100 and 30
say ship with 2 and no
say ship with 2 and yes
say 9 / 3
`;

test('one-line forms run the same as the blocks they stand for, on every target', () => {
  const expected = 'A\nB\nF\n70\n9\n18\n3';
  everywhere(LONG, expected);
  everywhere(SHORT, expected);
});

test('a one-line Stop stops with its message, and the tests in the short form pass', () => {
  const r = compiled(`To withdraw with balance and amount:
  Stop with "insufficient funds" when amount is more than balance
  Give balance - amount

say withdraw with 100 and 300
`);
  const e = runWithEngine({ entry: r[0] });
  assert.notEqual(e.status, 0);
  assert.match(e.stderr, /insufficient funds/);
});

test('inputs on the To line and a Receive line together are refused', () => {
  const r = compileCore('To f with a:\n  Receive b\n  Give a\n', { file: 'main.thunder' });
  assert.ok(r.diagnostics.some((d) => d.code === 'TC111'), JSON.stringify(r.diagnostics));
});

test('a line that already reads as written keeps its meaning: "when" inside text is text', () => {
  everywhere('To note with x:\n  Give "say when ready"\n\nsay note with 1\n', 'say when ready');
});
