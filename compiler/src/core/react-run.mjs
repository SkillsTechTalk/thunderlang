// Writing a compiled React app to disk (thunder build --target react).
//
// generated/react/ is a small Vite app: index.html, main.tsx (mounts ThunderApp), <module>.tsx for the program,
// thunder_runtime.mjs and its types, thunder.css, package.json, and tsconfig.json. Run it with: npm install && npm run dev
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { lastOf, exportedNames } from './typescript-run.mjs';
import { toReact, hasScreens } from './target-react.mjs';
import { pythonOnlyUses, npmRefusals, dotnetRefusals, storeRefusals, httpRefusals } from './target-typescript.mjs';
import { REACT_RUNTIME, REACT_RUNTIME_DTS } from './runtime-react.mjs';
import { diag } from './diagnostics.mjs';
import { libraryRefusals } from './libraries.mjs';

/** A screen may call a service. It can't answer requests, and it can't keep a secret: anyone can read what a browser is sent. */
function screenHttpRefusals(info) {
  if (info.secrets?.length) return [diag('TC411', 1, `This program reads a secret (the secret "${info.secrets[0]}"), and a screen can't keep one: everything a browser is sent can be read by the person using it.`, 'Use the secret in the program that answers the screen, and have the screen call that.')];
  return httpRefusals({ ...info, usesHttp: false }, 'a React app', diag);
}

/** What stops a file from becoming a React app: a Python module (TC405), or steps outside a screen (TC406). */
export function reactDiagnostics(result, { entry = false } = {}) {
  const out = [...libraryRefusals(result.info, 'react', 'a React app'), ...npmRefusals(result.info, 'a React app', diag), ...dotnetRefusals(result.info, 'a React app', diag), ...storeRefusals(result.info, 'a React app', diag), ...screenHttpRefusals(result.info), ...pythonOnlyUses(result.info).map((u) => diag('TC405', u.line,
    `"${u.module}" is a Python module, and this program is built as a React app, which cannot use it.`,
    'Build for Python (target = "python") to use Python modules. Thunder never swaps in a different library.'))];
  const main = result.program.main ?? [];
  if (main.length && hasScreens(result.info)) {
    out.push(diag('TC406', main[0].line, 'A React app shows its screens; the steps outside a screen have nowhere to run.',
      'Put steps under a button ("When pressed:"), or in a function ("To …:") that a screen uses. thunder run still runs them before it shows the screen.'));
  }
  if (entry && !hasScreens(result.info)) {
    out.push(diag('TC406', 1, 'A React app is built from screens, and this program has no "Screen".',
      'Write one: Screen Home: then what it shows (Show a heading "Hello"). Or build it for another target: --target typescript.'));
  }
  return out;
}

export const REACT_TSCONFIG = `${JSON.stringify({
  compilerOptions: { strict: true, noEmit: true, target: 'es2022', module: 'esnext', moduleResolution: 'bundler', jsx: 'react-jsx', allowImportingTsExtensions: true, skipLibCheck: true, lib: ['es2022', 'dom'] },
  include: ['*.tsx'],
}, null, 2)}\n`;

export const REACT_CSS = `/* thunder.css: calm defaults for a Thunder app. Change them freely. */
body { margin: 0; font-family: system-ui, sans-serif; line-height: 1.5; color: #1f2328; background: #ffffff; }
.thunder-screen { max-width: 40rem; margin: 2rem auto; padding: 0 1rem; display: flex; flex-direction: column; gap: 0.75rem; }
.thunder-screen .thunder-screen { margin: 0.5rem 0; padding: 1rem; border: 1px solid #d0d7de; border-radius: 8px; }
.thunder-screen h1, .thunder-screen p { margin: 0; }
.thunder-row { display: flex; flex-wrap: wrap; gap: 1rem; align-items: baseline; }
.thunder-box { display: flex; flex-direction: column; gap: 0.25rem; font-weight: 600; }
.thunder-box input, .thunder-box select { font: inherit; font-weight: 400; padding: 0.4rem 0.5rem; border: 1px solid #8c959f; border-radius: 6px; }
button { font: inherit; padding: 0.45rem 0.9rem; border-radius: 6px; border: 1px solid #1f6feb; background: #1f6feb; color: #ffffff; cursor: pointer; align-self: flex-start; }
button:disabled { background: #eaeef2; border-color: #d0d7de; color: #6e7781; cursor: not-allowed; }
ul { margin: 0; padding-left: 1.25rem; }
.thunder-waiting { margin: 0; color: #57606a; animation: thunder-waiting 0.01s 0.4s both; }
@keyframes thunder-waiting { from { visibility: hidden; } to { visibility: visible; } }
.thunder-problem, .thunder-failed { margin: 0; padding: 0.5rem 0.75rem; border-left: 4px solid #cf222e; background: #ffebe9; color: #82071e; }
/* Why a press failed stays in sight, however long the page is. */
.thunder-problem { position: sticky; bottom: calc(0.5rem + env(safe-area-inset-bottom)); }
@media (prefers-color-scheme: dark) {
  body { color: #e6edf3; background: #0d1117; }
  .thunder-screen .thunder-screen { border-color: #30363d; }
  .thunder-box input, .thunder-box select { background: #161b22; color: inherit; border-color: #484f58; }
  button:disabled { background: #21262d; border-color: #30363d; color: #7d8590; }
  .thunder-waiting { color: #9198a1; }
  .thunder-problem, .thunder-failed { background: #3c1618; color: #ffa198; }
}
`;

/** The file that starts the app: main.tsx, unless the program's own file is main. */
export function reactStart(results) {
  const taken = new Set(results.map((r) => r.module.toLowerCase()));
  return ['main', 'start_app', 'thunder_start_app'].find((n) => !taken.has(n)) ?? 'thunder_app_start';
}

/** Write the app: every src file with screens to <module>.tsx; the entry file's ThunderApp is the app. */
export function writeReact(results, outDir, { entry }) {
  mkdirSync(outDir, { recursive: true });
  const name = entry.file.split('/').pop().replace(/\.thunder$/, '');
  const src = results.filter((x) => x.kind !== 'test'), used = new Set(src.flatMap((r) => r.uses ?? []));
  for (const r of src.filter((x) => hasScreens(x.info) || used.has(x))) {
    const imports = lastOf((r.uses ?? []).map((s) => ({ module: s.module, names: exportedNames(s) })));
    writeFileSync(join(outDir, `${r.module}.tsx`), toReact(r.program, r.info, { source: r.file, imports }));
  }
  const start = reactStart(results);
  writeFileSync(join(outDir, `${start}.tsx`), [
    '// Generated by the Thunder compiler: starts the app.',
    "import { createRoot } from 'react-dom/client';",
    `import { ThunderApp } from './${entry.module}.tsx';`,
    "import './thunder.css';",
    '',
    "createRoot(document.getElementById('root')!).render(<ThunderApp />);",
    '',
  ].join('\n'));
  writeFileSync(join(outDir, 'index.html'), `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${name}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./${start}.tsx"></script>
  </body>
</html>
`);
  writeFileSync(join(outDir, 'thunder_runtime.mjs'), REACT_RUNTIME);
  writeFileSync(join(outDir, 'thunder_runtime.d.mts'), REACT_RUNTIME_DTS);
  writeFileSync(join(outDir, 'thunder.css'), REACT_CSS);
  writeFileSync(join(outDir, 'tsconfig.json'), REACT_TSCONFIG);
  writeFileSync(join(outDir, 'package.json'), `${JSON.stringify({
    name: name.toLowerCase().replace(/[^a-z0-9-]+/g, '-') || 'thunder-app',
    private: true,
    type: 'module',
    scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview', typecheck: 'tsc -p .' },
    dependencies: { react: '^18.3.1', 'react-dom': '^18.3.1' },
    devDependencies: { '@types/react': '^18.3.3', '@types/react-dom': '^18.3.0', typescript: '^5.5.3', vite: '^5.4.0' },
  }, null, 2)}\n`);
}
