// The three ways thunder security crypto reports what it found (src/crypto-scan.mjs): plain words for people,
// SARIF 2.1.0 for code-scanning surfaces (GitHub, GitLab, IDEs), and a CycloneDX 1.6 cryptography bill of materials
// (CBOM) for inventories. Pure: a scan result in, text or an object out. Nothing here contains code or key material:
// every occurrence is a file and a line.

import { VERDICTS, ruleById, RULES, ASSET_RULES } from './crypto-scan.mjs';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Plain words. `color` takes the term.mjs helpers ({ bold, red, yellow, green, dim }) or nothing. */
export function renderCrypto(result, { root = '.', failOn = 'high', color } = {}) {
  const c = color ?? {};
  const b = c.bold ?? ((s) => s), dim = c.dim ?? ((s) => s), red = c.red ?? ((s) => s), yellow = c.yellow ?? ((s) => s), green = c.green ?? ((s) => s);
  const open = result.findings.filter((f) => !f.allowed);
  const allowed = result.findings.filter((f) => f.allowed);
  const files = new Set(open.map((f) => f.file)).size;
  const out = [];
  out.push(b(`Cryptography in ${root}: ${plural(open.length, 'use')} in ${plural(files, 'file')}`) + dim(` (read ${plural(result.filesRead, 'file')}; policy ${result.policy})`));
  if (!result.filesRead) out.push('', 'No code, settings, keys, or certificates were found to read here.');
  for (const [verdict, meta] of Object.entries(VERDICTS).sort((x, y) => x[1].order - y[1].order)) {
    const list = open.filter((f) => f.verdict === verdict);
    if (!list.length) continue;
    out.push('');
    if (verdict === 'ok') {
      const by = new Map();
      for (const f of list) by.set(f.algorithm ?? f.title, (by.get(f.algorithm ?? f.title) ?? 0) + 1);
      out.push(`${green('✓')} ${b(`${meta.title} (${list.length})`)}: ${[...by].map(([n, k]) => (k > 1 ? `${n} ×${k}` : n)).join(', ')}`);
      continue;
    }
    const mark = verdict === 'weak' ? red('✗') : yellow('!');
    out.push(`${mark} ${b(`${meta.title} (${list.length})`)}`);
    const seen = new Set();
    for (const f of list) {
      const name = f.algorithm && f.algorithm !== f.title ? `${f.title} (${f.algorithm})` : f.title;
      out.push(`  ${name}  ${f.file}:${f.line}  ${dim(f.severity)}  ${dim(f.rule)}`);
      if (f.note) out.push(`    ${f.note}`);
      if (seen.has(f.rule)) continue; // say why and what to do once per kind
      seen.add(f.rule);
      out.push(`    ${f.why}`, `    → ${f.fix}`);
    }
  }
  if (allowed.length) {
    out.push('', b(`Allowed with a reason (${allowed.length})`));
    for (const f of allowed) out.push(`  ${f.title}  ${f.file}:${f.line}  "${f.allowed.reason}"${f.allowed.until ? ` until ${f.allowed.until}` : ''}`);
  }
  out.push('', dim('What this does not show:'), ...result.limits.map((l) => dim(`  - ${l}`)));
  const failing = failOn === 'never' ? [] : open.filter((f) => ['high', 'medium', 'low', 'info'].indexOf(f.severity) <= ['high', 'medium', 'low', 'info'].indexOf(failOn));
  out.push('', failing.length
    ? `${red('✗')} ${plural(failing.length, 'finding')} at ${failOn} or above (exit 1). Explain one: thunder security explain ${failing[0].rule}`
    : `${green('✓')} Nothing at ${failOn} or above${failOn === 'never' ? ' (failing is off)' : ''}.`);
  return out.join('\n');
}

const SARIF_LEVEL = { high: 'error', medium: 'warning', low: 'note', info: 'note' };
const SECURITY_SEVERITY = { high: '8.0', medium: '5.5', low: '3.0', info: '0.0' };

/** SARIF 2.1.0. Findings that are fine are left out; allowed ones are kept, marked as suppressed with their reason. */
export function cryptoSarif(result, { version = '0.0.0' } = {}) {
  const list = result.findings.filter((f) => f.verdict !== 'ok');
  const ids = [...new Set(list.map((f) => f.rule))];
  const rules = ids.map((id) => {
    const r = ruleById(id);
    return {
      id,
      name: r.name.replace(/[^A-Za-z0-9]+/g, ' ').trim().replace(/ (\w)/g, (_, x) => x.toUpperCase()).replace(/^\w/, (x) => x.toUpperCase()),
      shortDescription: { text: r.name },
      fullDescription: { text: r.why },
      help: { text: r.fix },
      helpUri: `https://thunderlang.dev/docs/security#${id.toLowerCase()}`,
      defaultConfiguration: { level: SARIF_LEVEL[r.severity] },
      properties: { tags: ['security', 'cryptography'], 'security-severity': SECURITY_SEVERITY[r.severity], verdict: r.verdict },
    };
  });
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'ThunderLang', semanticVersion: version, version, informationUri: 'https://thunderlang.dev/docs/security', rules } },
      results: list.map((f) => ({
        ruleId: f.rule,
        ruleIndex: ids.indexOf(f.rule),
        level: SARIF_LEVEL[f.severity],
        message: { text: `${f.title}${f.algorithm && f.algorithm !== f.title ? ` (${f.algorithm})` : ''}: ${f.why}${f.note ? ` ${f.note}` : ''}` },
        locations: [{ physicalLocation: { artifactLocation: { uri: f.file }, region: { startLine: f.line } } }],
        properties: { verdict: f.verdict, severity: f.severity, evidence: f.evidence, 'security-severity': SECURITY_SEVERITY[f.severity] },
        ...(f.allowed ? { suppressions: [{ kind: f.allowed.where === 'inline' ? 'inSource' : 'external', justification: `${f.allowed.reason}${f.allowed.until ? ` (until ${f.allowed.until})` : ''}` }] } : {}),
      })),
    }],
  };
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * A CycloneDX 1.6 CBOM: one component per kind of cryptography found (an algorithm, a protocol setting, a
 * certificate, or key material), with every place it was found as an occurrence. Never a key, a certificate body,
 * or a line of code. `timestamp` and `serial` can be given so the output is the same every time (tests, diffs).
 */
export function cryptoCbom(result, { version = '0.0.0', timestamp = new Date().toISOString(), serial, subject } = {}) {
  const byRef = new Map();
  for (const f of result.findings) {
    const rule = ruleById(f.rule);
    const asset = assetOf(f, rule);
    const ref = `crypto/${asset.cryptoProperties.assetType}/${slug(asset.name)}${f.rule === 'TL-CRYPTO-502' ? `-${f.file}-${f.line}` : ''}`;
    if (!byRef.has(ref)) {
      byRef.set(ref, {
        type: 'cryptographic-asset',
        'bom-ref': ref,
        name: asset.name,
        cryptoProperties: asset.cryptoProperties,
        evidence: { occurrences: [] },
        properties: [
          { name: 'thunder:rule', value: f.rule },
          { name: 'thunder:verdict', value: f.verdict },
          { name: 'thunder:severity', value: f.severity },
        ],
      });
    }
    const comp = byRef.get(ref);
    comp.evidence.occurrences.push({ location: f.file, line: f.line, additionalContext: `${f.rule}: ${f.evidence}${f.allowed ? `; allowed: ${f.allowed.reason}` : ''}` });
  }
  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.6',
    ...(serial ? { serialNumber: serial } : {}),
    version: 1,
    metadata: {
      timestamp,
      tools: { components: [{ type: 'application', name: 'ThunderLang', version, description: 'thunder security crypto: deterministic, offline cryptography inventory' }] },
      ...(subject ? { component: { type: 'application', 'bom-ref': 'subject', name: subject } } : {}),
      properties: [
        { name: 'thunder:policy', value: result.policy },
        { name: 'thunder:filesRead', value: String(result.filesRead) },
        ...result.limits.map((l) => ({ name: 'thunder:limit', value: l })),
      ],
    },
    components: [...byRef.values()],
  };
}

function assetOf(f, rule) {
  const cdx = rule.cdx ?? {};
  if (f.rule === 'TL-CRYPTO-502') {
    const c = f.certificate ?? {};
    return {
      name: c.subjectName ? `Certificate ${c.subjectName}` : `Certificate in ${f.file}`,
      cryptoProperties: {
        assetType: 'certificate',
        certificateProperties: {
          ...(c.subjectName ? { subjectName: c.subjectName } : {}),
          ...(c.issuerName ? { issuerName: c.issuerName } : {}),
          ...(c.notValidBefore ? { notValidBefore: c.notValidBefore } : {}),
          ...(c.notValidAfter ? { notValidAfter: c.notValidAfter } : {}),
          certificateFormat: 'X.509',
        },
      },
    };
  }
  if (f.rule === 'TL-CRYPTO-501' || f.rule === 'TL-CRYPTO-503' || cdx.material) {
    const type = f.rule === 'TL-CRYPTO-501' ? 'private-key' : f.rule === 'TL-CRYPTO-503' ? 'public-key' : cdx.material;
    return {
      name: f.rule === 'TL-CRYPTO-501' ? `${f.keyType ?? ''} private key`.trim() : f.rule === 'TL-CRYPTO-503' ? `SSH public key (${f.keyType})` : rule.name,
      cryptoProperties: { assetType: 'related-crypto-material', relatedCryptoMaterialProperties: { type } },
    };
  }
  if (cdx.protocol) {
    return { name: rule.name, cryptoProperties: { assetType: 'protocol', protocolProperties: { type: cdx.protocol } } };
  }
  const props = {
    primitive: cdx.primitive ?? rule.primitive ?? 'unknown',
    ...(f.keyBits || cdx.parameterSet ? { parameterSetIdentifier: String(f.keyBits ?? cdx.parameterSet) } : {}),
    ...(cdx.mode ? { mode: cdx.mode } : {}),
    ...(cdx.padding ? { padding: cdx.padding } : {}),
    executionEnvironment: 'unknown',
    implementationPlatform: 'unknown',
    cryptoFunctions: cdx.functions ?? ['unknown'],
    ...(Number.isInteger(rule.quantum) ? { nistQuantumSecurityLevel: rule.quantum } : {}),
  };
  return { name: f.algorithm ?? cdx.name ?? rule.name, cryptoProperties: { assetType: 'algorithm', algorithmProperties: props } };
}

/** `thunder security explain <rule>` (and the list with no rule). */
export function explainRule(id) {
  const r = ruleById(id);
  if (!r) return null;
  return [
    `${r.id}  ${r.name}`,
    `What it means: ${VERDICTS[r.verdict].title}, ${r.severity} by default.`,
    '',
    `Why: ${r.why}`,
    `What to do: ${r.fix}`,
    '',
    `If this use is fine (for example a checksum, or a test key that protects nothing), allow it with a reason:`,
    `  on the line or the line above:  thunder-allow ${r.id}: <why it is fine> (until 2027-06-30)`,
    `  or in .thunder-security.json:   { "allow": [{ "rule": "${r.id}", "path": "src/cache/**", "reason": "...", "until": "2027-06-30" }] }`,
    '',
    `More: https://thunderlang.dev/docs/security#${r.id.toLowerCase()}`,
  ].join('\n');
}

export function listRules() {
  const all = [...RULES, ruleById('TL-CRYPTO-206'), ...Object.values(ASSET_RULES)].sort((a, b) => (a.id < b.id ? -1 : 1));
  return all.map((r) => `  ${r.id}  ${r.name.padEnd(58)} ${r.severity}`).join('\n');
}
