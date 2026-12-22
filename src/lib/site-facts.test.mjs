// Facts the site and the docs state that can go stale: each is held to the code it describes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { ECOSYSTEMS } from './ecosystems.mjs';
import { targetRefusals } from './core-targets.mjs';
import { CORE_TARGETS } from './convert.mjs';
import { compileCore } from '../../compiler/src/core/index.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (file) => readFileSync(join(ROOT, file), 'utf8');
const DOCS = readdirSync(join(ROOT, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`);
const PACKAGE = JSON.parse(read('compiler/package.json'));
const fact = (name) => { const m = new RegExp(`export const ${name} = "?([^";]+)"?;`).exec(read('src/lib/facts.ts')); assert.ok(m, `src/lib/facts.ts has no ${name}`); return m[1]; };

test('the libraries the home page says a program can use are the ones the compiler takes', () => {
  assert.deepEqual(ECOSYSTEMS.map((e) => e.target).sort(), [...CORE_TARGETS].sort(), 'one card per language Thunder compiles to');
  for (const e of ECOSYSTEMS) {
    const source = [e.example, e.call].filter(Boolean).join('\n') + '\n';
    const c = compileCore(source, { file: 'main.thunder' });
    assert.ok(c.ok, `${e.name}: ${c.diagnostics?.map((d) => d.message).join('; ')}`);
    assert.deepEqual(CORE_TARGETS.filter((t) => targetRefusals(c, t).length === 0), [e.target], e.name);
    assert.ok(e.call && e.output && e.needs && e.setup);
    if (["java", "go", "rust"].includes(e.target)) {
      const example = read(`examples/libraries/${e.target}/main.thunder`);
      assert.ok(example.startsWith(source));
      const checked = compileCore(example, { file: 'main.thunder' });
      assert.ok(checked.ok, JSON.stringify(checked.diagnostics));
      const answer = /^(yes|no|\d+)$/.test(e.output) ? e.output : JSON.stringify(e.output);
      assert.ok(example.includes(`Expect ${e.call.replace(/^Say /, '')} to be ${answer}`));
    }
  }
  const page = read('src/app/page.tsx');
  assert.doesNotMatch(page, /Source preview|Not available yet/i);
  assert.match(page, /thunder run main\.thunder --target \{e\.target\}/);
});

test('one Node.js version is required, and every page and doc says that one', () => {
  const minimum = fact('NODE_MINIMUM');
  assert.equal(PACKAGE.engines.node, `>=${minimum}`);
  assert.match(read('compiler/src/cli-home.mjs'), new RegExp(`Thunder needs Node\\.js ${minimum} or newer`));
  // Pages take the number from facts.ts; none writes its own.
  for (const file of ['src/app/install/page.tsx', 'src/app/convert/[pair]/page.tsx', 'src/components/JsonLd.tsx']) {
    assert.match(read(file), /NODE_MINIMUM/, file);
    assert.doesNotMatch(read(file), /Node\.js \d/, `${file} writes a Node.js version by hand`);
  }
  // Docs that say what the thunder command needs. (Other Node versions in the docs are about running generated
  // TypeScript, or what a GitHub runner has: those are different facts.)
  for (const file of ['docs/human-quickstart.md', 'docs/core.md']) {
    const said = [...read(file).matchAll(/(?:Use|need) Node\.js (\d+)/g)].map((m) => m[1]);
    assert.ok(said.length, `${file} no longer says which Node.js is needed`);
    assert.deepEqual([...new Set(said)], [minimum], file);
  }
});

test('the compiler is installed from npm by its package name, never from a file on the site', () => {
  const name = fact('NPM_PACKAGE');
  assert.equal(PACKAGE.name, name);
  for (const file of [...DOCS, 'README.md', 'src/app/install/page.tsx']) {
    const text = read(file);
    assert.doesNotMatch(text, /thunderlang\.dev\/downloads\/|\.tgz\b/, `${file} points at a packaged file instead of the npm package`);
    for (const m of text.matchAll(/npm (?:install|i) (?:-g |--global )?([\w@/.-]*thunderlang[\w/-]*)/g)) assert.equal(m[1], name, `${file}: ${m[0]}`);
  }
  assert.equal(fact('PUBLISHED_VERSION'), PACKAGE.version, 'the version the site names is the compiler in this repository');
});

test('links to this project on GitHub go to the public repository, and to files that exist', () => {
  const repo = /export const GITHUB_URL = "([^"]+)"/.exec(read('src/lib/navigation.ts'))?.[1];
  assert.ok(repo, 'src/lib/navigation.ts names the repository');
  for (const file of DOCS) {
    for (const m of read(file).matchAll(/https:\/\/github\.com\/SkillsTech[A-Za-z]*\/[A-Za-z0-9_.-]+[^\s)"'`<>\]]*/g)) {
      const url = m[0].replace(/[.,;:]+$/, '');
      if (/\/(openthunder|vscode-|homebrew-)/i.test(url)) continue; // other projects of ours
      assert.ok(url.startsWith(repo), `${file}: ${url} is not in ${repo}`);
      const path = /\/(?:tree|blob)\/main\/([^#?]+)/.exec(url)?.[1];
      if (path) assert.ok(existsSync(join(ROOT, path)), `${file}: ${url} points at ${path}, which is not in the repository`);
    }
  }
});

test('docs say what the current release does, not what a past release was about to do', () => {
  for (const file of DOCS) {
    const text = read(file);
    assert.doesNotMatch(text, /in the release after \d/, `${file} promises something for "the release after" a past version`);
    assert.doesNotMatch(text, /installed 0\.\d+\.\d+ (compiler|dependency)|local 0\.\d+\.\d+ compiler/, `${file} describes a 0.x installation as the present`);
  }
});

test('the company is written SkillsTech wherever a control or label names it', () => {
  for (const file of ['src/components/EcosystemMenu.tsx', 'src/components/Header.tsx', 'src/components/Footer.tsx', 'src/components/NavMenu.tsx'].filter((f) => existsSync(join(ROOT, f)))) {
    assert.doesNotMatch(read(file), /(aria-label|title)="[^"]*Skills Tech\b(?! Talk)/, file);
  }
});

test('prose in the docs and on the site uses American spelling', () => {
  // Code is left alone: a flag, an option, or a line a program prints is spelled the way the program spells it.
  const BRITISH = /\b(behaviours?|colours?|coloured|grey|fulfil|fulfils|fulfilment|practise[ds]?|practising|organis(?:e|ed|es|ing|ation)|recognis(?:e|ed|es|ing)|summaris(?:e|ed|es|ing)|centre|licence|favou?rite|favour|honour|catalogue|whilst|artefacts?)\b/i;
  const prose = (text) => text.replace(/^ *(```|~~~)[\s\S]*?^ *\1[^\n]*$/gm, '').replace(/^ {4}.*$/gm, '').replace(/`[^`\n]*`/g, '');
  const found = [];
  for (const file of DOCS) {
    prose(read(file)).split('\n').forEach((line) => { const m = line.match(BRITISH); if (m) found.push(`${file}: "${m[0]}" in "${line.trim().slice(0, 70)}"`); });
  }
  assert.deepEqual(found, []);
});
