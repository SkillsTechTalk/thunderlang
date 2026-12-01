// Which version of its language a file is written in, and what that changes (docs/language-versions.md).
//
// Thunder reads every version. Most code means the same in all of them and is read without asking. Where the same text
// means different things in different versions, Thunder decides from evidence (what the person said, the project's own
// files, syntax only some versions have) and, with no evidence, says each meaning instead of picking one.

const num = (v) => String(v).split('.').map((x) => parseInt(x, 10) || 0);
/** -1, 0, or 1: how version a compares with b ("3.9" is before "3.14"). */
export function compareVersions(a, b) {
  const x = num(a), y = num(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d < 0 ? -1 : 1; }
  return 0;
}

/** Releases Thunder is checked against: the oldest it has been checked on, and the newest (November 2026). */
export const KNOWN_VERSIONS = {
  python: { oldest: '2.7', newest: '3.15' }, javascript: { oldest: '3', newest: '2026' }, typescript: { oldest: '2.0', newest: '7.0' },
  go: { oldest: '1.0', newest: '1.27' }, rust: { oldest: '2015', newest: '2024' }, java: { oldest: '1.4', newest: '27' },
  csharp: { oldest: '1', newest: '15' }, kotlin: { oldest: '1.0', newest: '2.4' }, php: { oldest: '4', newest: '8.6' }, ruby: { oldest: '1.8', newest: '4.0' },
};

// Syntax only some versions have: [from, before, the pattern in code (texts and comments blanked), what it is].
const MARKS = { __proto__: null,
  python: [
    [null, '3', /^\s*print\s+(?!(?:in|is|and|or|if|not\s+in)\b)[\w\"'`]/, 'a print statement'],
    [null, '3', /^\s*print\s*>>\s*[\w.]+\s*,/, 'print to a file'],
    [null, '3', /^\s*raise\s+[\w.]+\s*,/, 'raise with a comma'],
    [null, '3', /^\s*except\s*\([^()]*\)\s*,\s*[A-Za-z_]\w*\s*:/, 'except with a comma and a name'],
    [null, '3', /<>/, 'the <> sign'],
    [null, '3', /^\s*exec\s+(?!(?:in|is|and|or|if|not\s+in)\b)[\w\"']/, 'an exec statement'],
    [null, '3', /(?<![\w.])0(?=[0-7]*[1-7])[0-7]+\b(?!\.)/, 'an octal number written 0…'],
    [null, '3', /(?<![\w.])\d+[lL]\b/, 'a long number (10L)'],
    [null, '3', /^\s*def\s+\w+\s*\((?:[^()]*,)?\s*\(/, 'an input that is a tuple'],
    ['3', null, /^\s*nonlocal\s+\w/, 'nonlocal'],
    ['3', null, /^\s*def\s+\w+\s*\(.*\)\s*->/, 'an answer type (->)'],
    ['3', null, /^\s*raise\b.+\bfrom\b/, 'raise … from'],
    ['3.5', null, /^\s*async\s+def\b|\bawait\s+\w/, 'async def'],
    ['3.8', null, /\(\s*[A-Za-z_]\w*\s*:=/, 'the := sign'],
    ['3.10', null, /^\s*match\s+[^=:]+:\s*$/, 'match'],
    ['3.11', null, /^\s*except\s*\*/, 'except*'],
    ['3.12', null, /^\s*(?:async\s+)?(?:def|class)\s+\w+\s*\[|^\s*type\s+\w+(?:\s*\[[^\]]*\])?\s*=/, 'type parameters'],
    ['3.14', null, /(?<![\w.])(?:[tT][rR]?|[rR][tT])(?="|')/, 'a t-string'],
  ],
  php: [
    [null, '7', /=\s*&\s*new\b/, '=& new'],
    [null, '8', /(?<!->|::|function )\beach\s*\(\s*\$/, 'each()'],
    [null, '8', /\bcreate_function\s*\(/, 'create_function()'],
    [null, '8', /\bfunction\s+__autoload\s*\(/, '__autoload()'],
    ['7', null, /<=>|\?\?(?!=)/, '<=> or ??'],
    ['7.4', null, /\?\?=|\bfn\s*\(/, '??= or fn()'],
    ['8', null, /\?->|\bmatch\s*\([^)]*\)\s*\{|#\[\s*\w/, 'match, ?->, or #[…]'],
    ['8.1', null, /^\s*(?:final\s+)?enum\s+\w+|\breadonly\s+(?:\??[\w\\|]+\s+)?\$/, 'enum or readonly'],
    ['8.4', null, /\b(?:public|private|protected)\s*\(set\)/, 'private(set)'],
    ['8.5', null, /\|>/, 'the |> sign'],
  ],
  go: [
    ['1.18', null, /^\s*func\s+(?:\([^)]*\)\s*)?\w+\s*\[\s*\w+[^\]]*\]\s*\(|^\s*type\s+\w+\s*\[\s*\w+\s+[\w~]/, 'type parameters'],
    ['1.22', null, /\bfor\s+(?:\w+\s*:=\s*)?range\s+\d+\s*\{/, 'range over a number'],
  ],
};

const HASH = new Set(['python', 'ruby', 'php', 'shell', 'r']);
/** The code with comments and the insides of texts blanked; every line keeps its number and its length. */
export function blankTexts(source, language) {
  const s = String(source ?? ''), py = language === 'python', go = language === 'go';
  let out = '', i = 0, from = 0; // (from: where the code not yet copied starts)
  const blank = (to) => { const t = s.slice(i, to); out += s.slice(from, i) + (t.includes('\n') ? t.replace(/[^\n]/g, ' ') : ' '.repeat(t.length)); i = from = to; };
  const endOf = (n) => (n < 0 ? s.length : n);
  while (i < s.length) {
    const code = s.charCodeAt(i);
    if (code !== 35 && code !== 47 && code !== 34 && code !== 39 && code !== 96) { i++; continue; } // # / " ' `
    const c = s[i];
    if (c === '#' && HASH.has(language) && !(language === 'php' && s[i + 1] === '[')) { blank(endOf(s.indexOf('\n', i))); continue; }
    if (!py && s.startsWith('//', i)) { blank(endOf(s.indexOf('\n', i))); continue; }
    if (!py && s.startsWith('/*', i)) { const e = s.indexOf('*/', i + 2); blank(e < 0 ? s.length : e + 2); continue; }
    if (c === '"' || c === "'" || (c === '`' && go)) {
      const q = py && s.startsWith(c.repeat(3), i) ? c.repeat(3) : c;
      let j = i + q.length;
      while (j < s.length && !s.startsWith(q, j)) { if (q.length === 1 && s[j] === '\n' && language !== 'php' && c !== '`') break; j += s[j] === '\\' && c !== '`' ? 2 : 1; }
      const closed = s.startsWith(q, j);
      i += q.length; blank(Math.min(j, s.length)); if (closed) i += q.length;
      continue;
    }
    i++;
  }
  return out + s.slice(from);
}

// (Most lines hold no mark of a version: one look at all of them together says so.)
const ANY_MARK = { __proto__: null };
for (const [language, marks] of Object.entries(MARKS)) ANY_MARK[language] = new RegExp(marks.map(([, , re]) => `(?:${re.source})`).join('|'), marks.some(([, , re]) => re.flags.includes('i')) ? 'i' : '');

/**
 * The versions a file can be, with the reasons. `said` is a version a person gave; `project` is what the project's
 * files say for this language ({ atLeast, before, from }, see projectVersions).
 * Gives { atLeast, before, because: [{ says, line? }], conflict } or null when nothing narrows it.
 */
export function versionOf(source, language, { said = null, project = null } = {}) {
  const because = [];
  let atLeast = null, before = null;
  const narrow = (a, b, why) => {
    if (a && (!atLeast || compareVersions(a, atLeast) > 0)) atLeast = a;
    if (b && (!before || compareVersions(b, before) < 0)) before = b;
    because.push(why);
  };
  if (said) return { atLeast: String(said), before: null, exact: String(said), because: [{ says: `You said ${said}` }], conflict: false };
  const lines = MARKS[language] ? blankTexts(source, language).split('\n') : [];
  const seen = new Set();
  lines.forEach((text, i) => {
    if (!ANY_MARK[language].test(text)) return;
    for (const [from, until, re, what] of MARKS[language]) if (!seen.has(what) && re.test(text)) { seen.add(what); narrow(from, until, { says: what, line: i + 1 }); }
  });
  // Syntax says what the file is; a project's setting fills in what syntax leaves open, when the two agree.
  if (project && (project.atLeast || project.before)) {
    const fits = !(project.atLeast && before && compareVersions(project.atLeast, before) >= 0) && !(project.before && atLeast && compareVersions(project.before, atLeast) <= 0);
    if (fits) narrow(project.atLeast, project.before, { says: project.from });
    else because.push({ says: `${project.from} says otherwise, but this file's own syntax does not fit it` });
  }
  if (!because.length) return null;
  const conflict = !!(atLeast && before && compareVersions(atLeast, before) >= 0);
  return conflict ? { atLeast: null, before: null, because, conflict } : { atLeast, before, because, conflict };
}

/** True: every version it can be is v or newer. False: every one is older. Null: not known. */
export function isAtLeast(version, v) {
  if (!version) return null;
  if (version.exact) return compareVersions(version.exact, v) >= 0;
  if (version.atLeast && compareVersions(version.atLeast, v) >= 0) return true;
  if (version.before && compareVersions(version.before, v) <= 0) return false;
  return null;
}

// ── What a project's own files say ──────────────────────────────────────────────────────────────────────────────
/** The smallest version a requirement allows, and the one it stays under (">=3.9,<4", "^8.1", "~> 3.2"). */
export function requirement(text) {
  let atLeast = null, before = null;
  const t = String(text ?? '').trim();
  if (!t || /\|\|?|\bor\b/.test(t)) { // either of several: only the smallest lower bound is certain
    const all = t.split(/\|\|?/).map((x) => requirement(x)).filter((x) => x);
    if (!t || all.some((x) => !x.atLeast) || !all.length) return null;
    return { atLeast: all.map((x) => x.atLeast).sort(compareVersions)[0], before: null };
  }
  for (const m of t.matchAll(/(>=|<=|===?|!=|~=|~>|>|<|\^|~)?\s*v?(\d+(?:\.\d+)*)(\.\*)?/g)) {
    const [, op, v, star] = m;
    const parts = num(v);
    const next = (k) => [...parts.slice(0, k), parts[k] + 1].join('.');
    if (op === '>=' || op === '>') atLeast = v;
    else if (op === '<') before = v;
    else if (op === '<=' || op === '!=') continue;
    else if (op === '^') { atLeast = v; before = next(0); }
    else if (op === '~=' || op === '~>') { atLeast = v; before = next(Math.max(0, parts.length - 2)); }
    else if (op === '~') { atLeast = v; before = next(Math.min(1, parts.length - 1)); }
    else { atLeast = v; before = star || parts.length < 3 ? next(parts.length - 1) : next(1); }
  }
  return atLeast || before ? { atLeast, before } : null;
}

const pick = (re, s) => re.exec(s)?.[1] ?? null;
const readers = [
  [/(^|\/)\.python-version$/, (s) => ['python', requirement(pick(/^\s*(\d[\d.]*)/, s))]],
  [/(^|\/)pyproject\.toml$/, (s) => ['python', requirement(pick(/^[^\S\n]*requires-python\s*=\s*["']([^"']+)["']/m, s) ?? pick(/^\[tool\.poetry\.dependencies\][^[]*?^[^\S\n]*python\s*=\s*["']([^"']+)["']/m, s))]],
  [/(^|\/)setup\.(py|cfg)$/, (s) => ['python', requirement(pick(/python_requires\s*=\s*["']?([^"'\n]+)/, s))]],
  [/(^|\/)go\.mod$/, (s) => { const v = pick(/^go\s+(\d+(?:\.\d+)*)/m, s); return ['go', v ? { atLeast: v, before: null, language: v } : null]; }],
  [/(^|\/)composer\.json$/, (s) => { try { const j = JSON.parse(s); return ['php', requirement(j.config?.platform?.php ?? j.require?.php)]; } catch { return null; } }],
];
export const VERSION_FILE = /^(\.python-version|pyproject\.toml|setup\.(py|cfg)|go\.mod|composer\.json)$/;

/** What a project's files say about each language: { python: { atLeast, before, from }, … }. files: [{ path, source }]. */
export function projectVersions(files) {
  const out = {};
  for (const f of files ?? []) for (const [re, read] of readers) {
    if (!re.test(f.path)) continue;
    const [language, v] = read(String(f.source ?? '')) ?? [];
    if (language && v && !out[language]) out[language] = { ...v, from: f.path.split('/').pop() };
  }
  return out;
}

/** The project's versions for one file: what the nearest folder above it says, language by language. */
export function versionsNear(path, files) {
  const dir = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
  const out = {};
  const above = (files ?? []).filter((f) => { const d = dir(f.path); return !d || `${dir(path)}/`.startsWith(`${d}/`); }).sort((a, b) => dir(b.path).length - dir(a.path).length);
  for (const f of above) for (const [k, v] of Object.entries(projectVersions([f]))) out[k] ??= v;
  return out;
}

// ── What a version changes ──────────────────────────────────────────────────────────────────────────────────────
const last = (x) => x.split('.').pop();
const everyStep = (steps, visit) => { for (const s of steps ?? []) { visit(s); everyStep(s.children, visit); everyStep(s.otherwise, visit); for (const h of s.handlers ?? []) everyStep(h.steps, visit); everyStep(s.always?.steps, visit); } };

/**
 * Say what the code means in the version it is written in. A step or handler whose meaning depends on the version and
 * whose version is not known gets `depends`: each meaning with its versions, and words that claim neither.
 */
export function applyVersion(reading, source, options = {}) {
  const language = reading.language;
  const version = versionOf(source, language, { said: options.languageVersion, project: options.versions?.[language] });
  if (version) reading.version = version;
  if (language !== 'python' && language !== 'go' && language !== 'php') return reading;
  const lines = String(source ?? '').split('\n');
  const before3 = isAtLeast(version, '3') === false, from3 = isAtLeast(version, '3') === true;
  for (const item of reading.items) everyStep(item.steps, (step) => {
    if (language === 'python') {
      for (const h of step.handlers ?? []) {
        const m = /^\s*except\s+([A-Za-z_][\w.]*)\s*,\s*([A-Za-z_][\w.]*)\s*:/.exec(lines[(h.line ?? 0) - 1] ?? '');
        if (!m) continue;
        const [a, b] = [last(m[1]), last(m[2])];
        const old = `If ${a} goes wrong`, now = `If ${a} or ${b} goes wrong`;
        if (before3) { h.says = old; h.expr = { kind: 'catch', errors: [m[1]], as: m[2] }; }
        else if (from3) { h.says = now; h.expr = { kind: 'catch', errors: [m[1], m[2]] }; }
        else {
          h.says = `If ${a} goes wrong (Python 3.14 and newer: or ${b}; Python 2: the error is then called ${b})`;
          h.expr = { kind: 'code', text: `except ${m[1]}, ${m[2]}` };
          h.depends = [{ versions: 'Python 2', says: old }, { versions: 'Python 3.14 and newer', says: now }];
          noteOn(item, 'one step means different things in different Python versions');
        }
      }
    }
    if (language === 'go' && isAtLeast(goLanguage(options, version), '1.22') !== true) sharedLoopVariable(step, item, isAtLeast(goLanguage(options, version), '1.22'));
  });
  if (language === 'python' && before3) addLimit(reading, 'This file is Python 2: / between two whole numbers drops the remainder, and input() runs what is typed as code.');
  if (language === 'php' && isAtLeast(version, '8') === false) addLimit(reading, 'This file is for PHP before 8: == between a number and a text reads the text as a number, so 0 == "abc" is true.');
  return reading;
}

// go.mod's go line is the language the module is compiled as, whatever Go builds it.
function goLanguage(options, version) {
  const v = options.languageVersion ?? options.versions?.go?.language;
  return v ? { exact: v } : version;
}
/** Before Go 1.22 one loop variable is shared by every turn; a function made in the loop sees its last value. */
function sharedLoopVariable(step, item, known) {
  if (!/^\s*for\b/.test(step.code ?? '')) return;
  const m = /^\s*for\s+([A-Za-z_]\w*)(?:\s*,\s*([A-Za-z_]\w*))?\s*:=/.exec(step.code);
  if (!m) return;
  const names = [m[1], m[2]].filter((n) => n && n !== '_');
  let inside = false;
  everyStep(step.children, (s) => {
    const c = s.code ?? '';
    const made = /\b(?:go|defer)?\s*func\s*\(/.exec(c) ? c.slice(c.search(/func\s*\(/)) : null;
    const text = made ? `${made}\n${(function all(x) { return (x.children ?? []).map((k) => `${k.code ?? ''}\n${all(k)}`).join(''); })(s)}` : '';
    if (made && names.some((n) => new RegExp(`(?<![\\w.])${n}\\b`).test(text) && !new RegExp(`func\\s*\\([^)]*\\b${n}\\b`).test(made))) inside = true;
  });
  if (!inside) return;
  const n = names.length > 1 ? names.join(' and ') : names[0];
  const old = `Every turn shares one ${n}, so a function made in the loop sees its latest value`, now = `Each turn has its own ${n}`;
  if (known === false) step.depends = [{ versions: 'Go before 1.22', says: old }];
  else { step.depends = [{ versions: 'Go before 1.22', says: old }, { versions: 'Go 1.22 and newer', says: now }]; noteOn(item, 'one step means different things in different Go versions'); }
}

function noteOn(item, reason) {
  item.completeness ??= { level: 'partly explained', reasons: [] };
  if (item.completeness.level === 'explained') item.completeness.level = 'partly explained';
  if (!item.completeness.reasons.includes(reason)) item.completeness.reasons.push(reason);
}
function addLimit(reading, says) { if (!reading.limitations.includes(says)) reading.limitations.push(says); }

/** The version, in words: "Python 3.12 or newer (type parameters, line 4)". */
export function versionSays(version, name) {
  if (!version) return '';
  const why = version.because.map((b) => (b.line ? `${b.says}, line ${b.line}` : b.says)).join('; ');
  if (version.conflict) return `${name}: parts of this file belong to different versions (${why})`;
  if (version.exact) return `${name} ${version.exact} (${why})`;
  const range = version.atLeast && version.before ? `${version.atLeast} or newer, before ${version.before}` : version.atLeast ? `${version.atLeast} or newer` : `before ${version.before}`;
  return `${name} ${range} (${why})`;
}
