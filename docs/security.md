# Find the cryptography in your code

Before you can move to post-quantum cryptography, or fix weak cryptography, you have to know where it is.
`thunder security crypto` reads a folder and lists every place the code, its settings, its keys, and its
certificates use cryptography. For each one it says:

- **what it is** (RSA, MD5, a turned-off certificate check, a private key kept with the code);
- **what it means**: weak today, breakable by a future quantum computer, worth a look, not known, or fine;
- **why**, in plain words, and **what to move to**, always a standard and a maintained library.

(For shell scripts there is a second command: [`thunder security shell`](/docs/shell-effects) lists what a script
deletes, writes, and downloads, and what to check before you run it.)

It works offline. Nothing in your code is run, no AI is used, and no code is sent anywhere. The report never contains
a line of code or a key, only the file and the line, so a key written in the code can't leak through the report.

```text
$ thunder security crypto .
Cryptography in .: 12 uses in 6 files (read 41 files; policy thunder-default/2026-12)

✗ Weak or broken today (3)
  MD5  src/auth.py:14  high  TL-CRYPTO-201
    MD5 collisions are cheap to make, so MD5 cannot protect passwords, signatures, or anything an attacker can choose.
    → For security use SHA-256 or SHA-3; for passwords use Argon2id, scrypt, or bcrypt. …
  Certificate checks turned off  svc/main.go:4  high  TL-CRYPTO-208
  A private key in the code (PKCS#8)  keys/server.key:1  high  TL-CRYPTO-501

! Breakable by a future quantum computer: plan the move (4)
  RSA (RSA-2048)  svc/Pay.java:5  medium  TL-CRYPTO-101
    → Plan the move to ML-DSA (FIPS 204) for signatures or ML-KEM (FIPS 203) for exchanging keys, …
  …

✓ Fine under the default policy (5): AES-256-GCM ×2, SHA-256, ML-KEM ×2

✗ 3 findings at high or above (exit 1). Explain one: thunder security explain TL-CRYPTO-201
```

## What it reads

Python, JavaScript and TypeScript, Java, Kotlin and Scala, C#, Go, Rust, Ruby, PHP, C and C++, shell scripts, and
settings files (YAML, JSON, TOML, nginx and Apache). It also reads private keys, certificates, and SSH keys by their
headers, in any file. It skips dependency and build folders (`node_modules`, `vendor`, `dist`, `target`, `.venv`, …),
files larger than 1 MB, binary files, and links.

## What the answers mean

| Answer | Means | Default severity |
|---|---|---|
| Weak or broken today | Attackers can already break or bypass it: MD5 or SHA-1 for security, DES, ECB, certificate checks off, old TLS, a key written in the code | high |
| Breakable by a future quantum computer | RSA, elliptic curves (ECDSA, ECDH, X25519, Ed25519), Diffie-Hellman, DSA, and certificates using them. Safe today, but data recorded now can be decrypted later | medium (low for Ed25519 and certificates) |
| Worth a look | Fine in many uses, wrong in some: CBC without a MAC, AES-128 under a 256-bit policy, HMAC-SHA1, a checksum made with MD5 | low or medium |
| Not known | The algorithm comes from a variable or a setting while the program runs | low |
| Fine | AES-256-GCM, ChaCha20-Poly1305, SHA-2 and SHA-3, Argon2, scrypt, bcrypt, ML-KEM, ML-DSA, SLH-DSA | info |

MD5 and SHA-1 count as weak only when security words are on the same line or the line above (password, token,
signature, key, session, …). Otherwise the use is listed as worth a look, because a checksum or a cache key made with
MD5 is fine. A plain random number (`Math.random`, Python's `random`) is a finding only when it is making a token,
password, key, or nonce. A dice roll is not.

## Reports for other tools

```bash
thunder security crypto . --format json        # every finding (thunder-crypto-v1)
thunder security crypto . --format sarif       # SARIF 2.1.0: GitHub code scanning, IDEs
thunder security crypto . --format cyclonedx   # a CycloneDX 1.6 cryptography bill of materials (CBOM)
thunder security crypto . --format sarif --out crypto.sarif
```

- **SARIF** leaves out findings that are fine. Allowed findings are kept and marked as suppressed, with their
  reason. Each rule has a `security-severity`, so GitHub ranks the findings.
- **CycloneDX** has one component for each kind of cryptography found: an algorithm (with its key size and NIST
  quantum security level when known), a protocol setting, a certificate (names and dates, never its body), or key
  material (only its type). Every place it was found is listed as an occurrence. The output is checked against the
  official CycloneDX 1.6 schema in Thunder's tests.

In GitHub Actions:

```yaml
- run: npx -y @skillstech/thunderlang security crypto . --format sarif --out crypto.sarif --fail-on never
- uses: github/codeql-action/upload-sarif@v3
  with: { sarif_file: crypto.sarif }
```

## Failing a build

The command exits 1 when a finding at `--fail-on` or above is not allowed (the default is `high`). It exits 0
otherwise, and 2 when the command itself is wrong (an unknown option, a missing folder, an unusable policy).
`--fail-on never` always exits 0, for reports.

## When a use is fine: exceptions with a reason

Some uses are fine: an MD5 cache key, or a test certificate that protects nothing. Allow them with a reason, and
optionally a date when the exception ends. When that date passes, the finding counts again.

On the line, or the line above:

```python
# thunder-allow TL-CRYPTO-201: cache key, not security (until 2027-06-30)
key = hashlib.md5(path.encode()).hexdigest()
```

Or for many files, in `.thunder-security.json` at the top of the folder (or `--policy file`):

```json
{
  "failOn": "high",
  "quantumVulnerable": "medium",
  "allow": [
    { "rule": "TL-CRYPTO-201", "path": "src/cache/**", "reason": "cache keys, not security", "until": "2027-06-30" },
    { "rule": "TL-CRYPTO-501", "path": "test/fixtures/**", "reason": "test keys that protect nothing" }
  ]
}
```

`quantumVulnerable` sets how serious quantum-breakable findings are for your team. Set it to `high` once your
migration has started and new RSA or elliptic-curve code should fail the build. A policy with an unknown setting,
an exception without a reason, or a rule that doesn't exist is refused. A typo never quietly weakens a policy.

## What it is, and what it is not

- **Evidence, not proof.** Each finding means the text names a known call, setting, or key or certificate header.
  It does not prove the line runs, and a missing finding does not prove there is no cryptography.
- **What the code names.** Cryptography done inside a library, a TLS stack, a cloud service, or a binary is not seen
  unless the code names it. Pair it with an SBOM and your dependency scanner for the libraries themselves.
- **Not a cryptography library.** Thunder never writes cryptography and never suggests building your own. Every fix
  names a standard (FIPS 203, 204, and 205 for post-quantum) and points to maintained implementations.
- **Not a migration plan by itself.** Changing an algorithm affects stored data, existing signatures, certificates,
  and partners. The report tells you where to start; the move needs a plan.

`thunder security explain` lists the rules; `thunder security explain TL-CRYPTO-201` explains one.

## The rules

### TL-CRYPTO-101

**RSA** · breakable by a future quantum computer: plan the move · medium by default

RSA keys can be broken by a large enough quantum computer, so signatures and encrypted keys made with RSA will not stay safe.

What to do: Plan the move to ML-DSA (FIPS 204) for signatures or ML-KEM (FIPS 203) for exchanging keys, through a maintained library (your platform's, or Open Quantum Safe). A hybrid (classical plus post-quantum) keeps old partners working while you move. Changing it affects existing signatures, certificates, and partners: plan it as a migration.

### TL-CRYPTO-102

**Elliptic-curve signatures (ECDSA)** · breakable by a future quantum computer: plan the move · medium by default

Elliptic-curve keys can be broken by a large enough quantum computer, so ECDSA signatures will not stay trustworthy.

What to do: Plan the move to ML-DSA (FIPS 204) or SLH-DSA (FIPS 205) through a maintained library; a hybrid signature keeps old verifiers working while you move.

### TL-CRYPTO-103

**Elliptic-curve key exchange (ECDH, X25519)** · breakable by a future quantum computer: plan the move · medium by default

Keys agreed with ECDH or X25519 can be recovered by a large enough quantum computer, and data recorded today can be decrypted later ("harvest now, decrypt later").

What to do: Plan the move to ML-KEM (FIPS 203), usually as a hybrid with X25519 (for example X25519MLKEM768 in TLS) through a maintained library. Do not combine the two yourself.

### TL-CRYPTO-104

**Diffie-Hellman or DSA (finite field)** · breakable by a future quantum computer: plan the move · medium by default

Classic Diffie-Hellman and DSA can be broken by a large enough quantum computer; DSA is also no longer approved for new signatures (FIPS 186-5).

What to do: Move key exchange to ML-KEM (FIPS 203) and signatures to ML-DSA (FIPS 204), through a maintained library.

### TL-CRYPTO-105

**Edwards-curve signatures (Ed25519, Ed448)** · breakable by a future quantum computer: plan the move · low by default

Ed25519 is a strong classical choice, but like every elliptic-curve scheme it can be broken by a large enough quantum computer.

What to do: Keep it for now; plan the move to ML-DSA (FIPS 204) or SLH-DSA (FIPS 205) when your platform and partners support it.

### TL-CRYPTO-201

**MD5** · weak or broken today · high by default

MD5 collisions are cheap to make, so MD5 cannot protect passwords, signatures, or anything an attacker can choose.

What to do: For security use SHA-256 or SHA-3; for passwords use Argon2id, scrypt, or bcrypt. As a plain checksum or cache key, MD5 is fine: allow it with a reason (thunder security explain TL-CRYPTO-201).

### TL-CRYPTO-202

**SHA-1** · weak or broken today · high by default

SHA-1 collisions have been made in practice; NIST is retiring it for all uses by 2030, and it must not sign or protect anything.

What to do: Use SHA-256 or SHA-3 (and Argon2id, scrypt, or bcrypt for passwords). As a non-security checksum (for example a git-style object id), allow it with a reason.

### TL-CRYPTO-203

**DES or Triple DES** · weak or broken today · high by default

DES keys can be searched in hours, and Triple DES has a 64-bit block that leaks data over long sessions; NIST no longer allows either for encryption.

What to do: Use AES-256-GCM or ChaCha20-Poly1305 from your platform's library.

### TL-CRYPTO-204

**RC4, RC2, or Blowfish** · weak or broken today · high by default

RC4 output is biased and RC2 and Blowfish have small blocks or keys; none of them protects data today.

What to do: Use AES-256-GCM or ChaCha20-Poly1305 from your platform's library.

### TL-CRYPTO-205

**ECB mode** · weak or broken today · high by default

ECB encrypts equal blocks to equal output, so patterns in the data show through the encryption.

What to do: Use an authenticated mode: AES-GCM (with a fresh nonce for every message) or ChaCha20-Poly1305.

### TL-CRYPTO-206

**RSA key shorter than 2048 bits** · weak or broken today · high by default

RSA keys shorter than 2048 bits can already be broken with enough ordinary computing; NIST no longer allows them.

What to do: Use at least 3072 bits while you still use RSA, and plan the move to ML-KEM or ML-DSA.

### TL-CRYPTO-207

**A plain random number used for a secret** · weak or broken today · high by default

This random number generator is predictable: anyone who sees a few outputs can guess the next ones, so it must not make tokens, passwords, keys, or nonces.

What to do: Use the cryptographic generator: secrets.token_urlsafe (Python), crypto.randomBytes or crypto.getRandomValues (JavaScript), SecureRandom (Java), RandomNumberGenerator (C#), crypto/rand (Go).

### TL-CRYPTO-208

**Certificate checks turned off** · weak or broken today · high by default

With certificate checks off, anyone between you and the server can read and change the traffic, and the connection still looks encrypted.

What to do: Turn the check back on. For a private or test certificate authority, trust that one certificate (a CA bundle) instead of trusting everything.

### TL-CRYPTO-209

**Old TLS or SSL version** · weak or broken today · high by default

SSL and TLS 1.0 and 1.1 have known attacks and are retired (RFC 8996).

What to do: Allow TLS 1.2 and 1.3 only, and prefer TLS 1.3.

### TL-CRYPTO-210

**Tokens accepted without a signature check** · weak or broken today · high by default

A JSON Web Token accepted with algorithm "none", or with its signature check turned off, can be written by anyone.

What to do: Always verify the signature and name the one algorithm you expect (for example algorithms=["ES256"]).

### TL-CRYPTO-211

**A key written in the code** · weak or broken today · high by default

A key written in the code is in every copy of the code, every backup, and the history, and it cannot be changed without a release.

What to do: Read the key from a secret store or the environment at run time, and change (rotate) the key that was written down: treat it as known.

### TL-CRYPTO-212

**A fixed nonce or IV** · weak or broken today · high by default

Reusing a nonce or IV with the same key leaks the data (with AES-GCM it also lets an attacker forge messages).

What to do: Make a fresh random nonce for every message from the cryptographic generator and send it with the message.

### TL-CRYPTO-213

**A password stored with a fast hash** · weak or broken today · high by default

Fast hashes let an attacker try billions of guesses a second against a stolen password list.

What to do: Store passwords with Argon2id, scrypt, or bcrypt (with a per-password salt) from a maintained library.

### TL-CRYPTO-214

**RSA encryption with PKCS#1 v1.5 padding** · weak or broken today · medium by default

PKCS#1 v1.5 encryption padding allows padding-oracle attacks (Bleichenbacher); it is being withdrawn for encryption.

What to do: Use RSA-OAEP while you still use RSA, and plan the move to ML-KEM (FIPS 203).

### TL-CRYPTO-301

**AES with a 128-bit key** · worth a look · low by default

AES-128 is still considered secure, including against quantum computers (NIST category 1); some policies ask for 256-bit keys for long-lived data.

What to do: Nothing to do unless your policy asks for 256-bit keys; then use AES-256-GCM.

### TL-CRYPTO-302

**CBC mode without a check that the data is unchanged** · worth a look · medium by default

CBC hides the data but does not show whether someone changed it; without a separate MAC it can allow padding-oracle attacks.

What to do: Prefer AES-GCM or ChaCha20-Poly1305, which check the data as they decrypt. If CBC must stay, add an HMAC over the ciphertext and check it first.

### TL-CRYPTO-303

**HMAC with SHA-1** · worth a look · low by default

HMAC-SHA1 is not broken the way plain SHA-1 is, but NIST is retiring SHA-1 everywhere by 2030.

What to do: Use HMAC-SHA256 for new code; keep HMAC-SHA1 only where a partner or protocol requires it (for example TOTP).

### TL-CRYPTO-304

**Algorithm chosen while the program runs** · not known: chosen while the program runs · low by default

The algorithm comes from a variable or setting, so reading the code cannot say which one runs.

What to do: Check where the value comes from; better, choose from a short list your policy allows and refuse anything else (never fall back quietly to a weaker one).

### TL-CRYPTO-305

**Pre-standard post-quantum name (Kyber, Dilithium, SPHINCS+)** · worth a look · medium by default

Kyber, Dilithium, and SPHINCS+ were the draft names; the standards (ML-KEM, ML-DSA, SLH-DSA) changed details, so the two do not work together.

What to do: Move to the standardized ML-KEM (FIPS 203), ML-DSA (FIPS 204), or SLH-DSA (FIPS 205) in a maintained library.

### TL-CRYPTO-401

**Authenticated encryption (AES-256-GCM, ChaCha20-Poly1305)** · fine under the default policy · info by default

Authenticated encryption hides the data and shows whether it was changed; 256-bit keys keep a wide margin against quantum computers.

What to do: Keep it. Use a fresh nonce for every message and never reuse one with the same key.

### TL-CRYPTO-402

**Password hashing (Argon2, scrypt, bcrypt, PBKDF2)** · fine under the default policy · info by default

Slow, salted password hashing is the right tool for stored passwords.

What to do: Keep it. Prefer Argon2id for new code, and keep the cost settings at today's recommendations (OWASP Password Storage Cheat Sheet).

### TL-CRYPTO-403

**ML-KEM (FIPS 203)** · fine under the default policy · info by default

ML-KEM is the NIST standard for exchanging keys in a way quantum computers are not known to break.

What to do: Keep it. Use a maintained implementation, and a hybrid with X25519 where the protocol defines one.

### TL-CRYPTO-404

**ML-DSA (FIPS 204) or SLH-DSA (FIPS 205)** · fine under the default policy · info by default

ML-DSA and SLH-DSA are the NIST standards for signatures that quantum computers are not known to break.

What to do: Keep it. Use a maintained implementation; check that every verifier you send signatures to supports it.

### TL-CRYPTO-405

**SHA-2 or SHA-3 hashing** · fine under the default policy · info by default

SHA-256 and stronger hashes are fine for integrity and signatures.

What to do: Keep it (for passwords use Argon2id, scrypt, or bcrypt instead).

### TL-CRYPTO-501

**A private key in the code** · weak or broken today · high by default

A private key kept with the code can be copied by anyone who can read the code, its history, or its backups.

What to do: Move the key to a secret store or key vault, remove it from the history, and replace (rotate) it: treat it as known. If it is a test key that protects nothing, allow it with a reason.

### TL-CRYPTO-502

**Certificate** · breakable by a future quantum computer: plan the move · low by default

Certificates with RSA or elliptic-curve keys will need replacing when your certificate authorities issue post-quantum ones.

What to do: Keep it in the inventory and watch the expiry date; plan the move with your certificate authority.

### TL-CRYPTO-503

**SSH public key** · breakable by a future quantum computer: plan the move · low by default

SSH keys made with RSA, ECDSA, or Ed25519 can be broken by a large enough quantum computer.

What to do: Keep it in the inventory; OpenSSH already offers a post-quantum hybrid key exchange (mlkem768x25519-sha256) for connections.
