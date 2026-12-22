// The check to run before a release: the package as people get it, installed in an empty folder with no network, then the
// same programs in every language, in awkward places and after awkward changes.
//
//   node compiler/scripts/release-matrix.mjs                     every language this computer has
//   node compiler/scripts/release-matrix.mjs --require all       a missing toolchain is a failure (or: --require go,rust)
//   node compiler/scripts/release-matrix.mjs --json [--checkout] the result as data; --checkout skips packing
//
// Exit: 0 everything asked for passed; 1 something gave a wrong result; 3 nothing is wrong, but a required language is missing.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { arch, platform, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ALL = ['python', 'typescript', 'java', 'go', 'csharp', 'rust'];
const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NAME = 'Prix d’été.thunder';
// Branch order, exact money, whole numbers past 64 bits, text of every kind, and a rule that stops.
const PROGRAM = `To price with n as whole number:
  Give "none" when n is 0
  Give "few" when n is less than 10
  Give "many" when n is less than 100
  Give "lots"

To share with total as money, people as whole number:
  Stop "nobody to share with" when people is 0
  Give total / people rounded to 2 places

Test "é 👍":
  Expect price with 0 to be "none"
  Expect price with 9 to be "few"
  Expect price with 10 to be "many"
  Expect share with $100 and 3 to be $33.33
  Expect share with $1 and 0 to fail with "nobody to share with"

say "ça va 👍 {price with 100} {share with $0.10 and 4} {9223372036854775807 + 1}"
`;
const SAYS = 'ça va 👍 lots $0.03 9223372036854775808';
const CASES = {
  'an ordinary program': {},
  'a folder with spaces, accents, and a quote': { folder: "mes règles (été) & l'autre" },
  'a folder named 100% #1': { folder: '100% #1' },
  'Windows line ends': { text: PROGRAM.replaceAll('\n', '\r\n') },
  'a byte order mark': { text: `\uFEFF${PROGRAM}` },
};

/** One thunder command line: run(args, cwd) → { status, text }. */
export const runner = (cli) => (args, cwd) => { const r = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', input: '', timeout: 300000, env: { ...process.env, GOFLAGS: '-mod=mod', GOPROXY: 'off', CARGO_NET_OFFLINE: 'true' } }); return { status: r.status, text: `${r.stdout}${r.stderr}`.trim() }; };
const MISSING = /could not find|needs (?:Python|the Rust|Go|\.NET|a JDK|Java|the \.NET)|is not installed|install it from/i;

/** The checks for one language. Each gives { name, state: 'passed' | 'failed' | 'missing', detail? }. */
export function checkTarget(run, target, { slow = true } = {}) {
  const out = [], tmp = mkdtempSync(join(tmpdir(), 'thunder-matrix-')), note = (name, ok, detail) => { out.push({ name, state: ok ? 'passed' : 'failed', ...(ok ? {} : { detail: detail.length > 1400 ? `${detail.slice(0, 800)}\n…\n${detail.slice(-600)}` : detail }) }); };
  let n = 0; const place = (folder = 'p', text = PROGRAM) => { const d = join(tmp, String(++n), folder); mkdirSync(d, { recursive: true }); writeFileSync(join(d, NAME), text); return d; };
  try {
    const first = run(['test', NAME, '--target', target], place());
    if (first.status !== 0 && MISSING.test(first.text)) return [{ name: 'the language is installed', state: 'missing', detail: first.text.split('\n').at(-1) }];
    for (const [name, c] of Object.entries(slow ? CASES : { 'an ordinary program': {} })) {
      const d = place(c.folder, c.text), t = run(['test', NAME, '--target', target], d), r = run(['run', NAME, '--target', target], d);
      note(name, t.status === 0 && /1 passed, 0 failed/.test(t.text) && r.status === 0 && r.text === SAYS, `${t.text}\n${r.text}`);
    }
    { // A wrong expectation must fail: a check that cannot fail checks nothing.
      const t = run(['test', NAME, '--target', target], place('p', PROGRAM.replace('to be "few"', 'to be "many"'))); note('a wrong answer fails the test', t.status === 1 && /0 passed, 1 failed/.test(t.text), t.text);
    }
    { // An older compiler's leftovers: its runtime files are replaced, not trusted.
      const d = place(); run(['build', NAME, '--target', target], d);
      const g = join(d, 'generated', target), old = readdirSync(g, { recursive: true }).map(String).filter((f) => /untime[^/\\]*\.(?:py|mjs|java|go|cs|rs)$/.test(f) && !/classes|target|obj|bin/.test(f)); for (const f of old) writeFileSync(join(g, f), 'not code\n');
      const r = run(['run', NAME, '--target', target], d); note('an old build with another runtime', old.length > 0 && r.status === 0 && r.text === SAYS, `${old.length} runtime files\n${r.text}`);
    }
    { // Build, change, rename, remove, build again: the same answer as from nothing.
      const d = join(tmp, 'project'); run(['new', 'project'], tmp); for (const f of readdirSync(join(d, 'tests'))) rmSync(join(d, 'tests', f));
      const rule = (k) => `To price with n as whole number:\n  Give n * ${k}\n`, check = (k) => writeFileSync(join(d, 'tests', 'price.thunder'), `Test "price":\n  Expect price with 3 to be ${k}\n`);
      writeFileSync(join(d, 'src', 'main.thunder'), 'say "main"\n'); writeFileSync(join(d, 'src', 'old.thunder'), rule(2)); check(6); const a = run(['test', '--target', target], d); run(['build', '--target', target], d);
      writeFileSync(join(d, 'src', 'old.thunder'), rule(3)); check(9); const b = run(['test', '--target', target], d);
      rmSync(join(d, 'src', 'old.thunder')); writeFileSync(join(d, 'src', 'prices.thunder'), rule(5)); check(15); const c = run(['test', '--target', target], d), built = run(['build', '--target', target], d);
      const left = ['python', 'typescript', 'rust'].includes(target); // (the others remove it: they compile every file in the folder)
      note('a changed, renamed, and removed file', [a, b, c].every((x) => x.status === 0 && /1 passed, 0 failed/.test(x.text)) && (!left || /was made from src\/old\.thunder, which is gone/.test(built.text)), [a, b, c, built].map((x) => x.text).join('\n'));
    }
  } finally { rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); }
  return out;
}

/** Stopping a program with Ctrl+C ends it at once, and leaves nothing running. */
export function checkStopping(cli) {
  const d = mkdtempSync(join(tmpdir(), 'thunder-matrix-')); writeFileSync(join(d, 'long.thunder'), 'Set n to 0\nsay "started"\nRepeat while n is at least 0:\n  Increase n by 1\n');
  return new Promise((done) => {
    const p = spawn(process.execPath, [cli, 'run', 'long.thunder', '--engine', 'thunder'], { cwd: d }), slow = setTimeout(() => { p.kill('SIGKILL'); end(false, 'it was still running 10 seconds later'); }, 15000); let over = false;
    const end = (ok, detail = '') => { if (over) return; over = true; clearTimeout(slow); rmSync(d, { recursive: true, force: true }); done({ name: 'Ctrl+C stops a long run', state: ok ? 'passed' : 'failed', ...(ok ? {} : { detail }) }); };
    setTimeout(() => p.kill('SIGINT'), 1500); p.on('exit', (code, signal) => end(code !== 0 || !!signal, `exit ${code}`));
  });
}

function install() {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-install-')), npm = (args, cwd) => { const r = spawnSync(platform() === 'win32' ? 'npm.cmd' : 'npm', args, { cwd, encoding: 'utf8', shell: platform() === 'win32' }); if (r.status !== 0) throw new Error(`npm ${args[0]}: ${r.stderr}`); return r.stdout.trim(); };
  const tarball = npm(['pack', '--silent', '--ignore-scripts', '--pack-destination', dir], HERE).split('\n').at(-1); writeFileSync(join(dir, 'package.json'), '{"private":true}');
  npm(['install', '--offline', '--no-audit', '--no-fund', '--ignore-scripts', `./${tarball}`], dir);
  return { dir, cli: join(dir, 'node_modules', '@skillstech', 'thunderlang', 'src', 'cli.mjs') };
}

async function main(argv) {
  const json = argv.includes('--json'), at = argv.indexOf('--require'), required = at < 0 ? [] : argv[at + 1] === 'all' ? ALL : (argv[at + 1] ?? '').split(','), only = argv.indexOf('--only'), targets = only < 0 ? ALL : argv[only + 1].split(',');
  const wrong = [...required, ...targets].find((t) => !ALL.includes(t)); if (wrong !== undefined) { console.error(`There is no language "${wrong}". Use ${ALL.join(', ')}.`); return 2; }
  const box = argv.includes('--checkout') ? { cli: join(HERE, 'src', 'cli.mjs') } : install();
  const report = { schema: 'thunder-release-matrix-v1', thunder: JSON.parse(readFileSync(join(HERE, 'package.json'), 'utf8')).version, installed: !!box.dir, node: process.version, system: `${platform()} ${arch()}`, targets: {}, other: [] };
  try {
    const run = runner(box.cli), say = (t) => { if (!json) console.log(t); };
    say(`ThunderLang ${report.thunder}${box.dir ? ', packed and installed offline in an empty folder' : ' from this checkout'}; Node ${process.version}; ${report.system}`);
    for (const t of targets) { report.targets[t] = checkTarget(run, t); const c = (s) => report.targets[t].filter((x) => x.state === s).length; say(`  ${t.padEnd(11)} ${c('missing') ? `not installed: nothing was checked (${report.targets[t][0].detail})` : `${c('passed')} passed, ${c('failed')} failed`}`); for (const x of report.targets[t]) if (x.state === 'failed') say(`    ✗ ${x.name}\n${x.detail.replace(/^/gm, '        ')}`); }
    if (platform() !== 'win32') { const s = await checkStopping(box.cli); report.other.push(s); say(`  ${s.state === 'passed' ? '✓' : '✗'} ${s.name}${s.detail ? `: ${s.detail}` : ''}`); }
  } finally { if (box.dir) rmSync(box.dir, { recursive: true, force: true }); }
  const all = [...Object.values(report.targets).flat(), ...report.other], failed = all.some((x) => x.state === 'failed'), absent = Object.entries(report.targets).filter(([, x]) => x[0]?.state === 'missing').map(([t]) => t), short = absent.filter((t) => required.includes(t));
  report.result = failed ? 'failed' : short.length ? 'incomplete' : 'passed'; if (absent.length) report.notChecked = absent;
  if (json) console.log(JSON.stringify(report, null, 2)); else console.log(failed ? 'FAILED' : short.length ? `INCOMPLETE: ${short.join(', ')} must be checked, and ${short.length === 1 ? 'it is' : 'they are'} not installed.` : `Passed${absent.length ? `, without ${absent.join(', ')} (not installed)` : ' in every language'}.`);
  return failed ? 1 : short.length ? 3 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { console.error(e.message); process.exitCode = 1; });
