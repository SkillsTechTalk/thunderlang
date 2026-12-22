// Learn Thunder (docs/learn*.md): every example prints what its chapter says it prints.
// An example is a ```thunder block followed by an ```output block, with at most one line of words between them;
// ```thunder test runs with `thunder test`. An output block starts with the command that runs it, as a terminal shows
// it: `$ thunder run main.thunder` (or `$ thunder test main.thunder`). A ```python read block is followed by the ```thunder block that
// `thunder read --as-core` prints for it. An output block with no program before it fails the test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeToCore } from '../src/core/from-code.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '../src/cli.mjs');
const DOCS = join(HERE, '../../docs');
const CHAPTERS = readdirSync(DOCS).filter((f) => /^learn-\d\d-.*\.md$/.test(f)).sort();

function examples(md) {
  const blocks = [...md.matchAll(/^```(\w+)([^\n]*)\n([\s\S]*?)^```\s*$/gm)].map((m) => ({
    lang: m[1], info: m[2].trim(), text: m[3], at: m.index, end: m.index + m[0].length,
  }));
  const lineOf = (at) => md.slice(0, at).split('\n').length + 1;
  const near = (a, b) => !md.slice(a.end, b.at).trim().includes('\n');
  const out = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.lang === 'python' && b.info === 'read') {
      const t = blocks[i + 1];
      if (t?.lang === 'thunder' && near(b, t)) { out.push({ python: b.text, want: t.text, line: lineOf(b.at) }); i++; }
      else out.push({ orphan: true, line: lineOf(b.at) });
      continue;
    }
    if (b.lang !== 'output') continue;
    const a = blocks[i - 1];
    if (a?.lang === 'thunder' && near(a, b)) out.push({ program: a.text, command: a.info === 'test' ? 'test' : 'run', want: b.text, line: lineOf(a.at) });
    else out.push({ orphan: true, line: lineOf(b.at) });
  }
  return out;
}

function run(program, command) {
  const dir = mkdtempSync(join(tmpdir(), 'learn-thunder-'));
  try {
    writeFileSync(join(dir, 'main.thunder'), program);
    const r = spawnSync(process.execPath, [CLI, command, 'main.thunder', '--engine', 'thunder'], { cwd: dir, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
    return (r.stdout + r.stderr).replace(/\n*thunder (?:run|test): \d+ problems?; nothing was run\.\n?$/, '\n');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('the tutorial has its fourteen chapters and a front page that lists them', () => {
  assert.equal(CHAPTERS.length, 14);
  const front = readFileSync(join(DOCS, 'learn.md'), 'utf8');
  for (const f of CHAPTERS) assert.ok(front.includes(`](${f})`), `learn.md links to ${f}`);
});

for (const f of CHAPTERS) {
  const md = readFileSync(join(DOCS, f), 'utf8');
  test(`${f}: every example prints what the chapter says`, { timeout: 300000 }, () => {
    const all = examples(md);
    assert.ok(all.length >= 3, `${f} has at least 3 examples`);
    for (const ex of all) {
      assert.ok(!ex.orphan, `${f}:${ex.line}: an output block needs the thunder block just before it`);
      if (ex.python !== undefined) { assert.equal(codeToCore(ex.python, 'python').core.trimEnd(), ex.want.trimEnd(), `${f}:${ex.line}`); continue; }
      const [first, ...printed] = ex.want.split('\n');
      assert.equal(first, `$ thunder ${ex.command} main.thunder`, `${f}:${ex.line}: the output starts with the command that runs it`);
      assert.equal(run(ex.program, ex.command).trimEnd(), printed.join('\n').trimEnd(), `${f}:${ex.line}`);
    }
  });
  test(`${f}: says what it needs, has the parts every chapter has, and its links lead somewhere`, () => {
    assert.match(md, /^\*\*What you will learn:\*\*/m);
    assert.match(md, /^\*\*You need:\*\*/m);
    const last = f === CHAPTERS[CHAPTERS.length - 1];
    const parts = last ? ['## Mastery checklist'] : ['## Predict first', '## A common mistake', '## Exercise', '**Next:** ['];
    for (const part of parts) assert.ok(md.includes(part), `${f} has ${part}`);
    for (const [, link] of md.matchAll(/\]\(([\w.-]+\.md)(?:#[\w-]+)?\)/g)) assert.ok(existsSync(join(DOCS, link)), `${f} links to ${link}`);
  });
}
