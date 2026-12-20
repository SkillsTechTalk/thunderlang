// The number of languages Thunder reads is counted once, from the compiler, and every page says that number.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { READ_LANGUAGES, INFRA_LANGUAGES, readCode } from '../../compiler/src/read.mjs';
import { THUNDER_VISUAL } from '../../compiler/src/visual.mjs';
import { READ_PROGRAMMING_NAMES, READ_INFRA_NAMES, READ_COUNT, READ_COUNT_WORD, readLanguageList } from './read-languages.mjs';

const SRC = fileURLToPath(new URL('..', import.meta.url));
const text = (file) => readFileSync(join(SRC, file), 'utf8');
const sorted = (xs) => [...xs].sort();

test('the list is the compiler\'s list, each language available and named as the compiler names it', () => {
  const programming = READ_LANGUAGES.filter((l) => !INFRA_LANGUAGES.includes(l));
  assert.deepEqual(sorted(READ_PROGRAMMING_NAMES.map(([k]) => k)), sorted(programming));
  assert.deepEqual(sorted(READ_INFRA_NAMES.map(([k]) => k)), sorted(INFRA_LANGUAGES));
  for (const [key, name] of [...READ_PROGRAMMING_NAMES, ...READ_INFRA_NAMES]) {
    assert.equal(THUNDER_VISUAL.languages[key]?.status, 'available', key);
    assert.equal(THUNDER_VISUAL.languages[key]?.name, name, key);
  }
  assert.equal(READ_COUNT, programming.length);
});

test('every language in the list really is read: the reader takes it by name', () => {
  for (const [key] of READ_PROGRAMMING_NAMES) assert.doesNotThrow(() => readCode('x = 1\n', { language: key }), key);
});

test('the number as a word is the number', () => {
  const words = { 17: 'seventeen', 18: 'eighteen', 19: 'nineteen', 20: 'twenty' };
  if (words[READ_COUNT]) assert.equal(READ_COUNT_WORD, words[READ_COUNT]);
  assert.equal(readLanguageList().split(', ').length, READ_COUNT);
  assert.match(readLanguageList('or'), /, or PowerShell$/);
});

// No page keeps its own count or its own list: a number of languages written by hand can go stale.
test('no page writes the number of languages Thunder reads by hand', () => {
  const found = [];
  const own = /\b(\d+|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty) (programming )?languages\b/gi;
  // Other counts that are not this one, each with where it comes from.
  const other = [/14 languages/, /fourteen languages/, /\b(six|6|five|5|four|4|nine|9) languages\b/i];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) { if (name !== 'gallery') walk(p); continue; }
      if (!/\.(tsx|ts|mjs)$/.test(name) || /\.test\.mjs$/.test(name) || /read-languages\.mjs$/.test(name)) continue;
      readFileSync(p, 'utf8').split('\n').forEach((line, i) => { for (const m of line.matchAll(own)) if (!other.some((re) => re.test(m[0]))) found.push(`${p.slice(SRC.length)}:${i + 1}: ${m[0]}`); });
    }
  };
  walk(SRC); assert.deepEqual(found, []);
});

test('the pages that name the languages take the names from the one list', () => {
  for (const file of ['app/read/page.tsx', 'app/read/ReadClient.tsx', 'app/page.tsx', 'components/paste/PasteReader.tsx', 'app/r/[...slug]/GitHubReading.tsx', 'app/read/parts.tsx']) {
    assert.match(text(file), /read-languages\.mjs/, `${file} keeps its own list`);
  }
  // The lists that used to be written out: a page that names Kotlin by hand has its own list again.
  for (const file of ['app/read/page.tsx', 'app/page.tsx', 'components/paste/PasteReader.tsx', 'app/r/[...slug]/GitHubReading.tsx']) {
    assert.doesNotMatch(text(file).replace(/description: "[^"]*"/, ''), /Kotlin/, `${file} writes the list out by hand`);
  }
});
