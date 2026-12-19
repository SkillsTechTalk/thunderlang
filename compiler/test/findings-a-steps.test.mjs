// Review findings on how statements are worded (group a-steps). Each test is the smallest code that shows the finding.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCode } from '../src/read.mjs';
import { editStep } from '../src/anchor.mjs';

/** Every step of the first function in the code, in reading order, children and other sides included. */
function steps(code, language, name = null) {
  const fn = readCode(code, { language }).items.find((i) => i.steps && (!name || i.name === name));
  const out = [];
  const walk = (list) => {
    for (const s of list || []) {
      out.push(s);
      walk(s.children); walk(s.otherwise);
      for (const h of s.handlers || []) walk(h.steps);
      walk(s.always?.steps);
    }
  };
  walk(fn?.steps);
  return out;
}
/** The worded steps only ("code, not explained" steps as their code in backticks). */
const said = (code, language, name) => steps(code, language, name).map((s) => (s.explained === false ? `\`${s.code}\`` : s.says));
const js = (body, args = 'a, b, items, order') => `function f(${args}) {\n${body.split('\n').map((l) => `  ${l}`).join('\n')}\n}\n`;
const py = (body, args = 'a, b, items, order') => `def f(${args}):\n${body.split('\n').map((l) => `    ${l}`).join('\n')}\n`;
const cls = (body) => `class C {\n${body.split('\n').map((l) => `  ${l}`).join('\n')}\n}\n`;

test('F020: text inside quotes is shown exactly, whatever code it looks like', () => {
  const body = 'console.log("is a?.b ok");\nconst s = "a(b as c)";\nconst t = \'wow!.x\';\nsend("x as y");\nthrow new Error("bad (x as y)");';
  for (const lang of ['javascript', 'typescript']) {
    assert.deepEqual(said(js(body), lang), ['Writes a log or message: "is a?.b ok"', 'Sets s to "a(b as c)"', 'Sets t to "wow!.x"', 'Calls send (with "x as y")', 'Fails with Error: "bad (x as y)"']);
  }
});

test('F224, F250: what is done with a value after its TypeScript type stays', () => {
  const one = (stmt) => said(`function f(value: any, other: any) {\n  ${stmt}\n}\n`, 'typescript')[0];
  assert.equal(one('const x = value as number ?? 42;'), 'Sets x to value, or 42 when that has no value');
  assert.equal(one('const x = value as number + 1;'), 'Sets x to value plus 1');
  assert.equal(one('const x = value as number > 3;'), 'Works out x: whether value is more than 3');
  assert.equal(one('const x = value as string ? 1 : 2;'), 'Sets x to 1 if value is set, otherwise 2');
  assert.equal(one('go(value as number + 1);'), 'Calls go');
  for (const tail of ['?? 42', '+ 1', '* 2', '|| other', '&& other', 'instanceof Foo', 'in other']) assert.notEqual(one(`return value as number ${tail};`), 'Returns value', tail);
  assert.match(one('if (value as boolean && other) { go(value); }'), /^If value and other/);
  // A type that is only a type still goes away whole.
  for (const type of ['number', 'A | B', 'A & B', '() => number', 'Map<string, number[]>', "'a' | 'b'", 'typeof other[number]', '{ a: string }']) assert.equal(one(`return value as ${type};`), 'Returns value', type);
  // Taking this type away would change what is multiplied: the code is shown.
  assert.match(one('const x = value + other as number * 2;'), /^`/);
});

test('F017: a method called inside a callback is not a step of the outer chain', () => {
  const one = (stmt) => said(js(stmt), 'javascript')[0];
  assert.doesNotMatch(one('return items.map((x) => x.tags.some((t) => t.ok));'), /whether any/);
  assert.equal(one('return items.map((x) => x.tags);'), "Returns each item's tags");
  assert.equal(one('const r = items.map((x) => x.tags.filter((t) => t.ok));'), 'Works out r: one for each item in items');
  assert.equal(one('return items.filter((x) => x.tags.some((t) => t.ok));'), 'Returns the items in items that match');
  // Mapping only what a filter kept is not "one for each item".
  assert.doesNotMatch(one('return items.filter((x) => x.ok).map((x) => x.id);'), /^Returns one for each item in items$/);
  // What is done with the result is not dropped.
  assert.doesNotMatch(one('return items.map((x) => x.id)[0];'), /one for each/);
});

test('F042: "has no items" only where an empty list counts as no', () => {
  for (const lang of ['javascript', 'typescript']) {
    const s = said(js('if (!order.items) return fail(a);\nif (order.items) go(a);\nreturn b.c();'), lang);
    assert.ok(!s.some((x) => /has (?:no )?items/.test(x)), s.join('\n'));
    assert.match(s[0], /^If the order's items is not set$/);
  }
  assert.match(said(py('if not order.items:\n    go(a)'), 'python')[0], /^If order has no items$/);
});

test('F063: pop(i) removes what is at i, not the value i', () => {
  assert.ok(!said(py('items.pop(i)\nitems.pop(0)\norder.pop(key)'), 'python').some((s) => /Removes (?:i|0|key) from/.test(s)));
  assert.equal(said(py('order.pop(key)'), 'python')[0], 'Removes the item at key from order');
  assert.ok(!said(cls('void f(List<String> items, int i) {\n  items.remove(0);\n  items.remove(i);\n}'), 'java').some((s) => /Removes/.test(s) && !/item at/.test(s)));
});

test('F073: setting a status without sending anything does not end the request', () => {
  const s = said('function h(req, res) {\n  res.status(400);\n  audit(req);\n  res.status(404).set("x", "y");\n  audit(req);\n  res.status(404).send("gone");\n}\n', 'javascript');
  assert.equal(s.length, 5);
  assert.match(s[0], /^Sets the response status to 400/);
  assert.doesNotMatch(s[2], /Fails/);
  assert.match(s[4], /^Fails with 404 Not Found: "gone"$/);
});

test('F074: one of two redirects is not "always that one"', () => {
  for (const code of ["return redirect('/dashboard') if a else redirect('/login')", "return redirect('/a') or redirect('/b')"]) {
    assert.ok(!said(py(code), 'python').some((s) => /Sends the person to/.test(s)), code);
  }
  assert.equal(said(py("return redirect('/login')"), 'python')[0], 'Sends the person to /login');
  // The same for two responses.
  assert.ok(!said(py('return jsonify(a) if b else jsonify(order)'), 'python').some((s) => /^Returns a$/.test(s)));
});

test('F076: keys of a returned object, whatever its texts hold', () => {
  const one = (stmt) => said(js(stmt), 'javascript')[0];
  assert.equal(one('return { a: ")", b: 1 };'), 'Returns a and b');
  assert.equal(one('return { a: "x, zed, y", b: 1 };'), 'Returns a and b');
  assert.equal(one('return { a: "x(", b: 1, c: 2 };'), 'Returns a, b, and c');
  assert.equal(one('return { a: "x, b: y", c: ")", d: \'}\', e: f("{") };'), 'Returns a, c, d, and e');
  assert.notEqual(said(py('return {"a": 1} if b else {"c": 2}'), 'python')[0], 'Returns a');
});

test('F087: every status name is an error or a success as its number says; an unknown one is not a success', () => {
  const go = (stmt) => said(`package main\n\nfunc h(c *gin.Context) {\n\t${stmt}\n}\n`, 'go')[0];
  assert.equal(go('c.JSON(http.StatusTooManyRequests, err)'), 'Fails with 429 Too Many Requests');
  assert.equal(go('c.JSON(http.StatusServiceUnavailable, err)'), 'Fails with 503 Service Unavailable');
  assert.equal(go('c.JSON(http.StatusTeapot, err)'), 'Fails with 418 Teapot');
  assert.equal(go('c.JSON(http.StatusCreated, user)'), 'Returns user (201 Created)');
  assert.equal(go('c.JSON(code, user)'), 'Returns user, with the status in code');
  assert.match(said(cls('ResponseEntity f(int a) {\n  return ResponseEntity.status(HttpStatus.GONE).body(a);\n}'), 'java')[0], /^Fails with 410 Gone$/);
});

test('F088: commas, brackets, and statuses inside a text are text', () => {
  const one = (stmt) => said(js(stmt, 'req, res'), 'javascript')[0];
  assert.equal(one('res.json({ error: "a, b) c", ok: true });'), 'Returns error ("a, b) c") and ok (yes)');
  assert.equal(one('res.status(201).send("x, y");'), 'Returns "x, y" (201 Created)');
  assert.ok(!said(py('return JSONResponse(content="x, status_code=404", status_code=201)'), 'python').some((s) => /404/.test(s) && !s.startsWith('`')));
  assert.equal(said(py('return JSONResponse({"m": "oops)"}, status_code=422)'), 'python')[0], 'Fails with 422 Unprocessable Content');
  assert.equal(said(py('return jsonify({"m": "a, b: c"}), 201'), 'python')[0], 'Returns m ("a, b: c") (201 Created)');
});

test('F133: what is done with the result of a library call is not dropped', () => {
  const body = (stmt) => said(`async function f(id) {\n  ${stmt}\n}\n`, 'javascript')[0];
  for (const stmt of ['const n = await prisma.user.count() + 1;', 'const ok = await prisma.user.count() > 5;', 'return await prisma.user.count() * 2;', 'const none = !(await prisma.user.findUnique({ where: { id } }));']) assert.doesNotMatch(body(stmt), /Counts|Finds/, stmt);
  assert.match(body('const n = await prisma.user.count();'), /^Counts the users/);
  for (const stmt of ['n = requests.get(url).status_code == 200', 'm = session.query(User).count() + 1']) assert.doesNotMatch(said(py(stmt), 'python')[0], /^(?:Sends|Finds|Writes)/, stmt);
});

test('F248: exec is a pattern match only when its receiver is a pattern', () => {
  const one = (stmt) => said(`function f(db, re, sqlMatch) {\n  ${stmt}\n}\n`, 'typescript')[0];
  assert.doesNotMatch(one('const a = db.exec(sqlMatch);'), /first match/);
  assert.equal(one('const a = re.exec(sqlMatch);'), 'Sets a to the first match of re in sql match');
});

test('F249: a text is named only when it is the whole argument', () => {
  for (const arg of ['"x" + a', '"x".repeat(3)', '"x" || b', '"x" ? a : b']) assert.equal(said(js(`go(${arg});`), 'typescript')[0], 'Calls go', arg);
  for (const arg of ['"x" + a', '"x" % a', '"x".format(a)', '"x" if a else "y"']) assert.equal(said(py(`go(${arg})`), 'python')[0], 'Calls go', arg);
  assert.equal(said(js('go("x");'), 'typescript')[0], 'Calls go (with "x")');
  assert.equal(said(js('items.push("x" + a);'), 'typescript')[0], 'Adds a text to items');
  assert.equal(said(js('console.log("Total: " + a);'), 'typescript')[0], 'Writes a log or message: "Total: …"');
  assert.equal(said(js('console.log("x".repeat(80));'), 'typescript')[0], 'Writes a log or message');
  assert.equal(said(js('throw new Error("No " + a);'), 'typescript')[0], 'Fails with Error: "No …"');
});

test('F222: calls whose names end in a preposition are read', () => {
  assert.equal(said(js('changeApprovalFor(a, b);'), 'typescript')[0], 'Calls change approval for a');
  assert.equal(said(js('return nameFor(a, 1);'), 'typescript')[0], 'Returns the result of name for a');
  assert.equal(said(js('return nameFor({ x: 1 });'), 'typescript')[0], 'Returns the result of name');
  assert.equal(said(py('change_approval_for(a, b)'), 'python')[0], 'Calls change approval for a');
});

test('F247: Math.floor, ceil, abs, and trunc are read', () => {
  const one = (stmt) => said(js(stmt), 'typescript')[0];
  assert.equal(one('const x = Math.floor(a);'), 'Sets x to a rounded down');
  assert.equal(one('const x = Math.ceil(a);'), 'Sets x to a rounded up');
  assert.equal(one('const x = Math.abs(a);'), 'Sets x to the absolute value of a');
  assert.equal(one('const x = Math.trunc(a);'), 'Sets x to a without its fraction');
  assert.equal(one('return Math.floor(a);'), 'Returns a rounded down');
});

test('F263: a brace or a template inside a template value is not its end', () => {
  const one = (stmt) => said(js(stmt), 'javascript')[0];
  assert.equal(one("const u = `${g('}')} and ${b}`;"), 'Sets u to "«…» and «b»"');
  assert.equal(one("send(`a ${g('}')} z`);"), 'Calls send (with "a «…» z")');
  assert.ok(!said(js("const t = `${b['}']}`;"), 'typescript').some((s) => /'\]\}/.test(s) && !s.startsWith('`')));
  // Nothing after a template in a template is lost.
  const s = said(js('const u = `a ${b ? `x}` : "}"} z`;\nsay(u);\nreturn 1;'), 'javascript');
  assert.equal(s.length, 3);
  assert.deepEqual(s.slice(1), ['Calls say (with u)', 'Returns 1']);
});

test('F015: a question whose inside is not read is not 100% read', () => {
  const f = readCode(js('if (a) {\n  @@weird ## 1;\n  %%%;\n}'), { language: 'typescript' }).items[0];
  assert.ok(f.stepsReadable < 0.5, String(f.stepsReadable));
});

test('F023: a Python text written over several lines is one statement, and nothing after it is lost', () => {
  const src = 'def f(a):\n    s = """abc\n    def x\n    """\n    t = go(\n        a,\n    )\n    return t\n';
  assert.deepEqual(said(src, 'python').slice(1), ['Works out t from go', 'Returns t']);
  const r = editStep({ source: src, language: 'python', functionName: 'f', path: [0], replacement: 'go(a)' });
  assert.equal(r.ok, true);
  assert.equal(r.source, 'def f(a):\n    go(a)\n    t = go(\n        a,\n    )\n    return t\n');
  const r2 = editStep({ source: src, language: 'python', functionName: 'f', path: [1], replacement: 't = b' });
  assert.equal(r2.source, 'def f(a):\n    s = """abc\n    def x\n    """\n    t = b\n    return t\n');
});

test('F079: a C# switch value keeps what it chooses by and the name it sets', () => {
  for (const decl of ['string label = status switch {', 'string label = status switch\n{', 'var label = status switch\n{', 'List<string> label = status switch {']) {
    const s = said(cls(`public string F(int status)\n{\n  ${decl}\n    1 => "one",\n    _ => "other"\n  };\n  return label;\n}`), 'csharp');
    assert.deepEqual(s, ['Chooses by status', 'When it is 1', 'Sets label to "one"', 'Otherwise', 'Sets label to "other"', 'Returns label'], decl);
  }
});

test('F089: a response sent without return does not hide the steps after it', () => {
  assert.deepEqual(said('function h(req, res) {\n  res.json(a);\n  audit(a);\n  if (b) {\n    res.status(404).json({ error: "no" });\n  }\n  audit(b);\n}\n', 'javascript'),
    ['Sends back a', 'Calls audit (with a)', 'If b is set', 'Sends back 404 Not Found: "no"', 'Calls audit (with b)']);
  // With a return, or with nothing after it, it is still the ending.
  assert.deepEqual(said('function h(req, res) {\n  if (b) {\n    res.status(404).json({ error: "no" });\n    return;\n  }\n  res.json(a);\n}\n', 'javascript'),
    ['If b is set', 'Fails with 404 Not Found: "no"', 'Stops here', 'Returns a']);
  assert.deepEqual(said('function h(req, res) {\n  if (b) {\n    res.status(404).json({ error: "no" });\n  } else {\n    res.json(a);\n  }\n}\n', 'javascript'),
    ['If b is set', 'Fails with 404 Not Found: "no"', 'Returns a']);
  assert.deepEqual(said('package main\n\nfunc h(c *gin.Context) {\n\tc.JSON(http.StatusOK, user)\n\taudit(user)\n}\n', 'go'), ['Sends back user', 'Calls audit']);
});

test('F093: a yielded value is not the end of the function', () => {
  assert.deepEqual(said(py('yield a\nrun(a)\nyield b\nif a > 1:\n    raise ValueError("big")'), 'python'),
    ['Gives back, one at a time, a', 'Calls run (with a)', 'Gives back, one at a time, b', 'If a is more than 1', 'Fails with ValueError: "big"']);
  assert.equal(said('function* g(a) {\n  yield a;\n  audit(a);\n  yield b;\n}\n', 'javascript').length, 3);
  assert.equal(said(cls('IEnumerable<int> G(int a) {\n  yield return a;\n  Audit(a);\n  yield return b;\n}'), 'csharp').length, 3);
});

test('F108: a case with no ending carries on into the next one', () => {
  const body = 'switch (a) {\n  case 1:\n    go(a);\n  case 2:\n    stop(a);\n    break;\n  case 3:\n    if (a) { return 1; } else { return 2; }\n  case 4:\n    throw new Error("x");\n  default:\n    back(a);\n}';
  const check = (s) => {
    const cases = s.filter((x) => /^(?:When|Otherwise)/.test(x));
    assert.deepEqual(cases, ['When it is 1, then carries on into the next case', 'When it is 2', 'When it is 3', 'When it is 4', 'Otherwise']);
  };
  check(said(js(body), 'javascript'));
  check(said(js(body), 'typescript'));
  check(said(cls(`int f(int a) {\n${body}\n}`), 'java'));
});

test('F132: ctx.body = a is the answer only when nothing follows it', () => {
  assert.deepEqual(said('async function h(ctx) {\n  ctx.body = a;\n  audit(a);\n}\n', 'javascript'), ['Sets what is sent back to a', 'Calls audit (with a)']);
  assert.deepEqual(said('async function h(ctx) {\n  ctx.body = a;\n}\n', 'javascript'), ['Returns a']);
});

test('F155: brackets in a Ruby pattern do not swallow the lines after it', () => {
  const s = steps('def f(a)\n  x = a.gsub(/\\(/, "")\n  audit(x)\n  y = a =~ /[(]/\n  save(y)\n  z = a.split(/\\(\\d+/)\n  w = %r{\\(}\n  return x if a =~ /\\[/\n  d = a / b(\n    1\n  )\n  done(d)\nend\n', 'ruby');
  assert.deepEqual(s.filter((x) => x.kind === 'call').map((x) => x.says), ['Calls audit', 'Calls save', 'Calls done']);
  assert.ok(s.some((x) => x.kind === 'return' && x.code === 'return x'));
});

test('F226: an outbound request is not a route', () => {
  const one = (stmt) => said(js(stmt), 'typescript')[0];
  assert.equal(one("axios.get('/users', options);"), 'Sends a GET request to /users');
  assert.doesNotMatch(one("client.post('/users', body);"), /Handles/);
  assert.doesNotMatch(one("cache.get('/users', a);"), /Handles/);
  assert.equal(one("app.get('/users', list);"), 'Handles GET /users with list');
  assert.equal(one("app.get('/users', (req, res) => { res.send(a); });"), 'Handles GET /users (its steps are in that action)');
});

test('F043: a decimal amount is said as it is', () => {
  assert.deepEqual(said(py('a += 1.5\na -= .5\na += b.c'), 'python'), ['Adds 1.5 to a', 'Subtracts .5 from a', 'Adds b c to a']);
  assert.equal(said(js('a -= .5;'), 'javascript')[0], 'Subtracts .5 from a');
});

test('F062: operators inside a compared text are text', () => {
  for (const text of ['not in stock', 'a in b && c', 'x == null', 'x >= y']) {
    assert.equal(said(js(`if (a === "${text}") { go(b); }`), 'javascript')[0], `If a is "${text}"`);
    assert.equal(said(py(`if a == "${text}":\n    go(b)`), 'python')[0], `If a is "${text}"`);
  }
  assert.equal(said(js('if (a === "") { go(b); }'), 'javascript')[0], 'If a is empty');
});

test('F023: a Python text whose lines start at the margin does not end the function', () => {
  assert.deepEqual(said('def f(a):\n    q = """select (\n  from x # all of it\n"""\n    run(q)\n    return q\n', 'python').slice(1), ['Calls run (with q)', 'Returns q']);
  assert.deepEqual(said('def f(a):\n    """Says what it does.\n\n    # a heading\n    if x: y\n    """\n    run(a)\n', 'python'), ['Calls run (with a)']);
});

test('F089: cases stand side by side, a loop goes round again', () => {
  assert.deepEqual(said('function h(req, res) {\n  switch (a) {\n    case 1:\n      res.json(a);\n      break;\n    default:\n      res.status(400).end();\n  }\n}\n', 'javascript').filter((s) => /Returns|Sends|Fails/.test(s)), ['Returns a', 'Fails with 400 Bad Request']);
  assert.deepEqual(said('function h(req, res) {\n  for (const x of items) {\n    res.json(x);\n  }\n}\n', 'javascript')[1], 'Sends back x');
});

test('F108: a case written on one line keeps its statement, and only a case with no ending carries on', () => {
  const body = "switch (a) {\n  case 'x': return go(a);\n  case 'y': return `q ${a ? ` z${b}` : ''}`;\n  case 'z': stop(a);\n  default: return back(a);\n}";
  for (const lang of ['javascript', 'typescript']) {
    const s = steps(js(body), lang);
    assert.deepEqual(s.filter((x) => x.caseLabel).map((x) => x.says), ["When it is 'x'", "When it is 'y'", "When it is 'z', then carries on into the next case", 'Otherwise']);
    assert.deepEqual(s.filter((x) => x.caseLabel).map((x) => x.children?.length), [1, 1, 1, 1]);
  }
});

test('F017: a callback over several lines still closes its step of the chain', () => {
  assert.equal(said(js('return items.map((x) => {\n  go(x);\n  return x.id;\n});'), 'javascript').at(-1), 'Returns one for each item in items');
  assert.doesNotMatch(said(js('return items.map((x) => {\n  go(x);\n  return x.id;\n}).length;'), 'javascript').at(-1), /one for each/);
});

test('F062: two empty texts in one condition are two texts', () => {
  assert.doesNotMatch(said(js("if (a.join('') === b.join('')) { go(a); }"), 'javascript')[0], /===/);
  assert.equal(said(js("if (a.join('') === b.join('')) { go(a); }"), 'javascript')[0], "If a.join('') is b.join('')");
});

test('F155: the lines of a Ruby text are not steps', () => {
  const s = steps('def f(a)\n  sql = <<~SQL\n    select (\n    run(x)\n  SQL\n  go(sql, <<-EOS)\n    text\n  EOS\n  return sql\nend\n', 'ruby');
  assert.equal(s.length, 3);
  assert.equal(s[2].says, 'Returns sql');
});

test('F108: labels that share their steps are all named', () => {
  for (const labels of ["case 'rm': case 'clear': case 'wipe':", "case 'rm':\n  case 'clear':\n  case 'wipe':"]) {
    const s = said(js(`switch (a) {\n  ${labels}\n    return go(a);\n  default:\n    return back(a);\n}`), 'javascript');
    assert.equal(s[1], "When it is 'rm' or 'clear' or 'wipe'");
  }
});

test('the remainder and rounding down are said in words; % that may fill in a text is not', () => {
  const py = (line) => said(`def f(n):\n    ${line}\n`, 'python')[0];
  assert.equal(py('return n % 10'), 'Returns the remainder of n divided by 10');
  assert.equal(py('return n // 2'), 'Returns n divided by 2, rounded down');
  assert.equal(py('n //= 10'), 'Divides n by 10, rounded down');
  assert.doesNotMatch(py('return n % name'), /remainder/);
  assert.equal(said(js('return n % size;'), 'javascript')[0], 'Returns the remainder of n divided by size');
});
