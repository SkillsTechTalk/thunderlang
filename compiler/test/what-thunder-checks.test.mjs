// docs/what-thunder-checks.md says how far each check goes. Every row names the test that shows it, and that test exists;
// a row without one must say Absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
test('every check on the page names a real test, or says it is absent', () => {
  const page = readFileSync(join(HERE, '../../docs/what-thunder-checks.md'), 'utf8'), table = page.split('## One command')[0];
  const tests = readdirSync(HERE).filter((f) => f.endsWith('.test.mjs')).map((f) => readFileSync(join(HERE, f), 'utf8')).join('\n').replaceAll("\\'", "'");
  const rows = table.split('\n').filter((l) => /^\| (?!What can|---)/.test(l)).map((l) => l.split(' | ').map((c) => c.replace(/^\| |\s*\|$/g, '').trim()));
  assert.ok(rows.length >= 14);
  for (const [what, , how, shown] of rows) {
    assert.match(how, /^(Complete|Partial|Absent)/, what);
    const name = /^`(.+)`$/.exec(shown ?? '')?.[1];
    if (how.startsWith('Absent')) assert.equal(name, undefined, what); else assert.ok(name && tests.includes(`test('${name}'`), `${what}: no test called "${name}"`);
  }
});
