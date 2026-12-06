#!/usr/bin/env node
// The pasted-snippet corpus: what people put in a "paste code" box, in many languages and shapes, each labelled with
// the truth (language, kind of text, whether it decides something, whether it is broken).
//
//   node compiler/test/fixtures/snippets/generate.mjs     rewrites corpus.jsonl beside this file
//
// Deterministic: the same templates, domains and seed always give the same corpus, so a change to it is a diff.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// A small seeded generator (mulberry32), for formatting variants only.
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rand = rng(20261205);

// Everyday decisions: money, grades, shipping, who may do what, stock, prices, triage, credit.
const DOMAINS = [
  { fn: 'refund', v: 'amount', n: 100, yes: 'Approve', no: 'Review', mid: 'Escalate', noun: 'order' },
  { fn: 'grade', v: 'score', n: 90, yes: 'A', no: 'C', mid: 'B', noun: 'student' },
  { fn: 'shipping', v: 'weight', n: 20, yes: 'Freight', no: 'Parcel', mid: 'Courier', noun: 'package' },
  { fn: 'access', v: 'age', n: 18, yes: 'Allowed', no: 'Denied', mid: 'Supervised', noun: 'visitor' },
  { fn: 'restock', v: 'stock', n: 5, yes: 'Reorder', no: 'Enough', mid: 'Watch', noun: 'item' },
  { fn: 'discount', v: 'total', n: 50, yes: 'Ten percent', no: 'None', mid: 'Five percent', noun: 'cart' },
  { fn: 'priority', v: 'severity', n: 3, yes: 'Urgent', no: 'Normal', mid: 'High', noun: 'ticket' },
  { fn: 'loan', v: 'income', n: 30000, yes: 'Eligible', no: 'Ineligible', mid: 'Manual check', noun: 'applicant' },
];
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const camel = (d) => `${d.fn}Status`;
const snake = (d) => `${d.fn}_status`;
const pascal = (d) => `${cap(d.fn)}Status`;
const half = (d) => Math.round(d.n / 2);

// Each template: (domain) => [source, { decisions, broken }]. D = decides, N = no decision, B = broken.
const D = { decisions: true, broken: false };
const N = { decisions: false, broken: false };
const B = (decisions = true) => ({ decisions, broken: true });

const T = {
  python: [
    (d) => [`def ${snake(d)}(${d.v}):\n    if ${d.v} >= ${d.n}:\n        return "${d.yes}"\n    return "${d.no}"\n`, D],
    (d) => [`def ${snake(d)}(${d.v}: int) -> str:\n    if ${d.v} >= ${d.n}:\n        return "${d.yes}"\n    elif ${d.v} >= ${half(d)}:\n        return "${d.mid}"\n    else:\n        return "${d.no}"\n`, D],
    (d) => [`${d.v} = int(input("Enter the ${d.v}: "))\n\nif ${d.v} >= ${d.n}:\n    print("${d.yes}")\nelse:\n    print("${d.no}")\n`, D],
    (d) => [`def ${snake(d)}(${d.v}):\n    return "${d.yes}" if ${d.v} >= ${d.n} else "${d.no}"\n`, D],
    (d) => [`def ${snake(d)}(${d.v}):\n    match ${d.v}:\n        case 0:\n            return "${d.no}"\n        case ${d.n}:\n            return "${d.yes}"\n        case _:\n            return "${d.mid}"\n`, D],
    (d) => [`for ${d.noun} in ${d.noun}s:\n    print(${d.noun}.${d.v})\n`, N],
    (d) => [`print("${d.fn} done")\n`, N],
    (d) => [`${d.v}s = [x.${d.v} for x in ${d.noun}s if x.${d.v} > ${d.n}]\n`, N],
    (d) => [`class ${cap(d.noun)}:\n    def __init__(self, ${d.v}):\n        self.${d.v} = ${d.v}\n\n    def ${d.fn}(self):\n        if self.${d.v} < ${d.n}:\n            return "${d.no}"\n        return "${d.yes}"\n`, D],
    (d) => [`async def fetch_${d.fn}(client, ${d.noun}_id):\n    response = await client.get(f"/${d.noun}s/{${d.noun}_id}")\n    return response.json()\n`, N],
    (d) => [`try:\n    ${d.v} = float(raw)\nexcept ValueError:\n    ${d.v} = 0\n`, N],
    (d) => [`# ${cap(d.fn)} rules\n# Copyright 2026\nimport math\n\n\ndef ${snake(d)}(${d.v}, flagged=False):\n    if flagged:\n        return "${d.mid}"\n    if ${d.v} >= ${d.n}:\n        return "${d.yes}"\n    return "${d.no}"\n`, D],
    (d) => [`def ${snake(d)}(${d.v})\n    if ${d.v} >= ${d.n}\n        return "${d.yes}"\n    return "${d.no}"\n`, B()],
    (d) => [`with open("${d.fn}.csv") as f:\n    rows = f.readlines()\nprint(len(rows))\n`, N],
  ],
  javascript: [
    (d) => [`function ${camel(d)}(${d.v}) {\n  if (${d.v} >= ${d.n}) {\n    return "${d.yes}";\n  }\n  return "${d.no}";\n}\n`, D],
    (d) => [`const ${camel(d)} = (${d.v}) => ${d.v} >= ${d.n} ? "${d.yes}" : "${d.no}";\n`, D],
    (d) => [`function ${camel(d)}(${d.v}) {\n  if (${d.v} >= ${d.n}) return "${d.yes}";\n  else if (${d.v} >= ${half(d)}) return "${d.mid}";\n  return "${d.no}";\n}\n`, D],
    (d) => [`function ${camel(d)}(kind) {\n  switch (kind) {\n    case "${d.yes.toLowerCase()}":\n      return 1;\n    case "${d.no.toLowerCase()}":\n      return 2;\n    default:\n      return 0;\n  }\n}\n`, D],
    (d) => [`console.log("${d.fn}", ${d.v});\n`, N],
    (d) => [`let total = 0;\nfor (const ${d.noun} of ${d.noun}s) {\n  total += ${d.noun}.${d.v};\n}\nconsole.log(total);\n`, N],
    (d) => [`module.exports = {\n  ${d.fn}: {\n    limit: ${d.n},\n    label: "${d.yes}"\n  }\n};\n`, N],
    (d) => [`async function load${cap(d.fn)}(id) {\n  try {\n    const res = await fetch(\`/api/${d.noun}s/\${id}\`);\n    return await res.json();\n  } catch (err) {\n    console.error(err);\n    return null;\n  }\n}\n`, N],
    (d) => [`document.getElementById("${d.fn}").addEventListener("click", () => {\n  const ${d.v} = Number(input.value);\n  output.textContent = ${d.v} >= ${d.n} ? "${d.yes}" : "${d.no}";\n});\n`, D],
    (d) => [`class ${cap(d.noun)} {\n  constructor(${d.v}) {\n    this.${d.v} = ${d.v};\n  }\n\n  ${d.fn}() {\n    if (this.${d.v} < ${d.n}) return "${d.no}";\n    return "${d.yes}";\n  }\n}\n`, D],
    (d) => [`export default function ${cap(d.fn)}Badge({ ${d.v} }) {\n  if (${d.v} >= ${d.n}) {\n    return <span className="ok">${d.yes}</span>;\n  }\n  return <span>${d.no}</span>;\n}\n`, D],
    (d) => [`function ${camel(d)}(${d.v}) {\n  if (${d.v} >= ${d.n}) {\n    return "${d.yes}";\n  \n  return "${d.no}";\n}\n`, B()],
    (d) => [`const express = require("express");\nconst app = express();\napp.get("/${d.fn}", (req, res) => res.json({ ok: true }));\napp.listen(3000);\n`, N],
    (d) => [`"use strict";\n\n/**\n * ${cap(d.fn)} helpers.\n */\nconst ${d.v}Limit = ${d.n};\nmodule.exports = { ${d.v}Limit };\n`, N],
  ],
  typescript: [
    (d) => [`export function ${camel(d)}(${d.v}: number): string {\n  if (${d.v} >= ${d.n}) {\n    return "${d.yes}";\n  }\n  return "${d.no}";\n}\n`, D],
    (d) => [`interface ${cap(d.noun)} {\n  id: string;\n  ${d.v}: number;\n}\n`, N],
    (d) => [`type ${cap(d.fn)}Result = "${d.yes}" | "${d.no}";\n`, N],
    (d) => [`const ${camel(d)} = (${d.v}: number): string => (${d.v} >= ${d.n} ? "${d.yes}" : "${d.no}");\n`, D],
    (d) => [`export function ${camel(d)}(${d.noun}: { ${d.v}: number; flagged?: boolean }): string {\n  if (${d.noun}.flagged) return "${d.mid}";\n  if (${d.noun}.${d.v} >= ${d.n}) return "${d.yes}";\n  return "${d.no}";\n}\n`, D],
    (d) => [`enum ${cap(d.fn)} { ${d.yes.replace(/\s/g, '')}, ${d.no.replace(/\s/g, '')} }\n\nfunction label(x: ${cap(d.fn)}): string {\n  switch (x) {\n    case ${cap(d.fn)}.${d.yes.replace(/\s/g, '')}:\n      return "${d.yes}";\n    default:\n      return "${d.no}";\n  }\n}\n`, D],
    (d) => [`const ${d.noun}s: ${cap(d.noun)}[] = [];\nfor (const x of ${d.noun}s) console.log(x.${d.v});\n`, N],
    (d) => [`export async function get${cap(d.fn)}(id: string): Promise<number> {\n  const res = await fetch(\`/api/${d.fn}/\${id}\`);\n  const body = (await res.json()) as { ${d.v}: number };\n  return body.${d.v};\n}\n`, N],
    (d) => [`export class ${cap(d.fn)}Service {\n  constructor(private readonly limit: number = ${d.n}) {}\n\n  check(${d.v}: number): boolean {\n    if (${d.v} > this.limit) {\n      return false;\n    }\n    return true;\n  }\n}\n`, D],
    (d) => [`import React from "react";\n\nexport function ${cap(d.fn)}({ ${d.v} }: { ${d.v}: number }) {\n  return <p>{${d.v} >= ${d.n} ? "${d.yes}" : "${d.no}"}</p>;\n}\n`, D],
    (d) => [`export function ${camel(d)}(${d.v}: number): string {\n  if (${d.v} >= ${d.n} {\n    return "${d.yes}";\n  }\n  return "${d.no}";\n}\n`, B()],
    (d) => [`const config = {\n  ${d.fn}Limit: ${d.n},\n  enabled: true,\n} as const;\n\nexport default config;\n`, N],
  ],
  java: [
    (d) => [`public String ${camel(d)}(int ${d.v}) {\n    if (${d.v} >= ${d.n}) {\n        return "${d.yes}";\n    }\n    return "${d.no}";\n}\n`, D],
    (d) => [`System.out.println("${d.fn}: " + ${d.v});\n`, N],
    (d) => [`for (int i = 0; i < ${d.noun}s.size(); i++) {\n    System.out.println(${d.noun}s.get(i));\n}\n`, N],
    (d) => [`public class ${cap(d.fn)}Rules {\n    public static String decide(double ${d.v}) {\n        if (${d.v} >= ${d.n}) {\n            return "${d.yes}";\n        } else if (${d.v} >= ${half(d)}) {\n            return "${d.mid}";\n        } else {\n            return "${d.no}";\n        }\n    }\n}\n`, D],
    (d) => [`List<String> ${d.noun}s = new ArrayList<>();\n${d.noun}s.add("${d.yes}");\n`, N],
    (d) => [`String result = ${d.v} >= ${d.n} ? "${d.yes}" : "${d.no}";\n`, D],
    (d) => [`switch (kind) {\n    case "${d.yes}":\n        return 1;\n    case "${d.no}":\n        return 2;\n    default:\n        return 0;\n}\n`, D],
    (d) => [`import java.util.Scanner;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner in = new Scanner(System.in);\n        int ${d.v} = in.nextInt();\n        if (${d.v} >= ${d.n}) {\n            System.out.println("${d.yes}");\n        } else {\n            System.out.println("${d.no}");\n        }\n    }\n}\n`, D],
    (d) => [`@Override\npublic String toString() {\n    return "${cap(d.noun)}(" + ${d.v} + ")";\n}\n`, N],
    (d) => [`try {\n    ${d.v} = Integer.parseInt(raw);\n} catch (NumberFormatException e) {\n    ${d.v} = 0;\n}\n`, N],
    (d) => [`public String ${camel(d)}(int ${d.v}) {\n    if (${d.v} >= ${d.n}) {\n        return "${d.yes}";\n    }\n    return "${d.no}"\n`, B()],
    (d) => [`public static String ${camel(d)}(int ${d.v}) {\n    return switch (${d.v} / 10) {\n        case 10, 9 -> "${d.yes}";\n        default -> "${d.no}";\n    };\n}\n`, D],
  ],
  csharp: [
    (d) => [`public string ${pascal(d)}(int ${d.v})\n{\n    if (${d.v} >= ${d.n})\n    {\n        return "${d.yes}";\n    }\n    return "${d.no}";\n}\n`, D],
    (d) => [`Console.WriteLine($"${d.fn}: {${d.v}}");\n`, N],
    (d) => [`public string ${pascal(d)}(int ${d.v}) => ${d.v} switch\n{\n    >= ${d.n} => "${d.yes}",\n    >= ${half(d)} => "${d.mid}",\n    _ => "${d.no}"\n};\n`, D],
    (d) => [`var ${d.noun}s = new List<string>();\nforeach (var x in ${d.noun}s)\n{\n    Console.WriteLine(x);\n}\n`, N],
    (d) => [`public bool Is${cap(d.fn)}Ok(int ${d.v}) { return ${d.v} >= ${d.n}; }\n`, D],
    (d) => [`using System;\n\nnamespace Shop\n{\n    public class ${cap(d.fn)}Policy\n    {\n        public string Decide(decimal ${d.v})\n        {\n            if (${d.v} >= ${d.n}m) return "${d.yes}";\n            return "${d.no}";\n        }\n    }\n}\n`, D],
    (d) => [`public class ${cap(d.noun)}\n{\n    public int ${cap(d.v)} { get; set; }\n    public string Name { get; init; } = "";\n}\n`, N],
    (d) => [`var label = ${d.v} >= ${d.n} ? "${d.yes}" : "${d.no}";\n`, D],
    (d) => [`public async Task<int> Load${cap(d.fn)}Async(string id)\n{\n    var res = await _http.GetFromJsonAsync<int>($"/api/${d.fn}/{id}");\n    return res;\n}\n`, N],
    (d) => [`public string ${pascal(d)}(int ${d.v})\n{\n    if (${d.v} >= ${d.n}\n    {\n        return "${d.yes}";\n    }\n    return "${d.no}";\n}\n`, B()],
    (d) => [`switch (kind)\n{\n    case "${d.yes}":\n        return 1;\n    default:\n        return 0;\n}\n`, D],
    (d) => [`try\n{\n    ${d.v} = int.Parse(raw);\n}\ncatch (FormatException)\n{\n    ${d.v} = 0;\n}\n`, N],
  ],
  go: [
    (d) => [`func ${camel(d)}(${d.v} int) string {\n\tif ${d.v} >= ${d.n} {\n\t\treturn "${d.yes}"\n\t}\n\treturn "${d.no}"\n}\n`, D],
    (d) => [`fmt.Println("${d.fn}", ${d.v})\n`, N],
    (d) => [`for i := 0; i < len(${d.noun}s); i++ {\n\tfmt.Println(${d.noun}s[i])\n}\n`, N],
    (d) => [`if err != nil {\n\treturn err\n}\n`, N],
    (d) => [`${d.v} := 0\nif ${d.v} >= ${d.n} {\n\tstatus = "${d.yes}"\n} else {\n\tstatus = "${d.no}"\n}\n`, D],
    (d) => [`package main\n\nimport "fmt"\n\nfunc main() {\n\t${d.v} := ${d.n + 1}\n\tif ${d.v} > ${d.n} {\n\t\tfmt.Println("${d.yes}")\n\t}\n}\n`, D],
    (d) => [`func ${camel(d)}(kind string) int {\n\tswitch kind {\n\tcase "${d.yes}":\n\t\treturn 1\n\tcase "${d.no}":\n\t\treturn 2\n\tdefault:\n\t\treturn 0\n\t}\n}\n`, D],
    (d) => [`type ${cap(d.noun)} struct {\n\tID    string\n\t${cap(d.v)} int\n}\n\nfunc (x ${cap(d.noun)}) ${cap(d.fn)}() string {\n\tif x.${cap(d.v)} < ${d.n} {\n\t\treturn "${d.no}"\n\t}\n\treturn "${d.yes}"\n}\n`, D],
    (d) => [`for _, ${d.noun} := range ${d.noun}s {\n\ttotal += ${d.noun}.${cap(d.v)}\n}\n`, N],
    (d) => [`func ${camel(d)}(${d.v} int) string {\n\tif ${d.v} >= ${d.n} {\n\t\treturn "${d.yes}"\n\treturn "${d.no}"\n}\n`, B()],
    (d) => [`func load${cap(d.fn)}(ctx context.Context, id string) (int, error) {\n\trow := db.QueryRowContext(ctx, "SELECT ${d.v} FROM ${d.noun}s WHERE id = $1", id)\n\tvar v int\n\tif err := row.Scan(&v); err != nil {\n\t\treturn 0, err\n\t}\n\treturn v, nil\n}\n`, N],
  ],
  rust: [
    (d) => [`fn ${snake(d)}(${d.v}: i32) -> &'static str {\n    if ${d.v} >= ${d.n} {\n        "${d.yes}"\n    } else {\n        "${d.no}"\n    }\n}\n`, D],
    (d) => [`println!("${d.fn}: {}", ${d.v});\n`, N],
    (d) => [`let mut total = 0;\nfor ${d.noun} in &${d.noun}s {\n    total += ${d.noun}.${d.v};\n}\n`, N],
    (d) => [`match ${d.v} {\n    0 => "${d.no}",\n    1..=${d.n} => "${d.mid}",\n    _ => "${d.yes}",\n}\n`, D],
    (d) => [`pub fn ${snake(d)}(${d.v}: u32) -> String {\n    match ${d.v} {\n        x if x >= ${d.n} => String::from("${d.yes}"),\n        _ => String::from("${d.no}"),\n    }\n}\n`, D],
    (d) => [`struct ${cap(d.noun)} {\n    ${d.v}: i32,\n}\n\nimpl ${cap(d.noun)} {\n    pub fn new(${d.v}: i32) -> Self {\n        Self { ${d.v} }\n    }\n\n    pub fn ${d.fn}(&self) -> bool {\n        self.${d.v} >= ${d.n}\n    }\n}\n`, D],
    (d) => [`let ${d.v} = if flagged { ${d.n} } else { 0 };\n`, D],
    (d) => [`use std::collections::HashMap;\n\nlet mut ${d.noun}s: HashMap<String, i32> = HashMap::new();\n${d.noun}s.insert("a".to_string(), ${d.n});\n`, N],
    (d) => [`fn parse_${d.v}(raw: &str) -> Result<i32, String> {\n    raw.parse::<i32>().map_err(|e| e.to_string())\n}\n`, N],
    (d) => [`fn ${snake(d)}(${d.v}: i32) -> &'static str {\n    if ${d.v} >= ${d.n} {\n        "${d.yes}"\n    } else {\n        "${d.no}"\n    \n}\n`, B()],
    (d) => [`if let Some(x) = ${d.noun}s.get(0) {\n    println!("{}", x);\n}\n`, D],
  ],
  ruby: [
    (d) => [`def ${snake(d)}(${d.v})\n  if ${d.v} >= ${d.n}\n    "${d.yes}"\n  else\n    "${d.no}"\n  end\nend\n`, D],
    (d) => [`puts "${d.fn}: #{${d.v}}"\n`, N],
    (d) => [`${d.noun}s.each do |${d.noun}|\n  puts ${d.noun}.${d.v}\nend\n`, N],
    (d) => [`def ${snake(d)}(${d.v})\n  return "${d.no}" if ${d.v} < ${d.n}\n  "${d.yes}"\nend\n`, D],
    (d) => [`case ${d.v}\nwhen 0 then "${d.no}"\nwhen 1..${d.n} then "${d.mid}"\nelse "${d.yes}"\nend\n`, D],
    (d) => [`class ${cap(d.noun)}\n  attr_reader :${d.v}\n\n  def initialize(${d.v})\n    @${d.v} = ${d.v}\n  end\n\n  def ${d.fn}\n    @${d.v} >= ${d.n} ? "${d.yes}" : "${d.no}"\n  end\nend\n`, D],
    (d) => [`${d.v}s = ${d.noun}s.map { |x| x.${d.v} }.select { |v| v > ${d.n} }\n`, N],
    (d) => [`unless ${d.v} >= ${d.n}\n  puts "${d.no}"\nend\n`, D],
    (d) => [`require "json"\n\ndata = JSON.parse(File.read("${d.fn}.json"))\nputs data["${d.v}"]\n`, N],
    (d) => [`def ${snake(d)}(${d.v})\n  if ${d.v} >= ${d.n}\n    "${d.yes}"\n  elsif ${d.v} >= ${half(d)}\n    "${d.mid}"\n  else\n    "${d.no}"\n  end\n`, B()],
    (d) => [`begin\n  ${d.v} = Integer(raw)\nrescue ArgumentError\n  ${d.v} = 0\nend\n`, N],
  ],
  php: [
    (d) => [`<?php\n\nfunction ${camel(d)}($${d.v}) {\n    if ($${d.v} >= ${d.n}) {\n        return "${d.yes}";\n    }\n    return "${d.no}";\n}\n`, D],
    (d) => [`echo "${d.fn}: " . $${d.v};\n`, N],
    (d) => [`$${d.v} = ${d.n};\nif ($${d.v} > ${half(d)}) {\n    echo "${d.yes}";\n} else {\n    echo "${d.no}";\n}\n`, D],
    (d) => [`foreach ($${d.noun}s as $${d.noun}) {\n    echo $${d.noun}['${d.v}'];\n}\n`, N],
    (d) => [`<?php\nclass ${cap(d.fn)}Policy\n{\n    public function decide(int $${d.v}): string\n    {\n        return $${d.v} >= ${d.n} ? '${d.yes}' : '${d.no}';\n    }\n}\n`, D],
    (d) => [`switch ($kind) {\n    case '${d.yes}':\n        return 1;\n    default:\n        return 0;\n}\n`, D],
    (d) => [`$result = match(true) {\n    $${d.v} >= ${d.n} => '${d.yes}',\n    default => '${d.no}',\n};\n`, D],
    (d) => [`public function ${d.fn}(Request $request)\n{\n    $${d.noun} = $this->repo->find($request->id);\n    return response()->json($${d.noun});\n}\n`, N],
    (d) => [`<?php\nfunction ${camel(d)}($${d.v}) {\n    if ($${d.v} >= ${d.n}) {\n        return "${d.yes};\n    }\n    return "${d.no}";\n}\n`, B()],
    (d) => [`<?php echo "<h1>${cap(d.fn)}</h1>"; ?>\n`, N],
  ],
  kotlin: [
    (d) => [`fun ${camel(d)}(${d.v}: Int): String {\n    if (${d.v} >= ${d.n}) {\n        return "${d.yes}"\n    }\n    return "${d.no}"\n}\n`, D],
    (d) => [`fun ${camel(d)}(${d.v}: Int): String = when {\n    ${d.v} >= ${d.n} -> "${d.yes}"\n    ${d.v} >= ${half(d)} -> "${d.mid}"\n    else -> "${d.no}"\n}\n`, D],
    (d) => [`val ${d.v} = ${d.n}\nprintln("${d.fn}: $${d.v}")\n`, N],
    (d) => [`data class ${cap(d.noun)}(val id: String, val ${d.v}: Int)\n`, N],
    (d) => [`val label = if (${d.v} >= ${d.n}) "${d.yes}" else "${d.no}"\n`, D],
    (d) => [`for (${d.noun} in ${d.noun}s) {\n    println(${d.noun}.${d.v})\n}\n`, N],
    (d) => [`class ${cap(d.fn)}Service(private val limit: Int = ${d.n}) {\n    fun check(${d.v}: Int): Boolean {\n        if (${d.v} > limit) return false\n        return true\n    }\n}\n`, D],
    (d) => [`${d.noun}?.let {\n    println(it.${d.v})\n}\n`, N],
    (d) => [`when (kind) {\n    "${d.yes}" -> 1\n    "${d.no}" -> 2\n    else -> 0\n}\n`, D],
    (d) => [`fun ${camel(d)}(${d.v}: Int): String {\n    if (${d.v} >= ${d.n}) {\n        return "${d.yes}"\n    return "${d.no}"\n}\n`, B()],
  ],
  swift: [
    (d) => [`func ${camel(d)}(${d.v}: Int) -> String {\n    if ${d.v} >= ${d.n} {\n        return "${d.yes}"\n    }\n    return "${d.no}"\n}\n`, D],
    (d) => [`let ${d.v} = ${d.n}\nprint("${d.fn}: \\(${d.v})")\n`, N],
    (d) => [`guard let ${d.noun} = ${d.noun}s.first else {\n    return\n}\nprint(${d.noun})\n`, D],
    (d) => [`switch ${d.v} {\ncase 0:\n    return "${d.no}"\ncase 1...${d.n}:\n    return "${d.mid}"\ndefault:\n    return "${d.yes}"\n}\n`, D],
    (d) => [`import Foundation\n\nstruct ${cap(d.noun)} {\n    let id: String\n    var ${d.v}: Int\n}\n`, N],
    (d) => [`for ${d.noun} in ${d.noun}s {\n    print(${d.noun}.${d.v})\n}\n`, N],
    (d) => [`if let value = Int(text) {\n    ${d.v} = value\n} else {\n    ${d.v} = 0\n}\n`, D],
    (d) => [`import SwiftUI\n\nstruct ${cap(d.fn)}View: View {\n    var ${d.v}: Int\n    var body: some View {\n        Text(${d.v} >= ${d.n} ? "${d.yes}" : "${d.no}")\n    }\n}\n`, D],
    (d) => [`func ${camel(d)}(${d.v}: Int) -> String {\n    if ${d.v} >= ${d.n} {\n        return "${d.yes}"\n    return "${d.no}"\n}\n`, B()],
    (d) => [`class ${cap(d.fn)}Store {\n    private var items: [String] = []\n    func add(_ item: String) {\n        items.append(item)\n    }\n}\n`, N],
  ],
  c: [
    (d) => [`#include <stdio.h>\n\nint main(void) {\n    int ${d.v} = ${d.n};\n    if (${d.v} >= ${d.n}) {\n        printf("${d.yes}\\n");\n    } else {\n        printf("${d.no}\\n");\n    }\n    return 0;\n}\n`, D],
    (d) => [`printf("${d.fn}: %d\\n", ${d.v});\n`, N],
    (d) => [`const char *${snake(d)}(int ${d.v}) {\n    if (${d.v} >= ${d.n}) {\n        return "${d.yes}";\n    }\n    return "${d.no}";\n}\n`, D],
    (d) => [`for (int i = 0; i < count; i++) {\n    total += ${d.noun}s[i].${d.v};\n}\n`, N],
    (d) => [`struct ${d.noun} {\n    int id;\n    int ${d.v};\n};\n`, N],
    (d) => [`int *buf = malloc(sizeof(int) * ${d.n});\nif (buf == NULL) {\n    return -1;\n}\nfree(buf);\n`, D],
    (d) => [`switch (kind) {\ncase 1:\n    return ${d.n};\ncase 2:\n    return ${half(d)};\ndefault:\n    return 0;\n}\n`, D],
    (d) => [`#include <stdlib.h>\n#include <string.h>\n\nchar *copy_${d.fn}(const char *src) {\n    char *out = malloc(strlen(src) + 1);\n    strcpy(out, src);\n    return out;\n}\n`, N],
    (d) => [`int ${snake(d)}(int ${d.v}) {\n    if (${d.v} >= ${d.n}) {\n        return 1;\n    \n    return 0;\n}\n`, B()],
    (d) => [`int ${d.v} = argc > 1 ? atoi(argv[1]) : ${d.n};\n`, D],
  ],
  cpp: [
    (d) => [`#include <iostream>\n\nint main() {\n    int ${d.v} = ${d.n};\n    if (${d.v} >= ${d.n}) {\n        std::cout << "${d.yes}" << std::endl;\n    }\n    return 0;\n}\n`, D],
    (d) => [`std::cout << "${d.fn}: " << ${d.v} << std::endl;\n`, N],
    (d) => [`std::string ${snake(d)}(int ${d.v}) {\n    if (${d.v} >= ${d.n}) return "${d.yes}";\n    return "${d.no}";\n}\n`, D],
    (d) => [`std::vector<int> ${d.v}s = {1, 2, ${d.n}};\nfor (auto v : ${d.v}s) {\n    std::cout << v << "\\n";\n}\n`, N],
    (d) => [`class ${cap(d.noun)} {\npublic:\n    explicit ${cap(d.noun)}(int ${d.v}) : ${d.v}_(${d.v}) {}\n    bool ${d.fn}() const { return ${d.v}_ >= ${d.n}; }\nprivate:\n    int ${d.v}_;\n};\n`, D],
    (d) => [`template <typename T>\nT clamp_${d.v}(T x) {\n    return x > ${d.n} ? ${d.n} : x;\n}\n`, D],
    (d) => [`auto ptr = std::make_unique<${cap(d.noun)}>(${d.n});\n`, N],
    (d) => [`std::string ${cap(d.noun)}::${d.fn}() const {\n    switch (kind_) {\n    case Kind::A:\n        return "${d.yes}";\n    default:\n        return "${d.no}";\n    }\n}\n`, D],
    (d) => [`#include <iostream>\nint main() {\n    std::cout << "${d.fn}" << std::endl;\n    return 0;\n`, B(false)],
    (d) => [`for (const auto& [key, value] : ${d.noun}s) {\n    std::cout << key << " " << value << "\\n";\n}\n`, N],
  ],
  sql: [
    (d) => [`SELECT id, ${d.v} FROM ${d.noun}s WHERE ${d.v} >= ${d.n};\n`, N],
    (d) => [`SELECT id,\n       CASE WHEN ${d.v} >= ${d.n} THEN '${d.yes}' ELSE '${d.no}' END AS ${d.fn}\nFROM ${d.noun}s;\n`, D],
    (d) => [`UPDATE ${d.noun}s SET ${d.v} = ${d.n} WHERE id = 42;\n`, N],
    (d) => [`INSERT INTO ${d.noun}s (id, ${d.v}) VALUES (1, ${d.n});\n`, N],
    (d) => [`DELETE FROM ${d.noun}s WHERE ${d.v} < ${half(d)};\n`, N],
    (d) => [`CREATE TABLE ${d.noun}s (\n    id INTEGER PRIMARY KEY,\n    ${d.v} INTEGER NOT NULL CHECK (${d.v} >= 0)\n);\n`, N],
    (d) => [`SELECT ${d.noun}_type, COUNT(*) AS n\nFROM ${d.noun}s\nGROUP BY ${d.noun}_type\nORDER BY n DESC;\n`, N],
    (d) => [`WITH big AS (\n    SELECT * FROM ${d.noun}s WHERE ${d.v} > ${d.n}\n)\nSELECT COUNT(*) FROM big;\n`, N],
    (d) => [`select o.id, c.name from ${d.noun}s o join customers c on c.id = o.customer_id where o.${d.v} > ${d.n}\n`, N],
    (d) => [`SELECT id, ${d.v} FROM ${d.noun}s WHERE (${d.v} >= ${d.n};\n`, B(false)],
  ],
  shell: [
    (d) => [`#!/bin/bash\nset -euo pipefail\n\nif [ "$${d.v}" -ge ${d.n} ]; then\n  echo "${d.yes}"\nelse\n  echo "${d.no}"\nfi\n`, D],
    (d) => [`echo "${d.fn} done"\nls -la\n`, N],
    (d) => [`for f in *.${d.fn}; do\n  echo "$f"\ndone\n`, N],
    (d) => [`cat ${d.noun}s.log | grep ERROR | wc -l\n`, N],
    (d) => [`export ${d.v.toUpperCase()}=${d.n}\nnpm run build\n`, N],
    (d) => [`case "$1" in\n  ${d.yes.split(' ')[0].toLowerCase()}) echo "${d.yes}" ;;\n  *) echo "${d.no}" ;;\nesac\n`, D],
    (d) => [`if [[ -z "$${d.v.toUpperCase()}" ]]; then\n  echo "missing ${d.v}" >&2\n  exit 1\nfi\n`, D],
    (d) => [`${d.fn}() {\n  local n="$1"\n  if (( n > ${d.n} )); then\n    echo "${d.yes}"\n  fi\n}\n`, D],
    (d) => [`curl -s https://example.com/api/${d.fn} | jq '.${d.v}'\n`, N],
    (d) => [`if [ "$${d.v}" -ge ${d.n} ]; then\n  echo "${d.yes}"\n`, B()],
    (d) => [`while read -r line; do\n  echo "$line"\ndone < ${d.noun}s.txt\n`, N],
  ],
};

// Text that is not code a reader can read.
const PROSE = [
  'Please refund the customer if they ask within 30 days.',
  'Hi team, can someone look at why the build is failing on main? Thanks!',
  'The function should return Approve when the amount is under 100 and Review otherwise.',
  'I pasted the wrong thing. Sorry about that.',
  'This is a test. Nothing to see here.',
  'Write a function that checks whether a number is prime.',
  'Customers over 65 get a senior discount of ten percent on weekdays.',
  'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore.',
  'What does this code do? I found it in our repo and nobody knows.',
  'Shipping is free for orders above fifty dollars, except to Alaska and Hawaii.',
  'Step one: install the package. Step two: run the tests. Step three: deploy.',
  'Our policy says managers approve anything above five thousand dollars.',
  'hello world',
  'Can you explain recursion like I am five?',
  'Students who score 90 or more get an A. Between 80 and 89 is a B.',
  'Remember to rotate the API keys every 90 days and record it in the log.',
  'The meeting is moved to Thursday at 3 pm.',
  'If the user is not logged in, send them to the sign-in page. Otherwise show the dashboard.',
  'Thanks for the update. I will review it tomorrow morning.',
  'Error: something went wrong. Please try again later.',
];
const JSONS = (d) => [
  `{"${d.fn}": {"limit": ${d.n}, "label": "${d.yes}"}}`,
  `[{"id": 1, "${d.v}": ${d.n}}, {"id": 2, "${d.v}": ${half(d)}}]`,
  `{\n  "name": "${d.fn}-service",\n  "version": "1.0.0",\n  "scripts": { "test": "node --test" }\n}`,
];
const HTMLS = (d) => [
  `<div class="${d.fn}">\n  <h2>${cap(d.fn)}</h2>\n  <p>${d.yes}</p>\n</div>`,
  `<!DOCTYPE html>\n<html>\n<head><title>${cap(d.fn)}</title></head>\n<body><p>${d.no}</p></body>\n</html>`,
  `<ul>\n  <li>${d.yes}</li>\n  <li>${d.no}</li>\n</ul>`,
];
const YAMLS = (d) => [
  `${d.fn}:\n  limit: ${d.n}\n  label: ${d.yes}\nenabled: true`,
  `- name: ${d.yes}\n  ${d.v}: ${d.n}\n- name: ${d.no}\n  ${d.v}: ${half(d)}`,
  `version: 1\n${d.noun}s:\n  - id: a\n  - id: b`,
];
const BINARY = (i) => { const r = rng(1000 + i); return Array.from({ length: 300 + i * 40 }, () => String.fromCharCode(Math.floor(r() * 0xd7ff))).join('') + '\u0000\u0001\u0002'; };

// The founder's own pastes on the home page (2026-12-05), verbatim.
const FOUNDER = [
  { id: 'founder-if-for-header', language: 'javascript', source: 'if(i=0;i<10;i++){\nprint(this)\n}', expect: { language: 'javascript', kind: 'code', decisions: false, broken: true } },
  { id: 'founder-eslint-index', language: 'javascript', source: `/**\n * @fileoverview Main package entrypoint.\n * @author Nicholas C. Zakas\n */\n\n"use strict";\n\n//------------------------------------------------------------------------------\n// Public Interface\n//------------------------------------------------------------------------------\n\nmodule.exports = {\n    configs: {\n        all: require("./configs/eslint-all"),\n        recommended: require("./configs/eslint-recommended")\n    }\n};\n`, expect: { language: 'javascript', kind: 'code', decisions: false, broken: false } },
  { id: 'founder-python-age', language: 'python', source: `name = input("Enter your name: ")\nage = int(input("Enter your age: "))\n\nprint(f"Hello, {name}!")\n\nif age >= 18:\n    print("You are an adult.")\nelse:\n    print("You are a minor.")\n`, expect: { language: 'python', kind: 'code', decisions: true, broken: false } },
];

// Formatting people bring with a paste: Windows line ends, tabs, a leading blank line, trailing spaces.
function vary(src, lang) {
  const r = rand();
  if (r < 0.08) return { src: src.replace(/\n/g, '\r\n'), how: 'crlf' };
  if (r < 0.14 && lang !== 'python' && lang !== 'go') return { src: src.replace(/^( {4}|  )/gm, '\t'), how: 'tabs' };
  if (r < 0.20) return { src: `\n\n${src}\n\n`, how: 'padded' };
  if (r < 0.24) return { src: src.replace(/\n/g, '   \n'), how: 'trailing-spaces' };
  return { src, how: 'plain' };
}

const FENCE = { python: 'python', javascript: 'js', typescript: 'ts', java: 'java', csharp: 'csharp', go: 'go', rust: 'rust', ruby: 'ruby', php: 'php', kotlin: 'kotlin', swift: 'swift', c: 'c', cpp: 'cpp', sql: 'sql', shell: 'bash' };

const out = [];
const seen = new Set();
const add = (row) => { if (seen.has(row.source)) return; seen.add(row.source); out.push(row); };

for (const f of FOUNDER) add(f);
for (const [lang, templates] of Object.entries(T)) {
  templates.forEach((tpl, ti) => DOMAINS.forEach((d, di) => {
    const [source, flags] = tpl(d);
    const { src, how } = vary(source, lang);
    add({ id: `${lang}-t${ti}-${d.fn}${how === 'plain' ? '' : `-${how}`}`, language: lang, source: src, expect: { language: lang, kind: 'code', ...flags } });
  }));
}
// Markdown answers (a chat reply, a README): the code is in the fence; the fence word names the language.
DOMAINS.forEach((d, di) => {
  for (const lang of Object.keys(T)) {
    if ((di + lang.length) % 4) continue;
    const [code, flags] = T[lang][0](d);
    add({ id: `markdown-${lang}-${d.fn}`, language: lang, source: `Here is the ${d.fn} check:\n\n\`\`\`${FENCE[lang]}\n${code}\`\`\`\n\nIt returns ${d.yes} above ${d.n}.`, expect: { language: lang, kind: 'code', markdown: true, ...flags } });
  }
});
PROSE.forEach((p, i) => add({ id: `prose-${i}`, language: null, source: p, expect: { language: null, kind: 'prose', decisions: false, broken: false } }));
DOMAINS.forEach((d) => {
  JSONS(d).forEach((s, i) => add({ id: `json-${d.fn}-${i}`, language: null, source: s, expect: { language: null, kind: 'json', decisions: false, broken: false } }));
  HTMLS(d).forEach((s, i) => add({ id: `html-${d.fn}-${i}`, language: null, source: s, expect: { language: null, kind: 'html', decisions: false, broken: false } }));
  YAMLS(d).forEach((s, i) => add({ id: `yaml-${d.fn}-${i}`, language: null, source: s, expect: { language: null, kind: 'yaml', decisions: false, broken: false } }));
});
['', ' ', '\n\n\n', '\t\t', '   \n  \n', '\r\n\r\n'].forEach((s, i) => add({ id: `empty-${i}`, language: null, source: s, expect: { language: null, kind: 'empty', decisions: false, broken: false } }));
// A file opened as text: a PNG, a zip, a compiled class, a PDF stream (control bytes and U+FFFD where bytes were not UTF-8).
const MOJIBAKE = [
  '\uFFFDPNG\r\n\u001a\n\u0000\u0000\u0000\rIHDR\u0000\u0000\u0002\u0000\u0000\u0000\u0001\u0000\b\u0006\u0000\u0000\u0000\uFFFD\uFFFDz\uFFFD\u0000\u0000\u0000\u0004sBIT\b\b\b\b|\bd\uFFFD',
  'PK\u0003\u0004\u0014\u0000\u0000\u0000\b\u0000\uFFFD\uFFFDV\uFFFD\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0010\u0000word/document.xml\uFFFD\uFFFD\uFFFD',
  '\uFFFD\uFFFD\uFFFD\uFFFD\u0000\u0000\u00004\u0000\u001d\n\u0000\u0006\u0000\u000f\t\u0000\u0010\u0000\u0011\b\u0000\u0012\u0001\u0000\u0006<init>\u0001\u0000\u0003()V\u0001\u0000\u0004Code',
  '%PDF-1.7\n%\uFFFD\uFFFD\uFFFD\uFFFD\n1 0 obj\n<< /Filter /FlateDecode /Length 512 >>\nstream\nx\uFFFD\uFFFD\u0016\uFFFD\u0003\uFFFD\u0011\uFFFD\uFFFD\u0007\uFFFD\u0002\uFFFD\uFFFD',
];
MOJIBAKE.forEach((s, i) => add({ id: `binary-file-${i}`, language: null, source: s, expect: { language: null, kind: 'binary', decisions: false, broken: false } }));
for (let i = 0; i < 8; i++) add({ id: `binary-${i}`, language: null, source: BINARY(i), expect: { language: null, kind: 'binary', decisions: false, broken: false } });

const ids = new Set();
for (const r of out) { let id = r.id, k = 2; while (ids.has(id)) id = `${r.id}-${k++}`; r.id = id; ids.add(id); }

const file = join(dirname(fileURLToPath(import.meta.url)), 'corpus.jsonl');
writeFileSync(file, out.map((r) => JSON.stringify(r)).join('\n') + '\n');
const by = {};
for (const r of out) { const k = r.expect.kind === 'code' ? r.language : r.expect.kind; by[k] = (by[k] ?? 0) + 1; }
console.log(`${out.length} snippets -> ${file}`);
console.log(Object.entries(by).map(([k, v]) => `${k} ${v}`).join(', '));
