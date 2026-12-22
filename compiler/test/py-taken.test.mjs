// A name in your program never replaces a name the generated Python's runtime uses (a function called num used to
// replace the runtime's num, so `n + 0` called it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PY_TAKEN } from '../src/core/check.mjs';
import { PYTHON_RUNTIME } from '../src/core/runtime-python.mjs';
import { compileCore } from '../src/core/index.mjs';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const hasPython = spawnSync('python3', ['--version']).status === 0;

test('every function, class, and value the Python runtime defines is a name your program cannot take', () => {
  const defined = [...PYTHON_RUNTIME.matchAll(/^(?:def|class)\s+(\w+)|^(\w+)\s*=/gm)].map((m) => m[1] ?? m[2]).filter((n) => !n.startsWith('_'));
  assert.deepEqual([...new Set(defined)].filter((n) => !PY_TAKEN.has(n)), []);
});

test('functions called num, remainder, or absolute keep their meaning and leave the arithmetic alone, in generated Python', { skip: hasPython ? false : 'python3 is not installed' }, () => {
  const src = 'To f with n:\n  Give 0 - n + n * 2\n\nTo num with s:\n  Give 5\n\nTo remainder with s:\n  Give 6\n\nTo absolute with s:\n  Give 7\n\nsay f with 3\nsay num with 1\nsay remainder with 1\nsay absolute with 1\n';
  assert.ok(compileCore(src, { file: 'main.thunder' }).ok);
  const dir = mkdtempSync(join(tmpdir(), 'thunder-pytaken-'));
  writeFileSync(join(dir, 'main.thunder'), src);
  const r = spawnSync(process.execPath, [cli, 'run', 'main.thunder', '--target', 'python'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.stdout.trim(), '3\n5\n6\n7', r.stderr);
});
