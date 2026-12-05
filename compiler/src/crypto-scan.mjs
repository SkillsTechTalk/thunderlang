// thunder security crypto: find the cryptography in code people already have, say what each use is, whether it
// needs to move before quantum computers can break it, and what to move to. Deterministic, offline, no AI, nothing
// is run. Pure and browser-safe: files in (text), findings out. The command (src/security-cli.mjs) reads folders.
//
// What it is honest about (docs/security.md):
// - Every finding is a pattern match of a known API call, setting, or key/certificate header in the text. It is
//   evidence that the code names that cryptography, not proof that the line runs, and not a full inventory: a
//   library that does cryptography inside itself (a TLS stack, a cloud SDK) shows up only where the code names it.
// - A finding never contains code. Only the file, the line, and what was found, so a key written in the code can
//   never reach a report.
// - It never writes cryptography and never recommends hand-made cryptography: every fix names a standard and a
//   maintained library.

export const CRYPTO_SCHEMA = 'thunder-crypto-v1';
export const CRYPTO_POLICY = 'thunder-default/2026-12';
export const DOCS = 'https://thunderlang.dev/docs/security';

/** What a finding means, from most to least urgent. The order is the order of the report. */
export const VERDICTS = {
  weak: { title: 'Weak or broken today', order: 0 },
  'quantum-vulnerable': { title: 'Breakable by a future quantum computer: plan the move', order: 1 },
  review: { title: 'Worth a look', order: 2 },
  unknown: { title: 'Not known: chosen while the program runs', order: 3 },
  ok: { title: 'Fine under the default policy', order: 4 },
};
export const SEVERITIES = ['high', 'medium', 'low', 'info'];

// File kinds by extension. A rule lists the kinds it applies to; '*' is every code file.
const KIND_BY_EXT = {
  py: 'py', pyi: 'py',
  js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'js', tsx: 'js', mts: 'js', cts: 'js',
  java: 'java', kt: 'java', kts: 'java', scala: 'java', groovy: 'java',
  cs: 'cs', go: 'go', rs: 'rs', rb: 'rb', php: 'php', swift: 'swift',
  c: 'c', h: 'c', cc: 'c', cpp: 'c', cxx: 'c', hpp: 'c', m: 'c', mm: 'c',
  sh: 'sh', bash: 'sh', zsh: 'sh', ps1: 'sh',
  yaml: 'conf', yml: 'conf', json: 'conf', toml: 'conf', conf: 'conf', ini: 'conf', tf: 'conf', properties: 'conf', xml: 'conf', cfg: 'conf',
  pem: 'pem', crt: 'pem', cer: 'pem', key: 'pem', pub: 'pem',
};
const CODE = ['py', 'js', 'java', 'cs', 'go', 'rs', 'rb', 'php', 'swift', 'c', 'sh'];

/** The file kind Thunder reads a path as, or null when it does not look inside it. */
export function fileKind(path) {
  const base = String(path).split(/[\\/]/).pop();
  if (/^(authorized_keys|known_hosts|id_(rsa|ecdsa|ed25519|dsa)(\.pub)?)$/.test(base)) return 'pem';
  if (/^nginx.*\.conf$|^(httpd|ssl|apache2?)\.conf$/i.test(base)) return 'conf';
  const ext = base.includes('.') ? base.split('.').pop().toLowerCase() : '';
  return KIND_BY_EXT[ext] ?? null;
}

// Words near a weak hash or a plain random number that make it a security use, not a checksum or a dice roll.
// ("signature" is left out: next to a hash it usually names a fingerprint, `contentSignature`, not a signed message;
// signing itself is found by its own rules.)
const SECURITY_WORDS = /pass(word|wd|phrase)?\b|passw|secret|token|\bsign(?:ed|ing)?\b|auth|session|nonce|salt|otp\b|api[_-]?key|private|credential|csrf|reset|verify|hmac|cookie|jwt/i;

const P = (kinds, re) => ({ kinds: kinds === '*' ? CODE : kinds, re });

/**
 * The rules. Each one: a stable id, what it finds in plain words, the algorithm family, the verdict and severity
 * under the default policy, why, what to do, CycloneDX facts for the inventory, and the patterns that find it.
 * `bits` (a named group) is the key size when the code writes it; `context: true` means it is only a security
 * finding when security words are near (otherwise it is reported as a low "review").
 */
export const RULES = [
  // Public-key cryptography that a large quantum computer breaks (Shor's algorithm).
  {
    id: 'TL-CRYPTO-101', name: 'RSA', primitive: 'signature', verdict: 'quantum-vulnerable', severity: 'medium', quantum: 0,
    why: 'RSA keys can be broken by a large enough quantum computer, so signatures and encrypted keys made with RSA will not stay safe.',
    fix: 'Plan the move to ML-DSA (FIPS 204) for signatures or ML-KEM (FIPS 203) for exchanging keys, through a maintained library (your platform\'s, or Open Quantum Safe). A hybrid (classical plus post-quantum) keeps old partners working while you move. Changing it affects existing signatures, certificates, and partners: plan it as a migration.',
    patterns: [
      P(['py'], /\brsa\.generate_private_key\s*\((?:[^)]*key_size\s*=\s*(?<bits>\d+))?/),
      P(['py'], /\bfrom\s+Crypto(?:dome)?\.PublicKey\s+import\s+RSA\b|\bRSA\.generate\s*\(\s*(?<bits>\d+)?/),
      P(['js'], /generateKeyPair(?:Sync)?\s*\(\s*['"]rsa(?:-pss)?['"](?:[^)]*modulusLength\s*:\s*(?<bits>\d+))?/),
      P(['js'], /name\s*:\s*['"](?:RSA-OAEP|RSA-PSS|RSASSA-PKCS1-v1_5)['"](?:[^}]*modulusLength\s*:\s*(?<bits>\d+))?/),
      P(['js'], /\bnew\s+NodeRSA\s*\(|\bcrypto\.(?:publicEncrypt|privateDecrypt)\s*\(/),
      P(['java'], /(?:KeyPairGenerator|KeyFactory|Cipher)\.getInstance\s*\(\s*"RSA\b|Signature\.getInstance\s*\(\s*"\w*with(?:RSA|RSAandMGF1)"/),
      P(['cs'], /\bRSA\.Create\s*\(\s*(?<bits>\d+)?|\bnew\s+RSA(?:CryptoServiceProvider|Cng|OpenSsl)\s*\(\s*(?<bits2>\d+)?/),
      P(['go'], /\brsa\.(?:GenerateKey\s*\([^,]+,\s*(?<bits>\d+)|SignPKCS1v15|SignPSS|EncryptOAEP|EncryptPKCS1v15|VerifyPKCS1v15|VerifyPSS|DecryptOAEP)/),
      P(['rs'], /\bRsaPrivateKey::new\s*\([^,]*,\s*(?<bits>\d+)|\bRsa::generate\s*\(\s*(?<bits2>\d+)|\bRSA_(?:PKCS1|PSS)_\w+/),
      P(['rb'], /OpenSSL::PKey::RSA(?:\.new\s*\(\s*(?<bits>\d+))?/),
      P(['c'], /\bRSA_generate_key(?:_ex)?\s*\(|EVP_PKEY_RSA\b/),
      P(['php'], /OPENSSL_KEYTYPE_RSA\b/),
      P(['py', 'js', 'java', 'cs', 'go', 'rs', 'rb', 'php', 'conf'], /["']?alg(?:orithms?)?["']?\s*[:=]\s*\[?\s*["'](?:RS|PS)(?:256|384|512)["']/),
    ],
    cdx: { primitive: 'signature', functions: ['sign', 'verify', 'encrypt', 'decrypt'] },
  },
  {
    id: 'TL-CRYPTO-102', name: 'Elliptic-curve signatures (ECDSA)', primitive: 'signature', verdict: 'quantum-vulnerable', severity: 'medium', quantum: 0,
    why: 'Elliptic-curve keys can be broken by a large enough quantum computer, so ECDSA signatures will not stay trustworthy.',
    fix: 'Plan the move to ML-DSA (FIPS 204) or SLH-DSA (FIPS 205) through a maintained library; a hybrid signature keeps old verifiers working while you move.',
    patterns: [
      P(['py'], /\bec\.generate_private_key\s*\(|\bec\.ECDSA\s*\(|\bfrom\s+ecdsa\s+import\b|\bSigningKey\.generate\s*\(/),
      P(['js'], /generateKeyPair(?:Sync)?\s*\(\s*['"]ec['"]|name\s*:\s*['"]ECDSA['"]|require\s*\(\s*['"]elliptic['"]\)|from\s+['"]elliptic['"]/),
      P(['java'], /KeyPairGenerator\.getInstance\s*\(\s*"EC"|Signature\.getInstance\s*\(\s*"\w*withECDSA"/),
      P(['cs'], /\bECDsa(?:Cng|OpenSsl)?\.Create\s*\(|\bnew\s+ECDsa(?:Cng|OpenSsl)\s*\(/),
      P(['go'], /\becdsa\.(?:GenerateKey|Sign|SignASN1|Verify|VerifyASN1)\s*\(/),
      P(['rs'], /\b(?:p256|p384|k256)::ecdsa\b|\bECDSA_P(?:256|384)_\w+|\bEcdsaKeyPair\b/),
      P(['rb'], /OpenSSL::PKey::EC\b/),
      P(['c'], /\bEC_KEY_new_by_curve_name\s*\(|\bECDSA_(?:sign|do_sign)\s*\(/),
      P(['py', 'js', 'java', 'cs', 'go', 'rs', 'rb', 'php', 'conf'], /["']?alg(?:orithms?)?["']?\s*[:=]\s*\[?\s*["']ES(?:256|384|512|256K)["']/),
    ],
    cdx: { primitive: 'signature', functions: ['sign', 'verify'] },
  },
  {
    id: 'TL-CRYPTO-103', name: 'Elliptic-curve key exchange (ECDH, X25519)', primitive: 'key-agree', verdict: 'quantum-vulnerable', severity: 'medium', quantum: 0,
    why: 'Keys agreed with ECDH or X25519 can be recovered by a large enough quantum computer, and data recorded today can be decrypted later ("harvest now, decrypt later").',
    fix: 'Plan the move to ML-KEM (FIPS 203), usually as a hybrid with X25519 (for example X25519MLKEM768 in TLS) through a maintained library. Do not combine the two yourself.',
    patterns: [
      P(['py'], /\bec\.ECDH\s*\(|\bX(?:25519|448)PrivateKey\b/),
      P(['js'], /\bcreateECDH\s*\(|name\s*:\s*['"](?:ECDH|X25519|X448)['"]|generateKeyPair(?:Sync)?\s*\(\s*['"]x(?:25519|448)['"]|\bcrypto\.diffieHellman\s*\(/),
      P(['java'], /KeyAgreement\.getInstance\s*\(\s*"(?:ECDH|X25519|X448|XDH)"/),
      P(['cs'], /\bECDiffieHellman(?:Cng|OpenSsl)?\b/),
      P(['go'], /\becdh\.(?:P256|P384|P521|X25519)\s*\(|\bcurve25519\.(?:X25519|ScalarMult)\s*\(/),
      P(['rs'], /\bx25519_dalek\b|\bagreement::X25519\b|\bEphemeralSecret::\w+/),
      P(['c'], /\bECDH_compute_key\s*\(|EVP_PKEY_X25519\b/),
    ],
    cdx: { primitive: 'key-agree', functions: ['keygen', 'keyderive'] },
  },
  {
    id: 'TL-CRYPTO-104', name: 'Diffie-Hellman or DSA (finite field)', primitive: 'key-agree', verdict: 'quantum-vulnerable', severity: 'medium', quantum: 0,
    why: 'Classic Diffie-Hellman and DSA can be broken by a large enough quantum computer; DSA is also no longer approved for new signatures (FIPS 186-5).',
    fix: 'Move key exchange to ML-KEM (FIPS 203) and signatures to ML-DSA (FIPS 204), through a maintained library.',
    patterns: [
      P(['py'], /\bdh\.generate_parameters\s*\(|\bdsa\.generate_private_key\s*\(|\bfrom\s+Crypto(?:dome)?\.PublicKey\s+import\s+DSA\b/),
      P(['js'], /\bcreateDiffieHellman(?:Group)?\s*\(|\bgetDiffieHellman\s*\(|generateKeyPair(?:Sync)?\s*\(\s*['"](?:dsa|dh)['"]/),
      P(['java'], /(?:KeyPairGenerator|KeyAgreement|KeyFactory)\.getInstance\s*\(\s*"(?:DH|DSA|DiffieHellman)"|Signature\.getInstance\s*\(\s*"\w*withDSA"/),
      P(['cs'], /\bDSA\.Create\s*\(|\bnew\s+DSACryptoServiceProvider\s*\(/),
      P(['go'], /\bdsa\.(?:GenerateKey|GenerateParameters|Sign|Verify)\s*\(/),
      P(['rb'], /OpenSSL::PKey::(?:DH|DSA)\b/),
      P(['c'], /\bDH_generate_key\s*\(|\bDSA_generate_key\s*\(/),
    ],
    cdx: { primitive: 'key-agree', functions: ['keygen', 'keyderive', 'sign', 'verify'] },
  },
  {
    id: 'TL-CRYPTO-105', name: 'Edwards-curve signatures (Ed25519, Ed448)', primitive: 'signature', verdict: 'quantum-vulnerable', severity: 'low', quantum: 0,
    why: 'Ed25519 is a strong classical choice, but like every elliptic-curve scheme it can be broken by a large enough quantum computer.',
    fix: 'Keep it for now; plan the move to ML-DSA (FIPS 204) or SLH-DSA (FIPS 205) when your platform and partners support it.',
    patterns: [
      P(['py'], /\bEd(?:25519|448)PrivateKey\b|\bnacl\.signing\b/),
      P(['js'], /generateKeyPair(?:Sync)?\s*\(\s*['"]ed(?:25519|448)['"]|name\s*:\s*['"]Ed(?:25519|448)['"]|\bnacl\.sign\b/),
      P(['java'], /(?:KeyPairGenerator|Signature)\.getInstance\s*\(\s*"(?:Ed25519|Ed448|EdDSA)"/),
      P(['go'], /\bed25519\.(?:GenerateKey|Sign|Verify|NewKeyFromSeed)\s*\(/),
      P(['rs'], /\bed25519_dalek\b|\bEd25519KeyPair\b/),
      P(['cs'], /SignatureAlgorithm\.Ed25519\b/),
      P(['py', 'js', 'java', 'cs', 'go', 'rs', 'rb', 'php', 'conf'], /["']?alg(?:orithms?)?["']?\s*[:=]\s*\[?\s*["']EdDSA["']/),
    ],
    cdx: { primitive: 'signature', functions: ['sign', 'verify'] },
  },

  // Weak or broken today.
  {
    id: 'TL-CRYPTO-201', name: 'MD5', primitive: 'hash', verdict: 'weak', severity: 'high', quantum: 0, context: true,
    why: 'MD5 collisions are cheap to make, so MD5 cannot protect passwords, signatures, or anything an attacker can choose.',
    fix: 'For security use SHA-256 or SHA-3; for passwords use Argon2id, scrypt, or bcrypt. As a plain checksum or cache key, MD5 is fine: allow it with a reason (thunder security explain TL-CRYPTO-201).',
    patterns: [
      P(['py'], /\bhashlib\.md5\s*\(|\bhashlib\.new\s*\(\s*['"]md5['"]|\bMD5\.new\s*\(/),
      P(['js'], /\bcreateHash\s*\(\s*['"]md5['"]|require\s*\(\s*['"]md5['"]\)|from\s+['"]md5['"]/),
      P(['java'], /MessageDigest\.getInstance\s*\(\s*"MD5"|DigestUtils\.md5/),
      P(['cs'], /\bMD5\.(?:Create|HashData)\s*\(|\bnew\s+MD5CryptoServiceProvider\s*\(/),
      P(['go'], /\bmd5\.(?:New|Sum)\s*\(/),
      P(['rs'], /\bmd5::compute\s*\(|\bMd5::new\s*\(/),
      P(['rb'], /\bDigest::MD5\b/),
      P(['php'], /\bmd5\s*\(/),
      P(['c'], /\bEVP_md5\s*\(|\bMD5_Init\s*\(/),
    ],
    cdx: { primitive: 'hash', functions: ['digest'] },
  },
  {
    id: 'TL-CRYPTO-202', name: 'SHA-1', primitive: 'hash', verdict: 'weak', severity: 'high', quantum: 0, context: true,
    why: 'SHA-1 collisions have been made in practice; NIST is retiring it for all uses by 2030, and it must not sign or protect anything.',
    fix: 'Use SHA-256 or SHA-3 (and Argon2id, scrypt, or bcrypt for passwords). As a non-security checksum (for example a git-style object id), allow it with a reason.',
    patterns: [
      P(['py'], /\bhashlib\.sha1\s*\(|\bhashlib\.new\s*\(\s*['"]sha1['"]|\bSHA(?:1)?\.new\s*\(/),
      P(['js'], /\bcreateHash\s*\(\s*['"]sha1['"]|name\s*:\s*['"]SHA-1['"]/),
      P(['java'], /MessageDigest\.getInstance\s*\(\s*"SHA-?1"|Signature\.getInstance\s*\(\s*"SHA1with\w+"/),
      P(['cs'], /\bSHA1\.(?:Create|HashData)\s*\(|\bnew\s+SHA1(?:Managed|CryptoServiceProvider)\s*\(/),
      P(['go'], /\bsha1\.(?:New|Sum)\s*\(/),
      P(['rs'], /\bSha1::new\s*\(/),
      P(['rb'], /\bDigest::SHA1\b/),
      P(['php'], /\bsha1\s*\(/),
      P(['c'], /\bEVP_sha1\s*\(|\bSHA1_Init\s*\(/),
    ],
    cdx: { primitive: 'hash', functions: ['digest'] },
  },
  {
    id: 'TL-CRYPTO-203', name: 'DES or Triple DES', primitive: 'block-cipher', verdict: 'weak', severity: 'high', quantum: 0,
    why: 'DES keys can be searched in hours, and Triple DES has a 64-bit block that leaks data over long sessions; NIST no longer allows either for encryption.',
    fix: 'Use AES-256-GCM or ChaCha20-Poly1305 from your platform\'s library.',
    patterns: [
      P(['py'], /\bDES3?\.new\s*\(|\balgorithms\.TripleDES\s*\(/),
      P(['js'], /createCipher(?:iv)?\s*\(\s*['"]des(?:-ede3?)?(?:-\w+)?['"]/),
      P(['java'], /Cipher\.getInstance\s*\(\s*"(?:DES|DESede|TripleDES)\b/),
      P(['cs'], /\b(?:TripleDES|DES)\.Create\s*\(|\bnew\s+(?:TripleDES|DES)CryptoServiceProvider\s*\(/),
      P(['go'], /\bdes\.(?:NewCipher|NewTripleDESCipher)\s*\(/),
      P(['c'], /\bEVP_des_\w+\s*\(/),
    ],
    cdx: { primitive: 'block-cipher', functions: ['encrypt', 'decrypt'] },
  },
  {
    id: 'TL-CRYPTO-204', name: 'RC4, RC2, or Blowfish', primitive: 'stream-cipher', verdict: 'weak', severity: 'high', quantum: 0,
    why: 'RC4 output is biased and RC2 and Blowfish have small blocks or keys; none of them protects data today.',
    fix: 'Use AES-256-GCM or ChaCha20-Poly1305 from your platform\'s library.',
    patterns: [
      P(['py'], /\bARC4\.new\s*\(|\balgorithms\.(?:ARC4|Blowfish)\s*\(|\bBlowfish\.new\s*\(/),
      P(['js'], /createCipher(?:iv)?\s*\(\s*['"](?:rc4|rc2|bf)(?:-\w+)?['"]/),
      P(['java'], /Cipher\.getInstance\s*\(\s*"(?:RC4|ARCFOUR|RC2|Blowfish)\b/),
      P(['cs'], /\bRC2\.Create\s*\(|\bnew\s+RC2CryptoServiceProvider\s*\(/),
      P(['go'], /\brc4\.NewCipher\s*\(/),
      P(['c'], /\bEVP_(?:rc4|rc2|bf)_\w*\s*\(/),
    ],
    cdx: { primitive: 'stream-cipher', functions: ['encrypt', 'decrypt'] },
  },
  {
    id: 'TL-CRYPTO-205', name: 'ECB mode', primitive: 'block-cipher', verdict: 'weak', severity: 'high', quantum: null,
    why: 'ECB encrypts equal blocks to equal output, so patterns in the data show through the encryption.',
    fix: 'Use an authenticated mode: AES-GCM (with a fresh nonce for every message) or ChaCha20-Poly1305.',
    patterns: [
      P(['py'], /\bmodes\.ECB\s*\(|\bAES\.MODE_ECB\b/),
      P(['js'], /['"]aes-\d+-ecb['"]/),
      P(['java'], /Cipher\.getInstance\s*\(\s*"AES(?:\/ECB\/[^"]*)?"\s*\)/),
      P(['cs'], /CipherMode\.ECB\b/),
      P(['c'], /\bEVP_aes_\d+_ecb\s*\(/),
    ],
    cdx: { primitive: 'block-cipher', mode: 'ecb', functions: ['encrypt', 'decrypt'] },
  },
  {
    id: 'TL-CRYPTO-207', name: 'A plain random number used for a secret', primitive: 'drbg', verdict: 'weak', severity: 'high', quantum: null, context: 'only',
    why: 'This random number generator is predictable: anyone who sees a few outputs can guess the next ones, so it must not make tokens, passwords, keys, or nonces.',
    fix: 'Use the cryptographic generator: secrets.token_urlsafe (Python), crypto.randomBytes or crypto.getRandomValues (JavaScript), SecureRandom (Java), RandomNumberGenerator (C#), crypto/rand (Go).',
    patterns: [
      P(['py'], /\brandom\.(?:random|randint|choice|choices|randrange|getrandbits|sample)\s*\(/),
      P(['js'], /\bMath\.random\s*\(/),
      P(['java', 'cs'], /\bnew\s+Random\s*\(/),
      P(['go'], /\b(?:m?rand)\.(?:Intn|Int63|Int31|Int|Read)\s*\(/),
      P(['rb'], /\brand\s*\(\s*\d/),
      P(['php'], /\b(?:mt_)?rand\s*\(/),
    ],
    cdx: { primitive: 'drbg', functions: ['generate'] },
  },
  {
    id: 'TL-CRYPTO-208', name: 'Certificate checks turned off', primitive: 'other', verdict: 'weak', severity: 'high', quantum: null, asset: 'protocol',
    why: 'With certificate checks off, anyone between you and the server can read and change the traffic, and the connection still looks encrypted.',
    fix: 'Turn the check back on. For a private or test certificate authority, trust that one certificate (a CA bundle) instead of trusting everything.',
    patterns: [
      P(['py'], /\bverify\s*=\s*False\b|\bssl\._create_unverified_context\b|\bCERT_NONE\b|\bcheck_hostname\s*=\s*False\b/),
      P(['js', 'sh', 'conf'], /\brejectUnauthorized\s*:\s*false\b|NODE_TLS_REJECT_UNAUTHORIZED\s*[=:]\s*['"]?0\b/),
      P(['java'], /\bALLOW_ALL_HOSTNAME_VERIFIER\b|\bNoopHostnameVerifier\b|\bTrustAllStrategy\b|\bTrustSelfSignedStrategy\b/),
      P(['cs'], /ServerCertificateCustomValidationCallback\s*=\s*[^;]*=>\s*true\b|\bDangerousAcceptAnyServerCertificateValidator\b|ServerCertificateValidationCallback\s*[+]?=\s*[^;]*=>\s*true\b/),
      P(['go'], /\bInsecureSkipVerify\s*:\s*true\b/),
      P(['rs'], /\bdanger_accept_invalid_certs\s*\(\s*true\s*\)|\bdanger_accept_invalid_hostnames\s*\(\s*true\s*\)/),
      P(['sh'], /\bcurl\b[^\n#]*\s(?:-k|--insecure)\b|\bwget\b[^\n#]*--no-check-certificate\b/),
      P(['php'], /CURLOPT_SSL_VERIFY(?:PEER|HOST)\s*,\s*(?:false|0)\b/),
    ],
    cdx: { protocol: 'tls' },
  },
  {
    id: 'TL-CRYPTO-209', name: 'Old TLS or SSL version', primitive: 'other', verdict: 'weak', severity: 'high', quantum: null, asset: 'protocol',
    why: 'SSL and TLS 1.0 and 1.1 have known attacks and are retired (RFC 8996).',
    fix: 'Allow TLS 1.2 and 1.3 only, and prefer TLS 1.3.',
    patterns: [
      P(['py'], /\bssl\.PROTOCOL_(?:SSLv2|SSLv3|TLSv1|TLSv1_1)\b|TLSVersion\.(?:TLSv1|TLSv1_1|SSLv3)\b/),
      P(['js'], /secureProtocol\s*:\s*['"](?:SSLv3|TLSv1|TLSv1_1)_method['"]|minVersion\s*:\s*['"]TLSv1(?:\.1)?['"]/),
      P(['java'], /SSLContext\.getInstance\s*\(\s*"(?:SSL|SSLv3|TLSv1|TLSv1\.1)"/),
      P(['cs'], /SslProtocols\.(?:Ssl2|Ssl3|Tls|Tls11)\b/),
      P(['go'], /MinVersion\s*:\s*tls\.Version(?:SSL30|TLS10|TLS11)\b/),
      P(['conf'], /\bssl_protocols\b[^;\n]*\b(?:SSLv3|TLSv1|TLSv1\.1)(?![.\d])|\bSSLProtocol\b[^\n]*[+\s](?:SSLv3|TLSv1|TLSv1\.1)(?![.\d])/),
    ],
    cdx: { protocol: 'tls' },
  },
  {
    id: 'TL-CRYPTO-210', name: 'Tokens accepted without a signature check', primitive: 'signature', verdict: 'weak', severity: 'high', quantum: null,
    why: 'A JSON Web Token accepted with algorithm "none", or with its signature check turned off, can be written by anyone.',
    fix: 'Always verify the signature and name the one algorithm you expect (for example algorithms=["ES256"]).',
    patterns: [
      P(['py', 'js', 'java', 'cs', 'go', 'rs', 'rb', 'php', 'conf'], /["']?alg(?:orithms?)?["']?\s*[:=]\s*\[?\s*["']none["']/i),
      P(['py'], /["']verify_signature["']\s*:\s*False\b|\bjwt\.decode\s*\([^)]*\bverify\s*=\s*False\b/),
      P(['cs'], /\bValidateIssuerSigningKey\s*=\s*false\b|\bRequireSignedTokens\s*=\s*false\b/),
    ],
    cdx: { primitive: 'signature', functions: ['verify'] },
  },
  {
    id: 'TL-CRYPTO-211', name: 'A key written in the code', primitive: 'other', verdict: 'weak', severity: 'high', quantum: null, asset: 'secret-key',
    why: 'A key written in the code is in every copy of the code, every backup, and the history, and it cannot be changed without a release.',
    fix: 'Read the key from a secret store or the environment at run time, and change (rotate) the key that was written down: treat it as known.',
    patterns: [
      P(['py'], /\bAES\.new\s*\(\s*b?['"]|\bFernet\s*\(\s*b?['"]|\bhmac\.new\s*\(\s*b?['"][^'"]{8,}['"]/),
      P(['js'], /\bcreateCipheriv\s*\(\s*['"][^'"]+['"]\s*,\s*['"]|\bcreateHmac\s*\(\s*['"][^'"]+['"]\s*,\s*['"][^'"]{8,}['"]/),
      P(['java'], /\bnew\s+SecretKeySpec\s*\(\s*"[^"]+"\s*\.getBytes/),
      P(['go'], /\baes\.NewCipher\s*\(\s*\[\]byte\s*\(\s*"|\bhmac\.New\s*\([^,]+,\s*\[\]byte\s*\(\s*"/),
      P(['cs'], /\.Key\s*=\s*Encoding\.\w+\.GetBytes\s*\(\s*"|\bnew\s+HMACSHA\d+\s*\(\s*Encoding\.\w+\.GetBytes\s*\(\s*"/),
    ],
    cdx: { material: 'secret-key' },
  },
  {
    id: 'TL-CRYPTO-212', name: 'A fixed nonce or IV', primitive: 'other', verdict: 'weak', severity: 'high', quantum: null, asset: 'initialization-vector',
    why: 'Reusing a nonce or IV with the same key leaks the data (with AES-GCM it also lets an attacker forge messages).',
    fix: 'Make a fresh random nonce for every message from the cryptographic generator and send it with the message.',
    patterns: [
      P(['py'], /\b(?:iv|nonce)\s*=\s*b['"]|\b(?:iv|nonce)\s*=\s*bytes\s*\(\s*\d+\s*\)|\bmodes\.(?:CBC|GCM|CTR)\s*\(\s*b['"]/),
      P(['js'], /\b(?:iv|nonce)\s*=\s*Buffer\.(?:alloc|from)\s*\(\s*(?:\d+\s*\)|['"])/),
      P(['java'], /\bnew\s+(?:IvParameterSpec|GCMParameterSpec)\s*\([^)]*new\s+byte\s*\[\s*\d+\s*\]\s*\)|\bnew\s+IvParameterSpec\s*\(\s*"[^"]*"\s*\.getBytes/),
      P(['cs'], /\.IV\s*=\s*new\s+byte\s*\[\s*\d+\s*\]|\.IV\s*=\s*Encoding\.\w+\.GetBytes\s*\(\s*"/),
    ],
    cdx: { material: 'initialization-vector' },
  },
  {
    id: 'TL-CRYPTO-213', name: 'A password stored with a fast hash', primitive: 'hash', verdict: 'weak', severity: 'high', quantum: null,
    why: 'Fast hashes let an attacker try billions of guesses a second against a stolen password list.',
    fix: 'Store passwords with Argon2id, scrypt, or bcrypt (with a per-password salt) from a maintained library.',
    patterns: [
      P(['py'], /\bhashlib\.(?:md5|sha1|sha256|sha512|sha3_256)\s*\([^)\n]*pass(?:word|wd)?/i),
      P(['js'], /createHash\s*\(\s*['"](?:md5|sha1|sha256|sha512)['"]\s*\)\s*\.update\s*\(\s*[\w.]*pass(?:word|wd)?/i),
      P(['php'], /\b(?:md5|sha1)\s*\(\s*\$\w*pass/i),
    ],
    cdx: { primitive: 'hash', functions: ['digest'] },
  },
  {
    id: 'TL-CRYPTO-214', name: 'RSA encryption with PKCS#1 v1.5 padding', primitive: 'pke', verdict: 'weak', severity: 'medium', quantum: 0,
    why: 'PKCS#1 v1.5 encryption padding allows padding-oracle attacks (Bleichenbacher); it is being withdrawn for encryption.',
    fix: 'Use RSA-OAEP while you still use RSA, and plan the move to ML-KEM (FIPS 203).',
    patterns: [
      P(['go'], /\brsa\.(?:EncryptPKCS1v15|DecryptPKCS1v15)\s*\(/),
      P(['js'], /\bRSA_PKCS1_PADDING\b/),
      P(['java'], /Cipher\.getInstance\s*\(\s*"RSA\/(?:ECB|NONE)\/PKCS1Padding"/),
      P(['cs'], /RSAEncryptionPadding\.Pkcs1\b/),
    ],
    cdx: { primitive: 'pke', padding: 'pkcs1v15', functions: ['encrypt', 'decrypt'] },
  },

  // Worth a look.
  {
    id: 'TL-CRYPTO-301', name: 'AES with a 128-bit key', primitive: 'ae', verdict: 'review', severity: 'low', quantum: 1,
    why: 'AES-128 is still considered secure, including against quantum computers (NIST category 1); some policies ask for 256-bit keys for long-lived data.',
    fix: 'Nothing to do unless your policy asks for 256-bit keys; then use AES-256-GCM.',
    patterns: [
      P(['js'], /['"]aes-128-(?:gcm|cbc|ctr|ccm)['"]/),
      P(['py'], /\balgorithms\.AES128\b/),
      P(['java'], /KeyGenerator\.getInstance\s*\(\s*"AES"\s*\)[\s\S]{0,80}?\.init\s*\(\s*128\b/),
      P(['c'], /\bEVP_aes_128_\w+\s*\(/),
    ],
    cdx: { primitive: 'ae', name: 'AES-128', parameterSet: '128', functions: ['encrypt', 'decrypt'] },
  },
  {
    id: 'TL-CRYPTO-302', name: 'CBC mode without a check that the data is unchanged', primitive: 'block-cipher', verdict: 'review', severity: 'medium', quantum: null,
    why: 'CBC hides the data but does not show whether someone changed it; without a separate MAC it can allow padding-oracle attacks.',
    fix: 'Prefer AES-GCM or ChaCha20-Poly1305, which check the data as they decrypt. If CBC must stay, add an HMAC over the ciphertext and check it first.',
    patterns: [
      P(['py'], /\bmodes\.CBC\s*\(|\bAES\.MODE_CBC\b/),
      P(['js'], /['"]aes-\d+-cbc['"]/),
      P(['java'], /Cipher\.getInstance\s*\(\s*"AES\/CBC\//),
      P(['cs'], /CipherMode\.CBC\b/),
      P(['go'], /\bcipher\.NewCBC(?:En|De)crypter\s*\(/),
      P(['c'], /\bEVP_aes_\d+_cbc\s*\(/),
    ],
    cdx: { primitive: 'block-cipher', mode: 'cbc', functions: ['encrypt', 'decrypt'] },
  },
  {
    id: 'TL-CRYPTO-303', name: 'HMAC with SHA-1', primitive: 'mac', verdict: 'review', severity: 'low', quantum: null,
    why: 'HMAC-SHA1 is not broken the way plain SHA-1 is, but NIST is retiring SHA-1 everywhere by 2030.',
    fix: 'Use HMAC-SHA256 for new code; keep HMAC-SHA1 only where a partner or protocol requires it (for example TOTP).',
    patterns: [
      P(['js'], /\bcreateHmac\s*\(\s*['"]sha1['"]/),
      P(['java'], /Mac\.getInstance\s*\(\s*"HmacSHA1"/),
      P(['cs'], /\bnew\s+HMACSHA1\s*\(|\bHMACSHA1\.HashData\s*\(/),
      P(['py'], /\bhmac\.new\s*\([^)\n]*\bsha1\b/),
      P(['go'], /\bhmac\.New\s*\(\s*sha1\.New\b/),
    ],
    cdx: { primitive: 'mac', name: 'HMAC-SHA1', functions: ['tag'] },
  },
  {
    id: 'TL-CRYPTO-304', name: 'Algorithm chosen while the program runs', primitive: 'unknown', verdict: 'unknown', severity: 'low', quantum: null,
    why: 'The algorithm comes from a variable or setting, so reading the code cannot say which one runs.',
    fix: 'Check where the value comes from; better, choose from a short list your policy allows and refuse anything else (never fall back quietly to a weaker one).',
    patterns: [
      P(['java'], /(?:Cipher|MessageDigest|Signature|KeyPairGenerator|KeyAgreement|Mac)\.getInstance\s*\(\s*[a-zA-Z_][\w.]*\s*[,)]/),
      P(['js'], /\bcreate(?:Hash|Hmac|Cipheriv|Decipheriv|Sign|Verify)\s*\(\s*[a-zA-Z_][\w.]*\s*[,)]/),
      P(['py'], /\bhashlib\.new\s*\(\s*[a-zA-Z_][\w.]*\s*[,)]/),
    ],
    cdx: { primitive: 'unknown', functions: ['unknown'] },
  },
  {
    id: 'TL-CRYPTO-305', name: 'Pre-standard post-quantum name (Kyber, Dilithium, SPHINCS+)', primitive: 'kem', verdict: 'review', severity: 'medium', quantum: null,
    why: 'Kyber, Dilithium, and SPHINCS+ were the draft names; the standards (ML-KEM, ML-DSA, SLH-DSA) changed details, so the two do not work together.',
    fix: 'Move to the standardized ML-KEM (FIPS 203), ML-DSA (FIPS 204), or SLH-DSA (FIPS 205) in a maintained library.',
    patterns: [P('*', /\b(?:kyber(?:512|768|1024)?|dilithium[235]?|sphincs\+?)(?![a-z])/i)],
    cdx: { primitive: 'kem', functions: ['other'] },
  },

  // Fine under the default policy (kept for the inventory).
  {
    id: 'TL-CRYPTO-401', name: 'Authenticated encryption (AES-256-GCM, ChaCha20-Poly1305)', primitive: 'ae', verdict: 'ok', severity: 'info', quantum: 5,
    why: 'Authenticated encryption hides the data and shows whether it was changed; 256-bit keys keep a wide margin against quantum computers.',
    fix: 'Keep it. Use a fresh nonce for every message and never reuse one with the same key.',
    patterns: [
      P(['py'], /\bAESGCM\s*\(|\bChaCha20Poly1305\s*\(|\bAES\.MODE_GCM\b/),
      P(['js'], /['"](?:aes-256-gcm|chacha20-poly1305)['"]|name\s*:\s*['"]AES-GCM['"]/),
      P(['java'], /Cipher\.getInstance\s*\(\s*"(?:AES\/GCM\/|ChaCha20-Poly1305)/),
      P(['cs'], /\bnew\s+(?:AesGcm|ChaCha20Poly1305)\s*\(/),
      P(['go'], /\bcipher\.NewGCM\s*\(|\bchacha20poly1305\.New(?:X)?\s*\(/),
      P(['rs'], /\bAes256Gcm\b|\bChaCha20Poly1305\b|\bAES_256_GCM\b|\bCHACHA20_POLY1305\b/),
    ],
    cdx: { primitive: 'ae', name: 'AES-256-GCM', functions: ['encrypt', 'decrypt'] },
  },
  {
    id: 'TL-CRYPTO-402', name: 'Password hashing (Argon2, scrypt, bcrypt, PBKDF2)', primitive: 'kdf', verdict: 'ok', severity: 'info', quantum: null,
    why: 'Slow, salted password hashing is the right tool for stored passwords.',
    fix: 'Keep it. Prefer Argon2id for new code, and keep the cost settings at today\'s recommendations (OWASP Password Storage Cheat Sheet).',
    patterns: [
      P('*', /\b(?:argon2|Argon2(?:id|i|d)?|scrypt|bcrypt|BCrypt|pbkdf2|PBKDF2|Rfc2898DeriveBytes)\b/),
    ],
    cdx: { primitive: 'kdf', functions: ['keyderive'] },
  },
  {
    id: 'TL-CRYPTO-403', name: 'ML-KEM (FIPS 203)', primitive: 'kem', verdict: 'ok', severity: 'info', quantum: 3,
    why: 'ML-KEM is the NIST standard for exchanging keys in a way quantum computers are not known to break.',
    fix: 'Keep it. Use a maintained implementation, and a hybrid with X25519 where the protocol defines one.',
    patterns: [P('*', /\b(?:ML-?KEM(?:-?(?:512|768|1024))?|MLKEM(?:512|768|1024)?|MLKem\w*|mlkem\w*|X25519MLKEM768)\b/)],
    cdx: { primitive: 'kem', name: 'ML-KEM', functions: ['keygen', 'encapsulate', 'decapsulate'] },
  },
  {
    id: 'TL-CRYPTO-404', name: 'ML-DSA (FIPS 204) or SLH-DSA (FIPS 205)', primitive: 'signature', verdict: 'ok', severity: 'info', quantum: 3,
    why: 'ML-DSA and SLH-DSA are the NIST standards for signatures that quantum computers are not known to break.',
    fix: 'Keep it. Use a maintained implementation; check that every verifier you send signatures to supports it.',
    patterns: [P('*', /\b(?:ML-?DSA(?:-?(?:44|65|87))?|MLDSA(?:44|65|87)?|MLDsa\w*|mldsa\w*|SLH-?DSA[\w-]*|SlhDsa\w*|slhdsa\w*)\b/)],
    cdx: { primitive: 'signature', name: 'ML-DSA', functions: ['sign', 'verify'] },
  },
  {
    id: 'TL-CRYPTO-405', name: 'SHA-2 or SHA-3 hashing', primitive: 'hash', verdict: 'ok', severity: 'info', quantum: 2,
    why: 'SHA-256 and stronger hashes are fine for integrity and signatures.',
    fix: 'Keep it (for passwords use Argon2id, scrypt, or bcrypt instead).',
    patterns: [
      P(['py'], /\bhashlib\.(?:sha256|sha384|sha512|sha3_256|sha3_384|sha3_512)\s*\(/),
      P(['js'], /\bcreateHash\s*\(\s*['"](?:sha256|sha384|sha512|sha3-256|sha3-512)['"]|name\s*:\s*['"]SHA-(?:256|384|512)['"]/),
      P(['java'], /MessageDigest\.getInstance\s*\(\s*"SHA(?:-|3-)(?:256|384|512)"/),
      P(['cs'], /\bSHA(?:256|384|512)\.(?:Create|HashData)\s*\(/),
      P(['go'], /\bsha(?:256|512)\.(?:New|Sum256|Sum512|New384|Sum384)\s*\(|\bsha3\.(?:New256|Sum256|New512)\s*\(/),
      P(['rs'], /\bSha(?:256|384|512)::(?:new|digest)\b|\bdigest::SHA(?:256|384|512)\b/),
    ],
    cdx: { primitive: 'hash', name: 'SHA-256', functions: ['digest'] },
  },
];

// Assets found by their text, whatever the file: key and certificate headers.
const PRIVATE_KEY = /-----BEGIN (?<type>RSA |EC |DSA |OPENSSH |ENCRYPTED |)PRIVATE KEY-----/;
const CERTIFICATE = /-----BEGIN CERTIFICATE-----/;
const SSH_PUBLIC = /^(?:[\w,=-]+\s+)?(?<type>ssh-rsa|ssh-dss|ecdsa-sha2-nistp\d+|ssh-ed25519|sk-ssh-ed25519@openssh\.com)\s+AAAA/;

export const ASSET_RULES = {
  'TL-CRYPTO-501': {
    id: 'TL-CRYPTO-501', name: 'A private key in the code', verdict: 'weak', severity: 'high',
    why: 'A private key kept with the code can be copied by anyone who can read the code, its history, or its backups.',
    fix: 'Move the key to a secret store or key vault, remove it from the history, and replace (rotate) it: treat it as known. If it is a test key that protects nothing, allow it with a reason.',
  },
  'TL-CRYPTO-502': {
    id: 'TL-CRYPTO-502', name: 'Certificate', verdict: 'quantum-vulnerable', severity: 'low',
    why: 'Certificates with RSA or elliptic-curve keys will need replacing when your certificate authorities issue post-quantum ones.',
    fix: 'Keep it in the inventory and watch the expiry date; plan the move with your certificate authority.',
  },
  'TL-CRYPTO-503': {
    id: 'TL-CRYPTO-503', name: 'SSH public key', verdict: 'quantum-vulnerable', severity: 'low',
    why: 'SSH keys made with RSA, ECDSA, or Ed25519 can be broken by a large enough quantum computer.',
    fix: 'Keep it in the inventory; OpenSSH already offers a post-quantum hybrid key exchange (mlkem768x25519-sha256) for connections.',
  },
};

const ALL_RULES = new Map([...RULES.map((r) => [r.id, r]), ...Object.values(ASSET_RULES).map((r) => [r.id, r])]);
/** One rule by id (any case), or null. */
export const ruleById = (id) => ALL_RULES.get(String(id ?? '').toUpperCase()) ?? null;

const MAX_LINE = 2000; // longer lines are minified code: skipped (and said so)
const COMMENT = { py: /^\s*#/, sh: /^\s*#/, rb: /^\s*#/, conf: /^\s*[#;]/, '*': /^\s*(?:\/\/|\/\*|\*(?!\/)|#(?!include|define|if|pragma|import))/ };

/** Inline exceptions: `thunder-allow TL-CRYPTO-201: cache key, not security (until 2027-06-30)` on the line or the line above. */
const ALLOW = /thunder-allow\s+(?<ids>TL-CRYPTO-\d{3}(?:\s*,\s*TL-CRYPTO-\d{3})*)\s*(?::\s*(?<reason>[^()\n]*?))?\s*(?:\(until\s+(?<until>\d{4}-\d{2}-\d{2})\))?\s*(?:\*\/|-->)?\s*$/i;

function inlineAllow(lines, i, id) {
  for (const j of [i, i - 1]) {
    const m = j >= 0 ? ALLOW.exec(lines[j] ?? '') : null;
    if (m && m.groups.ids.toUpperCase().split(/\s*,\s*/).includes(id)) return { reason: (m.groups.reason ?? '').trim(), until: m.groups.until ?? null, where: 'inline' };
  }
  return null;
}

// The line itself and the line above (usually the function or variable it belongs to): wider windows pick up the
// neighbouring function's name (a `session_token` right below a `cache_key`).
const nearSecurityWords = (lines, i) => [i - 1, i].some((j) => j >= 0 && SECURITY_WORDS.test((lines[j] ?? '').replace(ALLOW, '')));

/**
 * Find the cryptography in files.
 * @param {Array<{path: string, text: string}>} files
 * @param {{policy?: object, today?: string, readCertificate?: (pem: string) => object|null}} [opts]
 *   policy: the parsed .thunder-security.json (see docs/security.md); today: YYYY-MM-DD for expiring exceptions;
 *   readCertificate: reads one PEM certificate (the command passes node:crypto's X509Certificate; browsers skip it).
 */
export function scanCrypto(files, opts = {}) {
  const policy = normalizePolicy(opts.policy);
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const findings = [];
  const skipped = { longLines: 0, unreadFiles: [] };
  let scanned = 0;
  for (const f of files) {
    const kind = fileKind(f.path);
    const text = String(f.text ?? '');
    const hasPem = PRIVATE_KEY.test(text) || CERTIFICATE.test(text);
    if (!kind && !hasPem) continue;
    scanned++;
    const lines = text.split(/\r?\n/);
    const add = (rule, i, extra = {}) => {
      if (findings.some((x) => x.rule === rule.id && x.file === f.path && x.line === i + 1)) return;
      findings.push({ rule: rule.id, file: f.path, line: i + 1, ...extra, _lines: lines, _i: i });
    };
    // Keys and certificates by their headers, in any file.
    if (hasPem) {
      for (let i = 0; i < lines.length; i++) {
        const k = PRIVATE_KEY.exec(lines[i]);
        if (k) add(ASSET_RULES['TL-CRYPTO-501'], i, { keyType: { 'RSA ': 'RSA', 'EC ': 'EC', 'DSA ': 'DSA', 'OPENSSH ': 'OpenSSH', 'ENCRYPTED ': 'encrypted' }[k.groups.type] ?? 'PKCS#8' });
        if (CERTIFICATE.test(lines[i])) {
          const end = lines.findIndex((l, j) => j > i && /-----END CERTIFICATE-----/.test(l));
          const pem = end > i ? lines.slice(i, end + 1).join('\n') : null;
          let cert = null;
          try { cert = pem && opts.readCertificate ? opts.readCertificate(pem) : null; } catch { cert = null; }
          add(ASSET_RULES['TL-CRYPTO-502'], i, { certificate: cert });
        }
      }
    }
    if (kind === 'pem') {
      lines.forEach((l, i) => { const s = SSH_PUBLIC.exec(l); if (s) add(ASSET_RULES['TL-CRYPTO-503'], i, { keyType: s.groups.type }); });
      continue;
    }
    if (!kind) continue;
    const comment = COMMENT[kind] ?? COMMENT['*'];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.length > MAX_LINE) { skipped.longLines++; continue; }
      if (comment.test(line) || /^\s*$/.test(line)) continue;
      for (const rule of RULES) {
        for (const p of rule.patterns) {
          if (!p.kinds.includes(kind)) continue;
          const m = p.re.exec(line);
          if (!m) continue;
          const bits = Number(m.groups?.bits ?? m.groups?.bits2) || null;
          const security = rule.context ? nearSecurityWords(lines, i) : null;
          if (rule.context === 'only' && !security) break; // a plain random number for a game or a sample is not a finding
          add(rule, i, { ...(bits ? { bits } : {}), ...(rule.context === true ? { securityUse: security } : {}) });
          break;
        }
      }
    }
  }

  // Key sizes below today's minimum are a separate, weak finding.
  for (const x of [...findings]) {
    if (x.rule === 'TL-CRYPTO-101' && x.bits && x.bits < 2048) {
      findings.push({ rule: 'TL-CRYPTO-206', file: x.file, line: x.line, bits: x.bits, _lines: x._lines, _i: x._i });
    }
  }

  // A line with a real finding is not also listed as fine (sha256(password) is a weak password hash, not "SHA-256, fine").
  // (Only the same kind: an RSA key on a line does not hide the AES-GCM next to it.)
  const kindOf = (x) => `${x.file}:${x.line}:${ruleById(x.rule).primitive ?? ''}`;
  const flagged = new Set(findings.filter((x) => ruleById(x.rule).verdict !== 'ok').map(kindOf));
  const kept = findings.filter((x) => ruleById(x.rule).verdict !== 'ok' || !flagged.has(kindOf(x)));
  const out = kept.map((x) => describe(x, policy, today));
  for (const x of findings) { delete x._lines; delete x._i; }
  out.sort((a, b) => VERDICTS[a.verdict].order - VERDICTS[b.verdict].order || SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) || a.line - b.line);
  return {
    schema: CRYPTO_SCHEMA,
    policy: policy.name,
    filesRead: scanned,
    findings: out,
    counts: countBy(out),
    limits: limitsOf(skipped),
  };
}

const KEY_SIZE_RULE = {
  id: 'TL-CRYPTO-206', name: 'RSA key shorter than 2048 bits', primitive: 'signature', verdict: 'weak', severity: 'high', quantum: 0,
  cdx: { primitive: 'signature', functions: ['sign', 'verify', 'encrypt', 'decrypt'] },
  why: 'RSA keys shorter than 2048 bits can already be broken with enough ordinary computing; NIST no longer allows them.',
  fix: 'Use at least 3072 bits while you still use RSA, and plan the move to ML-KEM or ML-DSA.',
};
ALL_RULES.set(KEY_SIZE_RULE.id, KEY_SIZE_RULE);

function describe(x, policy, today) {
  const rule = ruleById(x.rule);
  let verdict = rule.verdict;
  let severity = rule.severity;
  let note = null;
  if (rule.context === true && x.securityUse === false) {
    verdict = 'review'; severity = 'low';
    note = 'No security words nearby (password, token, signature, key, ...): this may be a checksum or cache key, which is fine. Allow it with a reason if so.';
  }
  if (verdict === 'quantum-vulnerable' && policy.quantumVulnerable) severity = policy.quantumVulnerable;
  if (x.rule === 'TL-CRYPTO-502' && x.certificate) {
    const c = x.certificate;
    if (c.keyType && !/^(?:rsa|rsa-pss|ec|dsa|ed25519|ed448)$/i.test(c.keyType)) { verdict = 'ok'; severity = 'info'; }
    if (c.notValidAfter && c.notValidAfter.slice(0, 10) < today) note = `This certificate expired on ${c.notValidAfter.slice(0, 10)}.`;
  }
  const allowed = inlineAllowFor(x, rule) ?? policyAllow(policy, x);
  let allow = null;
  if (allowed) {
    if (allowed.until && allowed.until < today) note = [note, `An exception for this ended on ${allowed.until}; it counts again.`].filter(Boolean).join(' ');
    else allow = allowed;
  }
  const algorithm = algorithmName(x, rule);
  return {
    rule: rule.id,
    title: rule.name,
    ...(algorithm ? { algorithm } : {}),
    verdict,
    severity,
    file: x.file,
    line: x.line,
    evidence: x.rule === 'TL-CRYPTO-502' && x.certificate ? 'read the certificate' : x.rule.startsWith('TL-CRYPTO-50') ? 'matched a key or certificate header' : 'matched a known call or setting in the text',
    ...(x.bits ? { keyBits: x.bits } : {}),
    ...(x.keyType ? { keyType: x.keyType } : {}),
    ...(x.certificate ? { certificate: x.certificate } : {}),
    why: rule.why,
    fix: rule.fix,
    ...(note ? { note } : {}),
    ...(allow ? { allowed: allow } : {}),
    docs: `${DOCS}#${rule.id.toLowerCase()}`,
  };
}

function inlineAllowFor(x, rule) {
  return x._lines ? inlineAllow(x._lines, x._i, rule.id) : null;
}

function algorithmName(x, rule) {
  if (rule.id === 'TL-CRYPTO-101' || rule.id === 'TL-CRYPTO-206') return x.bits ? `RSA-${x.bits}` : 'RSA';
  if (rule.id === 'TL-CRYPTO-502' && x.certificate?.keyType) return `${x.certificate.keyType.toUpperCase()}${x.certificate.keyBits ? `-${x.certificate.keyBits}` : x.certificate.curve ? ` ${x.certificate.curve}` : ''}`;
  if (rule.id === 'TL-CRYPTO-501' || rule.id === 'TL-CRYPTO-503') return x.keyType ?? null;
  return rule.cdx?.name ?? null;
}

function countBy(findings) {
  const c = { total: findings.length, allowed: 0, byVerdict: {}, bySeverity: {} };
  for (const v of Object.keys(VERDICTS)) c.byVerdict[v] = 0;
  for (const s of SEVERITIES) c.bySeverity[s] = 0;
  for (const f of findings) {
    if (f.allowed) { c.allowed++; continue; }
    c.byVerdict[f.verdict]++;
    c.bySeverity[f.severity]++;
  }
  return c;
}

function limitsOf(skipped) {
  return [
    'Found by matching known calls, settings, and key or certificate headers in the text: evidence that the code names this cryptography, not proof that it runs.',
    'Cryptography done inside a library, a TLS stack, a cloud service, or a binary is not seen unless the code names it.',
    'Algorithms chosen from settings while the program runs are listed as not known.',
    ...(skipped.longLines ? [`${skipped.longLines} very long line${skipped.longLines === 1 ? ' was' : 's were'} skipped (minified code).`] : []),
  ];
}

/** The policy file (.thunder-security.json), checked. Unknown keys are refused, so a typo never weakens a policy quietly. */
export function normalizePolicy(p) {
  if (p == null) return { name: CRYPTO_POLICY, allow: [], failOn: 'high', quantumVulnerable: null };
  if (typeof p !== 'object' || Array.isArray(p)) throw new Error('the security policy must be a JSON object');
  const known = new Set(['$schema', 'name', 'failOn', 'quantumVulnerable', 'allow']);
  for (const k of Object.keys(p)) if (!known.has(k)) throw new Error(`the security policy has an unknown setting "${k}" (known: ${[...known].filter((x) => x !== '$schema').join(', ')})`);
  if (p.failOn != null && ![...SEVERITIES, 'never'].includes(p.failOn)) throw new Error(`failOn must be one of ${[...SEVERITIES, 'never'].join(', ')}`);
  if (p.quantumVulnerable != null && !SEVERITIES.includes(p.quantumVulnerable)) throw new Error(`quantumVulnerable must be one of ${SEVERITIES.join(', ')}`);
  const allow = (p.allow ?? []).map((a, i) => {
    if (!a || typeof a !== 'object') throw new Error(`allow item ${i + 1} must be an object`);
    if (!ruleById(a.rule)) throw new Error(`allow item ${i + 1}: there is no rule "${a.rule}" (see thunder security explain)`);
    if (!a.reason || !String(a.reason).trim()) throw new Error(`allow item ${i + 1} (${a.rule}) needs a reason`);
    if (a.until != null && !/^\d{4}-\d{2}-\d{2}$/.test(a.until)) throw new Error(`allow item ${i + 1} (${a.rule}): until must be a date like 2027-06-30`);
    return { rule: String(a.rule).toUpperCase(), path: a.path ?? '**', reason: String(a.reason).trim(), until: a.until ?? null };
  });
  return { name: p.name ? String(p.name) : 'custom (.thunder-security.json)', allow, failOn: p.failOn ?? 'high', quantumVulnerable: p.quantumVulnerable ?? null };
}

function policyAllow(policy, x) {
  for (const a of policy.allow) if (a.rule === x.rule && globMatch(a.path, x.file)) return { reason: a.reason, until: a.until, where: 'policy' };
  return null;
}

/** A small glob: ** any folders, * any name part, ? one character. Paths use forward slashes. */
export function globMatch(glob, path) {
  const g = String(glob).replace(/\\/g, '/');
  const p = String(path).replace(/\\/g, '/').replace(/^\.\//, '');
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') { if (g[i + 2] === '/') { re += '(?:.*/)?'; i += 2; } else { re += '.*'; i += 1; } }
    else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`).test(p);
}

/** Whether the findings should fail the run (exit 1): any finding at or above failOn that is not allowed. */
export function fails(result, failOn = 'high') {
  if (failOn === 'never') return false;
  const limit = SEVERITIES.indexOf(failOn);
  return result.findings.some((f) => !f.allowed && SEVERITIES.indexOf(f.severity) <= limit);
}
