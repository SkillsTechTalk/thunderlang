// The shared colorer (site, OpenThunder, the editor) colors the 2.7.0 one-line forms as statements.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenizeLine } from '../src/thunder-tokens.mjs';

const colors = (line) => tokenizeLine(line).filter((t) => t.text.trim()).map((t) => `${t.text}:${(t.cls ?? '').replace('tok-', '')}`).join(' ');

test('Swap opens a statement', () => {
  assert.equal(colors('Swap a with b'), 'Swap:key a:name with:key-soft b:name');
  assert.equal(colors('Swap xs at 1 with xs at 2'), 'Swap:key xs:name at:key-soft 1:num with:key-soft xs:name at:key-soft 2:num');
});

test('Skip to the next one and Leave the loop are one statement phrase, and their when is a Thunder word', () => {
  assert.equal(colors('  Skip to the next one when x is 2'), 'Skip:key to:key the:key next:key one:key when:key-soft x:name is:logic 2:num');
  assert.equal(colors('  Leave the loop when x is 4'), 'Leave:key the:key loop:key when:key-soft x:name is:logic 4:num');
});

test('a one-line When after Give or Stop is a Thunder word, not a name', () => {
  assert.match(colors('  Give "A" when score is at least 90'), /when:key-soft score:name/);
  assert.match(colors('  Stop with "no" when amount is more than balance'), /when:key-soft amount:name/);
});

test('a name that only contains a phrase word stays a name', () => {
  assert.equal(colors('Set next one to 3'), 'Set:key next:name one:name to:key-soft 3:num');
});
