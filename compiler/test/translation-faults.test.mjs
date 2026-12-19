// Every program that once came out wrong without a word, in its own language and in Thunder (test/translation-check/faults.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import * as nodeModule from 'node:module';
import { FAULTS } from './translation-check/faults.mjs';
import { originals, thunder, differs } from './translation-check/run.mjs';

import { PY, TS } from './core-engines.mjs';

const runs = (...cmd) => !spawnSync(cmd[0], cmd.slice(1)).error;
const there = { python: !PY.error, typescript: !TS.error && typeof nodeModule.stripTypeScriptTypes === 'function', java: runs(process.env.THUNDER_JAVA_HOME ? join(process.env.THUNDER_JAVA_HOME, 'bin', 'javac') : 'javac', '-version'), csharp: runs('dotnet', '--version') };
/** The ones that still come out differently, and the assumption that has to be said for each. */
const SAID = [[/decimal text|accepts more|space/, /holds only digits/], [/byte wraps|abs of smallest/, /stay within Java's range/], [/missing text from a map/, /written as text/], [/past the end/, /inside the list|always there/], [/number-like keys/, /not whole numbers/], [/divide by zero/, /divided by zero/]];

for (const [language, programs] of Object.entries(FAULTS)) {
  test(`${language}: no program here gives another answer in Thunder without saying what it takes for granted`, { skip: there[language] ? false : `${language} cannot run here`, timeout: 300000 }, () => {
    const real = originals[language](programs.map(([, source]) => source));
    programs.forEach(([name, source], i) => {
      assert.ok(!real[i].invalid, `${name}: ${real[i].invalid}`);
      const t = thunder(source, language);
      if (t.refused) return;
      const said = SAID.find(([n]) => n.test(name))?.[1];
      if (differs(real[i], t)) assert.ok(said && t.assumes.some((a) => said.test(a)), `${name}: ${differs(real[i], t)}\n${t.core}`);
    });
  });
}
