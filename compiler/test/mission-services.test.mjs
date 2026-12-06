// Services, events and APIs in Thunder's sentences, and profiles worked out from a mission's words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseIntent } from '../src/parse.mjs';
import { fileKind } from '../src/core/kind.mjs';
import { getCompletions } from '../src/intellisense.mjs';
import { tokenizeLine } from '../src/thunder-tokens.mjs';
import { upgradeMission, dropProfileLines, isSentenceMission } from '../src/mission-sentences.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const CLI = path.join(HERE, '..', 'src', 'cli.mjs');
const model = (src) => JSON.parse(JSON.stringify(parseIntent(src), (k, v) => (k === 'line' || k === 'sourceSpan' ? undefined : v)));

const OLD_SERVICE = `service BillingService
  owns
    Invoice
    PaymentAttempt
  consumes
    OrderApproved
  publishes
    InvoiceCreated
  database
    Postgres
  owner
    Finance Platform Team
`;
const SERVICE = `Service: Billing service
  Owns Invoice and PaymentAttempt
  Consumes OrderApproved
  Publishes InvoiceCreated
  Database: Postgres
  Owner: Finance Platform Team
`;

const OLD_EVENT = `event InvoiceCreated
  publishedBy
    BillingService
  consumedBy
    NotificationService
    ReportingService
  payload
    invoiceId: InvoiceId
    total: Money
  guarantees
    event is idempotent
  delivery at_least_once
  ordered_by Customer.id
`;
const EVENT = `Event: Invoice created
  Published by BillingService
  Consumed by NotificationService and ReportingService
  Payload: an InvoiceId and total as Money
  Delivery at_least_once
  Ordered by Customer.id
  Guarantee event is idempotent
`;

const OLD_API = `api CreateInvoice
  method
    POST
  path
    /invoices
  requires
    Auth
  errors
    NotFound
    Conflict
  input
    CreateInvoiceRequest
  output
    Invoice
`;
const API = `API: Create invoice
  POST /invoices
  Needs Auth
  Errors NotFound and Conflict
  Receive a CreateInvoiceRequest
  Give an Invoice
`;

test('a service in sentences is the same service as the older form', () => {
  const a = parseIntent(SERVICE).services[0];
  assert.deepEqual(a, parseIntent(OLD_SERVICE).services[0]);
  assert.deepEqual(a.owns, ['Invoice', 'PaymentAttempt']);
  assert.equal(a.database, 'Postgres');
  assert.equal(a.owner, 'Finance Platform Team');
});

test('an event in sentences: who sends it, who reacts, what it carries, and its promises', () => {
  const e = model(EVENT).events[0];
  assert.deepEqual(e, model(OLD_EVENT).events[0]);
  assert.deepEqual(e.consumedBy, ['NotificationService', 'ReportingService']);
  assert.deepEqual(e.payload.map((f) => `${f.name}:${f.type}`), ['invoiceId:InvoiceId', 'total:Money']);
  assert.deepEqual(e.guarantees, ['event is idempotent']);
  assert.equal(e.delivery, 'at_least_once');
  assert.equal(e.orderedBy, 'Customer.id');
});

test('an API in sentences: method and path on one line', () => {
  const a = parseIntent(API).apis[0];
  assert.deepEqual(a, parseIntent(OLD_API).apis[0]);
  assert.equal(a.method, 'POST');
  assert.equal(a.path, '/invoices');
  assert.deepEqual(a.errors, ['NotFound', 'Conflict']);
  assert.equal(a.input, 'CreateInvoiceRequest');
});

test('Service:, Event: and API: as the first line make a mission file in sentences', () => {
  for (const src of [SERVICE, EVENT, API]) {
    assert.equal(fileKind(src).kind, 'mission');
    assert.ok(isSentenceMission(src));
  }
  assert.match(fileKind(SERVICE).reason, /Service: …/);
  assert.equal(fileKind('    Service: indented\n').kind, 'program');
});

test('thunder upgrade writes services, events and APIs in sentences, meaning the same', () => {
  for (const [old, want] of [[OLD_SERVICE, SERVICE], [OLD_EVENT, null], [OLD_API, API]]) {
    const up = upgradeMission(old);
    assert.ok(up.changed);
    assert.deepEqual(up.kept, []);
    assert.ok(isSentenceMission(up.source));
    assert.deepEqual(model(up.source), model(old));
    if (want) assert.equal(up.source.trim(), want.trim());
  }
});

test('a service the sentences cannot say exactly stays as it is', () => {
  const odd = 'service Billing\n  owns\n    Invoice\n      note pm: a note on an owned thing\n';
  const up = upgradeMission(odd);
  assert.deepEqual(model(up.source), model(odd));
});

test('a mission in sentences names no profiles: they come from its words', () => {
  const m = parseIntent('Mission: Refund once\nPersona Shopper\nCapability Billing\nGoal: refund once\n');
  assert.deepEqual(m.profiles, ['product', 'system']);
  assert.deepEqual(parseIntent('Mission: Plain\nGoal: nothing special\n').profiles, []);
  // An explicit line still wins.
  assert.deepEqual(parseIntent('Mission: Refund once\nUse delivery\nPersona Shopper\n').profiles, ['delivery']);
  // The older form is unchanged: no line, no profiles.
  assert.deepEqual(parseIntent('mission Refund\npersona Shopper\n').profiles, []);
});

test('thunder upgrade drops Use lines when the worked-out profiles are the same, and keeps them when not', () => {
  const same = upgradeMission('mission Refund\nuse product\n\npersona Shopper\n');
  assert.ok(!/Use product/.test(same.source));
  assert.deepEqual(parseIntent(same.source).profiles, ['product']);
  const differs = upgradeMission('mission Refund\nuse delivery\n\npersona Shopper\n');
  assert.match(differs.source, /^Use delivery$/m);
  assert.deepEqual(parseIntent(differs.source).profiles, ['delivery']);
  // A mission already in sentences loses its Use lines too.
  assert.equal(dropProfileLines('Mission: Refund\nUse product\n\nPersona Shopper\n'), 'Mission: Refund\n\nPersona Shopper\n');
});

test('use lines above the mission line move under it, and go when the profiles are the same', () => {
  const up = upgradeMission('# A mission\n\nuse product\n\nmission Refund\n\npersona Shopper\n');
  assert.equal(up.source, '# A mission\n\nMission: Refund\n\nPersona Shopper\n');
  assert.deepEqual(model(up.source), model('mission Refund\nuse product\npersona Shopper\n'));
});

test('no example names a profile, and every example is in sentences', () => {
  const dir = path.join(ROOT, 'examples');
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.thunder'))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    if (fileKind(src).kind !== 'mission' || upgradeMission(src).notMission) continue;
    assert.ok(!/^Use (?:product|experience|system|delivery|design)\s*$/m.test(src), `${f} names a profile`);
    assert.ok(isSentenceMission(src), `${f} is in the older form`);
  }
  const r = spawnSync(process.execPath, [CLI, 'upgrade', path.join(ROOT, 'examples'), '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

test('the editor offers the words under Service: and Event:, and colors them', () => {
  const labels = (src, line) => getCompletions(src, { line, character: 2 }).items.map((i) => i.label);
  assert.deepEqual(labels('Service: Billing service\n  ', 2), ['Owns', 'Consumes', 'Publishes', 'Database:', 'Owner:']);
  assert.ok(labels('Event: Invoice created\n  ', 2).includes('Payload:'));
  assert.equal(tokenizeLine('Service: Billing service')[0].cls, 'tok-key');
  assert.equal(tokenizeLine('  Owns Invoice')[1].cls, 'tok-key');
});
