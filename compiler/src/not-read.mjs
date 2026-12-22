// A file Thunder has no reader for says so. It is never read as some other language: before this, a Makefile, a Nix
// file, a GitLab CI pipeline, or any file with an extension Thunder did not know was read as TypeScript and came
// back as "0 decisions", which looks like "nothing in it". Browser-safe, deterministic.
import { readableFormat } from './file-formats.mjs';

/** Extensions a reader (read.mjs) or a lifter (lift.mjs) handles; those keep their own messages. */
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|pyi?|go|rs|rt|cs|java|kts?|php|rb|sql|c|cc|cpp|cxx|c\+\+|hpp|hh|hxx|ipp|tpp|h|swift|r|sh|bash|zsh|ksh|ps1|psm1|pl|pm|t|scala|sc|exs?)$/i;
/** Files that can hold script the JavaScript and TypeScript reader takes as it is. */
const HOLDS_SCRIPT = /\.(vue|svelte|astro|html?|mdx|thunder)$/i;
const SHELL_FIRST_LINE = /^#!\s*\S*\/(?:env\s+(?:-\S+\s+)*)?(?:ba|z|k|da|a)?sh\b/;

const base = (p) => p.slice(p.lastIndexOf('/') + 1);
const isYaml = (p) => /\.ya?ml$/i.test(p);

/** What a file Thunder does not read is, by its name and, when the name is not enough, its first lines. */
const FORMATS = [
  ['Makefiles', (p) => /^(GNU)?[Mm]akefile(\.[\w.-]+)?$/.test(base(p)) || /\.(mk|mak)$/i.test(p)],
  ['Nix files', (p) => /\.nix$/i.test(p)],
  ['GitLab CI pipelines', (p) => /^\.gitlab-ci([\w.-]*)\.ya?ml$/i.test(base(p))],
  ['Azure Pipelines', (p) => /^azure-pipelines([\w.-]*)\.ya?ml$/i.test(base(p))],
  ['CircleCI pipelines', (p) => /(^|\/)\.circleci\/config\.ya?ml$/i.test(p)],
  ['Jenkins pipelines', (p) => /^Jenkinsfile([\w.-]*)$/.test(base(p))],
  ['Helm charts', (p, head) => /^Chart\.ya?ml$/.test(base(p)) || (isYaml(p) && /\{\{[-\s]*[.\w]/.test(head))],
  ['CloudFormation templates', (p, head) => /\.(ya?ml|json|template)$/i.test(p) && /AWSTemplateFormatVersion/.test(head)],
  ['Azure ARM templates', (p, head) => /\.json$/i.test(p) && /deploymentTemplate\.json/.test(head)],
  ['Terraform files written as JSON (.tf.json)', (p) => /\.tf\.json$/i.test(p)],
  ['Ansible playbooks', (p, head) => isYaml(p) && /^-\s+(?:name:[^\n]*\n\s+)?hosts:/m.test(head)],
  ['YAML files other than GitHub Actions workflows, Kubernetes, and Docker Compose', (p) => isYaml(p)],
  ['JSON files', (p) => /\.(json|jsonc|json5)$/i.test(p)],
  ['HCL files other than Terraform (.tf)', (p) => /\.hcl$/i.test(p)],
  ['Windows batch files', (p) => /\.(bat|cmd)$/i.test(p)],
  ['fish scripts', (p) => /\.fish$/i.test(p)],
  ['CMake files', (p) => /^CMakeLists\.txt$/.test(base(p)) || /\.cmake$/i.test(p)],
  ['text files', (p) => /\.(txt|md|markdown|rst|adoc)$/i.test(p)],
  ['settings files', (p) => /\.(toml|ini|cfg|conf|env|properties)$/i.test(p) || /^\.env(\.[\w.-]+)?$/.test(base(p))],
];

/**
 * Why Thunder does not read this file, as a sentence, or null when it does (or when the file's extension belongs to a
 * language with its own message). `source` is the file's text, or at least its first lines.
 */
export function notReadReason(file, source = '') {
  const p = String(file ?? '').replace(/\\/g, '/');
  if (!p) return null;
  const head = String(source ?? '').slice(0, 2048);
  if (readableFormat(p, head)) return null;
  const name = base(p);
  const named = FORMATS.find(([, is]) => is(p, head));
  if (!named) {
    if (CODE.test(name) || HOLDS_SCRIPT.test(name)) return null;
    if (!/\.[^.]+$/.test(name.replace(/^\./, '')) && SHELL_FIRST_LINE.test(head)) return null;
  }
  const ext = /\.([^./]+)$/.exec(name.replace(/^\./, ''))?.[1];
  const what = named ? named[0] : ext ? `.${ext} files` : 'files like this one (no extension, and no shell `#!` first line)';
  return `Thunder does not read ${what} yet, so it says nothing about ${name}. It is not read as another language.`;
}

/**
 * The same for text with no file name (pasted code): only what is plainly a Makefile, Nix, a GitLab CI pipeline, or
 * JSON data. Anything else is left to the language guess, as before.
 */
export function notReadText(source) {
  const s = String(source ?? '');
  const head = s.slice(0, 4096);
  let what = null;
  if (/^[A-Za-z0-9_.%/$()-]+(?:[ \t]+[A-Za-z0-9_.%/$()-]+)*[ \t]*:(?!=)[^\n=]*\n\t\S/m.test(head) && !/^\s*(?:def|class|function|import|package|func|fn)\b/m.test(head)) what = 'Makefiles';
  else if (/\bimport\s+<nixpkgs>|\bpkgs\.mkShell\b|\bstdenv\.mkDerivation\b|^\s*\{[^{}\n]*\}\s*:\s*$/m.test(head) && !/^\s*(?:def|function|import\s+\w)/m.test(head)) what = 'Nix files';
  else if (/^stages:\s*(\[|$)/m.test(head) && /^\s+script:\s*$/m.test(head)) what = 'GitLab CI pipelines';
  else if (/^\s*[{[]/.test(head) && s.length <= 400000) { try { const v = JSON.parse(s); if (v && typeof v === 'object') what = 'JSON data'; } catch { /* not JSON */ } }
  return what ? `Thunder does not read ${what} yet, so it says nothing about this text. It is not read as another language.` : null;
}
