import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';

test('an incomplete installation reports a missing engine worker without waiting forever', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tl-worker-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(new URL('../src/', import.meta.url), join(dir, 'src'), {
    recursive: true, filter: (file) => basename(file) !== 'engine-worker.mjs',
  });
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { serveWithEngine } from './src/core/engine.mjs';
    console.log(JSON.stringify(serveWithEngine({ entry: {} })));
  `], { cwd: dir, encoding: 'utf8', timeout: 8000 });
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  const message = JSON.parse(r.stdout);
  assert.equal(message.status, 70);
  assert.match(message.stderr, /engine-worker\.mjs/);
});
