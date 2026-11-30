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
