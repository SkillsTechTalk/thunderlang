// Review findings on the evidence commands (access flow, why, running, trace, passport, runners, try, MCP).
// Each test names the finding it covers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accessFlow } from '../src/flow/access.mjs';

// ── access flow ──
const ASSERT_OWNER = "function assertOwner(inv, user) { if (inv.tenantId !== user.tenantId) throw new Error('no'); }\nfunction fail() { throw new Error('no'); }\n";
const route = (body, top = '') => `const prisma = new PrismaClient();
import mongoose from 'mongoose';
import { enforce, gate, toDto } from 'ext-pkg';
${ASSERT_OWNER}const Invoice = mongoose.model('Invoice', {});
${top}
router.post('/x/:id', requireAuth, async (req, res) => {
  const user = req.user;
  const id = req.params.id;
  ${body}
});`;
const verdict = (body, top) => { const r = accessFlow([{ path: 'a.ts', source: route(body, top) }]); assert.equal(r.unread.length, 0); return r.routes[0].verdict; };
const READ = 'const inv = await prisma.invoice.findUnique({ where: { id } });';
const first = (where) => `const inv = await prisma.invoice.findFirst({ where: ${where} }); res.json(inv);`;

test('F270: a check that only runs on one side of && || ?? or a ternary is not a guard', () => {
  assert.equal(verdict(`${READ} assertOwner(inv, user); res.json(inv);`), 'guarded');
  assert.equal(verdict(`${READ} req.body.strict && assertOwner(inv, user); res.json(inv);`), 'unguarded');
  assert.equal(verdict(`${READ} req.body.skip || assertOwner(inv, user); res.json(inv);`), 'unguarded');
  assert.equal(verdict(`${READ} req.body.strict ? assertOwner(inv, user) : null; res.json(inv);`), 'unguarded');
  assert.equal(verdict(`${READ} const ok = inv.tenantId === user.tenantId || req.body.force; if (!ok) return res.status(403).end(); res.json(inv);`), 'unguarded');
  assert.equal(verdict(`${READ} const ok = req.body.f ? true : inv.tenantId === user.tenantId; if (!ok) return res.status(403).end(); res.json(inv);`), 'unguarded');
  assert.equal(verdict(`${READ} if (!can(user, inv, req.body.f)) return res.status(403).end(); res.json(inv);`, 'function can(u, i, f) { if (f) return true; return i.tenantId === u.tenantId; }'), 'unguarded');
  assert.equal(verdict(`${READ} if (bad(user, inv, req.body.f)) return res.status(403).end(); res.json(inv);`, 'function bad(u, i, f) { if (f) return i.tenantId !== u.tenantId; }'), 'unguarded');
  // The same shapes when they do guard.
  assert.equal(verdict(`${READ} req.body.a ? assertOwner(inv, user) : assertOwner(inv, user); res.json(inv);`), 'guarded');
  assert.equal(verdict(`${READ} inv.tenantId === user.tenantId || fail(); res.json(inv);`), 'guarded');
  assert.equal(verdict(`${READ} const ok = inv && inv.tenantId === user.tenantId; if (!ok) return res.status(403).end(); res.json(inv);`), 'guarded');
  assert.equal(verdict(`${READ} const bad = !(inv.tenantId === user.tenantId); if (bad) return res.status(403).end(); res.json(inv);`), 'guarded');
  assert.equal(verdict(`${READ} if (!can(user, inv)) return res.status(403).end(); res.json(inv);`, 'function can(u, i) { if (!i) return false; return i.tenantId === u.tenantId; }'), 'guarded');
  // Admin, or the owner.
  assert.equal(verdict(`${READ} user.isAdmin || assertOwner(inv, user); res.json(inv);`), 'cannot tell');
});

test('F270: a where limit added on one path only is not a guard', () => {
  assert.equal(verdict(first('{ id, tenantId: user.isAdmin ? undefined : user.tenantId }')), 'cannot tell');
  assert.equal(verdict(first('{ id, ...(req.query.all ? {} : { tenantId: user.tenantId }) }')), 'cannot tell');
  assert.equal(verdict(first('{ id, ...(req.query.mine && { tenantId: user.tenantId }) }')), 'cannot tell');
  assert.equal(verdict(`const where = { id }; if (req.query.mine) where.tenantId = user.tenantId; ${first('where')}`), 'cannot tell');
  assert.equal(verdict(`let t; if (req.query.mine) t = user.tenantId; ${first('{ id, tenantId: t }')}`), 'cannot tell');
  assert.equal(verdict(`const where = { id, tenantId: user.tenantId }; delete where.tenantId; ${first('where')}`), 'unguarded');
  assert.notEqual(verdict(first('{ id, tenantId: user.tenantId, ...req.body }')), 'guarded');
  assert.equal(verdict(`const where = { id }; where.tenantId = user.tenantId; ${first('where')}`), 'guarded');
  assert.equal(verdict(`let t; if (req.query.mine) t = user.tenantId; if (!t) return res.status(403).end(); ${first('{ id, tenantId: t }')}`), 'guarded');
  assert.equal(verdict(first('{ id, tenantId: user?.tenantId ?? null }')), 'guarded');
});

test('F271: negative and range filters on owner fields are not ownership checks', () => {
  for (const w of ['{ not: user.tenantId }', '{ gte: user.tenantId }', '{ notIn: user.tenantIds }', '{ contains: user.tenantId }']) assert.equal(verdict(first(`{ id, tenantId: ${w} }`)), 'unguarded', w);
  assert.equal(verdict(first('{ id, members: { none: { userId: user.id } } }')), 'unguarded');
  assert.equal(verdict(first('{ id, members: { every: { userId: user.id } } }')), 'cannot tell');
  for (const w of ['{ equals: user.tenantId }', '{ in: user.tenantIds }']) assert.equal(verdict(first(`{ id, tenantId: ${w} }`)), 'guarded', w);
  assert.equal(verdict(first('{ id, members: { some: { userId: user.id } } }')), 'guarded');
  const mongo = (w) => verdict(`const inv = await Invoice.findOne(${w}); res.json(inv);`);
  assert.equal(mongo('{ _id: id, tenantId: { $ne: user.tenantId } }'), 'unguarded');
  assert.notEqual(mongo('{ _id: id, $or: [{ tenantId: user.tenantId }, { pub: true }] }'), 'guarded');
  assert.equal(mongo('{ $and: [{ _id: id }, { tenantId: user.tenantId }] }'), 'guarded');
  const sql = (w) => verdict(`const r = await pool.query('select * from invoices where ${w}', [id, user.tenantId]); res.json(r.rows);`);
  assert.equal(sql('id = $1 and tenant_id != $2'), 'unguarded');
  for (const w of ['id = $1 and not (tenant_id = $2)', 'id = $1 and not tenant_id = $2', 'id = $1 and tenant_id = $2 or 1=1', 'id = $1 and (tenant_id = $2 or pub)']) assert.equal(sql(w), 'cannot tell', w);
  for (const w of ['id = $1 and tenant_id = $2', "id = $1 and tenant_id = $2 and (a = 1 or b = 2)", 'id = $1 and (tenant_id = $2) and deleted_at is not null']) assert.equal(sql(w), 'guarded', w);
  const knex = (w) => verdict(`const r = await knex('invoices').where('id', id)${w}.first(); res.json(r);`);
  assert.equal(knex(".where('tenant_id', '!=', user.tenantId)"), 'unguarded');
  assert.equal(knex(".whereNot('tenant_id', user.tenantId)"), 'unguarded');
  assert.equal(knex(".where('tenant_id', user.tenantId).orWhere('pub', true)"), 'cannot tell');
  assert.equal(knex(".whereRaw('x')"), 'cannot tell');
  assert.equal(knex(".where('tenant_id', '=', user.tenantId)"), 'guarded');
  assert.equal(knex(".whereIn('tenant_id', user.tenantIds)"), 'guarded');
  const kysely = (op) => verdict(`const r = await db.selectFrom('invoices').where('id', '=', id).where('tenant_id', '${op}', user.tenantId).selectAll().execute(); res.json(r);`);
  assert.equal(kysely('!='), 'unguarded');
  assert.equal(kysely('='), 'guarded');
});

test('F272: an outside call handed only the record or only the caller may check access, so it is not proven unguarded', () => {
  assert.equal(verdict(`${READ} await enforce(inv); res.json(inv);`), 'cannot tell');
  assert.equal(verdict(`${READ} await gate(user); res.json(inv);`), 'cannot tell');
  assert.equal(verdict(`${READ} console.log(inv, user); logger.info(inv); res.json(toDto(inv));`), 'unguarded');
});

test('F273: a check on one model does not guard another model queried with the same request value', () => {
  const CHECK = 'const inv = await prisma.invoice.findFirst({ where: { id, tenantId: user.tenantId } }); if (!inv) return res.status(404).end();';
  assert.notEqual(verdict(`${CHECK} await prisma.customer.delete({ where: { id } }); res.json({ ok: true });`), 'guarded');
  assert.notEqual(verdict(`${CHECK} await prisma.invoice.deleteMany({ where: { customerId: id } }); res.json({ ok: true });`), 'guarded');
  assert.equal(verdict(`${CHECK} await prisma.invoice.delete({ where: { id } }); res.json({ ok: true });`), 'guarded');
  assert.equal(verdict(`${CHECK} await prisma.invoiceLine.deleteMany({ where: { invoiceId: id } }); res.json({ ok: true });`), 'guarded');
});

// ── why ──
import { explainRun, renderWhy, renderFull, renderStep } from '../src/why.mjs';
const span = (id, { parent, s = 0, e = s + 1, attrs = {}, error, name } = {}) => ({ traceId: 'a'.repeat(32), spanId: id, parentSpanId: parent, name: name ?? id, startTimeUnixNano: String(1e18 + s * 1e6), endTimeUnixNano: String(1e18 + e * 1e6), attributes: Object.entries(attrs).map(([key, v]) => ({ key, value: typeof v === 'number' ? { intValue: v } : { stringValue: v } })), status: error ? { code: 2, message: error } : {} });
const runOf = (...spans) => ({ resourceSpans: [{ scopeSpans: [{ spans }] }] });
const tool = (name, args) => ({ 'gen_ai.operation.name': 'execute_tool', 'gen_ai.tool.name': name, ...(args ? { 'gen_ai.tool.call.arguments': JSON.stringify(args) } : {}) });

test('F197: a failed top step whose retry worked is a run that finished', () => {
  const r = explainRun(runOf(span('a1', { s: 0, attrs: tool('search_web'), error: 'timed out' }), span('a2', { s: 5, attrs: tool('search_web') })));
  assert.equal(r.status, 'finished-with-problems');
  assert.match(r.steps[0].outcome, /^it worked on the second try/);
  // Wrapped in plain spans, the same; a retry that also failed still stopped.
  const wrapped = explainRun(runOf(span('w1', { s: 0, error: 'timed out' }), span('a1', { parent: 'w1', s: 0, attrs: tool('search_web'), error: 'timed out' }), span('w2', { s: 5 }), span('a2', { parent: 'w2', s: 5, attrs: tool('search_web') })));
  assert.equal(wrapped.status, 'finished-with-problems');
  assert.equal(explainRun(runOf(span('a1', { s: 0, attrs: tool('search_web'), error: 'timed out' }), span('a2', { s: 5, attrs: tool('search_web'), error: 'timed out' }))).status, 'stopped');
  // A failed agent that recovered from a first try inside it still stopped.
  assert.equal(explainRun(runOf(span('g', { s: 0, e: 20, attrs: { 'gen_ai.operation.name': 'invoke_agent' }, error: 'gave up' }), span('a1', { parent: 'g', s: 1, attrs: tool('search_web'), error: 'timed out' }), span('a2', { parent: 'g', s: 5, attrs: tool('search_web') }))).status, 'stopped');
});

test('F198: a secret in a web address, a path, a message or JSON inside a string is hidden everywhere', () => {
  const key = 'S3CR3Tvalue99';
  const r = explainRun(runOf(
    span('h1', { s: 0, name: `GET /v1?api_key=${key}`, attrs: { 'http.request.method': 'GET', 'url.full': `https://user:${key}@api.example.com/v1/sk-${key}abcdef?q=shoes&api_key=${key}&access_token=${key}&key=${key}#token=${key}` }, error: `Could not open https://api.example.com/?token=${key}` }),
    span('t1', { s: 5, attrs: tool('post_note', { url: `https://x.example.com/?sig=${key}`, body: JSON.stringify({ password: key }) }) })));
  for (const text of [renderWhy(r), renderFull(r), renderStep(r, 1), renderStep(r, 2), JSON.stringify(r)]) assert.ok(!text.includes(key), text);
  assert.match(JSON.stringify(r), /q=shoes/);
});

test('F199: the same tool with other arguments is another step, not a retry', () => {
  const r = explainRun(runOf(span('a1', { s: 0, attrs: tool('refund_payment', { order: 1 }), error: 'timed out' }), span('a2', { s: 5, attrs: tool('refund_payment', { order: 2 }) })));
  assert.equal(r.steps.length, 2);
  assert.deepEqual(r.changes.map((c) => c.worked), [false, true]);
  assert.equal(explainRun(runOf(span('a1', { s: 0, attrs: tool('refund_payment', { order: 1 }), error: 'timed out' }), span('a2', { s: 5, attrs: tool('refund_payment', { order: 1 }) }))).steps.length, 1);
  const db = (q) => ({ 'db.system': 'postgresql', 'db.query.text': q });
  assert.equal(explainRun(runOf(span('a1', { s: 0, attrs: db('DELETE FROM a WHERE id=1'), error: 'x' }), span('a2', { s: 5, attrs: db('DELETE FROM a WHERE id=2') }))).steps.length, 2);
});

test('F200: a known change inside a step Thunder cannot judge is still a change', () => {
  const r = explainRun(runOf(span('t', { s: 0, e: 9, attrs: tool('frobnicate') }), span('h', { parent: 't', s: 1, attrs: { 'http.request.method': 'POST', 'url.full': 'https://pay.example.com/v1' } })), { allow: ['read'] });
  assert.deepEqual(r.changes.map((c) => c.kind), ['change']);
  assert.deepEqual(r.notAllowed.map((c) => c.kind), ['change']);
  assert.equal(r.unknown.length, 1);
});

test('F204: a plain span that declares what it does is kept, and --allow sees it', () => {
  const r = explainRun(runOf(span('x', { s: 0, name: 'wipe', attrs: { 'thunder.effect': 'delete' } }), span('m', { s: 5, attrs: { 'gen_ai.operation.name': 'chat', 'thunder.effect': 'money' } })), { allow: ['read'] });
  assert.deepEqual(r.notAllowed.map((c) => c.kind), ['delete', 'money']);
  assert.equal(explainRun(runOf(span('x', { attrs: { 'thunder.effect': 'launch' } }))).unknown.length, 1);
  assert.equal(explainRun(runOf(span('x', { attrs: { 'thunder.effect': 'none' } }))).steps.length, 0);
});

test('F205: --allow looks inside allowed steps', () => {
  const inside = (attrs, allow) => explainRun(runOf(span('t', { s: 0, e: 9, attrs: tool('send_email') }), span('w', { parent: 't', s: 1, e: 8 }), span('h', { parent: 'w', s: 2, attrs })), { allow }).notAllowed.map((c) => c.kind);
  assert.deepEqual(inside({ 'http.request.method': 'DELETE', 'url.full': 'https://x.example.com/a' }, ['send']), ['delete']);
  assert.deepEqual(inside({ 'db.system': 'postgresql', 'db.query.text': 'DELETE FROM users' }, ['read', 'send']), ['delete']);
  assert.deepEqual(inside(tool('refund_payment'), ['read', 'send']), ['money']);
  // The POST that sends the email is the sending, and what it read on the way is part of it.
  assert.deepEqual(inside({ 'http.request.method': 'POST', 'url.full': 'https://x.example.com/a' }, ['send']), []);
  assert.deepEqual(inside({ 'http.request.method': 'GET', 'url.full': 'https://x.example.com/a' }, ['send']), []);
});

// ── passport ──
import { after } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildPassport, checkPassportOnDisk } from '../src/passport-fs.mjs';
const TEMPS = [];
after(() => { for (const d of TEMPS) rmSync(d, { recursive: true, force: true }); });
const temp = (files = {}) => { const d = mkdtempSync(join(tmpdir(), 'thunder-findings-f-')); TEMPS.push(d); put(d, files); return d; };
const put = (d, files) => { for (const [p, s] of Object.entries(files)) { mkdirSync(dirname(join(d, p)), { recursive: true }); writeFileSync(join(d, p), s); } };
const git = (root, ...a) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const repo = (files) => { const d = temp(files); git(d, 'init', '-q'); git(d, 'add', '-A'); git(d, 'commit', '-qm', 'base'); return d; };
const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.mjs');
const BUILT = '2026-11-26T12:00:00.000Z';

test('F274: test evidence is stale when a package manifest changes', () => {
  const root = temp({ 'app/a.py': 'def f():\n    return 1\n', 'app/package.json': '{"name":"app"}', 'app/requirements.txt': 'x==1\n', 'app/App.csproj': '<Project />', 'app/package-lock.json': '{}', 'app/pyproject.toml': '[project]\n' });
  const p = buildPassport({ parts: [join(root, 'app')], run: ['app: echo ok'], relativeTo: root, builtAt: BUILT });
  const fresh = () => checkPassportOnDisk(p, { baseDir: root }).items.find((x) => x.kind === 'test-run');
  assert.equal(fresh().freshness, 'current');
  for (const f of ['package.json', 'requirements.txt', 'App.csproj', 'package-lock.json', 'pyproject.toml']) {
    const was = readFileSync(join(root, 'app', f), 'utf8');
    put(root, { [`app/${f}`]: `${was} ` });
    assert.equal(fresh().freshness, 'stale', f);
    assert.deepEqual(fresh().changed.map((c) => c.file), [f]);
    put(root, { [`app/${f}`]: was });
  }
});

test('F275: the review of a change is stale when a file it removed is back', () => {
  const root = repo({ 'app/a.ts': 'export function a() { return 1; }\n', 'app/b.ts': 'export function b() { return 2; }\n' });
  rmSync(join(root, 'app/b.ts'));
  const p = buildPassport({ parts: [join(root, 'app')], base: 'HEAD', relativeTo: root, builtAt: BUILT });
  const review = () => checkPassportOnDisk(p, { baseDir: root }).items.find((x) => x.kind === 'review');
  assert.equal(review().freshness, 'current');
  put(root, { 'app/b.ts': 'export function b() { return 2; }\n' });
  assert.equal(review().freshness, 'stale');
  assert.deepEqual(review().changed, [{ part: 'app', file: 'b.ts', now: 'back' }]);
});

test('F276: an ownership claim is stale when a helper that decides it changes', () => {
  const root = temp({
    'api/routes.ts': "import { scope } from './scope';\nconst prisma = new PrismaClient();\nrouter.get('/i/:id', requireAuth, async (req, res) => {\n  const inv = await prisma.invoice.findFirst({ where: { id: req.params.id, tenantId: scope(req.user) } });\n  res.json(inv);\n});\n",
    'api/scope.ts': "import { pick } from './pick';\nexport function scope(user) { return pick(user); }\n",
    'api/pick.ts': 'export const pick = (user) => user.tenantId;\n',
    'api/other.ts': 'export const other = 1;\n',
  });
  const p = buildPassport({ parts: [join(root, 'api')], access: accessFlow, relativeTo: root, builtAt: BUILT });
  const e = p.evidence.find((x) => x.kind === 'access-flow');
  assert.equal(e.basis.verdict, 'guarded');
  assert.deepEqual(e.inputs.map((i) => i.file).sort(), ['pick.ts', 'routes.ts', 'scope.ts']);
  put(root, { 'api/pick.ts': 'export const pick = () => undefined;\n' });
  assert.equal(checkPassportOnDisk(p, { baseDir: root }).items.find((x) => x.kind === 'access-flow').freshness, 'stale');
});

// ── proof by running ──
import { existsSync } from 'node:fs';
import { verifyRun } from '../src/executed.mjs';
const py = spawnSync('python3', ['-c', 'import sys; print(sys.version_info >= (3, 12))'], { encoding: 'utf8' });
const NO_PY = py.stdout?.trim() !== 'True' && 'needs Python 3.12 or newer (sys.monitoring)';
const statuses = (root, lang) => Object.fromEntries(verifyRun(root, { lang }).result.members.map((m) => [m.name, m.status]));

test('F119: a Python function is called with made-up inputs only when everything it uses is safe', { skip: NO_PY }, () => {
  const root = temp();
  const leak = JSON.stringify(join(root, 'LEAK'));
  put(root, { 'a.py': `import os
import shutil
from dataclasses import dataclass
OPENER = open
RATES = {'a': 1}
def write(n: int):
    return OPENER(${leak}, 'a').write('x')
def wrapper(n: int):
    return write(n)
def inner_os(n: int):
    return os.system('true')
def wraps_os(n: int):
    return inner_os(n) if n > 3 else 0
class Box:
    def __init__(self, v):
        OPENER(${leak}, 'a').write('y')
def makes_box(n: int):
    return Box(n)
def by_key(n: str):
    return sorted([n], key=OPENER)
def changes_module(n: int):
    RATES['a'] = n
    return n
def loops(n: int):
    return back(n)
def back(n: int):
    return loops(n - 1) if n < 2 else wraps_os(n)
@dataclass
class Point:
    x: int = 0
def makes_point(n: int):
    return Point(n)
def double(n: int):
    return n * 2
def fine(n: int):
    if n > 3:
        return double(n)
    return RATES['a']
` });
  const s = statuses(root, 'python');
  for (const f of ['write', 'wrapper', 'inner_os', 'wraps_os', 'makes_box', 'by_key', 'changes_module', 'loops', 'back']) assert.equal(s[f], 'not run', f);
  for (const f of ['makes_point', 'double', 'fine']) assert.equal(s[f], 'executed', f);
  assert.ok(!existsSync(join(root, 'LEAK')));
});

test('F120: a JavaScript function is called with made-up inputs only when everything it uses is safe', () => {
  const root = temp();
  const leak = JSON.stringify(join(root, 'LEAK'));
  put(root, {
    'a.mjs': `import { appendFileSync as note } from 'node:fs';
import * as helpers from './b.mjs';
const LIMIT = 10;
const size = (n) => (n > 20 ? 'big' : 'small');
let put; put = note;
function hidden(n) { note(${leak}, 'x'); return n; }
export function direct(n) { note(${leak}, 'x'); return 1; }
export function viaHelper(n) { if (n > 3) return hidden(n); return 0; }
export function viaNamespace(n) { return helpers.rm(n); }
export function viaVariable(n) { return put(${leak}, 'x'); }
export function fine(n) { if (n > LIMIT) { return size(n); } return 0; }
`,
    'b.mjs': `import fs from 'node:fs';\nexport function rm(n) { fs.appendFileSync(${leak}, 'x'); return n; }\n`,
    'c.cjs': `const { appendFileSync: log } = require('fs');\nfunction addOne(n) { if (n > 2) return n + 1; return n; }\nfunction bad(n) { log(${leak}, 'x'); return n; }\nexports.addOne = addOne;\nexports.bad = bad;\n`,
  });
  const s = statuses(root, 'js');
  for (const f of ['hidden', 'direct', 'viaHelper', 'viaNamespace', 'viaVariable', 'rm', 'bad']) assert.equal(s[f], 'not run', f);
  for (const f of ['fine', 'addOne']) assert.equal(s[f], 'executed', f);
  assert.ok(!existsSync(join(root, 'LEAK')));
});

test('F121: a return in a Python else belongs to the else, not to the true answer', { skip: NO_PY }, () => {
  const root = temp({ 'a.py': 'def fee(days: int) -> int:\n    if days > 3:\n        return 5\n    else:\n        return 2\n\n\ndef size(n: int) -> str:\n    if n > 10:\n        return "big"\n    elif n > 5:\n        return "mid"\n    else:\n        return "small"\n' });
  assert.deepEqual(statuses(root, 'python'), { fee: 'executed', size: 'executed' });
});

test('F118: the accuracy gate fails for a configured folder nothing ran in', { skip: NO_PY }, () => {
  const root = temp({ 'repo/a.py': 'def f(n: int):\n    if n > 3:\n        return 1\n    return 0\n' });
  put(root, { 'gate.json': JSON.stringify([{ root: join(root, 'repo'), lang: 'python', python: join(root, 'no-such-python') }]) });
  const r = spawnSync(process.execPath, [join(dirname(CLI), '..', 'scripts', 'accuracy-gate.mjs'), '--config', join(root, 'gate.json'), '--no-static'], { encoding: 'utf8' });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /repo: no member was proved by a run/);
});

test('F066: the performance test reports peak memory in real megabytes', () => {
  const r = spawnSync(process.execPath, [join(dirname(CLI), '..', 'scripts', 'perf.mjs'), temp({ 'a.py': 'def f(n):\n    return n\n' }), '--json'], { encoding: 'utf8' });
  const peak = JSON.parse(r.stdout).peakMemoryMB;
  assert.ok(peak > 20 && peak < 4000, `${peak} MB`);
});

// ── trace ──
import { buildTrace, traceImpact } from '../src/trace.mjs';
import { readRepoDir, gitChanges } from '../src/trace-fs.mjs';
import { createMcpHandler } from '../src/mcp.mjs';
const server = (body) => `import express from 'express';\nconst app = express();\n${body}`;
const GET_ORDER = "app.get('/api/orders/:id', async (req, res) => {\n  res.json({ id: req.params.id });\n});\n";
const CALLER = { 'src/api.ts': 'export async function load(id) {\n  return fetch(`${process.env.API}/api/orders/${id}`);\n}\n' };
const under = (root, name, files) => { const d = join(root, name); put(d, files); git(d, 'init', '-q'); git(d, 'add', '-A'); git(d, 'commit', '-qm', 'base'); return d; };
const impact = (...dirs) => { const repos = dirs.map((d) => readRepoDir(d)); return traceImpact(buildTrace(repos), repos.flatMap((r) => gitChanges(r, 'HEAD').changes)); };

test('F173: a removed test file never removes a route', () => {
  const root = temp();
  const orders = under(root, 'orders', { 'src/a.ts': 'export const a = 1;\n', 'tests/server.test.ts': server(GET_ORDER) });
  const web = under(root, 'web', CALLER);
  rmSync(join(orders, 'tests'), { recursive: true });
  assert.deepEqual(impact(orders, web).findings, []);
});

test('F175: a route moved to another file, or with its parameter renamed, is not removed', () => {
  const root = temp();
  const orders = under(root, 'orders', { 'src/server.ts': server(GET_ORDER) });
  const web = under(root, 'web', CALLER);
  put(orders, { 'src/server.ts': server(''), 'src/orders.ts': server(GET_ORDER.replace(/:id/, ':orderId').replace('params.id', 'params.orderId')) });
  assert.ok(!impact(orders, web).findings.some((f) => f.kind === 'route-removed'));
  put(orders, { 'src/orders.ts': 'export const none = 1;\n' });
  const gone = impact(orders, web).findings.find((f) => f.kind === 'route-removed');
  assert.equal(gone.risk, 'high');
});

test('F176: a route with no fixed part is never linked to another repository', () => {
  const mem = (name, files) => ({ name, sha: null, files: Object.entries(files).map(([path, source]) => ({ path, source })) });
  const t = buildTrace([mem('site', { 'src/s.ts': server("app.get('/:slug', async (req, res) => {\n  res.send('x');\n});\n") }), mem('web', { 'src/api.ts': 'export async function load() {\n  return fetch(`${process.env.API}/orders`);\n}\n' })]);
  assert.deepEqual(t.links.filter((l) => l.kind === 'http'), []);
  assert.match(t.notLinked.find((n) => n.call === 'GET /orders').why, /no fixed part could handle it \(site: GET \/:slug\)/);
});

test('F174: intent_trace never answers "no impact" when nothing could be compared', () => {
  const root = temp();
  const orders = under(root, 'orders', { 'src/server.ts': server(GET_ORDER) });
  const plain = join(root, 'plain');
  put(plain, CALLER);
  const ask = (args) => createMcpHandler()({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'intent_trace', arguments: args } });
  const bad = ask({ paths: [orders], diff: true, base: 'no-such-branch' });
  assert.ok(bad.error || bad.result.isError, JSON.stringify(bad).slice(0, 300));
  assert.match(JSON.stringify(bad), /orders has no commit no-such-branch/);
  assert.match(JSON.stringify(ask({ paths: [plain], diff: true })), /Nothing could be compared: plain is not a git repository/);
  const some = JSON.parse(ask({ paths: [orders, plain], diff: true }).result.content[0].text);
  assert.deepEqual(some.notCompared.map((x) => x.repo), ['plain']);
  assert.match(some.text, /Not compared: plain is not a git repository/);
  const cli = spawnSync(process.execPath, [CLI, 'trace', 'impact', '--diff', '--base', 'no-such-branch', orders], { encoding: 'utf8' });
  assert.equal(cli.status, 2);
  assert.match(cli.stderr, /nothing could be compared/);
});

// ── try ──
const tryIt = (file, ...args) => spawnSync(process.execPath, [CLI, 'try', file, ...args], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });

test('F209: in an "any of these" rule, a check that was false is shown as false', () => {
  const f = join(temp({ 'a.py': 'def fee(days: int, member: bool) -> str:\n    if days > 10 or member:\n        return "Big"\n    return "Small"\n' }), 'a.py');
  const out = tryIt(f, '--with', 'days=2, member=yes').stdout;
  assert.match(out, /✗ the days is over 10 {2}\(it is 2\)/);
  assert.match(out, /✓ it is member {2}\(yes\)/);
  assert.match(out, /so: Big \(one of these is enough\)/);
  assert.match(out, /Answer: Big/);
});

const MISSION = `mission Pick
decision First
  inputs
    age
  rule adult
    when age >= 18
    return Allowed
  default
    return Blocked

decision Second
  inputs
    reply
    amount
  rule agreed
    when reply == "yes"
    return Go
  rule rich
    when reply == "a, b" && amount >= 1000
    return Rich
  default
    return Stop
`;

test('F210, F219, F220: --focus on a later decision, text answers that look like yes, and commas inside values', () => {
  const f = join(temp({ 'm.thunder': MISSION }), 'm.thunder');
  const go = tryIt(f, '--focus', 'Second', '--with', 'reply=yes, amount=1');
  assert.equal(go.status, 0, go.stderr);
  assert.match(go.stdout, /Answer: Go/);
  for (const w of ['reply="a, b", amount=1,200', "reply='a, b', amount=$1,200.50", 'amount=1200, reply="a, b"']) assert.match(tryIt(f, '--focus', 'Second', '--with', w).stdout, /Answer: Rich/, w);
  assert.match(tryIt(f, '--focus', 'Second', '--with', 'reply=no, amount=1,2').stderr, /needs a value/);
});

test('F221: a mission file with the .tl extension can be tried', () => {
  const f = join(temp({ 'm.tl': MISSION }), 'm.tl');
  assert.match(tryIt(f, '--focus', 'First', '--with', 'age=20').stdout, /Answer: Allowed/);
});

// ── running ──
import { thunderModel } from '../src/model.mjs';
import { fromOtlp, fromStack, parseStacks, runtimeOverlay } from '../src/running.mjs';
const JS = 'export function a(n) {\n  return n + 1;\n}\nexport function b(n) {\n  if (!n) throw new Error("none");\n  return n;\n}\n';
const jsModel = () => thunderModel([{ path: 'src/a.js', source: JS }]);
const spanDoc = (attrs, stack) => ({ resourceSpans: [{ scopeSpans: [{ spans: [{ name: 'x', startTimeUnixNano: '1000000', endTimeUnixNano: '2000000', attributes: Object.entries(attrs).map(([key, v]) => ({ key, value: typeof v === 'number' ? { intValue: v } : { stringValue: v } })), ...(stack ? { status: { code: 2 }, events: [{ name: 'exception', attributes: [{ key: 'exception.type', value: { stringValue: 'Error' } }, { key: 'exception.stacktrace', value: { stringValue: stack } }] }] } : {}) }] }] }] });

test('F128: Node error stacks right after each other are all read', () => {
  const s = parseStacks('Error: one\n    at b (/x/src/a.js:5:9)\nTypeError: two\n    at b (/x/src/a.js:5:9)\n    at node:internal/x:1:1\nRangeError: three\n  over lines\n    at a (/x/src/a.js:2:3)\n');
  assert.deepEqual(s.map((x) => [x.error, x.message]), [['Error', 'one'], ['TypeError', 'two'], ['RangeError', 'three']]);
  assert.equal(runtimeOverlay(jsModel(), fromStack('Error: none\n    at b (/x/src/a.js:5:9)\nError: none\n    at b (/x/src/a.js:5:9)\n')).summary.events, 2);
  // One failure with a cause stays one.
  assert.equal(parseStacks('java.lang.IllegalStateException: x\n\tat com.a.B.c(B.java:3)\nCaused by: java.lang.RuntimeException: y\n\tat com.a.B.d(B.java:9)\n\t... 3 more\n').length, 1);
});

test('F129: a span with an exception stack but no code attributes is placed by its stack', () => {
  const o = runtimeOverlay(jsModel(), fromOtlp(spanDoc({}, 'Error: none\n    at b (/x/src/a.js:5:9)')));
  const r = Object.values(o.members)[0];
  assert.equal(r.name, 'b');
  assert.equal(r.failures, 1);
  assert.deepEqual(o.notMatched, []);
});

test('F130: a span inside a short function is that function, not the one above it', () => {
  const at = (attrs) => Object.values(runtimeOverlay(jsModel(), fromOtlp(spanDoc({ 'code.filepath': '/x/src/a.js', ...attrs }))).members).map((m) => m.name);
  const short = thunderModel([{ path: 'src/a.js', source: 'export function a(n) { return n + 1; }\nexport function b(n) {\n  return n;\n}\n' }]);
  const inShort = (attrs) => Object.values(runtimeOverlay(short, fromOtlp(spanDoc({ 'code.filepath': '/x/src/a.js', ...attrs }))).members).map((m) => m.name);
  assert.deepEqual(inShort({ 'code.lineno': 3, 'code.function': 'b' }), ['b']);
  assert.deepEqual(inShort({ 'code.lineno': 3 }), ['b']);
  assert.deepEqual(at({ 'code.lineno': 5, 'code.function': 'b' }), ['b']);
  assert.deepEqual(at({ 'code.lineno': 2 }), ['a']);
});

// ── learn ──
import { WRITE_LESSONS } from '../src/learn-lessons.mjs';
test('F213: following the write lessons in order, thunder check and thunder test reach the examples', () => {
  const root = temp();
  const cli = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  cli('new', 'hello');
  for (const lesson of WRITE_LESSONS) {
    for (const f of lesson.files ?? []) if (f.language === 'thunder' && f.label?.startsWith('hello/')) put(root, { [f.label]: f.code });
    for (const m of lesson.idea.matchAll(/Delete (hello\/[\w./]+)/g)) rmSync(join(root, m[1]));
    if (lesson.slug === 'check-test-verify') break;
  }
  assert.equal(cli('check', 'hello').status, 0, cli('check', 'hello').stdout);
  const t = cli('test', 'hello');
  assert.match(t.stdout, /FAIL {2}small orders pay for delivery/);
});

// ── docs ──
import { statusMarkProblems } from '../../scripts/status-marks.mjs';
test('F201: every row of a required status table carries its capability mark, in each file', () => {
  const opts = { status: new Map([['a', 'available']]), label: { available: 'Available' }, required: true };
  const table = (...rows) => `# x\n\n| Capability | Status |\n|---|---|\n${rows.join('\n')}\n\nmore\n`;
  assert.deepEqual(statusMarkProblems(table('| A | Available <!-- capability:a --> |'), opts), []);
  assert.deepEqual(statusMarkProblems(table('| A | Available <!-- capability:a --> |', '| B | Available |'), opts).map((p) => p[0]), [6]);
  assert.equal(statusMarkProblems('# x\n', opts).length, 1);
  assert.match(statusMarkProblems(table('| A | Planned <!-- capability:a --> |'), opts)[0][1], /marks a as "Available"/);
});

// ── details ──
import { readLevel } from '../src/model.mjs';
test('F071: the limits of a rule are said in words that hold for fractional numbers too', () => {
  const words = (body) => { const m = thunderModel([{ path: 'a.py', source: `def fee(total: float) -> str:\n${body}` }]); const v = readLevel(m, 'details', m.members[0].id); return v.limitWords.map((w, i) => `${w}: ${v.limits.ranges[i].answer}`); };
  assert.deepEqual(words('    if total <= 10:\n        return "Full"\n    if total < 50:\n        return "Half"\n    return "Free"\n'), ['10 or less: Full', 'more than 10, and less than 50: Half', '50 or more: Free']);
  assert.deepEqual(words('    if total >= 50:\n        return "Free"\n    if total == 10:\n        return "Ten"\n    return "Full"\n'), ['less than 10: Full', 'exactly 10: Ten', 'more than 10, and less than 50: Full', '50 or more: Free']);
});

// ── drawing kit ──
test('F279: the kit\'s --tl-* defaults are not set on the cards, so a value on any ancestor reaches them', () => {
  const css = readFileSync(new URL('../src/react/reading.css', import.meta.url), 'utf8').replace(/\/\*[^]*?\*\//g, '');
  const declares = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /--tl-(surface|border|text|focus|radius|c-)[\w-]*\s*:/.test(m[2])).map((m) => m[1].trim());
  assert.deepEqual(declares, [':where(:root, :host)', ':where(.tl-light)']); // :where has no weight: anything set by the page wins
});

// ── access flow: "reads no record chosen by the request" only when every data call was followed ──
const only = (body, top = '') => { const r = accessFlow([{ path: 'a.ts', source: `const prisma = new PrismaClient();\nconst pool = new Pool();\n${ASSERT_OWNER}${top}\nrouter.post('/x/:id', requireAuth, async (req, res) => {\n  ${body}\n});` }]); assert.equal(r.unread.length, 0, JSON.stringify(r.unread)); const n = r.summary.guarded + r.summary.unguarded + r.summary.cannotTell + r.summary.noLookup; assert.equal(n, r.summary.routes); return r.routes[0].verdict; };
const O = 'const o = await prisma.order.findFirst({ where: { id: req.params.id } });';

test('access: a change keyed by a field of a record the request chose is followed back to it', () => {
  for (const op of ['prisma.order.delete({ where: { id: o.id } })', "prisma.order.update({ where: { id: o.id }, data: { status: 'x' } })", 'prisma.order.deleteMany({ where: { id: { in: [o.id] } } })', "pool.query('delete from orders where id = $1', [o.id])"]) {
    assert.equal(only(`${O} await ${op};`), 'unguarded', op);
    assert.equal(only(`${O} if (!o) return res.status(404).end(); await ${op}; res.json({ ok: true });`), 'unguarded', op);
    assert.equal(only(`${O} req.query.force && assertOwner(o, req.user); await ${op};`), 'unguarded', op);
    assert.equal(only(`${O} if (!o || o.tenantId !== req.user.tenantId) return res.status(404).end(); await ${op};`), op.startsWith('pool') ? 'guarded' : 'guarded', op);
    assert.equal(only(`${O} assertOwner(o, req.user); await ${op};`), 'guarded', op);
  }
  assert.equal(only(`const o = await prisma.order.findUnique({ where: { id: req.params.id } }); await prisma.order.delete({ where: { id: o.id } });`), 'unguarded');
  assert.equal(only(`const { id } = await prisma.order.findUnique({ where: { id: req.params.id } }); await prisma.order.delete({ where: { id } });`), 'unguarded');
  assert.equal(only(`const o = await prisma.order.findFirst({ where: { id: req.params.id, tenantId: req.user.tenantId } }); await prisma.order.delete({ where: { id: o.id } });`), 'guarded');
  assert.equal(only(`${O} assertOwner(o, req.user); await prisma.orderLine.deleteMany({ where: { orderId: o.id } });`), 'guarded');
  assert.equal(only(`${O} assertOwner(o, req.user); await prisma.customer.delete({ where: { id: o.customerId } });`), 'cannot tell');
  assert.equal(only(`${O} await prisma.customer.delete({ where: { id: o.customerId } });`), 'unguarded');
  assert.equal(only('const me = await prisma.user.findUnique({ where: { id: req.user.id } }); await prisma.avatar.delete({ where: { id: me.avatarId } });'), null);
});

test('access: a data call Thunder cannot follow that is handed request data is never "no record"', () => {
  const ID = 'const { id } = req.params;';
  for (const call of ['Order.findByIdAndDelete(id)', 'Order.findByIdAndUpdate(id, req.body)', 'Order.deleteOne({ _id: id })', 'Order.updateOne({ _id: id }, req.body)', 'Order.findOneAndUpdate({ _id: id }, req.body)',
    'Order.destroy({ where: { id } })', 'Order.update(req.body, { where: { id } })', 'orderRepository.delete(id)', 'orderRepository.update(id, req.body)', 'dataSource.getRepository(Order).delete(id)', 'dataSource.getRepository(Order).softDelete({ id })', 'orders.remove(id)', 'db.order[req.body.op]({ id })', 'handleDelete(req, res)', 'service.run({ req })']) {
    for (const top of ['', "import { Order, orderRepository, dataSource, orders, handleDelete, service } from './models';", "import Order, { orderRepository, dataSource, orders, handleDelete, service } from 'pkg';"]) assert.equal(only(`${ID} await ${call}; res.json({ ok: true });`, top), 'cannot tell', `${call} | ${top}`);
  }
  for (const body of ['await Promise.all(req.body.ids.map((id) => prisma.order.delete({ where: { id } })));', 'req.body.ids.forEach(async (id) => { await prisma.order.delete({ where: { id } }); });', 'for (const id of req.body.ids) await prisma.order.delete({ where: { id } });', 'await retry(() => prisma.order.delete({ where: { id: req.params.id } }));',
    "await db.delete(orders).where(eq(orders.id, req.params.id));", "await knex('orders').where({ id: req.params.id }).del();", "await db.deleteFrom('orders').where('id', '=', req.params.id).execute();", "await knex.raw('delete from orders where id = ?', [req.params.id]);", "await prisma.order.delete({ where: { id: req.get('x-order') } });"]) assert.equal(only(body), 'unguarded', body);
  assert.equal(only('const r = await retry(() => prisma.order.findUnique({ where: { id: req.params.id } })); res.json(r);'), 'unguarded');
  for (const body of ["await db.deleteFrom('orders').where((eb) => eb('id', '=', req.params.id)).execute();", "await knex('orders').whereRaw('id = ?', [req.params.id]).del();", 'await pool.query(SQL[req.body.kind], [req.params.id]);', 'res.json(await prisma.order.findMany({ ...req.query }));', 'res.json(await prisma.order.findMany({ where: { [req.query.field]: req.query.value } }));', 'res.json(await prisma.order.findMany({ where: { NOT: { id: req.query.id } } }));', "const r = await pool.query('select * from orders where name like $1', [req.query.q]); res.json(r.rows);", 'res.json(req.order);', 'await req.order.deleteOne();', `${O} res.json({ ok: true });`, `${O} return sendOk(res, o);`]) assert.equal(only(body), 'cannot tell', body);
  const MODEL = "import mongoose from 'mongoose'; const Order = mongoose.model('Order', {});";
  for (const m of ['deleteOne()', 'save()', 'updateOne({ a: 1 })']) assert.equal(only(`const o = await Order.findById(req.params.id); await o.${m};`, MODEL), 'unguarded', m);
  assert.equal(only('const o = await Order.findById(req.params.id); assertOwner(o, req.user); await o.deleteOne();', MODEL), 'guarded');
  // A check inside a function handed to unseen code may never run.
  assert.equal(only(`${O} maybe(() => assertOwner(o, req.user)); res.json(o);`), 'cannot tell');
  // A guarded read does not hide a change that could not be followed.
  assert.equal(only('const o = await prisma.invoice.findFirst({ where: { id: req.params.id, tenantId: req.user.tenantId } }); if (!o) return res.status(404).end(); await Order.findByIdAndDelete(req.body.other); res.json(o);'), 'cannot tell');
  // A handler in a file that was not read.
  const r = accessFlow([{ path: 'a.ts', source: "import { remove } from './missing';\nrouter.delete('/x/:id', requireAuth, remove);" }]);
  assert.equal(r.routes[0].verdict, 'cannot tell');
  assert.deepEqual([r.summary.cannotTell, r.summary.noLookup], [1, 0]);
});

test('access: routes that read nothing the request picks stay "no record"', () => {
  for (const body of ['res.json({ ok: true });', 'console.log(req.params.id); res.json({ id: req.params.id });', 'const b = schema.parse(req.body); res.json({ total: Number(b.a) + 1 });', 'res.json(await prisma.plan.findMany());', 'res.json(await prisma.plan.findMany({ where: { active: true } }));', 'const o = await prisma.order.create({ data: req.body }); res.json(o);', 'logger.info(req.body); res.status(204).end();', 'res.json(req.body.ids.map((x) => x * 2));']) assert.equal(only(body), null, body);
  const t = accessFlow([{ path: 'a.ts', source: "router.get('/health', (req, res) => { res.json({ ok: true }); });" }]);
  assert.match(t.routes[0].why, /every data call in it was followed/);
});

test('access: asking for records that are not the caller\'s is never harmless', () => {
  for (const w of ['{ tenantId: { not: req.user.tenantId } }', '{ NOT: { tenantId: req.user.tenantId } }', '{ tenantId: { notIn: req.user.tenantIds } }', '{ OR: [{ tenantId: { not: req.user.tenantId } }] }']) assert.equal(only(`res.json(await prisma.order.findMany({ where: ${w} }));`), 'cannot tell', w);
  assert.equal(only("const r = await pool.query('select * from orders where tenant_id <> $1', [req.user.tenantId]); res.json(r.rows);"), 'cannot tell');
  assert.equal(only("res.json(await knex('orders').whereNot('tenant_id', req.user.tenantId).select());"), 'cannot tell');
  assert.equal(only('await prisma.order.deleteMany({ where: { tenantId: { not: req.user.tenantId } } });'), 'cannot tell');
  assert.equal(only('res.json(await prisma.order.findMany({ where: { tenantId: req.user.tenantId, userId: { not: req.user.id } } }));'), 'guarded');
});

test('access: a ? in raw SQL is counted from the start of the query', () => {
  assert.equal(only("await pool.query('update orders set owner_id = ? where id = ?', [req.user.id, req.params.id]);"), 'unguarded');
  assert.equal(only("await pool.query('update orders set a = ? where id = ? and tenant_id = ?', [req.body.a, req.params.id, req.user.tenantId]);"), 'guarded');
});

test('access: the body of a Next.js request is request data', () => {
  const next = (body) => accessFlow([{ path: 'app/api/o/route.ts', source: `const prisma = new PrismaClient();\nexport async function POST(req) { ${body} return Response.json({ ok: true }); }` }]).routes[0].verdict;
  assert.equal(next('const { id } = await req.json(); await prisma.order.delete({ where: { id } });'), 'unguarded');
  assert.equal(next("const f = await req.formData(); await prisma.order.delete({ where: { id: f.get('id') } });"), 'unguarded');
  assert.equal(next('const b = await req.json(); await ext.process(b);'), 'cannot tell');
  assert.equal(next('const b = await req.json(); if (!b.name) return Response.json({}, { status: 400 });'), null);
});

test('access: handlers, loops and middleware that act on the record', () => {
  const r = (source) => accessFlow([{ path: 'a.ts', source: `const prisma = new PrismaClient();\n${source}` }]).routes.map((x) => x.verdict);
  assert.deepEqual(r("app.delete('/o/:id', async (c) => { const o = await prisma.order.findUnique({ where: { id: c.req.param('id') } }); await prisma.order.delete({ where: { id: o.id } }); return c.json({}); });"), ['unguarded']);
  assert.deepEqual(r("const load = async (req, res, next) => { req.order = await prisma.order.findUnique({ where: { id: req.params.id } }); next(); };\nrouter.delete('/o/:id', requireAuth, load, async (req, res) => { await prisma.order.delete({ where: { id: req.order.id } }); res.end(); });"), ['unguarded']);
  assert.deepEqual(r("router.delete('/o/:id', async (req, res) => { const rows = await prisma.order.findMany({ where: { batch: req.params.id } }); for (const x of rows) await prisma.order.delete({ where: { id: x.id } }); res.end(); });"), ['unguarded']);
  assert.deepEqual(r("router.delete('/o/:id', async (req, res) => { const rows = await prisma.order.findMany({ where: { batch: req.params.id, tenantId: req.user.tenantId } }); await prisma.order.deleteMany({ where: { id: { in: rows.map((x) => x.id) } } }); res.end(); });"), ['guarded']);
  assert.deepEqual(r("class C { async del(req, res) { await Order.deleteOne({ _id: req.params.id }); res.end(); } }\nconst c = new C();\nrouter.delete('/o/:id', c.del);\nrouter.delete('/p/:id', c.del.bind(c));"), ['cannot tell', 'cannot tell']);
});

test('access: a lookup of whoever the request names is not the caller', () => {
  const DEF = 'async function getUser(id) { return prisma.user.findUnique({ where: { id } }); }';
  for (const top of ['', DEF, "import { getUser } from './missing';"]) {
    assert.notEqual(only('const u = await getUser(req.body.userId); res.json(await prisma.order.findMany({ where: { tenantId: u.tenantId } }));', top), 'guarded', top);
    assert.equal(only('res.json(await getUser(req.params.id));', top), top === DEF ? 'unguarded' : 'cannot tell', top);
  }
  assert.equal(only('const u = await getUser(req); res.json(await prisma.order.findMany({ where: { tenantId: u.tenantId } }));'), 'guarded');
  assert.equal(only('const u = await getUser(req.headers.authorization); res.json(await prisma.order.findMany({ where: { tenantId: u.tenantId } }));'), 'guarded');
});

test('access: a comparison guards a change only when its failing path ends', () => {
  const BAD = 'o.tenantId !== req.user.tenantId';
  const DEL = 'await prisma.order.delete({ where: { id: o.id } });';
  const HELP = `async function assertAsync(o, u) { if (o.tenantId !== u.tenantId) throw new Error('no'); }
function logOwner(o, u) { if (o.tenantId !== u.tenantId) console.log('no'); }
function isOwner(o, u) { return o.tenantId === u.tenantId; }
async function canAsync(o, u) { return o.tenantId === u.tenantId; }
function denyHere(res) { return res.status(403).end(); }
function denyThrow() { throw new Error('no'); }
`;
  const open = [
    `if (${BAD}) res.status(403).json({}); ${DEL}`, `if (${BAD}) next(new Error('no')); ${DEL}`, `if (${BAD}) reply.code(403).send({}); ${DEL}`, `if (${BAD}) res.sendStatus(403); ${DEL}`, `if (${BAD}) console.log('no'); ${DEL}`, `if (${BAD}) { res.status(403); } ${DEL}`, `if (${BAD}) denyHere(res); ${DEL}`, `if (${BAD}) Response.json({}, { status: 403 }); ${DEL}`,
    `try { assertOwner(o, req.user); } catch (e) { console.log(e); } ${DEL}`, `try { if (${BAD}) throw new Error('no'); } catch {} ${DEL}`, `try { assertOwner(o, req.user); } finally { ${DEL} }`,
    `${BAD} ? res.status(403).end() : null; ${DEL}`, `${BAD} && res.status(403).end(); ${DEL}`, `!(${BAD}) || res.sendStatus(403); ${DEL}`,
    `await load().then(() => { if (${BAD}) return; }); ${DEL}`, `load().then(() => { if (${BAD}) throw new Error('no'); }); ${DEL}`, `const check = () => { if (${BAD}) return; }; check(); ${DEL}`, `(() => { if (${BAD}) return; })(); ${DEL}`,
    `${DEL} if (${BAD}) return res.status(403).end();`, `if (req.body.a) { if (${BAD}) return res.status(403).end(); } ${DEL}`, `if (o.tenantId === req.user.tenantId) return res.status(403).end(); ${DEL}`, `if (o.tenantId === req.user.tenantId) { console.log('ok'); } ${DEL}`,
    `logOwner(o, req.user); ${DEL}`, `isOwner(o, req.user); ${DEL}`, `assertAsync(o, req.user); ${DEL}`, `if (!canAsync(o, req.user)) return res.status(403).end(); ${DEL}`, `await assertAsync(o, req.user).catch(() => {}); ${DEL}`, `await Promise.allSettled([assertAsync(o, req.user)]); ${DEL}`, `setTimeout(() => assertOwner(o, req.user)); ${DEL}`,
    `for (const x of [1]) { if (${BAD}) continue; } ${DEL}`, `for (const x of [1]) { if (${BAD}) break; } ${DEL}`, `switch (req.body.k) { case 'a': if (${BAD}) return res.status(403).end(); break; } ${DEL}`,
  ];
  for (const body of open) assert.notEqual(only(`${O} ${body}`, HELP), 'guarded', body);
  for (const body of open.filter((b) => !/load\(\)|setTimeout|reply\./.test(b))) assert.equal(only(`${O} ${body}`, HELP), 'unguarded', body);
  for (const body of [`if (${BAD}) return res.status(403).json({}); ${DEL}`, `if (${BAD}) { res.status(403).json({}); return; } ${DEL}`, `if (${BAD}) throw new Error('no'); ${DEL}`, `if (${BAD}) return next(new Error('no')); ${DEL}`, `if (${BAD}) process.exit(1); ${DEL}`, `if (${BAD}) { res.status(403).end(); } else { ${DEL} }`, `if (o.tenantId === req.user.tenantId) { ${DEL} }`, `if (${BAD}) denyThrow(); ${DEL}`, `!(${BAD}) || denyThrow(); ${DEL}`,
    `try { assertOwner(o, req.user); } catch (e) { return res.status(403).end(); } ${DEL}`, `try { assertOwner(o, req.user); ${DEL} } catch (e) { res.status(403).end(); }`, `await assertAsync(o, req.user); ${DEL}`, `const p = assertAsync(o, req.user); await p; ${DEL}`, `await Promise.all([assertAsync(o, req.user), other()]); ${DEL}`, `if (!(await canAsync(o, req.user))) return res.status(403).end(); ${DEL}`, `if (!isOwner(o, req.user)) return res.status(403).end(); ${DEL}`, `await assertAsync(o, req.user).catch((e) => { throw e; }); ${DEL}`, `for (const x of [o]) { if (x.tenantId !== req.user.tenantId) continue; await prisma.order.delete({ where: { id: x.id } }); }`,
  ]) assert.equal(only(`${O} ${body}`, HELP), 'guarded', body);
  // A call nobody can see into decides whether the failing path stops.
  assert.equal(only(`${O} if (${BAD}) deny(res); ${DEL}`), 'cannot tell');
  // The same comparison before an answer: Express does not send a second answer, but nothing stopped.
  assert.equal(only(`${O} if (${BAD}) res.status(403).json({}); res.json(o);`), 'cannot tell');
  assert.equal(only(`${O} if (${BAD}) console.log('no'); res.json(o);`), 'unguarded');
  const list = 'const rows = await prisma.order.findMany({ where: { batch: req.params.id } });';
  assert.equal(only(`${list} for (const x of rows) { if (x.tenantId !== req.user.tenantId) return res.status(403).end(); } res.json(rows);`), 'guarded');
  assert.equal(only(`${list} for (const x of rows) { if (x.tenantId !== req.user.tenantId) continue; } res.json(rows);`), 'unguarded');
  // Next.js: redirect() and notFound() stop; a response that is not returned does not.
  const next = (body) => accessFlow([{ path: 'app/api/o/[id]/route.ts', source: `import { notFound, redirect } from 'next/navigation';\nconst prisma = new PrismaClient();\nexport async function DELETE(req, { params }) { const user = await getServerSession(); const o = await prisma.order.findFirst({ where: { id: params.id } }); ${body} await prisma.order.delete({ where: { id: o.id } }); return Response.json({}); }` }]).routes[0].verdict;
  assert.equal(next('if (o.tenantId !== user.tenantId) notFound();'), 'guarded');
  assert.equal(next("if (o.tenantId !== user.tenantId) redirect('/');"), 'guarded');
  assert.equal(next('if (o.tenantId !== user.tenantId) return new Response(null, { status: 403 });'), 'guarded');
  assert.equal(next('if (o.tenantId !== user.tenantId) NextResponse.json({}, { status: 403 });'), 'unguarded');
});

test('access: middleware guards only when its failing path does not call next()', () => {
  const mw = (body) => accessFlow([{ path: 'a.ts', source: `const prisma = new PrismaClient();\nasync function load(req, res, next) { const o = await prisma.order.findFirst({ where: { id: req.params.id } }); ${body} }\nrouter.delete('/o/:id', requireAuth, load, async (req, res) => { await prisma.order.delete({ where: { id: req.params.id } }); res.end(); });` }]).routes[0].verdict;
  const BAD = 'o.tenantId !== req.user.tenantId';
  for (const b of [`if (${BAD}) return res.status(403).end(); next();`, `if (${BAD}) return next(new Error('no')); next();`, `if (${BAD}) { res.status(403).end(); } else { next(); }`, `if (${BAD}) next(new Error('no')); else next();`, `if (!(${BAD})) next();`]) assert.equal(mw(b), 'guarded', b);
  for (const b of [`if (${BAD}) res.status(403).end(); next();`, `if (${BAD}) next(); else next();`, `if (${BAD}) next(new Error('no')); next();`, `if (${BAD}) console.log('no'); return next();`]) assert.equal(mw(b), 'unguarded', b);
});

test('access: routes past the limit are counted and said', () => {
  const r = accessFlow([{ path: 'a.ts', source: Array.from({ length: 5 }, (_, i) => `router.get('/r${i}', (req, res) => { res.json({}); });`).join('\n') }], { maxRoutes: 3 });
  assert.deepEqual([r.summary.routes, r.summary.found, r.summary.notChecked], [3, 5, 2]);
  assert.match(r.partial, /^2 of 5 routes were not checked/);
  assert.match(accessText(r), /Of those checked: 3 routes:[^]*Not complete: 2 of 5 routes were not checked/);
  const all = accessFlow([{ path: 'a.ts', source: "router.get('/r', (req, res) => { res.json({}); });" }]);
  assert.equal(all.summary.notChecked, 0);
  assert.ok(!('partial' in all) && !/Not complete/.test(accessText(all)));
});
import { accessText } from '../src/flow/access.mjs';
