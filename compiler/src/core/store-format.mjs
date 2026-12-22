// The file a stored list is saved in (Store habits as a list of Habit -> data/habits.json): a JSON list of objects,
// one per record, each field written by its kind so the file says exactly what the value is:
//   whole number -> a JSON integer (text when too large for one)   number -> text ("2.5", exact)
//   money -> text ("1500.00", the amount, exact)   text -> text   yes/no -> true/false   date -> "2026-11-27"
//   or nothing -> null
// A field in the file that the record does not have is kept there, after the record's own.
// The same format on every target (the Thunder engine here; runtime-python's load/save mirror it), so a program's
// data means the same whichever language runs it. Browser-safe: reading and writing the file is the caller's job.
// Reading takes JSON numbers exactly as they are written (never through a binary float), and money as 2.0.0 saved it
// ("1,500.00"). A value that does not fit its field is refused when it is saved, before anything is written.

import { Dec, Money, PyDate, RecordVal, PyDict, Tuple, ConversionFailed, KindMismatch, show, describe, jsonParse, asPyErr, PyErr, isNumber } from './engine-values.mjs';

const kindWords = { __proto__: null, whole: 'a whole number', number: 'a number', money: 'money', text: 'text', bool: 'yes or no', date: 'a date' };
const inWords = (t) => kindWords[t.k] ?? 'a value';
/** Whether a number's size in digits is one a program can work with: less from outside than from its own files. */
const fits = (d, has) => { const most = has === 'the file has' ? 999999 : 9999; return Math.abs(d.e) <= most && Math.abs(d.e + d.c.toString().length - 1) <= most; };

/** Money as the amount, exact: "1500.00", "-0.005". Never grouped with commas. */
export function moneyText(m) {
  const a = m.amount;
  return `${a.s && a.c !== 0n ? '-' : ''}${new Dec(0, a.c, a.e).toFixed(a.e < 0 ? Math.max(2, -a.e) : 2)}`;
}
const wholeJson = (n) => (n <= BigInt(Number.MAX_SAFE_INTEGER) && n >= -BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : String(n));

function encode(v, t, where) {
  if (t.k === 'optional') { if (v === null || v === undefined) return null; return encode(v, t.of, where); }
  const bad = () => ConversionFailed(`${where} should be ${inWords(t)}, but it is ${v === null || v === undefined ? 'nothing' : describe(v)}.`);
  switch (t.k) {
    case 'whole': if (typeof v === 'bigint') return wholeJson(v); if (v instanceof Dec && v.isIntegral()) return wholeJson(v.toBigInt()); throw bad();
    case 'number': if (isNumber(v)) return String(v); throw bad();
    case 'money': if (v instanceof Money) return moneyText(v); if (isNumber(v)) return moneyText(new Money(Dec.of(v))); throw bad();
    case 'date': if (v instanceof PyDate) return v.iso(); if (typeof v === 'string' && PyDate.parse(v)) return PyDate.parse(v).iso(); throw bad();
    case 'text': if (typeof v === 'string') return v; throw bad();
    case 'bool': if (typeof v === 'boolean') return v; throw bad();
    default: throw bad();
  }
}

/** A value read from JSON, shown as JSON again (numbers as they are held). */
function shownJson(x) {
  if (typeof x === 'bigint' || x instanceof Dec) return String(x);
  if (Array.isArray(x)) return `[${x.map(shownJson).join(', ')}]`;
  if (x instanceof PyDict) return `{${[...x.m.values()].map(([k, y]) => `${JSON.stringify(k)}: ${shownJson(y)}`).join(', ')}}`;
  return JSON.stringify(x);
}

const MAX_DEPTH = 500; // lists and objects inside each other: past this, some targets can't read them
/** JSON text as Thunder values (exact numbers), or null when it is not JSON. `onProblem` gets the reason. */
export function readJson(text, onProblem) {
  try {
    const value = jsonParse(text);
    let depth = 0, most = 0;
    for (const [t] of text.matchAll(/"(?:\\.|[^"\\])*"|[[\]{}]/g)) { if (t === '[' || t === '{') most = Math.max(most, ++depth); else if (t[0] !== '"') depth--; }
    return most > MAX_DEPTH ? { problem: onProblem('it is nested too deeply') } : { value };
  }
  catch (e0) {
    let e; try { e = asPyErr(e0); } catch { e = e0; }
    return { problem: onProblem(e instanceof PyErr || !e.thunder ? 'it is nested too deeply' : e.message.replace(/^This is not JSON: /, '').replace(/\.$/, '')) };
  }
}

const LONE = /[\ud800-\udfff]/u; // half of a surrogate pair: not text any target can send
const GROUPED = /^-?\d{1,3}(,\d{3})+\.\d{2,}$/; // how 2.0.0 saved money of $1,000 or more

// `make(given, kind)` builds the records inside an answer (t.as says which kind); a stored record has none inside it.
function decode(x, t, where, has = 'the file has', make = null) {
  if (t.k === 'optional') return x === null ? null : decode(x, t.of, where, has, make);
  if (t.as) return recordFrom(x, t.as, where, (given) => make(given, t.as), has, make);
  if (t.k === 'list') { // only in what another program sent: a stored record's fields are plain values
    if (!Array.isArray(x)) throw ConversionFailed(`${where} should be a list, written [ … ], but ${has} ${shownJson(x)}.`);
    return x.map((y, i) => decode(y, t.of, `${where}, item ${i + 1}`, has, make));
  }
  const bad = () => ConversionFailed(`${where} should be ${inWords(t)}, but ${has} ${shownJson(x)}.`);
  const number = (text) => { const d = Dec.parse(text); if (!d || !fits(d, has)) throw bad(); return d; };
  switch (t.k) {
    case 'whole': {
      if (typeof x === 'bigint') return x;
      if (typeof x === 'string' && /^-?\d+$/.test(x)) return BigInt(x);
      if (x instanceof Dec && fits(x, has) && x.isIntegral()) return x.toBigInt();
      throw bad();
    }
    case 'number': {
      if (typeof x === 'bigint') return x;
      if (typeof x === 'string' && /^-?\d+$/.test(x)) return BigInt(x);
      const d = x instanceof Dec ? x : typeof x === 'string' ? number(x) : null;
      if (!d || !fits(d, has)) throw bad();
      return x instanceof Dec && d.isIntegral() ? d.toBigInt() : d;
    }
    case 'money': {
      if (typeof x === 'bigint') return new Money(Dec.int(x));
      const d = x instanceof Dec ? x : typeof x === 'string' ? number(has !== 'the request has' && GROUPED.test(x) ? x.replace(/,/g, '') : x) : null;
      if (!d || !fits(d, has)) throw bad();
      return new Money(d);
    }
    case 'text': if (typeof x === 'string' && !(has === 'the request has' && LONE.test(x))) return x; throw bad();
    case 'bool': if (typeof x === 'boolean') return x; throw bad();
    case 'date': { const d = typeof x === 'string' ? PyDate.parse(x) : null; if (!d) throw bad(); return d; }
    default: return x;
  }
}

/** Data read from JSON, written as JSON.stringify(x, null, 2) writes it (numbers as they are held), `pad` deep. */
function jsonLines(x, pad) {
  if (typeof x === 'bigint' || x instanceof Dec) return String(x);
  const inside = (parts, open, close) => (parts.length ? `${open}\n${parts.map((p) => `${pad}  ${p}`).join(',\n')}\n${pad}${close}` : `${open}${close}`);
  if (Array.isArray(x)) return inside(x.map((y) => jsonLines(y, `${pad}  `)), '[', ']');
  if (x instanceof PyDict) return inside([...x.m.values()].map(([k, y]) => `${JSON.stringify(k)}: ${jsonLines(y, `${pad}  `)}`), '{', '}');
  return JSON.stringify(x);
}

/** A stored list as the text of its file. `cls` is the record kind (its fields carry their kinds), `name` the file. */
export function storeToText(list, cls, name) {
  const rows = list.map((rec, i) => {
    if (!(rec instanceof RecordVal)) throw ConversionFailed(`${name}, item ${i + 1} should be a record, but it is ${rec === null ? 'nothing' : describe(rec)}.`);
    const where = (f) => `${name}, item ${i + 1}, "${f.py}"`;
    for (const f of needed(cls, rec.f.get('which'))) if (rec.f.get(f) === null || rec.f.get(f) === undefined) throw ConversionFailed(`${name}, item ${i + 1}, "${f}" should have a value, because it is ${rec.f.get('which')}, but it is nothing.`);
    const lines = cls.fields.map((f) => `    ${JSON.stringify(f.py)}: ${JSON.stringify(encode(rec.f.get(f.py), f.type ?? { k: 'text' }, where(f)))}`);
    // Then the fields its file had that the record does not have (storeFromText), as they were.
    for (const [k, x] of rec.extra ?? []) if (!cls.fields.some((f) => f.py === k)) lines.push(`    ${JSON.stringify(k)}: ${jsonLines(x, '    ')}`);
    return lines.length ? `  {\n${lines.join(',\n')}\n  }` : '  {}';
  });
  return rows.length ? `[\n${rows.join(',\n')}\n]\n` : '[]\n';
}

/** A data type's alternatives, each with the fields it must have a value for (from a checked record). */
export const neededFields = (r) => Object.fromEntries(r.alts.map((a) => [a.name, a.fields.filter((f) => f.type?.k !== 'optional').map((f) => f.py)]));
/** The fields an alternative of a data type must have a value for (none for a plain record). */
const needed = (cls, which) => (cls.needs && Object.hasOwn(cls.needs, which) ? cls.needs[which] : []);

/**
 * The records in a store's file. `name` is the file's name as a person sees it (data/habits.json); `make(given)`
 * builds a record from a Map of field values (so the record's Never rules are checked, as in the program).
 */
export function storeFromText(text, cls, name, make) {
  const { value: rows, problem } = readJson(text, (why) => ConversionFailed(`${name} is not a list Thunder can read (${why}).`));
  if (problem) throw problem;
  if (!Array.isArray(rows)) throw ConversionFailed(`${name} should hold a list, written [ … ].`);
  return rows.map((row, i) => {
    const rec = recordFrom(row, cls, `${name}, item ${i + 1}`, make);
    const extra = [...row.m.values()].filter(([k]) => !cls.fields.some((f) => f.py === k));
    if (extra.length) rec.extra = extra; // kept in the file; the program does not see them
    return rec;
  });
}

/** A field's name as it is sent: id, type, filter. (In code it may end with "_", id_, where a language has that word already.) */
export const sentName = (py) => py.replace(/_+$/, '') || py;

/** A record from a JSON object, each field read by its kind; a problem says where it is and which field. */
export function recordFrom(row, cls, where, make, has = 'the file has', inside = make) {
  if (!(row instanceof PyDict)) throw ConversionFailed(`${where} should be a record, written { … }.`);
  const given = new Map();
  for (const f of cls.fields) {
    const t = f.type ?? { k: 'text' }, sent = has !== 'the file has';
    const key = sent && !row.has(f.py) ? sentName(f.py) : f.py;
    if (!row.has(key)) { if (t.k === 'optional') { given.set(f.py, null); continue; } throw ConversionFailed(`${where} has no "${key}".`); }
    given.set(f.py, decode(row.get(key), t, `${where}, "${key}"`, has, inside));
  }
  // Which alternative it is, and the fields that alternative has.
  if (cls.alts) {
    const which = given.get('which');
    if (!Object.hasOwn(cls.alts, which)) throw ConversionFailed(`${where}, "which" should be ${Object.keys(cls.alts).join(' or ')}, but ${has} ${JSON.stringify(which)}.`);
    for (const f of needed(cls, which)) if (given.get(f) === null) throw ConversionFailed(`${where} is ${which}, so it needs "${f}".`);
  }
  return make(given);
}

/** A request's input read by its kind. Path and query parts are text, so yes/no is written yes, no, true, or false. */
export function inputValue(raw0, t, where, fromText) {
  let raw = typeof raw0 === 'number' ? jsonParse(String(raw0)) : raw0;
  const plain = t.k === 'optional' ? t.of : t;
  if (fromText && plain.k === 'bool' && typeof raw === 'string' && /^(yes|no|true|false)$/i.test(raw)) raw = /^(yes|true)$/i.test(raw);
  return decode(raw, t, where, 'the request has');
}

/**
 * A value as JSON data (HTTP answers and requests), written by its kind as in a stored list: whole numbers as
 * numbers (text when too large), numbers and money as exact text, dates as "2026-11-28", records as objects.
 */
function writeData(v) {
  if (v === null || v === undefined || typeof v === 'boolean' || typeof v === 'string') return JSON.stringify(v ?? null);
  if (typeof v === 'bigint') return JSON.stringify(wholeJson(v));
  if (v instanceof Dec) return JSON.stringify(String(v));
  if (v instanceof Money) return JSON.stringify(moneyText(v));
  if (v instanceof PyDate) return JSON.stringify(v.iso());
  if (Array.isArray(v)) return `[${v.map(writeData).join(',')}]`;
  if (v instanceof Tuple) return `[${v.items.map(writeData).join(',')}]`;
  if (v instanceof PyDict) {
    return `{${[...v.m.values()].map(([k, x]) => { if (typeof k !== 'string') throw KindMismatch(`A JSON object's keys are text, but one is ${show(k)}.`); return `${JSON.stringify(k)}:${writeData(x)}`; }).join(',')}}`;
  }
  if (v instanceof RecordVal) {
    // An alternative of a data type: "which" and the fields it has, not the other alternatives' fields.
    const keep = v.cls.alts ? ['which', ...(v.cls.alts[v.f.get('which')] ?? [])] : v.cls.fields.map((f) => f.py);
    return `{${keep.map((py) => `${JSON.stringify(sentName(py))}:${writeData(v.f.get(py))}`).join(',')}}`;
  }
  throw KindMismatch(`${show(v)} can't be sent as JSON.`);
}
export const dataJson = (v) => writeData(v);

/**
 * What stored lists hold now: the lists, and everything in them. Gives back a function that puts it all back as it was
 * (a request that does not finish well changes nothing). Rules are not checked again: these values were kept before.
 */
export function storesNow(lists) {
  const was = new Map();
  const todo = [...lists];
  while (todo.length) {
    const v = todo.pop();
    if (v === null || typeof v !== 'object' || was.has(v)) continue;
    if (Array.isArray(v)) { was.set(v, [...v]); for (const x of v) todo.push(x); }
    else if (v instanceof RecordVal) { was.set(v, new Map(v.f)); for (const x of v.f.values()) todo.push(x); }
    else if (v instanceof PyDict) { was.set(v, new Map([...v.m].map(([k, pair]) => [k, [...pair]]))); for (const [, x] of v.m.values()) todo.push(x); }
    else if (v instanceof Tuple) { for (const x of v.items) todo.push(x); }
  }
  return () => {
    for (const [v, old] of was) {
      if (Array.isArray(v)) { v.length = 0; for (const x of old) v.push(x); }
      else if (v instanceof RecordVal) v.f = old;
      else v.m = old;
    }
  };
}

// ── Requests: how an address is read, a path matched, and an endpoint's inputs found (the engine and TypeScript) ──

const decodedParts = (path) => { try { return path.split('/').filter(Boolean).map((p) => decodeURIComponent(p)); } catch { return null; } };
/** An endpoint's path as its parts, each { param } or { text }. */
export const pathParts = (path) => path.split('/').filter(Boolean).map((p) => { const m = p.match(/^\{(.+)\}$/); return m ? { param: m[1].trim().toLowerCase() } : { text: decodedParts(p)?.[0] ?? p }; });
/** The address a request asks for: its path, the path's decoded parts (null when they can't be read), its query. */
export function requestTarget(target) {
  const t = target.replace(/^https?:\/\/[^/?#]*/i, '').replace(/#[^]*$/, '');
  const at = t.indexOf('?');
  const path = `/${(at < 0 ? t : t.slice(0, at)).replace(/^\/+/, '')}`;
  return { path, parts: decodedParts(path), query: new Map(new URLSearchParams(at < 0 ? '' : t.slice(at + 1))) };
}
/** The values of a path's {parts} when it matches what was asked for, or null. */
export function matchPath(parts, got) {
  if (parts.length !== got.length) return null;
  const found = new Map();
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].param) found.set(parts[i].param, got[i]);
    else if (parts[i].text !== got[i]) return null;
  }
  return found;
}
/**
 * The endpoint a request is for ({ r, found }) or { status, problem }. Each route has its method and parts. When two
 * fit, literal parts win over {parts} (the first part where they differ decides), then the first one written.
 */
export function routeFor(routes, method, target) {
  if (!target.parts) return { status: 400, problem: `The address ${target.path} can't be read.` };
  let chosen = null, rank = null;
  const methods = [];
  for (const r of routes) {
    const found = matchPath(r.parts, target.parts);
    if (!found) continue;
    methods.push(r.method);
    if (r.method !== method) continue;
    const literal = r.parts.map((p) => (p.param ? 1 : 0)).join('');
    if (rank === null || literal < rank) { chosen = { r, found }; rank = literal; }
  }
  if (chosen) return chosen;
  return methods.length ? { status: 405, problem: `${target.path} answers only ${methods.join(', ')}.` } : { status: 404, problem: `Nothing here answers ${method} ${target.path}.` };
}
/** The values of an endpoint's inputs ({ args }) or { problem }. `notGiven` stands for an input whose default applies. */
export function requestInputs(r, found, query, bytes, notGiven, cookies = '') {
  let body = new PyDict();
  let raw = '';
  try { raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { return { problem: "The request's body is not JSON Thunder can read." }; }
  if (raw) {
    const read = readJson(raw, () => "The request's body is not JSON Thunder can read.");
    if (read.problem) return { problem: read.problem };
    if (!(read.value instanceof PyDict)) return { problem: "The request's body should be a JSON object, written { … }." };
    body = read.value;
  }
  const args = [];
  for (const inp of r.inputs) {
    const key = inp.text.toLowerCase();
    const where = `"${inp.text}"`;
    const inQuery = [key, inp.py].find((k) => query.has(k));
    const inBody = [inp.text, key, inp.py].find((k) => body.has(k));
    const kept = inp.cookie ? cookieValue(cookies, inp.cookie) : undefined;
    // (An input from a cookie is never taken from the address or the body: anyone can write those.)
    if (inp.cookie && kept !== undefined) args.push(inputValue(kept, inp.type, where, true));
    else if (inp.cookie) { if (inp.dflt) args.push(notGiven); else if (inp.type.k === 'optional') args.push(null); else return { problem: `${r.method} ${r.path} needs the cookie "${inp.cookie}".` }; }
    else if (inp.path) args.push(inputValue(found.get(key), inp.type, where, true));
    else if (inQuery !== undefined) args.push(inputValue(query.get(inQuery), inp.type, where, true));
    else if (inBody !== undefined) args.push(inputValue(body.get(inBody), inp.type, where, false));
    else if (inp.dflt) args.push(notGiven);
    else if (inp.type.k === 'optional') args.push(null);
    else return { problem: `${r.method} ${r.path} needs ${inp.text} (${kindWords[inp.type.k] ?? inp.type.k}).` };
  }
  return { args };
}
/** A cookie's text from a request's Cookie header, or undefined. */
export function cookieValue(header, name) {
  for (const part of String(header ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at < 0 || part.slice(0, at).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(at + 1).trim()); } catch { return undefined; }
  }
  return undefined;
}
/**
 * The Set-Cookie headers of an answer. Page scripts can't read such a cookie (HttpOnly), other sites can't send it
 * (SameSite=Strict), and away from this machine it travels only over https (Secure).
 */
export function cookieHeaders(cookies, host) {
  const here = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host ?? '');
  return cookies.map(([name, text]) => `${name}=${text === null ? '' : encodeURIComponent(text)}; Path=/; HttpOnly; SameSite=Strict${here ? '' : '; Secure'}${text === null ? '; Max-Age=0' : ''}`);
}
/** Why a program could not start answering: the port is taken, or the system's reason. */
export const listenProblem = (code, host, port) => (code === 'EADDRINUSE' ? `Port ${port} is already in use. Choose another, for example --port ${port + 1}.` : `Could not answer on ${host}:${port} (${code}).`);

// A call to another service (the answer from GET "…") waits for its answer, as every step of a program does: Node's
// fetch runs in a child process (node -e FETCH_SCRIPT, the call as JSON on its input) and prints what came back.
export const FETCH_SCRIPT = "let d='';process.stdin.on('data',(c)=>d+=c).on('end',async()=>{const q=JSON.parse(d);try{const r=await fetch(q.url,{method:q.method,headers:{...(q.body==null?{accept:'application/json'}:{accept:'application/json','content-type':'application/json'}),...(q.headers||{})},body:q.body??undefined,redirect:q.headers?'manual':'follow',signal:AbortSignal.timeout(30000)});process.stdout.write(JSON.stringify({status:r.status,text:await r.text()}))}catch(e){process.stdout.write(JSON.stringify({error:String(e.cause?.code??e.cause?.message??e.message),name:e.name}))}})";

/** Why an address can't be called, or null when it can: only http and https, and no password in it. */
export function addressProblem(url) {
  if (typeof url !== 'string' || !/^[\x00-\x20]*https?:\/\//i.test(url)) return 'the address should start with http:// or https://';
  let u;
  try { u = new URL(url); } catch { return "the address can't be read"; }
  return u.username || u.password ? "the address can't have a password in it" : null;
}

/** Why a service could not be reached, in words that are the same on every target ({ error: code, name } from fetch). */
export function unreachableReason(out) {
  if (out.name === 'TimeoutError' || out.name === 'AbortError') return 'no answer within 30 seconds';
  if (out.error === 'ECONNREFUSED') return 'nothing is answering there';
  if (out.error === 'ENOTFOUND' || out.error === 'EAI_AGAIN') return 'the address could not be found';
  if (/^(UND_ERR_SOCKET|ECONNRESET|EPIPE|terminated|other side closed)$/.test(out.error)) return 'the connection closed before the whole answer came';
  if (out.error === 'redirect count exceeded') return 'it redirected too many times';
  if (out.error === 'URL scheme must be a HTTP(S) scheme') return 'it redirected to an address that is not http or https';
  if (/CERT|TLS|SSL|SIGNATURE/.test(out.error)) return 'a secure connection could not be made';
  if (/^Z_|^ERR_.*(BROTLI|ZLIB)|incorrect header check/.test(out.error)) return 'the answer could not be read';
  if (/cannot have body/.test(out.error)) return "a GET call can't send a value here";
  if (out.error === 'bad port') return 'that port is not one Node calls';
  return out.error;
}

export const storeFile = (s) => `data/${s.py.toLowerCase()}.json`;
export { RecordVal };
