// What a Thunder™ Core program offers other services and asks of them, for Thunder Trace: its endpoints (routes) and
// its calls to other services ("the answer from GET …", requests), in the shape serviceFacts gives for other
// languages. Read from the checked program; nothing is run. Browser-safe.
//
// One thing other languages don't have: each route carries what it reaches (`reach`): the lines of every rule it
// uses, all the way down (helpers, kept values, data types and their Never rules). So a changed kept value on line 29
// is a change to POST /orders/{number}/refunds on line 84, through decide refund, and Trace can say who calls it.

import { coreSide, reach, isCoreProgram } from './core-rules.mjs';
import { routeSegs, requestTarget } from './system.mjs';


/** { routes, requests, unknown, files } for the Core programs among `files` ([{ path, source }]). Other files are ignored. */
export function coreServiceFacts(files) {
  const core = (files ?? []).filter((f) => f && isCoreProgram(f.path, f.source));
  if (!core.length) return { routes: [], requests: [], unknown: [], files: 0 };
  const s = coreSide(core);
  const routes = [], requests = [], unknown = [];
  const at = (u, line) => ({ member: u.id, label: u.subject, file: u.file, line: line ?? u.line, lines: [u.line, u.end] });
  for (const u of s.units.values()) {
    if (u.kind === 'endpoint') {
      const { method, path } = u.node.endpoint;
      // What it reaches, as line ranges in each file, with the rule each range belongs to.
      const reached = [...reach(s, u.id)].map((id) => s.units.get(id)).filter(Boolean).map((x) => ({ file: x.file, lines: [x.line, x.end], subject: x.subject }));
      routes.push({ method, path, segs: routeSegs(path), ...at(u), reach: reached });
    }
    if (u.kind !== 'function' && u.kind !== 'endpoint' && u.kind !== 'main') continue;
    for (const call of httpCallsIn(u.node)) {
      const t = call.url?.k === 'str' ? requestTarget({ kind: 'template', parts: call.url.parts.map((p) => (typeof p === 'string' ? p : {})) }) : null;
      // signsIn: the call sends a secret (using key): 'bearer', or the header it goes in. Never the secret itself.
      if (t) requests.push({ method: call.method, path: t.path, segs: t.segs, base: t.base, ...(call.using ? { signsIn: call.using.header ?? 'bearer' } : {}), ...at(u, call.line) });
      else unknown.push({ ...at(u, call.line), call: `${call.method} request`, why: call.url?.k === 'str' ? 'the address is not a full URL written in the code' : 'computed URL: the address is worked out when it runs' });
    }
  }
  return { routes, requests, unknown, files: core.length };
}

function httpCallsIn(node) {
  const out = [], seen = new Set();
  const walk = (x) => {
    if (!x || typeof x !== 'object' || seen.has(x)) return;
    seen.add(x);
    if (Array.isArray(x)) { for (const y of x) walk(y); return; }
    if (x.k === 'httpCall') out.push(x);
    for (const [k, v] of Object.entries(x)) if (k !== 'type' && k !== 'ref' && k !== 'record' && k !== 'records') walk(v);
  };
  walk(node);
  return out;
}

