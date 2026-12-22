// @skillstech/thunderlang/review: the whole review of a git repository, as `thunder review` runs it. Other tools call
// this one function, so the review, the claims policy, and the check for "same answers" live in one place.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { thunderReview } from './review.mjs';
import { coreChanges } from './core-changes.mjs';
import { CLAIMS_FILE, readClaims } from './claims.mjs';
import { reviewClaims, ruleAt } from './review-claims.mjs';
import { sameAnswers } from './review-same.mjs';
import { readableFile } from './read-repo.mjs';

export { REVIEW_SCHEMA, renderReview } from './review.mjs';
export { evidenceWord, evidenceMeaning } from './evidence-words.mjs';

/**
 * Read the files that changed between two commits (or a commit and the working tree, when head is null) and review
 * them in Thunder. Only git is run (show, diff, ls-files, ls-tree) and nothing is fetched. Thunder Core programs are run
 * on the Thunder engine inside the review (no files, network, or saved data; step and time limits) to compare answers.
 */
export function reviewGit(base, head = null, paths = [], { cwd = process.cwd() } = {}) {
  const git = (...a) => execFileSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  try { git('rev-parse', '--is-inside-work-tree'); } catch { throw new Error('not inside a git repository.'); }
  for (const ref of [base, head].filter(Boolean)) {
    try { git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`); } catch { throw new Error(`${ref} is not a commit in this repository (fetch it first, for example with fetch-depth: 0).`); }
  }
  const root = git('rev-parse', '--show-toplevel').trim();
  // --paths: git pathspecs with glob magic, so `src/**` means what it looks like; a pattern without a slash (`*.py`)
  // matches the name in any folder, as in the GitHub action. They are written from the folder the command runs in.
  const prefix = git('rev-parse', '--show-prefix').replace(/\r?\n$/, '');
  const spec = paths.map((p) => p.replace(/^\.\//, '')).flatMap((p) => [`:(top,glob)${prefix}${p}`, ...(p.includes('/') ? [] : [`:(top,glob)${prefix}**/${p}`])]);
  const parts = git('diff', '--name-status', '-z', '-M', base, ...(head ? [head] : []), '--', ...spec).split('\0');
  const changes = [];
  for (let i = 0; i < parts.length && parts[i];) {
    const status = parts[i++];
    if (/^[RC]/.test(status)) changes.push({ old: parts[i++], new: parts[i++] });
    else if (status === 'A') changes.push({ old: null, new: parts[i++] });
    else if (status === 'D') changes.push({ old: parts[i++], new: null });
    else { const p = parts[i++]; changes.push({ old: p, new: p }); }
  }
  if (!head) for (const p of git('ls-files', '--others', '--exclude-standard', '--full-name', '-z', '--', ...(spec.length ? spec : [':(top)'])).split('\0').filter(Boolean)) changes.push({ old: null, new: p });
  const text = (s) => (s == null || s.includes('\0') ? null : s); // binary files are not read
  // Files at a commit, read once each and many at a time: one git process for a list, not one for every file.
  const read = new Map(), keyOf = (ref, p) => `${ref}:${p}`;
  const fetch = (ref, paths) => {
    const want = [...new Set(paths)].filter((p) => !read.has(keyOf(ref, p)) && !p.includes('\n')); if (want.length < 2) return;
    let out; try { out = execFileSync('git', ['cat-file', '--batch'], { cwd: root, input: want.map((p) => `${ref}:${p}\n`).join(''), maxBuffer: 1024 * 1024 * 1024, stdio: ['pipe', 'pipe', 'ignore'] }); } catch { return; }
    let i = 0;
    for (const p of want) {
      const end = out.indexOf(10, i); if (end < 0) return;
      const head = out.toString('utf8', i, end); i = end + 1;
      const size = /^[0-9a-f]+ (\w+) (\d+)$/.exec(head);
      if (!size || head.endsWith(' missing')) { read.set(keyOf(ref, p), null); continue; }
      read.set(keyOf(ref, p), size[1] === 'blob' ? text(out.toString('utf8', i, i + Number(size[2]))) : null); i += Number(size[2]) + 1;
    }
  };
  const at = (ref, p) => { const k = keyOf(ref, p); if (!read.has(k)) { let s = null; try { s = text(git('show', k)); } catch { /* not there */ } read.set(k, s); } return read.get(k); };
  const disk = (p) => { try { return text(readFileSync(join(root, p), 'utf8')); } catch { return null; } };
  const oldFiles = [], newFiles = [];
  fetch(base, changes.map((c) => c.old).filter(Boolean)); if (head) fetch(head, changes.map((c) => c.new).filter(Boolean));
  for (const c of changes) {
    if (c.old) { const s = at(base, c.old); if (s != null) oldFiles.push({ path: c.old, source: s }); }
    if (c.new) { const s = head ? at(head, c.new) : disk(c.new); if (s != null) newFiles.push({ path: c.new, source: s }); }
  }
  // A changed Thunder Core program is compared with the rest of its project (the folder above src/ or tests/, or its
  // own folder): its tests are run before and after, and what uses a change is listed.
  const context = { old: [], new: [] };
  const changed = new Set(changes.flatMap((c) => [c.old, c.new]).filter(Boolean));
  const roots = new Set(changes.flatMap((c) => [c.old, c.new]).filter((p) => p && p.endsWith('.thunder')).map((p) => {
    const m = /(^|\/)(src|tests)\//.exec(p);
    return m ? p.slice(0, m.index + m[1].length) : p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '';
  }));
  const list = (args) => { try { return git(...args).split('\0').filter((p) => p.endsWith('.thunder')); } catch { return []; } };
  // A project's tests come first, then its other files. Bounded, and what was left out is said.
  const MOST_THUNDER = 3000; let unread = 0;
  const near = (paths) => { const rest = paths.filter((x) => !changed.has(x)), isTest = (p) => /(^|\/)tests\//.test(p); return [...rest.filter(isTest), ...rest.filter((p) => !isTest(p))]; };
  for (const root of roots) {
    const where = root ? [root] : ['.'];
    const before = list(['ls-tree', '-r', '-z', '--full-tree', '--name-only', base, '--', ...where]);
    const after = head ? list(['ls-tree', '-r', '-z', '--full-tree', '--name-only', head, '--', ...where]) : list(['ls-files', '-z', '--full-name', '--cached', '--others', '--exclude-standard', '--', ...(root ? [`:(top)${root}`] : [':(top)'])]);
    const was = near(before), now = near(after); unread += Math.max(0, now.length - MOST_THUNDER);
    fetch(base, was.slice(0, MOST_THUNDER)); if (head) fetch(head, now.slice(0, MOST_THUNDER));
    for (const p of was.slice(0, MOST_THUNDER)) { const s = at(base, p); if (s != null) context.old.push({ path: p, source: s }); }
    for (const p of now.slice(0, MOST_THUNDER)) { const s = head ? at(head, p) : disk(p); if (s != null) context.new.push({ path: p, source: s }); }
  }
  // Claims files, and the rules they are about, also when only one of the two changed.
  {
    const before = new Set(git('ls-tree', '-r', '-z', '--full-tree', '--name-only', base).split('\0').filter(Boolean));
    const after = new Set((head ? git('ls-tree', '-r', '-z', '--full-tree', '--name-only', head) : git('ls-files', '-z', '--full-name', '--cached', '--others', '--exclude-standard', ':(top)')).split('\0').filter(Boolean));
    const give = (p) => {
      if (changed.has(p)) return;
      if (before.has(p) && !context.old.some((f) => f.path === p)) { const s = at(base, p); if (s != null) context.old.push({ path: p, source: s }); }
      if (after.has(p) && !context.new.some((f) => f.path === p)) { const s = head ? at(head, p) : disk(p); if (s != null) context.new.push({ path: p, source: s }); }
    };
    for (const p of new Set([...before, ...after].filter((x) => CLAIMS_FILE.test(x)))) {
      give(p);
      for (const f of [...oldFiles, ...newFiles, ...context.old, ...context.new].filter((x) => x.path === p)) { const c = readClaims(f.source); if (c.claims?.rule?.file) give(ruleAt(p, c.claims)); }
    }
  }
  const kept = new Map(); // readings of the changed files, the same in every round
  let found = thunderReview(oldFiles, newFiles, { core: coreChanges, context, claims: reviewClaims, same: sameAnswers, kept });
  // Files that did not change but use a name whose value or inputs did: found by name, then followed through imports.
  // Bounded, and what was left out is said.
  const MOST_FILES = 400, MOST_BYTES = 1024 * 1024, have = new Set([...changed, ...context.new.map((f) => f.path)]), asked = new Set();
  let left = 0, taken = 0, all = null, tied = null;
  const names = (words) => { const hits = []; for (let i = 0; i < words.length; i += 50) { const args = ['grep', '-l', '-w', '-z', '-F', '--full-name', ...(head ? [] : ['--untracked']), ...words.slice(i, i + 50).flatMap((w) => ['-e', w]), ...(head ? [head] : []), '--', ':(top)']; try { hits.push(...git(...args).split('\0').filter(Boolean).map((h) => (head ? h.slice(head.length + 1) : h))); } catch { /* git grep exits 1 when nothing is found */ } } return hits; };
  // With more files than can be read, the ones that name a changed file (as an import does) come first, then the ones in the nearest folders.
  const closest = (paths) => {
    tied ??= new Set(names([...new Set([...changed].map((p) => p.split('/').pop().replace(/\.\w+$/, '')).map((n) => (/^(?:index|__init__|mod|lib|main)$/.test(n) ? null : n)).filter((n) => n && /^[\w$]+$/.test(n)))]));
    const dirs = [...changed].map((p) => p.split('/').slice(0, -1)), depth = (p) => { const d = p.split('/').slice(0, -1); return Math.max(0, ...dirs.map((c) => { let k = 0; while (k < c.length && c[k] === d[k]) k++; return k - (d.length - k) / 100; })); };
    const rank = new Map(paths.map((p) => [p, (tied.has(p) ? 1000 : 0) + depth(p)])); return [...paths].sort((a, b) => rank.get(b) - rank.get(a) || (a < b ? -1 : 1));
  };
  for (let round = 0; round < 6; round++) {
    const words = (found.needs?.words ?? []).filter((w) => /^[\w$]+$/.test(w) && !asked.has(w)), next = new Set();
    for (const w of words) asked.add(w);
    for (const p of names(words)) if (!have.has(p) && readableFile(p)) next.add(p);
    if (found.needs?.files?.length) {
      all ??= new Set(git(...(head ? ['ls-tree', '-r', '-z', '--full-tree', '--name-only', head] : ['ls-files', '-z', '--full-name', '--cached', '--others', '--exclude-standard', ':(top)'])).split('\0').filter(Boolean));
      for (const p of found.needs.files) if (all.has(p) && !have.has(p)) next.add(p);
    }
    let added = 0;
    const room = Math.max(0, MOST_FILES - taken), order = next.size > room ? closest([...next]) : [...next].sort();
    const asking = order.slice(0, room); fetch(base, asking); if (head) fetch(head, asking);
    for (const p of order) {
      have.add(p);
      if (taken >= MOST_FILES) { left++; continue; }
      const now = head ? at(head, p) : disk(p); if (now == null) continue;
      if (now.length > MOST_BYTES) { left++; continue; }
      const was = at(base, p);
      context.new.push({ path: p, source: now }); if (was != null) context.old.push({ path: p, source: was });
      added++; taken++;
    }
    if (!added) break;
    found = thunderReview(oldFiles, newFiles, { core: coreChanges, context, claims: reviewClaims, same: sameAnswers, kept });
  }
  const review = Object.assign(found, { base, head: head ?? 'working tree' });
  if (unread) review.limits = [...(review.limits ?? []), `${unread} Thunder ${unread === 1 ? 'file was' : 'files were'} not read (at most ${MOST_THUNDER} in one project are, its tests first).`];
  if (left) review.limits = [...(review.limits ?? []), `${left} more ${left === 1 ? 'file uses' : 'files use'} a name this change touched and ${left === 1 ? 'was' : 'were'} not read (at most ${MOST_FILES} files of up to 1 MB each are).`];
  Object.defineProperty(review, 'root', { value: root, enumerable: false }); // for --services; not in the JSON
  return review;
}
