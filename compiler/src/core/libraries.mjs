// Where a Java, Maven, Go, or Cargo library belongs (Use "<name>" from <home> … as <name>), and the refusal in every other
// language. Python modules, npm packages, and .NET types have their own, older codes (target-typescript.mjs).
import { diag } from './diagnostics.mjs';

export const HOMES = {
  __proto__: null,
  java: { target: 'java', what: 'is a Java class', kind: 'the Java class', run: 'Java' },
  maven: { target: 'java', what: 'is from a Maven package', kind: 'the Java class', run: 'Java' },
  go: { target: 'go', what: 'is a Go package', kind: 'the Go package', run: 'Go' },
  rust: { target: 'rust', what: 'is part of Rust', kind: 'the Rust library', run: 'Rust' },
  cargo: { target: 'rust', what: 'is from a Rust crate', kind: 'the Rust crate', run: 'Rust' },
};

/** The libraries of one target a file uses itself: [the "use" statements]. */
export const librariesFor = (info, target) => (info.modules ?? []).filter((m) => !info.imported?.has(m) && HOMES[m.ecosystem]?.target === target);
/** The same for a whole program, each once. */
export const librariesOf = (results, target) => [...new Map(results.flatMap((r) => librariesFor(r.info, target).map((m) => [`${m.ecosystem} ${m.module} ${m.package ?? ''} ${m.version ?? ''}`, { ...m, file: r.file }]))).values()];

/** TC412 for every library of another language, when a file is compiled for `target` (named `targetName` in the message). */
export function libraryRefusals(info, target, targetName) {
  return (info.modules ?? []).filter((m) => !info.imported?.has(m) && HOMES[m.ecosystem] && HOMES[m.ecosystem].target !== target).map((m) => {
    const h = HOMES[m.ecosystem];
    return diag('TC412', m.line, `"${m.module}" ${h.what}, and this program is compiled to ${targetName}, which cannot use it: it needs --target ${h.target}.`,
      `Build for ${h.run} to use it: --target ${h.target}, or target = "${h.target}" under [build] in thunder.toml. Thunder never swaps in a different library.`);
  });
}

/** Two versions of one package in one program: TC413 at the second, since a build can hold only one. */
export function versionConflicts(results, target) {
  const first = new Map(), out = [];
  for (const r of results) for (const m of librariesFor(r.info, target)) {
    if (!m.version) continue; const name = m.package ?? m.module, was = first.get(name);
    if (!was) first.set(name, { ...m, file: r.file }); else if (was.version !== m.version) out.push({ result: r, d: diag('TC413', m.line, `This asks for ${name} ${m.version}, and ${was.file === r.file ? `line ${was.line}` : `${was.file}, line ${was.line},`} asks for ${was.version}. One program uses one version.`, 'Write the same version in both places.') });
  }
  return out;
}

const VERSION = /^v?\d+(\.\d+){0,3}([-+.][\w.-]+)?$/;
/** Read what follows "from" for these homes: { ecosystem, package?, version? }, { problem }, or null when it is none of them. */
export function libraryHome(words, plain, isWord) {
  const w = words[0]?.t === 'word' ? words[0].text.toLowerCase() : '', text = (t) => (t?.t === 'str' ? plain(t) : null);
  const version = (at) => (isWord(words[at], 'version') && words.length === at + 2 ? text(words[at + 1]) : undefined);
  if (w === 'java') return words.length === 1 ? { ecosystem: 'java' } : { problem: 'A class that comes with Java needs no version: Use "java.lang.Math" from Java as math.' };
  if (w === 'maven') { const p = text(words[1]), v = version(2); return p && v && /^[\w.-]+:[\w.-]+$/.test(p) && VERSION.test(v) && !/SNAPSHOT/i.test(v) ? { ecosystem: 'maven', package: p, version: v } : { problem: 'Name the Maven package and its version: Use "org.apache.commons.codec.digest.DigestUtils" from Maven "commons-codec:commons-codec" version "1.17.1" as digests.' }; }
  // A package inside a module names the module too (2.6.2's form): Use "<package>" from Go "<module>" version "v1.2.3".
  if (w === 'go' && text(words[1]) != null) { const p = text(words[1]), v = version(2); return v && /^v\d+\.\d+\.\d+([-+][\w.+-]+)?$/.test(v) && /^[\w.-]+(\/[\w.-]+)+$/.test(p) ? { ecosystem: 'go', package: p, version: v } : { problem: 'Name the module and its exact version: Use "<package>" from Go "<module>" version "v1.2.3" as <name>.' }; }
  if (w === 'go') { if (words.length === 1) return { ecosystem: 'go' }; const v = version(1); return v && /^v\d+\.\d+\.\d+([-+][\w.+-]+)?$/.test(v) ? { ecosystem: 'go', version: v } : { problem: 'Name the version the Go module is tagged with: Use "github.com/google/uuid" from Go version "v1.6.0" as uuids.' }; }
  if (w === 'rust') return words.length === 1 ? { ecosystem: 'rust' } : { problem: 'What comes with Rust needs no version: Use "f64" from Rust as floats.' };
  // crates is 2.6.2's word for Cargo: Use "strsim" from crates version "0.11.1" as words.
  if (w === 'cargo' || w === 'crates') { const p = text(words[1]), v = version(p == null ? 1 : 2); return v && /^\d+\.\d+\.\d+([-+][\w.+-]+)?$/.test(v) && (p == null || /^[A-Za-z][\w-]*$/.test(p)) ? { ecosystem: 'cargo', ...(p ? { package: p } : {}), version: v } : { problem: 'Name the whole version of the crate: Use "strsim" from Cargo version "0.11.1" as similar.' }; }
  return null;
}
/** Is the quoted name right for its home? The problem, or null. */
export function libraryNameProblem(name, home) {
  if (home.ecosystem === 'go' && home.package && !(name === home.package || name?.startsWith(`${home.package}/`))) return `"${name}" is not inside the module "${home.package}". Name the package by its full path inside that module: Use "${home.package}/<package>" from Go "${home.package}" version "${home.version}" as <name>.`;
  if (home.ecosystem === 'java' || home.ecosystem === 'maven') return name != null && /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)+$/.test(name) ? null : 'Write a Java class with its package, in quotes, for example: Use "java.lang.Math" from Java as math.';
  if (home.ecosystem === 'cargo' || home.ecosystem === 'rust') return name != null && /^[A-Za-z_]\w*(::[A-Za-z_]\w*)*$/.test(name) ? null : 'Write where the Rust functions are, in quotes, for example: Use "strsim" from Cargo version "0.11.1" as similar.';
  if (name == null || !/^[A-Za-z0-9][\w.~-]*(\/[\w.~-]+)*$/.test(name)) return 'Write a Go package by its import path, in quotes, for example: Use "strings" from Go as texts.';
  const own = !name.split('/')[0].includes('.');
  if (own && home.version) return `"${name}" comes with Go, so it has no version of its own: Use "${name}" from Go as <name>.`;
  if (!own && !home.version) return `Name the version of "${name}": Use "${name}" from Go version "v1.6.0" as <name>.`;
  return null;
}

// The target each refusal of a library points to: a Python module, an npm package, a .NET library, and TC412's own.
const NEEDS = { __proto__: null, TC405: 'python', TC408: 'typescript', TC409: 'csharp', TC412: null };
/**
 * A library refusal with where its import is: { import, col, length } (1-based column of the name as written, quotes
 * included), the selected `target` ("engine" for the Thunder engine) and the `alternative` that can use it. Other
 * diagnostics are given back as they are. The words of the message do not change.
 */
export function atImport(d, source, info, target, engine = null) {
  if (!(d.code in NEEDS)) return d;
  const m = (info?.modules ?? []).find((x) => x.line === d.line && !info.imported?.has(x)); if (!m) return d;
  const text = String(source ?? '').split('\n')[d.line - 1] ?? '';
  let col = text.indexOf(`"${m.module}"`), length = m.module.length + 2;
  if (col < 0) { const w = new RegExp(`(?<![\\w.])${m.module.replace(/[.]/g, '\\.')}(?![\\w.])`).exec(text); col = w ? w.index : -1; length = m.module.length; }
  return { ...d, import: m.module, ...(col >= 0 ? { col: col + 1, length } : {}), target: engine === 'thunder' ? 'engine' : target, alternative: NEEDS[d.code] ?? HOMES[m.ecosystem]?.target ?? null };
}
