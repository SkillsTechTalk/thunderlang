// A small, fixed set of Python programs for the translation check, each with the inputs it is run on. Unlike the
// random programs (make.mjs), every one is here for a reason: a place where a translation can read the words and miss
// the meaning. Each is run in Python and as its Core, and four things are compared apart: the value given back (with
// its kind: yes/no, whole number, decimal, text), what was printed, whether it stopped, and the list it was given
// afterwards. A program is counted once, as not valid, refused, different, or the same; one that is the same but
// says what it takes for granted is also counted as qualified.
import { codeToCore } from '../../src/core/from-code.mjs';
import { verifyRoundTrip, sameValue, samePrinted } from '../../src/core/round-trip.mjs';

/** The seed the amounts below are made from. A failure names it, the program and the first input that differs. */
export const SEED = 20261220;
function numbers(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const fn = (params, body) => `def f(${params}):\n${body.split('\n').map((l) => `    ${l}`).join('\n')}\n`;
/** After f has run, the list it was given: what it changed, apart from what it gave back. */
const after = (params) => `\ndef f_after(${params}):\n    f(${params})\n    return ${params.split(',')[0].trim()}\n`;

/** The programs: { family, source, inputs, expect } with expect 'same', 'refused', 'not valid', or 'outside' (see below). */
export function corpus(seed = SEED) {
  const next = numbers(seed), out = [], add = (family, source, inputs, expect = 'same', o = {}) => out.push({ family, source, inputs, expect, ...o });
  // ── positions: a value that says where to start, where to stop, or how many ──
  add('positions', fn('xs, v, start', 'return v in xs[start:]'), ['[42, 7], 42, 0', '[42, 7], 42, 1', '[42, 7], 42, 2', '[42, 7], 42, 9', '[], 42, 0', '[7, 42, 7], 7, 2']);
  // (Outside what the translation takes for granted, and it says so: a start below 0. Nothing else may differ.)
  add('positions', fn('xs, v, start', 'return v in xs[start:]'), ['[42, 7, 1], 42, -1', '[42, 7, 1], 42, -2'], 'outside', { says: /slice positions are 0 or more/, only: 'value' });
  add('positions', fn('s, n', 'return s.count("b", n)'), ['"abcabc", 2'], 'refused');
  add('positions', fn('s, n', 'return s.startswith("b", n)'), ['"abc", 1'], 'refused');
  add('positions', fn('s', 'return int(s, 16)'), ['"10"'], 'refused');
  add('positions', fn('s', 'return int(s)'), ['"10"', '"-7"', '"0"']);
  add('positions', fn('xs, n', 'return [i for i, x in enumerate(xs, n)]'), ['[5, 6], 0', '[5, 6], 1', '[5, 6], -3', '[], 4']);
  add('positions', fn('xs, n', 'return sum(xs, n)'), ['[1, 2], 0', '[1, 2], 10', '[], -4']);
  add('positions', fn('n', 'return list(range(0, n, 3))'), ['0', '1', '7', '9']);
  add('positions', fn('s, n', 'return s[:n] + "|" + s[n:]'), ['"VIP123", 0', '"VIP123", 3', '"VIP123", 6', '"VIP123", 40', '"", 2']);
  // ── precedence: which part is worked out first ──
  for (const body of ['a + b * c', '(a + b) * c', 'a - b - c', 'a - (b - c)', '-a ** 2', '(-a) ** 2', 'a // b * c', 'a * b // c', 'a % b + c', '-a // b']) add('precedence', fn('a, b, c', `return ${body}`), ['2, 3, 4', '7, 2, 3', '-7, 2, 3', '0, 5, 1', '9, 4, 2']);
  for (const body of ['not a == b', 'not (a == b)', '(not a) == b', 'a or b and c', '(a or b) and c', 'not a or b', 'not (a or b)', 'a == b == c', 'a != b or c']) add('precedence', fn('a, b, c', `return ${body}`), ['True, True, False', 'True, False, False', 'False, False, True', 'False, True, True', 'False, False, False']);
  // ── kinds: the same words as a yes/no value, a number, or text ──
  for (const body of ['n > 10', '"true" if n > 10 else "false"', '1 if n > 10 else 0', 'n / 4', 'n // 4', 'str(n)', 'n == 10', '"10" == str(n)', 'float(n)']) add('kinds', fn('n', `return ${body}`), ['9', '10', '11', '0', '-3']);
  add('kinds', fn('n', 'return [n > 10, str(n > 10)]'), ['11'], 'refused'); // (Python writes True, Core writes yes: not the same text)
  // ── lookups: what a missing key gives ──
  for (const body of ['m.get(k, 0)', 'm.get(k)', 'm[k] if k in m else -1', 'm.get(k, "none")', 'm.get(k, 0) + 1', 'k in m', 'len(m)']) add('lookups', fn('m: dict[str, int], k: str', `return ${body}`), ['{"a": 1, "b": 0}, "a"', '{"a": 1, "b": 0}, "b"', '{"a": 1, "b": 0}, "zz"', '{}, "a"']);
  // ── amounts: money in cents, on each side of a limit ──
  for (let i = 0; i < 4; i++) {
    const limit = 100 * (1 + Math.floor(next() * 200)) + (i % 2 ? 0 : Math.floor(next() * 100)), fee = 1 + Math.floor(next() * 998), near = [limit - 1, limit, limit + 1, 0, limit * 2].map(String);
    for (const op of ['>=', '>', '<=', '<']) add('amounts', fn('total', `return 0 if total ${op} ${limit} else ${fee}`), near);
    add('amounts', fn('total', `if total >= ${limit}:\n    print("free")\n    return total\nprint("paid")\nreturn total + ${fee}`), near);
  }
  // ── changes: the list a function was given, afterwards ──
  for (const body of ['xs.append(v)\nreturn len(xs)', 'xs.insert(0, v)\nreturn xs[0]', 'xs.sort(reverse=True)\nreturn v', 'xs.extend([v, v])\nreturn len(xs)', 'ys = sorted(xs)\nreturn ys[0] if ys else v', 'xs.reverse()\nreturn v']) add('changes', fn('xs, v', body) + after('xs, v'), ['[3, 1, 2], 9', '[], 4', '[5], 5'], 'same', { changes: true });
  // ── stops: an error in both, never an answer in one ──
  add('stops', fn('a, b', 'return a // b'), ['7, 2', '7, 0', '-7, 2']);
  add('stops', fn('m: dict[str, int], k: str', 'return m[k]'), ['{"a": 1}, "a"', '{"a": 1}, "zz"']);
  // (Nothing says what m is, so it is read as a list, and the translation says so: given a map, the Core stops.)
  add('stops', fn('m, k', 'return m[k]'), ['{"a": 1}, "a"'], 'outside', { says: /m is a list/, only: 'stops' });
  add('stops', fn('s', 'return int(s) + 1'), ['"41"', '"x"']);
  add('stops', fn('xs', 'return max(xs)'), ['[3, 9]', '[]']);
  add('not valid', 'def f(:\n    return 1\n', [''], 'not valid');
  return out;
}

/**
 * One program checked: { is, family, source, assumes, cases } with `is` one of 'not valid', 'refused', 'different',
 * 'same'; each case says what differs among value, printed, stops and changes (an empty list: nothing).
 */
export function checkOne(p) {
  let r; try { r = codeToCore(p.source, 'python'); } catch (e) { return { ...p, is: 'not valid', why: String(e.message ?? e) }; }
  const missing = [...r.functions.flatMap((f) => f.notTranslated), ...r.module.notTranslated], assumes = r.functions.flatMap((f) => f.assumptions).map((a) => a.says);
  if (!r.functions.length) return { ...p, is: 'not valid', why: 'no function was read' };
  if (missing.length) return { ...p, is: 'refused', why: missing.map((m) => `line ${m.line}: ${m.why}`), assumes };
  const run = (name, inputs) => verifyRoundTrip({ python: p.source, core: r.core, name, coreFunction: r.functions.find((f) => f.name === name)?.coreName, inputs });
  const main = run('f', p.inputs); if (!main.ran) return { ...p, is: 'not valid', why: main.error, core: r.core };
  const then = p.changes ? run('f_after', p.inputs) : null; if (then && !then.ran) return { ...p, is: 'not valid', why: then.error, core: r.core };
  const cases = main.cases.map((c, i) => ({ input: c.input, differs: differences(c, then?.cases[i]), approximate: c.tolerance, python: c.python, core: c.core }));
  return { ...p, is: cases.some((c) => c.differs.length) ? 'different' : 'same', qualified: assumes.length > 0, assumes, cases, core: r.core };
}
/** What differs between the original and the Core on one input: any of 'value', 'printed', 'stops', 'changes'. */
export function differences(c, then = null) {
  const out = [];
  if ((c.python.error == null) !== (c.core.error == null)) out.push('stops');
  else if (!sameValue(c.python.value, c.core.value).same) out.push('value');
  if (!samePrinted(c.python.printed, c.core.printed).same) out.push('printed');
  if (then && !sameValue(then.python.value, then.core.value).same) out.push('changes');
  return out;
}
/** The whole corpus: counts of each outcome, and every program that did not do what it is here to do. */
export function checkCorpus(seed = SEED) {
  const done = corpus(seed).map(checkOne), count = { programs: done.length, 'not valid': 0, refused: 0, same: 0, different: 0, qualified: 0, outside: 0 };
  const unexpected = [];
  for (const d of done) {
    count[d.is]++; if (d.is === 'same' && d.qualified) count.qualified++;
    // 'outside': a difference is expected, of one kind only, and only where the translation names what it takes for granted.
    const outside = d.expect === 'outside' && d.is === 'different' && d.assumes.some((a) => d.says.test(a)) && d.cases.every((c) => c.differs.every((x) => x === d.only));
    if (outside) { count.outside++; continue; }
    if (d.is !== d.expect) { const first = d.cases?.find((c) => c.differs.length); unexpected.push(`seed ${seed}, ${d.family}: expected ${d.expect}, was ${d.is}${first ? ` (${first.differs.join(', ')} on f(${first.input}): Python ${JSON.stringify(first.python)}, Core ${JSON.stringify(first.core)})` : d.why ? ` (${[].concat(d.why).join('; ')})` : ''}\n${d.source}${d.core ? `── Core\n${d.core}` : ''}`); }
  }
  return { seed, count, unexpected, done };
}
