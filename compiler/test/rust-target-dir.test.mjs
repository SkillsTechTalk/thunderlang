// Rust builds where its linker can write: a folder named "100% #1" builds under the system's temporary folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rustTargetDir } from '../src/core/rust-run.mjs';

test('a plain folder builds next to the code; one with % or # builds in its own temporary folder', () => {
  assert.equal(rustTargetDir('/work/my app/out'), join('/work/my app/out', 'target'));
  const odd = rustTargetDir('/work/100% #1/out');
  assert.ok(odd.startsWith(join(tmpdir(), 'thunder-rust-')), odd);
  assert.equal(rustTargetDir('/work/100% #1/out'), odd, 'the same project reuses its build');
  assert.notEqual(rustTargetDir('/work/100% #2/out'), odd);
});
