// thunder build --target rust --release: one optimized program file that runs on its own. It is run here from a
// folder of its own, with a PATH that has no Thunder, Node, Python, Cargo, or rustc on it, and must print what the
// Thunder engine prints, digit for digit (whole numbers past 64 bits, 28-digit decimals, half-up rounding, money,
// negative division, counting from 1, and text that is not ASCII). The options are refused where they mean nothing,
// and plain thunder build --target rust makes no program file, as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, existsSync, rmSync, statSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { rustToolchain } from '../src/core/rust-run.mjs';

const CLI = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const tc = rustToolchain();
const skip = tc.error || !tc.cargo ? 'Cargo is not installed here' : false;
const thunder = (args, cwd, env = {}) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', ...env } });

const PROGRAM = `To share:
  Receive total and people
  Give round (total / people) to 2 places

say 2 ** 70 + 1
say 1 / 3
say round 2.5 to 0 places
say round -2.5 to 0 places
say -7 / 2 rounded down
say -7 / 2 without the remainder
say -7 mod 2
say $19.99 * 3
say share($100, 3)
Set names to ["Zoë", "Łukasz", "東京"]
say names at 1
say names at 3
say count of names
`;

function project() {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-release-'));
  writeFileSync(join(dir, 'shop.thunder'), PROGRAM);
  return dir;
}

test('--release makes one program file that runs with no Thunder, Node, Python, or Rust on the PATH', { skip }, () => {
  const dir = project();
  try {
    const want = thunder(['run', '--core', '--engine', 'thunder', 'shop.thunder'], dir);
    assert.equal(want.status, 0, want.stderr);
    const b = thunder(['build', '--core', '--target', 'rust', '--release', 'shop.thunder'], dir);
    assert.equal(b.status, 0, b.stderr);
    assert.match(b.stdout, /release program: shop \(optimized; runs on its own/);
    assert.match(b.stdout, /run it: \.\/shop/);
    const exe = join(dir, process.platform === 'win32' ? 'shop.exe' : 'shop');
    assert.ok(existsSync(exe) && statSync(exe).isFile());
    // Somewhere else, with nothing on the PATH: an empty folder of tools, and none of this project's files.
    const away = mkdtempSync(join(tmpdir(), 'thunder-release-away-')), empty = join(away, 'no-tools');
    mkdirSync(empty);
    try {
      const env = { PATH: empty };
      if (process.platform === 'win32') env.SystemRoot = process.env.SystemRoot;
      for (const tool of ['node', 'python3', 'python', 'cargo', 'rustc', 'thunder']) assert.notEqual(spawnSync(tool, ['--version'], { env, cwd: away }).status, 0, `${tool} is on the PATH`);
      const r = spawnSync(exe, [], { cwd: away, env, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout, want.stdout);
      assert.match(r.stdout, /^1180591620717411303425\n0\.3333333333333333333333333333\n3\n-3\n-4\n-3\n1\n\$59\.97\n\$33\.33\nZoë\n東京\n3\n$/);
      assert.deepEqual(readdirSync(away).sort(), ['no-tools'], 'the program wrote nothing next to itself');
    } finally { rmSync(away, { recursive: true, force: true }); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('--out puts the program file where it is asked for; a folder there is refused', { skip }, () => {
  const dir = project();
  try {
    const b = thunder(['build', '--core', '--target', 'rust', '--release', '--out', 'dist/shop-app', 'shop.thunder'], dir);
    assert.equal(b.status, 0, b.stderr);
    assert.match(b.stdout, /release program: dist\/shop-app /);
    const r = spawnSync(join(dir, 'dist', 'shop-app'), [], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^1180591620717411303425\n/);
    const f = thunder(['build', '--core', '--target', 'rust', '--release', '--out=dist', 'shop.thunder'], dir);
    assert.equal(f.status, 2);
    assert.match(f.stderr, /dist is a folder; --out needs a path for the program file, like --out dist\/shop/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a Thunder error in the release program says the Thunder line, as thunder run does', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-release-'));
  try {
    writeFileSync(join(dir, 'oops.thunder'), 'Set xs to [1, 2]\nsay xs at 5\n');
    const want = thunder(['run', '--core', '--engine', 'thunder', 'oops.thunder'], dir);
    const b = thunder(['build', '--core', '--target', 'rust', '--release', 'oops.thunder'], dir);
    assert.equal(b.status, 0, b.stderr);
    const r = spawnSync(join(dir, 'oops'), [], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, want.status);
    assert.equal(r.stderr, want.stderr);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('--release and --out are refused where they mean nothing; plain build makes no program file', () => {
  const dir = project();
  try {
    const cases = [
      [['run', '--core', '--target', 'rust', '--release', 'shop.thunder'], /thunder run: --release makes one program file that runs on its own, from the Rust target: thunder build --target rust --release\./],
      [['build', '--core', '--release', 'shop.thunder'], /thunder build: --release makes one program file .*--target rust --release\./],
      [['build', '--core', '--target', 'go', '--release', 'shop.thunder'], /\(not yet for --target go\)/],
      [['build', '--core', '--target', 'rust', '--out', 'x', 'shop.thunder'], /--out says where thunder build --target rust --release puts the program file/],
      [['build', '--core', '--target', 'rust', '--release', '--out=', 'shop.thunder'], /--out needs the path for the program file/],
    ];
    for (const [args, says] of cases) {
      const r = thunder(args, dir);
      assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
      assert.match(r.stderr, says);
    }
    const plain = thunder(['build', '--core', '--target', 'rust', 'shop.thunder'], dir);
    assert.equal(plain.status, 0, plain.stderr);
    assert.doesNotMatch(plain.stdout, /release program/);
    assert.match(plain.stdout, /run it without Thunder: cd \. && cargo run --offline --manifest-path generated\/rust\/Cargo\.toml/);
    assert.ok(!existsSync(join(dir, 'shop')), 'no program file without --release');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
