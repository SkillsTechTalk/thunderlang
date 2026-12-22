// thunder_runtime.mjs for compiled React, and its declarations (thunder_runtime.d.mts).
//
// One meaning of Thunder: the engine's value code (engine-values.mjs) and the engine's screen code (screen-values.mjs),
// byte for byte, followed by a small browser part: call frames for error lines, a press (copies in, all or nothing),
// typing into a box, and the message shown when the app cannot be shown. No Node APIs: it runs in a browser.
import { readFileSync } from 'node:fs';
// A Windows checkout can have CRLF line ends: the lines cut out below are matched with \n.
const lf = (text) => text.replace(/\r\n/g, '\n');
import * as VALUES from './engine-values.mjs';
import * as SCREEN from './screen-values.mjs';
import { byText } from '../text-order.mjs';

const VALUES_SOURCE = lf(readFileSync(new URL('./engine-values.mjs', import.meta.url), 'utf8'));
// Reading an answer by kind, as stored lists and HTTP do on every target.
const STORE_SOURCE = lf(readFileSync(new URL('./store-format.mjs', import.meta.url), 'utf8')).replace(/^import [^\n]*\n/m, '').replace(/^export \{ RecordVal \};\n/m, '');
// (Its import line names what engine-values.mjs already defined above it.)
const SCREEN_SOURCE = lf(readFileSync(new URL('./screen-values.mjs', import.meta.url), 'utf8')).replace(/^import [^\n]*\n/m, '');

const BROWSER_PART = `
// ── Running compiled React: frames (for error lines), presses, typing, and the app's problems ────────────────────
import { Component, createElement, useRef, useState } from 'react';

const frames = [];
const snapshot = () => frames.map((f) => ({ file: f.file, line: f.line }));

/** A frame for a screen being shown, a press, or a kept value. */
export function enterFrame(file, line) {
  if (frames.length >= MAX_FRAMES) throw new PyErr('RecursionError', 'maximum recursion depth exceeded');
  const f = { file, line };
  frames.push(f);
  return f;
}
/** A frame for a call; \`first\` is the Thunder line the function starts on (where Python stops when it is too deep). */
export function enterCall(file, line, first) {
  if (frames.length >= MAX_FRAMES) {
    const err = new PyErr('RecursionError', 'maximum recursion depth exceeded');
    if (first != null) err.where = [...snapshot(), { file, line: first }];
    throw err;
  }
  const f = { file, line };
  frames.push(f);
  return f;
}
export function leave() { frames.pop(); }
export function topFrame() { return frames[frames.length - 1]; }
export function fail(e) { if (e instanceof Waits) return e; const err = asPyErr(e); if (!err.where) err.where = snapshot(); return err; }
function withFrame(frame, fn) {
  if (frames.length >= MAX_FRAMES) throw new PyErr('RecursionError', 'maximum recursion depth exceeded');
  frames.push(frame);
  try { return fn(); } catch (e) { throw fail(e); } finally { frames.pop(); }
}
export function keyAt(F, get) { const frame = { file: F.file, line: F.line }; return (item) => withFrame(frame, () => get(item)); }

/** Say, from a function a screen calls: a screen shows things instead, so it goes to the browser's console. */
export function say(text) { console.log(text); }
export function openFile(path, mode) { return openFileVia(null, '.', path, mode); }
export function readText(path) { return readTextVia(null, '.', path); }

export function recordKind(py, fields, rules = {}) { return { isRecord: true, py, fields, rules }; }
export function setAttr(obj, name, value) {
  setAttrWith((rec) => { for (const r of Object.hasOwn(rec.cls.rules, name) ? rec.cls.rules[name] : []) never(r.cond(value), r.text, r.line, value); }, obj, name, value);
}
export function setField(obj, key, value) { setFieldWith(setAttr, obj, key, value); }
/** A record an answer is read as: its class, its fields' kinds, and its alternatives. */
export const answerKind = (as) => ({ cls: as.cls, fields: as.fields, alts: as.cls.alts, needs: as.cls.needs });
export function newRecord(cls, pairs) { return newRecordWith(setAttr, cls, new Map(pairs)); }

let startProblem = null;
/** Work out a file's kept values; if one fails, the app shows why instead of its screen. */
export function init(file, fn) {
  if (startProblem) return;
  const F = { file, line: 0 };
  try { withFrame(F, () => fn(F)); } catch (e) { startProblem = describeError(asPyErr(e)); }
}

/**
 * A press: \`steps\` runs on copies of the remembered values (in \`values\`), in its own frame. If every step works, each
 * value is kept (with its setter) and the screen's problem is cleared, then the screen it opened (if any) is shown.
 * If a step fails, nothing is kept and the screen says why.
 */
export function press(file, line, setProblem, open, values, setters, steps, waiting = null) {
  if (waiting?.busy.current) return;
  const answers = [];
  // Runs the steps. Gives the call they have to wait for, or null when they are done.
  const run = () => {
    let opened = null, next;
    calls = { answers, at: 0 };
    try {
      next = withFrame({ file, line }, () => steps(topFrame(), (screen) => { opened = screen; }, ...values.map(copyValue)));
    } catch (e) {
      if (e instanceof Waits && waiting) return e.call;
      setProblem(problemText(e));
      return null;
    } finally { calls = null; }
    // After a wait, what the steps did not change stays as it is now: the person may have typed in the meantime.
    setters.forEach((set, k) => { if (!answers.length || !unchanged(values[k], next[k])) set(next[k]); });
    setProblem(null);
    if (opened !== null) open(opened);
    return null;
  };
  let call = run();
  if (!call) return;
  waiting.busy.current = true;
  waiting.set(true);
  (async () => {
    try { while (call) { answers.push(await ask(call)); call = run(); } } finally { waiting.busy.current = false; waiting.set(false); }
  })();
}
const unchanged = (a, b) => { try { return describeValue(a) === describeValue(b); } catch { return false; } };
const describeValue = (v) => dataJson(v);

// ── A screen that calls a service (the answer from GET "…") ──
// A press can't stop in the middle and go on later, so at a call it has no answer for yet it waits for the answer, and
// its steps run again from the start with the answers so far. They work on copies, so nothing is seen halfway, and each
// call is sent once.
let calls = null;
class Waits { constructor(call) { this.call = call; } }
export const isWaiting = (e) => e instanceof Waits;
/** Whether a screen is waiting for an answer. Another press on it does nothing until then. */
export function useWaiting() { const [now, set] = useState(false); return { now, set, busy: useRef(false) }; }
async function ask({ method, url, body }) {
  const own = url.startsWith('/');
  try {
    const r = await fetch(url, { method, headers: body === null ? { accept: 'application/json' } : { accept: 'application/json', 'content-type': 'application/json' }, ...(body === null ? {} : { body }), credentials: own ? 'same-origin' : 'omit', signal: AbortSignal.timeout(30000) });
    return { status: r.status, text: await r.text() };
  } catch (e) { return { error: e?.name === 'TimeoutError' ? 'no answer within 30 seconds' : 'check the connection, and try again' }; }
}
export function httpCall(method, url, body, as) {
  if (!calls) throw CallFailed('A screen calls a service when a button is pressed or when it opens, not while it is being shown.');
  const own = typeof url === 'string' && url.startsWith('/') && !url.startsWith('//'), wrong = own ? null : addressProblem(url);
  if (wrong) throw CallFailed(\`\${method} \${pyStr(url)} could not be reached (\${wrong}).\`);
  const at = calls.at++;
  if (at >= calls.answers.length) throw new Waits({ method, url, body: body === null || body === undefined ? null : dataJson(body) });
  const out = calls.answers[at], where = \`The answer from \${method} \${url}\`;
  if (out.error) throw CallFailed(own ? \`The server could not be reached (\${out.error}).\` : \`\${method} \${url} could not be reached (\${out.error}).\`);
  if (out.status < 200 || out.status > 299) {
    // The app's own server says why in a sentence ({"problem": "…"}): that is what the person reads.
    let said = null; if (own) try { said = JSON.parse(out.text).problem; } catch { /* not a Thunder answer */ }
    throw CallFailed(typeof said === 'string' ? said : \`\${method} \${url} answered \${out.status}: \${out.text.trim().slice(0, 300)}\`);
  }
  if (!as) return out.text;
  const { value: data, problem } = readJson(out.text, () => ConversionFailed(\`\${where} is not JSON Thunder can read.\`));
  if (problem) throw problem;
  const kind = answerKind(as), make = (given, k = kind) => newRecordWith(setAttr, k.cls, given);
  if (!as.many) return recordFrom(data, kind, where, make, 'it has');
  if (!Array.isArray(data)) throw ConversionFailed(\`\${where} should be a list, written [ … ].\`);
  return data.map((row, i) => recordFrom(row, kind, \`\${where}, item \${i + 1}\`, make, 'it has'));
}

/** Typing into a text box: the box's value is the text. */
export function typeText(text, set, setProblem) { set(String(text)); setProblem(null); }
/** Putting a date in a date box. */
export function typeDate(text, mayBeNothing, set, setProblem) {
  let v;
  try { v = typedDate(text, mayBeNothing); } catch (e) { setProblem(problemText(e)); return; }
  set(v);
  setProblem(null);
}
/** Typing into a number box: the box's value is the number, or the screen says why the text is not one. */
export function typeNumber(text, kind, set, setProblem) {
  let v;
  try { v = typedNumber(text, kind); } catch (e) { setProblem(problemText(e)); return; }
  set(v);
  setProblem(null);
}

/** Around the app: when a screen can't be shown, it says why (the same message thunder run gives). */
export class ShowsProblems extends Component {
  constructor(props) { super(props); this.state = { failed: null }; }
  static getDerivedStateFromError(error) { return { failed: describeError(asPyErr(error)) }; }
  componentDidCatch() {}
  render() {
    const failed = startProblem ?? this.state.failed;
    if (failed !== null) return createElement('p', { role: 'alert', className: 'thunder-failed' }, failed);
    return this.props.children;
  }
}
`;

const BROWSER_EXPORTS = ['enterFrame', 'enterCall', 'leave', 'topFrame', 'fail', 'keyAt', 'say', 'readText', 'openFile', 'recordKind', 'setAttr', 'setField', 'newRecord', 'answerKind', 'init', 'press', 'useWaiting', 'isWaiting', 'httpCall', 'typeText', 'typeDate', 'typeNumber'];

const HEADER = `// thunder_runtime.mjs: written by the Thunder compiler next to compiled React. It needs only React.
// The values, rules, and screen behavior here are the Thunder engine's own (engine-values.mjs and screen-values.mjs),
// so the React app and the Thunder engine show the same screen and change it the same way.
`;

export const REACT_RUNTIME = `${HEADER}\n${VALUES_SOURCE.trimEnd()}\n\n// ── Screens (screen-values.mjs) ──\n${SCREEN_SOURCE.trimEnd()}\n\n// ── Reading an answer by kind (store-format.mjs) ──\n${STORE_SOURCE.trimEnd()}\n${BROWSER_PART}`;

const isClass = (v) => typeof v === 'function' && /^class\b/.test(Function.prototype.toString.call(v));

function declarations() {
  const L = ['// thunder_runtime.d.mts: types for thunder_runtime.mjs (written by the Thunder compiler).', '// Thunder values are checked when the program runs; to TypeScript they are of any kind.', ''];
  for (const [name, v] of Object.entries({ ...VALUES, ...SCREEN }).sort(([a], [b]) => byText(a, b))) {
    if (isClass(v)) L.push(`export declare class ${name} { constructor(...args: any[]); [key: string]: any; static [key: string]: any; }`);
    else if (typeof v === 'function') L.push(`export declare function ${name}(...args: any[]): any;`);
    else L.push(`export declare const ${name}: any;`);
  }
  for (const f of BROWSER_EXPORTS) L.push(`export declare function ${f}(...args: any[]): any;`);
  L.push('export declare const ShowsProblems: any;');
  return `${L.join('\n')}\n`;
}

export const REACT_RUNTIME_DTS = declarations();
