// The behaviour check: run a Python function before and after a change on inputs made from the function's own code,
// and say which answers changed. It is evidence of the kind "Tested", never a proof: it covers the inputs it tried.
//
// It RUNS the code (the file's top level and the function), so it is opt-in: thunder write --behaviour, the MCP
// tool's behaviour option, and the read/write benchmark. Each call has a time limit, and the whole run has one too.
//
// The inputs: for every number written in the function, the number and one either side (100 -> 99, 100, 101), the
// text it compares with, the numbers that changed first, and the usual edges (0, 1, -1, yes, no, nothing, a text and a
// list, each empty and with something in it). Every combination
// when there are few, otherwise a fixed sample, so the same code always gets the same inputs.

import { spawnSync } from 'node:child_process';

/**
 * Python 3.10 or newer: THUNDER_PYTHON, python3, or python. Its own small finder (not core/project.mjs), so the
 * site's MCP route can use this file without bundling the Core project builder and its runtime files.
 */
function findPython() {
  for (const cmd of [process.env.THUNDER_PYTHON, 'python3', 'python'].filter(Boolean)) {
    const r = spawnSync(cmd, ['-c', 'import sys; print("%d.%d" % sys.version_info[:2])'], { encoding: 'utf8' });
    if (r.status !== 0 || !r.stdout) continue;
    const [maj, min] = r.stdout.trim().split('.').map(Number);
    if (maj > 3 || (maj === 3 && min >= 10)) return { cmd, version: r.stdout.trim() };
    return { error: `the behaviour check needs Python 3.10 or newer, but "${cmd}" is Python ${r.stdout.trim()}` };
  }
  return { error: 'the behaviour check needs Python 3.10 or newer, and none was found (tried THUNDER_PYTHON, python3, python)' };
}

export const BEHAVIOUR_SCHEMA = 'thunder-behaviour-v1';
const MAX_INPUTS = 400;

/** The parameters of `def name(...)` in Python source, or null when there is no such top-level function. */
export function pythonParams(source, name) {
  const re = new RegExp(`^def\\s+${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\(`, 'm');
  const m = re.exec(source);
  if (!m) return null;
  let i = m.index + m[0].length, depth = 1, text = '', quote = '';
  for (; i < source.length && depth; i++) {
    const c = source[i];
    // A comment between the inputs is not an input, and a bracket or comma in a default text opens nothing.
    if (quote) { text += c === ',' ? ' ' : c; if (c === '\\') { i++; text += ' '; } else if (c === quote) quote = ''; continue; }
    if (c === '#') { while (i + 1 < source.length && source[i + 1] !== '\n') i++; continue; }
    if (c === '"' || c === "'") quote = c;
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    if (depth) text += c;
  }
  const parts = [];
  depth = 0; let cur = '';
  for (const c of text) {
    if ('([{'.includes(c)) depth++;
    if (')]}'.includes(c)) depth--;
    if (c === ',' && !depth) { parts.push(cur); cur = ''; } else cur += c;
  }
  parts.push(cur);
  const params = [];
  let byName = false; // after a bare *: given by name
  for (const raw of parts.map((p) => p.trim()).filter(Boolean)) {
    if (raw === '/') continue;
    if (raw === '*') { byName = true; continue; }
    if (raw.startsWith('*')) return { unsupported: `it takes ${raw.startsWith('**') ? 'named extras' : 'extra values'} (${raw})` };
    const pname = raw.split(/[:=]/)[0].trim();
    params.push({ name: pname, hasDefault: raw.includes('='), ...(byName ? { byName } : {}) });
  }
  return { params };
}

/** The body of a top-level Python function: its lines up to the next line at the left edge. */
export function pythonBody(source, name) {
  const lines = source.split('\n');
  const start = lines.findIndex((l) => new RegExp(`^def\\s+${name}\\s*\\(`).test(l));
  if (start < 0) return '';
  let end = start + 1;
  while (end < lines.length && (lines[end].trim() === '' || /^\s/.test(lines[end]))) end++;
  return lines.slice(start, end).join('\n');
}

// Strings, comments, and numbers of Python code, in one pass, so a number in a comment or a docstring is not one of the
// code's numbers. 1_000, 1e3, 0xFF, and .5 are numbers.
const LITERALS = /("""|''')[\s\S]*?\1|(["'])((?:\\.|(?!\2)[^\\\n])*)\2|#[^\n]*|(?<![\w.])(0[xX][\da-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|(?:\d[\d_]*(?:\.\d[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d+)?)(?![\w.])/g;

/** The numbers and texts written in Python code, in order: [{ num, decimals, text }] with num as a value, and strings. */
function literalsIn(code) {
  const nums = [], strs = [];
  for (const m of code.matchAll(LITERALS)) {
    if (m[4] !== undefined) {
      let value = Number(m[4].replace(/_/g, ''));
      if (!Number.isFinite(value)) continue;
      // A minus that belongs to the number (a < -10), not one between two values (a - 10).
      if (/(?:^|[^\w)\]\s'"])\s*-\s*$|\b(?:return|and|or|not|in|is|if|elif|else|while)\s*-\s*$/.test(code.slice(Math.max(0, m.index - 24), m.index))) value = -value;
      nums.push({ value, decimals: /e/i.test(m[4]) && !/^0x/i.test(m[4]) ? 0 : (m[4].split('.')[1] ?? '').replace(/_/g, '').length, isInt: Number.isInteger(value) && !m[4].includes('.') });
    } else if (m[2] !== undefined && !m[3].includes('\\')) strs.push(m[3]);
  }
  return { nums, strs };
}

/** The keys in `a` and `b` that are not there the same number of times: what a change added, removed, or replaced. */
function differing(a, b) {
  const count = new Map();
  for (const k of a) count.set(k, (count.get(k) ?? 0) + 1);
  for (const k of b) count.set(k, (count.get(k) ?? 0) - 1);
  return new Set([...count].filter(([, n]) => n).map(([k]) => k));
}

/**
 * The values to try, from the code of the function before and after (a number used only after counts too). The
 * numbers and texts that differ between the two come first and are always tried; `untried` counts the rest left out.
 */
export function probeValues(...bodies) { return valuesFrom(bodies, { maxNumbers: 6, maxTexts: 4 }); }

function valuesFrom(bodies, { maxNumbers, maxTexts }) {
  const lits = bodies.map(literalsIn);
  const diffNums = lits.length > 1 ? differing(lits[0].nums.map((n) => n.value), lits[1].nums.map((n) => n.value)) : new Set();
  const diffStrs = lits.length > 1 ? differing(lits[0].strs, lits[1].strs) : new Set();
  const first = (list, key, changed) => [...list.filter((x) => changed.has(key(x))), ...list.filter((x) => !changed.has(key(x)))];
  const once = (list, key) => [...new Map(list.map((x) => [key(x), x])).values()];
  const nums = once(first(lits.flatMap((l) => l.nums), (n) => n.value, diffNums), (n) => n.value);
  const strs = once(first(lits.flatMap((l) => l.strs), (x) => x, diffStrs), (x) => x).filter((x) => x.length <= 40 || diffStrs.has(x));
  const nTake = Math.max(maxNumbers, Math.min(diffNums.size, 12)), sTake = Math.max(maxTexts, Math.min(diffStrs.size, 12));
  const values = [];
  values.fromCode = new Set();
  values.untried = Math.max(0, nums.length - nTake) + Math.max(0, strs.length - sTake);
  const add = (v, fromCode = false) => { if (!values.some((x) => JSON.stringify(x) === JSON.stringify(v))) values.push(v); if (fromCode) values.fromCode.add(JSON.stringify(v)); };
  for (const { value: x, decimals, isInt } of nums.slice(0, nTake)) {
    const places = Math.min(Math.max(2, decimals), 12), step = 10 ** -places;
    if (isInt) { add(x - 1, true); add(x, true); add(x + 1, true); } else { add(x, true); add(Number((x - step).toFixed(places)), true); add(Number((x + step).toFixed(places)), true); }
  }
  for (const v of [0, 1, -1, true, false, null]) add(v);
  for (const t of strs.slice(0, sTake)) add(t);
  add('');
  add([]);
  return values;
}

/** The lines at the left edge of a file that keep a number or text under a name the function uses: LIMIT = 100. */
function keptNames(source, body) {
  return source.split(/\r?\n/).filter((l) => { const m = /^([A-Za-z_]\w*)\s*(?::[^=]*)?=\s*[-+.\d"']/.exec(l); return m && new RegExp(`\\b${m[1]}\\b`).test(body); }).join('\n');
}

/** What each input looks like in the code: compared with a number, compared with text, or used as a yes/no. */
export function inputKinds(body, params) {
  return Object.fromEntries(params.map((p) => {
    const n = p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${n}\\s*(?:[<>]=?|==|!=)\\s*-?\\d|-?\\d[\\d.]*\\s*(?:[<>]=?|==|!=)\\s*${n}\\b|\\b${n}\\s*[-+*/%]|[-+*/%]\\s*${n}\\b|\\b${n}\\s*[<>]=?\\s*[A-Za-z_]|[A-Za-z_]\\w*\\s*[<>]=?\\s*${n}\\b|range\\([^)]*\\b${n}\\b`).test(body)) return [p.name, 'number'];
    if (new RegExp(`\\b${n}\\s*(?:==|!=)\\s*["']|["']\\s*(?:==|!=)\\s*${n}\\b|\\b${n}\\s+(?:not\\s+)?in\\s*[(\\[{]\\s*["']`).test(body)) return [p.name, 'text'];
    if (new RegExp(`(?:\\bif|\\band|\\bor|\\bnot|\\belif)\\s+${n}\\s*(?::|\\band\\b|\\bor\\b|$)`, 'm').test(body)) return [p.name, 'bool'];
    return [p.name, null];
  }));
}

/**
 * The inputs to try, using what the code shows about each input: a number input gets the code's numbers and the
 * edges, a text input the code's text, a yes/no input yes, no, and nothing. Every combination of those (or a fixed
 * sample when there are too many), then each input once with every other kind of value, to catch changes in how odd
 * values are handled.
 */
export function typedInputs(params, values, kinds, { odd = true } = {}) {
  const pool = (k) => {
    if (k === 'number') return values.filter((v) => typeof v === 'number');
    if (k === 'text') return values.filter((v) => typeof v === 'string' || v === null);
    if (k === 'bool') return [true, false];
    return values;
  };
  const pools = params.map((p) => pool(kinds[p.name]));
  const key = (a) => JSON.stringify(a);
  const seen = new Set(), out = [];
  const push = (a) => { const k = key(a); if (!seen.has(k)) { seen.add(k); out.push(a); } };
  const total = pools.reduce((n, p) => n * p.length, 1);
  if (total <= MAX_INPUTS) {
    for (let k = 0; k < total; k++) { const args = []; let r = k; for (const p of pools) { args.push(p[r % p.length]); r = Math.floor(r / p.length); } push(args); }
  } else {
    let seed = 20261127;
    const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    for (let j = 0; j < params.length; j++) for (const v of pools[j]) push(pools.map((p, i) => (i === j ? v : p[0])));
    while (out.length < MAX_INPUTS) push(pools.map((p) => p[Math.floor(rand() * p.length)]));
  }
  // Odd values, one input at a time, the others at a typical value.
  if (odd) for (let j = 0; j < params.length; j++) for (const v of values) if (!pools[j].some((x) => key(x) === key(v))) push(pools.map((p, i) => (i === j ? v : p[0])));
  return out;
}

const HARNESS = String.raw`
import ast, contextlib, copy, difflib, io, json, os, re, signal, sys, tempfile, types
job = json.loads(sys.stdin.read())
folder = os.path.dirname(os.path.abspath(job["path"]))
# The file's own folder, so its imports of neighbouring modules work as they would for the program.
sys.path.insert(0, folder)
# The result goes to the real output; what the code or a program it starts writes there is kept apart, and compared.
real = os.dup(1)
caught = tempfile.TemporaryFile()
os.dup2(caught.fileno(), 1)
class TimeUp(BaseException):
    pass
def on_alarm(signum, frame):
    raise TimeUp()
if hasattr(signal, "SIGALRM"):
    signal.signal(signal.SIGALRM, on_alarm)
def limit(seconds):
    if hasattr(signal, "SIGALRM"):
        signal.setitimer(signal.ITIMER_REAL, seconds)
def unlimit():
    if hasattr(signal, "SIGALRM"):
        signal.setitimer(signal.ITIMER_REAL, 0)
SUBJECT = "thunder_behaviour_subject"
def canon(v, depth, marks):
    # A value as text that says what it holds, so two equal answers read the same: never a memory address.
    if v is None or type(v) in (bool, int, float, complex, str, bytes):
        return repr(v)
    if depth > 8:
        marks.append("deep")
        return "..."
    sub = lambda x: canon(x, depth + 1, marks)
    if type(v) is list:
        return "[" + ", ".join(sub(x) for x in v) + "]"
    if type(v) is tuple:
        return "(" + ", ".join(sub(x) for x in v) + ("," if len(v) == 1 else "") + ")"
    if type(v) in (set, frozenset):
        return ("set()" if not v else "{" + ", ".join(sorted(sub(x) for x in v)) + "}")
    if type(v) is dict:
        return "{" + ", ".join(sub(k) + ": " + sub(x) for k, x in v.items()) + "}"
    if isinstance(v, types.GeneratorType):
        out = []
        for x in v:
            if len(out) >= 50:
                marks.append("long")
                out.append("...")
                break
            out.append(sub(x))
        return "<gives " + ", ".join(out) + ">"
    cls = type(v)
    if not isinstance(v, type) and not callable(v) and hasattr(v, "__dict__") and not isinstance(v, (types.ModuleType, BaseException)) and (cls.__repr__ is object.__repr__ or cls.__module__ == SUBJECT):
        return cls.__name__ + "(" + ", ".join(k + "=" + sub(x) for k, x in vars(v).items()) + ")"
    text = repr(v)
    if re.search(r" at 0x[0-9a-fA-F]+", text) or (callable(v) and not isinstance(v, type)):
        marks.append("address")
        text = re.sub(r" at 0x[0-9a-fA-F]+", "", text)
    return text
def load(src):
    mod = types.ModuleType(SUBJECT)
    mod.__file__ = job["path"]
    sys.modules[SUBJECT] = mod
    out = io.StringIO()
    try:
        limit(5)
        with contextlib.redirect_stdout(out):
            exec(compile(src, job["path"], "exec"), mod.__dict__)
        unlimit()
    except BaseException as e:
        unlimit()
        return None, "%s: %s" % (type(e).__name__, e)
    fn = getattr(mod, job["name"], None)
    if not callable(fn):
        return None, "the file has no function named %s" % job["name"]
    return fn, None
reached = [False]
targets = {"before": None, "after": None}
def find_targets():
    # The lines of the statements that differ between the two versions of the function, on each side. None: the
    # difference is not one that can be followed line by line (its inputs, say), so reaching the function is enough.
    sides = {}
    for side in ("before", "after"):
        try:
            fns = [n for n in ast.parse(job[side]).body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name == job["name"]]
        except SyntaxError:
            return
        if not fns:
            return
        sides[side] = fns[-1]
    lines = {k: job[k].splitlines() for k in sides}
    part = {k: [l.strip() and l.rstrip() for l in lines[k][n.lineno - 1:n.end_lineno]] for k, n in sides.items()}
    changed = {"before": set(), "after": set()}
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, part["before"], part["after"], autojunk=False).get_opcodes():
        if tag != "equal":
            changed["before"].update(range(i1 + sides["before"].lineno, i2 + sides["before"].lineno))
            changed["after"].update(range(j1 + sides["after"].lineno, j2 + sides["after"].lineno))
    for side, fn in sides.items():
        doc = fn.body[0] if isinstance(fn.body[0], ast.Expr) and isinstance(fn.body[0].value, ast.Constant) else None
        skip = set(range(doc.lineno, doc.end_lineno + 1)) if doc else set()
        want, covered = set(), set()
        for n in ast.walk(fn):
            if n is fn or n is doc or not isinstance(n, (ast.stmt, ast.ExceptHandler)):
                continue
            body = getattr(n, "body", None)
            end = max(n.lineno, body[0].lineno - 1) if isinstance(body, list) and body and isinstance(body[0], ast.AST) else n.end_lineno
            span = set(range(n.lineno, end + 1))
            if span & changed[side]:
                want |= span
                covered |= span
        rest = {i for i in changed[side] - covered - skip if lines[side][i - 1].strip() and not lines[side][i - 1].strip().startswith("#")}
        if rest:
            targets["before"] = targets["after"] = None
            return
        targets[side] = want
    if not (targets["before"] or targets["after"]):
        targets["before"] = targets["after"] = None
def tracer(want):
    def on(frame, event, arg):
        if frame.f_code.co_filename != job["path"]:
            return None
        if event == "line" and frame.f_lineno in want:
            reached[0] = True
            sys.settrace(None)
            return None
        return on
    return on
def call(fn, args, side):
    out = io.StringIO()
    args = copy.deepcopy(args)
    given = [canon(a, 0, []) for a in args]
    n = len(args) - len(job["byName"])
    reached[0] = targets[side] is None
    os.ftruncate(caught.fileno(), 0)
    os.lseek(caught.fileno(), 0, 0)
    marks = []
    result = {}
    try:
        limit(1)
        try:
            with contextlib.redirect_stdout(out):
                if targets[side]:
                    sys.settrace(tracer(targets[side]))
                value = fn(*args[:n], **dict(zip(job["byName"], args[n:])))
                result["value"] = canon(value, 0, marks)
        finally:
            sys.settrace(None)
        unlimit()
    except TimeUp:
        result = {"error": "took longer than a second"}
    except BaseException as e:
        unlimit()
        result = {"error": re.sub(r" at 0x[0-9a-fA-F]+", "", "%s: %s" % (type(e).__name__, e))}
    unlimit()
    os.lseek(caught.fileno(), 0, 0)
    size = os.fstat(caught.fileno()).st_size
    result["printed"] = out.getvalue() + (os.read(caught.fileno(), min(size, 100000)).decode("utf-8", "replace") if size else "")
    try:
        left = [canon(a, 0, marks) for a in args]
        result["left"] = [[i, x] for i, x in enumerate(left) if x != given[i]]
    except BaseException:
        marks.append("left")
    if marks:
        result["opaque"] = True
    result["reached"] = reached[0]
    return result
find_targets()
result = {}
for side in ("before", "after"):
    known = set(sys.modules)
    fn, problem = load(job[side])
    if problem:
        result[side] = {"problem": problem}
    else:
        result[side] = {"results": [call(fn, list(a), side) for a in job["inputs"]]}
    # The other version starts with its neighbours freshly loaded, not with what this one left in them.
    for k in [k for k in sys.modules if k not in known or k == SUBJECT]:
        where = getattr(sys.modules[k], "__file__", None) or ""
        if k == SUBJECT or os.path.abspath(where).startswith(folder + os.sep):
            del sys.modules[k]
with os.fdopen(real, "w") as f:
    f.write(json.dumps(result))
`;

/** A JSON value as Python source (for argument lists): true -> True, null -> None. */
export const pyLiteral = (v) => (v === null ? 'None' : v === true ? 'True' : v === false ? 'False' : Array.isArray(v) ? `[${v.map(pyLiteral).join(', ')}]` : typeof v === 'string' ? JSON.stringify(v) : String(v));

/**
 * Argument lists (Python source) for a function, made from its code: typed inputs only, no odd values, because a
 * round trip compares like with like. [] when an input's kind cannot be told from the code.
 */
export function generatedArgs(source, name, { max = 120 } = {}) {
  const sig = pythonParams(source, name);
  if (!sig || sig.unsupported) return [];
  const body = pythonBody(source, name);
  const kinds = inputKinds(body, sig.params);
  if (sig.params.some((p) => !kinds[p.name])) return [];
  return typedInputs(sig.params, probeValues(body), kinds, { odd: false }).slice(0, max).map((a) => a.map(pyLiteral).join(', '));
}

const show = (v) => (v === null ? 'None' : v === true ? 'True' : v === false ? 'False' : typeof v === 'string' ? JSON.stringify(v) : Array.isArray(v) ? `[${v.map(show).join(', ')}]` : String(v));
const outcome = (r, params = []) => `${r.error ? `error (${r.error})` : r.value}${r.printed ? ` and printed ${JSON.stringify(r.printed.trimEnd())}` : ''}${r.left?.length ? ` and leaves ${r.left.map(([i, v]) => `${params[i]?.name ?? `input ${i + 1}`} as ${v}`).join(', ')}` : ''}`;

/** Where `def name(` is at the left edge of the file: its 1-based lines. */
const topLevelDefs = (source, name) => source.split('\n').flatMap((l, i) => (new RegExp(`^def\\s+${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\(`).test(l) ? [i + 1] : []));

/**
 * Run `name` from `path` before and after a change on inputs made from its code. `line`: where the changed function
 * is in `after` (or `within`: a line inside it), so a method is never checked by running another function that has its name.
 * Returns { schema, status: 'same' | 'changed' | 'broken' | 'not-run', function, inputs, compared, changes, says, note?, reason? }.
 * 'same' is said only when an input that gave an answer (not the same failure on both sides) reached the changed code.
 */
export function behaviourCheck({ path, name, before, after, line = null, within = null, python = null, timeoutMs = 60000 }) {
  const base = { schema: BEHAVIOUR_SCHEMA, function: `${path}#${name}`, inputs: 0, changes: [] };
  const notRun = (reason, says = `Behaviour not checked: ${reason}.`) => ({ ...base, status: 'not-run', reason, says });
  if (!/\.py$/.test(path)) return { ...base, status: 'not-run', reason: 'the behaviour check runs Python functions only for now', says: `Behaviour not checked: ${path} is not Python (the behaviour check runs Python only for now).` };
  const sig = pythonParams(after, name) ?? pythonParams(before, name);
  if (!sig) return { ...base, status: 'not-run', reason: `${name} is not a top-level function (methods need an object to run on)`, says: `Behaviour not checked: ${name} is not a top-level function.` };
  if (sig.unsupported) return { ...base, status: 'not-run', reason: sig.unsupported, says: `Behaviour not checked: ${name} ${sig.unsupported}.` };
  const defs = topLevelDefs(after, name);
  if (defs.length > 1 || topLevelDefs(before, name).length > 1) return notRun(`${name} is defined more than once in this file`);
  if (line != null && defs.length) {
    const between = after.split('\n').slice(line - 1, defs[0] - 1);
    const decorated = line < defs[0] && /^@/.test(between[0] ?? '') && !between.some((l) => /^\s*(?:async\s+)?(?:def|class)\b/.test(l));
    if (line !== defs[0] && !decorated) return notRun(`the changed ${name} is not the top-level function ${name} (methods need an object to run on)`);
  }
  if (within != null && defs.length && !(within >= defs[0] && within < defs[0] + pythonBody(after, name).split('\n').length)) return notRun(`the changed ${name} is not the top-level function ${name} (methods need an object to run on)`);
  const py = python ?? findPython();
  if (py.error) return { ...base, status: 'not-run', reason: py.error, says: `Behaviour not checked: ${py.error}` };
  const bodies = [before, after].map((src) => { const b = pythonBody(src, name); return `${b}\n${keptNames(src, b)}`; });
  const values = valuesFrom(bodies, { maxNumbers: 10, maxTexts: 8 });
  // Something in it: an empty text or list gives the same answer whatever the code does with it.
  for (const v of ['one Two', [1, 2]]) values.push(v);
  const body = pythonBody(after, name) || pythonBody(before, name);
  const kind = inputKinds(body, sig.params);
  const inputs = typedInputs(sig.params, values, kind);
  const byName = sig.params.filter((p) => p.byName).map((p) => p.name);
  const run = spawnSync(py.cmd, ['-I', '-c', HARNESS], { input: JSON.stringify({ path, name, before, after, inputs, byName }), encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
  if (run.error || run.status !== 0) return { ...base, status: 'not-run', reason: run.error ? `the run stopped: ${run.error.message}` : `Python failed: ${(run.stderr || '').trim().split('\n').pop()}`, says: 'Behaviour not checked: the run did not finish.' };
  let res;
  try { res = JSON.parse(run.stdout); } catch { return notRun('the code ended the run itself, so there is no answer to compare'); }
  // A fault both versions have (a missing package, say) is not a fault of the change.
  if (res.before.problem) return notRun(`the original file does not load: ${res.before.problem}`, `Behaviour not checked: the original file does not load (${res.before.problem}).`);
  if (res.after.problem) return { ...base, status: 'broken', inputs: 0, reason: res.after.problem, says: `Behaviour: the changed file does not load: ${res.after.problem}.` };
  const changes = [];
  let failed = 0, opaque = 0, compared = 0, reached = 0, sameError = null;
  inputs.forEach((args, i) => {
    const b = res.before.results[i], a = res.after.results[i];
    const was = outcome(b, sig.params), now = outcome(a, sig.params);
    if (was !== now) { compared++; changes.push({ inputs: Object.fromEntries(sig.params.map((p, j) => [p.name, args[j]])), before: was, after: now }); return; }
    if (b.error && a.error) { failed++; sameError ??= a.error; return; }
    if (b.opaque || a.opaque) { opaque++; return; }
    compared++;
    if (b.reached || a.reached) reached++;
  });
  if (!changes.length && !reached) {
    const why = !compared && failed ? `every input made from its code failed the same way before and after (${sameError})${opaque ? ', or gave an answer that cannot be compared' : ''}`
      : !compared ? 'its answers cannot be compared' : 'no input made from its code reached the changed code and gave an answer';
    return notRun(`${why}; use --test`, `Behaviour not checked: ${why}. Run your own tests.`);
  }
  // The example shown first: the change whose inputs look most like real ones (the code's own numbers, yes/no).
  const fits = (pname, v) => (kind[pname] === 'bool' ? typeof v === 'boolean' : kind[pname] === 'text' ? typeof v === 'string' && v !== '' : kind[pname] === 'number' ? typeof v === 'number' && values.fromCode.has(JSON.stringify(v)) : values.fromCode.has(JSON.stringify(v)) || typeof v === 'boolean');
  const likeReal = (c) => Object.entries(c.inputs).filter(([k, v]) => fits(k, v)).length;
  changes.sort((x, y) => likeReal(y) - likeReal(x));
  const said = (c) => `${sig.params.length ? sig.params.map((p) => `${p.name} ${show(c.inputs[p.name])}`).join(', ') : 'no inputs'}: before ${c.before}, after ${c.after}`;
  const limits = [failed ? `${failed} failed the same way both times` : '', opaque ? `${opaque} gave an answer that cannot be compared` : '', values.untried ? `${values.untried} of the numbers and texts in the code were not tried` : ''].filter(Boolean);
  const note = limits.join('; ');
  const says = changes.length
    ? `Behaviour: ran ${name} before and after on ${inputs.length} inputs made from its code; ${changes.length} gave a different answer, e.g. ${said(changes[0])}.`
    : `Behaviour: ran ${name} before and after on ${inputs.length} inputs made from its code; ${compared === inputs.length ? 'every answer is the same' : `${compared} gave an answer, the same both times`}${note ? ` (${note})` : ''}.`;
  return { ...base, status: changes.length ? 'changed' : 'same', inputs: inputs.length, compared, ...(note ? { note } : {}), changes, says, example: changes[0] ? said(changes[0]) : null, examples: changes.slice(0, 5).map(said) };
}
