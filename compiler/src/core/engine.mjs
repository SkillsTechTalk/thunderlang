// The Thunder engine: runs Thunder Core directly, with no Python (thunder run --engine thunder).
//
// It runs the SAME checked program the Python target compiles (compileCore -> program + info), so there is one
// meaning of Thunder, not two. The language itself lives in engine-core.mjs (no Node APIs, so it also runs in a
// browser); this file adds what a command line needs: reading files from disk, and a worker thread with a deep stack
// for programs that nest calls deeper than the calling thread allows. compiler/test/core-engine.test.mjs runs every
// Core test program on both engines and compares the output, errors included. A difference is a bug in one of them.
//
// A program that uses a Python module ("Use csv as csv") is not run here: Thunder never imitates a library.

import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { Worker, MessageChannel, receiveMessageOnPort } from 'node:worker_threads';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import * as fs from 'node:fs';
import { resolve as resolvePath, dirname } from 'node:path';
import { ENGINES, pythonModulesUsed, refusalText, runInProcess as runCore, testInProcess as testCore, recordedRun as recordCore, engineForServing, ThunderErr, PyErr } from './engine-core.mjs';
import { asPyErr, explain, NOT_GIVEN, nodeFiles } from './engine-values.mjs';
import { dataJson, storesNow, FETCH_SCRIPT, pathParts, requestTarget, routeFor, requestInputs, cookieHeaders, listenProblem } from './store-format.mjs';

export { ENGINES, pythonModulesUsed, refusalText, ThunderErr, PyErr };

/** Files a program reads come from disk, relative to the folder it runs in. */
const readText = (path, cwd) => readFileSync(resolvePath(cwd, path), 'utf8');

/** Files a program opens in a block. `undo` puts back each file as it was before the program first wrote it. */
function filesHere() {
  const files = nodeFiles(fs, resolvePath), was = new Map();
  return {
    files: { open(path, cwd, mode) {
      const full = resolvePath(cwd, path);
      let before; if (mode === 'write' && !was.has(full)) { try { before = readFileSync(full); } catch (e) { if (e.code === 'ENOENT') before = null; } }
      const io = files.open(path, cwd, mode);
      if (before !== undefined) was.set(full, before);
      return io;
    } },
    undo() { for (const [full, bytes] of was) if (bytes === null) fs.rmSync(full, { force: true }); else writeFileSync(full, bytes); },
  };
}

/**
 * Stored lists (Store … as a list of …) live in files under the folder the program runs in (data/<name>.json).
 * A save writes a new file next to the old one and then renames it, so a file is never left half written.
 */
export function nodeStore(cwd) {
  return {
    load(file) { try { return readFileSync(resolvePath(cwd, file), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } },
    save(file, text) {
      const path = resolvePath(cwd, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(`${path}.saving`, text);
      renameSync(`${path}.saving`, path);
    },
    /** Several files at once: each is written in full before any takes the old one's place. */
    saveAll(files) {
      const paths = files.map(([file, text]) => {
        const path = resolvePath(cwd, file);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(`${path}.saving`, text);
        return path;
      });
      for (const path of paths) renameSync(`${path}.saving`, path);
    },
  };
}

/** Where "the secret NAME" is read from: this process's environment. */
const processEnv = (name) => process.env[name];

// A call to another service: see FETCH_SCRIPT (store-format.mjs). The same as compiled TypeScript.
// A secret's header goes in on stdin, never on the command line (where other programs on the machine could see it).
export function nodeHttp(method, url, body, headers = null) {
  const r = spawnSync(process.execPath, ['-e', FETCH_SCRIPT], { input: JSON.stringify({ method, url, body, headers }), encoding: 'utf8', maxBuffer: Infinity });
  try { return JSON.parse(r.stdout); } catch { return { error: 'no answer' }; }
}

/** Calls another service, and keeps each answer in case the program has to run again. */
// (The secret a call was sent with is not kept: a second run reads it again.)
const keeping = (answered) => (method, url, body, headers) => { const out = nodeHttp(method, url, body, headers); answered.push({ method, url, body, out }); return out; };
/** The answers the first run got, in order, for the same calls; then real calls. */
function answering(answered) {
  let i = 0;
  return (method, url, body, headers) => {
    const was = answered[i];
    if (was && was.method === method && was.url === url && was.body === body) { i++; return was.out; }
    return nodeHttp(method, url, body, headers);
  };
}

/**
 * Run a program with the Thunder engine. `entry` is a compileCore result. Returns { status, stdout, stderr }, the way
 * `python main.py` would end: status 0, or 1 after an error reported in Thunder words. On this thread first (fast, no
 * worker); only a program that nests calls deeper than this thread's stack allows is run again on a worker with a
 * deep stack. Running again is safe: the engine only collects output and reads, a file it wrote is put back first, and a call to another service that was
 * already answered is not made again (its answer is kept for the second run).
 */
export function runWithEngine({ entry, cwd = process.cwd() } = {}) {
  const uses = pythonModulesUsed([entry]);
  if (uses.length) return { status: 2, stdout: '', stderr: `${refusalText(uses)}\n`, refused: uses };
  const answered = [];
  const { files, undo } = filesHere();
  const r = runCore({ entry, cwd, deeper: true, readText, env: processEnv, store: nodeStore(cwd), http: keeping(answered), files });
  return r.needsDeeperStack ? (undo(), runSync)({ entry, cwd, answered }) : r;
}

/** The same, on the calling thread only. */
export function runInProcess({ entry, cwd = process.cwd(), deeper = false, answered = [] } = {}) { return runCore({ entry, cwd, deeper, readText, env: processEnv, store: nodeStore(cwd), http: answering(answered), files: nodeFiles(fs, resolvePath) }); }

/** Run every Test block, the way run_tests.py does: one line per test, then the totals. */
export function testWithEngine({ results, cwd = process.cwd() } = {}) {
  const uses = pythonModulesUsed(results);
  if (uses.length) return { status: 2, stdout: '', stderr: `${refusalText(uses)}\n`, refused: uses };
  const answered = [];
  const { files, undo } = filesHere();
  const r = testCore({ results, cwd, deeper: true, readText, env: processEnv, http: keeping(answered), files });
  return r.needsDeeperStack ? (undo(), runSync)({ results, cwd, tests: true, answered }) : r;
}

/** The same, on the calling thread only. */
export function testInProcess({ results, cwd = process.cwd(), deeper = false, answered = [] } = {}) { return testCore({ results, cwd, deeper, readText, env: processEnv, http: answering(answered), files: nodeFiles(fs, resolvePath) }); }

/**
 * Run a program and record every step (thunder run --record). As with runWithEngine, a program that nests calls
 * deeper than this thread's stack allows is run again on a worker with a deep stack.
 */
export function recordWithEngine({ entry, cwd = process.cwd() } = {}) {
  const { files, undo } = filesHere();
  const r = recordInProcess({ entry, cwd, deeper: true, files });
  return r.needsDeeperStack ? (undo(), runSync)({ entry, cwd, record: true }) : r;
}

/** The same, on the calling thread only. */
export function recordInProcess({ entry, cwd = process.cwd(), deeper = false, files = nodeFiles(fs, resolvePath) } = {}) { return recordCore({ entry, cwd, deeper, readText, env: processEnv, store: nodeStore(cwd), files }); }

// Waiting for the worker stops this thread, so a worker that is not there would never be heard of. Say it first.
const WORKER = new URL('./engine-worker.mjs', import.meta.url);
const noWorker = () => (fs.existsSync(WORKER) ? null : { status: 70, stdout: '', stderr: 'Thunder cannot find its file engine-worker.mjs. Install Thunder again.\n' });

function runSync(job) {
  const missing = noWorker(); if (missing) return missing;
  const shared = new Int32Array(new SharedArrayBuffer(4));
  const { port1, port2 } = new MessageChannel();
  const worker = new Worker(WORKER, {
    workerData: { shared, port: port2, job }, transferList: [port2], resourceLimits: { stackSizeMb: 256 }, stdout: false, stderr: false,
  });
  try {
    while (Atomics.wait(shared, 0, 0, 1000) === 'timed-out') { if (!worker.threadId) break; }
    const msg = receiveMessageOnPort(port1);
    return msg ? msg.message : { status: 70, stdout: '', stderr: 'The Thunder engine stopped without an answer.\n' };
  } finally {
    worker.terminate();
    port1.close();
  }
}


/**
 * thunder run --engine thunder for a program with endpoints: run its main part, then answer requests on this machine,
 * one at a time, until stopped (Ctrl+C). The same answers, words, and statuses as compiled Python and TypeScript.
 * It runs on a worker with a deep stack, so an endpoint can nest calls as deeply as a program can.
 * Gives back a status only when it could not start.
 */
export function serveWithEngine({ entry, cwd = process.cwd() } = {}) {
  const missing = noWorker(); if (missing) return missing;
  const shared = new Int32Array(new SharedArrayBuffer(4));
  const { port1, port2 } = new MessageChannel();
  const worker = new Worker(WORKER, {
    workerData: { shared, port: port2, job: { entry, cwd, serve: true } }, transferList: [port2], resourceLimits: { stackSizeMb: 256 },
  });
  while (Atomics.wait(shared, 0, 0, 1000) === 'timed-out') { if (!worker.threadId) break; }
  const ready = receiveMessageOnPort(port1)?.message ?? { status: 70, stdout: '', stderr: 'The Thunder engine stopped without an answer.\n' };
  port1.close();
  if (!ready.serving) { worker.terminate(); return ready; }
  if (ready.stdout) process.stdout.write(ready.stdout);
  // What the program says, and why it stopped, come from the worker.
  worker.on('message', (m) => { if (m.stopped) { process.stderr.write(`${m.stopped}\n`); process.exit(1); } });
  worker.on('error', (e) => { process.stderr.write(`The Thunder engine failed: ${e?.stack ?? e}\n`); process.exit(70); });
  process.on('SIGINT', () => { process.stdout.write('Stopped answering.\n'); process.exit(0); });
  return null;
}

/**
 * The worker's side of serveWithEngine: runs the main part, tells `started` whether it can answer, then answers.
 * `stopped` is told when it has to stop.
 */
export function serveInProcess({ entry, cwd = process.cwd() }, started, stopped) {
  const ready = engineForServing({ entry, cwd, readText, env: processEnv, store: nodeStore(cwd), http: nodeHttp, files: nodeFiles(fs, resolvePath) });
  if (!ready.eng) return started(ready);
  started({ serving: true, stdout: ready.stdout });
  const { eng, mod } = ready;
  const own = (s) => !entry.info.imported?.has(s);
  const routes = (entry.info.endpoints ?? []).filter(own).map((f) => {
    const fromPath = new Set(f.endpoint.segments.filter((g) => g.param).map((g) => g.param));
    return { f, method: f.endpoint.method, path: f.endpoint.path, parts: pathParts(f.endpoint.path), inputs: f.params.map((p) => ({ text: p.text, py: p.py, type: p.type, path: fromPath.has(p.name), cookie: p.cookie ?? null, dflt: !!p.dflt })) };
  });
  const host = process.env.THUNDER_HOST || '127.0.0.1';
  const port = Number(process.env.THUNDER_PORT || 8080);
  const flush = () => { if (eng.out.length) { process.stdout.write(eng.out.join('')); eng.out = []; } };
  const told = (e0) => { let e = e0; try { e = asPyErr(e0); } catch { return { text: `The Thunder engine failed: ${e0?.message ?? e0}`, full: e0?.stack ?? String(e0) }; } return { e, text: explain(e), full: eng.describeError(e) }; };
  const handle = (req, res, bytes) => {
    const send = (status, data, cookies = []) => {
      flush();
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(data), ...(cookies.length ? { 'set-cookie': cookieHeaders(cookies, req.headers.host) } : {}) });
      res.end(data);
      process.stdout.write(`${req.method} ${req.url} -> ${status}\n`);
    };
    const problem = (status, text) => send(status, JSON.stringify({ problem: text }));
    const failed = (e0) => { const t = told(e0); flush(); process.stderr.write(`${t.full}\n`); return problem(500, t.text); };
    eng.frames = [];
    try {
      const target = requestTarget(req.url);
      const { r, found, status, problem: why } = routeFor(routes, req.method, target);
      if (!r) return problem(status, why);
      let given;
      try { given = requestInputs(r, found, target.query, bytes, NOT_GIVEN, req.headers.cookie); } catch (e) { return problem(400, explain(asPyErr(e))); }
      if (given.problem) return problem(400, given.problem);
      // A request that does not finish well changes nothing: stored lists are put back, and nothing is saved.
      const back = storesNow((mod.stores ?? []).map((st) => st.list));
      let answer, data;
      try {
        answer = eng.answer(mod, r.f, given.args);
        data = dataJson(answer.value);
        eng.saveStores(mod);
      } catch (e0) {
        back();
        const { e } = told(e0);
        if (e?.pyType === 'Stop') return problem(e.status ?? 400, explain(e));
        if (e?.pyType === 'RuleBroken') return problem(422, explain(e));
        return failed(e0);
      }
      return send(answer.status, data, answer.cookies);
    } catch (e) { return failed(e); }
  };
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => handle(req, res, Buffer.concat(chunks)));
  });
  server.on('error', (e) => stopped(listenProblem(e.code ?? e.message, host, port)));
  server.listen(port, host, () => {
    process.stdout.write(`Thunder is answering on http://${host}:${port}\n${routes.map((r) => `  ${r.method} ${r.path}\n`).join('')}Press Ctrl+C to stop.\n`);
  });
}
