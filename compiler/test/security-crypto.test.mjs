// thunder security crypto (src/crypto-scan.mjs, src/crypto-report.mjs, src/security-cli.mjs): what it finds in each
// language, what it must not flag, exceptions, policies, the three report formats, and that no report ever contains
// code or key material. The CycloneDX 1.6 schema files in test/fixtures/cyclonedx are the official ones
// (github.com/CycloneDX/specification, tag 1.6, Apache-2.0). Key-like text is built while the test runs, so secret
// scanners never see a key in this repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { scanCrypto, normalizePolicy, globMatch, fails, ruleById, RULES } from '../src/crypto-scan.mjs';
import { renderCrypto, cryptoSarif, cryptoCbom, explainRule } from '../src/crypto-report.mjs';
import { readCertificate, collectFiles } from '../src/security-cli.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'src', 'cli.mjs');
const scan = (files, opts) => scanCrypto(Object.entries(files).map(([path, text]) => ({ path, text })), { today: '2026-12-04', ...opts });
const rulesIn = (r) => r.findings.map((f) => `${f.rule}@${f.file}:${f.line}`);
const one = (path, text) => scan({ [path]: text }).findings.map((f) => f.rule);
const PEM = (kind) => ['-----BEGIN ', kind, '-----'].join(''); // (built here, never written in the repo)

test('finds the same cryptography in every language it reads', () => {
  const cases = [
    ['a.py', 'k = rsa.generate_private_key(public_exponent=65537, key_size=3072)', 'TL-CRYPTO-101'],
    ['a.js', 'const k = generateKeyPairSync("rsa", { modulusLength: 4096 })', 'TL-CRYPTO-101'],
    ['A.java', 'KeyPairGenerator g = KeyPairGenerator.getInstance("RSA");', 'TL-CRYPTO-101'],
    ['A.cs', 'using var r = RSA.Create(3072);', 'TL-CRYPTO-101'],
    ['a.go', 'k, _ := rsa.GenerateKey(rand.Reader, 4096)', 'TL-CRYPTO-101'],
    ['a.rs', 'let k = RsaPrivateKey::new(&mut rng, 3072)?;', 'TL-CRYPTO-101'],
    ['a.rb', 'k = OpenSSL::PKey::RSA.new(3072)', 'TL-CRYPTO-101'],
    ['a.ts', 'jwt.sign(p, key, { algorithm: "ES256" })', 'TL-CRYPTO-102'],
    ['a.go', 'sig, _ := ecdsa.SignASN1(rand.Reader, k, h)', 'TL-CRYPTO-102'],
    ['a.py', 'shared = key.exchange(ec.ECDH(), peer)', 'TL-CRYPTO-103'],
    ['A.cs', 'using var dh = ECDiffieHellman.Create();', 'TL-CRYPTO-103'],
    ['a.js', 'const dh = createDiffieHellman(2048)', 'TL-CRYPTO-104'],
    ['a.go', 'pub, priv, _ := ed25519.GenerateKey(nil)', 'TL-CRYPTO-105'],
    ['a.py', 'c = DES3.new(key, DES3.MODE_CBC, iv)', 'TL-CRYPTO-203'],
    ['A.java', 'Cipher c = Cipher.getInstance("RC4");', 'TL-CRYPTO-204'],
    ['A.java', 'Cipher c = Cipher.getInstance("AES");', 'TL-CRYPTO-205'],
    ['a.py', 'c = AES.new(k, AES.MODE_ECB)', 'TL-CRYPTO-205'],
    ['a.rs', 'let c = reqwest::Client::builder().danger_accept_invalid_certs(true).build()?;', 'TL-CRYPTO-208'],
    ['A.cs', 'h.ServerCertificateCustomValidationCallback = (m, c, ch, e) => true;', 'TL-CRYPTO-208'],
    ['a.ts', 'const agent = new https.Agent({ rejectUnauthorized: false })', 'TL-CRYPTO-208'],
    ['run.sh', 'curl --insecure https://example.invalid', 'TL-CRYPTO-208'],
    ['A.cs', 'o.SslProtocols = SslProtocols.Tls11;', 'TL-CRYPTO-209'],
    ['nginx.conf', '  ssl_protocols TLSv1.1 TLSv1.2;', 'TL-CRYPTO-209'],
    ['a.py', 'jwt.decode(t, options={"verify_signature": False})', 'TL-CRYPTO-210'],
    ['a.ts', 'jwt.verify(t, k, { algorithms: ["none"] })', 'TL-CRYPTO-210'],
    ['a.go', 'block, _ := aes.NewCipher([]byte("0123456789abcdef"))', 'TL-CRYPTO-211'],
    ['A.java', 'IvParameterSpec iv = new IvParameterSpec(new byte[16]);', 'TL-CRYPTO-212'],
    ['a.go', 'c, _ := rsa.EncryptPKCS1v15(rand.Reader, pub, msg)', 'TL-CRYPTO-214'],
    ['a.js', 'const c = createCipheriv("aes-128-gcm", k, iv)', 'TL-CRYPTO-301'],
    ['a.go', 'm := cipher.NewCBCEncrypter(b, iv)', 'TL-CRYPTO-302'],
    ['A.java', 'Mac m = Mac.getInstance("HmacSHA1");', 'TL-CRYPTO-303'],
    ['A.java', 'Cipher c = Cipher.getInstance(algorithm);', 'TL-CRYPTO-304'],
    ['a.py', 'import pqcrypto.kem.kyber768', 'TL-CRYPTO-305'],
    ['a.go', 'dk, _ := mlkem.GenerateKey768()', 'TL-CRYPTO-403'],
    ['A.cs', 'using var k = MLDsa.GenerateKey(MLDsaAlgorithm.MLDsa65);', 'TL-CRYPTO-404'],
    ['a.py', 'h = argon2.PasswordHasher().hash(pw)', 'TL-CRYPTO-402'],
  ];
  for (const [path, text, id] of cases) assert.ok(one(path, text).includes(id), `${id} in ${path}: ${text} -> ${one(path, text).join(', ') || 'nothing'}`);
});

test('a security use of MD5 or SHA-1 is weak; a checksum is only worth a look; a game\'s random number is nothing', () => {
  const r = scan({
    'a.py': 'def sign(data):\n    return hashlib.md5(data).hexdigest()\n\ndef cache_key(path):\n    return hashlib.md5(path).hexdigest()\n\ndef roll():\n    return random.randint(1, 6)\n\ndef session_token():\n    return str(random.randint(0, 10**9))\n',
  });
  const md5 = r.findings.filter((f) => f.rule === 'TL-CRYPTO-201');
  assert.deepEqual(md5.map((f) => [f.line, f.verdict, f.severity]), [[2, 'weak', 'high'], [5, 'review', 'low']]);
  assert.match(md5[1].note, /checksum or cache key/);
  assert.deepEqual(r.findings.filter((f) => f.rule === 'TL-CRYPTO-207').map((f) => f.line), [11]);
});

test('comments, very long (minified) lines, dependency folders, and links are not read as code', () => {
  assert.deepEqual(one('a.py', '# rsa.generate_private_key(public_exponent=65537, key_size=1024)'), []);
  assert.deepEqual(one('a.ts', '// createHash("md5")\n/* createHash("md5") */\n * createHash("md5")'), []);
  const long = scan({ 'b.js': `${'x'.repeat(2100)}createHash("md5")` });
  assert.equal(long.findings.length, 0);
  assert.ok(long.limits.some((l) => /1 very long line was skipped/.test(l)));
  const dir = mkdtempSync(join(tmpdir(), 'thunder-crypto-walk-'));
  try {
    mkdirSync(join(dir, 'node_modules', 'x'), { recursive: true });
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'node_modules', 'x', 'i.js'), 'createHash("md5")');
    writeFileSync(join(dir, 'src', 'a.js'), 'createHash("md5")');
    writeFileSync(join(dir, 'src', 'pic.png'), 'not read');
    assert.deepEqual(collectFiles([dir]).files.map((f) => f.slice(dir.length + 1).split('\\').join('/')), ['src/a.js']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('RSA keys below 2048 bits are a second, weak finding; the size is part of the algorithm name', () => {
  const r = scan({ 'a.py': 'k = rsa.generate_private_key(public_exponent=65537, key_size=1024)' });
  assert.deepEqual(r.findings.map((f) => [f.rule, f.algorithm, f.severity]), [['TL-CRYPTO-206', 'RSA-1024', 'high'], ['TL-CRYPTO-101', 'RSA-1024', 'medium']]);
  assert.deepEqual(scan({ 'a.py': 'k = rsa.generate_private_key(public_exponent=65537, key_size=4096)' }).findings.map((f) => f.algorithm), ['RSA-4096']);
});

test('a weak line is not also listed as fine, but other kinds on the same line still are', () => {
  assert.deepEqual(one('a.py', 'h = hashlib.sha256(password.encode()).hexdigest()'), ['TL-CRYPTO-213']);
  assert.deepEqual(one('A.cs', 'var r = RSA.Create(3072); var g = new AesGcm(k, 16);').sort(), ['TL-CRYPTO-101', 'TL-CRYPTO-401']);
});

test('private keys and certificates are found by their headers in any file, and never copied into a report', () => {
  const key = `${PEM('PRIVATE KEY')}\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7\n${PEM('PRIVATE KEY').replace('BEGIN', 'END')}\n`;
  const cert = readFileSync(join(HERE, 'fixtures', 'crypto', 'expired-ec.crt'), 'utf8');
  const literal = 'Th1sIsAKeyWrittenInCode!';
  const files = { 'deploy/server.key': key, 'notes.txt': key, 'certs/edge.crt': cert, 'a.go': `block, _ := aes.NewCipher([]byte("${literal}"))` };
  const r = scan(files, { readCertificate, today: '2027-01-01' });
  assert.deepEqual(r.findings.filter((f) => f.rule === 'TL-CRYPTO-501').map((f) => f.file).sort(), ['deploy/server.key', 'notes.txt']);
  const c = r.findings.find((f) => f.rule === 'TL-CRYPTO-502');
  assert.equal(c.certificate.keyType, 'ec');
  assert.equal(c.certificate.curve, 'prime256v1');
  assert.equal(c.certificate.subjectName, 'thunder-test.invalid');
  assert.equal(c.verdict, 'quantum-vulnerable');
  assert.match(c.note, /This certificate expired on 2026-12-0\d/);
  const outputs = [JSON.stringify(r), JSON.stringify(cryptoSarif(r)), JSON.stringify(cryptoCbom(r, { timestamp: '2026-12-04T00:00:00Z' })), renderCrypto(r)];
  for (const out of outputs) {
    assert.ok(!out.includes('MIIEvQ'), 'no key body');
    assert.ok(!out.includes('BEGIN'), 'no PEM header');
    assert.ok(!out.includes(literal), 'no key written in the code');
    assert.ok(!out.includes('aes.NewCipher'), 'no code');
  }
});

test('exceptions: on the line or the line above, or in the policy file; an ended exception counts again', () => {
  const src = 'def etag(s):\n    # thunder-allow TL-CRYPTO-201: ETag only, not security (until 2027-06-30)\n    return hashlib.md5(s).hexdigest()  # sign\n';
  const r = scan({ 'a.py': src });
  assert.deepEqual(r.findings[0].allowed, { reason: 'ETag only, not security', until: '2027-06-30', where: 'inline' });
  assert.equal(r.counts.allowed, 1);
  assert.equal(fails(r, 'high'), false);
  const ended = scan({ 'a.py': src }, { today: '2027-07-01' });
  assert.equal(ended.findings[0].allowed, undefined);
  assert.match(ended.findings[0].note, /ended on 2027-06-30/);
  assert.equal(fails(ended, 'high'), true);
  const viaPolicy = scan({ 'src/cache/k.py': 'return hashlib.md5(s).hexdigest()  # token', 'src/auth/k.py': 'return hashlib.md5(s).hexdigest()  # token' },
    { policy: { allow: [{ rule: 'TL-CRYPTO-201', path: 'src/cache/**', reason: 'cache keys' }] } });
  assert.deepEqual(viaPolicy.findings.map((f) => [f.file, !!f.allowed]), [['src/auth/k.py', false], ['src/cache/k.py', true]]);
});

test('a policy with a typo or an exception without a reason is refused, never quietly weaker', () => {
  assert.throws(() => normalizePolicy({ failon: 'never' }), /unknown setting "failon"/);
  assert.throws(() => normalizePolicy({ allow: [{ rule: 'TL-CRYPTO-201', path: '**' }] }), /needs a reason/);
  assert.throws(() => normalizePolicy({ allow: [{ rule: 'TL-CRYPTO-999', reason: 'x' }] }), /no rule "TL-CRYPTO-999"/);
  assert.throws(() => normalizePolicy({ allow: [{ rule: 'TL-CRYPTO-201', reason: 'x', until: 'next year' }] }), /until must be a date/);
  assert.throws(() => normalizePolicy({ failOn: 'sometimes' }), /failOn must be one of/);
  assert.equal(scan({ 'a.go': 'x := rsa.SignPSS(r, k, h, d, nil)' }, { policy: { quantumVulnerable: 'high' } }).findings[0].severity, 'high');
});

test('globs: ** is any folders, * is part of one name', () => {
  assert.ok(globMatch('src/**', 'src/a/b/c.py'));
  assert.ok(globMatch('**/test_*.py', 'pkg/tests/test_x.py'));
  assert.ok(globMatch('**/test_*.py', 'test_x.py'));
  assert.ok(!globMatch('src/*.py', 'src/a/b.py'));
  assert.ok(globMatch('**', 'anything/at/all'));
});

test('the CycloneDX output is a valid 1.6 CBOM (the official schema), one component per kind with every place it was found', async (t) => {
  const r = scan({ 'a.py': 'k = rsa.generate_private_key(public_exponent=65537, key_size=1024)\nbox = AESGCM(k)\n', 'b.go': 'x := rsa.SignPSS(r, k, h, d, nil)\n_ = &tls.Config{InsecureSkipVerify: true}\n' });
  const bom = cryptoCbom(r, { version: '9.9.9', timestamp: '2026-12-04T00:00:00Z', serial: 'urn:uuid:3e671687-395b-41f5-a30f-a58921a69b79' });
  assert.equal(bom.specVersion, '1.6');
  const rsa = bom.components.find((c) => c.name === 'RSA');
  assert.deepEqual(rsa.evidence.occurrences.map((o) => [o.location, o.line]), [['b.go', 1]]);
  assert.equal(bom.components.find((c) => c.name === 'RSA-1024').cryptoProperties.algorithmProperties.nistQuantumSecurityLevel, 0);
  assert.equal(bom.components.find((c) => c.name === 'AES-256-GCM').cryptoProperties.algorithmProperties.nistQuantumSecurityLevel, 5);
  assert.equal(bom.components.find((c) => c.cryptoProperties.assetType === 'protocol').cryptoProperties.protocolProperties.type, 'tls');
  let Ajv;
  try { Ajv = createRequire(import.meta.url)('ajv'); } catch { t.skip('ajv is not installed here'); return; }
  const dir = join(HERE, 'fixtures', 'cyclonedx');
  const json = (f) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
  const ajv = new Ajv({ allErrors: true, unknownFormats: 'ignore', logger: false, strict: false });
  ajv.addSchema(json('spdx.schema.json'), 'spdx.schema.json');
  ajv.addSchema(json('jsf-0.82.schema.json'), 'jsf-0.82.schema.json');
  const validate = ajv.compile(json('bom-1.6.schema.json'));
  assert.ok(validate(bom), JSON.stringify(validate.errors?.slice(0, 3)));
  const broken = structuredClone(bom);
  broken.components[0].cryptoProperties.assetType = 'magic';
  assert.equal(validate(broken), false, 'the schema check is real');
});

test('SARIF: fine findings are left out, exceptions are kept as suppressions with their reason', () => {
  const r = scan({ 'a.py': 'box = AESGCM(k)\nx = hashlib.md5(p).hexdigest()  # password\n# thunder-allow TL-CRYPTO-208: test server only\nrequests.get(u, verify=False)\n' });
  const s = cryptoSarif(r, { version: '9.9.9' });
  assert.equal(s.version, '2.1.0');
  const res = s.runs[0].results;
  assert.deepEqual(res.map((x) => [x.ruleId, x.level, x.locations[0].physicalLocation.region.startLine]), [['TL-CRYPTO-201', 'error', 2], ['TL-CRYPTO-208', 'error', 4]]);
  assert.deepEqual(res[1].suppressions, [{ kind: 'inSource', justification: 'test server only' }]);
  assert.equal(s.runs[0].tool.driver.rules[0].properties['security-severity'], '8.0');
  assert.equal(s.runs[0].tool.driver.rules[0].helpUri, 'https://thunderlang.dev/docs/security#tl-crypto-201');
});

test('the same files give the same report every time', () => {
  const files = { 'a.py': 'k = rsa.generate_private_key(public_exponent=65537, key_size=2048)\nx = hashlib.md5(p)  # password\n', 'b.ts': 'createHash("sha256")' };
  assert.equal(JSON.stringify(scan(files)), JSON.stringify(scan(files)));
  assert.equal(JSON.stringify(cryptoCbom(scan(files), { timestamp: 't' })), JSON.stringify(cryptoCbom(scan(files), { timestamp: 't' })));
});

test('every rule can be explained, and every pattern is safe to run on any line (no slow backtracking)', () => {
  for (const r of RULES) {
    assert.ok(explainRule(r.id).includes(r.fix), r.id);
    assert.equal(ruleById(r.id.toLowerCase()).id, r.id);
  }
  assert.equal(explainRule('TL-CRYPTO-000'), null);
  const nasty = `${'('.repeat(500)}${'a'.repeat(1500)}`;
  const t0 = Date.now();
  scan({ 'x.js': nasty, 'x.py': nasty, 'x.java': nasty, 'x.go': nasty, 'x.cs': nasty });
  assert.ok(Date.now() - t0 < 1000, 'all patterns on 2,000-character lines in well under a second');
});

test('thunder security crypto: plain words by default, exit 1 on a high finding, 0 with --fail-on never, 2 for a mistake', () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-crypto-cli-'));
  try {
    writeFileSync(join(dir, 'a.py'), 'def sign(d):\n    return hashlib.md5(d).hexdigest()\nbox = AESGCM(k)\n');
    const run = (...args) => spawnSync(process.execPath, [CLI, 'security', ...args], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
    const r = run('crypto', dir);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stdout, /Cryptography in .*: 2 uses in 1 file/);
    assert.match(r.stdout, /✗ Weak or broken today \(1\)\n {2}MD5 {2}a\.py:2 {2}high {2}TL-CRYPTO-201/);
    assert.match(r.stdout, /✓ Fine under the default policy \(1\): AES-256-GCM/);
    assert.match(r.stdout, /What this does not show:/);
    assert.equal(run('crypto', dir, '--fail-on', 'never').status, 0);
    const j = JSON.parse(run('crypto', dir, '--format', 'json').stdout);
    assert.equal(j.schema, 'thunder-crypto-v1');
    assert.deepEqual(j.findings.map((f) => f.rule), ['TL-CRYPTO-201', 'TL-CRYPTO-401']);
    const out = join(dir, 'cbom.json');
    const w = run('crypto', dir, '--format', 'cyclonedx', '--out', out);
    assert.equal(w.status, 1);
    assert.match(w.stderr, /wrote .*cbom\.json \(2 findings\)/);
    assert.match(JSON.parse(readFileSync(out, 'utf8')).serialNumber, /^urn:uuid:[0-9a-f-]{36}$/);
    writeFileSync(join(dir, '.thunder-security.json'), JSON.stringify({ allow: [{ rule: 'TL-CRYPTO-201', path: 'a.py', reason: 'legacy checksum' }] }));
    assert.equal(run('crypto', dir).status, 0);
    writeFileSync(join(dir, '.thunder-security.json'), '{ "alow": [] }');
    const bad = run('crypto', dir);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /unknown setting "alow"/);
    assert.equal(run('crypto', dir, '--format', 'pdf').status, 2);
    assert.equal(run('crypto', join(dir, 'missing')).status, 2);
    assert.equal(run('scan').status, 2);
    assert.match(run('explain', 'tl-crypto-207').stdout, /TL-CRYPTO-207 {2}A plain random number used for a secret/);
    assert.equal(run('explain', 'TL-CRYPTO-999').status, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('docs/security.md explains every rule under its own heading (the help links point there)', () => {
  const doc = readFileSync(join(HERE, '..', '..', 'docs', 'security.md'), 'utf8');
  const ids = [...RULES.map((r) => r.id), 'TL-CRYPTO-206', 'TL-CRYPTO-501', 'TL-CRYPTO-502', 'TL-CRYPTO-503'];
  for (const id of ids) {
    assert.ok(doc.includes(`\n### ${id}\n`), `${id} has a heading`);
    assert.ok(doc.includes(ruleById(id).fix), `${id}: the doc says what to do, as the command does`);
  }
});

test('a hash named a "signature" (a fingerprint) is only worth a look; hidden tool folders are skipped, CI folders are read', () => {
  const r = scan({ 'a.ts': 'function repoSignature(p: string) {\n  const h = crypto.createHash("sha1");\n}' });
  assert.deepEqual(r.findings.map((f) => [f.rule, f.verdict]), [['TL-CRYPTO-202', 'review']]);
  const dir = mkdtempSync(join(tmpdir(), 'thunder-crypto-hidden-'));
  try {
    for (const d of ['.openthunder', '.github/workflows']) mkdirSync(join(dir, d), { recursive: true });
    writeFileSync(join(dir, '.openthunder', 'scan.json'), '{"code": "rejectUnauthorized: false"}');
    writeFileSync(join(dir, '.github', 'workflows', 'ci.yml'), 'env:\n  NODE_TLS_REJECT_UNAUTHORIZED: 0\n');
    assert.deepEqual(collectFiles([dir]).files.map((f) => f.slice(dir.length + 1).split('\\').join('/')), ['.github/workflows/ci.yml']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
