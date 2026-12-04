// thunder read <file>: the whole file in plain words for a person who does not read code (src/read-file-view.mjs).
// The bar is "easier than the code": every answer the code can give (each status and message) is named, no line of
// the reading is the reader's own jargon, and code shows only where Thunder says it could not put a step into words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.mjs');
const dir = mkdtempSync(join(tmpdir(), 'thunder-file-view-'));
test.after(() => rmSync(dir, { recursive: true }));

// A web routes file of the everyday kind: sign-in check, body check, role check, a look-up, a conflict, success.
const ROUTES = `import type { FastifyInstance } from 'fastify';

function getCaller(request: { headers: { authorization?: string } }) {
  const token = extractBearerToken(request.headers.authorization);
  if (!token) return null;
  return verifyToken(token);
}

export function registerRoutes(fastify: FastifyInstance, store: any): void {
  // Invite someone to a workspace
  fastify.post('/api/workspaces/:id/invite', async (request, reply) => {
    const caller = getCaller(request);
    if (!caller) { reply.status(401); return { error: 'Unauthorized' }; }
    const { id } = (request.params as { id: string });
    const body = InviteBody.safeParse(request.body ?? {});
    if (!body.success) return reply.status(400).send({ error: 'Invalid request body' });
    const { email } = body.data;
    if (!email?.trim()) { reply.status(400); return { error: 'email is required' }; }
    const callerRole = await store.memberRole(id, caller.userId);
    if (!callerRole || !['owner', 'admin'].includes(callerRole)) { reply.status(403); return { error: 'Only owners and admins can invite' }; }
    if (await store.isEmailMember(id, email)) { reply.status(409); return { error: 'User is already a member' }; }
    reply.status(201);
    return { invite: { email } };
  });

  // Change the workspace's Slack address
  fastify.patch('/api/workspaces/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!(await store.getWorkspace(id))) { reply.status(404); return { error: 'Workspace not found' }; }
    const url = request.body.url;
    if (url && !url.startsWith('https://hooks.slack.com/')) { reply.status(400); return { error: 'Must be a Slack address' }; }
    if (user.email.toLowerCase().trim() !== invite.email.toLowerCase().trim()) { reply.status(403); return { error: 'Different email' }; }
    return { updated: true };
  });
}
`;
const file = join(dir, 'workspace-routes.ts');
writeFileSync(file, ROUTES);
const read = (...args) => spawnSync(process.execPath, [CLI, 'read', file, ...args], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });

test('the default reading starts with what the file lets people do, in the author\'s own words', () => {
  const r = read();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^workspace-routes\.ts · What it does \(read from the code by Thunder, no AI\)\n/);
  assert.match(r.stdout, /It answers 2 requests from the web:\n {2}POST \/api\/workspaces\/:id\/invite +Invite someone to a workspace\n {2}PATCH \/api\/workspaces\/:id +Change the workspace's Slack address\n/);
  assert.match(r.stdout, /It also has 2 helpers:\n {2}Get caller/);
  // (Each answer after the first starts "Otherwise", so the order needs no legend.)
  assert.match(r.stdout, /\n  Otherwise, if /);
  assert.doesNotMatch(r.stdout, /the first "If" that holds wins/);
});

test('every answer the code can give is named: each status with its message, never "Gives back error"', () => {
  for (const out of [read().stdout, read('--steps').stdout]) {
    for (const status of ROUTES.matchAll(/status\((\d{3})\)/g)) assert.ok(out.includes(status[1]), `status ${status[1]} is named`);
    for (const msg of ROUTES.matchAll(/error: '([^']+)'/g)) assert.ok(out.includes(`"${msg[1]}"`) || /[Ss]tops(?::| with) 401 Unauthorized/.test(out), `"${msg[1]}" is named`);
    assert.doesNotMatch(out, /Gives back error\b|Sets the response status/);
  }
  const out = read('--steps').stdout;
  assert.match(out, /◆ If caller is not set: {2}\(line 13\)\n {6}✗ Stops: 401 Unauthorized {2}\(line 13\)\n/);
  assert.match(out, /✗ Stops: 409 Conflict: "User is already a member"/);
  assert.match(out, /■ Answers 201 Created with invite {2}\(line 22\)/);
  assert.doesNotMatch(out, /Gives back error\b|Sets the response status/);
});

test('everyday checks read as a person would say them, with quoted text kept exactly', () => {
  const out = read('--steps').stdout;
  assert.match(out, /If email is not filled in:/);
  assert.match(out, /If caller role is not set or caller role is not one of "owner", "admin":/);
  assert.match(out, /Is email member\? If so:/);
  assert.match(out, /Get workspace gives back a result\? If not:/);
  assert.match(out, /If url is set and url does not start with "https:\/\/hooks\.slack\.com\/":/);
  assert.match(out, /◆ If the user's email is not the invite's email \(ignoring capitals, extra spaces\): {2}\(line 32\)/);
  // A name taken from the address with a type written around it is still read.
  assert.match(out, /Takes id from the request's params {2}\(line 14\)/);
});

test('no reader jargon, and code only where it is marked as code', () => {
  const out = read().stdout;
  assert.doesNotMatch(out, /not read|computed, not a fixed value|statement does work|decision\(s\)|other function\(s\)/);
  for (const l of out.split('\n')) if (/;\s*$|=>|===|!==|\?\./.test(l)) assert.match(l, /^\s*\? /, `code shown without its mark: ${l}`);
  assert.match(out, /\n(?:All \d+ steps put into words\.|\d+ of \d+ steps put into words; the rest are shown as code\.)\n/);
});

test('--list keeps the item list, and --json keeps the data other tools read', () => {
  assert.match(read('--list').stdout, /\[function\] POST \/api\/workspaces\/:id\/invite {2}\(line 11\)/);
  const j = JSON.parse(read('--json').stdout);
  assert.ok(Array.isArray(j.items) && j.items.some((it) => it.route?.path === '/api/workspaces/:id/invite' && it.doc === 'Invite someone to a workspace'));
});

test('a plain comment counts for a route only when it touches the route', () => {
  const f = join(dir, 'gap.ts');
  writeFileSync(f, "export function r(app: any) {\n  // Section: workspaces\n\n  app.get('/a', async (req, reply) => {\n    return { ok: true };\n  });\n}\n");
  const out = spawnSync(process.execPath, [CLI, 'read', f], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }).stdout;
  assert.match(out, /\n {2}GET \/a\n/);
  assert.doesNotMatch(out, /Section: workspaces/);
});

test('the faithfulness gate still counts a "not" that sits between two possessives', async () => {
  const { accountsFor } = await import('../src/faithful.mjs');
  const code = 'user.email !== invite.email';
  assert.equal(accountsFor(code, "the user's email is not the invite's email"), true);
  // Dropping the "not" must still be refused (the apostrophes are not a quote around it).
  assert.equal(accountsFor(code, "the user's email is the invite's email"), false);
});

test('a dose check reads with its limits as numbers and its arithmetic in words (Java)', () => {
  const f = join(dir, 'DoseCheck.java');
  writeFileSync(f, 'public class DoseCheck {\n    static final double MAX_MG_PER_KG = 15.0;\n    static final double MAX_DAILY_DOSE_MG = 4000.0;\n\n    public static String checkDose(double weightKg, double doseMg, double givenTodayMg) {\n        if (weightKg <= 0) {\n            return "INVALID_WEIGHT";\n        }\n        if (doseMg > weightKg * MAX_MG_PER_KG) {\n            return "TOO_HIGH_FOR_WEIGHT";\n        }\n        if (givenTodayMg + doseMg > MAX_DAILY_DOSE_MG) {\n            return "DAILY_LIMIT_REACHED";\n        }\n        return "SAFE";\n    }\n}\n');
  const out = spawnSync(process.execPath, [CLI, 'read', f, '--steps'], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }).stdout;
  assert.match(out, /Fixed values it uses:\n {2}max mg per kg = 15\n {2}max daily dose mg = 4000\n/);
  assert.match(out, /◆ If dose mg is more than weight kg times max mg per kg \(15\): {2}\(line 9\)\n {6}■ Gives back "TOO_HIGH_FOR_WEIGHT"/);
  assert.match(out, /◆ If given today mg plus dose mg is more than max daily dose mg \(4000\):/);
  assert.match(out, /All \d+ steps put into words\./);
});

test('a file with nothing Thunder can draw keeps the item list instead of saying nothing runs', () => {
  const f = join(dir, 'queue.ts');
  writeFileSync(f, 'export const consumer = { subscribe(name: string, fn: (x: any) => Promise<void>) { /* broker */ } };\n');
  const out = spawnSync(process.execPath, [CLI, 'read', f], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }).stdout;
  assert.match(out, /\[function\] subscribe/);
  assert.doesNotMatch(out, /nothing in this file that runs/);
});

test('steps say what they do, not the call twice: gets, checks what was sent, keeps, days from now, falls back', () => {
  const f = join(dir, 'invites.ts');
  writeFileSync(f, `export function routes(fastify: any, store: any) {
  fastify.post('/api/invite', async (request, reply) => {
    const caller = getCaller(request);
    const body = InviteBody.safeParse(request.body ?? {});
    if (!body.success) return reply.status(400).send({ error: 'Invalid request body' });
    const b = (request.body as { name?: string }) ?? {};
    const tier = b.tier || 'free';
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const { id } = await store.createInvite({ tier, expiresAt });
    const pending = await store.listActiveInvites(id);
    return { id, pending };
  });
}
`);
  const out = spawnSync(process.execPath, [CLI, 'read', f, '--steps'], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }).stdout;
  assert.match(out, /• Gets caller {2}\(line 3\)/);
  assert.match(out, /• Checks what was sent against the invite body rules, as body {2}\(line 4\)/);
  assert.match(out, /◆ If what was sent does not pass the invite body rules: {2}\(line 5\)\n {6}✗ Stops: 400 Bad Request: "Invalid request body"/);
  // A TypeScript `as` only tells the type checker; the value is read.
  assert.match(out, /• Sets b to the request's body, or an empty lookup table when that has no value {2}\(line 6\)/);
  // `||` also falls back on "", 0 and false: said in full, never "when that has no value".
  assert.match(out, /• Sets tier to the b's tier, falling back to "free" when that is empty, zero, false, or missing {2}\(line 7\)/);
  assert.match(out, /• Sets expires at to 7 days from now {2}\(line 8\)/);
  assert.match(out, /• Creates invite, keeps id {2}\(line 9\)/);
  assert.match(out, /• Lists active invites, as pending {2}\(line 10\)/);
});

test('a time worked out from now is said only when it is a whole number of days, hours, or minutes', () => {
  const f = join(dir, 'odd.ts');
  writeFileSync(f, "export function r(app: any) {\n  app.get('/t', async (req, reply) => {\n    const at = new Date(Date.now() + 1234);\n    return { at };\n  });\n}\n");
  const out = spawnSync(process.execPath, [CLI, 'read', f], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }).stdout;
  assert.doesNotMatch(out, /from now/);
});

test('an empty Set or Map written with its types is still "an empty set" (generics are not comparisons)', async () => {
  const { readCode } = await import('../src/read.mjs');
  const steps = readCode('export function f() {\n  const seen = new Set<string>();\n  const cache = new Map<string, { at: number }>();\n  return seen;\n}\n', { file: 'a.ts' }).items[0].steps;
  assert.equal(steps[0].says, 'Sets seen to an empty set');
  assert.equal(steps[1].says, 'Sets cache to an empty lookup table');
});

test('a folder reads as a table of contents: its requests with their comments, the errors it can answer, tests left out', () => {
  const d = join(dir, 'server');
  spawnSync('mkdir', ['-p', join(d, '__tests__')]);
  writeFileSync(join(d, 'routes.ts'), "export function r(app: any) {\n  // List the caller's workspaces\n  app.get('/api/workspaces', async (req, reply) => {\n    if (!req.user) { reply.status(401); return { error: 'Unauthorized' }; }\n    return { ok: true };\n  });\n  [1, 2].forEach((x) => x);\n}\nexport function helperOne(a: number) { return a + 1; }\n");
  writeFileSync(join(d, '__tests__', 'routes.test.ts'), "test('lists', () => { expect(1).toBe(1); });\n");
  const out = spawnSync(process.execPath, [CLI, 'read', d], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }).stdout;
  assert.match(out, /· What it does\nRead from 1 file by Thunder, the same way every time \(no AI\)\. 1 test file left out \(they check the code\)\./);
  assert.match(out, /It answers 1 request from the web\. Errors it can answer with \(and how many requests can\): 401 Unauthorized \(1\)\./);
  assert.match(out, /routes\.ts {2}\(1 request, \d+ helpers?\)\n {2}GET \/api\/workspaces {2}List the caller's workspaces\n {2}Also: .*Helper one/);
  assert.doesNotMatch(out, /›|\[test\]|routes\.test\.ts/);
  // Any filter, or --list, keeps the searchable list.
  assert.match(spawnSync(process.execPath, [CLI, 'read', d, '--list'], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }).stdout, /files read \(typescript 2\)/);
});

test('a nurse-sized Python check reads as yes/no answers with their reasons, the limit beside its name', () => {
  const f = join(dir, 'dose.py');
  writeFileSync(f, 'MAX_DAILY_MG = 4000\n\ndef can_give_dose(patient, dose_mg, given_today_mg):\n    if patient.allergies and "paracetamol" in patient.allergies:\n        return False, "Patient is allergic"\n    if patient.weight_kg < 50 and dose_mg > 500:\n        return False, "Dose too high for weight"\n    if given_today_mg + dose_mg > MAX_DAILY_MG:\n        return False, "Over the daily limit"\n    return True, "OK to give"\n');
  const out = spawnSync(process.execPath, [CLI, 'read', f], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }).stdout;
  assert.match(out, /\n {2}If patient has allergies and "paracetamol" is in the patient's allergies: no, with "Patient is allergic"\n/);
  assert.match(out, /\n {2}Otherwise, if given today mg plus dose mg is more than max daily mg \(4000\): no, with "Over the daily limit"\n/);
  assert.match(out, /\n {2}Otherwise: yes, with "OK to give"\n/);
  assert.match(out, /All 7 steps put into words\./);
  assert.doesNotMatch(out, /decision\(s\)|not read|computed|\? return/);
  // Each answer once: an answer drawn as code is not repeated at the end.
  assert.equal(out.match(/Patient is allergic/g).length, 1);
});

test('a function with one step Thunder cannot read is still drawn, that step shown as code', () => {
  const f = join(dir, 'dose2.py');
  writeFileSync(f, 'def can_give_dose(patient, dose_mg):\n    weird = {k: v for k, v in patient.items() if v}\n    if dose_mg > 500:\n        return False, "Too high"\n    return True, "OK"\n');
  const out = spawnSync(process.execPath, [CLI, 'read', f, '--steps'], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }).stdout;
  assert.match(out, /── Can give dose/);
  assert.match(out, /\? weird = \{k: v for k, v in patient\.items\(\) if v\}/);
  assert.match(out, /3 of 4 steps put into words; the rest \(marked \?\) are shown as code\./);
});

test('a longer path keeps every owner, and a request header is "the X header"', async () => {
  const { readCode } = await import('../src/read.mjs');
  const steps = readCode('export function f(scan: any, request: any) {\n  const gate = scan.qualityGate.status;\n  const host = request.headers.host;\n  return gate;\n}\n', { file: 'a.ts' }).items[0].steps;
  assert.equal(steps[0].says, "Sets gate to the scan's quality gate's status");
  assert.equal(steps[1].says, 'Sets host to the host header');
});

test('the default is brief: each answer with what leads to it, in order, then what it does along the way', () => {
  const out = read().stdout;
  assert.match(out, /\n {2}If caller is not set: stops with 401 Unauthorized\n/);
  assert.match(out, /\n {2}Otherwise, if what was sent does not pass the invite body rules: stops with 400 Bad Request: "Invalid request body"\n/);
  assert.match(out, /\n {2}Otherwise, if "is email member\?" is yes: stops with 409 Conflict: "User is already a member"\n {2}Otherwise: answers 201 Created with invite\n {2}Along the way: Gets caller/);
  assert.match(out, /If get workspace gives back no result: stops with 404 Not Found: "Workspace not found"/);
  // Shorter than the code it reads.
  assert.ok(out.split('\n').filter((l) => l.trim()).length < ROUTES.split('\n').filter((l) => l.trim()).length, 'shorter than the code');
  assert.match(out, /Every step as a diagram: --steps · data: --json/);
});

test('a helper or callback defined inside an action answers that helper, not the person', () => {
  const f = join(dir, 'inner.ts');
  writeFileSync(f, "export function r(app: any) {\n  app.post('/x', async (req, reply) => {\n    try {\n      if (!lock()) return reply.status(409).send({ error: 'Busy' });\n      const files = list.map((f) => { return { p: f }; });\n      function notify(m) { if (!m) return; send(m); }\n      return { started: true };\n    } catch (e) {\n      return reply.status(500).send({ error: 'Failed' });\n    }\n  });\n}\n");
  const out = spawnSync(process.execPath, [CLI, 'read', f], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }).stdout;
  assert.match(out, /── POST \/x {2}\(line 2\)\n {2}If "lock\(\)\?" is no: stops with 409 Conflict: "Busy"\n {2}Otherwise: started\n {2}If anything goes wrong: stops with 500 Internal Server Error: "Failed"\n/);
  assert.doesNotMatch(out.split('── POST /x')[1].split('\n\n')[0], /gives back p\b|stops here/);
});

test('an empty catch on one line ends there: the steps after it are not "if anything goes wrong"', () => {
  const f = join(dir, 'catch.ts');
  writeFileSync(f, "export function r(app: any) {\n  app.post('/run', async (req, reply) => {\n    try {\n      await store.update(1);\n    } catch {}\n    if (!tryLock()) {\n      return reply.status(409).send({ error: 'Busy' });\n    }\n    return { started: true };\n  });\n}\n");
  const out = spawnSync(process.execPath, [CLI, 'read', f, '--steps'], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }).stdout;
  assert.match(out, /If anything goes wrong → the error is ignored\n {2}◆ Try lock\? If not: {2}\(line 6\)\n/);
  assert.match(spawnSync(process.execPath, [CLI, 'read', f], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }).stdout, /\n {2}If "try lock\?" is no: stops with 409 Conflict: "Busy"\n/);
});

test('"Otherwise" only for the other side of the question just answered', () => {
  const f = join(dir, 'pick.py');
  writeFileSync(f, 'def pick(a, b):\n    if a > 5:\n        return 1\n    if b > 2:\n        x = 3\n    else:\n        return 2\n    return x\n');
  const out = spawnSync(process.execPath, [CLI, 'read', f], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }).stdout;
  assert.match(out, /\n {2}If a is more than 5: 1\n {2}Otherwise, if b is not more than 2: 2\n {2}Otherwise: x\n/);
});

// ── Never longer than the code ────────────────────────────────────────────────────────────────────────────────
// Thunder text must be easier and shorter than the code it explains, or a person is better off reading the code.

const readOut = (file, ...more) => spawnSync(process.execPath, [CLI, 'read', file, ...more], { encoding: 'utf8' });
const letters = (t) => String(t).replace(/\s+/g, '').length;

test('everyday JavaScript reads shorter than the code: else-if chains, yes/no answers, list questions and sums', () => {
  const f = join(dir, 'everyday.js');
  const code = `function total(items) {
  return items.filter(i => i.active).reduce((s, i) => s + i.price, 0);
}
function findUser(users, id) {
  return users.find(u => u.id === id);
}
function grade(score) {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  return "C";
}
function isAdult(age) { return age >= 18; }
`;
  writeFileSync(f, code);
  const r = readOut(f);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Gives back the sum of price over the active items in items\n/);
  assert.match(r.stdout, /Gives back the first item in users whose id is id\n/);
  // (An "if" that returns is followed by "Otherwise": never "If it is not true that …, and …".)
  assert.match(r.stdout, /  If score is at least 90: A\n  Otherwise, if score is at least 80: B\n  Otherwise: C\n/);
  assert.match(r.stdout, /  Gives back whether age is at least 18\n/);
  assert.doesNotMatch(r.stdout, /it is not true that|\? /);
  // The reading, minus its first line and the two-line footer, is shorter than the code.
  assert.ok(letters(r.stdout.trimEnd().split('\n').slice(1, -2).join('\n')) < letters(code), r.stdout);
  // Core says each assumption once, short: one line per function, counted (not repeated) on stderr.
  const c = readOut(f, '--as-core');
  assert.match(c.stdout, /  # assumes: score is a number\n/);
  assert.doesNotMatch(c.stdout, /# assumes \(line/);
  assert.match(c.stderr, /\d+ assumptions, marked # assumes \(reasons: --json\)\./);
  assert.doesNotMatch(c.stderr, /assumes: total, line/);
});

test('across the language fixtures, the plain reading is no longer than the code it reads', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'to-core');
  let code = 0, words = 0;
  for (const lang of readdirSync(root)) for (const name of readdirSync(join(root, lang))) {
    const f = join(root, lang, name);
    // (The fixtures' "check" comments are for the round trip, not code a person reads.)
    code += letters(readFileSync(f, 'utf8').split('\n').filter((l) => !/^\s*(?:\/\/|#|\/\*|\*)/.test(l)).join('\n'));
    const out = readOut(f).stdout.split('\n');
    words += letters(out.slice(1, -3).join('\n'));
  }
  // Measured 2026-12-04: 21,213 letters of reading for 22,923 of code (it was 33,257 before). Only ever down.
  assert.ok(words <= code, `the readings (${words} letters) are longer than the code (${code})`);
});

test('everyday Python and JavaScript: each reading is shorter than its code, says what it does, and shows no code', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'brevity');
  // (fizzbuzz.py: `n % 15 == 0` is shorter than "n is a multiple of 15"; symbols beat words only on bare arithmetic.)
  const longer = new Set(['fizzbuzz.py']);
  for (const lang of readdirSync(root)) for (const name of readdirSync(join(root, lang))) {
    const f = join(root, lang, name);
    const out = readOut(f).stdout.trimEnd().split('\n');
    const body = out.slice(1, -2).filter((l) => !/^── /.test(l)).join('\n');
    assert.doesNotMatch(body, /^\s*\? |: \? /m, `${name} shows code:\n${body}`);
    assert.doesNotMatch(body, /it is not true that|gives back a computed value|that matches\b/i, `${name}:\n${body}`);
    // (An answer that is only a name the function built, "Gives back cost", says nothing: the steps are said.)
    assert.doesNotMatch(body.trim(), /^Gives back \w+$/, `${name}:\n${body}`);
    if (!longer.has(name)) assert.ok(letters(body) <= letters(readFileSync(f, 'utf8')), `${name} reads longer than its code:\n${body}`);
  }
});
