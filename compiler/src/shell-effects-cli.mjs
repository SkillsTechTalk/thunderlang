// thunder security shell: what a Bash or POSIX shell script changes, and what to check before you run or change it
// (src/shell-effects.mjs, docs/shell-effects.md). Offline, deterministic, no AI. The scripts are read as text and
// never run.
//   thunder security shell <script|folder…> [--json] [--out file] [--fail-on high|medium|low|never]
//   thunder security shell --rules
import { readFileSync, writeFileSync, readdirSync, lstatSync, existsSync } from 'node:fs';
import { join, relative, resolve, isAbsolute, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shellEffects, renderShellEffects, RULES, SEVERITIES, SHELL_EFFECTS_SCHEMA } from './shell-effects.mjs';
import { shellShebang } from './shell.mjs';
import { bold, dim, red, yellow, green, useColor } from './term.mjs';

export const SHELL_USAGE = `usage: thunder security shell <script|folder…> [--json] [--out file] [--fail-on high|medium|low|never]
       thunder security shell --rules
Reads Bash and POSIX shell scripts and says, for each one:
  what it changes      files it deletes or writes, the network, other machines and services, software it installs,
                       programs it starts or stops, administrator rights, and how it ends
  what to check first  lines that can do something their reader did not mean, like rm -rf "$DIR/" when DIR is empty
  what is not understood   commands Thunder cannot say anything exact about; they are listed, never guessed
Offline and deterministic: no AI. The scripts are read as text and never run.
  --json               every finding, as ${SHELL_EFFECTS_SCHEMA}
  --out file           write the report to a file instead of the screen
  --fail-on high       exit 1 when there is something to check at this level or above (default high; never: always 0)
  --rules              the surprises Thunder looks for`;

const SKIP_DIRS = new Set(['node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', 'target', 'vendor', '.venv', 'venv', '__pycache__', '.next', 'coverage', '.terraform', '.cache']);
const MAX_BYTES = 1024 * 1024;
const MAX_FILES = 5000;
const SHELL_FILE = /\.(sh|bash|zsh|ksh)$/i;

function head(abs) { try { return readFileSync(abs, 'utf8').slice(0, 200); } catch { return ''; } }

/** The shell scripts under the paths: a named file as it is, a folder's *.sh files and files that start with a shell #! line. */
export function collectShellFiles(paths, cwd = process.cwd()) {
  const files = [];
  const missing = [];
  let big = 0;
  const visit = (abs, named) => {
    if (files.length >= MAX_FILES) return;
    let st;
    try { st = lstatSync(abs); } catch { if (named) missing.push(abs); return; }
    if (st.isSymbolicLink() && !named) return;
    if (st.isDirectory()) {
      let names;
      try { names = readdirSync(abs).sort(); } catch { return; }
      for (const n of names) if (!SKIP_DIRS.has(n)) visit(join(abs, n), false);
      return;
    }
    if (!st.isFile() && !named) return;
    if (st.size > MAX_BYTES) { big++; return; }
    const name = abs.split(/[\\/]/).pop();
    if (named || SHELL_FILE.test(name) || (!/\.[^.]+$/.test(name) && shellShebang(head(abs)))) files.push(abs);
  };
  for (const p of paths) visit(isAbsolute(p) ? p : resolve(cwd, p), true);
  return { files, missing, big };
}

function version() {
  try { return JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')).version; } catch { return '0.0.0'; }
}

export function shellEffectsMain(argv) {
  if (!argv.length || argv[0] === '--help' || argv[0] === '-h') { console.log(SHELL_USAGE); return argv.length ? 0 : 2; }
  if (argv.includes('--rules')) {
    console.log(`The surprises thunder security shell looks for:\n${RULES.map(([id, says]) => `  ${id}\n      ${says}`).join('\n')}`);
    return 0;
  }
  const a = { paths: [], json: false, out: null, failOn: 'high' };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === '--json') a.json = true;
    else if (x === '--out' || x === '-o' || x === '--fail-on') {
      const v = argv[++i];
      if (v == null || v.startsWith('--')) { console.error(`thunder security shell: ${x} needs a value.\n${SHELL_USAGE}`); return 2; }
      if (x === '--fail-on') a.failOn = v; else a.out = v;
    } else if (x.startsWith('--')) { console.error(`thunder security shell: there is no option ${x}.\n${SHELL_USAGE}`); return 2; }
    else a.paths.push(x);
  }
  if (!['never', ...SEVERITIES].includes(a.failOn)) { console.error(`thunder security shell: --fail-on takes high, medium, low, or never, not "${a.failOn}".`); return 2; }
  if (!a.paths.length) { console.error(`thunder security shell: name a script or a folder to read.\n${SHELL_USAGE}`); return 2; }

  const cwd = process.cwd();
  const { files, missing, big } = collectShellFiles(a.paths, cwd);
  for (const m of missing) console.error(`thunder security shell: there is no file or folder ${relative(cwd, m) || m}.`);
  if (missing.length) return 2;
  if (!files.length) { console.error(`thunder security shell: no shell scripts found in ${a.paths.join(', ')} (files named *.sh, *.bash, *.zsh, *.ksh, or starting with a shell #! line).`); return 2; }

  const results = [];
  for (const abs of files) {
    const shown = (relative(cwd, abs) || abs).split('\\').join('/');
    if (/\.(ps1|psm1|bat|cmd|fish)$/i.test(abs)) { results.push({ schema: SHELL_EFFECTS_SCHEMA, file: shown, notRead: 'This is not a Bash or POSIX shell script, so Thunder did not read it here. `thunder read` puts PowerShell into words.' }); continue; }
    let text;
    try { text = readFileSync(abs, 'utf8'); } catch (e) { results.push({ schema: SHELL_EFFECTS_SCHEMA, file: shown, notRead: `The file could not be read: ${e.message}.` }); continue; }
    if (text.includes('\u0000')) { results.push({ schema: SHELL_EFFECTS_SCHEMA, file: shown, notRead: 'This is not a text file.' }); continue; }
    results.push(shellEffects(text, { file: shown }));
  }

  const total = { high: 0, medium: 0, low: 0, notUnderstood: 0, notRead: 0 };
  for (const r of results) { if (r.notRead) { total.notRead++; continue; } for (const s of SEVERITIES) total[s] += r.counts[s]; total.notUnderstood += r.counts.notUnderstood; }
  const at = SEVERITIES.indexOf(a.failOn);
  const failed = a.failOn !== 'never' && SEVERITIES.slice(0, at + 1).some((s) => total[s] > 0);

  let body;
  if (a.json) body = JSON.stringify({ schema: SHELL_EFFECTS_SCHEMA, tool: { name: 'ThunderLang', version: version() }, failOn: a.failOn, files: results }, null, 2);
  else {
    const on = !a.out && useColor();
    const color = on ? { bold: (s) => bold(s, true), dim: (s) => dim(s, true), red: (s) => red(s, true), yellow: (s) => yellow(s, true), green: (s) => green(s, true) } : undefined;
    const parts = results.map((r) => (r.notRead ? `${r.file} · not read\n  ? ${r.notRead}` : renderShellEffects(r, { color })));
    if (results.length > 1) parts.push(`${results.length} scripts: ${total.high} high, ${total.medium} medium, ${total.low} low to check; ${total.notUnderstood} command${total.notUnderstood === 1 ? '' : 's'} not understood${total.notRead ? `; ${total.notRead} not read` : ''}.`);
    if (big) parts.push(`${big} file${big === 1 ? ' was' : 's were'} larger than 1 MB and not read.`);
    body = parts.join('\n\n────────\n\n');
  }
  if (a.out) {
    if (existsSync(a.out) && lstatSync(a.out).isDirectory()) { console.error(`thunder security shell: ${a.out} is a folder; --out needs a file name.`); return 2; }
    writeFileSync(a.out, `${body}\n`);
    console.error(`thunder security shell: wrote ${a.out} (${results.length} script${results.length === 1 ? '' : 's'}; ${total.high} high, ${total.medium} medium, ${total.low} low).`);
  } else console.log(body);
  return failed ? 1 : 0;
}
