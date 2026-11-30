import { byText } from './text-order.mjs';
// Thunder Trace, the data side: packages, settings, and tables each repository declares or uses. Browser-safe, no
// Node APIs. trace.mjs links them across repositories; this file only reads them, with the line each one is on.
//
//   manifests (package.json, go.mod, requirements.txt, *.csproj) ──▶ packages: what a repository publishes, what it depends on
//   code (process.env.KEY, os.getenv("KEY"), …)                    ──▶ settings: each setting key read, and where
//   SQL files and SQL written in code                              ──▶ tables: created, altered, dropped, read, written
//
// Only what is written in the file counts. A setting key built from pieces, a table name inserted into SQL when it
// runs, or a package version decided by a lock file is not read, so it is never linked.

/** Line number (1-based) of a character offset. */
const lineAt = (text, index) => {
  let n = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
};
/** The 1-based line of the first line matching re, or null. */
const lineOf = (text, re) => {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) if (re.test(lines[i])) return i + 1;
  return null;
};
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const baseName = (path) => path.split('/').pop();
const dirOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

// ── Packages ────────────────────────────────────────────────────────────────────────────────────────────

/** Is this file a package manifest Thunder Trace reads? */
export function isManifest(path) {
  const n = baseName(path);
  return n === 'package.json' || n === 'go.mod' || n === 'requirements.txt' || /\.csproj$/i.test(n);
}

/**
 * What each manifest publishes and depends on.
 * Gives back { publishes: [{ package, version?, file, line, root }], depends: [{ package, version?, dev?, file, line }] }.
 * `root` is the folder the published package's code lives in (the manifest's folder).
 */
export function packagesIn(files) {
  const publishes = [], depends = [];
  for (const f of files) {
    if (!isManifest(f.path)) continue;
    const text = String(f.source ?? '').replace(/^\uFEFF/, '');
    const n = baseName(f.path);
    try {
      if (n === 'package.json') {
        const j = JSON.parse(text);
        if (typeof j.name === 'string' && j.name.trim()) publishes.push({ package: j.name, ...(j.version ? { version: String(j.version) } : {}), file: f.path, line: lineOf(text, /^\s*"name"\s*:/), root: dirOf(f.path) });
        for (const k of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
          for (const [name, version] of Object.entries(j[k] ?? {})) {
            depends.push({ package: name, version: String(version), ...(k === 'devDependencies' ? { dev: true } : {}), ...(k === 'peerDependencies' ? { peer: true } : {}), file: f.path, line: lineOf(text, new RegExp(`^\\s*"${esc(name)}"\\s*:`)) });
          }
        }
      } else if (n === 'go.mod') {
        const lines = text.split('\n');
        let inRequire = false;
        lines.forEach((raw, i) => {
          const line = raw.replace(/\/\/.*$/, '').trim();
          let m;
          if ((m = line.match(/^module\s+(\S+)/))) publishes.push({ package: m[1], file: f.path, line: i + 1, root: dirOf(f.path) });
          else if (/^require\s*\($/.test(line)) inRequire = true;
          else if (inRequire && line === ')') inRequire = false;
          else if ((m = inRequire ? line.match(/^(\S+)\s+(v\S+)/) : line.match(/^require\s+(\S+)\s+(v\S+)/))) depends.push({ package: m[1], version: m[2], file: f.path, line: i + 1 });
        });
      } else if (n === 'requirements.txt') {
        // The version asked for, without a marker (; python_version…), a hash, or an address (@ https://…).
        const version = (t) => { const v = t.replace(/\s*;.*$/, '').replace(/\s*(?:\\|--hash=\S*)\s*$/g, '').trim(); return v.startsWith('@') ? '' : v; };
        text.split('\n').forEach((raw, i) => {
          const line = raw.replace(/(^|\s)#.*/, '').trim();
          if (!line || line.startsWith('-') || /^(?:\w+\+)?\w+:\/\//.test(line)) return; // -r other.txt, -e ., a web address: no package name
          const m = line.match(/^([A-Za-z0-9][A-Za-z0-9_.-]*)(?:\[[^\]]*\])?\s*(.*)$/);
          if (m) depends.push({ package: m[1].toLowerCase().replace(/_/g, '-'), ...(version(m[2]) ? { version: version(m[2]) } : {}), file: f.path, line: i + 1 });
        });
      } else {
        // .csproj: PackageReference (what it depends on) and PackageId (what it publishes, when it is packed).
        const xml = text.replace(/<!--[\s\S]*?-->/g, blank);
        for (const m of xml.matchAll(/<PackageReference\b([^>]*?)(\/?)>/g)) {
          const attr = (name) => new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`).exec(m[1])?.[1];
          const pkg = attr('Include');
          if (!pkg) continue;
          const inside = m[2] ? '' : xml.slice(m.index, Math.max(0, xml.indexOf('</PackageReference>', m.index)));
          const version = attr('Version') ?? /<Version>\s*([^<\s]+)\s*<\/Version>/.exec(inside)?.[1];
          depends.push({ package: pkg, ...(version ? { version } : {}), file: f.path, line: lineAt(text, m.index) });
        }
        const id = xml.match(/<PackageId>\s*([^<\s]+)\s*<\/PackageId>/);
        if (id) publishes.push({ package: id[1], file: f.path, line: lineAt(text, id.index), root: dirOf(f.path) });
      }
    } catch { /* a manifest Thunder cannot parse is not a package list */ }
  }
  return { publishes, depends };
}

/** A version that names a place, not a version: it says nothing to compare across repositories. */
export const LOCAL_VERSION = /^(workspace:|file:|link:|portal:|\.{0,2}\/|git\+|github:|https?:)/;

// ── Settings ───────────────────────────────────────────────────────────────────────────────────────────

const KEY = '([A-Za-z_][A-Za-z0-9_]*)';
const Q = `["'\`]`;
const SETTING_READS = [
  new RegExp(`\\bprocess\\.env\\.${KEY}`, 'g'),
  new RegExp(`\\bprocess\\.env\\[\\s*${Q}${KEY}${Q}\\s*\\]`, 'g'),
  new RegExp(`\\bimport\\.meta\\.env\\.${KEY}`, 'g'),
  new RegExp(`\\bDeno\\.env\\.get\\(\\s*${Q}${KEY}${Q}`, 'g'),
  new RegExp(`\\b(?:os\\.)?environ(?:\\.get)?\\s*[\\[(]\\s*${Q}${KEY}${Q}`, 'g'),
  new RegExp(`\\bos\\.getenv\\(\\s*${Q}${KEY}${Q}`, 'g'),
  new RegExp(`\\bos\\.(?:Getenv|LookupEnv)\\(\\s*"${KEY}"`, 'g'),
  new RegExp(`\\bSystem\\.getenv\\(\\s*"${KEY}"`, 'g'),
  new RegExp(`\\bEnvironment\\.GetEnvironmentVariable\\(\\s*"${KEY}"`, 'g'),
  new RegExp(`\\bENV(?:\\.fetch\\(\\s*|\\[\\s*)${Q}${KEY}${Q}`, 'g'),
  new RegExp(`\\benv::var(?:_os)?\\(\\s*"${KEY}"`, 'g'),
  new RegExp(`\\bgetenv\\(\\s*${Q}${KEY}${Q}`, 'g'),
  new RegExp(`\\$_ENV\\[\\s*${Q}${KEY}${Q}`, 'g'),
];

/** Settings every service reads for itself, or the platform sets: two repositories reading PORT share nothing. */
export const isGenericSetting = (key) => GENERIC_SETTINGS.has(key) || /^(VERCEL_|EAS_BUILD|GITHUB_|RUNNER_|npm_|NETLIFY|RENDER_|RAILWAY_|FLY_|HEROKU_|AWS_LAMBDA_|K_SERVICE|KUBERNETES_)/.test(key);
export const GENERIC_SETTINGS = new Set(['NODE_ENV', 'PORT', 'HOST', 'HOSTNAME', 'HOME', 'PATH', 'PWD', 'USER', 'SHELL', 'TMPDIR', 'TEMP', 'TMP', 'TZ', 'LANG', 'CI', 'DEBUG', 'ENV', 'ENVIRONMENT', 'APP_ENV', 'LOG_LEVEL', 'LOGLEVEL', 'VERBOSE', 'GITHUB_ACTIONS', 'npm_package_version', 'ASPNETCORE_ENVIRONMENT', 'DOTNET_ENVIRONMENT', 'PYTHONPATH', 'GOPATH', 'JAVA_HOME', 'NODE_OPTIONS', 'CI_COMMIT_SHA']);

/** Each setting key read in code, with its line: [{ key, file, line }]. */
export function settingsIn(files) {
  const out = [];
  for (const f of files) {
    if (isManifest(f.path) || /\.sql$/i.test(f.path)) continue;
    const text = String(f.source ?? '');
    if (!/env/i.test(text)) continue;
    const seen = new Set();
    const skip = quiet(text, f.path);
    for (const re of SETTING_READS) {
      for (const m of text.matchAll(re)) {
        if (skip(m.index)) continue; // in a comment or a text: not run
        if (/^\s*=(?![=>])/.test(text.slice(m.index + m[0].length)) || /^["'`]?\s*\]\s*=(?![=>])/.test(text.slice(m.index + m[0].length))) continue; // set, not read
        const line = lineAt(text, m.index);
        const k = `${m[1]}|${line}`;
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({ key: m[1], file: f.path, line });
      }
    }
  }
  return out.sort((a, b) => byText(a.file, b.file) || a.line - b.line || byText(a.key, b.key));
}

// ── Tables ─────────────────────────────────────────────────────────────────────────────────────────────

const PART = '(?:"[^"\\n]+"|`[^`\\n]+`|\\[[^\\]\\n]+\\]|[A-Za-z_][\\w$]*)';
const NAME = `((?:${PART}\\.){0,2}${PART})`;
// Words that can follow FROM / JOIN / INTO / UPDATE without being a table.
const NOT_TABLES = new Set(['select', 'set', 'where', 'values', 'dual', 'lateral', 'unnest', 'only', 'table', 'if', 'exists', 'not', 'the', 'a', 'an', 'my', 'your', 'this', 'that', 'each', 'all', 'json_table', 'information_schema', 'pg_catalog', 'sys']);

/** "public"."Orders" → { table: 'orders' (what links match on), name: 'public.Orders' (as written) }. */
export function tableName(raw) {
  const parts = [...raw.matchAll(new RegExp(PART, 'g'))].map((m) => m[0].replace(/^[`"[]|[`"\]]$/g, ''));
  const name = parts.join('.');
  return { table: parts[parts.length - 1].toLowerCase(), name };
}

/** Can two written names be the same table? The same last part, and the same schema when both say one. */
export function sameTable(a, b) {
  if (a.table !== b.table) return false;
  const schema = (t) => { const p = String(t.name ?? '').toLowerCase().split('.'); return p.length > 1 ? p[p.length - 2] : null; };
  const x = schema(a), y = schema(b);
  return x === null || y === null || x === y;
}

const blank = (x) => x.replace(/[^\n]/g, ' ');
/** SQL with its comments and quoted texts blanked out, every other character in its place. */
const bareSql = (sql) => sql.replace(/'(?:''|[^'])*'|--[^\n]*|\/\*[\s\S]*?\*\//g, (x) => (x[0] === "'" ? `'${blank(x.slice(1, -1))}'` : blank(x)));

/** The character after the bracket that closes the one at `open`, or the end. */
function closing(sql, open) {
  let depth = 0;
  for (let i = open; i < sql.length; i++) { if (sql[i] === '(') depth++; else if (sql[i] === ')' && --depth === 0) return i + 1; }
  return sql.length;
}

/** The word before the bracket `at` is inside of: EXTRACT(YEAR FROM x) -> "extract". */
function insideCall(sql, at) {
  let depth = 0;
  for (let i = at - 1; i >= 0 && sql[i] !== ';'; i--) {
    if (sql[i] === ')') depth++;
    else if (sql[i] === '(' && depth-- === 0) return /([A-Za-z_]+)\s*$/.exec(sql.slice(Math.max(0, i - 40), i))?.[1].toLowerCase() ?? null;
  }
  return null;
}

const KEYWORD = /^(?:where|group|order|having|limit|offset|fetch|union|except|intersect|join|inner|left|right|full|cross|natural|on|using|set|values|returning|window|for|with|as|when|and|or)$/i;

/** Reads and writes in one piece of SQL, at character offset `at` of the file. `own`: names that are not tables here (temporary ones). */
function usesIn(raw, offsetOf, push, own = new Set()) {
  const sql = bareSql(raw);
  // WITH recent AS (…): recent is a name for this statement, not a table. (Inside its own brackets it can be the table.)
  const names = [];
  for (const m of sql.matchAll(new RegExp(`(?:\\bWITH(?:\\s+RECURSIVE)?|,)\\s*${NAME}\\s*(?:\\([^()]*\\)\\s*)?AS\\s+(?:(?:NOT\\s+)?MATERIALIZED\\s+)?\\(`, 'gi'))) {
    const from = Math.max(0, sql.lastIndexOf(';', m.index) + 1), stop = sql.indexOf(';', m.index);
    if (!/\bWITH\b/i.test(sql.slice(from, m.index + 4))) continue;
    names.push({ table: tableName(m[1]).table, after: /\bRECURSIVE\b/i.test(sql.slice(from, m.index + m[0].length)) ? m.index : closing(sql, m.index + m[0].length - 1), until: stop < 0 ? sql.length : stop });
  }
  const isName = (table, name, at) => !name.includes('.') && (own.has(table) || names.some((n) => n.table === table && at >= n.after && at < n.until));
  const use = (written, access, at) => {
    const { table, name } = tableName(written);
    if (NOT_TABLES.has(table) || NOT_TABLES.has(name.toLowerCase()) || isName(table, name, at)) return;
    push({ table, name, access, at: offsetOf(at) });
  };
  const re = new RegExp(`\\b(DELETE\\s+FROM|INSERT\\s+(?:OR\\s+\\w+\\s+)?INTO|MERGE\\s+INTO|TRUNCATE\\s+(?:TABLE\\s+)?(?:ONLY\\s+)?|UPDATE|FROM|JOIN)\\s*(?<=\\s)${NAME}(\\s*\\()?`, 'gi');
  for (const m of sql.matchAll(re)) {
    const kw = m[1].toUpperCase().replace(/\s+/g, ' ').trim();
    if (m[3] && (kw === 'FROM' || kw === 'JOIN')) continue; // FROM generate_series(…): a function, not a table
    if (kw === 'FROM' && (/\bDISTINCT\s*$/i.test(sql.slice(Math.max(0, m.index - 12), m.index)) || /^(?:extract|trim|substring|overlay)$/.test(insideCall(sql, m.index) ?? ''))) continue;
    // UPDATE names a table only when SET follows (UPDATE t SET, UPDATE t AS x SET); not "FOR UPDATE" or "DO UPDATE SET".
    if (kw === 'UPDATE' && (/\b(DO|FOR|KEY)\s*$/i.test(sql.slice(Math.max(0, m.index - 12), m.index)) || !/^\s*(?:(?:AS\s+)?\w+\s+)?SET\b/i.test(sql.slice(m.index + m[0].length)))) continue;
    const access = kw === 'FROM' || kw === 'JOIN' ? 'reads' : 'writes';
    use(m[2], access, m.index);
    if (kw !== 'FROM' && !kw.startsWith('TRUNCATE')) continue;
    // FROM orders o, users u: each one.
    let at = m.index + m[0].length;
    const next = new RegExp(`^\\s*(?:(?:AS\\s+)?([A-Za-z_]\\w*)\\s*)?,\\s*(?:ONLY\\s+)?${NAME}(\\s*\\()?`, 'i');
    for (;;) {
      const x = next.exec(sql.slice(at));
      if (!x || (x[1] && KEYWORD.test(x[1]))) break;
      if (!x[3] && !/^lateral$/i.test(x[2])) use(x[2], access, at + x[0].length - x[2].length);
      at += x[0].length;
      if (x[3]) at = closing(sql, at - 1);
    }
  }
}

// A string is SQL only when it has a statement's shape, not just a SQL word first: "Delete your data from
// Profile" and "Update the app to continue" are sentences.
const SQL_SHAPES = [
  /^\s*SELECT\b[\s\S]*?\bFROM\s/i,
  /^\s*INSERT\s+(?:OR\s+\w+\s+)?INTO\s/i,
  /^\s*UPDATE\s+[\w."`[\]]+\s+(?:(?:AS\s+)?\w+\s+)?SET\s/i,
  /^\s*DELETE\s+FROM\s/i,
  /^\s*WITH\s+(?:RECURSIVE\s+)?\w+\s+AS\s*\(/i,
  /^\s*MERGE\s+INTO\s/i,
  /^\s*TRUNCATE\s+TABLE\s/i,
];
const isSql = (text) => SQL_SHAPES.some((re) => re.test(text));
// SQL written in code: strings that start with a SQL verb. Single-line '…' and "…"; `…`, """…""", '''…''' may span lines.
const STRINGS = String.raw`"""([\s\S]*?)"""|'''([\s\S]*?)'''|\`((?:\\[\s\S]|[^\`\\])*)\`|"((?:\\.|[^"\\\n])*)"|'((?:\\.|[^'\\\n])*)'`;
const HASH_FILES = /\.(py|pyi|rb|sh|bash|r|ps1|ex|exs|ya?ml|toml)$/i;
/** Strings and comments of a file, in one pass, so a quote in a comment opens nothing and a commented string is not read. */
const stringsOf = (path) => new RegExp(`${HASH_FILES.test(path) ? '#[^\\n]*' : String.raw`\/\/[^\n]*|\/\*[\s\S]*?\*\/${/\.php$/i.test(path) ? '|#[^\\n]*' : ''}`}|${STRINGS}`, 'g');

/** The parts of a file that are comments or plain text: what is written there is not run. (f"{…}", $"{…}", and `…` can hold code.) */
function quiet(text, path) {
  const spans = [];
  for (const m of text.matchAll(stringsOf(path))) {
    const code = m[3] !== undefined || /[fF$][rR@]?$/.test(text.slice(Math.max(0, m.index - 2), m.index));
    if (!code) spans.push([m.index, m.index + m[0].length]);
  }
  return (i) => spans.some(([a, b]) => i >= a && i < b);
}

/**
 * Each table a file creates, alters, drops, reads, or writes: [{ table, name, access, file, line, lines? }].
 * SQL files are read whole; in code, only strings that start with a SQL verb are read as SQL.
 */
export function tablesIn(files) {
  const out = [];
  for (const f of files) {
    if (isManifest(f.path)) continue;
    const text = String(f.source ?? '');
    const push = (u) => out.push({ table: u.table, name: u.name, access: u.access, file: f.path, line: lineAt(text, u.at), ...(u.end != null ? { lines: [lineAt(text, u.at), lineAt(text, u.end)] } : {}) });
    if (/\.sql$/i.test(f.path)) {
      const clean = bareSql(text);
      const ddl = new RegExp(`\\b(CREATE(?:\\s+OR\\s+REPLACE)?(?:\\s+(?:TEMP|TEMPORARY|UNLOGGED|GLOBAL|LOCAL))*\\s+TABLE|ALTER\\s+TABLE|DROP\\s+TABLE)(?:\\s+IF\\s+(?:NOT\\s+)?EXISTS)?(?:\\s+ONLY)?\\s+${NAME}`, 'gi');
      const ddlSpans = [], temp = new Set();
      const all = [...clean.matchAll(ddl)];
      all.forEach((m, i) => {
        const { table, name } = tableName(m[2]);
        if (NOT_TABLES.has(table)) return;
        const kw = m[1].toUpperCase();
        // A statement ends at its semicolon, at GO on a line of its own, or where the next table statement starts.
        const ends = [clean.indexOf(';', m.index), m.index + (/\n[ \t]*GO[ \t]*(?=\r?\n|$)/i.exec(clean.slice(m.index))?.index ?? Infinity), (all[i + 1]?.index ?? Infinity) - 1].filter((n) => n >= m.index);
        const stop = Math.min(clean.length, ...ends);
        // What CREATE TABLE defines is in its brackets; a SELECT after them (or after AS) reads tables.
        const after = m.index + m[0].length;
        const bracket = /^\s*\(/.exec(clean.slice(after));
        ddlSpans.push([m.index, kw.startsWith('CREATE') ? Math.min(stop, bracket ? closing(clean, after + bracket[0].length - 1) : after) : stop]);
        if (/TEMP/.test(kw)) { temp.add(table); return; } // a temporary table belongs to one session, not to the schema
        const access = kw.startsWith('CREATE') ? 'creates' : kw.startsWith('ALTER') ? 'alters' : 'drops';
        push({ table, name, access, at: m.index, end: stop });
        // DROP TABLE orders, users: each one.
        if (access === 'drops') for (let at = after, x; (x = new RegExp(`^\\s*,\\s*${NAME}`).exec(clean.slice(at))); at += x[0].length) push({ ...tableName(x[1]), access, at: at + x[0].length - x[1].length, end: stop });
      });
      // Views, functions, and data changes in SQL files read and write tables too (not inside the table definitions,
      // where REFERENCES and defaults are not a use).
      // GRANT … TO and REVOKE … FROM name roles, not tables (REVOKE ALL ON t FROM public).
      const roles = [...clean.matchAll(/\b(?:GRANT|REVOKE)\b[^;]*/gi)].map((m) => [m.index, m.index + m[0].length]);
      const skip = [...ddlSpans, ...roles];
      usesIn(clean, (i) => i, (u) => { if (!skip.some(([a, b]) => u.at >= a && u.at <= b)) push(u); }, temp);
      continue;
    }
    if (!/\b(SELECT|INSERT|UPDATE|DELETE|MERGE)\b/i.test(text)) continue;
    for (const m of text.matchAll(stringsOf(f.path))) {
      const body = m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? '';
      if (!isSql(body)) continue;
      const start = m.index + m[0].indexOf(body);
      // "INSERT INTO \"Orders\" …": the quotes as SQL reads them. Only the line of a use is kept, so it is counted by lines.
      const sql = body.replace(/\\(["'`])/g, '$1');
      usesIn(sql, sql === body ? (i) => start + i : (i) => { let at = start; for (let n = sql.slice(0, i).split('\n').length - 1; n > 0; n--) at = text.indexOf('\n', at) + 1; return at; }, push);
    }
  }
  // The same table, file, line, and access once (a statement like UPDATE t … FROM t names it twice).
  const seen = new Set();
  return out.filter((t) => { const k = `${t.file}|${t.line}|${t.table}|${t.access}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => byText(a.file, b.file) || a.line - b.line || byText(a.table, b.table));
}

/** Does this access define the table (rather than use it)? */
export const DEFINES = new Set(['creates', 'alters', 'drops']);
