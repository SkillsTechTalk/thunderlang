// Shared by the parser, CLI and browser. A package name in a Use line is data,
// never a path to a local file, a repository URL, or a package-manager option.
import { diag } from './diagnostics.mjs';

const targets = new Map([['maven', 'java'], ['java', 'java'], ['go', 'go'], ['crates', 'rust']]);
const sources = new Map([['java', 'maven'], ['go', 'go'], ['rust', 'crates']]);
export const packageSource = (target) => sources.get(target);
export const nativeTarget = (ecosystem) => targets.get(ecosystem);
const examples = {
  java: 'Use "java.lang.Math" from Java as math',
  maven: 'Use "org.apache.commons.lang3.StringUtils" from Maven "org.apache.commons:commons-lang3" version "3.20.0" as words',
  go: 'Use "github.com/bmatcuk/doublestar/v4" from Go version "v4.10.0" as paths',
  crates: 'Use "strsim" from crates version "0.11.1" as words',
};
const quoted = (t) => t?.t === 'str' && t.parts.every((p) => typeof p === 'string') ? t.parts.join('') : null;
const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const goPath = /^[a-zA-Z0-9_][\w-]*(?:\.[\w-]+)*(?:\/[a-zA-Z0-9_][\w-]*(?:\.[\w-]+)*)*$/;
const javaClass = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+$/;
const mavenId = /^[a-zA-Z0-9_][\w-]*(?:\.[\w-]+)*:[a-zA-Z0-9_][\w-]*(?:\.[\w-]+)*$/;

/** Return a checked import for each supported form. Go subpackages can name their parent module. */
export function nativeUse(ecosystem, names, eco, hasAlias, fail) {
  const problem = (reason) => fail('TC108', `${reason} For example, ${examples[ecosystem]}.`);
  const module = names.length === 1 && quoted(names[0]);
  if (!module || !hasAlias) problem('Give the library a quoted name and a short name after "as".');
  if (ecosystem === 'java') {
    if (eco.length !== 1 || !javaClass.test(module) || !/^(java|javax)\./.test(module)) problem('Name a class in the Java standard library. For other classes, use Maven with a package and version.');
    return { ecosystem, module };
  }
  if (ecosystem === 'go' && eco.length === 1 && !module.split('/')[0].includes('.') && goPath.test(module) && !/^(C|thunderprogram)(\/|$)/.test(module)) return { ecosystem, module };
  const explicit = ecosystem === 'maven' || (ecosystem === 'go' && eco[1]?.t === 'str');
  const pkg = explicit ? quoted(eco[1]) : module;
  const idx = explicit ? 2 : 1;
  const version = eco[idx]?.t === 'word' && eco[idx].text.toLowerCase() === 'version' && eco.length === idx + 2 && quoted(eco[idx + 1]);
  if (!pkg || !version) problem('Name the package and its exact version.');
  if (ecosystem === 'maven') {
    if (!javaClass.test(module) || !mavenId.test(pkg) || !/^\d+(?:[._-][A-Za-z0-9]+)*$/.test(version) || /SNAPSHOT/i.test(version)) problem('Use a Java class, a Maven "group:artifact" and an exact release version.');
  } else if (ecosystem === 'go') {
    if (!goPath.test(module) || !goPath.test(pkg) || !pkg.split('/')[0].includes('.') || !(module === pkg || module.startsWith(pkg + '/'))) problem('Use the full Go package path inside its module.');
    if (!version.startsWith('v') || !semver.test(version.slice(1))) problem('Start the Go version with v, as in "v4.10.0".');
  } else if (!/^[a-zA-Z][\w-]*$/.test(pkg) || !semver.test(version)) problem('Name a crate and an exact version such as "0.11.1".');
  return { ecosystem, module, package: pkg, version };
}

export function nativeRefusals(info, target) {
  const out = [];
  for (const m of info.modules ?? []) {
    const need = nativeTarget(m.ecosystem);
    if (need && need !== target && !info.imported?.has(m)) out.push(diag('TC412', m.line,
      `"${m.module}" needs --target ${need}. It cannot run ${target ? 'on the ' + target + ' target' : 'on the Thunder engine'}.`,
      `Build with --target ${need}, or set target = "${need}" under [build] in thunder.toml.`));
  }
  return out;
}

// Do not let a package manager silently pick one of two requested versions.
export function nativeDependencies(results, ecosystem, conflict) {
  const packages = new Map();
  for (const r of results) for (const m of r.info?.modules ?? []) {
    if (m.ecosystem !== ecosystem || !m.package || r.info.imported?.has(m)) continue;
    const prior = packages.get(m.package);
    if (prior && m.version !== prior.version) {
      const d = diag('TC413', m.line, `"${m.package}" asks for ${m.version} here and ${prior.version} elsewhere in this build.`, 'Use one version of this package throughout the project.');
      if (!conflict) throw new Error(d.message);
      conflict(r, d);
    } else packages.set(m.package, m);
  }
  return [...packages.values()].sort((a, b) => a.package < b.package ? -1 : a.package > b.package ? 1 : 0);
}
