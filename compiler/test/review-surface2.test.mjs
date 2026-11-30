// Fixes from the second review of the surfaces (S2-…): file kinds, the CLI, names, examples, templates, types, and colors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { fileKind } from '../src/core/kind.mjs';
import { compileCore } from '../src/core/index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'src', 'cli.mjs');
const thunder = (args, cwd, env = {}) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '', ...env } });
const inDir = (files, fn) => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-s2-'));
  try {
    for (const [p, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), text); }
    return fn(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
};

const MISSION = `
goal
  Pay once.

decision Example
  inputs
    age
  rule adult
    when age >= 18
    return Allowed
  default
    return Blocked

test Example
  case adult
    given age 20
    expect Allowed
`;

test('S2-01: every mission 1.x read is still a mission, and its tests run', () => {
  const firsts = ['﻿mission X', 'mission X # note', 'mission X:', 'mission Café', 'mission Two Words', '  mission X', 'use product # x\nmission X', 'title Pay once\nmission X', 'for admins and owners\nmission X', 'guarantee payment is charged once\n  verify a test\n\nmission X', 'note reviewer: careful\nmission X'];
  for (const f of firsts) assert.equal(fileKind(`${f}\n${MISSION}`).kind, 'mission', JSON.stringify(f));
  inDir({ 'bom.thunder': `﻿mission X\n${MISSION}`, 'cafe.thunder': `mission Café\n${MISSION}` }, (dir) => {
    for (const f of ['bom.thunder', 'cafe.thunder']) { const r = thunder(['test', f], dir); assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /1\/1 passed/); }
  });
});

test('S2-01: every valid program is still a program', () => {
  const programs = [
    'use csv as csv\n\nsay 1\n', 'use csv # the spreadsheet library\n\nsay 1\n', 'Use csv\nsay 1\n', 'for each n in [1, 2]:\n  say n\n', 'test "adds":\n  Expect 1 + 1 to be 2\n',
    'note visit with 3 # log it\n\nTo note visit:\n  Receive n\n  say n\n', 'release it now\nsay 2\n\nTo release it now:\n  say 1\n', 'data entry here\ngoal\n\nTo data entry here:\n  say 1\n\nTo goal:\n  say 2\n',
    'title page with "x"\nrelease\n\nTo title page:\n  Receive t\n  say t\n\nTo release:\n  say 2\n',
  ];
  for (const p of programs) { const c = compileCore(p, { file: 'a.thunder' }); assert.ok(c.ok, p + JSON.stringify(c.diagnostics)); assert.equal(fileKind(p).kind, 'program', p); }
});
