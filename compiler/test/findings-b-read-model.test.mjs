// Review findings on the readers and the model: each one is a small piece of code that was once read wrongly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readCode } from '../src/read.mjs';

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
