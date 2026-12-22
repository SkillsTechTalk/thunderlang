// What a Core program assumes, said short enough to read next to the program. The full reason (why the original
// language could differ) stays in --json; the program itself carries only the claim: "items is a list".

/** One assumption's claim, without the reason: parentheses and a "; …" explanation are left out. */
export function briefAssumption(says) {
  let s = String(says);
  // ("score and 90 are numbers when compared with >=": a written number is one; only the other side is assumed.)
  const cmp = /^(.+?) and (.+?) are numbers when compared with \S+$/.exec(s);
  if (cmp) {
    const lit = (t) => /^-?\d[\d_.]*$/.test(t);
    if (lit(cmp[2]) && !lit(cmp[1])) return `${cmp[1]} is a number`;
    if (lit(cmp[1]) && !lit(cmp[2])) return `${cmp[2]} is a number`;
    return `${cmp[1]} and ${cmp[2]} are numbers`;
  }
  for (let i = 0; i < 3; i++) s = s.replace(/\s*\([^()]*\)/g, '');
  return s.replace(/;\s.*$/, '').trim();
}

/**
 * Each function with `conditional` said: it is printed exactly, and only while what it assumes holds (true for the
 * inputs it assumes, not checked for any other). A function with nothing assumed, or one not exact, is not conditional.
 */
export const withConditions = (functions) => functions.map((f) => ({ ...f, conditional: !!f.exact && (f.assumptions?.length ?? 0) > 0 }));

/** A function's assumptions as one Core comment line: `# assumes: items is a list; score is a number`. */
export function assumesLine(assumptions, indent = '  ') {
  const said = [...new Set(assumptions.map((a) => briefAssumption(a.says)))];
  return said.length ? [`${indent}# assumes: ${said.join('; ')}`] : [];
}

/**
 * What a function assumes reaches whoever calls it: a function that calls a conditional one is exact only while that
 * one's assumptions hold, so it is conditional too, and says which function it depends on and what that one assumes.
 * The calls are read from the Core itself (a function's name in the steps of another), so a method is found whatever
 * the object is called. The steps at the top of the file are a caller as well: `module.assumptions` gets the same.
 * Gives back { functions, module }. An inherited assumption carries `inherited: <the function it comes from>`.
 */
export function withInherited(functions, module, core) {
  const named = functions.filter((f) => f.coreName), bodies = new Map(), top = [];
  const header = (l) => /^To (.+?)(?: with .*)?:\s*$/.exec(l)?.[1] ?? null;
  const bare = (l) => l.replace(/ {2}#@\d+$/, '').replace(/^\s*#.*$/, '').replace(/ {2,}#\s.*$/, '');
  // (Longest names first, so "Stack push" is found before "push".)
  const byLength = [...named].sort((a, b) => b.coreName.length - a.coreName.length);
  const to = (text) => named.find((f) => text === `make ${f.coreName}` || text === f.coreName) ?? named.find((f) => text.startsWith(`${f.coreName} with `) || text.startsWith(`make ${f.coreName} with `)) ?? null;
  let current = null, inBlock = false;
  for (const raw of String(core ?? '').split('\n')) {
    const l = bare(raw);
    if (!l.trim()) continue;
    if (!/^\s/.test(l)) {
      const h = header(l), f = h === null ? null : to(h) ?? named.find((x) => h === x.coreName);
      inBlock = /:\s*$/.test(l) && h === null && /^(?:An?|The) .* has:\s*$/.test(l);
      current = h === null ? null : f ?? {};
      if (h === null && !inBlock) top.push(l);
      continue;
    }
    if (current) (bodies.get(current) ?? bodies.set(current, []).get(current)).push(l); else if (!inBlock) top.push(l);
  }
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const callsIn = (lines, self) => {
    let text = lines.join('\n'); const out = new Set();
    for (const g of byLength) { if (g === self) continue; const re = new RegExp(`(?<![\\w'])${esc(g.coreName)}(?![\\w])`, 'g'); if (re.test(text)) { out.add(g); text = text.replace(re, ' '); } }
    return out;
  };
  const calls = new Map(functions.map((f) => [f, f.exact && bodies.has(f) ? callsIn(bodies.get(f), f) : new Set()]));
  const topCalls = module?.steps ? callsIn(top, null) : new Set();
  const cond = new Set(functions.filter((f) => f.exact && (f.assumptions?.length ?? 0) > 0));
  for (let more = true; more;) { more = false; for (const f of functions) if (f.exact && !cond.has(f) && [...calls.get(f)].some((g) => cond.has(g))) { cond.add(f); more = true; } }
  // The reason is the first function down the chain that assumes something itself: "through pick: xs is a list".
  const reason = (g, seen = new Set([g])) => {
    const own = [...new Set((g.assumptions ?? []).filter((a) => !a.inherited).map((a) => briefAssumption(a.says)))];
    if (own.length) return own.slice(0, 3).join('; ') + (own.length > 3 ? '; …' : '');
    const next = [...(calls.get(g) ?? [])].find((h) => cond.has(h) && !seen.has(h));
    return next ? `through ${next.name}: ${reason(next, seen.add(next))}` : 'what the functions it calls assume';
  };
  const inherit = (line, gs, who = null) => [...gs].filter((g) => cond.has(g)).map((g) => ({ line, says: `${line === null && who === null ? 'the lines at the top of the file call' : 'it calls'} ${g.name}, which is exact only while what ${g.name} assumes holds (${reason(g)})`, inherited: g.name }));
  const out = functions.map((f) => { const more = f.exact ? inherit(f.line ?? null, calls.get(f), f) : []; return more.length ? { ...f, assumptions: [...(f.assumptions ?? []), ...more] } : f; });
  const topMore = inherit(null, topCalls);
  return { functions: withConditions(out), module: topMore.length ? { ...module, assumptions: [...(module.assumptions ?? []), ...topMore] } : module };
}
