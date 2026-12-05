// Adding to a list always says what kind of thing is added, even when it can't be said in words; and `...(` keeps its dots.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCode } from '../src/read.mjs';

const first = (src, language) => readCode(src, { language }).items[0].steps[0].says;
const js = (stmt) => first(`function f(lines, xs, a, b, go) {\n  ${stmt};\n  go(lines);\n}`, 'typescript');

test('what is added is named by its kind (TypeScript, JavaScript)', () => {
  const tests = {
    'lines.push(`- ${a.title} ` + `${go(a)}${b ? `, ${b}` : ""}`)': 'Adds a text to lines',
    'lines.push("x" + a)': 'Adds a text to lines',
    'lines.push(...xs.map((x) => `- ${x}`))': 'Adds the values of a list to lines',
    'lines.push(...(a ? [`x ${a}`] : []))': 'Adds the values of a list to lines',
    'lines.push(...xs)': 'Adds the values of a list to lines',
    'lines.push(a ? 1 : 2)': 'Adds a value to lines',
    'lines.push(a === "x" ? "b" : "c" + b)': 'Adds a value to lines',
    'lines.push(a - 1)': 'Adds a value to lines',
    'lines.push(`a ${b}`)': 'Adds "a «b»" to lines',
    'lines.push("", ...xs)': 'Adds several values to lines',
    'lines.push(a)': 'Adds a to lines',
  };
  for (const [stmt, says] of Object.entries(tests)) assert.equal(js(stmt), says, stmt);
});

test('what is added is named by its kind (Python, Ruby, Java, C#, Rust)', () => {
  const py = (s) => first(`def f(lines, xs, a):\n    ${s}\n    go(lines)\n`, 'python');
  assert.equal(py('lines.append(f"{a}")'), 'Adds a text to lines');
  assert.equal(py('lines.append((a, xs))'), 'Adds a value to lines');
  assert.equal(py('lines.extend([f"- {x}" for x in xs])'), 'Adds the values of a list to lines');
  assert.equal(py('lines.extend(b"\\n")'), 'Adds a text to lines');
  assert.equal(first('def f(lines, xs)\n  lines.push(*xs)\n  go(lines)\nend', 'ruby'), 'Adds the values of a list to lines');
  assert.equal(first('class K {\n  void f(List<String> lines, String b) {\n    lines.add("a " + b);\n    go(lines);\n  }\n}', 'java'), 'Adds a text to lines');
  assert.equal(first('class K {\n  void F(List<string> lines, string b) {\n    lines.Add($"a {b}");\n    Go(lines);\n  }\n}', 'csharp'), 'Adds a text to lines');
  assert.equal(first('fn f(lines: &mut Vec<String>, xs: Vec<String>) {\n    lines.extend(xs.iter().map(|x| format!("a {}", x)));\n    go(lines);\n}', 'rust'), 'Adds the values of a list to lines');
});

test('`+=` names what it adds by its kind when the words are not known', () => {
  const py = (s) => first(`def f(lines, xs, a, b, n):\n    ${s}\n    go(lines)\n`, 'python');
  const tests = {
    'lines += [f"a {b}"]': 'Adds the values of a list to lines',
    'lines += [\n        f"{a}",\n        b,\n    ]': 'Adds the values of a list to lines',
    'lines += [""] + xs': 'Adds the values of a list to lines',
    'lines += (a, b)': 'Adds the values of a list to lines',
    'lines += [a]': 'Adds a list with only a to lines',
    'lines += xs': 'Adds xs to lines',
    'n += a + b': 'Adds a worked-out value to n',
    'n += (a + b)': 'Adds a worked-out value to n',
    'n += 1': 'Adds 1 to n',
    'n += b"x"': 'Adds a text to n',
  };
  for (const [stmt, says] of Object.entries(tests)) assert.equal(py(stmt), says, stmt);
  assert.equal(first('def f(lines, b)\n  lines += ["a #{b}"]\n  go(lines)\nend', 'ruby'), 'Adds the values of a list to lines');
});

test('a spread of a bracketed value keeps its three dots, and an optional call still reads as a call', () => {
  const all = JSON.stringify(readCode('function f(m, k, a) {\n  finding(pf, ...(0, go)(a), { title });\n  a?.(1);\n  return [...(m.get(k) ?? [])];\n}', { language: 'javascript' }).items);
  assert.doesNotMatch(all, /(?<!\.)\.\.\(/);
  assert.match(all, /Calls a, if a has a value/);
});
