// A translation that is exact only while something is assumed carries that condition in the printed Core itself:
// whoever saves the Core (stdout) and drops the summary (stderr) still sees it next to the function.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeToCore } from '../src/core/from-code.mjs';
import { compileCore } from '../src/core/index.mjs';

const said = (r, name) => new RegExp(`^To ${name}\\b[^\\n]*\\n {2}# assumes: ([^\\n]*)$`, 'm').exec(r.core)?.[1];

for (const [what, source, words] of [
  ['isalnum', 'def eligible(code):\n    return code.isalnum()\n', /digits are 0 to 9/],
  ['isdigit', 'def eligible(label):\n    return label.isdigit()\n', /digits are 0 to 9/],
  ['isdigit on a typed input, with other steps', 'def eligible(label: str) -> bool:\n    if len(label) < 2:\n        return False\n    return label.isdigit()\n', /digits are 0 to 9/],
]) test(`Python ${what}: the Core says what it assumes, under the function's first line`, () => {
  const r = codeToCore(source, 'python'), f = r.functions.find((x) => x.name === 'eligible');
  assert.deepEqual([f.exact, f.conditional], [true, true]);
  assert.match(said(r, 'eligible') ?? '', words, r.core);
  assert.ok(compileCore(r.core, { file: 'main.thunder' }).ok, r.core);
});

test('every conditional function says its condition in the Core; a plainly exact one says none', () => {
  const r = codeToCore('def a1(code):\n    return code.isalnum()\n\ndef fee(total: int) -> int:\n    return 0 if total >= 5000 else 499\n\nclass Shop:\n    def ok(self, label: str) -> bool:\n        return label.isdigit()\n', 'python');
  for (const f of r.functions.filter((x) => x.conditional)) assert.match(r.core, new RegExp(`To ${f.coreName}\\b[^\\n]*\\n(?: {2}Receive[^\\n]*\\n)?\\s+# assumes: `), `${f.name}\n${r.core}`);
  assert.equal(said(r, 'fee'), undefined);
});

for (const [what, source] of [
  ['startsWith with a position', 'function eligible(code: string) { return code.startsWith("A", 2); }\n'],
  ['endsWith with a length', 'function eligible(label: string) { return label.endsWith("X", 3); }\n'],
]) test(`TypeScript ${what}: the source's function is reported, the helper is not, and nothing conditional is left unsaid`, () => {
  const r = codeToCore(source, 'typescript');
  assert.deepEqual(r.functions.map((f) => f.name), ['eligible'], r.core);
  const f = r.functions[0];
  assert.equal(f.exact, true);
  if (f.conditional) assert.ok(said(r, 'eligible'), r.core);
});
