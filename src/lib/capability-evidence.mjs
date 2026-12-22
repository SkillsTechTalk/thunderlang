// Which tests stand behind each claim in the capability manifest (src/lib/capabilities.ts).
//
// The status labels on the README, the docs and the site come from the manifest; this file ties each claim to the
// tests that prove it. A capability marked "available" or "experimental" must name at least one test file that
// exists and has tests in it; one that is "planned" or "coming" names none, since nothing built can be tested yet.
// docs-check enforces the rules (evidenceProblems), and `npm run capabilities:evidence` runs the tests and reports,
// per claim, what passed, failed, and was skipped (for example when a toolchain such as cargo is not installed).
//
// Paths are relative to the repository root. Not imported by the site, so it never reaches a page.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const T = (...names) => names.map((n) => `compiler/test/${n}.test.mjs`);

export const CAPABILITY_EVIDENCE = {
  cli: T('cli-help', 'cli-check-dir', 'cli-check-json', 'cli-init'),
  parser: T('grammar', 'intent-ir', 'intent-graph'),
  decisions: T('decision'),
  lifecycles: T('lifecycle'),
  tests: T('testing', 'cli-scenario'),
  scanner: T('scan'),
  comprehension: T('comprehension'),
  codegen: T('codegen', 'codegen-python', 'codegen-types'),
  targetExec: T('cli-target', 'cli-target-py', 'cli-target-native', 'cli-all-targets'),
  prove: T('cli-prove', 'cli-verify', 'proof-schema'),
  claims: T('claims', 'claims-transfer', 'prove-built', 'follow-defect'),
  atlasCli: T('atlas', 'intent-atlas'),
  editor: T('lsp'),
  mcp: T('mcp', 'mcp-read'),
  thunderVisual: T('visual', 'try'),
  thunderedRead: T('read', 'sweep-all-languages', 'faithfulness-fresh-python', 'faithfulness-fresh-go'),
  codeToIntent: T('lift-languages', 'cli-lift-out'),
  visualAtlas: T('review-atlas'),
  thunderedEdit: T('write', 'write-across', 'patch'),
  decisionTargets: T('cli-target-native', 'cli-target-more'),
  thunderCore: T('core-parser', 'core-check', 'core-python', 'core-run'),
  languageSpec: T('spec-2', 'core-meaning'),
  coreTypeScript: T('core-typescript', 'core-npm'),
  coreCsharp: T('core-csharp', 'core-dotnet'),
  coreRust: T('core-rust', 'core-native-libraries'),
  coreGo: T('core-go', 'core-native-libraries'),
  coreJava: T('core-java', 'core-native-libraries'),
  coreStore: T('core-store'),
  coreHttp: T('core-http'),
};

const TESTED = new Set(['available', 'experimental']);

/** Problems, as words, between the manifest's statuses (key -> status) and the evidence above. */
export function evidenceProblems(status, { root = process.cwd(), evidence = CAPABILITY_EVIDENCE, read = (p) => readFileSync(p, 'utf8'), exists = existsSync } = {}) {
  const problems = [];
  for (const [key, s] of status) {
    const files = evidence[key] ?? [];
    if (TESTED.has(s) && !files.length) problems.push(`${key} is "${s}" but names no tests in src/lib/capability-evidence.mjs`);
    if (!TESTED.has(s) && files.length) problems.push(`${key} is "${s}", so nothing is built to test, but it names tests`);
  }
  for (const [key, files] of Object.entries(evidence)) {
    if (!status.has(key)) { problems.push(`${key} has tests listed but is not in src/lib/capabilities.ts`); continue; }
    for (const f of files) {
      const full = join(root, f);
      if (!exists(full)) problems.push(`${key}: ${f} does not exist`);
      else if (!/\btest\(/.test(read(full))) problems.push(`${key}: ${f} has no tests in it`);
    }
  }
  return problems;
}
