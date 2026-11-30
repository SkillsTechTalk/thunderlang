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
