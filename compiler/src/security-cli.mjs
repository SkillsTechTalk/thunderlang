// thunder security: find the cryptography in your code and what to do about it (src/crypto-scan.mjs,
// src/crypto-report.mjs, docs/security.md). Offline, deterministic, no AI, nothing in the scanned code is run.
//   thunder security crypto [folder|file…] [--format text|json|sarif|cyclonedx] [--out file] [--fail-on high|…|never] [--policy file]
//   thunder security explain [rule]
import { readFileSync, writeFileSync, readdirSync, lstatSync, existsSync } from 'node:fs';
import { join, relative, resolve, isAbsolute } from 'node:path';
import { X509Certificate, randomUUID } from 'node:crypto';
import { scanCrypto, fileKind, fails, normalizePolicy, SEVERITIES } from './crypto-scan.mjs';
import { renderCrypto, cryptoSarif, cryptoCbom, explainRule, listRules } from './crypto-report.mjs';
import { bold, dim, red, yellow, green, useColor } from './term.mjs';
import { shellEffectsMain } from './shell-effects-cli.mjs';

const USAGE = `usage: thunder security crypto [folder|file…] [--format text|json|sarif|cyclonedx] [--out file] [--fail-on high|medium|low|info|never] [--policy file]
       thunder security explain [rule]
       thunder security shell <script|folder…> [--json] [--fail-on high|medium|low|never]   (its options: thunder security shell)
Finds the cryptography in your code and settings (Python, JavaScript/TypeScript, Java/Kotlin/Scala, C#, Go, Rust,
Ruby, PHP, C/C++, shell, YAML/JSON/TOML/nginx, keys and certificates): what is weak today, what a future quantum
computer could break, and what to move to. Offline and deterministic: no AI, nothing is run, no code is printed.
  --format text        plain words (the default)
  --format json        every finding, as thunder-crypto-v1
  --format sarif       SARIF 2.1.0, for GitHub code scanning and IDEs
  --format cyclonedx   a CycloneDX 1.6 cryptography bill of materials (CBOM)
  --out file           write the report to a file instead of the screen
  --fail-on high       exit 1 when a finding at this severity or above is not allowed (default high; never: always 0)
  --policy file        exceptions and settings (default: .thunder-security.json in the folder, when there is one)`;

const SKIP_DIRS = new Set(['node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', 'target', 'vendor', '.venv', 'venv', 'env', '__pycache__', '.next', '.nuxt', 'coverage', '.tox', '.mypy_cache', '.pytest_cache', 'bin', 'obj', '.gradle', '.idea', '.terraform', 'Pods', 'DerivedData', '.cache']);
const CI_DIRS = new Set(['.github', '.gitlab', '.circleci', '.devcontainer', '.buildkite', '.azure-pipelines', '.gitea', '.forgejo', '.woodpecker']);
const MAX_BYTES = 1024 * 1024;
const MAX_FILES = 50000;

/** Every file under the paths that Thunder reads, without following links. */
export function collectFiles(paths, cwd = process.cwd()) {
  const out = [];
  const skipped = { big: 0, many: false };
  const visit = (abs) => {
    if (out.length >= MAX_FILES) { skipped.many = true; return; }
    let st;
    try { st = lstatSync(abs); } catch { return; }
    if (st.isSymbolicLink()) return;
    if (st.isDirectory()) {
      let names;
      try { names = readdirSync(abs).sort(); } catch { return; }
      // Hidden folders are tools' own data (.openthunder, .turbo, .vercel, …), except where CI settings live.
      for (const n of names) if (!SKIP_DIRS.has(n) && (!n.startsWith('.') || CI_DIRS.has(n))) visit(join(abs, n));
      return;
    }
    if (!st.isFile()) return;
    const name = abs.split(/[\\/]/).pop();
    const maybe = fileKind(abs) || /\.(?:txt|env\.example|sample)$/i.test(name);
    if (!maybe) return;
    if (st.size > MAX_BYTES) { skipped.big++; return; }
    out.push(abs);
  };
  for (const p of paths) visit(isAbsolute(p) ? p : resolve(cwd, p));
  return { files: out, skipped };
}

/** What a PEM certificate says, without its body: key type and size, names, and dates. */
export function readCertificate(pem) {
  const x = new X509Certificate(pem);
  const key = x.publicKey;
  const d = key.asymmetricKeyDetails ?? {};
  const cn = (s) => (/(?:^|\n)CN=([^\n]+)/.exec(s ?? '') ?? [])[1] ?? null;
  const iso = (s) => { const t = new Date(s); return Number.isNaN(t.getTime()) ? null : t.toISOString(); };
  return {
    keyType: key.asymmetricKeyType ?? null,
    ...(d.modulusLength ? { keyBits: d.modulusLength } : {}),
    ...(d.namedCurve ? { curve: d.namedCurve } : {}),
    subjectName: cn(x.subject),
    issuerName: cn(x.issuer),
    notValidBefore: iso(x.validFrom),
    notValidAfter: iso(x.validTo),
  };
}

function version() {
  try { return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version; } catch { return '0.0.0'; }
}

export function securityMain(argv) {
  const [sub, ...rest] = argv;
  if (!sub || sub === '--help' || sub === '-h' || sub === 'help') { console.log(USAGE); return 0; }
  if (sub === 'explain') {
    if (!rest[0]) { console.log(`The rules thunder security crypto checks (thunder security explain <rule> for one):\n${listRules()}`); return 0; }
    const text = explainRule(rest[0]);
    if (!text) { console.error(`thunder security explain: there is no rule "${rest[0]}". The rules:\n${listRules()}`); return 2; }
    console.log(text);
    return 0;
  }
  // What a shell script changes, and what to check before running or changing it (src/shell-effects-cli.mjs).
  if (sub === 'shell') return shellEffectsMain(rest);
  if (sub !== 'crypto') {
    console.error(`thunder security: there is no "${sub}" yet. What there is: crypto, explain, shell.\n${USAGE}`);
    return 2;
  }
  const a = { paths: [], format: 'text', out: null, failOn: null, policy: null };
  for (let i = 0; i < rest.length; i++) {
    const x = rest[i];
    const value = (flag) => { const v = rest[++i]; if (v == null || v.startsWith('--')) throw new Error(`${flag} needs a value`); return v; };
    try {
      if (x === '--format') a.format = value('--format');
      else if (x === '--json') a.format = 'json';
      else if (x === '--sarif') a.format = 'sarif';
      else if (x === '--cbom') a.format = 'cyclonedx';
      else if (x === '--out' || x === '-o') a.out = value(x);
      else if (x === '--fail-on') a.failOn = value('--fail-on');
      else if (x === '--policy') a.policy = value('--policy');
      else if (x === '--help' || x === '-h') { console.log(USAGE); return 0; }
      else if (x.startsWith('-')) { console.error(`thunder security crypto: there is no option ${x}.\n${USAGE}`); return 2; }
      else a.paths.push(x);
    } catch (e) { console.error(`thunder security crypto: ${e.message}.`); return 2; }
  }
  if (!['text', 'json', 'sarif', 'cyclonedx'].includes(a.format)) { console.error(`thunder security crypto: --format is text, json, sarif, or cyclonedx (not "${a.format}").`); return 2; }
  if (a.failOn && ![...SEVERITIES, 'never'].includes(a.failOn)) { console.error(`thunder security crypto: --fail-on is one of ${[...SEVERITIES, 'never'].join(', ')} (not "${a.failOn}").`); return 2; }
  if (!a.paths.length) a.paths.push('.');
  for (const p of a.paths) if (!existsSync(p)) { console.error(`thunder security crypto: there is no ${p}.`); return 2; }

  const root = resolve(a.paths[0]);
  const rootDir = lstatSync(root).isDirectory() ? root : resolve(root, '..');
  const policyPath = a.policy ?? (existsSync(join(rootDir, '.thunder-security.json')) ? join(rootDir, '.thunder-security.json') : null);
  let policy = null;
  if (policyPath) {
    try { policy = normalizePolicy(JSON.parse(readFileSync(policyPath, 'utf8'))); }
    catch (e) { console.error(`thunder security crypto: the policy ${relative(process.cwd(), policyPath) || policyPath} is not usable: ${e.message}.`); return 2; }
  }

  const { files, skipped } = collectFiles(a.paths);
  const texts = [];
  for (const abs of files) {
    let text;
    try { text = readFileSync(abs, 'utf8'); } catch { continue; }
    if (text.includes('\u0000')) continue; // a binary file
    texts.push({ path: relative(rootDir, abs).split('\\').join('/') || abs.split(/[\\/]/).pop(), text });
  }
  const result = scanCrypto(texts, { policy: policy ?? undefined, readCertificate });
  if (skipped.big) result.limits.push(`${skipped.big} file${skipped.big === 1 ? ' was' : 's were'} larger than 1 MB and not read.`);
  if (skipped.many) result.limits.push(`Only the first ${MAX_FILES} files were read.`);
  const failOn = a.failOn ?? policy?.failOn ?? 'high';

  let body;
  const v = version();
  if (a.format === 'json') body = JSON.stringify({ ...result, tool: { name: 'ThunderLang', version: v }, failOn }, null, 2);
  else if (a.format === 'sarif') body = JSON.stringify(cryptoSarif(result, { version: v }), null, 2);
  else if (a.format === 'cyclonedx') body = JSON.stringify(cryptoCbom(result, { version: v, serial: `urn:uuid:${randomUUID()}`, subject: rootDir.split(/[\\/]/).pop() }), null, 2);
  else {
    const on = !a.out && useColor();
    const color = on ? { bold: (s) => bold(s, true), dim: (s) => dim(s, true), red: (s) => red(s, true), yellow: (s) => yellow(s, true), green: (s) => green(s, true) } : undefined;
    body = renderCrypto(result, { root: a.paths.join(' '), failOn, color });
  }
  if (a.out) {
    writeFileSync(a.out, `${body}\n`);
    const open = result.findings.filter((f) => !f.allowed).length;
    console.error(`thunder security crypto: wrote ${a.out} (${open} finding${open === 1 ? '' : 's'}${result.counts.allowed ? `, ${result.counts.allowed} allowed` : ''}).`);
  } else console.log(body);
  return fails(result, failOn) ? 1 : 0;
}
