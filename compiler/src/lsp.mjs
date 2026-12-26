// A minimal Language Server for ThunderLang (LSP over stdio). Wraps the compiler's existing
// diagnostics + IntelliSense so ANY LSP-capable editor (VS Code, Neovim, Helix, ...) gets
// live ThunderLang intelligence: diagnostics on open/change, keyword/type completions, and
// hover docs for semantic types and note lenses. Deterministic; no AI. `thunder lsp` starts it.
//
// Go to definition, find references, and rename (src/symbols.mjs) work in Thunder Core programs and missions. For
// a Core program in a project (a folder with thunder.toml), every .thunder file of the project is read, with the
// editor's unsaved text in place of what is on disk, so a function's references include its tests. Core programs
// get the Core compiler's diagnostics, at their own lines; missions keep the mission checks.

import { parseIntent } from './parse.mjs';
import { semanticDiagnostics } from './emit.mjs';
import { getCompletions, getHover } from './intellisense.mjs';
import { COMPILER_VERSION } from './emit.mjs';
import { symbolIndex, symbolAt, renameAt, STORED } from './symbols.mjs';
import { fileKind } from './core/kind.mjs';
import { findProjectRoot, inProjectSource } from './core/project-root.mjs';
import { coreFilesIn } from './core-changes-fs.mjs';
import { PROJECT_FILE, parseToml } from './core/project-root.mjs';
import { atImport } from './core/libraries.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { relative, join, basename, sep } from 'node:path';

const pathOf = (uri) => { try { return fileURLToPath(uri); } catch { return null; } };
const isCoreText = (uri, text) => /\.thunder$/i.test(uri) && (fileKind(text).kind === 'program' || (pathOf(uri) != null && inProjectSource(pathOf(uri))));

/**
 * The files a request about `uri` needs: for a Core program in a project, every .thunder file of the project
 * (open documents in place of their saved text); otherwise the document alone. Paths are relative to `base`.
 */
function workspaceFor(uri, docs) {
  const text = docs.get(uri) ?? '';
  const file = pathOf(uri);
  const root = file && isCoreText(uri, text) ? findProjectRoot(file) : null;
  if (!root) {
    const path = file ? basename(file) : uri;
    return { files: [{ path, source: text }], path, uriOf: (p) => (p === path ? uri : null) };
  }
  const open = new Map([...docs].map(([u, t]) => [pathOf(u), t]).filter(([p]) => p));
  let files = [];
  try { files = coreFilesIn(root, root); } catch { files = []; }
  files = files.map((f) => ({ ...f, source: open.get(join(root, f.path)) ?? f.source }));
  const path = relative(root, file).split(sep).join('/');
  if (!files.some((f) => f.path === path)) files.push({ path, source: text });
  return { files, path, uriOf: (p) => pathToFileURL(join(root, p)).href };
}

// What a target cannot build (core/project.mjs), loaded the first time a project names its target: it brings in every
// target's writer, which the CommonJS build of this module must not load when it starts.
let targetRefusals = null, loadingTargets = null;
const whenTargetsLoad = (then) => { loadingTargets ??= import('./core/project.mjs').then((m) => { targetRefusals = m.targetRefusals; }, () => {}); loadingTargets.then(then); };

/** The target a project names under [build] in thunder.toml, or null: without one, the editor does not guess a target. */
function projectTarget(file) {
  const root = file ? findProjectRoot(file) : null; if (!root) return null;
  try { const t = parseToml(readFileSync(join(root, PROJECT_FILE), 'utf8')).build?.target; return typeof t === 'string' && t !== 'react' ? t : null; } catch { return null; }
}

const range = (o) => ({ start: { line: o.line - 1, character: o.col - 1 }, end: { line: o.line - 1, character: o.col - 1 + o.length } });

/** A whole line, without its indentation. */
const lineRange = (lines, n) => { const text = lines[n - 1] ?? ''; return { start: { line: n - 1, character: text.length - text.trimStart().length }, end: { line: n - 1, character: text.length } }; };
function toCoreDiagnostic(d, lines, uri = null) {
  const line = Math.max(0, (d.line ?? 1) - 1);
  const text = lines[line] ?? '';
  const start = d.span ? d.span.col - 1 : d.hole?.col ? d.hole.col - 1 : d.col ? d.col - 1 : Math.max(0, text.length - text.trimStart().length);
  // A diagnostic that knows exactly where its problem is written (span: columns from 1, end not included) marks just that.
  const end = d.span ? d.span.end - 1 : d.col && d.length ? start + d.length : Math.max(start + 1, text.length);
  return {
    range: { start: { line, character: start }, end: { line, character: end } },
    severity: d.severity === 'warning' ? 2 : 1,
    code: d.code,
    source: 'thunder',
    message: d.message + (d.hint ? `\n\n${d.hint}` : ''),
    ...(uri && d.related?.length ? { relatedInformation: d.related.map((r) => ({ location: { uri, range: lineRange(lines, r.line) }, message: r.message })) } : {}),
  };
}

// LSP CompletionItemKind numbers for the kinds IntelliSense returns.
const COMPLETION_KIND = { __proto__: null, keyword: 14, semantic_type: 7, field: 5, snippet: 15, value: 12, block: 14 };
// LSP DiagnosticSeverity: 1 error, 2 warning, 3 info, 4 hint.
const SEVERITY = { __proto__: null, error: 1, warning: 2, info: 3 };

// Diagnostics don't carry a source span, so anchor them best-effort: to the line containing
// the quoted subject in the message, else the mission line, else line 0.
function anchorLine(message, lines) {
  const q = String(message || '').match(/"([^"]+)"/);
  if (q) { const i = lines.findIndex((l) => l.includes(q[1])); if (i >= 0) return i; }
  const m = lines.findIndex((l) => /^mission\b/.test(l.trim()));
  return m >= 0 ? m : 0;
}

function toLspDiagnostic(d, lines) {
  const line = anchorLine(d.message, lines);
  const text = lines[line] || '';
  return {
    range: { start: { line, character: 0 }, end: { line, character: Math.max(1, text.length) } },
    severity: SEVERITY[d.level] || 3,
    code: d.code,
    source: 'thunderlang',
    message: d.message + (d.why ? `\n\n${d.why}` : ''),
  };
}

function toLspCompletion(item) {
  const insert = item.insertText || item.label;
  return {
    label: item.label,
    kind: COMPLETION_KIND[item.kind] || 1,
    detail: item.detail || undefined,
    insertText: insert,
    insertTextFormat: /\$\{|\$\d/.test(insert) ? 2 : 1, // 2 = snippet, 1 = plaintext
    sortText: item.sortText || undefined,
  };
}

function toLspHover(out) {
  const h = out && out.hover;
  if (!h) return null;
  const parts = [h.title ? `**${h.title}**` : null, h.description || null];
  if (Array.isArray(h.examples) && h.examples.length) parts.push('```\n' + h.examples.join('\n') + '\n```');
  return { contents: { kind: 'markdown', value: parts.filter(Boolean).join('\n\n') } };
}

/**
 * Start the language server. Reads LSP JSON-RPC (Content-Length framed) from `readable` and
 * writes responses to `writable`. Testable: pass in-memory streams. Returns nothing.
 */
export function startLspServer({ readable = process.stdin, writable = process.stdout } = {}) {
  const docs = new Map(); // uri -> text
  let buffer = Buffer.alloc(0);

  const send = (msg) => {
    const payload = Buffer.from(JSON.stringify(msg), 'utf8');
    writable.write(`Content-Length: ${payload.length}\r\n\r\n`);
    writable.write(payload);
  };
  const respond = (id, result) => send({ jsonrpc: '2.0', id, result });
  // A request Thunder answers with a reason instead of a result (a rename it refuses): the editor shows the message.
  const refuse = (id, message) => send({ jsonrpc: '2.0', id, error: { code: -32803, message } });
  const notify = (method, params) => send({ jsonrpc: '2.0', method, params });

  const publish = (uri) => {
    const lines = (docs.get(uri) || '').split('\n');
    if (isCoreText(uri, docs.get(uri) || '')) {
      let diags = [];
      try {
        const w = workspaceFor(uri, docs);
        const r = symbolIndex(w.files).results.find((x) => x.path === w.path);
        // A project that names its target also gets what that target cannot build (a library of another language), at the import.
        let target = r?.ok && r.info ? projectTarget(pathOf(uri)) : null;
        if (target && !targetRefusals) { whenTargetsLoad(() => { if (targetRefusals && docs.has(uri)) publish(uri); }); target = null; }
        const all = [...(r?.diagnostics ?? []), ...(target ? targetRefusals(r, target).map((d) => atImport(d, docs.get(uri), r.info, target)) : [])];
        diags = all.map((d) => toCoreDiagnostic(d, lines, uri));
      } catch { diags = []; }
      notify('textDocument/publishDiagnostics', { uri, diagnostics: diags });
      return;
    }
    let diags;
    try { diags = semanticDiagnostics(parseIntent(docs.get(uri) || '')); } catch { diags = []; }
    notify('textDocument/publishDiagnostics', { uri, diagnostics: diags.map((d) => toLspDiagnostic(d, lines)) });
  };

  const handle = (msg) => {
    switch (msg.method) {
      case 'initialize':
        respond(msg.id, {
          capabilities: {
            textDocumentSync: 1, // full document sync
            completionProvider: { triggerCharacters: [' '] },
            hoverProvider: true,
            definitionProvider: true,
            referencesProvider: true,
            renameProvider: { prepareProvider: true },
            codeActionProvider: { codeActionKinds: ['quickfix'] },
          },
          serverInfo: { name: 'thunderlang-lsp', version: COMPILER_VERSION },
        });
        break;
      case 'initialized':
        break;
      // Fixes Thunder can offer: lines a person reviews (a missing case, with a hole for what happens then).
      case 'textDocument/codeAction': {
        const uri = msg.params?.textDocument?.uri, text = docs.get(uri) || '', lines = text.split('\n'), at = msg.params?.range;
        let found = [];
        try { if (isCoreText(uri, text)) { const w = workspaceFor(uri, docs); found = symbolIndex(w.files).results.find((x) => x.path === w.path)?.diagnostics ?? []; } } catch { found = []; }
        respond(msg.id, found.filter((d) => d.fix && (!at || (d.line - 1 >= at.start.line && d.line - 1 <= at.end.line))).map((d) => {
          // A fix that replaces exactly what is written (xs.count(1) -> the count of 1 in xs).
          if (d.fix.replace) { const r = d.fix.replace; return { title: d.fix.title, kind: 'quickfix', isPreferred: true, diagnostics: [toCoreDiagnostic(d, lines, uri)], edit: { changes: { [uri]: [{ range: { start: { line: r.line - 1, character: r.col - 1 }, end: { line: r.line - 1, character: r.end - 1 } }, newText: r.text }] } } }; }
          const indent = /^\s*/.exec(lines[d.fix.like - 1] ?? '')[0], eol = { line: d.fix.after - 1, character: (lines[d.fix.after - 1] ?? '').length };
          return { title: d.fix.title, kind: 'quickfix', diagnostics: [toCoreDiagnostic(d, lines, uri)], edit: { changes: { [uri]: [{ range: { start: eol, end: eol }, newText: d.fix.lines.map((l) => `\n${indent}${l}`).join('') }] } } };
        }));
        break;
      }
      case 'shutdown':
        respond(msg.id, null);
        break;
      case 'exit':
        process.exit(0);
        break;
      case 'textDocument/didOpen':
        docs.set(msg.params.textDocument.uri, msg.params.textDocument.text || '');
        publish(msg.params.textDocument.uri);
        break;
      case 'textDocument/didChange': {
        const changes = msg.params.contentChanges || [];
        if (changes.length) docs.set(msg.params.textDocument.uri, changes[changes.length - 1].text || '');
        publish(msg.params.textDocument.uri);
        break;
      }
      case 'textDocument/didClose':
        docs.delete(msg.params.textDocument.uri);
        break;
      case 'textDocument/completion': {
        const text = docs.get(msg.params.textDocument.uri) || '';
        const p = msg.params.position;
        let items = [];
        // A program has no mission words; Core's own are not offered yet.
        if (!isCoreText(msg.params.textDocument.uri, text)) try { items = (getCompletions(text, { line: p.line + 1, column: p.character + 1 }).items || []); } catch { items = []; }
        respond(msg.id, items.map(toLspCompletion));
        break;
      }
      case 'textDocument/hover': {
        const text = docs.get(msg.params.textDocument.uri) || '';
        const p = msg.params.position;
        let hover = null;
        try { hover = toLspHover(getHover(text, { line: p.line + 1, column: p.character + 1 })); } catch { hover = null; }
        respond(msg.id, hover);
        break;
      }
      case 'textDocument/definition':
      case 'textDocument/references': {
        const uri = msg.params.textDocument.uri;
        const p = msg.params.position;
        let out = [];
        try {
          const w = workspaceFor(uri, docs);
          const s = symbolAt(w.files, w.path, { line: p.line + 1, col: p.character + 1 });
          const list = !s ? [] : msg.method === 'textDocument/definition' ? s.definitions
            : s.references.filter((o) => msg.params.context?.includeDeclaration !== false || !o.def);
          out = list.map((o) => ({ uri: w.uriOf(o.path), range: range(o) })).filter((l) => l.uri);
        } catch { out = []; }
        respond(msg.id, out);
        break;
      }
      case 'textDocument/prepareRename': {
        const uri = msg.params.textDocument.uri;
        const p = msg.params.position;
        try {
          const w = workspaceFor(uri, docs);
          const s = symbolAt(w.files, w.path, { line: p.line + 1, col: p.character + 1 });
          if (!s) { refuse(msg.id, 'There is no name here that Thunder can rename: put the cursor on a function, data type, alternative, value, or input (in a mission: a decision, rule, field, or other named block).'); break; }
          const endpoint = s.references.find((o) => o.endpoint)?.endpoint;
          if (endpoint) { refuse(msg.id, `${s.at.written} is what callers send to ${endpoint}, so renaming it here would change the API.`); break; }
          if (s.references.some((o) => o.store)) { refuse(msg.id, STORED(s.at.written)); break; }
          respond(msg.id, { range: range(s.at), placeholder: s.at.written });
        } catch { respond(msg.id, null); }
        break;
      }
      case 'textDocument/rename': {
        const uri = msg.params.textDocument.uri;
        const p = msg.params.position;
        try {
          const w = workspaceFor(uri, docs);
          const r = renameAt(w.files, w.path, { line: p.line + 1, col: p.character + 1 }, msg.params.newName);
          if (!r.ok) { refuse(msg.id, r.problem); break; }
          const changes = {};
          for (const e of r.edits) {
            const u = w.uriOf(e.path);
            if (!u) continue;
            (changes[u] ??= []).push({ range: range(e), newText: e.newText });
          }
          respond(msg.id, { changes });
        } catch (e) { refuse(msg.id, `Thunder could not rename this: ${e.message}`); }
        break;
      }
      default:
        if (msg.id != null) respond(msg.id, null); // unknown request -> empty result, keep alive
    }
  };

  readable.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const headerEnd = buffer.indexOf('\r\n\r\n');
      if (headerEnd < 0) break;
      const header = buffer.slice(0, headerEnd).toString('ascii');
      const m = header.match(/Content-Length:\s*(\d+)/i);
      if (!m) { buffer = buffer.slice(headerEnd + 4); continue; }
      const len = Number(m[1]);
      const start = headerEnd + 4;
      if (buffer.length < start + len) break; // wait for the rest of the body
      const body = buffer.slice(start, start + len).toString('utf8');
      buffer = buffer.slice(start + len);
      let msg;
      try { msg = JSON.parse(body); } catch { continue; }
      try { handle(msg); } catch { /* one bad message must not kill the server */ }
    }
  });
}
