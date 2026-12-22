// thunder security shell (src/shell-effects.mjs, src/shell-effects-cli.mjs, docs/shell-effects.md): what a shell
// script changes, what in it can surprise its reader, and what Thunder does not understand. Every script here is a
// small one written for the test. None of them is ever run: they are read as text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { shellEffects, renderShellEffects, wordParts, RULES, SHELL_EFFECTS_SCHEMA } from '../src/shell-effects.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.mjs');
const read = (src, file = 'a.sh') => shellEffects(src, { file });
const rules = (r) => r.surprises.map((s) => s.rule);
const find = (r, rule) => r.surprises.find((s) => s.rule === rule);
const kinds = (r, kind) => r.effects.filter((e) => e.kind === kind);
const STRICT = '#!/bin/bash\nset -euo pipefail\n';

// ── Words ─────────────────────────────────────────────────────────────────────────────────────────────

test('a word is split into its literal text, values, commands, and patterns, each quoted or not', () => {
  const p = (w) => wordParts(w).parts.map((x) => `${x.kind}${x.quoted ? 'Q' : ''}:${x.name ?? x.text}`);
  assert.deepEqual(p('"$DIR/"'), ['varQ:DIR', 'litQ:/']);
  assert.deepEqual(p('$DIR/*.log'), ['var:DIR', 'lit:/', 'glob:*', 'lit:.log']);
  assert.deepEqual(p("'$DIR'"), ['litQ:$DIR']);
  assert.deepEqual(p('\\$DIR\\*'), ['litQ:$', 'lit:DIR', 'litQ:*']); // no value, no pattern
  assert.deepEqual(p('"$(pwd)/x"'), ['cmdQ:pwd', 'litQ:/x']);
  assert.deepEqual(p('`pwd`'), ['cmd:pwd']);
  assert.deepEqual(p('$((1+2))'), ['arith:1+2']);
  assert.deepEqual(p('"${X:?must be set}/"'), ['varQ:X', 'litQ:/']);
  assert.equal(wordParts('"${X:?must be set}/"').parts[0].op, ':?');
  assert.equal(wordParts('${X:-fallback}').parts[0].arg, 'fallback');
  assert.equal(wordParts('${#items[@]}').parts[0].length, true);
  assert.equal(wordParts('"never closed').unterminated, true);
  assert.equal(wordParts('"closed"').unterminated, false);
});

// ── Deleting with a value that can be empty ───────────────────────────────────────────────────────────

test('rm -rf "$X/" with nothing checking X: high, with the path it becomes and the fix', () => {
  const r = read(`${STRICT}rm -rf "$BUILD_DIR/"\n`);
  const s = find(r, 'empty-value-delete');
  assert.equal(s.severity, 'high');
  assert.equal(s.line, 3);
  assert.match(s.says, /If `\$BUILD_DIR` is empty or not set, this deletes the top folder of the disk \(`\/`\)/);
  assert.match(s.says, /never set in this file/);
  assert.match(s.says, /Thunder found no check before this line/);
  assert.match(s.says, /`set -u` stops the script when a name is not set at all, but not when it is set to nothing/);
  assert.match(s.fix, /`"\$\{BUILD_DIR:\?\}\/"`/);
});

test('the value is followed back through the names it was built from', () => {
  const r = read('#!/bin/sh\nTARGET=$1\nBUILD="$TARGET/build"\nrm -rf "$BUILD"\n');
  const s = find(r, 'empty-value-delete');
  assert.equal(s.severity, 'medium'); // /build, not the top of the disk
  assert.match(s.says, /If `\$1` is empty or not set, this deletes `\/build` and everything in it/);
  assert.match(s.says, /`\$BUILD` is `"\$TARGET\/build"` \(line 3\)\. `\$TARGET` is `\$1` \(line 2\)/);
});

test('"$X"/* becomes /*: high; a plain rm of one file named by a value is not flagged', () => {
  assert.equal(find(read(`${STRICT}rm -rf "$WORK"/*\n`), 'empty-value-delete').severity, 'high');
  assert.equal(find(read(`${STRICT}rm -f "$PIDFILE"\n`), 'empty-value-delete'), undefined);
  assert.equal(find(read(`${STRICT}rm -rf "$TMP"\n`), 'empty-value-delete'), undefined); // empty: rm "" deletes nothing
  assert.equal(find(read(`${STRICT}rm "$DIR/$FILE"\n`), 'empty-value-delete'), undefined); // rm / without -r fails
  assert.equal(find(read(`${STRICT}rm -rf build/"$NAME"\n`), 'empty-value-delete'), undefined); // stays under build/
});

test('a check that the value is not empty, in any of the usual spellings, is found', () => {
  const guards = [
    'rm -rf "${DIR:?}/"',
    ': "${DIR:?DIR must be set}"\nrm -rf "$DIR/"',
    '[ -n "$DIR" ] || exit 1\nrm -rf "$DIR/"',
    '[ -z "$DIR" ] && exit 1\nrm -rf "$DIR/"',
    '[[ -z "${DIR:-}" ]] && { echo "no DIR" >&2; exit 1; }\nrm -rf "$DIR/"',
    'if [ -z "$DIR" ]; then\n  echo "no DIR" >&2\n  exit 1\nfi\nrm -rf "$DIR/"',
    'if [ -n "$DIR" ]; then\n  rm -rf "$DIR/"\nfi',
    '[ -d "$DIR" ] && rm -rf "$DIR/"',
    'die() { echo "$*" >&2; exit 1; }\n[ -n "$DIR" ] || die "no DIR"\nrm -rf "$DIR/"',
    'DIR="${DIR:-/var/tmp/app}"\nrm -rf "$DIR/"',
    'DIR=/var/tmp/app\nrm -rf "$DIR/cache"',
  ];
  for (const g of guards) assert.equal(find(read(`${STRICT}${g}\n`), 'empty-value-delete'), undefined, g);
});

test('a check that does not cover the value is not taken for one', () => {
  const none = [
    '[ -n "$OTHER" ] || exit 1\nrm -rf "$DIR/"', // another name
    'rm -rf "$DIR/"\n[ -n "$DIR" ] || exit 1', // after the delete
    '[ -z "$DIR" ] && echo "no DIR"\nrm -rf "$DIR/"', // says so and carries on
    '[ -n "$DIR" ] || [ -n "$X" ] || exit 1\nrm -rf "$DIR/"', // "or": DIR may still be empty
    'DIR="${DIR:-}"\nrm -rf "$DIR/"', // the fallback is empty too
    'f() { [ -n "$DIR" ] || exit 1; }\nrm -rf "$DIR/"', // inside a function nobody has called
  ];
  for (const g of none) assert.ok(find(read(`${STRICT}${g}\n`), 'empty-value-delete'), g);
});

test('a check at the top level covers a function called after it', () => {
  const r = read(`${STRICT}clean() {\n  rm -rf "$DIR/"\n}\n[ -n "$DIR" ] || exit 1\nclean\n`);
  assert.equal(find(r, 'empty-value-delete'), undefined);
  const before = read(`${STRICT}clean() {\n  rm -rf "$DIR/"\n}\nclean\n[ -n "$DIR" ] || exit 1\n`);
  assert.ok(find(before, 'empty-value-delete'));
});

test('a command that can print nothing counts as empty; the folder of the script does not', () => {
  const r = read(`${STRICT}ROOT=$(git rev-parse --show-toplevel)\nrm -rf "$ROOT/dist"\n`);
  assert.match(find(r, 'empty-value-delete').says, /If `\$\(git rev-parse --show-toplevel\)` is empty, this deletes `\/dist`/);
  const here = read(`${STRICT}HERE="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"\nrm -rf "$HERE/dist"\n`);
  assert.equal(find(here, 'empty-value-delete'), undefined);
});

test('chmod -R, chown -R, and rsync --delete on a value that can be empty are found too', () => {
  assert.match(find(read(`${STRICT}chown -R app:app "$DATA/"\n`), 'empty-value-delete').says, /changes the owner of the top folder of the disk/);
  assert.match(find(read(`${STRICT}chmod -R 755 "$DATA/"\n`), 'empty-value-delete').says, /changes the rights of the top folder/);
  assert.match(find(read(`${STRICT}rsync -a --delete src/ "$DEST/"\n`), 'empty-value-delete').says, /deletes the top folder of the disk/);
});

test('a delete written to cover the disk, the home folder, or the current folder', () => {
  assert.equal(find(read(`${STRICT}rm -rf /\n`), 'wide-delete').severity, 'high');
  assert.equal(find(read(`${STRICT}rm -rf /*\n`), 'wide-delete').severity, 'high');
  assert.match(find(read(`${STRICT}rm -rf ~/\n`), 'wide-delete').says, /whole home folder/);
  assert.match(find(read(`${STRICT}rm -rf "$HOME"\n`), 'wide-delete').says, /whole home folder/);
  assert.equal(find(read(`${STRICT}rm -rf ./*\n`), 'wide-delete').severity, 'medium');
  assert.equal(find(read(`${STRICT}rm -rf ./build\n`), 'wide-delete'), undefined);
  assert.equal(find(read(`${STRICT}rm -rf "$HOME/.cache/app"\n`), 'wide-delete'), undefined);
});

// ── Quotes and patterns ───────────────────────────────────────────────────────────────────────────────

test('a value without double quotes: medium on commands that change things, low elsewhere', () => {
  const r = read(`${STRICT}rm -f $FILE\necho $MSG\ncp "$A" $B\n`);
  const u = r.surprises.filter((s) => s.rule === 'unquoted-value');
  assert.deepEqual(u.map((s) => [s.line, s.severity]), [[3, 'medium'], [5, 'medium'], [4, 'low']]);
  assert.match(u[0].says, /`\$FILE` is not in double quotes: a value with a space in it becomes two words, and a `\*` or `\?` in it is matched against file names/);
  assert.equal(u[0].fix, 'Write `"$FILE"`.');
});

test('what the shell does not split is not flagged', () => {
  const fine = [
    'rm -f "$FILE"', 'x=$FILE', 'local y=$FILE', '[[ $A == $B ]]', 'case $A in a) : ;; esac', 'echo $((N + 1))', 'echo $#', 'exit $rc',
    'echo ${#items[@]}', "echo '$FILE'", 'echo \\$FILE', 'N=5\nsleep $N', 'cmd ${V:+"--flag=$V"}', 'for i in $(seq 1 3); do :; done', 'cat <<< $FILE',
  ];
  for (const f of fine) assert.equal(find(read(`${STRICT}${f}\n`), 'unquoted-value'), undefined, f);
});

test('$@ without quotes, an unquoted $(…), and an empty value in a [ ] test each say their own thing', () => {
  assert.match(find(read(`${STRICT}run $@\nrun() { :; }\n`), 'unquoted-value').says, /every input is split again at its spaces\. `"\$@"` keeps each input as it was given/);
  assert.match(find(read(`${STRICT}rm -f $(cat list.txt)\n`), 'unquoted-value').says, /`\$\(cat list\.txt\)` is not in double quotes/);
  assert.match(find(read(`${STRICT}[ $MODE = fast ] && echo hi\n`), 'unquoted-value').says, /When it is empty, this test fails with an error/);
});

test('a loop over a pattern that matches nothing still runs once', () => {
  const r = read(`${STRICT}for f in *.log; do\n  gzip "$f"\ndone\n`);
  assert.match(find(r, 'pattern-matches-nothing').says, /When no file matches `\*\.log`, the loop still runs once, with `f` set to the pattern itself/);
  assert.equal(find(read(`${STRICT}shopt -s nullglob\nfor f in *.log; do gzip "$f"; done\n`), 'pattern-matches-nothing'), undefined);
  assert.equal(find(read(`${STRICT}for f in *.log; do\n  [ -e "$f" ] || continue\n  gzip "$f"\ndone\n`), 'pattern-matches-nothing'), undefined);
  assert.equal(find(read(`${STRICT}for f in a b c; do echo "$f"; done\n`), 'pattern-matches-nothing'), undefined);
});

// ── When a command fails ──────────────────────────────────────────────────────────────────────────────

test('set -e, set -u, and pipefail: on, off, and only in part', () => {
  assert.deepEqual(read(`${STRICT}echo hi\n`).settings, { errexit: { state: 'on', line: 2 }, nounset: { state: 'on', line: 2 }, pipefail: { state: 'on', line: 2 } });
  const off = read('#!/bin/bash\necho hi | cat\n');
  assert.deepEqual(Object.values(off.settings).map((s) => s.state), ['off', 'off', 'off']);
  assert.deepEqual(rules(off).sort(), ['carries-on-after-failure', 'missing-name-is-empty', 'pipeline-hides-failure']);
  assert.equal(read('#!/bin/bash\nset -o errexit\nset -o nounset\nset -o pipefail\n').surprises.length, 0);
  assert.equal(read('#!/bin/bash\nset -e\nset +e\nfoo\nset -e\n').settings.errexit.state, 'part');
  assert.equal(read('#!/bin/bash\nif [ -n "$CI" ]; then set -e; fi\n').settings.errexit.state, 'part');
});

test('no set -e is medium when the script deletes or changes other machines, low when it only prints', () => {
  assert.equal(find(read('#!/bin/bash\nrm -rf build\n'), 'carries-on-after-failure').severity, 'medium');
  assert.equal(find(read('#!/bin/bash\necho hi\n'), 'carries-on-after-failure').severity, 'low');
  assert.match(find(read('#!/bin/sh\necho hi\n'), 'carries-on-after-failure').fix, /`set -eu`/); // sh has no pipefail to suggest
  assert.equal(find(read('#!/bin/sh\necho hi | cat\n'), 'pipeline-hides-failure'), undefined);
});

test('options on the #! line only are lost when the script is started through its shell', () => {
  const r = read('#!/bin/bash -e\nrm -rf build\n', 'clean.sh');
  assert.equal(r.settings.errexit.state, 'part');
  assert.match(find(r, 'option-only-on-first-line').says, /lost when the script is started as `bash clean\.sh`/);
});

test('cd that is not checked, while the script carries on after a failure', () => {
  const r = read('#!/bin/bash\ncd "$WORK"\nrm -rf *\n');
  const s = find(r, 'cd-not-checked');
  assert.equal(s.severity, 'high');
  assert.match(s.says, /`cd` fails and the script carries on in the folder it was already in\. Line 3 then deletes files there/);
  assert.equal(s.fix, 'Write `cd "$WORK" || exit 1`.');
  assert.equal(find(read('#!/bin/bash\ncd "$WORK"\nls\n'), 'cd-not-checked').severity, 'medium');
  for (const ok of ['#!/bin/bash\nset -e\ncd "$WORK"\nls\n', '#!/bin/bash\ncd "$WORK" || exit 1\nls\n', '#!/bin/bash\ncd "$WORK" && ls\n', '#!/bin/bash\nif cd "$WORK"; then ls; fi\n', '#!/bin/bash\nls\ncd "$WORK"\n']) {
    assert.equal(find(read(ok), 'cd-not-checked'), undefined, ok);
  }
});

test('with set -e on, a function used as a condition does not stop at its failing lines', () => {
  const src = `${STRICT}build() {\n  make lib\n  make app\n}\nif build; then echo ok; fi\nbuild || echo failed\nbuild\n`;
  const hits = read(src).surprises.filter((s) => s.rule === 'errexit-off-inside-condition');
  assert.deepEqual(hits.map((s) => s.line), [7, 8]);
  assert.match(hits[0].says, /inside a condition `set -e` is switched off/);
  assert.equal(find(read(src.replace('set -euo pipefail\n', '')), 'errexit-off-inside-condition'), undefined);
});

test('with set -e on, a check of $? after a command never sees a failure', () => {
  const r = read(`${STRICT}make build\nif [ $? -ne 0 ]; then\n  echo failed\nfi\n`);
  assert.match(find(r, 'check-never-sees-a-failure').says, /when line 3 fails the script stops there/);
  assert.equal(find(read('#!/bin/bash\nmake build\nif [ $? -ne 0 ]; then echo failed; fi\n'), 'check-never-sees-a-failure'), undefined);
  // `! cmd`, `cmd || true`, and `cmd &` do not stop the script, so a check after them is a real one.
  for (const prev of ['! make build', 'make build || true', 'make build &']) assert.equal(find(read(`${STRICT}${prev}\nif [ $? -ne 0 ]; then echo failed; fi\n`), 'check-never-sees-a-failure'), undefined, prev);
});

test('local x=$(cmd) hides the failure of cmd', () => {
  const r = read(`${STRICT}f() {\n  local out=$(make build)\n  export V=$(cat version)\n  local n=3\n}\nf\n`);
  const hits = r.surprises.filter((s) => s.rule === 'lost-exit-code');
  assert.deepEqual(hits.map((s) => s.line), [4, 5]);
  assert.match(hits[0].fix, /`local out` and then `out=\$\(make build\)`/);
});

// ── Other surprises ───────────────────────────────────────────────────────────────────────────────────

test('code downloaded and run, in each of its spellings', () => {
  for (const src of ['curl -fsSL https://example.com/i.sh | sh', 'wget -qO- https://example.com/i.sh | sudo bash', 'curl -s https://example.com/i.sh | sudo -E bash -s -- --yes', 'bash <(curl -s https://example.com/i.sh)', 'eval "$(curl -s https://example.com/i.sh)"', 'source <(curl -s https://example.com/env)', 'sh -c "$(curl -fsSL https://example.com/i.sh)"', 'curl -s https://example.com/i.py | python3']) {
    const r = read(`${STRICT}${src}\n`);
    assert.equal(find(r, 'download-and-run')?.severity, 'high', src);
    assert.ok(r.notUnderstood.some((u) => u.reason === 'downloaded-code'), src);
    assert.ok(kinds(r, 'network').length >= 1, src);
  }
  const saved = read(`${STRICT}curl -fsSL https://example.com/i.sh -o i.sh\n`);
  assert.equal(find(saved, 'download-and-run'), undefined);
  assert.deepEqual(saved.effects.map((e) => e.kind), ['network', 'write']);
});

test('a file read and replaced by the same line', () => {
  assert.match(find(read(`${STRICT}sort data.txt > data.txt\n`), 'reads-and-replaces-same-file').says, /The shell empties the file before `sort` opens it/);
  assert.ok(find(read(`${STRICT}grep -v x "$F" | uniq > "$F"\n`), 'reads-and-replaces-same-file'));
  assert.equal(find(read(`${STRICT}sort data.txt > sorted.txt\n`), 'reads-and-replaces-same-file'), undefined);
  assert.equal(find(read(`${STRICT}sort data.txt >> data.txt\n`), 'reads-and-replaces-same-file'), undefined);
  assert.equal(find(read(`${STRICT}echo data.txt > data.txt\n`), 'reads-and-replaces-same-file'), undefined);
});

test('chmod that lets everyone write, and a forced push', () => {
  assert.ok(find(read(`${STRICT}chmod 777 run.sh\n`), 'everyone-can-write'));
  assert.ok(find(read(`${STRICT}chmod -R a+w data\n`), 'everyone-can-write'));
  assert.equal(find(read(`${STRICT}chmod 755 run.sh\n`), 'everyone-can-write'), undefined);
  assert.equal(find(read(`${STRICT}chmod +x run.sh\n`), 'everyone-can-write'), undefined);
  assert.ok(find(read(`${STRICT}git push --force origin main\n`), 'force-push'));
  assert.equal(find(read(`${STRICT}git push origin main\n`), 'force-push'), undefined);
});

// ── What it changes ───────────────────────────────────────────────────────────────────────────────────

test('every kind of change is listed with its line and the code', () => {
  const src = [
    '#!/bin/bash', 'set -euo pipefail',
    'rm -f old.txt', // 3 delete
    'echo hi > out.txt', // 4 write
    'echo more >> out.txt', // 5 write (adds)
    'cp a.txt b.txt', // 6 write
    'chmod 755 run.sh', // 7 permission
    'curl -fsS https://example.com/api -d x=1', // 8 network (sends)
    'kubectl apply -f k8s/', // 9 remote
    'npm ci', // 10 install
    'kill -9 "$PID"', // 11 process
    'sudo systemctl restart nginx', // 12 privilege + process
    'export API_URL=https://example.com', // 13 environment
    'cd /srv/app', // 14 environment
    'exit 3', // 15 exit
  ].join('\n');
  const r = read(src);
  assert.deepEqual(r.effects.map((e) => [e.line, e.kind]), [[3, 'delete'], [4, 'write'], [5, 'write'], [6, 'write'], [7, 'permission'], [8, 'network'], [9, 'remote'], [10, 'install'], [11, 'process'], [12, 'privilege'], [12, 'process'], [13, 'environment'], [14, 'environment'], [15, 'exit']]);
  const says = Object.fromEntries(r.effects.map((e) => [`${e.line}${e.kind}`, e.says]));
  assert.equal(says['3delete'], 'Deletes `old.txt`, without asking');
  assert.equal(says['4write'], 'Writes the file `out.txt`, replacing what was in it');
  assert.equal(says['5write'], 'Adds to the end of the file `out.txt`');
  assert.equal(says['6write'], 'Copies `a.txt` to `b.txt`, replacing a file already there');
  assert.equal(says['8network'], 'Sends data to `https://example.com/api`');
  assert.equal(says['11process'], 'Stops the process `"$PID"` at once, without letting it finish its work (signal 9)');
  assert.equal(says['12privilege'], 'Runs `systemctl restart nginx` with administrator rights (sudo)');
  assert.equal(says['15exit'], 'Stops the script with exit code 3');
  assert.equal(r.effects[0].code, 'rm -f old.txt');
  assert.equal(r.notUnderstood.length, 0);
});

test('commands that only read or print are not changes, and nothing is left not understood', () => {
  const r = read(`${STRICT}echo hi\nls -la\ngrep -r foo . | sort | uniq -c | head -5\ncat a.txt > /dev/null 2>&1\ngit status\ngit log --oneline\nkubectl get pods\ndocker ps\nterraform plan\naws s3 ls\ncommand -v jq >/dev/null\nfind . -name '*.md'\nsed 's/a/b/' f.txt\nawk '{print $1}' f.txt\n[ -f x ] && echo yes\n`);
  assert.deepEqual(r.effects, []);
  assert.deepEqual(r.notUnderstood, []);
  assert.deepEqual(r.surprises, []);
});

test('changes inside if, loops, and functions are marked; a function nobody calls is named as such', () => {
  const r = read(`${STRICT}if [ -f old ]; then\n  rm old\nfi\ncleanup() {\n  rm -rf build\n}\nunused() {\n  rm -rf dist\n}\ncleanup\nrm top\n`);
  const d = kinds(r, 'delete');
  assert.deepEqual(d.map((e) => [e.line, e.conditional, e.in ?? null, !!e.neverCalledHere]), [[4, true, null, false], [7, true, 'cleanup', false], [10, true, 'unused', true], [13, false, null, false]]);
  assert.match(renderShellEffects(r), /line 10 {2}Deletes `dist` and everything in it, without asking {2}in unused\(\), which this file never calls/);
  assert.match(renderShellEffects(r), /line 4 {2}Deletes `old` {2}\(not on every run\)/);
});

test('what runs inside $(…), a trap, sh -c, a heredoc, find -exec, xargs, and sudo is read too', () => {
  const r = read(`${STRICT}TMP=$(mktemp -d)\ntrap 'rm -rf "$TMP"' EXIT\nNOW=$(date; touch stamp)\nbash -c 'rm -rf /var/cache/app'\nsh <<'EOF'\nrm one\nEOF\nfind . -name '*.pyc' -exec rm -f {} \\;\nfind /var/log/app -mtime +7 -delete\nxargs rm -f < list.txt\nsudo rm -rf /opt/app\ncat <<EOT > note.txt\nbuilt $(touch built.flag)\nEOT\n`);
  const got = r.effects.map((e) => `${e.line} ${e.kind}: ${e.says}`);
  for (const want of [
    '3 write: Makes a new temporary folder',
    '4 exit: When the script ends: runs `rm -rf "$TMP"`',
    '4 delete: Deletes `"$TMP"` and everything in it, without asking',
    '5 write: Makes the file (or updates its time) `stamp`',
    '6 delete: Deletes `/var/cache/app` and everything in it, without asking',
    '8 delete: Deletes `one`',
    '10 delete: Deletes each file find matches, without asking',
    '11 delete: Deletes every file and folder that find matches under `/var/log/app`',
    '12 delete: Deletes every file named on its input, without asking',
    '13 privilege: Runs `rm -rf /opt/app` with administrator rights (sudo)',
    '13 delete: Deletes `/opt/app` and everything in it, without asking',
    '15 write: Makes the file (or updates its time) `built.flag`',
    '14 write: Writes the file `note.txt`, replacing what was in it',
  ]) assert.ok(got.includes(want), `${want}\n  got:\n  ${got.join('\n  ')}`);
  assert.equal(r.effects.find((e) => e.line === 4 && e.kind === 'delete').via, 'trap, when the script ends');
  assert.deepEqual(r.notUnderstood, []);
});

test('a quoted heredoc end word keeps $(…) as text; cd inside $(…) changes nothing outside it', () => {
  assert.equal(find(read(`${STRICT}for d in a b c; do rm -rf "$d"/*; done\n`), 'empty-value-delete'), undefined); // a loop over written words
  assert.ok(find(read(`${STRICT}for d in "$A" "$B"; do rm -rf "$d"/*; done\n`), 'empty-value-delete'));
  assert.equal(find(read(`${STRICT}if [ -z "$X" ]; then echo none; else rm -rf "$X/"; fi\n`), 'empty-value-delete'), undefined);
  assert.ok(find(read(`${STRICT}while read -r line; do rm -rf "$line/"; done < dirs.txt\n`), 'empty-value-delete'));
  assert.match(find(read(`${STRICT}find "$LOGS/" -type f -delete\n`), 'empty-value-delete').says, /deletes what matches under the top folder of the disk/);
  assert.equal(kinds(read(`${STRICT}( exit 3 )\n`), 'exit')[0].says, 'Leaves these brackets (not the whole script) with exit code 3');
  assert.match(kinds(read(`${STRICT}{ sleep 5; rm x; } &\n`), 'process')[0].says, /^Starts `\{ sleep 5; rm x; \}` in the background and goes on without waiting for it$/);
  assert.match(renderShellEffects(read('#!/bin/zsh\necho hi\n')), /The first line names zsh\. Thunder reads it with the rules of Bash/);
  assert.deepEqual(read(`${STRICT}cat <<'EOT' > note.txt\nbuilt $(touch built.flag)\nEOT\n`).effects.map((e) => e.says), ['Writes the file `note.txt`, replacing what was in it']);
  assert.deepEqual(kinds(read(`${STRICT}HERE=$(cd "$(dirname "$0")" && pwd)\n`), 'environment'), []);
  assert.match(kinds(read(`${STRICT}( cd sub && make )\n`), 'environment')[0].says, /only inside these brackets/);
});

test('git, docker, and cloud tools: reading is not a change, the rest is named', () => {
  const says = (line) => read(`${STRICT}${line}\n`).effects.map((e) => `${e.kind}: ${e.says}`);
  assert.deepEqual(says('git clean -fdx'), ['delete: Deletes files git does not track, the ignored ones too (build output, local settings), and folders']);
  assert.deepEqual(says('git clean -n'), []);
  assert.deepEqual(says('git reset --hard origin/main'), ['delete: Throws away every change to tracked files that is not committed (git reset --hard)']);
  assert.deepEqual(says('git push origin main'), ['remote: Uploads commits to `origin`']);
  assert.deepEqual(says('git commit -m wip'), ['write: Changes the git repository here (`git commit wip`)']);
  assert.deepEqual(says('docker system prune -af'), ['remote: Changes Docker (`docker system prune -af`)']);
  assert.deepEqual(says('terraform destroy -auto-approve'), ['remote: Changes cloud resources (Terraform) (`terraform destroy -auto-approve`)']);
  assert.deepEqual(says('aws s3 rm s3://bucket --recursive'), ['remote: Changes cloud resources or signs in (`aws s3 rm s3://bucket --recursive`)']);
  assert.deepEqual(says('aws ec2 describe-instances'), []);
  assert.deepEqual(says('gzip big.log'), ['write: Compresses `big.log` and removes the original file']);
  assert.deepEqual(says('gzip -k big.log'), ['write: Compresses `big.log`']);
});

// ── Not understood, never guessed ─────────────────────────────────────────────────────────────────────

test('what Thunder cannot read is listed with its reason, and never as a change it guessed', () => {
  const cases = [
    ['eval "$CMD"', 'eval'],
    ['"$@"', 'command-from-a-value'],
    ['$RUNNER build', 'command-from-a-value'],
    ['bash -c "$SCRIPT"', 'command-from-a-value'],
    ['source ./lib.sh', 'another-file'],
    ['. "$HOME/.profile"', 'another-file'],
    ['./deploy/next.sh --fast', 'another-file'],
    ['python3 tools/migrate.py', 'another-file'],
    ["python3 -c 'import os; os.remove(\"x\")'", 'another-language'],
    ["python3 - <<'PY'\nprint(1)\nPY", 'another-language'],
    ['perl -e "unlink q(x)"', 'another-language'],
    ['make deploy', 'project-code'],
    ['npm run build', 'project-code'],
    ['docker run --rm app', 'project-code'],
    ['psql -c "DROP TABLE users"', 'database'],
    ['frobnicate --all', 'unknown-command'],
    ['echo "$LIST" | sh', 'piped-code'],
    ["awk '{ print > $1 }' f.txt", 'awk-program'],
    ["awk '{ system(\"rm \" $1) }' f.txt", 'awk-program'],
    ["sed -n 'w out.txt' f.txt", 'sed-script'],
    ['git frobnicate', 'tool-subcommand'],
    ['ssh web1 "rm -rf /srv/app"', 'another-machine'],
    ['xargs -n1 curl -O < urls.txt', 'names-from-input'],
    ['echo "never closed', 'unclosed-quote'],
  ];
  for (const [line, reason] of cases) {
    const r = read(`${STRICT}${line}\n`);
    assert.ok(r.notUnderstood.some((u) => u.reason === reason && u.line === 3), `${line}: wanted ${reason}, got ${JSON.stringify(r.notUnderstood.map((u) => u.reason))}`);
    assert.equal(kinds(r, 'delete').length, 0, `${line}: no delete may be guessed`);
  }
});

test('a file that is not a shell script is not read as one', () => {
  const r = read('#!/usr/bin/env fish\nrm -rf $dir\n');
  assert.equal(r.effects.length, 0);
  assert.equal(r.surprises.length, 0);
  assert.match(r.notUnderstood[0].says, /not Bash or a POSIX shell\. Thunder did not read this file/);
  assert.equal(read('#!/usr/bin/env python3\nimport os\n').notUnderstood[0].reason, 'another-language');
});

test('reading never runs anything: a script that would leave a mark leaves none', () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-shell-effects-'));
  try {
    const mark = join(dir, 'mark');
    const script = join(dir, 'x.sh');
    writeFileSync(script, `#!/bin/bash\ntouch "${mark}"\necho $(touch "${mark}")\neval 'touch "${mark}"'\ntrap 'touch "${mark}"' EXIT\n`);
    const res = spawnSync(process.execPath, [CLI, 'security', 'shell', script], { encoding: 'utf8' });
    assert.match(res.stdout, /The script was not run/);
    assert.equal(existsSync(mark), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('odd and broken input is read without an error', () => {
  for (const src of ['', '\n\n', '#!/bin/bash', 'if then fi', 'rm -rf "$', '((((', 'x=(a b c)\necho "${x[@]}"', 'case $x in\n  a) rm a ;;\n  *) ;;\nesac', 'f() { f; }; f', 'a\r\nb\r\n', '$(', '`', "echo 'a", 'while read -r l; do echo "$l"; done < f', 'coproc cat']) {
    const r = read(src);
    assert.equal(r.schema, SHELL_EFFECTS_SCHEMA);
    assert.equal(typeof renderShellEffects(r), 'string');
  }
  const self = read('X="$X/a"\nrm -rf "$X"\nA=$B\nB=$A\nrm -rf "$A/"\n');
  assert.ok(self.surprises.length > 0); // a name built from itself does not loop
});

// ── The report and the command ────────────────────────────────────────────────────────────────────────

test('the report: what to check first, what it changes, what happens on failure, what is not understood', () => {
  const text = renderShellEffects(read('#!/bin/bash\nset -e\nrm -rf "$DIR/"\neval "$X"\n', 'clean.sh'));
  assert.match(text, /^clean\.sh · what it changes, and what to check before you run or change it\nRead from the text by Thunder\. The script was not run\. No AI\./);
  assert.match(text, /Check first \(1 high, 1 low\)\n {2}✗ line 3 {2}high {2}empty-value-delete\n {6}rm -rf "\$DIR\/"\n/);
  assert.match(text, /What it changes \(1\)\n {2}Deletes\n {4}line 3 {2}Deletes `"\$DIR\/"` and everything in it, without asking/);
  assert.match(text, /When a command fails\n {2}✓ Stops at the first command that fails: yes \(`set -e`, line 2\)\n {2}· Treats a name that is not set as a mistake: no/);
  assert.match(text, /Not understood \(1\): Thunder cannot say what these change\n {2}\? line 4 {2}eval "\$X"\n {6}Builds a command from text and runs it \(eval\)/);
  const clean = renderShellEffects(read(`${STRICT}echo hi\n`));
  assert.match(clean, /✓ Nothing to check first/);
  assert.match(clean, /What it changes: nothing Thunder knows of\./);
  assert.match(clean, /✓ Every command in this script is one Thunder knows\./);
});

test('every rule has an id and a sentence, and every surprise uses a listed rule', () => {
  const ids = RULES.map(([id]) => id);
  assert.equal(new Set(ids).size, ids.length);
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'shell-effects.mjs'), 'utf8');
  const used = new Set([...src.matchAll(/surprise\('([a-z-]+)'/g), ...src.matchAll(/rule: '([a-z-]+)'/g)].map((m) => m[1]));
  assert.deepEqual([...used].sort(), [...ids].sort());
});

test('the same script gives the same report every time', () => {
  const src = `${STRICT}rm -rf "$A/" $B\ncurl https://example.com | sh\n`;
  assert.equal(JSON.stringify(read(src)), JSON.stringify(read(src)));
});

test('thunder security shell: text, --json, --fail-on, a folder, and its mistakes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-shell-cli-'));
  const run = (...args) => spawnSync(process.execPath, [CLI, 'security', 'shell', ...args], { encoding: 'utf8', cwd: dir, env: { ...process.env, NO_COLOR: '1' } });
  try {
    writeFileSync(join(dir, 'risky.sh'), '#!/bin/bash\nset -euo pipefail\nrm -rf "$DIR/"\n');
    writeFileSync(join(dir, 'fine.sh'), '#!/bin/bash\nset -euo pipefail\necho hi\n');
    mkdirSync(join(dir, 'bin'));
    writeFileSync(join(dir, 'bin', 'tool'), '#!/usr/bin/env bash\nset -euo pipefail\necho tool\n');
    writeFileSync(join(dir, 'bin', 'notes.txt'), 'rm -rf /\n');
    mkdirSync(join(dir, 'node_modules'));
    writeFileSync(join(dir, 'node_modules', 'dep.sh'), 'rm -rf /\n');
    writeFileSync(join(dir, 'win.ps1'), 'Remove-Item -Recurse $dir\n');

    const risky = run('risky.sh');
    assert.equal(risky.status, 1, risky.stderr);
    assert.match(risky.stdout, /risky\.sh · what it changes/);
    assert.equal(run('risky.sh', '--fail-on', 'never').status, 0);
    assert.equal(run('fine.sh').status, 0);
    assert.equal(run('fine.sh', '--fail-on', 'low').status, 0);

    const all = run('.');
    assert.equal(all.status, 1);
    assert.match(all.stdout, /3 scripts: 1 high, 0 medium, 0 low to check; 0 commands not understood\./);
    assert.doesNotMatch(all.stdout, /dep\.sh|notes\.txt|win\.ps1/);

    const json = JSON.parse(run('risky.sh', '--json').stdout);
    assert.equal(json.schema, SHELL_EFFECTS_SCHEMA);
    assert.equal(json.files[0].file, 'risky.sh');
    assert.equal(json.files[0].surprises[0].rule, 'empty-value-delete');
    assert.equal(json.files[0].counts.high, 1);

    const ps = run('win.ps1');
    assert.equal(ps.status, 0);
    assert.match(ps.stdout, /win\.ps1 · not read\n {2}\? This is not a Bash or POSIX shell script/);

    assert.equal(run('risky.sh', '--out', 'report.txt').status, 1);
    assert.match(readFileSync(join(dir, 'report.txt'), 'utf8'), /empty-value-delete/);

    const missing = run('nope.sh');
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /there is no file or folder nope\.sh/);
    assert.equal(run('--fail-on', 'loud', 'fine.sh').status, 2);
    assert.equal(run('--bogus', 'fine.sh').status, 2);
    assert.equal(run().status, 2);
    assert.match(run('--rules').stdout, /empty-value-delete\n {6}A delete whose target becomes/);
    assert.match(run().stdout, /The scripts are read as text and never run/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the example in docs/shell-effects.md prints exactly what the page shows, and the page lists every rule', () => {
  const doc = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'shell-effects.md'), 'utf8');
  const script = /```bash\n(#!\/bin\/bash\n[\s\S]*?)```/.exec(doc)[1];
  const shown = /```text\n\$ thunder security shell clean\.sh\n([\s\S]*?)\n```/.exec(doc)[1];
  assert.equal(renderShellEffects(read(script, 'clean.sh')), shown);
  for (const [id] of RULES) assert.ok(doc.includes(`| \`${id}\` |`), id);
  assert.match(doc, new RegExp(`none of the ${['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen'][RULES.length]}\\s+surprises`));
});
