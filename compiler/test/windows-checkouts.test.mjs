// What a Windows computer does differently: a checkout with CRLF line ends, and folder names MSBuild reads specially.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, readdirSync, readFileSync, writeFileSync, mkdtempSync, statSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '../src');

test('the TypeScript and React runtimes build from a checkout with CRLF line ends', async () => {
  const d = mkdtempSync(join(tmpdir(), 'thunder-crlf-'));
  try {
    cpSync(SRC, join(d, 'src'), { recursive: true });
    const walk = (p) => { for (const f of readdirSync(p)) { const q = join(p, f); if (statSync(q).isDirectory()) walk(q); else if (f.endsWith('.mjs')) writeFileSync(q, readFileSync(q, 'utf8').replace(/\r?\n/g, '\r\n')); } };
    walk(join(d, 'src'));
    const { TS_RUNTIME } = await import(pathToFileURL(join(d, 'src/core/runtime-typescript.mjs')).href);
    writeFileSync(join(d, 'ts-runtime.mjs'), TS_RUNTIME);
    await import(pathToFileURL(join(d, 'ts-runtime.mjs')).href); // "Duplicate export of 'RecordVal'" before the fix
    const react = await import(pathToFileURL(join(d, 'src/core/runtime-react.mjs')).href);
    for (const [k, v] of Object.entries(react)) if (typeof v === 'string') assert.doesNotMatch(v, /^export \{ RecordVal \};\r?$/m, k);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('the C# project makes no app host (MSBuild cannot copy one into a folder with a quote in its name)', async () => {
  const src = readFileSync(join(SRC, 'core/csharp-run.mjs'), 'utf8');
  assert.match(src, /<UseAppHost>false<\/UseAppHost>/);
  assert.match(src, /<DebugType>embedded<\/DebugType>/);
});
