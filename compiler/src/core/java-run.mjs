// Writing compiled Java to disk, compiling it with javac, and running it.
//
// Layout of a build (generated/java/): app/<Class>.java for every Thunder file and app/RunTests.java, the runtime in
// thunder/ (ThunderRuntime.java and T.java), and the compiled classes in classes/. Running needs a JDK 17 or newer:
// Thunder looks in THUNDER_JAVA_HOME, then JAVA_HOME, then the PATH. Without one it says plainly what to install.
import { writeFileSync, mkdirSync, readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, delimiter } from 'node:path';
import { spawnSync } from 'node:child_process';
import { toJava, javaTestRunner, javaClassName } from './target-java.mjs';
import { pythonOnlyUses, npmRefusals, dotnetRefusals, storeRefusals, httpRefusals } from './target-typescript.mjs';
import { diag } from './diagnostics.mjs';
import { libraryRefusals, librariesFor, librariesOf } from './libraries.mjs';
import { readLockFile, updateLockFile, damagedLockText } from './library-lock.mjs';

const RUNTIME_DIR = new URL('./java/thunder/', import.meta.url);
/** The Java runtime, written next to compiled Java: { 'thunder/ThunderRuntime.java': text, 'thunder/T.java': text }. */
export const JAVA_RUNTIME = Object.fromEntries(['ThunderRuntime.java', 'T.java'].map((f) => [`thunder/${f}`, readFileSync(new URL(f, RUNTIME_DIR), 'utf8')]));

/** The names a src file gives a test file (its records, functions, and kept values). */
const exportedNames = (r) => [...r.info.records, ...r.info.funcs, ...r.info.consts, ...librariesFor(r.info, 'java')].filter((s) => !r.info.imported?.has(s)).map((s) => s.py);

/** TC405 for every Use in a file: Python modules exist only for the Python target. */
export function javaDiagnostics(result) {
  return [...libraryRefusals(result.info, 'java', 'Java'), ...npmRefusals(result.info, 'Java', diag), ...dotnetRefusals(result.info, 'Java', diag), ...storeRefusals(result.info, 'Java', diag), ...httpRefusals(result.info, 'Java', diag), ...pythonOnlyUses(result.info).map((u) => diag('TC405', u.line,
    `"${u.module}" is a Python module, and this program is compiled to Java, which cannot use it.`,
    'Build for Python (target = "python") to use Python modules. Thunder never swaps in a different library.'))];
}

/** Compile checked results to Java: { 'app/<Class>.java': text, 'app/RunTests.java': text }. */
export function compileJava(results, { pkg = 'app' } = {}) {
  const src = results.filter((r) => r.kind !== 'test');
  const out = {};
  for (const r of results) {
    const imports = (r.kind === 'test' ? src : r.uses ?? []).map((s) => ({ module: s.module, names: exportedNames(s) }));
    out[`${pkg}/${javaClassName(r.module)}.java`] = toJava(r.program, r.info, { source: r.file, module: r.module, imports, pkg });
  }
  out[`${pkg}/RunTests.java`] = javaTestRunner(results, pkg);
  return out;
}

/** Write the Java for every result and the runtime into outDir. Gives back the files written (relative paths). */
export function writeJava(results, outDir, { pkg = 'app' } = {}) {
  const libraries = librariesOf(results, 'java'), packages = libraries.filter((m) => m.ecosystem === 'maven');
  const files = { ...compileJava(results, { pkg }), ...JAVA_RUNTIME, ...(libraries.length ? { 'thunder/ThunderLibraries.java': JAVA_LIBRARIES } : {}) };
  if (!libraries.length) rmSync(join(outDir, 'thunder', 'ThunderLibraries.java'), { force: true });
  writePom(outDir, packages);
  rmSync(join(outDir, pkg), { recursive: true, force: true }); // a file removed from the project leaves no stale class
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(join(outDir, rel, '..'), { recursive: true });
    writeFileSync(join(outDir, rel), text);
  }
  return Object.keys(files);
}

const exe = (name) => (process.platform === 'win32' ? `${name}.exe` : name);
const works = (cmd) => { try { const r = spawnSync(cmd, ['-version'], { encoding: 'utf8' }); return r.status === 0; } catch { return false; } };

/** Where the JDK is: { javac, java } or { error }. THUNDER_JAVA_HOME, then JAVA_HOME, then the PATH. */
export function findJava({ env = process.env } = {}) {
  for (const home of [env.THUNDER_JAVA_HOME, env.JAVA_HOME].filter(Boolean)) {
    const javac = join(home, 'bin', exe('javac')), java = join(home, 'bin', exe('java'));
    if (existsSync(javac) && existsSync(java) && works(javac)) return { javac, java };
  }
  for (const dir of String(env.PATH ?? '').split(delimiter).filter(Boolean)) {
    const javac = join(dir, exe('javac')), java = join(dir, exe('java'));
    if (existsSync(javac) && existsSync(java) && works(javac)) return { javac, java };
  }
  return { error: 'Running Java needs a JDK 17 or newer (javac and java), and none was found. Install one (for example from https://adoptium.net) and put it on the PATH, or set JAVA_HOME. "thunder build --target java" works without it.' };
}

/** The boundary to Java libraries, written next to the program only when it uses one. */
export const JAVA_LIBRARIES = readFileSync(new URL('ThunderLibraries.java', RUNTIME_DIR), 'utf8');

const pom = (packages) => `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generated by the Thunder compiler: the Maven packages this program names. Get them with: mvn dependency:copy-dependencies -->
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>thunder</groupId>
  <artifactId>program</artifactId>
  <version>1</version>
  <dependencies>
${packages.map((p) => { const [g, a] = p.package.split(':'); return `    <dependency><groupId>${g}</groupId><artifactId>${a}</artifactId><version>${p.version}</version></dependency>`; }).join('\n')}
  </dependencies>
  <build><plugins><plugin>
    <groupId>org.apache.maven.plugins</groupId><artifactId>maven-dependency-plugin</artifactId>
    <configuration><outputDirectory>\${project.basedir}/lib</outputDirectory><includeScope>runtime</includeScope></configuration>
  </plugin></plugins></build>
</project>
`;
/** pom.xml for the packages a program names. When they change, the jars of the earlier ones are not kept: they would win. */
function writePom(outDir, packages) {
  const at = join(outDir, 'pom.xml'), text = packages.length ? pom([...new Map(packages.map((p) => [p.package, p])).values()].sort((a, b) => (a.package < b.package ? -1 : 1))) : null, was = existsSync(at) ? readFileSync(at, 'utf8') : null;
  if (was !== null && was !== text) rmSync(join(outDir, 'lib'), { recursive: true, force: true });
  if (text === null) rmSync(at, { force: true }); else { mkdirSync(outDir, { recursive: true }); writeFileSync(at, text); }
}

export const JAVA_LOCK = 'thunder-java.lock.json';
const JAVA_LOCK_SCHEMA = 'thunder-java-lock-v1', isJarHash = (f, h) => f.endsWith('.jar') && typeof h === 'string' && /^[0-9a-f]{64}$/.test(h);
/**
 * The jars in outDir/lib for the packages in its pom.xml: { jars } or { error } in words. Nothing is downloaded here. The
 * first time, each jar's sha256 is kept in thunder-java.lock.json in `base`; after that a jar that is not the same file is
 * refused, so every computer runs the same code.
 */
export function javaJars(outDir, base) {
  const at = join(outDir, 'pom.xml'); if (!existsSync(at)) return { jars: [] };
  const wanted = [...readFileSync(at, 'utf8').matchAll(/<dependency><groupId>(.+?)<\/groupId><artifactId>(.+?)<\/artifactId><version>(.+?)<\/version>/g)].map((m) => ({ name: `${m[1]}:${m[2]}`, version: m[3], jar: `${m[2]}-${m[3]}.jar` }));
  // One lock file for the folder, whatever programs are in it: a jar is the same file for all of them. A damaged one
  // stops here, before anything is fetched, and is kept as it is.
  const lock = join(base, JAVA_LOCK), read = readLockFile(lock, JAVA_LOCK_SCHEMA, 'jars', isJarHash);
  if (read.damaged) return { error: damagedLockText(lock, read.damaged) };
  const lib = join(outDir, 'lib'), jarsHere = () => (existsSync(lib) ? readdirSync(lib).filter((f) => f.endsWith('.jar')).sort() : []);
  let here = jarsHere(), gone = wanted.filter((w) => !here.includes(w.jar));
  // Jars that are not here yet are fetched with Maven, as 2.6.2 did. With THUNDER_OFFLINE=1 Maven works offline (-o): it
  // copies them from this computer's Maven folder only, and when they are not there the run stops and says the command.
  // The lock below still checks every jar against the one this program was locked to.
  const offline = process.env.THUNDER_OFFLINE === '1';
  if (gone.length) {
    const win = process.platform === 'win32', args = ['-B', '-q', ...(offline ? ['-o'] : []), '-f', at, 'dependency:copy-dependencies'];
    const got = spawnSync(win ? 'cmd.exe' : 'mvn', win ? ['/d', '/c', 'mvn.cmd', ...args] : args, { cwd: outDir, encoding: 'utf8' });
    if (got.error?.code === 'ENOENT' && !offline) return { error: `This program uses ${gone.map((g) => `${g.name} ${g.version}`).join(' and ')}. Install Maven (https://maven.apache.org) and put mvn on your PATH to get ${gone.length === 1 ? 'it' : 'them'}.` };
    here = jarsHere(); gone = wanted.filter((w) => !here.includes(w.jar));
  }
  if (gone.length) return { error: `This program uses ${gone.map((g) => `${g.name} ${g.version}`).join(' and ')}, which ${gone.length === 1 ? 'is' : 'are'} not downloaded yet. It was not fetched (THUNDER_OFFLINE=1 is set, or the download failed). Get ${gone.length === 1 ? 'it' : 'them'} with Maven (https://maven.apache.org):\n  mvn -q -f "${join(outDir, 'pom.xml')}" dependency:copy-dependencies` };
  const was = read.entries;
  const now = Object.fromEntries(here.map((f) => [f, createHash('sha256').update(readFileSync(join(lib, f))).digest('hex')])), other = here.find((f) => was[f] && was[f] !== now[f]);
  if (other) return { error: `${other} in ${lib} is not the file this program was locked to (${JAVA_LOCK}): its contents are different. Delete ${lib} and get the packages again. If the change is meant, take ${other} out of ${JAVA_LOCK}.` };
  if (Object.keys(now).some((f) => !was[f])) {
    const saved = updateLockFile(lock, JAVA_LOCK_SCHEMA, 'jars', isJarHash, (all) => (Object.keys(now).some((f) => !all[f]) ? { ...all, ...Object.fromEntries(Object.entries(now).filter(([f]) => !all[f])) } : null));
    if (saved.error) return { error: saved.error };
  }
  return { jars: here.map((f) => join(lib, f)) };
}

/** javac every source in outDir into outDir/classes. { ok, output }. */
export function compileJavaSources(outDir, jdk, files) {
  const classes = join(outDir, 'classes');
  rmSync(classes, { recursive: true, force: true });
  mkdirSync(classes, { recursive: true });
  const r = spawnSync(jdk.javac, ['--release', '17', '-encoding', 'UTF-8', '-nowarn', '-d', classes, ...files.map((f) => join(outDir, f))], { encoding: 'utf8' });
  return { ok: r.status === 0, output: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() };
}

/** Options that make a short program start fast. */
export const JAVA_FAST = ['-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1', '-Xshare:auto'];

/**
 * Compile the Java in outDir and run one class (`main` is a Thunder module, or 'RunTests'), in the folder `cwd`.
 * Returns spawnSync's result ({ status, stdout, stderr }), or { status: 2, stderr, error } when Java cannot run here.
 */
export function runJava(outDir, files, main, { cwd = outDir, stdio = 'pipe', pkg = 'app', timeout } = {}) {
  const jdk = findJava();
  if (jdk.error) return { status: 2, stdout: '', stderr: `${jdk.error}\n`, error: jdk.error };
  const own = javaJars(outDir, cwd); if (own.error) return { status: 2, stdout: '', stderr: `${own.error}\n`, error: own.error };
  const c = compileJavaSources(outDir, jdk, files.filter((f) => f.endsWith('.java')));
  if (!c.ok) return { status: 2, stdout: '', stderr: `javac could not compile the generated Java (a bug in Thunder):\n${c.output}\n`, error: c.output };
  const cls = main === 'RunTests' ? 'RunTests' : javaClassName(main);
  return spawnSync(jdk.java, [...JAVA_FAST, '-cp', [join(outDir, 'classes'), ...own.jars].join(delimiter), `${pkg}.${cls}`], { cwd, stdio, timeout, encoding: 'utf8' });
}
