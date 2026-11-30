// Review findings on the formats Thunder reads: infrastructure files, SQL, shell, PowerShell, R, libraries, Things,
// links across files, and screens. Each test names the finding it settles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readCode } from '../src/read.mjs';
import { thunderModel, readLevel, modelText } from '../src/model.mjs';
import { sayLibraryCall } from '../src/libraries.mjs';
import { screenText } from '../src/screens.mjs';

/** Steps as nested words: 'says', or ['says', [children], [otherwise]]. */
const says = (steps) => (steps ?? []).map((s) => {
  const kids = says(s.children), other = s.otherwise ? says(Array.isArray(s.otherwise) ? s.otherwise : [s.otherwise]) : [];
  return kids.length || other.length ? [s.says, kids, ...(other.length ? [other] : [])] : s.says;
});
const read = (file, source) => readCode(source, { file });
const stepsOf = (file, source, name) => { const r = read(file, source); return says((name ? r.items.find((i) => i.name === name) : r.items[0]).steps); };
const model = (files) => thunderModel(Object.entries(files).map(([path, source]) => ({ path, source })));
const linkList = (m) => m.links.map((l) => { const n = (id) => { const x = m.members.find((q) => q.id === id) ?? m.things.find((q) => q.id === id); return x ? `${x.file}:${x.name}` : id; }; return `${n(l.from)} -> ${n(l.to)} (${l.kind})`; });
/** Every string in a value that holds `text`. */
const holding = (x, text, out = []) => {
  if (typeof x === 'string') { if (x.includes(text)) out.push(x); } else if (x && typeof x === 'object') for (const v of Object.values(x)) holding(v, text, out);
  return out;
};

test('F116: a secret written deep inside an object, list, or block is never shown (Terraform, Bicep)', () => {
  const tf = `resource "azurerm_x" "a" {
  settings = {
    admin_password = "LEAK01"
    nested = { api_key = "LEAK02", l = [{ token = "LEAK03" }] }
  }
  site_config {
    client_secret = "LEAK04"
    inner { access_key = "LEAK05" }
    obj = { password = "LEAK06" }
  }
  env {
    name  = "DB_PASSWORD"
    value = "LEAK07"
  }
  policy = jsonencode({ password = "LEAK08" })
  passwords = ["LEAK09"]
  conn = "Server=db;Password=LEAK10;x=1"
  url = "postgres://me:LEAK11@db/x"
  port = { web = "8080" }
}
module "m" {
  source = "./x"
  creds = { password = "LEAK12" }
}
resource "aws_y" "e" {
  for_each = { a = { password = "LEAK13" } }
}
resource "aws_y" "f" {
  count = var.password == "LEAK14" ? 1 : 0
}
locals {
  conf = { db_password = "LEAK15" }
}
variable "v" {
  default = { api_key = "LEAK16" }
}
`;
  const bicep = `param cfg object = { password: 'LEAK17' }
var vv = { apiKey: 'LEAK18' }
resource a 'Microsoft.Web/sites@2022-09-01' = {
  name: 'n'
  properties: {
    siteConfig: { clientSecret: 'LEAK19', deep: { token: 'LEAK20' } }
    one: { name: 'API_KEY', value: 'LEAK21' }
    mix: { password: 'LEAK22', n: cfg, deep: { token: 'LEAK23' } }
    port: { web: '8080' }
  }
}
`;
  for (const [file, src] of [['m.tf', tf], ['m.bicep', bicep]]) {
    const m = model({ [file]: src });
    const shown = [m.things, m.settings, m.members, read(file, src).items, m.things.map((t) => modelText(m, t.id)), readLevel(m, 'big-picture'), readLevel(m, 'text', m.things[0].id)];
    assert.deepEqual(holding(shown, 'LEAK'), [], file);
    assert.ok(holding(shown, '8080').length, 'ordinary values are still shown');
    assert.ok(holding(m.things, 'a secret written in the file').length);
  }
  const facts = model({ 'm.tf': tf }).facts.filter((f) => f.kind === 'secret-in-plain-config').map((f) => f.says);
  for (const k of ['admin_password', 'db_password', 'api_key']) assert.ok(facts.some((f) => f.includes(k)), `${k} is named as written in the file`);
});

test('Secrets spelled out in commands and addresses are left out of what is shown (Compose, Kubernetes, Dockerfile, GitHub Actions)', () => {
  const files = {
    'compose.yaml': 'services:\n  a:\n    image: x\n    command: run --password=LEAK1 --token LEAK2\n    environment:\n      URL: postgres://me:LEAK3@db/x\n    healthcheck: { test: ["CMD","curl","-u","me:LEAK4","http://x"] }\n',
    'k.yaml': 'apiVersion: apps/v1\nkind: Deployment\nmetadata: { name: d }\nspec:\n  selector: { matchLabels: { app: x } }\n  template:\n    metadata: { labels: { app: x } }\n    spec:\n      containers:\n        - name: c\n          image: a:1\n          args: ["--password=LEAK1"]\n          env:\n            - { name: URL, value: "postgres://me:LEAK3@db/x" }\n---\napiVersion: v1\nkind: ConfigMap\nmetadata: { name: cm }\ndata: { conf: "password=LEAK5" }\n',
    Dockerfile: 'FROM a\nENV URL=postgres://me:LEAK2@db/x\nRUN mysql -pLEAK7 && npm config set //r/:_authToken=LEAK8\nCMD ["x","--password","LEAK9"]\n',
    '.github/workflows/a.yml': 'on: push\njobs:\n  a:\n    runs-on: u\n    steps:\n      - run: deploy --token LEAK7 --region eu --token2 $TOKEN\n',
  };
  for (const [file, src] of Object.entries(files)) {
    const m = model({ [file]: src });
    assert.deepEqual(holding([m.things, m.settings, m.members, m.things.map((t) => modelText(m, t.id))], 'LEAK'), [], file);
  }
  assert.ok(holding(model(files), '--region eu').length, 'the rest of the command is still shown');
});

const GHA = (steps, jobIf = '') => `on: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n${jobIf}    steps:\n${steps}`;
test('F094: !cancelled() is said as a limit, not as always()', () => {
  const s = stepsOf('.github/workflows/a.yml', GHA("      - if: ${{ !cancelled() }}\n        run: ./up.sh\n      - if: always()\n        run: ./al.sh\n      - if: ${{ !cancelled() && github.ref == 'refs/heads/main' }}\n        run: ./d.sh\n", '    if: ${{ !cancelled() }}\n'));
  assert.deepEqual(s, [
    'Runs on ubuntu-latest (even if an earlier job failed, but not if the run was cancelled)',
    'Runs up.sh (even if an earlier step failed, but not if the run was cancelled)',
    'Runs al.sh (even if an earlier step failed)',
    ['Is the branch main?', ['Runs d.sh (even if an earlier step failed, but not if the run was cancelled)']],
  ]);
});

test('F095: a heredoc given to another command is text, not commands', () => {
  const s = stepsOf('Dockerfile', "FROM node:22\nRUN cat <<EOF > /etc/app.conf\nrm -rf /data\nnpm install\nEOF\nRUN <<EOF\nnpm ci\nEOF\nRUN cat > /x.sh <<'EOF' && chmod +x /x.sh\necho hi\nEOF\nRUN python3 <<EOF\nprint(1)\nEOF\nCOPY <<A <<B /etc/\none\nA\nUSER two\nB\nRUN bash <<EOF\nnpm test\nEOF\nRUN <<EOF\n#!/usr/bin/env python3\nprint(1)\nEOF\n");
  assert.deepEqual(s, ['Starts from node:22', 'Writes the text written here to /etc/app.conf', 'Installs what it needs (npm ci)', 'Writes the text written here to /x.sh', 'Lets /x.sh run as a program', 'Runs `python3 <<EOF`', s[6], 'Runs the tests', 'Runs a script written here (/usr/bin/env python3)']);
  assert.ok(!JSON.stringify(s).includes('USER two'));
});

test('F096: what follows an if/elif chain comes after it, not on its No side', () => {
  const script = 'if [ -f a ]; then\n            npm ci\n          elif [ -f b ]; then\n            yarn\n          fi\n          npm run build\n';
  assert.deepEqual(stepsOf('.github/workflows/a.yml', GHA(`      - run: |\n          ${script}`)), ['Runs on ubuntu-latest', ['Does the file a exist?', ['Installs what it needs (npm ci)'], [['Does the file b exist?', ['Installs what it needs (yarn)']]]], 'Builds it']);
});

test('F097: with no USER line the base image decides who it runs as', () => {
  const at = (src) => { const r = read('Dockerfile', src).infra; return [r.things[0].knows.find((k) => k.name === 'runs-as').kind, r.facts.find((f) => f.kind === 'runs-as-root')?.says]; };
  assert.deepEqual(at('FROM gcr.io/distroless/nodejs22:nonroot\nCOPY . .\n'), ['the user its base image sets, often root (it has no USER line)', 'The image may run as root, the user that can do anything: its last stage has no USER line, so gcr.io/distroless/nodejs22:nonroot decides.']);
  assert.match(at('FROM scratch\nCOPY a /a\n')[0], /^root/);
  assert.match(at('FROM node\nUSER root\n')[0], /^root/);
});

test('F134: a Compose service or network declared in a sibling Compose file is linked, and only there', () => {
  const web = 'services:\n  web:\n    image: a\n    environment:\n      API: http://api:3000\n    networks: [back]\n';
  const api = 'services:\n  api:\n    image: b\nnetworks:\n  back: {}\n';
  assert.deepEqual(linkList(model({ 'docker-compose.yml': web, 'docker-compose.override.yml': api })).sort(), [
    'docker-compose.yml:services.web -> docker-compose.override.yml:networks.back (runs-in)',
    'docker-compose.yml:services.web -> docker-compose.override.yml:services.api (sends-to)',
  ]);
  assert.deepEqual(linkList(model({ 'a/docker-compose.yml': web, 'b/docker-compose.yml': api })), [], 'another folder is another project');
});

const K8S_DEP = (name, ns) => `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: ${name}\n${ns ? `  namespace: ${ns}\n` : ''}spec:\n  selector:\n    matchLabels: {app: x}\n  template:\n    metadata:\n      labels: {app: x}\n    spec:\n      containers:\n        - name: c\n          image: a:1\n`;
const K8S_SVC = (ns) => `apiVersion: v1\nkind: Service\nmetadata:\n  name: s\n${ns ? `  namespace: ${ns}\n` : ''}spec:\n  selector: {app: x}\n  ports:\n    - port: 80\n`;
test('F135: no namespace and namespace: default are the same place', () => {
  for (const [a, b] of [['default', ''], ['', 'default']]) {
    assert.deepEqual(linkList(model({ 'a.yaml': `${K8S_SVC(a)}---\n${K8S_DEP('d', b)}` })), ['a.yaml:Service/s -> a.yaml:Deployment/d (sends-to)']);
    assert.deepEqual(linkList(model({ 'a.yaml': K8S_SVC(a), 'b.yaml': K8S_DEP('d', b) })), ['a.yaml:Service/s -> b.yaml:Deployment/d (sends-to)']);
  }
  assert.deepEqual(linkList(model({ 'a.yaml': K8S_SVC(''), 'b.yaml': K8S_DEP('d', 'prod') })), []);
});

test('F136: a Service sends to every workload its selector picks, in its own file and in its siblings', () => {
  assert.deepEqual(linkList(model({ 'a.yaml': `${K8S_SVC()}---\n${K8S_DEP('d1')}`, 'b.yaml': K8S_DEP('d2') })), [
    'a.yaml:Service/s -> a.yaml:Deployment/d1 (sends-to)',
    'a.yaml:Service/s -> b.yaml:Deployment/d2 (sends-to)',
  ]);
});

test('F115: nested Bicep resources with one name under two parents are each linked as their own', async () => {
  const { readBicep } = await import('../src/infra-bicep.mjs');
  const r = readBicep(`resource a 'Microsoft.Storage/storageAccounts@2022-09-01' = {
  name: 'aa'
  resource blob 'blobServices' = {
    name: 'default'
    resource c 'containers' = { name: 'c1' }
  }
}
resource b 'Microsoft.Storage/storageAccounts@2022-09-01' = {
  name: 'bb'
  resource blob 'blobServices' = {
    name: 'default'
  }
  resource pol 'managementPolicies' = {
    name: 'p'
    properties: { x: blob.id }
  }
}
resource u 'Microsoft.Web/sites@2022-09-01' = {
  name: 'uu'
  dependsOn: [ b::blob ]
}
resource v 'Microsoft.Web/sites@2022-09-01' = {
  name: 'vv'
  properties: { z: a::blob::c.id }
}
`, 'm.bicep');
  assert.deepEqual(r.links.map((l) => `${l.from}>${l.to} ${l.kind}`), ['blob>a runs-in', 'c>blob runs-in', 'b::blob>b runs-in', 'pol>b runs-in', 'pol>b::blob uses', 'u>b::blob uses', 'v>c uses']);
  assert.equal(r.things.find((t) => t.address === 'u').knows.find((k) => k.name === 'dependsOn').kind, 'the blob service b::blob');
});

test('F117: an unfinished Bicep loop is refused, not read forever', () => {
  for (const src of ["resource a 'M.S/x@1' = [for (item", 'var x = [for (a, ', 'var x = { a: [for (', 'var x = [for (item in y']) {
    const p = spawnSync(process.execPath, ['--input-type=module', '-e', `import { readCode } from ${JSON.stringify(new URL('../src/read.mjs', import.meta.url).href)}; const r = readCode(${JSON.stringify(src)}, { file: 'a.bicep' }); console.log(r.infra.unknowns.length);`], { timeout: 60000, encoding: 'utf8' });
    assert.equal(p.signal, null, src);
    assert.equal(p.stdout.trim(), '1', src);
  }
});

test('F152: a MySQL routine without DELIMITER, DEFINER, or SIGNAL is read as MySQL', () => {
  assert.deepEqual(stepsOf('a.sql', "CREATE PROCEDURE pay(IN p_id INT, IN p_amount DECIMAL(10,2))\nBEGIN\n  IF p_amount <= 0 THEN\n    UPDATE orders SET status = 'bad' WHERE id = 1;\n  ELSE\n    UPDATE orders SET status = 'paid' WHERE id = 1;\n  END IF;\nEND;\n"),
    [['If amount is at most 0', ['Records the change in orders: sets status to "bad" where id is 1'], ['Records the change in orders: sets status to "paid" where id is 1']]]);
  assert.deepEqual(stepsOf('a.sql', 'CREATE FUNCTION fee(a INT) RETURNS INT DETERMINISTIC RETURN 5;\n'), ['Returns 5']);
  assert.deepEqual(stepsOf('a.sql', 'CREATE PROCEDURE p()\nDELETE FROM carts;\n').length, 1);
  // A standard SQL body in PostgreSQL stays PostgreSQL, and is still said to be unread.
  assert.equal(read('a.sql', 'CREATE PROCEDURE pay(a int)\nLANGUAGE SQL\nBEGIN ATOMIC\n  INSERT INTO t VALUES (a);\nEND;\n').items[0].unread.length, 1);
});

test('F153: a T-SQL statement after a CTE is kept whole', () => {
  assert.deepEqual(stepsOf('a.sql', "CREATE PROCEDURE dbo.Pay @Id INT AS\nBEGIN\n  WITH c AS (SELECT Id, Status FROM dbo.Orders)\n  UPDATE c SET Status = 'paid' WHERE Id = @Id\n  SET @x = 1;\n  WITH d AS (SELECT Id FROM dbo.Orders)\n  INSERT INTO dbo.Log (A) SELECT Id FROM d;\n  WITH d AS (SELECT Id FROM dbo.Orders)\n  MERGE dbo.T AS t USING d ON d.Id = t.Id WHEN MATCHED THEN UPDATE SET A = 1 WHEN NOT MATCHED THEN INSERT (A) VALUES (1);\nEND\nGO\n"), [
    "WITH c AS (SELECT Id, Status FROM dbo.Orders) UPDATE c SET Status = 'paid' WHERE Id = @Id",
    'Sets x to 1',
    'WITH d AS (SELECT Id FROM dbo.Orders) INSERT INTO dbo.Log (A) SELECT Id FROM d',
    'WITH d AS (SELECT Id FROM dbo.Orders) MERGE dbo.T AS t USING d ON d.Id = t.Id WHEN MATCHED THEN UPDATE SET A = 1 WHEN NOT MATCHED THEN INSERT (A) VALUES (1)',
  ]);
});

test('F080 F081 F083: comments before IF, quoted text, RETURN, and CALL', () => {
  const s = stepsOf('a.sql', "CREATE FUNCTION f(a int, status text) RETURNS bool AS $$\nBEGIN\n  -- check it\n  IF a < 0 AND status = 'NOT PAID <> x' THEN\n    RAISE EXCEPTION 'neg';\n  END IF;\n  CALL audit();\n  RETURN true;\nEND;\n$$ LANGUAGE plpgsql;");
  assert.deepEqual(s, [['If a is less than 0 and status is "NOT PAID <> x"', ['Fails with an error: "neg"']], 'Runs audit', 'Returns yes']);
  // MySQL writes quoted text with double quotes too.
  assert.deepEqual(stepsOf('a.sql', "CREATE PROCEDURE pay(IN s VARCHAR(10))\nBEGIN\n IF s = \"A OR B\" OR s = 'it\\'s NOT x' THEN\n  DELETE FROM carts;\n END IF;\nEND;")[0][0], 'If s is "A OR B" or s is "it\'s NOT x"');
});

const lib = (call) => sayLibraryCall(call)?.says ?? null;
test('F098 F131: Django lookups are said as what they compare', () => {
  assert.equal(lib('User.objects.filter(age__gt=18)'), 'Finds the users whose age is more than 18');
  assert.equal(lib("User.objects.get(name__icontains='x')"), 'Finds the user whose name contains "x" (capitals do not matter)');
  assert.equal(lib('User.objects.exclude(age__lte=18, active=True)'), 'Finds the users except those whose age is at most 18 and marked active');
  assert.equal(lib('User.objects.filter(profile__age__gte=3, b__isnull=True, c__in=[1, 2])'), "Finds the users whose profile's age is at least 3 and b is empty and c is one of 1, 2");
  assert.equal(lib("User.objects.filter(author__name='x')"), 'Finds the users whose author\'s name is "x"');
  // A lookup or a condition Thunder does not read is said to be there.
  assert.equal(lib('User.objects.filter(created__year=2020)'), 'Finds the users matching a condition not read here');
  assert.equal(lib('User.objects.filter(Q(age__gt=18) | Q(b=1))'), 'Finds the users matching a condition not read here');
  // What the chain ends with is what happens.
  assert.deepEqual(sayLibraryCall('User.objects.filter(age__gt=18).delete()'), { says: 'Removes the users whose age is more than 18', does: 'save' });
  assert.equal(lib('User.objects.filter(a=1).filter(b=2)'), null);
});

test('F099: an Entity Framework chain is said as what its last call does', () => {
  assert.deepEqual(sayLibraryCall('await db.Users.Where(u => u.Old).ExecuteDeleteAsync()'), { says: 'Removes the users marked old', does: 'save' });
  assert.deepEqual(sayLibraryCall('db.Users.Where(u => u.Id == id).ExecuteUpdateAsync(s => s.SetProperty(u => u.A, 1))'), { says: 'Changes the users whose id is id', does: 'save' });
  assert.equal(lib('db.Users.Where(u => u.Age > 3 && u.Active).CountAsync()'), 'Counts the users marked active, and matching a condition not read here');
  assert.equal(lib('db.Users.Where(u => u.A == 1 || u.B == 2).ToListAsync()'), 'Finds the users matching a condition not read here');
  assert.equal(lib('db.Users.FirstOrDefaultAsync(u => u.Id == id)'), 'Finds the first user whose id is id, if there is one');
  assert.equal(lib('db.Users.Where(u => u.Old).DoSomething()'), null);
});

test('F100: session.get(Model, id) and session.delete(record) are the database, session.get(url) is a request', () => {
  assert.equal(lib('session.get(User, user_id)'), 'Finds the user whose id is user id');
  assert.equal(lib('self.session.get(models.User, 3, options=[x])'), 'Finds the user whose id is 3');
  assert.equal(lib('session.delete(user)'), 'Marks user to be removed');
  assert.equal(lib('session.get(url, params=p)'), 'Sends a GET request to the URL');
  assert.equal(lib('session.delete(url)'), 'Sends a DELETE request to the URL');
  assert.equal(lib('requests.get(url)'), 'Sends a GET request to the URL');
});

test('F268: a call written as the value for GetOrAdd runs every time', () => {
  assert.equal(lib('cache.GetOrAdd(key, ChargeCard())'), 'the entry for key in cache, or the result of charge card if it is missing (charge card runs every time)');
  assert.match(lib('cache.GetOrAdd(key, k => ChargeCard())'), /made by charge card if it is missing/);
  assert.match(lib('cache.GetOrAdd(key, new Lazy<Task<T>>(() => Place(request)))'), /made by place if it is missing/);
});

const thingOf = (m, name) => { const t = m.things.find((x) => x.name === name); return t && [t.kind, t.knows.map((k) => k.name), m.members.filter((x) => x.owner === t.id).map((x) => x.name)]; };
test('F075: a Go method in another file of the package belongs to its type', () => {
  const m = model({ 'a/t.go': 'package a\ntype Acc struct {\n\tbalance int\n}\n', 'a/m.go': 'package a\nfunc (a *Acc) Add(n int) int {\n\treturn a.balance + n\n}\n', 'b/m.go': 'package b\nfunc (a *Acc) Other(n int) int {\n\treturn n\n}\n' });
  assert.deepEqual(thingOf(m, 'Acc'), ['thing', ['balance'], ['Add']]);
});

test('F077: a brace in quoted text does not end a class early or late (PHP), or hide a field', () => {
  const m = model({ 'a.php': "<?php\nclass A {\n  public string $f = '{x';\n  public int $n = 0;\n  public function f($x) {\n    $s = 'open } brace { {';\n    # it's {\n    return $x + 1;\n  }\n  public function g($x) { return $x; }\n}\nclass B {\n  public int $q = 1;\n  public function h() { return '} x'; }\n}\n" });
  assert.deepEqual(thingOf(m, 'A'), ['thing', ['f', 'n'], ['f', 'g']]);
  assert.deepEqual(thingOf(m, 'B'), ['thing', ['q'], ['h']]);
  assert.deepEqual(thingOf(model({ 'A.java': 'class A {\n  String s = "{";\n  int n = 0;\n  int f(int x) { return x; }\n}\n' }), 'A'), ['thing', ['s', 'n'], ['f']]);
});

test('F103: a URL in a default value is not a comment (C++, Swift)', () => {
  const m = model({ 'a.cpp': 'class A {\npublic:\n  std::string url = "https://x.com/a"; // see "y"\n  int n = 3;\n  int f(int x) { return x; }\n};\n', 'b.swift': 'class B {\n  var url = "https://x.com/a"\n  var n = 3\n  func f(x: Int) -> Int { return x }\n}\nstruct C { var u: String = "http://q"; var m: Int = 2 }\n' });
  assert.deepEqual(thingOf(m, 'A'), ['thing', ['url', 'n'], ['f']]);
  assert.deepEqual(thingOf(m, 'B'), ['thing', ['url', 'n'], ['f']]);
  assert.deepEqual(thingOf(m, 'C'), ['record', ['u', 'm'], []]);
  assert.deepEqual(m.things.find((t) => t.name === 'A').knows.map((k) => k.start), ['"https://x.com/a" at first', '3 at first']);
});

const PS = (body) => read('a.ps1', `$ErrorActionPreference = 'Stop'\nfunction F($x) {\n${body}\n}\n`).items.find((i) => i.name === 'F');
test('F104: -ErrorAction on Write-Error wins over $ErrorActionPreference', () => {
  assert.deepEqual(says(PS("  Write-Error 'a' -ErrorAction Continue\n  Write-Error 'b' -EA SilentlyContinue\n  Write-Error -Message 'c' -ErrorAction:Continue\n  Write-Error 'v' -ErrorAction $p\n  Write-Error 's' -ErrorAction Stop").steps), [
    'Reports an error: "a" and carries on', 'Raises an error that is not shown: "b", and carries on', 'Reports an error: "c" and carries on', 'Reports an error: "v", and stops or carries on as $p says', 'Fails with an error: "s"',
  ]);
  assert.deepEqual(says(PS("  Write-Error 'plain'").steps), ['Fails with an error: "plain"']);
});

test('F105: a PowerShell branch that only outputs a value is not an answer unless it is last', () => {
  const kind = (body) => PS(body).kind;
  assert.equal(kind("  if ($x -lt 0) { 'neg' }\n  'ok'"), 'function');
  assert.equal(kind("  if ($x -lt 0) { return 'neg' }\n  'ok'"), 'decision');
  assert.equal(kind("  if ($x -lt 0) { 'neg' } elseif ($x -gt 9) { 'big' } else { 'ok' }"), 'decision');
  assert.equal(kind("  if ($x -lt 0) { return 'neg' } elseif ($x -gt 9) { 'big' }\n  return 'ok'"), 'function');
});

test('F106: R return() of a pipeline keeps the pipeline', () => {
  assert.deepEqual(stepsOf('a.R', 'f <- function(x) {\n  return(x |> filter(ok))\n}\n'), ['Starts from x', 'Keeps only the rows where ok', 'Returns the result']);
  assert.deepEqual(stepsOf('a.R', 'f <- function(x) {\n  if (n == 0) return(x %>% head(1))\n  y\n}\n'), [['If n is 0', ['Starts from x', 'Takes the first 1 rows', 'Returns the result']], 'Returns y']);
});

test('F154: httr::stop_for_status stops only a failed request', () => {
  assert.deepEqual(stepsOf('a.R', "f <- function(r) {\n  httr::stop_for_status(r)\n  stop_server(r)\n  abort_if(r)\n  stop('bad')\n}\n"), ['Checks the status of r (an HTTP error stops it)', 'Calls stop server', 'Calls abort if', 'Fails with an error: "bad"']);
});

test('F107: test && a || b is an if/else only when a cannot fail', () => {
  const at = (line) => stepsOf('a.sh', `#!/bin/bash\nf() {\n  ${line}\n  return 0\n}\n`, 'f')[0];
  for (const l of ['[ -n "$1" ] && printf \'%d\\n\' "$1" || echo no', 'test -f x && rm x || exit 1', '[ -n "$1" ] && echo hi > /x || echo no', '[ -n "$1" ] && a=$(foo) || a=2', '[ -n "$1" ] && printf "$fmt" || echo no']) assert.equal(at(l).replace(/^`|`$/g, ''), l);
  assert.deepEqual(at('[ -n "$1" ] && printf \'yes %s\\n\' "$1" || a=2'), ['If the first input is set', ['Writes a message: "yes «$1»\\n"'], ['Sets a to 2']]);
  assert.deepEqual(at('[ -n "$1" ] && echo a >&2 || a=2'), ['If the first input is set', ['Writes an error message: "a"'], ['Sets a to 2']]);
});

const uses = (files) => linkList(model(files)).filter((l) => / \((uses|sends-to)\)$/.test(l));
test('F143: a call to module.exports = function links to that function', () => {
  for (const fn of ['function (x) {', 'function pay(x) {', 'async (x) => {']) {
    const l = uses({ 'a.js': "const pay = require('./pay');\nfunction go(x) {\n  pay.later(x);\n  const r = pay(x);\n  return r;\n}\nmodule.exports = { go };\n", 'pay.js': `module.exports = ${fn}\n  if (x < 0) { throw new Error('n'); }\n  return x * 2;\n};\nmodule.exports.later = function (x) {\n  return queue(x);\n};\n` });
    assert.ok(l.some((x) => /^a\.js:go -> pay\.js:(exports|pay) \(uses\)$/.test(x)), `${fn} ${l}`);
    assert.ok(l.includes('a.js:go -> pay.js:later (uses)'), fn);
  }
});

test('F144: a parameter or local with an imported name is not the import', () => {
  assert.deepEqual(uses({
    'a.js': "import { save } from './db.js';\nexport function go(save, x) {\n  save(x);\n  return x;\n}\nexport function ok(x) {\n  save(x);\n  return x;\n}\nexport function loc(x) {\n  const save = make();\n  save(x);\n  return x;\n}\nexport const arr = ({ save }, x) => {\n  save(x);\n  return x;\n};\n",
    'db.js': 'export function save(x) {\n  if (x) { return 1; }\n  return x;\n}\n',
    'c.py': 'from d import save\nimport d\ndef go(save, x):\n    save(x)\n    return x\ndef ok(x):\n    save(x)\n    return x\ndef md(d, x):\n    d.save(x)\n    return x\n',
    'd.py': 'def save(x):\n    if x:\n        return 1\n    return x\n',
    // A require written inside the function is the import.
    'e.js': "function inner(x) {\n  const db = require('./db.js');\n  db.save(x);\n  return x;\n}\n",
    // The same in one file.
    'f.js': 'function save(x) {\n  if (x) { return 1; }\n  return x;\n}\nfunction go(save, x) {\n  save(x);\n  return x;\n}\nfunction ok(x) {\n  save(x);\n  return x;\n}\n',
  }).sort(), ['a.js:ok -> db.js:save (uses)', 'c.py:ok -> d.py:save (uses)', 'e.js:inner -> db.js:save (uses)', 'f.js:ok -> f.js:save (uses)']);
});

test('F145: one file alone still links its events and lists its unanswered requests', () => {
  const m = model({ 'a.js': "const bus = new EventEmitter();\nexport function place(o) {\n  bus.emit('placed', o);\n  return o;\n}\nexport async function q(id) {\n  const r = await fetch('/api/orders');\n  return r;\n}\nbus.on('placed', function onPlaced(o) {\n  sendMail(o);\n});\n" });
  assert.deepEqual(uses({ 'a.js': "const bus = new EventEmitter();\nexport function place(o) {\n  bus.emit('placed', o);\n  return o;\n}\nbus.on('placed', function onPlaced(o) {\n  sendMail(o);\n});\n" }), ['a.js:place -> a.js:onPlaced (sends-to)']);
  assert.ok(m.notLinked.some((x) => x.call === 'GET /api/orders'));
});

test('F149: an untyped parameter is not the module-level instance of the same name; a typed one is its type', () => {
  assert.deepEqual(uses({
    'a.py': 'class Repo:\n    def save(self, x):\n        if x:\n            return 1\n        return x\n\nrepo = Repo()\n\ndef go(repo, x):\n    repo.save(x)\n    return x\n\ndef ok(x):\n    repo.save(x)\n    return x\n\ndef typed(repo: Repo, x):\n    repo.save(x)\n    return x\n',
    'a.ts': 'class Repo {\n  save(x) {\n    if (x) { return 1; }\n    return x;\n  }\n}\nconst repo = new Repo();\nexport function go(repo, x) {\n  repo.save(x);\n  return x;\n}\nexport function ok(x) {\n  repo.save(x);\n  return x;\n}\nexport function typed(repo: Repo, x) {\n  repo.save(x);\n  return x;\n}\nexport function local(x) {\n  const repo = new Repo();\n  repo.save(x);\n  return x;\n}\n',
  }).sort(), ['a.py:ok -> a.py:save (uses)', 'a.py:typed -> a.py:save (uses)', 'a.ts:local -> a.ts:save (uses)', 'a.ts:ok -> a.ts:save (uses)', 'a.ts:typed -> a.ts:save (uses)']);
});

const screenOf = (files, name) => screenText(model(files).screens.find((s) => s.name === name));
const NG = (template) => `import { Component } from '@angular/core';\n@Component({ selector: 'app-a', template: \`${template}\` })\nexport class AComponent { }\n`;
test('F255: Angular @else if is read, and what follows it is kept', () => {
  const t = screenOf({ 'a.component.ts': NG('@if (f(a, (b))) {\n{{ x }} <p>A</p>\n} @else if (b) {\n<p>B</p> <p>B2</p>\n} @else if (c; as d) { <p>C</p> } @else {\n<p>Z</p>\n}\n<button (click)="go()">Go</button>') }, 'AComponent');
  assert.match(t, /"A"[^]*otherwise, it shows:\n\s+- when b is set, it shows:[^]*"B2"[^]*- when c is set, it shows:[^]*"C"[^]*otherwise, it shows:\n\s+- a paragraph: "Z"[^]*\n    - a button: "Go"/);
  assert.doesNotMatch(t, /text: "}"/);
});

test('F256: an ng-template is shown where it is asked for, not where it is written', () => {
  const t = screenOf({ 'a.component.ts': NG('<div *ngIf="u; else none"><p>Hi</p></div>\n<ng-template #none><button (click)="login()">Log in</button></ng-template>\n<ng-template [ngIf]="q"><p>Q</p></ng-template>\n<ng-template #spare><p>Spare</p></ng-template>') }, 'AComponent');
  assert.match(t, /when u is set, it shows:[^]*"Hi"[^]*- otherwise, it shows:\n      - a button: "Log in"[^]*\n    - when q is set, it shows:/);
  assert.equal(t.match(/a button/g).length, 1);
  assert.doesNotMatch(t, /- a paragraph: "Spare"/);
  assert.match(t, /Not read:\n    line \d+: `<ng-template #spare>`/);
});

test("F257: another folder's template is never read as this component's", () => {
  const files = { 'x/a.component.ts': "import { Component } from '@angular/core';\n@Component({ selector: 'app-a', templateUrl: './a.component.html' })\nexport class AComponent { }\n", 'y/a.component.html': '<p>Other</p>\n' };
  assert.match(screenOf(files, 'AComponent'), /its template file \(\.\/a\.component\.html\) was not among the files read/);
  assert.match(screenOf({ ...files, 'x/a.component.html': '<p>Mine</p>\n' }, 'AComponent'), /"Mine"/);
});

test('F258: a React component written without semicolons keeps its state, effects, and what it shows', () => {
  const src = "export function C({ a }) {\n  const [n, setN] = useState(0)\n  const [m, setM] = useState(\n    ''\n  )\n  const theme = useContext(ThemeContext)\n  useEffect(() => {\n    load()\n    track(a)\n  }, [a])\n  const go = () => {\n    setN(n + 1)\n  }\n  if (!a)\n    return <p>None</p>\n  return <button onClick={go}>Go {n}</button>\n}\n";
  const t = screenOf({ 'C.jsx': `import { useState } from 'react'\n${src}` }, 'C');
  assert.match(t, /It remembers: n \(starts as 0\); m \(starts as ""\); theme/);
  assert.match(t, /When not a, it shows only:\n    - a paragraph: "None"/);
  assert.match(t, /- a button: "Go \{n\}"; when it is pressed: runs go/);
  assert.match(t, /When a changes: runs load, then runs track with a/);
});

test('F264: only the default component of a Next.js page file is a page', () => {
  const m = model({
    'app/orders/page.tsx': 'function Row({ o }) {\n  return <li>{o.name}</li>;\n}\nexport default function Orders({ orders }) {\n  return <ul>{orders.map((o) => <Row key={o.id} o={o} />)}</ul>;\n}\n',
    'pages/w.jsx': 'const W = () => <p>W</p>;\nconst H = () => <p>H</p>;\nexport { W as default };\n',
    'pages/z.jsx': 'function Z() {\n  return <p>Z</p>;\n}\nexport default withAuth(Z);\n',
  });
  assert.deepEqual(m.screens.map((s) => [s.name, s.role]), [['Row', 'part'], ['Orders', 'page'], ['W', 'page'], ['H', 'top'], ['Z', 'page']]);
});
