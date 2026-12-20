// Seeded samples of decision properties. A passing run says only what happened on the inputs tried.
import { evaluateDecision } from './runtime.mjs';
import { compileExpr, parseExpr, tokenize } from './expr.mjs';

const DEFAULT_MIN = 0, DEFAULT_MAX = 1000;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Narrow the sampling window only from definite conjuncts. The full predicate still checks every
// candidate, including during shrinking. Neither side of an "or" is a bound on its own.
function boundsFor(tree, name, where) {
  let min = -Infinity, max = Infinity;
  function narrow(n) {
    if (n?.k === 'and') { narrow(n.a); narrow(n.b); return; }
    if (n?.k !== 'cmp' || n.op === '!=') return;
    const flip = n.b.k === 'ref';
    const [x, y] = flip ? [n.b, n.a] : [n.a, n.b];
    if (x.k !== 'ref') return;
    const value = y.k === 'lit' ? y.v : y.k === 'neg' && y.a.k === 'lit' ? -y.a.v : null;
    if (!Number.isSafeInteger(value)) return;
    const op = flip ? ({ '>': '<', '<': '>', '>=': '<=', '<=': '>=', '==': '==' })[n.op] : n.op;
    if (op === '==' || op === '>=' || op === '>') min = Math.max(min, value + (op === '>' ? 1 : 0));
    if (op === '==' || op === '<=' || op === '<') max = Math.min(max, value - (op === '<' ? 1 : 0));
  }
  narrow(tree);
  if (min > max) throw new Error(`unsatisfiable constraint for "${name}": ${where}`);
  if (min === -Infinity) min = max < DEFAULT_MIN ? Math.max(Number.MIN_SAFE_INTEGER, max - DEFAULT_MAX) : DEFAULT_MIN;
  if (max === Infinity) max = min > DEFAULT_MAX ? Math.min(Number.MAX_SAFE_INTEGER, min + DEFAULT_MAX) : DEFAULT_MAX;
  if (![min, max, max - min].every(Number.isSafeInteger)) throw new Error(`use a narrower safe integer range in where for "${name}"`);
  return { min, max };
}

function generator({ name, type, where }) {
  const bool = /^(bool|boolean)$/i.test(type);
  if (!bool && !/^(int|integer|number)$/i.test(type)) throw new Error(`unsupported generator type "${type}" for "${name}"`);
  try {
    // A variable's local constraint sees only its own value. Unbound names evaluate as enum strings
    // in the general decision evaluator, which would turn a misspelled condition into a truthy value.
    const edges = new Set();
    for (const t of tokenize(where)) {
      if (t.t === 'id' && t.v !== name) throw new Error(`unexpected name "${t.v}"`);
      if (t.t === 'num') {
        if (!Number.isSafeInteger(t.v)) throw new Error('expected a safe integer');
        for (const n of [t.v, -t.v]) for (const near of [n - 1, n, n + 1]) {
          if (Number.isSafeInteger(near) && edges.size < 96) edges.add(near);
        }
      }
    }
    const predicate = where == null ? () => true : compileExpr(where);
    const { min, max } = bool ? {} : boundsFor(where == null ? null : parseExpr(where), name, where);
    const accepts = (val) => predicate({ [name]: val }) === true;
    // A disjunction can put every valid sample outside the default window.
    // Keep only actual satisfying points, including negative and isolated values.
    const alternatives = bool ? [] : [...edges].filter(accepts);
    const draw = (rnd) => {
      for (let i = 0; i < 50; i++) {
        const val = bool ? rnd() < 0.5 : min + Math.floor(rnd() * (max - min + 1));
        if (accepts(val)) return val;
      }
      if (alternatives.length) return alternatives[Math.floor(rnd() * alternatives.length)];
      throw new Error(`could not sample "${name}" satisfying where ${where} in 50 attempts`);
    };
    return { name, min, accepts, draw };
  } catch (e) { throw new Error(`where for "${name}": ${e.message}`); }
}

function assertion(text, dec) {
  const m = text.match(/^(result|matchedRule|rule)\s*(==|!=)\s*(.+)$/);
  const field = m?.[1] === 'result' ? 'result' : 'matched';
  // Permit multi-word labels actually returned by the decision, but never interpret extra operators
  // as literal text: e.g. "result !== Yes" must not become "result != (= Yes)".
  const label = m?.[3];
  const known = field === 'result' ? dec.default === label || dec.rules.some((r) => r.result === label)
    : (label === 'default' && dec.default != null) || dec.rules.some((r, i) => (r.name ?? `rule ${i + 1}`) === label);
  // A misspelled exclusion such as "result != Dney" would pass on every input.
  if (!m || (!known && (m[2] === '!=' || !/^[\w.-]+$/.test(m[3])))) throw new Error(`unsupported expect assertion: ${text}`);
  return { text, field, op: m[2], expected: m[3] };
}

function violation(dec, expects, inputs, ast) {
  const run = evaluateDecision(dec, inputs, { ast });
  if (!run.ok) throw new Error('a decision condition failed to evaluate');
  if (run.undecided || run.result == null) throw new Error('decision produced no result');
  for (const { text, field, op, expected } of expects) {
    if ((String(run[field]) === expected) !== (op === '==')) return { expect: text, actual: run[field] };
  }
  return null;
}

// Try to reduce a witness, retaining its violated assertion and every constraint. Disjoint domains
// and non-monotonic rules need not have a globally minimal witness.
function shrink(vars, dec, expects, sample, failure, ast) {
  const inputs = { ...sample };
  for (const { name, min, accepts } of vars) {
    if (min == null || inputs[name] < min || !Number.isSafeInteger(inputs[name] - min)) continue;
    const fails = (val) => accepts(val) && violation(dec, expects, { ...inputs, [name]: val }, ast)?.expect === failure.expect;
    if (fails(min)) { inputs[name] = min; continue; }
    let lo = min, hi = inputs[name];
    while (hi - lo > 1) {
      const mid = lo + Math.floor((hi - lo) / 2);
      if (fails(mid)) hi = mid; else lo = mid;
    }
    inputs[name] = hi;
  }
  return { inputs, ...violation(dec, expects, inputs, ast) };
}

export function runProperties(ast, { cases = 100, seed = 424242 } = {}) {
  const results = (ast.properties || []).map((prop) => {
    const report = { property: prop.name, ok: false, cases: 0, seed };
    try {
      if (prop.propertyIssues?.length) throw new Error(prop.propertyIssues[0]);
      if (!Number.isInteger(cases) || cases < 1 || cases > 100000) throw new Error('use 1 to 100000 cases');
      const matches = (ast.decisions || []).filter((d) => d.name === prop.decide);
      if (!matches.length) throw new Error(prop.decide ? `no decision named "${prop.decide}"` : 'property has no `decide <Decision>`');
      if (matches.length > 1) throw new Error(`ambiguous decision "${prop.decide}"`);
      const dec = matches[0];
      if (dec.decisionIssues?.length) throw new Error(dec.decisionIssues[0]);
      if (dec.rules.some((r) => !r.when || r.result == null)) throw new Error('each rule needs a condition and result');
      if (!prop.expects.length) throw new Error('property needs an expect assertion');
      const expects = prop.expects.map((text) => assertion(text, dec));
      const names = new Set(prop.vars.map((v) => v.name));
      if (!names.size || names.size !== prop.vars.length || (dec.inputs?.length &&
          (names.size !== dec.inputs.length || dec.inputs.some((n) => !names.has(n))))) {
        throw new Error('provide a unique forAll variable for each decision input');
      }
      const vars = prop.vars.map(generator);
      const rnd = mulberry32(seed);
      while (report.cases < cases) {
        const inputs = Object.fromEntries(vars.map((v) => [v.name, v.draw(rnd)]));
        const failure = violation(dec, expects, inputs, ast);
        report.cases++;
        if (failure) return { ...report, failure: shrink(vars, dec, expects, inputs, failure, ast) };
      }
      return { ...report, ok: true, failure: null };
    } catch (e) { return { ...report, error: e.message }; }
  });
  return { schema: 'thunder-properties-v1', total: results.length, passed: results.filter((r) => r.ok).length, results };
}
