// Package the shared workflow for a local OpenThunder integration without publishing to npm.
// Usage: node scripts/pack-workshop-preview.mjs /path/to/OpenThunder/packages/intent/vendor
import { cpSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const compiler = fileURLToPath(new URL('../compiler/', import.meta.url));
const destination = process.argv[2];
if (!destination) throw new Error('Give the destination vendor directory. Nothing is published.');
execFileSync(process.execPath, ['scripts/build-native-tutorial.mjs'], { cwd: compiler, stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/build-cjs.mjs'], { cwd: compiler, stdio: 'inherit' });
const dir = mkdtempSync(join(tmpdir(), 'thunder-workshop-'));
const pkg = JSON.parse(readFileSync(join(compiler, 'package.json'), 'utf8'));
for (const file of pkg.files) if (existsSync(join(compiler, file))) cpSync(join(compiler, file), join(dir, file), { recursive: true });
pkg.version = '2.1.5-workshop.9';
pkg.scripts = {};
writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
execFileSync('pnpm', ['pack', '--pack-destination', resolve(destination)], { cwd: dir, stdio: 'pipe' });
console.log(join(resolve(destination), `skillstech-thunderlang-${pkg.version}.tgz`));
