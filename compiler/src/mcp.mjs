// ThunderLang MCP server , makes ThunderLang a first-class tool for AI coding agents (Claude
// Code, Cursor, ...). It speaks the Model Context Protocol over stdio (newline-delimited
// JSON-RPC 2.0) and exposes the deterministic capabilities an agent needs to author intent,
// check its own output, and , the keystone , verify a proposed code change against the intent
// before it ships. No AI runs here; every tool is the pure, deterministic compiler.
//
// Start it with `thunder mcp`. Point an MCP client at that command.

import { behaviourCheck } from './behaviour.mjs';
import { execSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join } from 'node:path';
import { CLAIMS_FILE, readClaims, testClaims } from './claims.mjs';
import { reviewClaims, ruleAt } from './review-claims.mjs';
import { evidenceWord } from './evidence-words.mjs';
import { parseIntent } from './parse.mjs';
import { semanticDiagnostics, buildProof, COMPILER_VERSION } from './emit.mjs';
import { sha256 } from './hash.mjs';
import { verifyDiff } from './verify-diff.mjs';
import { liftSource, SUPPORTED_LANGUAGES } from './lift.mjs';
import { runTests } from './testing.mjs';
import { resolveObligations, foldObligations } from './obligations.mjs';
import { buildReviewAtlas, renderReviewBrief, reviewAtlasExitCode } from './review-atlas.mjs';
import { evaluateDecision } from './runtime.mjs';
import { buildTrace, traceImpact, traceImpactOf, renderImpact } from './trace.mjs';
import { coreChanges, affectedBy, withCoreBehaviour } from './core-changes.mjs';
import { coreFilesIn } from './core-changes-fs.mjs';
import { thunderWrite } from './write-steps.mjs';
import { readRepoDir, gitChanges, coreBehaviourOf } from './trace-fs.mjs';
import { buildIntentGraph } from './intent-graph.mjs';
import { buildConformance } from './conformance.mjs';
import { checkDrift } from './drift.mjs';
import { draftIntent } from './draft.mjs';
import { ALL_DIAGNOSTICS } from './intent-schema.mjs';
import { readCode, searchReading, READ_LANGUAGES } from './read.mjs';
import { readRepo, searchRepo } from './read-repo.mjs';
import { promoteDecision } from './promote.mjs';
import { collectReadableFiles } from './read-repo-fs.mjs';
import { resolve } from 'node:path';
import { translateDecisions, TRANSLATE_LANGUAGES } from './translate.mjs';
import { previewHumanContract } from './human-contract.mjs';

const PROTOCOL_VERSION = '2024-11-05';
// Versions this server can speak; it answers with the client's requested version when listed.
const SUPPORTED_PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const str = { type: 'string' };

// Freshness tuple , the (intent, implementation, dependencies, compiler, environment) binding
// `thunder verify` recomputes later to mark a proof STALE. Mirrors freshnessFor in cli.mjs;
// implementation/dependencies are read from the server's working directory when available.
const LOCKFILES = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'poetry.lock', 'Pipfile.lock', 'Cargo.lock', 'go.sum', 'Gemfile.lock', 'composer.lock'];
function proofFreshness(proof, environment) {
  let head = null;
  try { head = execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }).trim() || null; } catch { head = null; }
  let lock = null, dir = process.cwd();
  for (let i = 0; i < 6 && !lock; i++) {
    for (const lf of LOCKFILES) { const p = join(dir, lf); if (existsSync(p)) { lock = p; break; } }
    const parent = dirname(dir); if (parent === dir) break; dir = parent;
  }
  return {
    intentHash: proof.sourceHash,
    compilerVersion: proof.compilerVersion,
    implementation: head,
    dependencies: lock ? { file: basename(lock), hash: sha256(readFileSync(lock, 'utf8')) } : null,
    environment: environment || null,
    generatedAt: proof.generatedAt,
  };
}

/** intent_claims: check claims given as text, and a proposed change against the claims a person approved. */
function checkClaimsFor(files, reviewed, withZ3) {
  const list = (x, what) => { if (!Array.isArray(x) || x.length > 100 || x.some((f) => typeof f?.path !== 'string' || typeof f?.source !== 'string') || x.reduce((n, f) => n + f.source.length, 0) > 1000000) throw new Error(`"${what}" is a list of up to 100 files ({ path, source }), 1 MB in all.`); return x; };
  list(files, 'files'); if (reviewed) list(reviewed, 'reviewed');
  const about = reviewed ?? files, sets = about.filter((f) => CLAIMS_FILE.test(f.path));
  if (!sets.length) throw new Error(`There is no claims file (name.claims.json) in "${reviewed ? 'reviewed' : 'files'}".`);
  const claims = [], findings = [];
  const change = reviewed ? reviewClaims(reviewed, files, new Set(files.map((f) => f.path)), (kind, severity, title, where, says, evidence) => ({ id: sha256([kind, title, where.file].join('|')).slice(7, 19), kind, severity, title, where, says, ...(evidence?.counterexample ? { counterexample: evidence.counterexample } : {}) })) : null;
  for (const s of sets) {
    const read = readClaims(s.source); if (!read.ok) { claims.push({ file: s.path, id: null, evidenceWord: 'Unverified', reason: read.problems[0] }); continue; }
    const path = ruleAt(s.path, read.claims), source = files.find((f) => f.path === path)?.source, set = { ...read.claims, rule: { ...read.claims.rule, file: path } };
    const r = source == null ? { claims: set.claims.map((c) => ({ ...c, evidenceLevel: 'unverified', reason: `${path} is not in "files".` })) } : withZ3 ? provedHere(path, source, set) : testClaims([{ path, source }], set);
    for (const c of r.claims) { const e = c.example ?? c.examples?.[0] ?? null; claims.push({ file: s.path, id: c.id, says: c.says, words: c.words, hash: c.hash ?? null, enforce: c.enforce, evidenceWord: evidenceWord(c.evidenceLevel), reason: c.reason ?? null, ...(e ? { counterexample: { when: e.says, gives: e.gave ? `line ${e.line} gives it ${e.gave}` : e.stops != null ? 'Stops' : e.answer, values: e.values } } : {}) }); }
    if (r.notes?.length) findings.push({ kind: 'rests-on', severity: 'note', file: path, says: r.notes });
  }
  findings.push(...(change?.items ?? []));
  const broken = claims.filter((c) => c.evidenceWord === 'Violated'), open = claims.filter((c) => c.evidenceWord === 'Unverified'), edited = findings.filter((f) => f.kind === 'claim-changed');
  const verdict = broken.length || edited.length ? 'BLOCK' : open.length ? 'INCOMPLETE' : 'PASS';
  return {
    schema: 'thunder-claims-check-v1', verdict, checkedAgainst: reviewed ? 'the reviewed claims' : 'the claims given', claims, findings,
    next: edited.length ? 'Put the reviewed claims back. Only a person can change what a rule must do.' : broken.length ? `Change the rule so that ${broken[0].words} (it breaks when ${broken[0].counterexample?.when ?? 'shown above'}). Keep the claims as they are, and call this again.` : open.length ? `Not settled: ${open[0].reason}` : withZ3 ? 'Proven for every input listed, as Thunder reads the rule. Run the project\'s own tests too.' : 'Tested on the edges of the rule, not proven. Run the project\'s own tests too.',
    limits: 'This is about the rule as Thunder reads it. It does not run your application.',
  };
}
/** The same claims with Z3: thunder prove, in a process of its own (this server answers one message at a time). */
function provedHere(path, source, set) {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-claims-'));
  try {
    const name = basename(path); writeFileSync(join(dir, name), source);
    const { claims, rule, ...rest } = set; writeFileSync(join(dir, 'rule.claims.json'), JSON.stringify({ ...rest, rule: { ...rule, file: name, version: rule.version ?? undefined }, claims }));
    const r = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'cli.mjs'), 'prove', join(dir, 'rule.claims.json'), '--solver', 'z3', '--json'], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    try { return JSON.parse(r.stdout); } catch { return { claims: claims.map((c) => ({ ...c, evidenceLevel: 'unverified', reason: `Z3 could not be asked: ${(r.stderr || 'no answer').trim().split('\n')[0]}` })) }; }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// Each tool is a pure function of its arguments. `run` returns a JSON-able value or a string.
const TOOLS = [
  {
    name: 'intent_atlas',
    description: 'Review multiple ThunderLang contracts before an AI change. Runs declared cases, ranks failed and unresolved claims, and returns source hashes plus a bounded agent brief. Optional OpenThunder intent prove JSON snapshots are compared by source hash and compiler; imported status never promotes a claim. Does not test application code.',
    inputSchema: {
      type: 'object', required: ['files'], properties: {
        files: { type: 'array', maxItems: 100, items: { type: 'object', required: ['path', 'source'], properties: { path: str, source: str } } },
        evidence: { type: 'object', description: 'Optional OpenThunder intent prove --json report' },
        strict: { type: 'boolean', description: 'Require cases in every file and no unresolved evidence' },
      },
    },
    run: ({ files, evidence, strict = false }) => {
      if (!Array.isArray(files) || files.length > 100 || files.reduce((n, f) => n + (typeof f?.source === 'string' ? f.source.length : 0), 0) > 1000000) throw new Error('Provide up to 100 files and 1 MB of source.');
      const atlas = buildReviewAtlas(files, { evidence });
      const exitCode = reviewAtlasExitCode(atlas, { strict });
      return { ok: exitCode === 0, exitCode, atlas, brief: renderReviewBrief(atlas) };
    },
  },
  {
    name: 'intent_check',
    description: 'Run ThunderLang semantic diagnostics on .intent source. Returns the diagnostics (codes, severity, messages) , the deterministic checks that catch missing verification, secrets on the bus, contradictions, and more.',
    inputSchema: { type: 'object', required: ['source'], properties: { source: { ...str, description: 'the .intent source' } } },
    run: ({ source }) => {
      const diagnostics = semanticDiagnostics(parseIntent(String(source)));
      return { ok: !diagnostics.some((d) => d.level === 'error'), count: diagnostics.length, diagnostics };
    },
  },
  {
    name: 'intent_verify_diff',
    description: 'THE AI-LOOP GATE. Check, deterministically, which of an intent\'s guarantees and never-rules a code change upholds or breaks, by matching patterns in the code (a check, not a proof; tests and people still own correctness). Returns verdict PASS or BLOCK. Blocks on regressions (a claim that held on `before` and broke on `after`) and guardrail hits (an added line pushing a protected secret into a log/response). Call this on your own proposed change before shipping it.',
    inputSchema: {
      type: 'object', required: ['intent', 'after'],
      properties: {
        intent: { ...str, description: 'the .intent source (the contract)' },
        after: { ...str, description: 'the proposed/changed code' },
        before: { ...str, description: 'the code before the change (optional; enables regression detection)' },
        language: { ...str, description: `source language (default typescript). One of: ${SUPPORTED_LANGUAGES.join(', ')}` },
      },
    },
    run: ({ intent, after, before = null, language = 'typescript' }) => verifyDiff(String(intent), { before: before == null ? null : String(before), after: String(after), language }),
  },
  {
    name: 'intent_prove',
    description: 'Emit the durable intent-proof-v1 artifact for .intent source: per-claim verdicts (verified / failed / planned / needs_verification, each bound to the named test that checks it, with its evidence word: Tested, Partially checked, Unverified, or Violated) plus the freshness tuple (intent hash, compiler version, commit, dependency lockfile) that lets `thunder verify` mark the proof STALE later. Mirrors `thunder prove`; an unverified claim never reads as passed. Call it after the gate passes to record what was checked, and how.',
    inputSchema: {
      type: 'object', required: ['source'],
      properties: {
        source: { ...str, description: 'the .intent source' },
        sourceFile: { ...str, description: 'file name to record in the proof (default intent.thunder)' },
        environment: { ...str, description: 'environment name to bind into the freshness tuple (optional)' },
      },
    },
    run: ({ source, sourceFile = 'intent.thunder', environment }) => {
      const text = String(source);
      const ast = parseIntent(text);
      const diagnostics = semanticDiagnostics(ast);
      const resolved = resolveObligations(ast);
      const proof = buildProof(ast, {
        sourceFile: String(sourceFile),
        sourceHash: sha256(text),
        targetsRequested: ast.targets || [],
        targetsGenerated: [],
        diagnostics,
        generatedAt: new Date().toISOString(),
      });
      // Fold per-claim verdicts into the proof so it records real status, not just planned/needs_verification.
      foldObligations(proof, resolved);
      proof.freshness = proofFreshness(proof, environment);
      const ok = proof.verification.semanticPassed && resolved.tests.ok !== false && resolved.failed === 0;
      return { ok, proofId: `proof-${proof.sourceHash.replace('sha256:', '').slice(0, 6)}`, ...proof, tests: resolved.tests };
    },
  },
  {
    name: 'intent_claims',
    description: 'DOES A RULE KEEP WHAT THE TEAM SAYS MUST ALWAYS BE TRUE OF IT? Give the rule\'s file and its claims file (thunder-claims-v1 JSON: "when … then …" or "never …") as text. Checks every claim on the edges of the rule (Tested), or a real input that breaks it (Violated, the rule was run on it), or Unverified with the reason; also every function in the file that calls the rule, against what it is given. Give `reviewed` (the files a person approved, before your change) when you propose a change: the reviewed claims decide, and a change that edits, drops, or works around one is BLOCKED even if your new claims pass. If a claim is Violated, change the rule, never the claim, then call this again with the same `reviewed`. After 3 tries without progress, ask a person. Returns { verdict: PASS | BLOCK | INCOMPLETE, claims, findings, next }.',
    inputSchema: {
      type: 'object', required: ['files'],
      properties: {
        files: { type: 'array', maxItems: 100, items: { type: 'object', required: ['path', 'source'], properties: { path: str, source: str } }, description: 'the rule\'s file and its .claims.json, as you propose them' },
        reviewed: { type: 'array', maxItems: 100, items: { type: 'object', required: ['path', 'source'], properties: { path: str, source: str } }, description: 'the same files as a person last approved them' },
        solver: { type: 'string', enum: ['z3'], description: 'check every input, with the Z3 installed on this computer (Proven)' },
      },
    },
    run: ({ files, reviewed = null, solver }, { allowRun = false } = {}) => checkClaimsFor(files, reviewed, allowRun && solver === 'z3'),
  },
  {
    name: 'intent_conform',
    description: 'Grade cross-target conformance (thunder-conformance-v1): the deterministic engine defines the canonical result every in-file test case must produce, and each target\'s outputs (passed via `results`) are graded against it. Same tests, every implementation , a diverging target case is a CONFORMANCE FAILURE. Mirrors `thunder conform`. Without `results`, targets honestly stay "declared", never "pass".',
    inputSchema: {
      type: 'object', required: ['source'],
      properties: {
        source: { ...str, description: 'the .intent source (with test blocks)' },
        targets: { type: 'array', items: str, description: 'target languages to grade (default: the targets the intent declares)' },
        results: { type: 'object', description: 'per-target actual outputs to grade: {target: {"Test / case": result}}' },
      },
    },
    run: ({ source, targets = [], results = null }) => {
      const rep = buildConformance(parseIntent(String(source)), { targets: Array.isArray(targets) ? targets.map(String) : [], results });
      return { ok: rep.semanticFailures === 0 && rep.failures.length === 0, ...rep };
    },
  },
  {
    name: 'intent_drift',
    description: 'Check whether real code, as it exists TODAY, still satisfies its intent , the standing-guard complement to intent_verify_diff (no diff needed). Re-lifts the code and reports drift findings: guarantees with no matching evidence, never-rules with no guard, declared inputs missing from the signature, and new behavior the intent never declared. Mirrors `thunder drift`.',
    inputSchema: {
      type: 'object', required: ['intent', 'code'],
      properties: {
        intent: { ...str, description: 'the approved .intent source (the contract)' },
        code: { ...str, description: 'the implementation source as it exists now' },
        language: { ...str, description: `source language (default typescript). One of: ${SUPPORTED_LANGUAGES.join(', ')}` },
      },
    },
    run: ({ intent, code, language = 'typescript' }) => checkDrift(String(intent), String(code), { language }),
  },
  {
    name: 'intent_draft',
    description: 'Turn a STRUCTURED brief into a rigorous, canonically-formatted ThunderLang draft plus a review checklist of what a human must still fill in (unverified guarantees, unguarded secrets, missing goal). Use this after distilling a user request into structured fields; the draft is a proposal for human approval, never verified.',
    inputSchema: {
      type: 'object', required: ['brief'],
      properties: { brief: { type: 'object', description: 'fields: mission, goal, actor, problem, guarantees[], neverRules[], inputs[{name,type}], outputs[], decisions[]' } },
    },
    run: ({ brief }) => draftIntent(brief || {}),
  },
  {
    name: 'intent_lift',
    description: 'Lift source code into an inferred, humble ThunderLang draft (never claims verified). Covers the top languages. Use it to bootstrap intent from code you already have.',
    inputSchema: {
      type: 'object', required: ['source'],
      properties: { source: { ...str, description: 'the source code' }, language: { ...str, description: `source language (default typescript). One of: ${SUPPORTED_LANGUAGES.join(', ')}` } },
    },
    run: ({ source, language = 'typescript' }) => {
      const r = liftSource(String(source), { language });
      return r.ok ? { ok: true, intent: r.intentText, summary: r.summary, diagnostics: r.diagnostics } : { ok: false, error: r.error };
    },
  },
  {
    name: 'intent_run',
    description: 'Evaluate a decision in .intent source against concrete inputs (FIRST-hit, with a per-rule trace). Deterministic , the intent itself decides.',
    inputSchema: {
      type: 'object', required: ['source', 'inputs'],
      properties: { source: str, inputs: { type: 'object', description: 'the input values' }, decision: { ...str, description: 'decision name (default: the first declared)' } },
    },
    run: ({ source, inputs = {}, decision }) => {
      const ast = parseIntent(String(source));
      const d = decision ? (ast.decisions || []).find((x) => x.name === decision) : (ast.decisions || [])[0];
      if (!d) return { error: decision ? `no decision "${decision}"` : 'no decision declared' };
      return evaluateDecision(d, inputs, { ast });
    },
  },
  {
    name: 'intent_test',
    description: 'Run the in-file test blocks (case/scenario) in .intent source through the deterministic runtime. A passing case is Tested evidence for its own inputs, not a proof of every input.',
    inputSchema: { type: 'object', required: ['source'], properties: { source: str } },
    run: ({ source }) => runTests(parseIntent(String(source))),
  },
  {
    name: 'intent_graph',
    description: 'Build the canonical Intent Graph (intent-graph-v1) from .intent source , the typed nodes + relationships other tools reason over.',
    inputSchema: { type: 'object', required: ['source'], properties: { source: str } },
    run: ({ source }) => buildIntentGraph(parseIntent(String(source))),
  },
  {
    name: 'intent_explain',
    description: 'Explain a diagnostic code (area, severity, what it blocks). Accepts any code the compiler emits.',
    inputSchema: { type: 'object', required: ['code'], properties: { code: { ...str, description: 'e.g. IL-SEC-001' } } },
    run: ({ code }) => ALL_DIAGNOSTICS.find((r) => r.ruleId.toLowerCase() === String(code).toLowerCase()) || { code, found: false },
  },
  {
    name: 'intent_read',
    description: `READ CODE YOU DON'T KNOW. Given source code (${READ_LANGUAGES.join(', ')}), returns each function and the decision rules it makes, as ThunderLang and plain English, plus errors raised and tests found. Inferred from code by pattern (no AI); anything it could not read is listed, never guessed. Optional search text and kind filters. Pass \`in\` to also rewrite each decision in a language the reader knows.`,
    inputSchema: {
      type: 'object', required: ['source'],
      properties: {
        source: { ...str, description: 'the source code' },
        language: { ...str, description: `source language; detected when omitted. One of: ${READ_LANGUAGES.join(', ')}` },
        query: { ...str, description: 'free-text search over names, inputs, conditions, and answers' },
        kinds: { type: 'array', items: { type: 'string', enum: ['decision', 'function', 'error', 'test'] }, description: 'only these kinds' },
        in: { ...str, description: `rewrite decisions in this language: ${TRANSLATE_LANGUAGES.map((l) => l.key).join(', ')}` },
      },
    },
    run: ({ source, language, query = '', kinds = [], in: inLang }) => {
      const reading = readCode(String(source), { language });
      const items = searchReading(reading, { query, kinds }).map((it) => (inLang && it.thunder
        ? { ...it, rewritten: { language: inLang, code: translateDecisions(parseIntent(it.thunder), inLang) } }
        : it));
      return { ...reading, items };
    },
  },
  {
    name: 'intent_read_repo',
    description: `READ A WHOLE REPOSITORY (local only). Reads every ${READ_LANGUAGES.join(', ')} file under a folder (skipping dependency and build folders) into one index: HTTP routes, decisions, checks that fail or respond early, errors, and tests, each with file and line. Filter by text, kind (route, decision, guard, function, error, test), language, folder prefix, an answer the code gives or fails with (e.g. "Decline", "401", "NotFoundError"), or an input a rule uses. Answers "what does this app do?" and "where does it decide X?" without guessing.`,
    inputSchema: {
      type: 'object', required: ['path'],
      properties: {
        path: { ...str, description: 'folder to read (absolute, or relative to the server working directory)' },
        query: str,
        kinds: { type: 'array', items: { type: 'string', enum: ['route', 'decision', 'guard', 'function', 'error', 'test'] } },
        languages: { type: 'array', items: { type: 'string', enum: READ_LANGUAGES } },
        folder: { ...str, description: 'only files under this relative path prefix' },
        answer: { ...str, description: 'only items that answer, fail, or respond with this value' },
        input: { ...str, description: 'only decisions that use this input' },
        limit: { type: 'number', description: 'max items to return (default 50)' },
      },
    },
    run: ({ path, query = '', kinds = [], languages = [], folder = '', answer = '', input = '', limit = 50 }) => {
      const index = readRepo(collectReadableFiles(resolve(String(path))));
      const items = searchRepo(index, { query, kinds, languages, path: folder, answer, input });
      const { files, ...rest } = index;
      return { ...rest, files: files.length, matched: items.length, items: items.slice(0, Math.max(1, Math.min(500, Number(limit) || 50))) };
    },
  },
  {
    name: 'intent_trace',
    description: 'ASK THUNDER TRACE BEFORE CHANGING CODE THAT OTHER REPOSITORIES USE (local only). Give the repository folders. With "thing" (a route like "POST /api/orders", an event name, "table:orders", "setting:ORDERS_URL", "package:@acme/client", or "repo:file[:line]") or "diff": true (the branch and uncommitted changes), it answers what the change can affect in the OTHER repositories: callers of a changed or removed route (for a Thunder Core endpoint, also when a rule it uses changed, with what changes in its answers: diff runs both versions on the Thunder engine), listeners of a published event, code that uses a changed, dropped, or removed table, other readers of a setting, dependents of a published package, ranked high/medium/low, one hop out, every item cited repo@sha:file:line. With neither, it gives the links between the repositories (HTTP, events, tables, packages) and what they share (settings, tables, package versions that differ). Read from code; nothing is run, apart from changed Thunder Core programs with diff (on the Thunder engine: no files, network, or saved data); a call whose address is worked out when it runs is listed as not linked, never guessed.',
    inputSchema: {
      type: 'object', required: ['paths'],
      properties: {
        paths: { type: 'array', minItems: 1, maxItems: 50, items: { ...str, description: 'a repository folder' } },
        thing: { ...str, description: 'what changes: "POST /api/orders", "order.placed", "table:orders", "setting:ORDERS_URL", "package:@acme/client", or "repo:src/file.ts:12"' },
        diff: { type: 'boolean', description: 'use the current changes (since the branch left main, plus uncommitted)' },
        base: { ...str, description: 'with diff: the commit or branch to compare against' },
      },
    },
    run: ({ paths, thing, diff = false, base }) => {
      if (!Array.isArray(paths) || !paths.length || paths.length > 50) throw new Error('Give 1 to 50 repository folders in "paths".');
      const repos = paths.map((p) => readRepoDir(resolve(String(p))));
      const trace = buildTrace(repos);
      if (!thing && !diff) return { trace };
      if (thing) { const r = traceImpactOf(trace, String(thing)); return { ...r, text: renderImpact(r) }; }
      // With diff, a changed Thunder Core program is also run before and after, to say what changes in its answers.
      const changes = [], behaviour = new Map(), notCompared = [];
      for (const repo of repos) {
        const g = gitChanges(repo, base);
        if (!g.base) { notCompared.push({ repo: repo.name, why: g.why }); continue; }
        changes.push(...g.changes);
        const cc = coreBehaviourOf(repo, g);
        if (cc) behaviour.set(repo.name, cc);
      }
      // No answer is not "no impact": with nothing to compare, the tool fails; with some, it names the rest.
      if (notCompared.length === repos.length) throw new Error(`Nothing could be compared: ${notCompared.map((x) => x.why).join('; ')}.`);
      const r = withCoreBehaviour(traceImpact(trace, changes), behaviour);
      if (!notCompared.length) return { ...r, text: renderImpact(r) };
      return { ...r, notCompared, text: `${renderImpact(r)}\n\nNot compared: ${notCompared.map((x) => x.why).join('; ')}.` };
    },
  },
  {
    name: 'intent_core_changes',
    description: 'WHAT A CHANGE TO A THUNDER CORE PROGRAM DOES, RULE BY RULE (runs the program). Give both versions of the .thunder files ({ path, source }; include the project\'s tests). Each rule is paired with its other version by a stable name from what it is ("function:decide refund", "keep:review limit", "endpoint:POST /orders", "never:Product: Never allow a negative stock", "test:…"), never by line. A function whose steps changed, or that uses something that changed, is run before and after on the same inputs (made from the numbers and text in both versions, each number with one step either side) and the answers that differ are grouped, with the input that decides them as the range tried: "now a review Refund instead of an approved Refund when amount is from $50.00 to $99.99". Tests that reach a change are run before and after. Each change lists what to look at again (affects). Tested evidence on the inputs tried, not a proof; functions that read saved data or call another service are not run, and say so.',
    inputSchema: {
      type: 'object', required: ['before', 'after'],
      properties: {
        before: { type: 'array', maxItems: 500, items: { type: 'object', required: ['path', 'source'], properties: { path: str, source: str } } },
        after: { type: 'array', maxItems: 500, items: { type: 'object', required: ['path', 'source'], properties: { path: str, source: str } } },
      },
    },
    run: ({ before, after }) => coreChanges(before ?? [], after ?? []),
  },
  {
    name: 'intent_affected',
    description: 'WHAT TO LOOK AT AGAIN WHEN A THUNDER CORE RULE CHANGES (read only, nothing is run). Give a Thunder project folder or file (path) or the files themselves, and what changes: a rule\'s name or id ("decide refund", "review limit", "POST /orders", "keep:review limit"), or a list. Answers the functions and endpoints that use it (all the way up, each with the rules in between), the tests and the Expect examples that reach it, and the Never rules and stored lists they rely on, each cited file:line.',
    inputSchema: {
      type: 'object', required: ['change'],
      properties: {
        path: { ...str, description: 'a Thunder project folder or .thunder file' },
        files: { type: 'array', maxItems: 500, items: { type: 'object', required: ['path', 'source'], properties: { path: str, source: str } } },
        change: { description: 'a rule name or id, or a list of them', anyOf: [str, { type: 'array', items: str }] },
      },
    },
    run: ({ path, files, change }) => {
      if (!path && !files) throw new Error('Give a Thunder project folder or file in "path", or the files in "files".');
      return affectedBy(files ?? coreFilesIn(resolve(String(path))), change);
    },
  },
  {
    name: 'intent_write',
    description: 'CHANGE CODE THROUGH THUNDER, WITH PROOF (TypeScript, JavaScript, Python, Go). Give the files ({ path, source }) and one or more Thunder edits; get back a minimal patch, the new file contents, and a proof: the edited function now reads exactly as the edit says, and every other function means the same. Edits: setValue (to, or toValue in Thunder words), setCondition (when: "amount is at least 100 and not member"), addStep / removeStep / moveStep (step: code, "Give …", "Set … to …", "Stop with \"…\"", or { if, then, else }), addStop (when, message), removeStop, addInput (name, default), removeInput, setGivesBack (value), rename. Each edit names its function (member: "name" or { file, name, line }) and its step by the line thunder read shows ("line:12"); lines are the original file\'s lines for every edit in the list. Status is written, refused (with why), or needs-ai (with an instruction for a coding agent). Nothing is written to disk: apply the returned files, then run the project\'s tests. behaviour: true (Python only) also RUNS each edited function before and after on inputs made from its code and lists the inputs whose answer changed: tested evidence on those inputs, not a proof.',
    inputSchema: {
      type: 'object', required: ['files', 'edits'],
      properties: {
        files: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', required: ['path', 'source'], properties: { path: str, source: str } } },
        edits: { description: 'one Thunder edit object, or a list applied in order', anyOf: [{ type: 'object' }, { type: 'array', items: { type: 'object' } }] },
        behaviour: { type: 'boolean', description: 'Python only: run each edited function before and after on inputs made from its code (this runs the code) and report changed answers' },
      },
    },
    run: ({ files, edits, behaviour }, { allowRun = false } = {}) => {
      if (behaviour && !allowRun) throw new Error('behaviour runs the code it is given, so it works only in the local MCP server (thunder mcp). Leave behaviour out here.');
      if (!Array.isArray(files) || !files.length) throw new Error('Give the files as [{ path, source }].');
      const given = files.map((f) => ({ path: String(f.path), source: String(f.source) }));
      const r = thunderWrite(given, edits);
      if (behaviour && r.status === 'written') {
        const originals = new Map(given.map((f) => [f.path, f.source]));
        r.proof.behaviour = (r.proof.edited.checks ?? []).filter((c) => r.files[c.file] != null).map((c) => behaviourCheck({ path: c.file, name: c.member, line: c.line ?? null, before: originals.get(c.file) ?? '', after: r.files[c.file] }));
      }
      return { status: r.status, says: r.says, reason: r.reason ?? null, patch: r.patch ?? null, files: r.files ?? null, before: r.before ?? null, after: r.after ?? null, proof: r.proof ?? null, ...(r.prompt ? { prompt: r.prompt } : {}) };
    },
  },
  {
    name: 'intent_promote',
    description: 'Turn a decision recovered from code into a readable ThunderLang contract with starter examples chosen at every rule and threshold. The examples record what the code does TODAY (computed from the recovered rule), so a person must confirm each answer; after that, intent_verify_diff can hold every change to it. Give the source code and the decision (function) name.',
    inputSchema: {
      type: 'object', required: ['source', 'name'],
      properties: { source: { ...str, description: 'the source code' }, name: { ...str, description: 'the function whose decision to promote' }, language: { ...str, description: `one of: ${READ_LANGUAGES.join(', ')} (detected when omitted)` } },
    },
    run: ({ source, name, language }) => {
      const item = readCode(String(source), { language }).items.find((i) => i.name === name);
      if (!item) return { ok: false, reason: `No function named ${name} was found.` };
      const p = promoteDecision(item);
      return p.ok ? { ...p, examplesPass: previewHumanContract(p.source).tests } : p;
    },
  },
  {
    name: 'intent_translate',
    description: `Generate readable, typed code for every decision in ThunderLang source, in ${TRANSLATE_LANGUAGES.map((l) => l.label).join(', ')}. Deterministic, no AI; the first matching rule wins in every language. Accepts canonical .thunder source or the readable contract notation.`,
    inputSchema: {
      type: 'object', required: ['source', 'language'],
      properties: { source: str, language: { type: 'string', enum: TRANSLATE_LANGUAGES.map((l) => l.key) } },
    },
    run: ({ source, language }) => {
      const text = String(source);
      const canonical = /^\s*contract\s/m.test(text.split('\n').find((l) => l.trim() && !l.trim().startsWith('#')) || '')
        ? previewHumanContract(text).canonicalSource : text;
      return translateDecisions(parseIntent(canonical), language);
    },
  },
  {
    name: 'intent_human',
    description: 'Check a contract written in the readable notation (contract / purpose / decision Name(inputs) / when ... -> Outcome / examples). Runs every example and returns pass/fail per case plus the canonical .thunder source. Use it to write or review business rules with a person.',
    inputSchema: { type: 'object', required: ['source'], properties: { source: str } },
    run: ({ source }) => previewHumanContract(String(source)),
  },
];

// Tools that are pure functions of their arguments (no filesystem, git, or process state), so they
// are safe to serve to remote clients such as ChatGPT. intent_prove reads the local repository.
export const REMOTE_SAFE_TOOLS = ['intent_check', 'intent_verify_diff', 'intent_claims', 'intent_conform', 'intent_drift', 'intent_draft', 'intent_lift', 'intent_run', 'intent_test', 'intent_graph', 'intent_explain', 'intent_read', 'intent_promote', 'intent_translate', 'intent_human', 'intent_write'];

export const MCP_TOOLS = TOOLS.map((t) => t.name);

// A tool as a handler that must not run code offers it: without the options that run the caller's code.
function withoutRunning(tool) {
  if (tool.name === 'intent_claims') { const { solver, ...properties } = tool.inputSchema.properties; return { ...tool, inputSchema: { ...tool.inputSchema, properties } }; }
  if (!tool.inputSchema?.properties?.behaviour) return tool;
  const { behaviour, ...properties } = tool.inputSchema.properties;
  return { ...tool, description: tool.description.replace(/ behaviour: true [^]*$/, ''), inputSchema: { ...tool.inputSchema, properties } };
}

/**
 * A transport-free MCP handler: give it one JSON-RPC message, get back the response object (or
 * null for notifications). Shared by the stdio server and the hosted HTTP endpoint. It never runs the
 * caller's code unless allowRun is set, which only the local stdio server does.
 */
export function createMcpHandler({ tools = MCP_TOOLS, allowRun = false } = {}) {
  const allowed = TOOLS.filter((t) => tools.includes(t.name)).map((t) => (allowRun ? t : withoutRunning(t)));
  const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
  const err = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
  return function handle(msg) {
    const { id, method, params } = msg || {};
    switch (method) {
      case 'initialize': {
        const asked = params?.protocolVersion;
        const protocolVersion = SUPPORTED_PROTOCOLS.includes(asked) ? asked : PROTOCOL_VERSION;
        return ok(id, { protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'thunderlang', version: COMPILER_VERSION } });
      }
      case 'notifications/initialized':
      case 'initialized':
      case 'notifications/cancelled':
        return null; // notifications , no response
      case 'ping':
        return ok(id, {});
      case 'tools/list':
        return ok(id, { tools: allowed.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })) });
      case 'tools/call': {
        const tool = allowed.find((t) => t.name === params?.name);
        if (!tool) return err(id, -32602, `Unknown tool: ${params?.name}`);
        try {
          const result = tool.run(params.arguments || {}, { allowRun });
          const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
          return ok(id, { content: [{ type: 'text', text }] });
        } catch (e) {
          return ok(id, { content: [{ type: 'text', text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true });
        }
      }
      default:
        return id != null ? err(id, -32601, `Method not found: ${method}`) : null;
    }
  };
}

/** Start the ThunderLang MCP server over the given streams (default: process stdio). */
export function startMcpServer({ readable = process.stdin, writable = process.stdout } = {}) {
  const respondTo = createMcpHandler({ allowRun: true });
  const handle = (msg) => { const reply = respondTo(msg); if (reply) writable.write(`${JSON.stringify(reply)}\n`); };

  let buffer = '';
  readable.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      handle(msg);
    }
  });
  if (typeof readable.resume === 'function') readable.resume();
  return { handle }; // exposed for in-process testing
}
