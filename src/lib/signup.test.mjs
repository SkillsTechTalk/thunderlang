// The two sign-up forms (the Challenge email and the pilot waitlist) share one brake and one hidden field, and a
// second post never replaces what the first one stored. Nothing here sends an email or reaches real storage:
// the store is a Map in this file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rateLimiter, takeSignup } from './signup.mjs';

const memory = () => {
  const kept = new Map();
  return { kept, store: { async save(key, record) { if (kept.has(key)) return 'kept'; kept.set(key, record); return 'saved'; } } };
};
const post = (body, opts) => takeSignup(body, { who: '203.0.113.7', now: 1_700_000_000_000, tooMany: rateLimiter(), ...opts });

test('a signup is stored once: a second post with the same address changes nothing', async () => {
  const { kept, store } = memory();
  const first = await post({ email: ' Ana@Example.com ', teamSize: '2-10', languages: 'Go' }, { store });
  assert.deepEqual(first, { status: 200, body: { status: 'subscribed' } });
  const [[key, record]] = [...kept];
  assert.deepEqual({ ...record, ts: 'x' }, { email: 'ana@example.com', ts: 'x', source: 'web', teamSize: '2-10', languages: 'Go' });

  const again = await post({ email: 'ana@example.com', teamSize: '50+', languages: 'someone else wrote this', aiTooling: 'x' }, { store, now: 1_700_000_100_000 });
  assert.deepEqual(again, first, 'the person who posts again gets the same answer');
  assert.equal(kept.size, 1); assert.equal(kept.get(key), record, 'the first record is the one kept');
  assert.equal(kept.get(key).teamSize, '2-10');
  assert.doesNotMatch(key, /ana|example/, 'the key does not spell the address');
});

test('the hidden field: a bot gets the same answer as a person, and nothing is stored', async () => {
  const { kept, store } = memory();
  assert.deepEqual(await post({ email: 'bot@example.com', website: 'https://spam.example' }, { store }), { status: 200, body: { status: 'subscribed' } });
  assert.equal(kept.size, 0);
});

test('the brake: the sixth post in an hour from one place is refused, and stores nothing', async () => {
  const { kept, store } = memory();
  const tooMany = rateLimiter();
  for (let i = 0; i < 5; i++) assert.equal((await post({ email: `p${i}@example.com` }, { store, tooMany })).status, 200);
  const sixth = await post({ email: 'p6@example.com' }, { store, tooMany });
  assert.equal(sixth.status, 429); assert.match(sixth.body.message, /wait an hour/);
  assert.equal(kept.size, 5);
  // Someone else is not held back, and the hour passes.
  assert.equal((await post({ email: 'q@example.com' }, { store, tooMany, who: '198.51.100.2' })).status, 200);
  assert.equal((await post({ email: 'p7@example.com' }, { store, tooMany, now: 1_700_000_000_000 + 3600_001 })).status, 200);
});

test('what is not an address is refused before anything else, and no storage is said plainly', async () => {
  const { kept, store } = memory();
  for (const email of ['', 'no-at-sign', 'a@b', 'two words@example.com', 42, null]) assert.equal((await post({ email }, { store })).status, 422, String(email));
  assert.equal(kept.size, 0);
  assert.deepEqual((await post({ email: 'ana@example.com' }, { store: null })).body.status, 'unconfigured');
  const broken = await post({ email: 'ana@example.com' }, { store: { async save() { throw new Error('down'); } } });
  assert.equal(broken.status, 502); assert.doesNotMatch(JSON.stringify(broken.body), /down|ana@/);
});

test('long answers are cut, and only the fields the form has are kept', async () => {
  const { kept, store } = memory();
  await post({ email: 'ana@example.com', languages: 'x'.repeat(900), admin: true, ts: 'forged' }, { store });
  const [record] = [...kept.values()];
  assert.equal(record.languages.length, 200); assert.equal('admin' in record, false); assert.notEqual(record.ts, 'forged');
});

test('both forms use the one brake and carry the hidden field', () => {
  const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
  for (const route of ['../app/api/waitlist/route.ts', '../app/api/subscribe/route.ts']) assert.match(read(route), /rateLimiter\(/, route);
  assert.match(read('../app/api/waitlist/route.ts'), /takeSignup\(/);
  assert.doesNotMatch(read('../app/api/waitlist/route.ts'), /allowOverwrite: true/, 'a repeat post must not replace the stored record');
  for (const form of ['../components/WaitlistForm.tsx', '../components/SubscribeOffer.tsx']) {
    assert.match(read(form), /name="website"[^>]*tabIndex=\{-1\}[^>]*aria-hidden="true"/, form);
  }
});
