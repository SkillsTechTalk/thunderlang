// thunder review follows fixed values and calls across files: a limit changed in one file changes an answer in
// another, and a renamed input breaks the calls that name it. Nothing is guessed: what cannot be followed has a reason.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { thunderReview as reviewFiles, renderReview } from '../src/review.mjs';
import { reviewClaims } from '../src/review-claims.mjs';

const thunderReview = (a, b, o = {}) => reviewFiles(a, b, { claims: reviewClaims, ...o });

const CLI = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const list = (files) => Object.entries(files).map(([path, source]) => ({ path, source }));
/** Review a change: every file given on both sides, as one check-out before and after. */
const review = (before, change) => thunderReview(list(before), list({ ...before, ...change }));
const said = (r, kind) => r.items.filter((x) => !kind || x.kind === kind).map((x) => x.says);
const example = (r) => r.items.map((x) => x.evidence?.counterexample).find(Boolean);

const PY = (limit, head = '') => `${head}def refund(amount: int, on_time: bool) -> str:\n    if on_time and amount >= 0 and amount <= ${limit}:\n        return "Approve"\n    return "Review"\n`;
const TS = (limit, head = '') => `${head}export function refund(amount: number, onTime: boolean): string {\n  if (onTime && amount >= 0 && amount <= ${limit}) {\n    return "Approve";\n  }\n  return "Review";\n}\n`;

test('Python: a limit from another file, under another name, through a package, and worked out from another limit', () => {
  for (const [name, files, change] of [
    ['plain import', { 'limits.py': 'LIMIT = 100\n', 'refund.py': PY('LIMIT', 'from limits import LIMIT\n\n') }, { 'limits.py': 'LIMIT = 99\n' }],
    ['another name', { 'limits.py': 'LIMIT = 100\n', 'refund.py': PY('MOST', 'from limits import LIMIT as MOST\n\n') }, { 'limits.py': 'LIMIT = 99\n' }],
    ['module name', { 'app/limits.py': 'LIMIT: int = 100  # dollars\n', 'app/refund.py': PY('limits.LIMIT', 'from app import limits\n\n'), 'app/__init__.py': '' }, { 'app/limits.py': 'LIMIT: int = 99\n' }],
    ['whole module', { 'limits.py': 'LIMIT = 100\n', 'refund.py': PY('limits.LIMIT', 'import limits\n\n') }, { 'limits.py': 'LIMIT = 99\n' }],
    ['relative, through the package', { 'app/limits.py': 'LIMIT = 100\n', 'app/__init__.py': 'from .limits import LIMIT\n', 'shop/refund.py': PY('LIMIT', 'from app import LIMIT\n\n') }, { 'app/limits.py': 'LIMIT = 99\n' }],
    ['worked out', { 'limits.py': 'BASE = 50\nLIMIT = BASE * 2\n', 'refund.py': PY('LIMIT', 'from limits import LIMIT\n\n') }, { 'limits.py': 'BASE = 49\nLIMIT = BASE * 2\n' }],
  ]) {
    const r = review(files, change), ex = example(r);
    assert.ok(ex, `${name}: ${JSON.stringify(said(r))}`);
    assert.deepEqual([ex.values.amount, ex.values.on_time, ex.before, ex.after], [name === 'worked out' ? 99 : 100, true, 'Approve', 'Review'], name);
    const from = r.items.find((x) => x.evidence?.dependsOn).evidence.dependsOn[0];
    assert.match(from.file, /limits\.py$/, 'where the value is set'); assert.match(from.usedIn.file, /refund\.py$/, 'where it is used');
  }
});

test('TypeScript: a limit through a named import, an index file, export *, another name, and `as const`', () => {
  for (const [name, files, change] of [
    ['named import', { 'limits.ts': 'export const LIMIT = 100;\n', 'refund.ts': TS('LIMIT', "import { LIMIT } from './limits';\n\n") }, { 'limits.ts': 'export const LIMIT = 99;\n' }],
    ['.js address of a .ts file', { 'limits.ts': 'export const LIMIT = 100 as const;\n', 'refund.ts': TS('LIMIT', "import { LIMIT } from './limits.js';\n\n") }, { 'limits.ts': 'export const LIMIT = 99 as const;\n' }],
    ['index with export *', { 'config/limits.ts': 'export const LIMIT: number = 100;\n', 'config/index.ts': "export * from './limits';\n", 'refund.ts': TS('LIMIT', "import { LIMIT } from './config';\n\n") }, { 'config/limits.ts': 'export const LIMIT: number = 99;\n' }],
    ['another name on the way', { 'limits.ts': 'const TOP = 100;\nexport { TOP as LIMIT };\n', 'refund.ts': TS('MOST', "import { LIMIT as MOST } from './limits';\n\n") }, { 'limits.ts': 'const TOP = 99;\nexport { TOP as LIMIT };\n' }],
    ['whole module', { 'limits.ts': 'export const LIMIT = 100;\n', 'refund.ts': TS('limits.LIMIT', "import * as limits from './limits';\n\n") }, { 'limits.ts': 'export const LIMIT = 99;\n' }],
  ]) {
    const ex = example(review(files, change));
    assert.deepEqual([ex?.values.amount, ex?.before, ex?.after], [100, 'Approve', 'Review'], name);
  }
});

test('several rules that use one limit are each named; a limit nothing uses claims nothing', () => {
  const fee = PY('LIMIT', 'from limits import LIMIT\n\n').replace('def refund', 'def waive_fee');
  const r = review({ 'limits.py': 'LIMIT = 100\nOTHER = 5\n', 'a.py': PY('LIMIT', 'from limits import LIMIT\n\n'), 'b.py': fee }, { 'limits.py': 'LIMIT = 99\nOTHER = 5\n' });
  assert.deepEqual(r.items.filter((x) => x.evidence?.counterexample).map((x) => x.where.file), ['a.py', 'b.py']);
  const quiet = review({ 'limits.py': 'LIMIT = 100\nOTHER = 5\n', 'a.py': PY('LIMIT', 'from limits import LIMIT\n\n') }, { 'limits.py': 'LIMIT = 100\nOTHER = 6\n' });
  assert.equal(example(quiet), undefined);
  assert.match(said(quiet).join(), /OTHER changed from 5 to 6\. No action or rule Thunder was given is shown to use it\./);
});

test('a value that cannot be followed is never guessed, and the reason is said', () => {
  const at = (before, after, refund) => review({ 'limits.py': before, 'refund.py': refund ?? PY('LIMIT', 'from limits import LIMIT\n\n') }, { 'limits.py': after });
  for (const [why, before, after] of [
    ['set more than once', 'LIMIT = 100\nif True:\n    LIMIT = 5\n', 'LIMIT = 99\nif True:\n    LIMIT = 5\n'],
    ['set more than once', 'LIMIT = 100\ndef tune():\n    global LIMIT\n    LIMIT = 5\n', 'LIMIT = 99\ndef tune():\n    global LIMIT\n    LIMIT = 5\n'],
    ['read when the program runs', 'import os\nLIMIT = int(os.environ["LIMIT"])\n', 'import os\nLIMIT = int(os.environ["MAX"])\n'],
    ['comes back to itself', 'from refund import LIMIT\nLIMIT2 = 1\n', 'from refund import LIMIT\nLIMIT2 = 2\n'],
  ]) {
    const r = at(before, after);
    assert.equal(example(r), undefined, why);
    if (!/itself/.test(why)) assert.ok(said(r).some((s) => s.includes(why)) || r.items.some((x) => x.kind === 'outside'), `${why}: ${JSON.stringify(said(r))}`);
  }
  // Another file changes it while the program runs.
  const patched = review({ 'limits.py': 'LIMIT = 100\n', 'refund.py': PY('LIMIT', 'from limits import LIMIT\n\n'), 'setup.py': 'import limits\nlimits.LIMIT = 7\n' }, { 'limits.py': 'LIMIT = 99\n' });
  assert.equal(example(patched), undefined);
  assert.match(said(patched).join(), /also set from setup\.py/);
});

test('a name of the function\'s own hides the file\'s; the same name in another module is another value', () => {
  const own = 'LIMIT = 100\n\ndef refund(amount: int, LIMIT: int) -> str:\n    if amount <= LIMIT:\n        return "Approve"\n    return "Review"\n';
  assert.equal(example(review({ 'a.py': own }, { 'a.py': own.replace('= 100', '= 99') })), undefined);
  const r = review({ 'a/limits.py': 'LIMIT = 100\n', 'b/limits.py': 'LIMIT = 100\n', 'b/refund.py': PY('LIMIT', 'from .limits import LIMIT\n\n') }, { 'a/limits.py': 'LIMIT = 99\n' });
  assert.equal(example(r), undefined, 'b has its own limit');
  const js = "const LIMIT = 100;\nexport function refund(amount: number): string {\n  const LIMIT = 5;\n  if (amount <= LIMIT) {\n    return 'Approve';\n  }\n  return 'Review';\n}\n";
  assert.equal(example(review({ 'a.ts': js }, { 'a.ts': js.replace('100', '99') })), undefined);
});

test('a fixed answer or a yes/no switch kept in a name is followed too', () => {
  const src = 'ON = True\nGOOD = "Approve"\n\ndef refund(amount: int) -> str:\n    if ON and amount <= 100:\n        return GOOD\n    return "Review"\n';
  const off = example(review({ 'a.py': src }, { 'a.py': src.replace('GOOD = "Approve"', 'GOOD = "Accept"') }));
  assert.deepEqual([off?.before, off?.after], ['Approve', 'Accept']);
});

const CALL = (args, head = 'from refund import refund\n\n') => `${head}def at_limit():\n    return refund(${args})\n`;
const rename = (files, from = 'amount', to = 'total', file = 'refund.py') => review(files, { [file]: files[file].replaceAll(from, to) });

test('a renamed input: calls that name it break; calls in order, and calls changed with it, do not', () => {
  const base = { 'refund.py': PY('100') };
  const r = rename({ ...base, 'checkout.py': CALL('amount=100, on_time=True') });
  const risk = r.items.find((x) => x.severity === 'risk');
  assert.match(risk.says, /The input amount is now called total\. checkout\.py:4 still calls it .* TypeError/);
  assert.deepEqual(risk.evidence.callers, [{ file: 'checkout.py', line: 4, breaks: 'yes' }]);
  const inOrder = rename({ ...base, 'checkout.py': CALL('100, True') });
  assert.equal(inOrder.summary.risk, 0); assert.match(said(inOrder, 'input-renamed')[0], /None of the 1 call found does that/);
  const both = { ...base, 'checkout.py': CALL('amount=100, on_time=True') };
  assert.equal(review(both, { 'refund.py': PY('100').replaceAll('amount', 'total'), 'checkout.py': CALL('total=100, on_time=True') }).summary.risk, 0);
  const aliased = rename({ ...base, 'checkout.py': 'from refund import refund as give_back\n\ndef f():\n    return give_back(amount=5, on_time=True)\n' });
  assert.equal(aliased.summary.risk, 1);
  const module = rename({ ...base, 'checkout.py': 'import refund\n\ndef f():\n    return refund.refund(amount=5, on_time=True)\n' });
  assert.equal(module.summary.risk, 1);
});

test('a renamed input: what is not a call of this function is not blamed', () => {
  const base = { 'refund.py': PY('100') };
  for (const [why, caller] of [
    ['another module with the same name', CALL('amount=100, on_time=True', 'from billing import refund\n\n')],
    ['a function of the caller\'s own', 'def refund(amount, on_time):\n    return amount\n\ndef f():\n    return refund(amount=1, on_time=True)\n'],
    ['an input with the same name', 'from refund import refund\n\ndef f(refund):\n    return refund(amount=1, on_time=True)\n'],
    ['a comment and a text', '# refund(amount=100)\nNOTE = "refund(amount=100)"\n'],
    ['a method of some object', 'def f(desk):\n    return desk.refund(amount=1, on_time=True)\n'],
  ]) assert.equal(rename({ ...base, 'billing.py': 'def refund(amount, on_time):\n    return 1\n', 'checkout.py': caller }).summary.risk, 0, why);
});

test('a renamed input: an unclear call is said to be unclear', () => {
  const r = rename({ 'refund.py': PY('100'), 'checkout.py': 'from refund import refund\n\ndef f(options):\n    return refund(**options)\n' });
  const [x] = r.items.filter((i) => i.severity === 'risk');
  assert.match(x.says, /passes inputs with \*\*, whose names Thunder cannot see\. That call could break: check\./);
  assert.equal(x.evidence.callers[0].breaks, 'maybe');
  const unknown = rename({ 'refund.py': PY('100'), 'checkout.py': CALL('amount=100, on_time=True', 'from shop.missing.refund import refund\n\n') });
  assert.ok(!said(unknown).some((s) => /will stop/.test(s)), 'never a definite break from a file that was not given');
});

test('Python inputs: in-order-only ones are free to change; name-only ones, methods, defaults and decorators are not', () => {
  const place = 'def fee(amount, /, *, rate):\n    return amount * rate\n';
  assert.equal(review({ 'a.py': place }, { 'a.py': place.replaceAll('amount', 'total') }).items[0].severity, 'form', 'callers cannot name it');
  assert.match(said(review({ 'a.py': place }, { 'a.py': place.replaceAll('rate', 'share') }), 'input-renamed')[0], /rate is now called share/);
  const method = 'class Desk:\n    def fee(self, amount=5):\n        return amount * 2\n\n    def run(self):\n        return self.fee(amount=3)\n';
  const m = review({ 'a.py': method }, { 'a.py': method.replace('self, amount=5):\n        return amount', 'self, total=5):\n        return total') });
  assert.match(m.items[0].says, /a\.py:6 still calls it/);
  const command = '@click.command()\ndef fee(amount):\n    return amount * 2\n';
  assert.match(said(review({ 'a.py': command }, { 'a.py': command.replaceAll('amount', 'total') }), 'input-renamed')[0], /@click\.command\(\) may also use the name/);
  const swap = 'def less(a, b):\n    return a - b\n';
  assert.match(said(review({ 'a.py': swap }, { 'a.py': 'def less(b, a):\n    return b - a\n' }), 'input-renamed')[0], /changed places/);
});

test('a name inside the function is free to change, with the same names in comments and texts', () => {
  const src = 'def fee(amount):\n    # subtotal first\n    subtotal = amount + 5\n    print("subtotal")\n    return subtotal\n';
  const next = 'def fee(amount):\n    # subtotal first\n    base = amount + 5\n    print("subtotal")\n    return base\n';
  const r = review({ 'a.py': src }, { 'a.py': next });
  assert.deepEqual([r.summary.risk, r.summary.meaning, r.summary.form], [0, 0, 1]);
});

const ACCESS = (op, name = 'canExport', a = 'isAdmin', b = 'sameOrg', yes = '"Allow"', no = '"Deny"') => `export function ${name}(${a}: boolean, ${b}: boolean) {\n  if (${a} ${op} ${b}) {\n    return ${yes};\n  }\n  return ${no};\n}\n`;
test('a permission that lets more through is a risk with every new case; other rules and tighter ones are not', () => {
  const wide = review({ 'a.ts': ACCESS('&&') }, { 'a.ts': ACCESS('||') });
  const [x] = wide.items;
  assert.deepEqual([x.kind, x.severity], ['access-wider', 'risk']);
  assert.deepEqual(x.evidence.newlyAllowed.map((c) => c.values).sort((p, q) => Number(p.isAdmin) - Number(q.isAdmin)), [{ isAdmin: false, sameOrg: true }, { isAdmin: true, sameOrg: false }]);
  assert.match(x.says, /may now let more through/); assert.match(x.says, /check that this is meant/);
  assert.equal(review({ 'a.ts': ACCESS('||') }, { 'a.ts': ACCESS('&&') }).summary.risk, 0, 'tighter');
  const free = (o) => ACCESS(o, 'freeShipping', 'bigOrder', 'holiday', '"Free"', '"Paid"');
  assert.equal(review({ 'a.ts': free('&&') }, { 'a.ts': free('||') }).summary.risk, 0, 'not a permission');
  const fit = (o) => ACCESS(o, 'canFit', 'wide', 'tall', 'true', 'false');
  assert.equal(review({ 'a.ts': fit('&&') }, { 'a.ts': fit('||') }).summary.risk, 0, '"can" alone does not make a permission');
  assert.match(renderReview(wide), /Needs a careful look[\s\S]*may now let more through/, 'the comment agrees');
});

test('in a real repository where only the definition changed, the unchanged files that use it are found', () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-names-'));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: dir, encoding: 'utf8' });
  const put = (files) => { for (const [p, s] of Object.entries(files)) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), s); } };
  try {
    git('init', '-q');
    put({ 'config/limits.ts': 'export const LIMIT = 100;\n', 'config/index.ts': "export * from './limits';\n", 'refund.ts': TS('LIMIT', "import { LIMIT } from './config';\n\n"), 'fee.py': PY('100').replace('refund', 'fee'), 'pay.py': 'from fee import fee\n\ndef pay():\n    return fee(amount=1, on_time=True)\n' });
    git('add', '-A'); git('commit', '-qm', 'a');
    put({ 'config/limits.ts': 'export const LIMIT = 99;\n', 'fee.py': PY('100').replace('refund', 'fee').replaceAll('amount', 'total') });
    const run = (...a) => JSON.parse(execFileSync(process.execPath, [CLI, 'review', ...a, '--format', 'json'], { cwd: dir, encoding: 'utf8' }));
    const check = (r) => {
      const ex = r.items.find((x) => x.where.file === 'refund.ts')?.evidence.counterexample;
      assert.deepEqual([ex?.values.amount, ex?.before, ex?.after], [100, 'Approve', 'Review'], JSON.stringify(r.items.map((x) => x.says)));
      assert.ok(r.items.some((x) => x.severity === 'risk' && /pay\.py:4 still calls it/.test(x.says)));
      assert.equal(r.summary.risk, r.items.filter((x) => x.severity === 'risk').length);
    };
    check(run('HEAD'));
    git('commit', '-qam', 'b');
    check(run('HEAD~1', 'HEAD'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const CLAIMS = (extra = {}, claim = {}) => JSON.stringify({ schema: 'thunder-claims-v1', rule: { file: 'a.ts', name: 'canExport' }, inputs: { isAdmin: 'yes/no', sameOrg: 'yes/no' }, enforce: 'block', claims: [{ id: 'ACCESS-1', says: 'Only an admin of the same organization can export', when: 'answer is "Allow"', then: 'isAdmin and sameOrg', fix: 'Ask for both.', ...claim }], ...extra });
test('a team\'s claim: both newly allowed cases, the claim, where it is, and what to do; block or report as the file says', () => {
  for (const enforce of ['block', 'report']) {
    const r = review({ 'a.ts': ACCESS('&&'), 'a.claims.json': CLAIMS({ enforce }) }, { 'a.ts': ACCESS('||') });
    assert.equal(r.blocked, enforce === 'block');
    const [x] = r.items;
    assert.deepEqual([x.kind, x.severity, x.where.file, r.summary.risk], ['claim-broken', 'risk', 'a.ts', 1], JSON.stringify(r.items));
    assert.deepEqual(x.evidence.examples.map((e) => e.values), [{ isAdmin: false, sameOrg: true }, { isAdmin: true, sameOrg: false }]);
    assert.deepEqual([x.evidence.counterexample.before, x.evidence.counterexample.after, x.evidence.claim.id], ['Deny', 'Allow', 'ACCESS-1']);
    for (const t of [/no longer holds/, /\(was Deny\)/, /isAdmin is yes and sameOrg is no/, /a\.claims\.json/, /What to do: Ask for both\./]) assert.match(x.says, t);
    assert.equal(/This claim blocks/.test(x.says), enforce === 'block');
    assert.equal(/Blocked by a claim/.test(r.says), enforce === 'block');
    assert.match(renderReview(r), /Needs a careful look[\s\S]*Claim ACCESS-1/);
  }
  const fine = review({ 'a.ts': ACCESS('&&'), 'a.claims.json': CLAIMS() }, { 'a.ts': ACCESS('&&').replace('isAdmin && sameOrg', 'sameOrg && isAdmin') });
  assert.deepEqual([fine.blocked, fine.summary.risk, fine.claims[0].evidenceLevel], [false, 0, 'tested']);
});

test('a change cannot lower its own claim, hide it, or make it uncheckable', () => {
  const before = { 'a.ts': ACCESS('&&'), 'a.claims.json': CLAIMS() };
  const weak = review(before, { 'a.ts': ACCESS('||'), 'a.claims.json': CLAIMS({}, { then: 'isAdmin or sameOrg' }) });
  assert.deepEqual([weak.blocked, weak.items.map((x) => x.kind)], [true, ['claim-broken', 'claim-changed']]);
  assert.equal(review(before, { 'a.ts': ACCESS('||'), 'a.claims.json': CLAIMS({ enforce: 'report' }) }).blocked, true);
  assert.equal(review(before, { 'a.ts': ACCESS('||'), 'a.claims.json': '{ not json' }).blocked, true);
  const gone = thunderReview(list(before), list({ 'a.ts': ACCESS('||') }));
  assert.ok(gone.blocked && said(gone).some((s) => /removes a\.claims\.json/.test(s)));
  const lost = review(before, { 'a.ts': ACCESS('||').replace('canExport', 'mayExport') });
  assert.ok(lost.blocked && said(lost, 'claim-unchecked').some((s) => /canExport was not found/.test(s)));
  // Wording is free to change.
  assert.equal(review(before, { 'a.claims.json': CLAIMS({}, { says: 'Export needs both' }) }).blocked, false);
});

test('a claim broken before the change is not blamed on it; a new claim is checked', () => {
  const r = review({ 'a.ts': ACCESS('||'), 'a.claims.json': CLAIMS() }, { 'a.ts': `// note\n${ACCESS('||')}` });
  assert.equal(r.blocked, false); assert.match(said(r, 'claim-broken')[0], /already broken before this change/);
  const added = review({ 'a.ts': ACCESS('||') }, { 'a.claims.json': CLAIMS() });
  assert.equal(added.blocked, true); assert.match(said(added, 'claim-broken')[0], /does not hold/);
});

test('a claims file nobody checks is said, never passed over', () => {
  const r = reviewFiles(list({ 'a.ts': ACCESS('&&'), 'a.claims.json': CLAIMS() }), list({ 'a.ts': ACCESS('||'), 'a.claims.json': CLAIMS() }));
  assert.match(r.limits[0], /claims file is here/); assert.match(renderReview(r), /claims file is here/); assert.equal(r.items[0].kind, 'access-wider');
});
