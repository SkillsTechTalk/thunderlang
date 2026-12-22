// What a Bash or POSIX shell script changes, and what in it a reader might not expect (docs/shell-effects.md).
//
// The script is read as text and never run. Every command is put in one of three places:
//   effects        what Thunder knows the command changes: files deleted or written, the network, processes, other
//                  machines and services, software installed, rights, the environment, and how the script ends;
//   surprises      a line that can do something its reader did not mean (rm -rf "$X/" with X empty, a value without
//                  quotes, cd that is not checked, code downloaded and run, a missing set -e);
//   notUnderstood  a command Thunder cannot say anything exact about (eval, a command named by a value, a program it
//                  does not know, code in another language). It is listed with the reason, never guessed.
// A command is left out of all three only when it is in the list of commands that change nothing (echo, grep, …).
//
// Deterministic, browser-safe, no AI. The parser is the one the shell reader uses (shell.mjs).
import { parseShell } from './shell.mjs';

export const SHELL_EFFECTS_SCHEMA = 'thunder-shell-effects-v1';
export const SEVERITIES = ['high', 'medium', 'low'];

// ── Words ─────────────────────────────────────────────────────────────────────────────────────────────

/** From the `(` at i to just past its matching `)`, or -1. Quotes and nested brackets are skipped. */
function matchParen(s, i) {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === '\\') { j++; continue; }
    if (c === "'") { const e = s.indexOf("'", j + 1); if (e < 0) return -1; j = e; continue; }
    if (c === '"') { const e = endDouble(s, j); if (e < 0) return -1; j = e - 1; continue; }
    if (c === '`') { const e = endBacktick(s, j); if (e < 0) return -1; j = e - 1; continue; }
    if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return j + 1;
  }
  return -1;
}
function matchBrace(s, i) {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === '\\') { j++; continue; }
    if (c === '"') { const e = endDouble(s, j); if (e < 0) return -1; j = e - 1; continue; }
    if (c === '$' && s[j + 1] === '(') { const e = matchParen(s, j + 1); if (e < 0) return -1; j = e - 1; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return j + 1;
  }
  return -1;
}
function endDouble(s, i) {
  for (let j = i + 1; j < s.length; j++) {
    const c = s[j];
    if (c === '\\') { j++; continue; }
    if (c === '"') return j + 1;
    if (c === '`') { const e = endBacktick(s, j); if (e < 0) return -1; j = e - 1; continue; }
    if (c === '$' && s[j + 1] === '(') { const e = matchParen(s, j + 1); if (e < 0) return -1; j = e - 1; continue; }
    if (c === '$' && s[j + 1] === '{') { const e = matchBrace(s, j + 1); if (e < 0) return -1; j = e - 1; continue; }
  }
  return -1;
}
function endBacktick(s, i) {
  for (let j = i + 1; j < s.length; j++) { if (s[j] === '\\') { j++; continue; } if (s[j] === '`') return j + 1; }
  return -1;
}

const VAR_START = /\$([A-Za-z_]\w*|[0-9]|[@*#?$!-])/y;
const BRACE_VAR = /^([!#]?)([A-Za-z_]\w*|\d+|[@*#?$!-])(\[[^\]]*\])?([\s\S]*)$/;
const BRACE_OP = /^(:\?|:-|:=|:\+|\?|-|=|\+|##|#|%%|%|\/\/|\/|\^\^|\^|,,|,|:|@)([\s\S]*)$/;

/** `${…}` as a part: the name, what is done to it (`:?`, `:-`, `#`, …) and that operation's text. */
function braceVar(inner, quoted) {
  if (inner === '#') return { kind: 'var', name: '#', op: '', arg: '', quoted, raw: '${#}' };
  const m = BRACE_VAR.exec(inner);
  if (!m) return { kind: 'var', name: null, op: '?', arg: '', quoted, raw: `\${${inner}}`, odd: true };
  const [, prefix, name, index, rest] = m;
  const part = { kind: 'var', name, op: '', arg: '', quoted, raw: `\${${inner}}` };
  if (index) part.index = index;
  if (prefix === '#') { part.length = true; return part; }
  if (prefix === '!') part.indirect = true;
  const o = BRACE_OP.exec(rest);
  if (o) { part.op = o[1]; part.arg = o[2]; } else if (rest) part.odd = true;
  return part;
}

/**
 * A shell word as its parts, in order: { kind: 'lit' | 'var' | 'cmd' | 'arith' | 'glob', quoted, … }. `quoted` is true
 * inside quotes or after a backslash, where the shell neither splits the value nor matches it against file names.
 * `unterminated` is true when a quote or bracket in the word never closes.
 */
export function wordParts(raw) {
  const out = [];
  const st = { bad: false };
  scanWord(String(raw), false, out, st);
  const parts = [];
  for (const p of out) {
    const last = parts[parts.length - 1];
    if (p.kind === 'lit' && last?.kind === 'lit' && last.quoted === p.quoted) last.text += p.text;
    else parts.push(p);
  }
  return { parts, unterminated: st.bad };
}
function scanWord(s, dq, out, st) {
  const lit = (text, quoted) => out.push({ kind: 'lit', text, quoted });
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '\\') {
      const n = s[i + 1];
      if (n == null) { lit('\\', dq); i++; continue; }
      if (dq && !'$`"\\\n'.includes(n)) lit(`\\${n}`, true);
      else if (n !== '\n') lit(n, true);
      i += 2;
      continue;
    }
    if (!dq && c === "'") {
      const j = s.indexOf("'", i + 1);
      if (j < 0) { st.bad = true; lit(s.slice(i + 1), true); return; }
      lit(s.slice(i + 1, j), true);
      i = j + 1;
      continue;
    }
    if (!dq && c === '"') {
      let j = endDouble(s, i);
      if (j < 0) { st.bad = true; j = s.length + 1; }
      const inner = s.slice(i + 1, j - 1);
      if (inner === '') lit('', true); else scanWord(inner, true, out, st);
      i = j;
      continue;
    }
    if (c === '$') {
      const n = s[i + 1];
      if (!dq && n === "'") {
        let j = i + 2;
        for (; j < s.length; j++) { if (s[j] === '\\') { j++; continue; } if (s[j] === "'") break; }
        if (j >= s.length) st.bad = true;
        lit(s.slice(i + 2, j), true);
        i = j + 1;
        continue;
      }
      if (!dq && n === '"') { i++; continue; }
      if (n === '(') {
        let j = matchParen(s, i + 1);
        if (j < 0) { st.bad = true; j = s.length + 1; }
        if (s[i + 2] === '(' && s.slice(j - 2, j) === '))') out.push({ kind: 'arith', text: s.slice(i + 3, j - 2), quoted: dq });
        else out.push({ kind: 'cmd', text: s.slice(i + 2, j - 1), quoted: dq });
        i = j;
        continue;
      }
      if (n === '{') {
        let j = matchBrace(s, i + 1);
        if (j < 0) { st.bad = true; j = s.length + 1; }
        out.push(braceVar(s.slice(i + 2, j - 1), dq));
        i = j;
        continue;
      }
      VAR_START.lastIndex = i;
      const m = VAR_START.exec(s);
      if (m) { out.push({ kind: 'var', name: m[1], op: '', arg: '', quoted: dq, raw: m[0] }); i += m[0].length; continue; }
      lit('$', dq);
      i++;
      continue;
    }
    if (c === '`') {
      let j = endBacktick(s, i);
      if (j < 0) { st.bad = true; j = s.length + 1; }
      out.push({ kind: 'cmd', text: s.slice(i + 1, j - 1), quoted: dq, backtick: true });
      i = j;
      continue;
    }
    if (!dq && (c === '<' || c === '>') && s[i + 1] === '(') {
      let j = matchParen(s, i + 1);
      if (j < 0) { st.bad = true; j = s.length + 1; }
      out.push({ kind: 'cmd', text: s.slice(i + 2, j - 1), quoted: true, proc: c });
      i = j;
      continue;
    }
    if (!dq && (c === '*' || c === '?')) { out.push({ kind: 'glob', text: c, quoted: false }); i++; continue; }
    if (!dq && c === '[' && s.length > 1) {
      const j = s.indexOf(']', i + 2);
      if (j > 0 && !/\s/.test(s.slice(i, j))) { out.push({ kind: 'glob', text: s.slice(i, j + 1), quoted: false }); i = j + 1; continue; }
    }
    lit(c, dq);
    i++;
  }
}

/** The text of a word that has no values in it (quotes removed), or null when it has any. */
function literalOf(raw) {
  const { parts, unterminated } = wordParts(raw);
  if (unterminated || parts.some((p) => p.kind !== 'lit' && p.kind !== 'glob')) return null;
  return parts.map((p) => p.text).join('');
}
const code = (t, n = 120) => { const s = String(t).replace(/\s+/g, ' ').trim(); return `\`${s.length > n ? `${s.slice(0, n - 1)}…` : s}\``; };
const list = (xs) => (xs.length <= 1 ? xs.join('') : xs.length === 2 ? `${xs[0]} and ${xs[1]}` : `${xs.slice(0, -1).join(', ')}, and ${xs[xs.length - 1]}`);
const varName = (n) => `\`$${n}\``;

// ── Commands ──────────────────────────────────────────────────────────────────────────────────────────

/** Commands that change nothing outside the script: they read, print, compare, or work out a value. */
const PURE = new Set(`: true false echo printf test [ [[ cat head tail wc sort uniq cut tr grep egrep fgrep rg ls pwd date basename dirname
realpath readlink sleep read local declare typeset readonly let shift getopts printenv id whoami uname which type hash stat file
du df diff cmp comm join paste tac rev nl fold column expr seq jq yq md5sum sha1sum sha256sum sha512sum shasum cksum b2sum base64
xxd od strings tput ps pgrep nproc free uptime wait return break continue shopt alias unalias getconf locale bc numfmt envsubst
fmt expand uuidgen mapfile readarray jobs getent arch lsb_release sw_vers hostname groups tty sum zcat bzcat xzcat lsblk lscpu man
help less more dirs caller compgen complete bind history fc times command builtin`.split(/\s+/));

/** Commands that run the command written after them. `skip` gives how many leading words belong to the wrapper. */
const WRAPPERS = { __proto__: null,
  sudo: { valued: ['-u', '-g', '-h', '-p', '-C', '-D', '-R', '-T', '-U', '--user', '--group'], privilege: true },
  doas: { valued: ['-u', '-C'], privilege: true },
  env: { valued: ['-u', '--unset', '-C', '--chdir'], assigns: true },
  nohup: {}, time: { valued: ['-o', '-f'] }, command: {}, builtin: {}, exec: { valued: ['-a'] }, nice: { valued: ['-n'] },
  ionice: { valued: ['-c', '-n', '-p'] }, timeout: { valued: ['-k', '-s', '--signal', '--kill-after'], operands: 1 }, stdbuf: { valued: ['-i', '-o', '-e'] },
  setsid: {}, chronic: {}, caffeinate: {}, unbuffer: {}, watch: { valued: ['-n', '-d'] }, flock: { valued: ['-w', '-E'], operands: 1 },
  xargs: { valued: ['-I', '-n', '-P', '-L', '-d', '-s', '-a', '-E', '--max-args', '--max-procs', '--delimiter', '--replace'], input: true },
};
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash']);
const OTHER_LANGUAGES = { __proto__: null, python: 'Python', python2: 'Python', python3: 'Python', node: 'JavaScript', nodejs: 'JavaScript', deno: 'JavaScript', bun: 'JavaScript', ruby: 'Ruby', perl: 'Perl', php: 'PHP', Rscript: 'R', pwsh: 'PowerShell', powershell: 'PowerShell', lua: 'Lua', osascript: 'AppleScript' };
const DOWNLOADERS = new Set(['curl', 'wget', 'fetch', 'aria2c', 'http', 'https']);
const PROJECT_RUNNERS = new Set(['make', 'gmake', 'just', 'task', 'rake', 'gradle', 'gradlew', './gradlew', 'mvn', './mvnw', 'ant', 'bazel', 'cmake', 'ninja', 'tox', 'nox', 'pytest', 'jest', 'vitest', 'npx', 'bunx', 'pnpx', 'dotnet', 'msbuild', 'sbt', 'mix', 'bundle', 'composer', 'poetry', 'uv', 'invoke', 'scons', 'meson', 'tsc', 'eslint', 'webpack', 'vite', 'rustc', 'gcc', 'g++', 'cc', 'clang', 'javac', 'java']);
const INSTALL_VERBS = /^(install|i|ci|add|remove|rm|uninstall|un|update|upgrade|up|dist-upgrade|full-upgrade|purge|autoremove|del|reinstall|link|unlink|get|tap)$/;
const PACKAGE_TOOLS = new Set(['apt', 'apt-get', 'aptitude', 'yum', 'dnf', 'microdnf', 'zypper', 'pacman', 'apk', 'brew', 'port', 'snap', 'flatpak', 'pip', 'pip3', 'pipx', 'npm', 'yarn', 'pnpm', 'gem', 'cargo', 'go', 'conda', 'mamba', 'choco', 'winget', 'nix-env']);
const DATABASES = { __proto__: null, psql: 'PostgreSQL', mysql: 'MySQL', mariadb: 'MariaDB', sqlite3: 'SQLite', mongosh: 'MongoDB', mongo: 'MongoDB', 'redis-cli': 'Redis', sqlcmd: 'SQL Server', pg_restore: 'PostgreSQL', pg_dump: 'PostgreSQL', mysqldump: 'MySQL', dropdb: 'PostgreSQL', createdb: 'PostgreSQL' };
const REMOTE_TOOLS = { __proto__: null,
  docker: { what: 'Docker', read: /^(ps|images|inspect|logs|version|info|history|top|stats|port|diff|search|events)$/ },
  podman: { what: 'containers', read: /^(ps|images|inspect|logs|version|info|history|top|stats|port|diff|search|events)$/ },
  'docker-compose': { what: 'Docker Compose', read: /^(ps|logs|config|images|top|version)$/ },
  kubectl: { what: 'the Kubernetes cluster', read: /^(get|describe|logs|version|explain|top|diff|api-resources|api-versions|cluster-info|wait)$/ },
  oc: { what: 'the OpenShift cluster', read: /^(get|describe|logs|version|explain|whoami|status)$/ },
  helm: { what: 'the Kubernetes cluster (Helm)', read: /^(list|ls|status|get|history|show|search|template|lint|version|env)$/ },
  terraform: { what: 'cloud resources (Terraform)', read: /^(plan|validate|show|output|version|providers|graph)$/ },
  tofu: { what: 'cloud resources (OpenTofu)', read: /^(plan|validate|show|output|version|providers|graph)$/ },
  pulumi: { what: 'cloud resources (Pulumi)', read: /^(preview|version|whoami|about)$/ },
  'ansible-playbook': { what: 'other machines (Ansible)', read: /^$/ },
  ansible: { what: 'other machines (Ansible)', read: /^$/ },
  gh: { what: 'GitHub', read: /^$/ },
  vercel: { what: 'Vercel', read: /^(ls|list|inspect|logs|whoami)$/ },
  heroku: { what: 'Heroku', read: /^(logs|ps|info|apps|config)$/ },
  fly: { what: 'Fly.io', read: /^(status|logs|version)$/ },
  flyctl: { what: 'Fly.io', read: /^(status|logs|version)$/ },
};
const GIT_READ = /^(status|log|diff|show|rev-parse|rev-list|describe|ls-files|ls-remote|ls-tree|cat-file|blame|shortlog|grep|merge-base|name-rev|symbolic-ref|for-each-ref|show-ref|var|version|help|whatchanged|check-ignore|diff-index|diff-tree|diff-files|count-objects|fsck|verify-commit|verify-tag)$/;
const GIT_LOCAL = /^(add|commit|checkout|switch|restore|merge|rebase|tag|branch|stash|cherry-pick|revert|init|mv|rm|apply|am|config|remote|submodule|worktree|gc|reset|clean|update-index|notes|bisect|sparse-checkout|lfs)$/;
const SERVICE_READ = /^(status|is-active|is-enabled|is-failed|list-units|list-unit-files|show|cat|list-timers|get-default|list|print)$/;

/** The flags (before `--`) and the other words of a command. A flag in `valued` takes the next word as its value. */
function splitArgs(args, valued = []) {
  const flags = [];
  const operands = [];
  const values = new Map();
  let end = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!end && a === '--') { end = true; continue; }
    if (!end && /^-./.test(a)) {
      flags.push(a);
      const eq = a.indexOf('=');
      if (a.startsWith('--') && eq > 0) { values.set(a.slice(0, eq), a.slice(eq + 1)); continue; }
      if (valued.includes(a) && i + 1 < args.length) values.set(a, args[++i]);
      continue;
    }
    operands.push(a);
  }
  return { flags, operands, values };
}
/** Whether the short option letter (`r`) or a long option (`--recursive`) is among the flags. */
const hasFlag = (flags, letters, ...long) => flags.some((f) => (f.startsWith('--') ? long.includes(f.split('=')[0]) : [...letters].some((l) => f.slice(1).includes(l))));

// ── The analysis ──────────────────────────────────────────────────────────────────────────────────────

/** Commands that always print something: the folder a script is in, the date, the machine's name. */
const NEVER_EMPTY = /^\s*(dirname|pwd|date|whoami|hostname|uname|nproc)\b[^|;&]*$/;
const SCRIPT_DIR = /^\s*cd\s[^;|]*(dirname|BASH_SOURCE|\$0)[^;|]*&&\s*pwd(\s+-[PL])?\s*$/;
const ROOT = '\u0001'; // a value known not to be empty
const HOME = '\u0002'; // the home folder
const MAX_DEPTH = 6;

/**
 * Read a shell script's effects and surprises. `src` is the script's text; it is never run.
 * Gives { schema, file, dialect, settings, effects, surprises, notUnderstood, counts }.
 */
export function shellEffects(src, { file = '' } = {}) {
  src = String(src ?? '').replace(/\r\n?/g, '\n');
  const starts = [0];
  for (let i = src.indexOf('\n'); i >= 0; i = src.indexOf('\n', i + 1)) starts.push(i + 1);
  const lineAt = (idx) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= idx) lo = mid; else hi = mid - 1; } return lo + 1; };

  const effects = [];
  const surprises = [];
  const notUnderstood = [];
  const seen = new Set();
  const calledLate = new Set(); // functions called from text read later (a trap's command, sh -c '…')
  const once = (key) => { if (seen.has(key)) return false; seen.add(key); return true; };

  // The #! line: which shell, and any options written on it.
  const bang = /^#!\s*(\S+)([^\n]*)/.exec(src);
  const bangWords = bang ? [bang[1].split('/').pop(), ...bang[2].trim().split(/\s+/).filter(Boolean)] : [];
  if (bangWords[0] === 'env') { bangWords.shift(); while (/^-/.test(bangWords[0] ?? '')) bangWords.shift(); }
  const named = bangWords[0] ?? (/\.(bash|zsh|ksh)$/i.exec(file)?.[1].toLowerCase() ?? null);
  const dialect = named && (SHELLS.has(named) || named === 'fish') ? named : bang ? named : null;
  const bangFlags = bangWords.slice(1).filter((w) => /^-[a-z]+$/i.test(w)).join('');

  const top = parseShell(src);

  // ── First pass: functions, values, checks, and settings, wherever they are ──────────────────────────
  const fns = new Map();
  const vars = new Map(); // name -> { count, value, at, fn, other }
  const guards = []; // { name, at, fn }
  const setEvents = []; // { opt, on, at, certain }
  const calls = new Map(); // function name -> offsets of its calls, { at, fn }
  let nullglob = false;
  const loopFull = new Map(); // a loop's name -> { full: every item it can take is not empty, count: how many loops set it }
  let loadsFiles = false;
  let pipelines = [];

  const noteVar = (name, value, at, fn, other = false) => {
    const v = vars.get(name) ?? { count: 0, value: null, at, fn, other: false };
    v.count++;
    if (other) v.other = true; else { v.value = value; v.at = at; v.fn = fn; }
    vars.set(name, v);
  };
  const ASSIGN = /^([A-Za-z_]\w*)(\[[^\]]*\])?(\+?)=([\s\S]*)$/;
  const noteAssign = (text, at, fn) => { const m = ASSIGN.exec(text); if (m) noteVar(m[1], m[4], at, fn, !!(m[2] || m[3]) || /^\(/.test(m[4])); return !!m; };
  const DECLARE = new Set(['local', 'export', 'readonly', 'declare', 'typeset']);

  /** What a test says about values: which are not empty when it holds, and which are empty when it holds. */
  const testFacts = (n) => {
    const none = { full: [], empty: [] };
    if (n?.type === 'pipeline' && n.negate && n.cmds.length === 1) { const f = testFacts(n.cmds[0]); return { full: f.empty, empty: [] }; }
    if (n?.type !== 'simple' || !['[', 'test', '[['].includes(n.words[0])) return none;
    let ws = n.words.slice(1);
    if (ws[ws.length - 1] === ']' || ws[ws.length - 1] === ']]') ws = ws.slice(0, -1);
    if (ws.some((w) => w === '||' || w === '-o' || w === '!' || w === '(' || w === ')')) return none;
    const only = (w) => { const { parts } = wordParts(w); const p = parts.length === 1 ? parts[0] : null; return p?.kind === 'var' && p.name && !p.length && (!p.op || ((p.op === ':-' || p.op === '-') && p.arg === '')) ? p.name : null; };
    const blank = (w) => w === '""' || w === "''";
    const out = { full: [], empty: [] };
    const terms = [];
    let cur = [];
    for (const w of ws) { if (w === '&&' || w === '-a') { terms.push(cur); cur = []; } else cur.push(w); }
    terms.push(cur);
    for (const t of terms) {
      if (t.length === 1 && only(t[0])) out.full.push(only(t[0]));
      else if (t.length === 2 && /^-[nedfrwxsLh]$/.test(t[0]) && only(t[1])) out.full.push(only(t[1]));
      else if (t.length === 2 && t[0] === '-z' && only(t[1])) out.empty.push(only(t[1]));
      else if (t.length === 3 && t[1] === '!=' && only(t[0]) && blank(t[2])) out.full.push(only(t[0]));
      else if (t.length === 3 && /^==?$/.test(t[1]) && only(t[0]) && blank(t[2])) out.empty.push(only(t[0]));
    }
    // With more than one term joined by "and", "empty when it holds" is still true of each; so is "not empty".
    return out;
  };
  const leaves = (nodes, dies) => {
    const last = nodes?.[nodes.length - 1];
    if (!last) return false;
    if (last.type === 'group') return leaves(last.body, dies);
    return last.type === 'simple' && (last.words[0] === 'exit' || last.words[0] === 'return' || dies.has(last.words[0]));
  };

  const each = (nodes, fn, visit) => {
    for (const n of nodes || []) {
      visit(n, fn);
      if (n.type === 'function') { each(n.body, n.name, visit); continue; }
      for (const k of ['body', 'otherwise', 'cond', 'cmds']) if (Array.isArray(n[k])) each(n[k], fn, visit);
      if (n.first) each([n.first, ...n.rest.map((r) => r.node)], fn, visit);
      if (n.clauses) for (const c of n.clauses) { each(c.cond, fn, visit); each(c.body, fn, visit); }
      if (n.arms) for (const a of n.arms) each(a.body, fn, visit);
    }
  };
  each(top, null, (n) => { if (n.type === 'function') fns.set(n.name, n); });
  // A helper that always ends the script (die() { echo "$*" >&2; exit 1; }): calling it leaves, like exit.
  const dies = new Set();
  for (const [name, f] of fns) { const last = f.body[f.body.length - 1]; if (last?.type === 'simple' && last.words[0] === 'exit') dies.add(name); }

  const certainAt = new Set(top.filter((n) => n.type === 'simple'));
  each(top, null, (n, fn) => {
    if (n.type === 'pipeline' && n.cmds.length > 1) pipelines.push(n);
    if (n.type === 'for' && n.name) {
      noteVar(n.name, null, n.at, fn, true);
      // Each item has its own text or a pattern, or is split at spaces (which leaves no empty item): never empty.
      const full = (w) => { const { parts } = wordParts(w); return parts.some((p) => (p.kind === 'lit' && p.text !== '') || p.kind === 'glob') || (parts.length > 0 && parts.every((p) => !p.quoted)); };
      const was = loopFull.get(n.name) ?? { full: true, count: 0 };
      loopFull.set(n.name, { full: was.full && !!n.items?.length && n.items.every(full), count: was.count + 1 });
    }
    if (n.type === 'andor') {
      const f = testFacts(n.first);
      const next = n.rest[0];
      if (next && leaves([next.node], dies)) for (const name of next.op === '&&' ? f.empty : f.full) guards.push({ name, at: n.end, fn });
    }
    if (n.type === 'if' && n.clauses[0]?.cond.length === 1 && leaves(n.clauses[0].body, dies)) {
      for (const name of testFacts(n.clauses[0].cond[0]).empty) guards.push({ name, at: n.end, fn });
    }
    if (n.type !== 'simple') return;
    for (const a of n.assigns) noteAssign(a, n.at, fn);
    const [name, ...args] = n.words;
    if (name == null) return;
    if (fns.has(name)) { const c = calls.get(name) ?? []; c.push({ at: n.at, fn }); calls.set(name, c); }
    if (DECLARE.has(name)) for (const a of args) noteAssign(a, n.at, fn);
    if (name === 'read' || name === 'mapfile' || name === 'readarray') for (const a of args) if (/^[A-Za-z_]\w*$/.test(a)) noteVar(a, null, n.at, fn, true);
    if (name === 'getopts' && args[1]) noteVar(args[1], null, n.at, fn, true);
    if (name === 'printf' && args[0] === '-v' && args[1]) noteVar(args[1], null, n.at, fn, true);
    if (name === 'source' || name === '.') loadsFiles = true;
    if (name === 'shopt' && args.includes('-s') && args.some((a) => a === 'nullglob' || a === 'failglob')) nullglob = true;
    if (name === 'set') {
      const certain = certainAt.has(n);
      for (let i = 0; i < args.length; i++) {
        const a = args[i];
        const m = /^([-+])([a-zA-Z]+)$/.exec(a);
        if (!m) continue;
        const on = m[1] === '-';
        for (const ch of m[2]) {
          if (ch === 'e' || ch === 'u') setEvents.push({ opt: ch, on, at: n.at, certain });
          if (ch === 'o') { const long = args[i + 1]; const opt = { errexit: 'e', nounset: 'u', pipefail: 'pipefail' }[long]; if (opt) setEvents.push({ opt, on, at: n.at, certain }); }
        }
      }
    }
    // `: "${X:?}"`, or any word that stops the script when X is empty: X is not empty after this line.
    for (const w of [...n.words, ...n.assigns]) for (const p of wordParts(w).parts) if (p.kind === 'var' && p.op === ':?' && p.name) guards.push({ name: p.name, at: n.end, fn });
  });
  setEvents.sort((a, b) => a.at - b.at);
  const stateAt = (opt, at) => {
    let cur = bangFlags.includes(opt) ? 'on' : 'off';
    for (const e of setEvents) { if (e.opt !== opt || e.at >= at) continue; cur = e.certain ? (e.on ? 'on' : 'off') : 'unknown'; }
    return cur;
  };
  const firstOn = (opt) => setEvents.find((e) => e.opt === opt && e.on);
  const setting = (opt) => {
    const ev = firstOn(opt);
    const end = stateAt(opt, Infinity);
    if (!ev && bangFlags.includes(opt)) return { state: 'part', line: 1, where: 'shebang' };
    if (!ev) return { state: 'off', line: null };
    const steady = setEvents.filter((e) => e.opt === opt).every((e) => e.on && e.certain);
    return { state: end === 'on' && steady ? 'on' : 'part', line: lineAt(ev.at) };
  };
  const settings = { errexit: setting('e'), nounset: setting('u'), pipefail: setting('pipefail') };

  const guarded = (name, at, ctx) => {
    if (ctx.full.has(name)) return true;
    if (ctx.base == null) return false; // inside text Thunder could not place in the file
    const abs = ctx.base + at;
    const firstCall = ctx.fn ? Math.min(Infinity, ...(calls.get(ctx.fn) ?? []).filter((c) => c.fn == null).map((c) => c.at)) : null;
    return guards.some((g) => g.name === name && ((g.fn === ctx.fn && g.at <= abs) || (g.fn == null && ctx.fn != null && g.at <= firstCall)));
  };

  /**
   * A word as the text it becomes when every value nothing has checked is empty. Gives { text, emptied, chain }:
   * the names that were taken as empty, and how each name got its value. ROOT stands for a value known not to be
   * empty, HOME for the home folder.
   */
  const whenEmpty = (raw, at, ctx, depth = 0, trail = new Set()) => {
    const emptied = [];
    const chain = [];
    let text = '';
    const { parts } = wordParts(raw);
    parts.forEach((p, i) => {
      if (p.kind === 'lit') { text += i === 0 && !p.quoted && /^~(\/|$)/.test(p.text) ? HOME + p.text.slice(1) : p.text; return; }
      if (p.kind === 'glob') { text += p.text; return; }
      if (p.kind === 'arith') { text += ROOT; return; }
      if (p.kind === 'cmd') { if (NEVER_EMPTY.test(p.text) || SCRIPT_DIR.test(p.text)) text += ROOT; else emptied.push({ cmd: p.text }); return; }
      const name = p.name;
      if (name == null || p.length) { text += ROOT; return; }
      if (name === 'HOME' && !p.op) { text += HOME; return; }
      if (/^(PWD|OLDPWD|BASH_SOURCE|0|RANDOM|SECONDS|LINENO|UID|EUID|PPID|BASHPID|HOSTNAME)$/.test(name) && !p.op) { text += ROOT; return; }
      if (/^[#?$!]$/.test(name)) { text += ROOT; return; }
      if (p.op === ':?' || ((p.op === ':-' || p.op === ':=') && literalOf(p.arg))) { text += ROOT; return; }
      if (p.op === ':+' || p.op === '+') return;
      if (guarded(name, at, ctx)) { text += ROOT; return; }
      const v = vars.get(name);
      if (v && loopFull.get(name)?.full && loopFull.get(name).count === v.count) { text += ROOT; return; }
      const usable = v && v.count === 1 && !v.other && v.value != null && !trail.has(name) && depth < MAX_DEPTH
        && (ctx.base == null || v.at < ctx.base + at || (ctx.fn != null && v.fn == null)) && (v.fn == null || v.fn === ctx.fn);
      if (usable && !p.op) {
        const inner = whenEmpty(v.value, at, ctx, depth + 1, new Set([...trail, name]));
        chain.push({ name, value: v.value, line: lineAt(v.at) }, ...inner.chain);
        emptied.push(...inner.emptied);
        text += inner.text;
        return;
      }
      emptied.push({ name, assigned: !!v });
    });
    return { text, emptied, chain };
  };

  // ── Second pass: every command, in order ─────────────────────────────────────────────────────────
  const lineOf = (n, ctx) => ctx.line ?? lineAt(ctx.base + n.at);
  const codeOf = (n, ctx) => ctx.text.slice(n.at, n.end).split('\n')[0].trim().slice(0, 200);
  const where = (ctx) => ({ ...(ctx.fn ? { in: ctx.fn } : {}), conditional: !!(ctx.conditional || ctx.fn), ...(ctx.via ? { via: ctx.via } : {}) });
  const effect = (kind, says, n, ctx, more = {}) => effects.push({ kind, says, line: lineOf(n, ctx), code: codeOf(n, ctx), ...where(ctx), ...more });
  const surprise = (rule, severity, says, n, ctx, more = {}) => {
    const line = more.line ?? lineOf(n, ctx);
    if (once(`${rule}:${line}:${more.key ?? ''}`)) surprises.push({ rule, severity, says, line, code: n ? codeOf(n, ctx) : '', ...(ctx.fn ? { in: ctx.fn } : {}), ...more, key: undefined });
  };
  const unknown = (reason, says, n, ctx) => { const line = lineOf(n, ctx); if (once(`?:${reason}:${line}:${says}`)) notUnderstood.push({ reason, says, line, code: codeOf(n, ctx), ...where(ctx) }); };

  /** Read text found inside the script (a `$(…)`, a trap's command, `sh -c '…'`) as shell too. */
  const nested = (text, n, ctx, via, scope = 'value', far = false) => {
    if (ctx.depth >= MAX_DEPTH || !text.trim()) return;
    const from = ctx.base == null ? -1 : src.indexOf(text, ctx.base + n.at);
    const placed = from >= 0 && (far || from < ctx.base + n.end); // a heredoc's text comes after its command
    walkList(parseShell(text), { ...ctx, text, base: placed ? from : null, line: placed ? null : lineOf(n, ctx), depth: ctx.depth + 1, via: via ?? ctx.via, checked: false, asCondition: false, scope: scope ?? ctx.scope });
  };
  const nestedIn = (raws, n, ctx) => {
    for (const raw of raws) {
      const { parts, unterminated } = wordParts(raw);
      if (unterminated) unknown('unclosed-quote', 'A quote or bracket here never closes, so this line and the ones after it may be misread.', n, ctx);
      for (const p of parts) if (p.kind === 'cmd') nested(p.text, n, ctx);
      for (const p of parts) if (p.kind === 'var' && p.arg && /\$\(|`/.test(p.arg)) nestedIn([p.arg], n, ctx);
    }
  };

  const FILE_SINK = /^(\/dev\/(null|stdout|stderr|tty|fd\/\d+)|&\d*-?|\d+|-)$/;
  const redirects = (n, ctx) => {
    for (const r of n.redirs || []) {
      // A heredoc whose end word is not quoted runs the $(…) written in its text.
      if ((r.op === '<<' || r.op === '<<-') && r.body && !/['"\\]/.test(r.target ?? '')) {
        const parts = [];
        scanWord(r.body, true, parts, { bad: false });
        for (const p of parts) if (p.kind === 'cmd') nested(p.text, n, ctx, undefined, 'value', true);
      }
      if (!['>', '>>', '&>', '&>>', '>|', '<>'].includes(r.op)) continue;
      const t = r.target;
      if (!t || FILE_SINK.test(t)) continue;
      if (/^\/dev\/(tcp|udp)\//.test(t)) { effect('network', `Opens a network connection to ${code(t.replace(/^\/dev\/(tcp|udp)\//, ''))}`, n, ctx, { target: t }); continue; }
      const adds = r.op === '>>' || r.op === '&>>';
      effect('write', adds ? `Adds to the end of the file ${code(t)}` : `Writes the file ${code(t)}, replacing what was in it`, n, ctx, { target: t });
    }
  };

  /** The words of a command after the wrappers in front of it (sudo, env, nohup, xargs, …), and those wrappers. */
  const stripWrappers = (words) => {
    let ws = words;
    const wrappers = [];
    for (let guard = 0; guard < 8; guard++) {
      const name = literalOf(ws[0] ?? '')?.replace(/^.*\//, '');
      const w = name != null && Object.hasOwn(WRAPPERS, name) ? WRAPPERS[name] : null;
      if (!w) break;
      if ((name === 'command' || name === 'builtin') && /^-[vV]$/.test(ws[1] ?? '')) break;
      let i = 1;
      let operands = w.operands ?? 0;
      for (; i < ws.length; i++) {
        const a = ws[i];
        if (a === '--') { i++; break; }
        if (/^-/.test(a)) { if (w.valued?.includes(a)) i++; continue; }
        if (w.assigns && /^[A-Za-z_]\w*=/.test(a)) continue;
        if (operands > 0) { operands--; continue; }
        break;
      }
      ws = ws.slice(i);
      wrappers.push({ name, w, rest: ws });
      if (!ws.length) { if (w.input) ws = ['echo']; break; }
    }
    return { words: ws, wrappers };
  };

  /** rm -rf "$X/" and the like: what the target becomes when its values are empty. */
  const emptyTarget = (verb, arg, recursive, n, ctx, cmdName) => {
    const lit = literalOf(arg);
    const e = whenEmpty(arg, n.at, ctx);
    const t = e.text;
    const rootish = /^\/+(\*|\.\*|\.)?$/.test(t);
    const homeish = new RegExp(`^${HOME}/*(\\*|\\.\\*)?$`).test(t);
    const cwdish = /^(\*|\.\/\*|\.\*|\.|\.\/)$/.test(t);
    const all = recursive ? ' and everything in it' : '';
    if (!e.emptied.length) {
      if (lit == null && !homeish) return;
      if (rootish && (recursive || /\*/.test(t))) surprise('wide-delete', 'high', `${verb} ${code(arg)}: the top folder of the disk${all}.`, n, ctx, { key: arg });
      else if (homeish && (recursive || /\*/.test(t))) surprise('wide-delete', 'high', `${verb} ${code(arg)}: the whole home folder of whoever runs the script.`, n, ctx, { key: arg });
      else if (cwdish && (recursive || /\*/.test(t)) && cmdName === 'rm') surprise('wide-delete', 'medium', `${verb} ${code(arg)}: everything in whatever folder the script is in at that moment. That is the folder it was started from, or the last \`cd\`.`, n, ctx, { key: arg });
      return;
    }
    if (!(rootish || homeish || cwdish || /^\//.test(t))) return;
    if (!recursive && !/[*?]/.test(t)) return;
    const names = [...new Set(e.emptied.map((x) => (x.cmd != null ? code(`$(${x.cmd})`, 60) : varName(x.name))))];
    const many = names.length > 1;
    const shown = t.replaceAll(HOME, '~').replaceAll(ROOT, '…');
    const what = rootish ? `the top folder of the disk (${code(shown)})` : homeish ? `the whole home folder (${code(shown)})` : cwdish ? `everything in the current folder (${code(shown)})` : code(shown);
    const loose = e.emptied.some((x) => x.name != null && !x.assigned);
    const says = [`If ${list(names)} ${many ? 'are' : 'is'} empty${loose ? ' or not set' : ''}, this ${verb.toLowerCase()} ${what}${rootish || homeish || cwdish ? '' : all}.`];
    for (const c of e.chain) says.push(`${varName(c.name)} is ${code(c.value, 60)} (line ${c.line}).`);
    const outside = e.emptied.filter((x) => x.name != null && !x.assigned && !/^\d+$|^[@*]$/.test(x.name)).map((x) => varName(x.name));
    if (outside.length) says.push(`${list([...new Set(outside)])} ${outside.length > 1 ? 'are' : 'is'} never set in this file, so ${outside.length > 1 ? 'they come' : 'it comes'} from outside or ${outside.length > 1 ? 'are' : 'is'} empty.`);
    says.push(`Thunder found no check before this line that ${many ? 'they are' : 'it is'} not empty.`);
    if (e.emptied.some((x) => x.name != null) && stateAt('u', (ctx.base ?? 0) + n.at) === 'on') says.push('`set -u` stops the script when a name is not set at all, but not when it is set to nothing.');
    // The fix: ${NAME:?} on each plain value written in the word itself.
    const direct = wordParts(arg).parts.filter((p) => p.kind === 'var' && !p.op && p.name && !p.length).map((p) => p.raw);
    let fixed = arg;
    for (const raw of new Set(direct)) fixed = fixed.split(raw).join(`\${${raw.replace(/^\$\{?|\}$/g, '')}:?}`);
    const fix = fixed !== arg ? `Write ${code(fixed)}: the script then stops with a message when the value is empty.` : 'Check that the value is not empty before this line, and stop the script when it is.';
    surprise('empty-value-delete', rootish || homeish || (cwdish && recursive) ? 'high' : 'medium', says.join(' '), n, ctx, { fix, key: arg });
  };

  const SENSITIVE = new Set(['rm', 'rmdir', 'mv', 'cp', 'cd', 'chmod', 'chown', 'chgrp', 'kill', 'pkill', 'ln', 'mkdir', 'touch', 'tee', 'source', '.', 'eval', 'exec', 'ssh', 'scp', 'rsync', 'git', 'docker', 'kubectl', 'tar', 'dd', 'install', 'find', 'unlink', 'shred', 'truncate']);
  /** A value written without double quotes, as an argument. */
  const unquoted = (raws, cmdName, n, ctx, inLoopList = false) => {
    for (const raw of raws) {
      for (const p of wordParts(raw).parts) {
        if (p.quoted || (p.kind !== 'var' && p.kind !== 'cmd')) continue;
        if (p.kind === 'var') {
          if (p.name == null || p.length || /^[#?$!-]$/.test(p.name)) continue;
          if ((p.op === ':+' || p.op === '+') && /^"[\s\S]*"$/.test(p.arg)) continue; // ${x:+"…"}: the value used is quoted
          const v = vars.get(p.name);
          const lit = v && v.count === 1 && !v.other && v.value != null ? literalOf(v.value) : null;
          if (lit != null && lit !== '' && !/[\s*?[]/.test(lit)) continue; // one plain word, set once in this file
        }
        if (p.kind === 'cmd' && (p.proc || /^\s*seq\s/.test(p.text))) continue;
        const shown = p.kind === 'var' ? code(p.raw) : code(p.backtick ? `\`${p.text}\`` : `$(${p.text})`, 60);
        const all = p.kind === 'var' && (p.name === '@' || p.name === '*');
        const says = all
          ? `${shown} is not in double quotes, so every input is split again at its spaces. \`"$@"\` keeps each input as it was given.`
          : `${shown} is not in double quotes: a value with a space in it becomes two words, and a \`*\` or \`?\` in it is matched against file names.${cmdName === '[' || cmdName === 'test' ? ' When it is empty, this test fails with an error.' : ''}`;
        const fix = all ? 'Write `"$@"`.' : p.kind === 'var' ? `Write ${code(`"${p.raw}"`)}.` : `Put it in double quotes: ${code(`"$(${p.text})"`, 60)}.`;
        surprise('unquoted-value', !inLoopList && SENSITIVE.has(cmdName) ? 'medium' : 'low', says, n, ctx, { fix, key: p.raw ?? p.text });
      }
    }
  };

  /** One command, by name: what it changes. */
  const command = (words, n, ctx, notes = []) => {
    const first = words[0];
    const nameLit = literalOf(first);
    const note = notes.length ? ` (${notes.join('; ')})` : '';
    if (nameLit == null) { unknown('command-from-a-value', `Runs a command whose name comes from a value (${code(first)}), so Thunder cannot say what it does.`, n, ctx); return; }
    const name = nameLit.replace(/^.*\//, '');
    const args = words.slice(1);
    const lits = args.map(literalOf);
    const shown = code(words.join(' '));
    const fx = (kind, says, more) => { if (kind === 'environment' && ctx.scope === 'value') return; effect(kind, `${says}${note}${kind === 'environment' && ctx.scope === 'brackets' ? ' (only inside these brackets)' : ''}`, n, ctx, more); };

    if (fns.has(nameLit)) { calledLate.add(nameLit); return; } // a function of this file: its own lines are read where it is written
    if (nameLit === 'exit') {
      const what = ctx.scope ? 'Leaves these brackets (not the whole script)' : 'Stops the script';
      fx('exit', args[0] == null ? `${what} with the exit code of the command before it` : `${what} with exit code ${/^\d+$/.test(args[0]) ? args[0] : code(args[0])}`);
      return;
    }
    if (name === 'eval') {
      if (args.some((a) => wordParts(a).parts.some((p) => p.kind === 'cmd' && /^\s*(curl|wget)\b/.test(p.text)))) downloadAndRun(n, ctx);
      else unknown('eval', 'Builds a command from text and runs it (eval), so what runs depends on values Thunder cannot see.', n, ctx);
      return;
    }
    if (name === 'source' || nameLit === '.') {
      if (args.some((a) => wordParts(a).parts.some((p) => p.kind === 'cmd' && /^\s*(curl|wget)\b/.test(p.text)))) { downloadAndRun(n, ctx); return; }
      unknown('another-file', `Runs the shell file ${code(args[0] ?? '?')} inside this script. Thunder has not read that file here.`, n, ctx);
      return;
    }
    if (name === 'trap') {
      const sp = splitArgs(args);
      if (sp.flags.some((f) => /^-[lp]$/.test(f)) || !sp.operands.length) return;
      const [action, ...signals] = sp.operands;
      const when = signals.map((s) => s.replace(/^SIG/, '')).map((s) => ({ EXIT: 'the script ends', 0: 'the script ends', ERR: 'a command fails', INT: 'it is interrupted (Ctrl+C)', TERM: 'it is asked to stop', HUP: 'its terminal closes', DEBUG: 'before every command', RETURN: 'a function returns' }[s] ?? `signal ${s} arrives`));
      const body = literalOf(action) ?? (wordParts(action).parts.length ? action.replace(/^["']|["']$/g, '') : '');
      if (action === '-' || body === '') { fx('exit', body === '' && action !== '-' ? `Ignores: ${list(when)}` : `Goes back to the usual behaviour when ${list(when)}`); return; }
      fx('exit', `When ${list(when)}: runs ${code(body)}`);
      nested(body, n, { ...ctx, conditional: true }, `trap, when ${list(when)}`, null);
      return;
    }
    if (name === 'set' || name === 'shopt') return;
    if (name === 'export') { const names = args.filter((a) => !/^-/.test(a)).map((a) => a.split('=')[0]); if (names.length) fx('environment', `Sets ${list(names.map((x) => code(x)))} for every program started after this line`); return; }
    if (name === 'unset') { const names = args.filter((a) => !/^-/.test(a)); if (names.length) fx('environment', `Removes the setting${names.length > 1 ? 's' : ''} ${list(names.map((x) => code(x)))}`); return; }
    if (name === 'cd' || name === 'pushd' || name === 'popd') { fx('environment', name === 'popd' ? 'Goes back to the folder it was in before' : `Goes into the folder ${code(args.find((a) => !/^-./.test(a)) ?? '~')}: every relative path after this line starts there`); return; }
    if (name === 'umask' && args.length) { fx('environment', `Changes the rights new files get (umask ${code(args[0])})`); return; }
    if (PURE.has(name)) {
      if (name === 'sort' && (lits.includes('-o') || args.some((a) => /^--output/.test(a)))) fx('write', `Writes the sorted lines to ${code(splitArgs(args, ['-o', '--output']).values.get('-o') ?? splitArgs(args).values.get('--output') ?? '?')}`);
      return;
    }

    // Deleting.
    if (name === 'rm' || name === 'unlink' || name === 'rmdir' || name === 'shred') {
      const sp = splitArgs(args);
      const recursive = name === 'rm' && hasFlag(sp.flags, 'rR', '--recursive');
      const each = notes.find((x) => /^once for each/.test(x));
      if (each && (!sp.operands.length || sp.operands.every((t) => t === '{}'))) { effect('delete', `Deletes ${each === 'once for each line of its input' ? 'every file named on its input' : 'each file find matches'}${recursive ? ', and everything in it' : ''}${hasFlag(sp.flags, 'f', '--force') ? ', without asking' : ''}`, n, ctx); return; }
      for (const t of sp.operands) {
        fx('delete', `Deletes ${code(t)}${recursive ? ' and everything in it' : name === 'rmdir' ? ' (only when it is an empty folder)' : ''}${hasFlag(sp.flags, 'f', '--force') ? ', without asking' : ''}`, { target: t });
        if (name === 'rm') emptyTarget('Deletes', t, recursive, n, ctx, 'rm');
      }
      return;
    }
    if (name === 'find') {
      const at = args.findIndex((a) => /^-(exec|execdir|ok|okdir)$/.test(a));
      const roots = args.slice(0, args.findIndex((a) => /^[-(!]/.test(a)) < 0 ? args.length : args.findIndex((a) => /^[-(!]/.test(a)));
      if (args.includes('-delete')) fx('delete', `Deletes every file and folder that find matches under ${list(roots.map((r) => code(r))) || 'the current folder'}`, { target: roots.join(' ') });
      if (args.includes('-delete')) for (const root of roots) emptyTarget('Deletes what matches under', root, true, n, ctx, 'find');
      if (args.some((a) => /^-f(print0?|printf|ls)$/.test(a))) fx('write', `Writes the list of what find matches to a file`);
      if (at >= 0) { let end = args.findIndex((a, i) => i > at && (a === ';' || a === '\\;' || a === '+')); if (end < 0) end = args.length; const sub = args.slice(at + 1, end); if (sub.length) run(sub, n, ctx, ['once for each file find matches']); }
      return;
    }
    // Writing and changing files.
    if (name === 'mv' || name === 'cp' || name === 'install' || name === 'ln') {
      const sp = splitArgs(args, ['-t', '--target-directory', '-m', '-o', '-g', '-S']);
      const dest = sp.values.get('-t') ?? sp.values.get('--target-directory') ?? sp.operands[sp.operands.length - 1];
      const from = sp.values.has('-t') || sp.values.has('--target-directory') ? sp.operands : sp.operands.slice(0, -1);
      const verb = name === 'mv' ? 'Moves' : name === 'ln' ? (hasFlag(sp.flags, 's', '--symbolic') ? 'Makes a link to' : 'Makes a hard link to') : 'Copies';
      if (dest != null) fx('write', `${verb} ${list(from.map((f) => code(f))) || '?'} ${name === 'ln' ? 'at' : 'to'} ${code(dest)}${name === 'ln' ? '' : hasFlag(sp.flags, 'n', '--no-clobber') ? '' : ', replacing a file already there'}`, { target: dest });
      return;
    }
    if (name === 'rsync') {
      const sp = splitArgs(args, ['-e', '--rsh', '--exclude', '--include', '--exclude-from', '--files-from']);
      const dest = sp.operands[sp.operands.length - 1];
      const remote = sp.operands.some((o) => /^[\w.@-]+:|^rsync:\/\//.test(o));
      if (dest != null) fx(remote ? 'network' : 'write', `Copies ${list(sp.operands.slice(0, -1).map((f) => code(f))) || '?'} to ${code(dest)}${remote ? ' on another machine' : ''}`, { target: dest });
      if (sp.flags.some((f) => /^--del(ete.*)?$/.test(f))) { fx('delete', `Deletes what is in ${code(dest ?? '?')} and not in the source (rsync --delete)`, { target: dest }); if (dest != null) emptyTarget('Deletes', dest, true, n, ctx, 'rsync'); }
      return;
    }
    if (name === 'mkdir' || name === 'touch' || name === 'mkfifo' || name === 'truncate') {
      const sp = splitArgs(args, ['-m', '--mode', '-s', '--size', '-d', '-t', '-r']);
      const verb = name === 'mkdir' ? 'Makes the folder' : name === 'mkfifo' ? 'Makes the named pipe' : name === 'truncate' ? `Cuts or grows to ${sp.values.get('-s') ?? sp.values.get('--size') ?? 'a set'} size the file` : 'Makes the file (or updates its time)';
      for (const t of sp.operands) fx('write', `${verb} ${code(t)}`, { target: t });
      return;
    }
    if (name === 'mktemp') { fx('write', `Makes a new temporary ${hasFlag(splitArgs(args).flags, 'd', '--directory') ? 'folder' : 'file'}`); return; }
    if (name === 'tee') { const sp = splitArgs(args); for (const t of sp.operands) fx('write', hasFlag(sp.flags, 'a', '--append') ? `Adds to the end of the file ${code(t)}` : `Writes the file ${code(t)}, replacing what was in it`, { target: t }); return; }
    if (name === 'chmod' || name === 'chown' || name === 'chgrp') {
      const sp = splitArgs(args, ['--reference']);
      const recursive = hasFlag(sp.flags, 'R', '--recursive');
      const [mode, ...targets] = sp.operands;
      for (const t of targets) {
        fx('permission', `${name === 'chmod' ? `Changes who may read, change, or run ${code(t)} (to ${code(mode)})` : `Changes who owns ${code(t)} (to ${code(mode)})`}${recursive ? ', and everything in it' : ''}`, { target: t });
        if (recursive) emptyTarget(name === 'chmod' ? 'Changes the rights of' : 'Changes the owner of', t, true, n, ctx, name);
      }
      if (name === 'chmod' && (/^[0-7]?[0-7][0-7][2367]$/.test(mode ?? '') || /(^|,)[ugoa]*[oa][ugoa]*\+[rxXst]*w/.test(mode ?? ''))) {
        surprise('everyone-can-write', 'medium', `${code(`chmod ${mode}`)} lets every user on the machine change ${list(targets.map((t) => code(t))) || 'the file'}.`, n, ctx, { fix: `Give only the owner the right to change it, for example ${code(/^\d+$/.test(mode) ? `chmod ${mode.length === 4 ? mode[0] : ''}${mode.slice(-3, -1)}5` : 'chmod u+w')}.` });
      }
      return;
    }
    if (name === 'sed' || name === 'perl') {
      const sp = splitArgs(args, ['-e', '-f', '--expression', '--file']);
      const inPlace = sp.flags.some((f) => (name === 'sed' ? /^-[a-zA-Z]*i|^--in-place/.test(f) : /^-[a-zA-Z]*i/.test(f)));
      if (name === 'perl' && !inPlace) { unknown('another-language', 'Runs Perl code. Thunder reads the shell here, not the Perl.', n, ctx); return; }
      const scripts = name === 'sed' ? [sp.values.get('-e'), sp.values.get('--expression'), sp.values.has('-e') || sp.values.has('--expression') ? null : sp.operands[0]].filter((x) => x != null) : [];
      const files = name === 'sed' && !(sp.values.has('-e') || sp.values.has('--expression') || sp.values.has('-f')) ? sp.operands.slice(1) : sp.operands;
      if (inPlace) for (const t of files) fx('write', `Edits the file ${code(t)} in place`, { target: t });
      if (name === 'perl') unknown('another-language', 'Runs Perl code that edits files in place. Thunder reads the shell here, not the Perl.', n, ctx);
      else if (sp.values.has('-f') || sp.values.has('--file') || scripts.some((s) => /(^|[;{}\s/])[wWe]\s+\S|\/[a-zA-Z0-9]*[we]\s*\S*['"]?$/.test(literalOf(s) ?? s))) unknown('sed-script', 'This sed script may write a file or run a command (its `w` or `e` command). Thunder does not read sed scripts that far.', n, ctx);
      return;
    }
    if (name === 'awk' || name === 'gawk' || name === 'mawk' || name === 'nawk') {
      const sp = splitArgs(args, ['-f', '-v', '-F', '-i', '--file']);
      const prog = sp.operands[0];
      const text = prog == null ? null : literalOf(prog);
      if (sp.values.has('-f') || sp.values.has('--file') || sp.values.has('-i') || text == null || /system\s*\(|getline|>|\|/.test(text)) unknown('awk-program', 'This awk program may write a file or run a command. Thunder does not read awk programs that far.', n, ctx);
      return;
    }
    if (name === 'dd') { const of = args.find((a) => /^of=/.test(a)); if (of) fx('write', `Writes raw data over ${code(of.slice(3))}`, { target: of.slice(3) }); return; }
    if (name === 'tar' || name === 'bsdtar') {
      const mode = args[0] ?? '';
      const sp = splitArgs(args, ['-f', '-C', '--file', '--directory']);
      const has = (l, long) => (/^-?[a-zA-Z]+$/.test(mode) && mode.replace(/^-/, '').includes(l)) || hasFlag(sp.flags, l, long);
      const into = sp.values.get('-C') ?? sp.values.get('--directory');
      if (has('x', '--extract')) fx('write', `Unpacks an archive into ${into ? code(into) : 'the current folder'}, replacing files with the same names`, { target: into ?? '.' });
      else if (has('c', '--create')) fx('write', 'Makes an archive file');
      else if (!has('t', '--list')) unknown('tool-options', `Runs ${shown}. Thunder could not tell whether it packs or unpacks.`, n, ctx);
      return;
    }
    if (['gzip', 'gunzip', 'bzip2', 'bunzip2', 'xz', 'unxz', 'zstd', 'unzstd', 'compress', 'uncompress'].includes(name)) {
      const sp = splitArgs(args);
      if (hasFlag(sp.flags, 'ct', '--stdout', '--to-stdout', '--test', '--list') || hasFlag(sp.flags, 'l', '--list')) return;
      const keep = hasFlag(sp.flags, 'k', '--keep') || name === 'zstd' || name === 'unzstd';
      for (const t of sp.operands) fx('write', `${/^(un|bunz)/.test(name) || hasFlag(sp.flags, 'd', '--decompress') ? 'Unpacks' : 'Compresses'} ${code(t)}${keep ? '' : ' and removes the original file'}`, { target: t });
      return;
    }
    if (name === 'unzip' || name === 'zip' || name === '7z') { if (name === 'unzip' && hasFlag(splitArgs(args).flags, 'lptZ')) return; fx('write', name === 'zip' ? `Makes or updates the archive ${code(splitArgs(args).operands[0] ?? '?')}` : 'Unpacks an archive, which can replace files with the same names'); return; }
    if (name === 'logger') { fx('write', 'Writes a line to the system log'); return; }
    if (name === 'crontab') { if (!hasFlag(splitArgs(args).flags, 'l')) fx('process', "Changes the user's scheduled jobs (crontab)"); return; }

    // The network.
    if (name === 'curl' || name === 'wget' || name === 'fetch' || name === 'aria2c') {
      const sp = splitArgs(args, ['-o', '--output', '-O', '-X', '--request', '-d', '--data', '--data-raw', '--data-binary', '--data-urlencode', '-F', '--form', '-T', '--upload-file', '-H', '--header', '-u', '--user', '-A', '-e', '-b', '-c', '--output-document', '-P', '--directory-prefix', '--post-data', '--method', '-w', '--retry', '--max-time', '-m', '--connect-timeout']);
      const url = sp.operands.find((o) => /:\/\/|^\$|^"/.test(o)) ?? sp.operands[0] ?? '?';
      const method = (sp.values.get('-X') ?? sp.values.get('--request') ?? sp.values.get('--method') ?? '').replace(/['"]/g, '').toUpperCase();
      const sends = /^(POST|PUT|PATCH|DELETE)$/.test(method) || sp.flags.some((f) => /^(-d|--data|--data-raw|--data-binary|--data-urlencode|-F|--form|-T|--upload-file|--post-data|--post-file)(=|$)/.test(f));
      fx('network', sends ? `Sends data to ${code(url)}${method ? ` (${method})` : ''}` : `Downloads from ${code(url)}`, { target: url });
      const out = name === 'curl' ? sp.values.get('-o') ?? sp.values.get('--output') : sp.values.get('-O') ?? sp.values.get('--output-document');
      if (out && !/^(-|\/dev\/null|\/dev\/stdout)$/.test(out)) fx('write', `Saves what it downloads to ${code(out)}, replacing what was in it`, { target: out });
      else if ((name === 'curl' && sp.flags.some((f) => /^-[a-zA-Z]*O|^--remote-name/.test(f))) || (name !== 'curl' && !out && !sp.flags.some((f) => /^--spider$/.test(f)))) fx('write', 'Saves what it downloads to a file in the current folder, named after the address');
      return;
    }
    if (name === 'ssh') {
      const sp = splitArgs(args, ['-p', '-i', '-l', '-o', '-F', '-J', '-L', '-R', '-D', '-b', '-c', '-E', '-m', '-S', '-W', '-w']);
      const [host, ...remote] = sp.operands;
      fx('network', remote.length ? `Runs ${code(remote.join(' '))} on the machine ${code(host)} over SSH` : `Opens a shell on the machine ${code(host ?? '?')} over SSH`, { target: host });
      if (remote.length || (n.redirs || []).some((r) => r.op === '<<' || r.op === '<<-')) unknown('another-machine', `What runs on ${code(host ?? '?')} happens on that machine. Thunder lists it here and does not read its effects there.`, n, ctx);
      return;
    }
    if (['scp', 'sftp', 'ftp', 'nc', 'ncat', 'netcat', 'telnet', 'mail', 'mailx', 'sendmail', 'socat'].includes(name)) { const ops = splitArgs(args, ['-P', '-i', '-o', '-F', '-J', '-l', '-c', '-S']).operands; fx('network', name === 'scp' ? `Copies ${list(ops.slice(0, -1).map((o) => code(o))) || '?'} to ${code(ops[ops.length - 1] ?? '?')} over SSH` : /mail/.test(name) ? 'Sends an email' : `Opens a network connection (${shown})`); return; }
    if (['ping', 'dig', 'nslookup', 'host', 'traceroute', 'whois'].includes(name)) { fx('network', `Asks the network about ${code(splitArgs(args, ['-c', '-W', '-t', '-i']).operands[0] ?? '?')} (${name})`); return; }

    // Processes and the machine.
    if (name === 'kill' || name === 'pkill' || name === 'killall') {
      const sp = splitArgs(args, ['-s', '--signal']);
      if (hasFlag(sp.flags, 'lL', '--list') || sp.flags.includes('-0')) return;
      const hard = sp.flags.some((f) => /^-(9|KILL|SIGKILL)$/.test(f)) || /^(9|KILL|SIGKILL)$/.test(sp.values.get('-s') ?? sp.values.get('--signal') ?? '');
      fx('process', `Stops ${name === 'kill' ? `the process${sp.operands.length > 1 ? 'es' : ''} ${list(sp.operands.map((o) => code(o))) || '?'}` : `every process named ${list(sp.operands.map((o) => code(o))) || '?'}`}${hard ? ' at once, without letting it finish its work (signal 9)' : ''}`);
      return;
    }
    if (['systemctl', 'service', 'launchctl', 'initctl', 'rc-service', 'supervisorctl'].includes(name)) {
      const sp = splitArgs(args);
      const verb = name === 'service' ? sp.operands[1] : sp.operands[0];
      if (verb == null || SERVICE_READ.test(verb)) return;
      const unit = name === 'service' ? sp.operands[0] : sp.operands.slice(1).join(' ');
      fx('process', `Changes a service of the machine: ${verb}${unit ? ` ${code(unit)}` : ''}`);
      return;
    }
    if (['shutdown', 'reboot', 'halt', 'poweroff'].includes(name)) { fx('process', `Turns the machine off or restarts it (${name})`); return; }
    if (['mount', 'umount', 'mkfs', 'fdisk', 'parted', 'iptables', 'ufw', 'sysctl', 'useradd', 'userdel', 'usermod', 'groupadd', 'passwd', 'chpasswd', 'setenforce', 'modprobe', 'swapoff', 'swapon', 'ifconfig', 'ip', 'visudo', 'update-alternatives', 'defaults'].includes(name)) { fx('process', `Changes the machine's own settings (${shown})`); return; }
    if (name === 'open' || name === 'xdg-open' || name === 'start') { fx('process', `Opens ${code(args[0] ?? '?')} in another program`); return; }

    // Software.
    if (PACKAGE_TOOLS.has(name)) {
      const sp = splitArgs(args, ['-r', '--requirement', '-g', '-C', '--prefix', '-c', '-n', '--name']);
      const verb = name === 'pacman' ? (sp.flags.some((f) => /^-[SRU]/.test(f)) ? 'install' : null) : name === 'nix-env' ? (sp.flags.some((f) => /^-[ieu]/.test(f)) ? 'install' : null) : sp.operands[0];
      if (verb != null && INSTALL_VERBS.test(verb)) {
        fx('install', `Installs, removes, or updates software with ${name} (${shown}). This downloads code and can run the packages' own install scripts`);
        return;
      }
      if (/^(list|ls|show|info|search|view|outdated|why|audit|--version|-v|version|freeze|check|config|env|help|doctor|bin|root|prefix|whoami|ping)$/.test(verb ?? '') || (!sp.operands.length && sp.flags.every((f) => /^(-v|-V|--version|--help|-h)$/.test(f)) && sp.flags.length)) return;
      unknown('project-code', `Runs ${shown}, which runs code written in this project or its packages. Thunder has not read that code here.`, n, ctx);
      return;
    }
    if (PROJECT_RUNNERS.has(nameLit) || PROJECT_RUNNERS.has(name)) {
      if (args.length === 1 && /^(-v|-V|--version|-version|version|--help|-h)$/.test(args[0])) return;
      unknown('project-code', `Runs ${shown}, which builds or runs code of this project. Thunder has not read that code here.`, n, ctx);
      return;
    }
    if (name === 'git') {
      const sp = splitArgs(args, ['-C', '-c', '--git-dir', '--work-tree']);
      const [verb, ...rest] = sp.operands;
      const flags = args.filter((a) => /^-/.test(a));
      if (verb == null || GIT_READ.test(verb)) return;
      if (verb === 'push') { const force = flags.some((f) => /^(-f|--force|--force-with-lease.*|--mirror)$/.test(f)) || rest.some((r) => /^\+/.test(r)); fx('remote', `Uploads commits to ${code(rest[0] ?? 'the default remote')}${force ? ', replacing the history that is there (force)' : ''}`); if (force) surprise('force-push', 'medium', 'A forced push replaces the commits on the remote with the local ones. Commits other people pushed in between are gone from the branch.', n, ctx, { fix: 'Use `--force-with-lease`, which stops when the remote has commits you have not seen.' }); return; }
      if (verb === 'fetch' || verb === 'pull' || verb === 'clone') { fx('network', verb === 'clone' ? `Downloads the repository ${code(rest[0] ?? '?')} into a new folder` : verb === 'pull' ? 'Downloads new commits and merges them into the files here' : 'Downloads new commits (the files here do not change)'); return; }
      if (verb === 'clean') { if (!flags.some((f) => /^-[a-zA-Z]*n|^--dry-run$/.test(f))) fx('delete', `Deletes files git does not track${flags.some((f) => /^-[a-zA-Z]*x/.test(f)) ? ', the ignored ones too (build output, local settings)' : ''}${flags.some((f) => /^-[a-zA-Z]*d/.test(f)) ? ', and folders' : ''}`); return; }
      if (verb === 'reset' && flags.includes('--hard')) { fx('delete', 'Throws away every change to tracked files that is not committed (git reset --hard)'); return; }
      if (verb === 'checkout' && (rest.includes('.') || args.includes('--'))) { fx('delete', `Throws away changes that are not committed in ${code(rest.join(' ') || '.')}`); return; }
      if (GIT_LOCAL.test(verb)) { fx('write', `Changes the git repository here (${code(`git ${verb}${rest.length ? ` ${rest.join(' ')}` : ''}`, 80)})`); return; }
      unknown('tool-subcommand', `Runs ${shown}. Thunder does not know what this git command changes.`, n, ctx);
      return;
    }
    if (Object.hasOwn(DATABASES, name)) { unknown('database', `Runs commands on a ${DATABASES[name]} database (${shown}). Thunder reads the shell here, not what the database is asked to do.`, n, ctx); return; }
    if (name === 'aws' || name === 'az' || name === 'gcloud' || name === 'gsutil' || name === 'doctl') {
      const ops = splitArgs(args).operands;
      const readOnly = name === 'aws' ? /^(describe|list|get|head|ls|wait|help)/.test(ops[1] ?? '') && !/^get-login/.test(ops[1] ?? '') : name === 'gsutil' ? /^(ls|cat|stat|du|version|hash)$/.test(ops[0] ?? '') : ops.some((o) => /^(show|list|describe|version|info|get-value|exists)$/.test(o)) || /^list-/.test(ops[ops.length - 1] ?? '');
      if (readOnly) return;
      fx('remote', `Changes cloud resources or signs in (${shown})`);
      return;
    }
    if (Object.hasOwn(REMOTE_TOOLS, name)) {
      const t = REMOTE_TOOLS[name];
      const ops = splitArgs(args, ['-n', '--namespace', '-f', '--file', '--context', '-H', '--host', '-p', '--project-name', '-chdir', '-R', '--repo']).operands;
      const compose = (name === 'docker' || name === 'podman') && ops[0] === 'compose';
      const verb = compose ? ops[1] : ops[0];
      if (verb == null) return;
      if (name === 'gh') {
        const sends = args.some((a) => /^(-X|--method|-f|-F|--field|--raw-field|--input)$/.test(a));
        if (/^(view|list|status|diff|checks|watch)$/.test(ops[1] ?? '') || (verb === 'api' && !sends) || (verb === 'auth' && ops[1] === 'status')) return;
      } else if ((compose ? REMOTE_TOOLS['docker-compose'].read : t.read).test(verb)) return;
      if (name === 'kubectl' && /^(config|auth|rollout)$/.test(verb) && /^(view|current-context|get-contexts|can-i|status|history)$/.test(ops[1] ?? '')) return;
      const runsCode = name === 'docker-compose' || compose ? /^(up|run|exec|build)$/.test(verb) : (name === 'docker' || name === 'podman') && /^(build|run|exec)$/.test(verb);
      if (runsCode) unknown('project-code', `Runs ${shown}, which builds or runs code in a container. Thunder has not read that code here.`, n, ctx);
      fx('remote', `Changes ${compose ? 'Docker Compose' : t.what} (${shown})`);
      return;
    }

    // Other programs and other languages.
    if (SHELLS.has(name) || Object.hasOwn(OTHER_LANGUAGES, name)) {
      const lang = SHELLS.has(name) ? 'shell' : OTHER_LANGUAGES[name];
      const sp = splitArgs(args, ['-c', '-e', '-m', '-o', '-O']);
      const inline = sp.values.get('-c') ?? sp.values.get('-e');
      const here = (n.redirs || []).find((r) => (r.op === '<<' || r.op === '<<-') && r.body != null);
      if (args.some((a) => wordParts(a).parts.some((p) => p.kind === 'cmd' && /^\s*(curl|wget)\b/.test(p.text)))) { downloadAndRun(n, ctx); return; }
      if (args.length === 1 && /^(-v|-V|--version|--help)$/.test(args[0])) return;
      if (lang === 'shell' && inline != null) {
        const text = literalOf(inline);
        if (text != null) nested(text, n, ctx, null, 'brackets'); else unknown('command-from-a-value', `Runs shell commands built from values (${code(inline, 60)}), so Thunder cannot say what runs.`, n, ctx);
        return;
      }
      if (lang === 'shell' && here && !sp.operands.length) { const body = here.body.replace(/\n?[^\n]*\n?$/, ''); nested(body, n, ctx, null, 'brackets', true); return; }
      if (inline != null || here) { unknown('another-language', `Runs ${lang} code written inside this script. Thunder reads the shell here, not the ${lang}.`, n, ctx); return; }
      if (sp.operands.length || sp.values.has('-m')) { unknown('another-file', `Runs ${code(sp.operands[0] ?? `-m ${sp.values.get('-m')}`)} with ${name}. Thunder has not read that file here.`, n, ctx); return; }
      if (ctx.pipedInto) return; // handled by the pipeline it is in
      unknown('another-language', `Starts ${name} and gives it what the script receives on standard input.`, n, ctx);
      return;
    }
    if (/\//.test(nameLit) || /\.(sh|bash|py|rb|pl|js|mjs|ts|php)$/.test(nameLit)) { unknown('another-file', `Runs the program ${code(nameLit)}${args.length ? ` with ${list(args.map((a) => code(a, 40)))}` : ''}. Thunder has not read that file here.`, n, ctx); return; }
    if (!/^[A-Za-z_][\w.+:@-]*$/.test(name)) { unknown('not-read', 'Thunder could not read this line as a command, so it says nothing about it.', n, ctx); return; }
    unknown('unknown-command', `Runs ${shown}. Thunder does not know what ${code(name)} changes.${loadsFiles ? ' It may be a function from a file this script loads.' : ''}`, n, ctx);
  };

  const downloadAndRun = (n, ctx, listed = false) => {
    if (!listed) effect('network', 'Downloads code from the network and runs it', n, ctx);
    surprise('download-and-run', 'high', 'Downloads code from the network and runs it straight away. Nobody reads it first, and what it does can change on the server from one run to the next.', n, ctx, { fix: 'Download it to a file, check it (read it, or compare its checksum with a published one), then run the file.' });
    unknown('downloaded-code', 'The code that is downloaded and run is not in this file, so Thunder cannot say what it changes.', n, ctx);
  };

  /** A command with its wrappers taken off, and what the wrappers themselves do. */
  const run = (words, n, ctx, notes = []) => {
    const u = stripWrappers(words);
    const more = [];
    for (const { name, w, rest } of u.wrappers) {
      if (w.privilege) effect('privilege', `Runs ${code(rest.join(' ') || name)} with administrator rights (${name})`, n, ctx);
      if (name === 'exec' && rest.length) effect('process', `Replaces this script with ${code(rest.join(' '))}: nothing after this line runs`, n, ctx);
      if (name === 'nohup') more.push('keeps running after the script ends');
      if (w.input) more.push('once for each line of its input');
    }
    if (!u.words.length) return;
    command(u.words, n, ctx, [...notes, ...more]);
    const name = literalOf(u.words[0])?.replace(/^.*\//, '');
    if (u.wrappers.some((x) => x.w.input) && name != null && !PURE.has(name) && name !== 'rm') unknown('names-from-input', `${code(u.words.join(' '))} is run on names that come from its input. Thunder cannot see those names.`, n, ctx);
  };

  /** The shell or other language a command starts with no file to run, so it runs what it is given on its input. */
  const isInterpreter = (n) => {
    if (n?.type !== 'simple') return null;
    const [first, ...args] = stripWrappers(n.words).words;
    const name = literalOf(first ?? '')?.replace(/^.*\//, '');
    if (name == null || !(SHELLS.has(name) || Object.hasOwn(OTHER_LANGUAGES, name))) return null;
    return args.some((a) => !/^-/.test(a)) || args.some((a) => /^-[a-zA-Z]*[ce]$/.test(a)) ? null : name;
  };
  const firstName = (n) => (n?.type === 'simple' ? literalOf(n.words[0] ?? '')?.replace(/^.*\//, '') ?? null : null);

  const simple = (n, ctx) => {
    nestedIn([...n.words, ...n.assigns.map((a) => a.slice(a.indexOf('=') + 1)), ...(n.redirs || []).map((r) => (r.op === '<<' || r.op === '<<-' ? '' : r.target ?? ''))], n, ctx);
    redirects(n, ctx);
    for (const a of n.assigns) {
      const m = ASSIGN.exec(a);
      if (m && /^(PATH|LD_LIBRARY_PATH|LD_PRELOAD|DYLD_LIBRARY_PATH|IFS)$/.test(m[1]) && !n.words.length) effect('environment', m[1] === 'IFS' ? 'Changes how values are split into words from here on (IFS)' : `Changes where programs are looked for from here on (${m[1]})`, n, ctx);
    }
    if (!n.words.length) return;
    const name = literalOf(n.words[0]);
    if (name === '[[') return;
    // local x=$(cmd): the exit code is local's, which is always 0.
    if (name != null && DECLARE.has(name)) {
      for (const a of n.words.slice(1)) {
        const m = ASSIGN.exec(a);
        const sub = m ? wordParts(m[4]).parts.find((p) => p.kind === 'cmd') : null;
        if (sub) surprise('lost-exit-code', 'low', `When ${code(sub.text, 60)} fails, nothing notices: the exit code that counts is the one of \`${name}\`, which is always 0. \`set -e\` does not stop here either.`, n, ctx, { fix: `Use two lines: ${code(`${name} ${m[1]}`)} and then ${code(`${m[1]}=$(${sub.text})`, 70)}.`, key: m[1] });
      }
    }
    if (['exit', 'return', 'shift', 'break', 'continue'].includes(name ?? '')) { /* a number */ } else if (name !== '[' && name !== 'test') unquoted(DECLARE.has(name ?? '') ? n.words.slice(1).filter((w) => !ASSIGN.test(w)) : n.words.slice(1), name ?? '', n, ctx);
    else unquoted(n.words.slice(1), name, n, ctx);
    run(n.words, n, ctx);
    // sort f > f: the shell empties f before sort opens it.
    overwritten([n], n, ctx);
  };

  const overwritten = (cmds, n, ctx) => {
    const outs = cmds.flatMap((c) => (c.redirs || []).filter((r) => r.op === '>' || r.op === '>|').map((r) => r.target)).filter((t) => t && !FILE_SINK.test(t));
    if (!outs.length) return;
    const strip = (w) => literalOf(w) ?? w;
    for (const c of cmds) {
      if (c.type !== 'simple') continue;
      const name = firstName(c);
      if (name == null || ['echo', 'printf', 'tee', 'mkdir', 'touch'].includes(name)) continue;
      for (const w of c.words.slice(1)) {
        if (/^-/.test(w)) continue;
        const hit = outs.find((t) => strip(t) === strip(w));
        if (hit) surprise('reads-and-replaces-same-file', 'high', `${code(hit)} is read and written by the same line. The shell empties the file before ${code(name)} opens it, so the file ends up empty or cut short.`, n, ctx, { fix: `Write to a new file and move it into place: ${code(`… > ${strip(hit)}.tmp && mv ${strip(hit)}.tmp ${strip(hit)}`)}.`, key: hit });
      }
    }
  };

  const walk = (n, ctx) => {
    switch (n.type) {
      case 'simple': simple(n, ctx); return;
      case 'function': walkList(n.body, { ...ctx, fn: n.name, conditional: true, full: new Set(), checked: false, asCondition: false }); return;
      case 'andor': {
        // Each part but the last is a condition: `set -e` does not act on it.
        let full = ctx.full;
        const parts = [{ op: null, node: n.first }, ...n.rest];
        parts.forEach((p, i) => {
          const isLast = i === parts.length - 1;
          walk(p.node, { ...ctx, full, checked: true, asCondition: !isLast || ctx.asCondition, conditional: ctx.conditional || i > 0 });
          const next = parts[i + 1];
          if (next) { const f = testFacts(p.node); const add = next.op === '&&' ? f.full : f.empty; full = add.length ? new Set([...full, ...add]) : full; }
        });
        return;
      }
      case 'pipeline': {
        redirects(n, ctx);
        n.cmds.forEach((c, i) => {
          const lang = i > 0 ? isInterpreter(c) : null;
          if (lang) {
            const fromNet = n.cmds.slice(0, i).some((u) => DOWNLOADERS.has(firstName(u) ?? '') || (u.type === 'simple' && u.words.some((w) => DOWNLOADERS.has(w))));
            if (fromNet) { for (const u of n.cmds.slice(0, i)) walk(u, { ...ctx, checked: true }); downloadAndRun(n, ctx, true); }
            else unknown('piped-code', `Runs whatever the commands before it print, as ${SHELLS.has(lang) ? 'shell commands' : `${OTHER_LANGUAGES[lang]} code`}. Thunder cannot see that text.`, c, ctx);
          }
        });
        if (n.cmds.some((c, i) => i > 0 && isInterpreter(c) && n.cmds.slice(0, i).some((u) => DOWNLOADERS.has(firstName(u) ?? '') || (u.type === 'simple' && u.words.some((w) => DOWNLOADERS.has(w)))))) return;
        n.cmds.forEach((c, i) => walk(c, { ...ctx, checked: true, asCondition: ctx.asCondition || n.negate, pipedInto: i > 0 }));
        overwritten(n.cmds, n, ctx);
        return;
      }
      case 'subshell': redirects(n, ctx); walkList(n.body, { ...ctx, checked: false, scope: ctx.scope ?? 'brackets' }); return;
      case 'group': redirects(n, ctx); walkList(n.body, { ...ctx, checked: false }); return;
      case 'if': {
        redirects(n, ctx);
        for (const c of n.clauses) {
          walkList(c.cond, { ...ctx, asCondition: true, checked: true });
          const f = c.cond.length === 1 ? testFacts(c.cond[0]) : { full: [] };
          walkList(c.body, { ...ctx, conditional: true, checked: false, asCondition: false, full: f.full.length ? new Set([...ctx.full, ...f.full]) : ctx.full });
        }
        // else, after a single `if [ -z "$X" ]`: X is not empty there.
        const elseFull = n.clauses.length === 1 && n.clauses[0].cond.length === 1 ? testFacts(n.clauses[0].cond[0]).empty : [];
        if (n.otherwise) walkList(n.otherwise, { ...ctx, conditional: true, checked: false, asCondition: false, full: elseFull.length ? new Set([...ctx.full, ...elseFull]) : ctx.full });
        return;
      }
      case 'while': redirects(n, ctx); walkList(n.cond, { ...ctx, asCondition: true, checked: true, conditional: true }); walkList(n.body, { ...ctx, conditional: true, checked: false, asCondition: false }); return;
      case 'for': {
        redirects(n, ctx);
        if (n.items) {
          nestedIn(n.items, n, ctx);
          unquoted(n.items, 'for', n, ctx, true);
          const globs = n.items.filter((w) => wordParts(w).parts.some((p) => p.kind === 'glob'));
          const body = ctx.text.slice(n.at, n.end);
          const tested = new RegExp(`-[edfrsL]\\s+"?\\$\\{?${n.name}\\b`).test(body);
          if (globs.length && !nullglob && !tested) surprise('pattern-matches-nothing', 'low', `When no file matches ${list(globs.map((g) => code(g)))}, the loop still runs once, with ${code(n.name)} set to the pattern itself as text.`, n, ctx, { fix: `Start the loop body with ${code(`[ -e "$${n.name}" ] || continue`)}, or in Bash turn on ${code('shopt -s nullglob')} before the loop.`, code: codeOf(n, ctx) });
        }
        walkList(n.body, { ...ctx, conditional: true, checked: false, asCondition: false });
        return;
      }
      case 'case': redirects(n, ctx); nestedIn([n.word], n, ctx); for (const a of n.arms) walkList(a.body, { ...ctx, conditional: true, checked: false, asCondition: false }); return;
      case 'coproc': unknown('coprocess', 'Starts a command that runs alongside the script (coproc). Thunder does not read these yet.', n, ctx); return;
      default: return;
    }
  };

  function walkList(nodes, ctx) {
    (nodes || []).forEach((n, i) => {
      const abs = ctx.base == null ? null : ctx.base + n.at;
      // cd with nothing checking it, while the script carries on after a failure.
      if (n.type === 'simple' && literalOf(n.words[0] ?? '') === 'cd' && n.words.length > 1 && n.words[1] !== '-' && !ctx.checked && !ctx.asCondition && abs != null && stateAt('e', abs) === 'off' && i < nodes.length - 1) {
        const later = nodes.slice(i + 1).find((m) => m.type === 'simple' && literalOf(m.words[0] ?? '') === 'rm' && m.words.slice(1).some((w) => !/^-/.test(w) && !/^["']?(\/|~|\$)/.test(w)));
        surprise('cd-not-checked', later ? 'high' : 'medium', `When the folder ${code(n.words[n.words.length - 1])} is missing, \`cd\` fails and the script carries on in the folder it was already in.${later ? ` Line ${lineOf(later, ctx)} then deletes files there (${code(codeOf(later, ctx), 60)}).` : ' The lines after it then work on the wrong folder.'}`, n, ctx, { fix: `Write ${code(`${codeOf(n, ctx)} || exit 1`)}.` });
      }
      // A function of this file used as a condition, while set -e is on.
      if (abs != null && stateAt('e', abs) === 'on') {
        const conds = n.type === 'andor' ? [n.first, ...n.rest.slice(0, -1).map((r) => r.node)] : n.type === 'if' ? n.clauses.flatMap((c) => c.cond) : n.type === 'while' ? n.cond : n.type === 'pipeline' && n.negate ? n.cmds : [];
        for (const c of conds) {
          const f = firstName(c);
          if (f && fns.has(f) && !dies.has(f) && fns.get(f).body.length > 1) surprise('errexit-off-inside-condition', 'medium', `${code(f)} is used here as a condition, and inside a condition \`set -e\` is switched off. A command that fails in the middle of ${code(f)} does not stop it: its remaining lines still run.`, c, ctx, { fix: `Inside ${code(f)}, end each command that must work with ${code('|| return 1')}.`, key: f });
        }
        // if [ $? -ne 0 ] right after a command: the script has already stopped.
        const prev = nodes[i - 1];
        const test = n.type === 'if' ? n.clauses[0]?.cond[0] : n.type === 'andor' ? n.first : null;
        if (prev && (prev.type === 'simple' || (prev.type === 'pipeline' && !prev.negate)) && !prev.background && prev.words?.[0] !== 'set' && test?.type === 'simple' && ['[', '[[', 'test'].includes(test.words[0]) && test.words.some((w) => /^"?\$\?"?$/.test(w)) && stateAt('e', ctx.base + prev.at) === 'on') {
          surprise('check-never-sees-a-failure', 'medium', `\`set -e\` is on, so when line ${lineOf(prev, ctx)} fails the script stops there. This check of \`$?\` never sees a failure.`, n, ctx, { fix: `Put the command in the condition: ${code(`if ! ${codeOf(prev, ctx)}; then …`, 80)}.` });
        }
      }
      walk(n, ctx);
      if (n.background) effect('process', `Starts ${code(codeOf(n, ctx).replace(/\s*&\s*$/, ''))} in the background and goes on without waiting for it`, n, ctx);
    });
  }

  if (dialect === 'fish' || (dialect && !SHELLS.has(dialect))) {
    notUnderstood.push({ reason: 'another-language', says: `The first line names ${code(dialect)}, which is not Bash or a POSIX shell. Thunder did not read this file.`, line: 1, code: src.split('\n')[0].slice(0, 200), conditional: false });
  } else {
    walkList(top, { text: src, base: 0, line: null, fn: null, conditional: false, checked: false, asCondition: false, full: new Set(), depth: 0, via: null });

    // Functions nobody in this file calls.
    for (const e of [...effects, ...notUnderstood]) if (e.in && !calls.has(e.in) && !calledLate.has(e.in)) e.neverCalledHere = true;

    // The settings that decide what happens after a failure.
    const risky = effects.some((e) => ['delete', 'remote', 'install', 'privilege'].includes(e.kind));
    const hasCode = top.length > 0;
    if (hasCode && settings.errexit.state === 'off') surprises.push({ rule: 'carries-on-after-failure', severity: risky ? 'medium' : 'low', line: 1, code: '', says: 'When a command fails, the script carries on with the next line (`set -e` is not on). Later lines then run on top of a step that did not work.', fix: `Add ${code(dialect === 'sh' || dialect === 'dash' || dialect === 'ash' ? 'set -eu' : 'set -euo pipefail')} near the top, or end each command that must work with ${code('|| exit 1')}.` });
    if (hasCode && settings.errexit.where === 'shebang') surprises.push({ rule: 'option-only-on-first-line', severity: 'low', line: 1, code: src.split('\n')[0].slice(0, 200), says: `The options are written on the \`#!\` line only. They are lost when the script is started as ${code(`${dialect ?? 'bash'} ${file ? file.split(/[\\/]/).pop() : 'script.sh'}`)}.`, fix: `Add a line ${code(`set -${bangFlags.replace(/[^eux]/g, '') || 'e'}`)} under the first line.` });
    if (hasCode && settings.nounset.state === 'off') surprises.push({ rule: 'missing-name-is-empty', severity: 'low', line: 1, code: '', says: 'A name that is misspelled or was never set is read as empty text, with no error (`set -u` is not on).', fix: `Add ${code('set -u')} near the top, and write ${code('${NAME:-}')} where empty is fine.` });
    if (pipelines.length && settings.pipefail.state === 'off' && !['sh', 'dash', 'ash'].includes(dialect ?? '')) {
      const lines = [...new Set(pipelines.map((p) => lineAt(p.at)))];
      surprises.push({ rule: 'pipeline-hides-failure', severity: 'low', line: lines[0], code: src.slice(pipelines[0].at, pipelines[0].end).split('\n')[0].slice(0, 200), says: `In a pipeline (\`a | b\`) only the last command's failure counts (\`set -o pipefail\` is not on). ${lines.length === 1 ? 'There is 1 pipeline, on line' : `There are ${lines.length} pipelines, on lines`} ${lines.slice(0, 8).join(', ')}${lines.length > 8 ? ', …' : ''}.`, fix: `Add ${code('set -o pipefail')} near the top (Bash, zsh, ksh).` });
    }
  }

  const rank = (s) => SEVERITIES.indexOf(s.severity);
  for (const s of surprises) delete s.key;
  effects.sort((a, b) => a.line - b.line);
  notUnderstood.sort((a, b) => a.line - b.line);
  surprises.sort((a, b) => rank(a) - rank(b) || a.line - b.line);
  const counts = { effects: effects.length, surprises: surprises.length, notUnderstood: notUnderstood.length, high: 0, medium: 0, low: 0 };
  for (const s of surprises) counts[s.severity]++;
  return { schema: SHELL_EFFECTS_SCHEMA, file, dialect: dialect ?? 'unknown', settings, effects, surprises, notUnderstood, counts };
}

// ── In plain words ────────────────────────────────────────────────────────────────────────────────────

const KIND_TITLES = [
  ['delete', 'Deletes'],
  ['write', 'Writes or changes files'],
  ['permission', 'Changes who may use files'],
  ['network', 'Uses the network'],
  ['remote', 'Changes other machines and services'],
  ['install', 'Installs or removes software'],
  ['process', 'Starts, stops, or changes programs and the machine'],
  ['privilege', 'Asks for administrator rights'],
  ['environment', 'Changes settings for the lines after it'],
  ['exit', 'How it ends'],
];
const SETTING_WORDS = { errexit: ['Stops at the first command that fails', 'set -e'], nounset: ['Treats a name that is not set as a mistake', 'set -u'], pipefail: ['A pipeline fails when any command in it fails', 'set -o pipefail'] };

/** The report as text. `color` is optional: { bold, dim, red, yellow, green }. */
export function renderShellEffects(result, { color } = {}) {
  const c = color ?? { bold: (s) => s, dim: (s) => s, red: (s) => s, yellow: (s) => s, green: (s) => s };
  const out = [];
  const name = result.file || 'script';
  const { counts } = result;
  out.push(c.bold(`${name} · what it changes, and what to check before you run or change it`));
  out.push(c.dim('Read from the text by Thunder. The script was not run. No AI.'));
  if (result.dialect === 'zsh' || result.dialect === 'ksh') out.push(c.dim(`The first line names ${result.dialect}. Thunder reads it with the rules of Bash, so syntax only ${result.dialect} has may be misread.`));
  out.push('');
  const at = (x) => `line ${x.line}`;
  const tail = (x) => `${x.in ? `  in ${x.in}()${x.neverCalledHere ? ', which this file never calls' : ''}` : ''}${x.via ? `  in ${x.via}` : ''}`;

  if (counts.surprises) {
    const parts = SEVERITIES.filter((s) => counts[s]).map((s) => `${counts[s]} ${s}`);
    out.push(c.bold(`Check first (${parts.join(', ')})`));
    for (const s of result.surprises) {
      const mark = s.severity === 'high' ? c.red('✗') : s.severity === 'medium' ? c.yellow('!') : c.dim('·');
      out.push(`  ${mark} ${at(s)}  ${s.severity}  ${s.rule}${s.in ? `  in ${s.in}()` : ''}`);
      if (s.code) out.push(`      ${c.dim(s.code)}`);
      out.push(`      ${s.says}`);
      if (s.fix) out.push(`      → ${s.fix}`);
    }
  } else out.push(`${c.green('✓')} Nothing to check first: none of the ${RULES.length} surprises Thunder looks for is in this script.`);
  out.push('');

  if (counts.effects) {
    out.push(c.bold(`What it changes (${counts.effects})`));
    for (const [kind, title] of KIND_TITLES) {
      const es = result.effects.filter((e) => e.kind === kind);
      if (!es.length) continue;
      out.push(`  ${title}`);
      for (const e of es) out.push(`    ${at(e)}  ${e.says}${e.conditional && !e.in ? '  (not on every run)' : ''}${tail(e)}`);
    }
  } else out.push('What it changes: nothing Thunder knows of.');
  out.push('');

  out.push(c.bold('When a command fails'));
  for (const [key, [words, flag]] of Object.entries(SETTING_WORDS)) {
    const s = result.settings[key];
    out.push(`  ${s.state === 'on' ? c.green('✓') : s.state === 'part' ? c.yellow('!') : c.dim('·')} ${words}: ${s.state === 'on' ? `yes (\`${flag}\`, line ${s.line})` : s.state === 'part' ? `only in part (\`${flag}\` on line ${s.line} is ${s.where === 'shebang' ? 'on the first line only' : 'turned on or off along the way'})` : `no (\`${flag}\` is not on)`}`);
  }
  out.push('');

  if (counts.notUnderstood) {
    out.push(c.bold(`Not understood (${counts.notUnderstood}): Thunder cannot say what these change`));
    for (const u of result.notUnderstood) {
      out.push(`  ? ${at(u)}  ${c.dim(u.code)}${tail(u)}`);
      out.push(`      ${u.says}`);
    }
  } else out.push(`${c.green('✓')} Every command in this script is one Thunder knows.`);
  return out.join('\n');
}

/** Every surprise Thunder looks for, with what it means. */
export const RULES = [
  ['empty-value-delete', 'A delete whose target becomes `/`, the home folder, the current folder, or another folder when a value in it is empty.'],
  ['wide-delete', 'A delete written to cover the top of the disk, the home folder, or the whole current folder.'],
  ['download-and-run', 'Code downloaded from the network and run without being saved or checked.'],
  ['reads-and-replaces-same-file', 'A file read and replaced by the same line, which empties it first.'],
  ['cd-not-checked', 'A `cd` that can fail without stopping the script, so later lines run in the wrong folder.'],
  ['errexit-off-inside-condition', 'A function used as a condition while `set -e` is on: `set -e` does not act inside it.'],
  ['check-never-sees-a-failure', 'A check of `$?` after a command that `set -e` has already stopped the script on.'],
  ['everyone-can-write', 'A `chmod` that lets every user on the machine change a file.'],
  ['force-push', 'A forced `git push`, which replaces history on the remote.'],
  ['unquoted-value', 'A value used without double quotes, so it is split at spaces and matched against file names.'],
  ['lost-exit-code', 'A failure hidden by `local`, `export`, `readonly`, or `declare` on the same line.'],
  ['pattern-matches-nothing', 'A loop over a file pattern that runs once with the pattern as text when nothing matches.'],
  ['carries-on-after-failure', 'No `set -e`: the script goes on after a command fails.'],
  ['option-only-on-first-line', 'Options written on the `#!` line only, lost when the script is started through its shell.'],
  ['missing-name-is-empty', 'No `set -u`: a misspelled or missing name is read as empty.'],
  ['pipeline-hides-failure', 'No `set -o pipefail`: only the last command of a pipeline can fail it.'],
];
