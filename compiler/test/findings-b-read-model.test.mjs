// Review findings on the readers and the model: each one is a small piece of code that was once read wrongly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readCode } from '../src/read.mjs';
import { thunderModel, modelText, readLevel } from '../src/model.mjs';
import { renderLevel, findFocus } from '../src/read-level.mjs';

const fnOf = (src, file, name) => readCode(src, { file }).items.find((i) => i.name === name && (i.kind === 'function' || i.kind === 'decision'));
const saysOf = (item) => (item?.steps ?? []).map((s) => s.says);
const at = (src, s) => src.slice(s.span.start, s.span.end);

test('F030: a # inside a triple-quoted Python string is text, and the steps after it stay', () => {
  const doc = 'def f(a):\n    """Does it.\n    see issue #12 """\n    x = load(a)\n    save(x)\n    return x\n';
  assert.deepEqual(fnOf(doc, 'a.py', 'f').steps.map((s) => s.line), [4, 5, 6]);
  const sql = 'def g(a):\n    db.execute("""\nselect 1 # one\nfrom x\n""", (a,))\n    save(a)\n\ndef h(a):\n    s = """a # b\n  it\'s (\n c # d"""\n    return s\n';
  assert.deepEqual(fnOf(sql, 'a.py', 'g').steps.map((s) => [s.span.startLine, s.span.endLine]), [[2, 5], [6, 6]]);
  assert.deepEqual(fnOf(sql, 'a.py', 'h').steps.map((s) => [s.span.startLine, s.span.endLine]), [[9, 11], [12, 12]]);
});

test('F030: a def written inside a triple-quoted string is not a function', () => {
  const src = "X = '''\ndef fake():\n    return 1\n'''\n\ndef real(a):\n    '''Like:\n    def example(): pass\n    '''\n    save(a)\n";
  assert.deepEqual(readCode(src, { file: 'a.py' }).items.map((i) => i.name), ['real']);
});

test('F035: a C# <summary> is the author\'s note', () => {
  const src = 'class A {\n  /// <summary>\n  /// Adds the <see cref="Fee"/> fee.\n  /// </summary>\n  /// <param name="x">x</param>\n  public int Fee(int x) {\n    return x + 1;\n  }\n  /// <summary>One line.</summary>\n  public int Two(int x) { return x; }\n  /// <remarks>Not a summary.</remarks>\n  public int Three(int x) { return x; }\n}\n';
  assert.equal(fnOf(src, 'a.cs', 'Fee').doc, 'Adds the Fee fee.');
  assert.equal(fnOf(src, 'a.cs', 'Two').doc, 'One line.');
  assert.equal(fnOf(src, 'a.cs', 'Three').doc, undefined);
});

test('F067, F068, F223: arrow functions with object types keep their name and their steps', () => {
  const ts = [
    'const f: (a: { x: number; y: string }) => void = (a) => { save(a); };',
    'export const g: Handler<{ a: string; b: number }> = async (a) => { save(a); };',
    'const h = (a): a is { x: number; y: string } => { save(a); return true; };',
    'let plain: string',
    'const k = (): { ok: boolean; n: number } => { save(1); return q; };',
    'export const P: React.FC<{ a: string; b: number }> = ({ a, b }) => {\n  save(a);\n  return b;\n};',
  ].join('\n');
  const items = readCode(ts, { file: 'a.ts' }).items;
  assert.deepEqual(items.map((i) => i.name), ['f', 'g', 'h', 'k', 'P']);
  for (const i of items) assert.equal(i.steps[0].says.replace(/ \(.*/, ''), 'Calls save', i.name);
  const big = Array.from({ length: 300 }, (_, i) => `  field${i}: string;`).join('\n');
  const long = `function one(a: string): {\n${big}\n} {\n  save(a);\n}\nconst two = (a: string): {\n${big}\n} => {\n  save(a);\n};\n`;
  assert.deepEqual(readCode(long, { file: 'a.ts' }).items.map((i) => [i.name, saysOf(i)]), [['one', ['Calls save (with a)']], ['two', ['Calls save (with a)']]]);
});

test('F067: a value with a type and no function is not a function', () => {
  const ts = 'const a: { x: string; y: number } = make(1);\nlet b: string\nb = pick((x) => x);\nconst c: Foo = (load(1)) as Foo;\n';
  assert.deepEqual(readCode(ts, { file: 'a.ts' }).items, []);
});

test('F078: a long comment between } and else does not split the choice', () => {
  const src = `function f(a) {\n  if (a > 3) { return "big"; }\n  /* ${'long comment '.repeat(60)}*/\n  else if (a > 1) { return "mid"; }\n  else { return "small"; }\n}\n`;
  const f = fnOf(src, 'a.js', 'f');
  assert.deepEqual([f.rules.map((r) => r.result), f.otherwise.result], [['big', 'mid'], 'small']);
});

test('F102: a C++ constructor with braced members is read from its body', () => {
  const src = 'class A {\npublic:\n  A(int x) : a_{x}, b_(2) {\n    load(x);\n    save(x);\n  }\n  explicit A(Foo f) noexcept : Base<int, int>{1}, m{{1,2},{3}} { save(f); }\n  int go() { return 3; }\n};\nA::A(double d) : a_{int(d)}\n{\n  run(d);\n}\nvoid after() { x(); }\n';
  const items = readCode(src, { file: 'a.cpp' }).items;
  assert.deepEqual(items.map((i) => [i.name, i.steps.map((s) => s.code)]), [
    ['A', ['load(x);', 'save(x);']], ['A', ['save(f);']], ['go', ['return 3;']], ['A', ['run(d);']], ['after', ['x();']],
  ]);
});

test('F109: a typed request is plumbing only when its type is the framework\'s', () => {
  const plumbing = (src, file, name) => Object.fromEntries(fnOf(src, file, name).inputs.map((p) => [p.name, !!p.plumbing]));
  const py = '@app.post("/orders")\ndef a(request: CreateOrderRequest, db: Session):\n    return request\n\n@app.post("/x")\ndef b(request: Request):\n    return 3\n\n@app.post("/y")\ndef c(request: HttpRequest, response: OrderResponse):\n    return 3\n\n@app.post("/z")\ndef d(request):\n    return 3\n';
  assert.deepEqual(plumbing(py, 'a.py', 'a'), { request: false, db: true });
  assert.deepEqual(plumbing(py, 'a.py', 'b'), { request: true });
  assert.deepEqual(plumbing(py, 'a.py', 'c'), { request: true, response: false });
  assert.deepEqual(plumbing(py, 'a.py', 'd'), { request: true });
  const java = 'class C {\n  @PostMapping("/x")\n  public Order create(@RequestBody CreateOrderRequest request, HttpServletRequest req) {\n    save(request);\n    return x;\n  }\n}\n';
  assert.deepEqual(plumbing(java, 'a.java', 'create'), { request: false, req: true });
  const cs = 'class C : ControllerBase {\n  [HttpPost("x")]\n  public IActionResult Create(CreateOrderRequest request) {\n    Save(request);\n    return Ok();\n  }\n}\n';
  assert.deepEqual(plumbing(cs, 'a.cs', 'Create'), { request: false });
});

test('F122: a missing-file check joined with another is asked as written, so the Stop keeps its side', () => {
  const sh = 'f() {\n  if [ ! -f "$p" ] || [ -z "$q" ]; then\n    exit 1\n  fi\n  if [ -n "$q" ] && [ ! -e "$p" ]; then exit 2; fi\n  if [ ! -f "$p" ]; then\n    exit 3\n  fi\n}\n';
  assert.deepEqual(saysOf(fnOf(sh, 'a.sh', 'f')), ['If there is no file p or q is empty', 'If q is set and p does not exist', 'If not: the file p exists']);
});

test('F225: an expression body on the next line keeps its own line and offsets', () => {
  const js = 'app.get("/a", (req, res) =>\n  res.json({ a: 1 }),\n);\napp.get("/b", (req, res) => res.json({ a: 1 }));\n';
  const [a, b] = readCode(js, { file: 'a.js' }).items;
  assert.deepEqual([a.steps[0].line, at(js, a.steps[0])], [2, 'res.json({ a: 1 })']);
  assert.deepEqual([b.steps[0].line, at(js, b.steps[0])], [4, 'res.json({ a: 1 })']);
});

// ── Say less ─────────────────────────────────────────────────────────────────────────────────────────────

test('F163: completeness counts the steps that say less shows as code', () => {
  // (`with` is a step Thunder shows as code.)
  const f = fnOf('function f(a, b) {\n  save(a);\n  with (a) { b(); }\n}\n', 'a.js', 'f');
  assert.equal(f.explainedSteps, 1);
  assert.equal(f.completeness.level, 'partly explained');
  assert.equal(fnOf('function f(a) {\n  save(a);\n  return a;\n}\n', 'a.js', 'f').completeness.level, 'explained');
});

test('F164: a response call that is not the last step does not end the function', () => {
  const src = 'function g(req, res) {\n  res.json({ ok: true });\n  db.insert(1);\n}\nfunction m(req, res) {\n  if (!req.user) { res.status(401).json({ error: "no" }); }\n  db.insert(2);\n}\nfunction k(req, res) {\n  if (!req.user) { res.status(401).json({ error: "no" }); return; }\n  db.insert(2);\n  res.json({ ok: true });\n}\n';
  assert.deepEqual(saysOf(fnOf(src, 'a.js', 'g')), ['Sends back ok (yes)', 'Writes to the database (insert)']);
  const m = fnOf(src, 'a.js', 'm');
  assert.deepEqual([m.steps[0].children[0].kind, m.steps[0].children[0].says], ['call', 'Sends back 401 Unauthorized: "no"']);
  assert.deepEqual(detailsOf(src, 'a.js', 'm').changes.map((c) => c.when), [[]]); // the write always runs
  // With the return written, it is a Stop; a response at the very end is what comes back.
  const k = fnOf(src, 'a.js', 'k');
  assert.deepEqual([k.steps[0].children[0].kind, k.steps.at(-1).kind], ['fail', 'return']);
  const go = fnOf('func H(c *gin.Context) {\n\tc.JSON(400, gin.H{"error": "bad"})\n\tsave(c)\n}\n', 'a.go', 'H');
  assert.deepEqual(go.steps.map((s) => s.kind), ['call', 'call']);
});

test('F164: a route still says what it sends back, and the steps after it are drawn', () => {
  const src = 'app.get("/a", (req, res) => {\n  res.json({ ok: true });\n  save(req.body);\n});\n';
  const model = thunderModel([{ path: 'a.js', source: src }]);
  assert.equal(model.members[0].youGetBack, 'ok (yes)');
  assert.match(modelText(model, model.members[0].id), /Sends back ok \(yes\).*\n.*Calls save/);
});

test('F165: rest, typed destructured, vararg, and $ parameters stay inputs', () => {
  const names = (src, file, name) => fnOf(src, file, name).inputs.map((p) => p.name);
  assert.deepEqual(names('function f(a, ...args) { return a; }\n', 'a.js', 'f'), ['a', '...args']);
  assert.deepEqual(names('const g = (...items: string[]) => { save(items); };\n', 'a.ts', 'g'), ['...items']);
  assert.deepEqual(names('function h({ a, b = 1 }: P = {}, [c, d]: Q) { save(a); }\n', 'a.ts', 'h'), ['{ a, b = 1 }', '[c, d]']);
  assert.deepEqual(names('function k(el$) { save(el$); }\n', 'a.js', 'k'), ['el$']);
  assert.deepEqual(names('fun f(a: Int, vararg xs: String) { save(a) }\n', 'a.kt', 'f'), ['a', 'xs']);
  const model = thunderModel([{ path: 'a.ts', source: 'function h({ a, b = 1 }: P, [c, d]: Q, ...rest) { save(a); }\n' }]);
  assert.deepEqual(model.members[0].youGive, ['a', 'b', 'c', 'd', 'rest']);
});

test('F166: a block shown as code shows what is inside it', () => {
  const go = fnOf('func f(a int) {\n\tselect {\n\tcase x := <-ch:\n\t\tdeleteAll(x)\n\tdefault:\n\t}\n}\n', 'a.go', 'f');
  assert.equal(go.steps[0].explained, false);
  assert.match(go.steps[0].code, /deleteAll\(x\)/);
  assert.match(go.steps[0].says, /deleteAll\(x\)/);
});

// ── The model ────────────────────────────────────────────────────────────────────────────────────────────

const detailsOf = (src, file, name) => {
  const model = thunderModel([{ path: file, source: src }]);
  return readLevel(model, 'details', model.members.find((m) => m.name === name).id);
};
const whens = (w) => w.map((x) => x.says ?? `${x.question} ${x.answer}`);

test('F070: limits far apart are worked out without trying every number between', () => {
  const d = detailsOf('function f(a) {\n  if (a > 2000000000000) { return "big"; }\n  else if (a > 10) { return "mid"; }\n  return "ok";\n}\n', 'a.js', 'f');
  assert.deepEqual(d.limits.ranges, [{ from: null, to: 10, answer: 'Ok' }, { from: 11, to: 2000000000000, answer: 'Mid' }, { from: 2000000000001, to: null, answer: 'Big' }]);
});

test('F072: what follows a nested return or Stop keeps the condition it survived', () => {
  const nested = detailsOf('def f(a):\n    if a > 3:\n        if a > 5:\n            return 1\n        save(a)\n    else:\n        return 2\n    db.commit()\n', 'a.py', 'f');
  assert.deepEqual(whens(nested.changes[0].when), ['a is more than 3', 'a is not more than 5']);
  const both = detailsOf('def f(a):\n    if a > 3:\n        if a > 5:\n            return 1\n        else:\n            return 4\n    raise ValueError("x")\n', 'a.py', 'f');
  assert.deepEqual(whens(both.stops[0].when), ['a is not more than 3']);
  const some = detailsOf('def f(a):\n    if a > 3:\n        if a > 5:\n            return 1\n    raise ValueError("x")\n', 'a.py', 'f');
  assert.deepEqual(whens(some.stops[0].when), ['it did not already end on line 4']);
  const chain = detailsOf('def f(a, b):\n    log(a)\n    if a > 18:\n        return "adult"\n    elif a > 12:\n        return "teen"\n    return "child"\n', 'a.py', 'f');
  assert.deepEqual(whens(chain.givesBack.at(-1).when), ['a is not more than 18', 'a is not more than 12']);
});

test('F072: loops, cases, and handlers that can end the path', () => {
  const js = detailsOf('function f(a) {\n  for (const x of xs) {\n    if (x.skip) continue;\n    db.save(x);\n  }\n  db.insert(a);\n  for (const y of ys) {\n    if (y.ok) return y;\n  }\n  db.update(a);\n}\n', 'a.js', 'f');
  assert.deepEqual(js.changes.map((c) => whens(c.when).at(-1) ?? 'always'), ["the x's skip is not set", 'always', 'it did not already end on line 8']);
  const kt = detailsOf('fun f(a: Int): Int {\n  when (a) {\n    1 -> return 4\n    2 -> send(a)\n    else -> throw X("a")\n  }\n  return 3\n}\n', 'a.kt', 'f');
  assert.deepEqual(whens(kt.givesBack.at(-1).when), ['Chooses by a When it is 2']);
  const py = detailsOf('def f(a):\n    try:\n        load(a)\n    except ValueError:\n        return 2\n    db.commit()\n', 'a.py', 'f');
  assert.deepEqual(whens(py.changes[0].when), ['it did not already end on line 5']);
});

test('F085, F092: an inner function\'s changes are listed; its values are not the route\'s answer', () => {
  const d = detailsOf('function f(items) {\n  const r = items.map((i) => {\n    db.insert(i);\n    return 3;\n  });\n  return r;\n}\n', 'a.js', 'f');
  assert.deepEqual(d.changes.map((c) => [c.text, whens(c.when)]), [['Writes to the database (insert)', ['the inner function runs']]]);
  assert.deepEqual(d.givesBack.map((g) => g.text), ['Gives back r']);
  const model = thunderModel([{ path: 'a.js', source: 'app.get("/a", (req, res) => {\n  const x = items.map((i) => {\n    if (i.ok) { return "inner"; }\n    return "other";\n  });\n  return res.json({ x });\n});\n' }]);
  assert.equal(model.members.find((m) => m.route).youGetBack, 'x');
});

test('F090: a value from the request links to the lines that use it', () => {
  const d = detailsOf('app.post("/a/:id", (req, res) => {\n  const { name } = req.body;\n  if (!req.body.email) { res.status(400).json({ error: "no email" }); return; }\n  db.insert(name);\n  res.json({ name });\n});\n', 'a.js', 'POST /a/:id');
  assert.deepEqual(d.inputs.map((i) => [i.label, i.lines]), [['name (sent in the request)', [2, 4, 5]], ['email (sent in the request)', [3]]]);
});

// ── The levels in the terminal ───────────────────────────────────────────────────────────────────────────

test('F206: a choice among cases shows every case', () => {
  const model = thunderModel([{ path: 'a.kt', source: 'fun f(a: Int) {\n  when (a) {\n    1 -> deleteAll()\n    else -> send(a)\n  }\n}\n' }]);
  const out = renderLevel(readLevel(model, 'flow', model.members[0].id), { file: 'a.kt', model });
  assert.match(out, /when it is 1 →\n +• Calls delete all/);
  assert.match(out, /Otherwise →\n +• Calls send/);
});

test('F207: a path with spaces or quotes is one shell word in the next command', () => {
  const model = thunderModel([{ path: 'a.js', source: 'function f(a) { save(a); }\n' }]);
  const flow = readLevel(model, 'flow', model.members[0].id);
  assert.match(renderLevel(flow, { file: 'my app/a.js', model }), /Next: thunder read 'my app\/a\.js' --level details --focus "F"/);
  assert.match(renderLevel(flow, { file: "it's/a.js", model }), /thunder read 'it'\\''s\/a\.js'/);
  assert.match(renderLevel(flow, { file: 'src/a.js', model }), /thunder read src\/a\.js --level/);
});

test('F208: every next command opens the one action it is for', () => {
  const model = thunderModel([{ path: 'x/s.js', source: 'export function save(a){ db.insert(a); }\n' }, { path: 'y/s.js', source: 'export function save(a){ db.delete(a); }\nexport function load(a){ read(a); }\n' }]);
  const out = renderLevel(readLevel(model, 'flow', null), { file: '.', model });
  const asked = [...out.matchAll(/--focus "([^"]+)"/g)].map((m) => findFocus(model, m[1]).id);
  assert.deepEqual(asked, model.members.map((m) => m.id));
  const one = renderLevel(readLevel(model, 'flow', model.members[1].id), { file: '.', model });
  assert.equal(findFocus(model, one.match(/--focus "([^"]+)"/)[1]).id, model.members[1].id);
});

// ── Found while checking the others ──────────────────────────────────────────────────────────────────────

test('two statements on one line stay two, even when the second holds an object', () => {
  const f = fnOf('function g(a) { if (a) return b; return f({ x: 1 }); }\n', 'a.js', 'g');
  assert.deepEqual(saysOf(f), ['If a is set', 'Returns the result of f']);
  assert.deepEqual(f.steps[0].children.map((s) => s.says), ['Returns b']);
});

test('a one-expression arrow without a semicolon ends at its own line', () => {
  const js = 'const f = (x) => load(x)\nconst g = (y) => y\n  ? a\n  : b\nsave(1)\n';
  assert.deepEqual(readCode(js, { file: 'a.js' }).items.map((i) => [i.name, i.kind === 'decision' ? 'rule' : i.steps.length]), [['f', 1], ['g', 1]]);
});
