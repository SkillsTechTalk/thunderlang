// Does a large repository change the answer, or only the time? Two checks, on repositories made here, with nothing downloaded.
//
//   node compiler/scripts/large-repo.mjs                     20,000 files, a Thunder project of 400 files, 60 edits
//   node compiler/scripts/large-repo.mjs --files 2000 --thunder 60 --edits 12 [--seed 1] [--json]
//
// 1. Reviews: each change in ThunderBench's list is reviewed alone in a small repository, then inside the large one, among files that
//    use the same names for other things. The files called risky have to be the same. A broken Thunder test has to be seen too,
//    wherever it is in the project, or the review has to say what it did not read.
// 2. Builds: a Thunder project is edited many times (changed, added, renamed, removed) and built again in the same folder. The code has
//    to be, byte for byte, what a build in an empty folder gives. Files left from a removed Thunder file have to be named.
//
// Exit: 0 the same everywhere; 1 a difference, each one listed.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CHANGES } from '../../thunderbench/changes.mjs';
import { reviewGit } from '../src/review-git.mjs';
import { buildProject } from '../src/core/project.mjs';
import { leftOver } from '../src/core/stale-files.mjs';

export function dice(seed) { let a = seed >>> 0; return (n) => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; }; }
const put = (root, f, text) => { const p = join(root, f); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); };
const gitIn = (root) => (...a) => execFileSync('git', ['-c', 'user.name=check', '-c', 'user.email=check@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', '-c', 'gc.auto=0', ...a], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const start = (root) => { const g = gitIn(root); g('init', '-q'); g('add', '-A'); g('commit', '-q', '-m', 'start'); return g; };

/** Ordinary files that use the same common names (rule, fee, amount, LIMIT) for things of their own. */
const FILLER = [
  ['py', (i) => `LIMIT = ${i % 90}\n\n\ndef helper_${i}(amount):\n    if amount > LIMIT:\n        return amount + ${i % 7}\n    return amount\n\n\ndef rule(amount, member):\n    return helper_${i}(amount) if member else amount\n`],
  ['ts', (i) => `const LIMIT = ${i % 90};\nexport function helper${i}(amount: number): number {\n  if (amount > LIMIT) return amount + ${i % 7};\n  return amount;\n}\nexport function rule(amount: number, member: boolean): number {\n  return member ? helper${i}(amount) : amount;\n}\n`],
  ['go', (i) => `package p${i}\n\nconst Limit = ${i % 90}\n\nfunc Fee(amount int) int {\n\tif amount > Limit {\n\t\treturn amount + ${i % 7}\n\t}\n\treturn amount\n}\n`],
  ['java', (i) => `class Rule${i} {\n  static final int LIMIT = ${i % 90};\n  static int fee(int amount) {\n    if (amount > LIMIT) return amount + ${i % 7};\n    return amount;\n  }\n}\n`],
  ['md', (i) => `# Note ${i}\n\nThe rule and the fee are described elsewhere.\n`],
];
const fill = (root, n) => { for (let i = 0; i < n; i++) { const [ext, text] = FILLER[i % FILLER.length]; put(root, `apps/a${i % 40}/m${i % 97}/${ext === 'java' ? `Rule${i}` : `part_${i}`}.${ext}`, text(i)); } };

/** What a review says: every finding, with how serious it is and where. */
const findings = (r) => r.items.map((i) => `${i.severity}: ${i.path ?? i.file ?? ''} ${i.says}`).sort();
/** 27 as letters: a name in Thunder is made of words. */
const word = (n) => { let w = ''; for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26)) w = String.fromCharCode(97 + ((i - 1) % 26)) + w; return `x${w}`; };

export function reviews({ files = 20000, thunder = 400, only = null, log = () => {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-large-')), wrong = [], small = [], large = [], firsts = [];
  try {
    const big = join(dir, 'big'); fill(big, files);
    const cases = CHANGES.filter((c) => !only || only.includes(c.id)).map((c) => ({ ...c, path: c.path ?? 'rule.py' })), more = (c, root, at) => { for (const f of c.also ?? []) put(root, `${at}${f.path}`, f.source); };
    for (const c of cases) { put(big, `pay/${c.id}/${c.path}`, c.before); more(c, big, `pay/${c.id}/`); }
    // A Thunder project in which the last file tests the rule in the first one.
    put(big, 'shop/thunder.toml', '[project]\nname = "shop"\n\n[build]\ntarget = "python"\nsource = "src"\ntests = "tests"\noutput = "generated/python"\n');
    const rule = (n) => `To shipping with total as money:\n  Give $0 when total is at least $${n}\n  Give $5\n`;
    put(big, 'shop/src/a first.thunder', rule(50)); for (let i = 0; i < thunder; i++) put(big, `shop/src/part ${String(i).padStart(4, '0')}.thunder`, `To add ${word(i)} with x as whole number:\n  Give x + ${i}\n`);
    put(big, 'shop/tests/zz last.thunder', 'Test "free at fifty":\n  Expect shipping with $50 to be $0\n');
    // A limit in one file, used by the last file of the repository, among thousands that have a LIMIT of their own.
    put(big, 'pay/spending.py', 'LIMIT = 100\n'); put(big, 'zz/last.py', 'from pay.spending import LIMIT\n\n\ndef allowed(amount):\n    if amount > LIMIT:\n        return "ask"\n    return "ok"\n');
    const git = start(big); log(`${files + thunder + cases.length} files committed`);
    const timed = (into, f) => { const t = performance.now(); const r = f(); into.push(performance.now() - t); return r; };
    for (const c of cases) {
      const one = join(dir, c.id); put(one, `pay/${c.id}/${c.path}`, c.before); more(c, one, `pay/${c.id}/`); start(one);
      put(one, `pay/${c.id}/${c.path}`, c.after); put(big, `pay/${c.id}/${c.path}`, c.after);
      const a = timed(small, () => reviewGit('HEAD', null, [], { cwd: one })), b = timed(large, () => reviewGit('HEAD', null, [], { cwd: big }));
      const say = (r) => JSON.stringify(findings(r));
      if (say(a) !== say(b)) wrong.push(`${c.id}: alone ${say(a)}, in the large repository ${say(b)}`);
      if (b.limits?.length) firsts.push(`${c.id}: ${b.limits.join(' ')}`);
      git('checkout', '-q', '--', '.'); rmSync(one, { recursive: true, force: true });
    }
    put(big, 'pay/spending.py', 'LIMIT = 90\n');
    const far = timed(large, () => reviewGit('HEAD', null, [], { cwd: big })), reached = findings(far).some((f) => /^(?:risk|meaning)/.test(f) && /Used by Allowed|between Ok and Ask/.test(f));
    if (!reached) wrong.push(`a limit changed, and the file that uses it was not shown: ${JSON.stringify(findings(far))}`);
    git('checkout', '-q', '--', '.');
    put(big, 'shop/src/a first.thunder', rule(60));
    const r = timed(large, () => reviewGit('HEAD', null, [], { cwd: big })), text = JSON.stringify(r), seen = /free at fifty/.test(text), said = /not read|left out|more file/.test(JSON.stringify(r.limits ?? []));
    if (!seen && !said) wrong.push('a Thunder test that the change breaks was not run, and the review does not say that it left files out');
    return { files: files + thunder + cases.length, changes: cases.length + 2, wrong, limits: firsts, farUser: reached, brokenTest: seen ? 'seen' : said ? 'said not read' : 'missed', small: times(small), large: times(large) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const times = (xs) => { const s = [...xs].sort((a, b) => a - b), at = (p) => Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]); return { p50: at(0.5), p95: at(0.95), most: Math.round(s.at(-1)) }; };

const tree = (d, under = '') => Object.fromEntries((existsSync(join(d, under)) ? readdirSync(join(d, under), { withFileTypes: true }) : []).flatMap((e) => { const p = under ? `${under}/${e.name}` : e.name; return e.isDirectory() ? Object.entries(tree(d, p)) : [[p, readFileSync(join(d, p), 'utf8')]]; }));
const WORDS = ['rate', 'total', 'limit', 'fee', 'share', 'score'];
/** Edit a project many times; after each edit build again in the same folder and in an empty one, for one language. */
export function builds({ thunder = 400, edits = 60, seed = 1, targets = ['python', 'typescript', 'csharp', 'java', 'go', 'rust'], log = () => {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-again-')), roll = dice(seed), wrong = [], again = [], clean = []; let named = 0;
  try {
    let next = 0; const live = [], text = () => { const n = word(next++), w = WORDS[roll(WORDS.length)]; return `To ${w} ${n} with amount as money, days as whole number:\n  Give $0 when days is more than ${roll(40)}\n  Give amount + $${roll(9)}\n\nTest "${w} ${n}":\n  Expect ${w} ${n} with $1 and 99 to be $0\n`; };
    const file = () => `src/${WORDS[roll(WORDS.length)]} ${next} ${['é', 'b', 'C'][roll(3)]}.thunder`;
    put(dir, 'thunder.toml', '[project]\nname = "again"\n\n[build]\ntarget = "python"\nsource = "src"\ntests = "tests"\noutput = "generated/python"\n');
    const add = () => { const f = file(); put(dir, f, text()); live.push(f); }; for (let i = 0; i < thunder; i++) add();
    for (let k = 0; k <= edits; k++) {
      let did = 'first build';
      if (k) {
        const i = roll(live.length), what = roll(4);
        if (what === 0) { put(dir, live[i], text()); did = `changed ${live[i]}`; } else if (what === 1) { add(); did = `added ${live.at(-1)}`; }
        else if (what === 2 && live.length > 3) { rmSync(join(dir, live[i])); did = `removed ${live[i]}`; live.splice(i, 1); }
        else { const f = file(); next++; renameSync(join(dir, live[i]), join(dir, f)); did = `renamed ${live[i]} to ${f}`; live[i] = f; }
      }
      const target = targets[k % targets.length], out = join(dir, 'generated', target), fresh = join(dir, 'fresh');
      const run = (into, at) => { const t = performance.now(), b = buildProject({ root: dir, target, includeTests: true, out: at }); into.push(performance.now() - t); if (!b.ok) throw new Error(`${did}: ${b.results.flatMap((r) => r.diagnostics).map((d) => d.message)[0]}`); };
      run(again, out); rmSync(fresh, { recursive: true, force: true }); run(clean, fresh);
      const a = tree(out), b = tree(fresh), left = new Set(leftOver(out, dir).map((x) => x.file)); named += left.size;
      for (const f of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[f] !== b[f] && !(b[f] === undefined && left.has(f))) wrong.push(`${target}, ${did}: ${f} ${a[f] === undefined ? 'is missing' : b[f] === undefined ? 'was left there, and nothing says so' : 'is not what a clean build gives'}`);
    }
    return { thunder, edits, targets, wrong, leftOverNamed: named, again: times(again), clean: times(clean) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const n = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : Number(process.argv[i + 1]); }, json = process.argv.includes('--json'), log = json ? () => {} : (t) => console.error(t);
  const r = reviews({ files: n('files', 20000), thunder: n('thunder', 400), log }), b = builds({ thunder: n('thunder', 400), edits: n('edits', 60), seed: n('seed', 1), log }), memory = Math.round(process.resourceUsage().maxRSS / 1024);
  if (json) console.log(JSON.stringify({ schema: 'thunder-large-repo-v1', node: process.versions.node, cpu: cpus()[0]?.model, seed: n('seed', 1), memoryMB: memory, reviews: r, builds: b }, null, 2));
  else {
    console.log(`Reviews: ${r.changes} changes in ${r.files.toLocaleString('en-US')} files. ${r.wrong.length ? `${r.wrong.length} different from the small repository.` : 'Every one says the same as in a small repository.'}`);
    console.log(`  small: half within ${r.small.p50} ms, 95% within ${r.small.p95} ms.   large: ${r.large.p50} ms, ${r.large.p95} ms.   A broken Thunder test: ${r.brokenTest}.`);
    for (const l of r.limits) console.log(`  it said: ${l}`);
    console.log(`Builds: ${b.thunder} Thunder files, ${b.edits} edits, ${b.targets.length} languages. ${b.wrong.length ? `${b.wrong.length} differences from a clean build.` : 'Building again gives what a clean build gives.'}`);
    console.log(`  again: ${b.again.p50} ms, ${b.again.p95} ms.   clean: ${b.clean.p50} ms, ${b.clean.p95} ms.   Most memory: ${memory} MB.`);
    for (const w of [...r.wrong, ...b.wrong].slice(0, 20)) console.log(`  DIFFERENT  ${w}`);
  }
  process.exitCode = r.wrong.length || b.wrong.length ? 1 : 0;
}
