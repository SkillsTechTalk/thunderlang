// Wrong statements the readers made, each with the reading it must give now (found while taking the shell and
// infrastructure inventory, 2026-12-21). A reader says the exact thing, or says it does not understand: it never
// reads a file as a language it is not, drops the word that changes the meaning, or lists nothing for a change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { thunderText } from './faithfulness-helpers.mjs';
import { readCode } from '../src/read.mjs';
import { notReadReason } from '../src/not-read.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.mjs');
const sh = (line) => thunderText('a.sh', `${line}\n`).split('\n').filter((l) => /^\s+- /.test(l)).map((l) => l.replace(/^\s+- /, '').replace(/\s+\(line \d+\)$/, ''));
const one = (line) => { const s = sh(line); assert.equal(s.length, 1, `${line}: ${JSON.stringify(s)}`); return s[0]; };

// ── Shell commands (commands.mjs) ─────────────────────────────────────────────────────────────────────

test('kill: the signal is not the process, and -9 is said', () => {
  assert.equal(one('kill -9 $PID'), 'Stops the process pid at once, without letting it finish (signal 9)'); // was "Stops the process -9"
  assert.equal(one('kill -KILL "$PID"'), 'Stops the process pid at once, without letting it finish (signal KILL)');
  assert.equal(one('kill -s KILL "$PID"'), 'Stops the process pid at once, without letting it finish (signal KILL)');
  assert.equal(one('kill "$PID"'), 'Stops the process pid'); // as before
  assert.equal(one('kill -TERM 1 2'), 'Stops the processes 1 and 2'); // was "Stops the process 1"
  assert.equal(one('kill -15 "$PID"'), 'Stops the process pid');
  assert.equal(one('kill -s HUP "$PID"'), 'Sends the signal HUP to the process pid'); // was: Stops the process "HUP"
  assert.equal(one('kill -USR1 "$PID"'), 'Sends the signal USR1 to the process pid');
  assert.equal(one('kill -0 "$PID"'), 'Checks that the process pid is running (it is not stopped)'); // was "Stops the process -0"
  assert.equal(one('kill -l'), 'Runs kill'); // only named: the reader's form for a command it does not explain
  assert.equal(one('kill -- -"$PGID"'), 'Runs kill'); // a whole group: not said yet, so only named
});

test('pkill and killall: the pattern is the name, not the signal', () => {
  assert.equal(one('killall nginx'), 'Stops the processes named "nginx"'); // as before
  assert.equal(one('pkill -9 nginx'), 'Stops the processes named "nginx" at once, without letting them finish (signal 9)'); // was: named -9
  assert.equal(one('pkill -f "node server"'), 'Stops the processes with "node server" in their command line');
  assert.equal(one('pkill -9 -f "node server"'), 'Stops the processes with "node server" in their command line at once, without letting them finish (signal 9)');
  assert.equal(one('pkill -HUP nginx'), 'Sends the signal HUP to the processes named "nginx"');
  assert.equal(one('pkill -u deploy nginx'), 'Runs pkill'); // an option Thunder does not read: only named
});

test('chmod: a number is said as the rights it gives, never as only "run as a program"', () => {
  assert.equal(one('chmod +x run.sh'), 'Lets "run.sh" run as a program'); // as before
  assert.equal(one('chmod u+x run.sh'), 'Lets "run.sh" run as a program');
  assert.equal(one('chmod 777 "$f"'), 'Sets who may use f to 777: everyone may read, change, and run it'); // was "Lets f run as a program"
  assert.equal(one('chmod 755 run.sh'), 'Sets who may use "run.sh" to 755: the owner may read, change, and run it; everyone else may read and run it');
  assert.equal(one('chmod 644 a b'), 'Sets who may use "a" and "b" to 644: the owner may read and change them; everyone else may read them');
  assert.equal(one('chmod 600 key'), 'Sets who may use "key" to 600: the owner may read and change it; nobody else may use it');
  assert.equal(one('chmod 750 dir'), 'Sets who may use "dir" to 750: the owner may read, change, and run it; the group may read and run it; everyone else may not use it');
  assert.equal(one('chmod -R 755 dir'), 'Sets who may use "dir" and everything in it to 755: the owner may read, change, and run it; everyone else may read and run it');
  assert.equal(one('chmod -R go-w dir'), 'Changes who may use "dir" and everything in it (go-w)');
  assert.equal(one('chmod u+x,g-w f'), 'Changes who may use "f" (u+x,g-w)'); // was "Lets f run as a program"
  assert.equal(one('chmod 4755 f'), 'Changes who may use "f" (4755)'); // a special bit: the number is shown, not explained
});

test('git push: force, delete, and + are said; an unusual form is only named', () => {
  assert.equal(one('git push origin main'), 'Uploads "main" to "origin"'); // as before
  assert.equal(one('git push'), 'Uploads the commits');
  assert.equal(one('git push --tags'), 'Uploads the version tags');
  assert.equal(one('git push -u origin main'), 'Uploads "main" to "origin"');
  assert.equal(one('git push --force origin main'), 'Uploads "main" to "origin", replacing the history there (forced)'); // the force was dropped
  assert.equal(one('git push -f'), 'Uploads the commits, replacing the history there (forced)');
  assert.equal(one('git push origin +main'), 'Uploads "main" to "origin", replacing the history there (forced)'); // was Uploads "+main"
  assert.equal(one('git push --force-with-lease origin main'), 'Uploads "main" to "origin", replacing the history there unless someone else has pushed since (force with lease)');
  assert.equal(one('git push origin --delete old'), 'Deletes the branch "old" on "origin"'); // was: Uploads "old" to "origin"
  assert.equal(one('git push origin :old'), 'Deletes the branch "old" on "origin"'); // was: Uploads ":old"
  assert.equal(one('git push origin main:release'), 'Runs git push'); // only named, with its code kept
  assert.equal(one('git push --mirror'), 'Runs git push');
});

// ── A file Thunder has no reader for ──────────────────────────────────────────────────────────────────

const FILES = {
  Makefile: 'build:\n\trm -rf "$(OUT)/"\n.PHONY: build\n',
  'rules.mk': 'all:\n\techo hi\n',
  'shell.nix': '{ pkgs ? import <nixpkgs> {} }:\npkgs.mkShell { buildInputs = [ pkgs.nodejs ]; }\n',
  '.gitlab-ci.yml': 'stages: [build]\nbuild:\n  stage: build\n  script:\n    - rm -rf "$OUT/"\n',
  'azure-pipelines.yml': 'trigger: [main]\nsteps:\n  - script: echo hi\n',
  Jenkinsfile: 'pipeline { agent any; stages { stage("b") { steps { sh "make" } } } }\n',
  'playbook.yml': '- hosts: web\n  tasks:\n    - name: restart\n      service: { name: nginx, state: restarted }\n',
  'stack.yaml': 'AWSTemplateFormatVersion: "2010-09-09"\nResources: {}\n',
  'conf.yaml': 'a: 1\nb: [1, 2]\n',
  'data.json': '{ "a": 1 }\n',
  'settings.toml': '[tool]\nname = "x"\n',
  'run.bat': '@echo off\ndel /q *.tmp\n',
  'env.fish': 'set -x PATH /usr/local/bin $PATH\n',
  'notes.txt': 'remember the milk\n',
  'job.hcl': 'job "web" { }\n',
  'CMakeLists.txt': 'project(x)\n',
  'main.lua': 'print("hi")\n',
  LICENSE: 'Permission is hereby granted\n',
};

test('a file Thunder has no reader for is "not read", never read as TypeScript', () => {
  for (const [name, text] of Object.entries(FILES)) {
    const why = notReadReason(name, text);
    assert.match(why ?? '', /^Thunder does not read .+ yet/, name);
    const r = readCode(text, { file: name });
    assert.equal(r.notRead, why, name);
    assert.equal(r.language, 'not-read', name);
    assert.deepEqual(r.items, [], name);
    assert.notEqual(r.language, 'typescript', name);
  }
  assert.match(notReadReason('Makefile', FILES.Makefile), /^Thunder does not read Makefiles yet/);
  assert.match(notReadReason('shell.nix', ''), /^Thunder does not read Nix files yet/);
  assert.match(notReadReason('.gitlab-ci.yml', ''), /^Thunder does not read GitLab CI pipelines yet/);
  assert.match(notReadReason('playbook.yml', FILES['playbook.yml']), /^Thunder does not read Ansible playbooks yet/);
  assert.match(notReadReason('main.lua', ''), /^Thunder does not read \.lua files yet/);
});

test('a file Thunder does read is not turned away, and a language named with --from is used', () => {
  for (const name of ['a.ts', 'a.tsx', 'a.js', 'a.mjs', 'a.py', 'a.go', 'a.rs', 'a.java', 'a.cs', 'a.kt', 'a.php', 'a.rb', 'a.sql', 'a.c', 'a.h', 'a.cpp', 'a.swift', 'a.r', 'a.sh', 'a.ps1', 'a.rt', 'Dockerfile', 'main.tf', 'main.bicep', 'docker-compose.yml', '.github/workflows/ci.yml', 'a.vue', 'a.svelte', 'a.html']) {
    assert.equal(notReadReason(name, ''), null, name);
  }
  assert.equal(notReadReason('deploy', '#!/bin/bash\necho hi\n'), null); // no extension, a shell first line
  assert.equal(notReadReason('k.yaml', 'apiVersion: v1\nkind: Pod\n'), null);
  assert.equal(readCode('export function f(a: number) { return a > 1 ? "x" : "y"; }\n', { file: 'notes.txt', language: 'typescript' }).language, 'typescript');
  assert.equal(readCode('function f(a) { return a; }\n', { file: 'a.js' }).notRead, undefined);
});

test('pasted text with no file name: a Makefile, Nix, GitLab CI, or JSON is not guessed to be JavaScript', () => {
  for (const name of ['Makefile', 'shell.nix', '.gitlab-ci.yml', 'data.json']) {
    const r = readCode(FILES[name]);
    assert.equal(r.language, 'not-read', name);
    assert.match(r.notRead, /^Thunder does not read /, name);
  }
  assert.equal(readCode('function f(a) { if (a > 1) return "x"; return "y"; }\n').language, 'javascript'); // as before
  assert.equal(readCode('def f(a):\n    return a\n').language, 'python');
});

test('one GitHub Actions workflow file is read by the workflow reader, by its folder or by what it holds', () => {
  const wf = 'name: CI\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm test\n';
  assert.equal(readCode(wf, { file: '.github/workflows/ci.yml' }).language, 'github-actions');
  const byContent = readCode(wf, { file: 'ci.yml' }); // a caller that passes only the file's name
  assert.equal(byContent.language, 'github-actions');
  assert.ok(byContent.items.length > 0);
});

test('thunder read on one file: not read says so and how to go on; a workflow file is read', () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-not-read-'));
  const run = (...args) => spawnSync(process.execPath, [CLI, 'read', ...args], { encoding: 'utf8', cwd: dir, env: { ...process.env, NO_COLOR: '1' } });
  try {
    for (const [name, text] of Object.entries(FILES)) writeFileSync(join(dir, name), text);
    mkdirSync(join(dir, '.github', 'workflows'), { recursive: true });
    writeFileSync(join(dir, '.github', 'workflows', 'ci.yml'), 'name: CI\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n');
    for (const name of Object.keys(FILES)) {
      for (const extra of [[], ['--json'], ['--list']]) {
        const r = run(name, ...extra);
        assert.equal(r.status, 2, `${name} ${extra}: ${r.stdout}${r.stderr}`);
        assert.match(r.stderr, /^thunder read: Thunder does not read .+ yet/, name);
        assert.doesNotMatch(r.stdout + r.stderr, /typescript|javascript, detected|0 decision/, name);
      }
    }
    const mk = run('Makefile');
    assert.match(mk.stderr, /Thunder does not read Makefiles yet, so it says nothing about Makefile\./);
    assert.match(mk.stderr, /thunder read Makefile --from /);
    for (const path of ['.github/workflows/ci.yml', './.github/workflows/ci.yml', join(dir, '.github', 'workflows', 'ci.yml')]) {
      const wf = run(path);
      assert.equal(wf.status, 0, wf.stderr);
      assert.match(wf.stdout, /ci\.yml \(github-actions\)[\s\S]*The Build job runs when someone pushes\./, path);
      assert.doesNotMatch(wf.stdout, /typescript/);
    }
    const inside = spawnSync(process.execPath, [CLI, 'read', 'ci.yml'], { encoding: 'utf8', cwd: join(dir, '.github', 'workflows'), env: { ...process.env, NO_COLOR: '1' } });
    assert.match(inside.stdout, /ci\.yml \(github-actions\)[\s\S]*The Build job runs when someone pushes\./); // by what it holds
    // A language named by the person is used, whatever the file is called.
    writeFileSync(join(dir, 'rule.txt'), 'export function grade(score: number) { return score >= 50 ? "pass" : "fail"; }\n');
    const named = run('rule.txt', '--from', 'typescript');
    assert.equal(named.status, 0, named.stderr);
    assert.match(named.stdout, /grade/i);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── SQL statements that change data, outside any routine ──────────────────────────────────────────────

const sqlItems = (src) => readCode(src, { file: 'a.sql' }).items;
const sqlSays = (src) => sqlItems(src).map((it) => it.steps.map((s) => s.says).join(' | '));

test('a .sql file of plain DELETE, DROP, TRUNCATE, UPDATE, and INSERT lists each as a change', () => {
  assert.deepEqual(sqlSays('DELETE FROM users;\nDROP TABLE orders;\n'), ['Deletes every row of users: there is no WHERE', 'Removes the table orders and every row in it']);
  assert.deepEqual(sqlItems('DELETE FROM users;\nDROP TABLE orders;\n').map((it) => it.line), [1, 2]);
  assert.deepEqual(sqlSays("DELETE FROM users WHERE status = 'gone';"), ["Deletes the rows of users where `status = 'gone'`"]);
  assert.deepEqual(sqlSays('DROP TABLE IF EXISTS a, b CASCADE;'), ['Removes the tables a and b and every row in them, when they exist, and everything that depends on them (CASCADE)']);
  assert.deepEqual(sqlSays('DROP VIEW active_users;'), ['Removes the view active users']);
  assert.deepEqual(sqlSays('TRUNCATE TABLE audit_log;'), ['Empties audit log: every row is removed']);
  assert.deepEqual(sqlSays('UPDATE accounts SET balance = 0;'), ['Changes every row of accounts, there is no WHERE: `SET balance = 0`']);
  assert.deepEqual(sqlSays('UPDATE accounts SET balance = 0 WHERE id = 7;'), ['Changes the rows of accounts where `id = 7`: `SET balance = 0`']);
  assert.deepEqual(sqlSays("INSERT INTO roles (name) VALUES ('admin');"), ['Adds rows to roles']);
  assert.deepEqual(sqlSays('ALTER TABLE users DROP COLUMN email;'), ['Changes the table users: `DROP COLUMN email`']);
});

test('a WHERE inside a string or a comment is not a WHERE, and a statement Thunder cannot say is shown as code', () => {
  assert.deepEqual(sqlSays("DELETE FROM notes -- WHERE id = 1\n;"), ['Deletes every row of notes: there is no WHERE']);
  assert.deepEqual(sqlSays("UPDATE notes SET body = 'WHERE is it';"), ["Changes every row of notes, there is no WHERE: `SET body = 'WHERE is it'`"]);
  const odd = sqlItems('DELETE FROM a USING b WHERE a.id = b.id;');
  assert.equal(odd.length, 1);
  assert.equal(odd[0].steps[0].kind, 'other'); // shown as its code
  assert.equal(odd[0].steps[0].says, 'DELETE FROM a USING b WHERE a.id = b.id');
});

test('statements inside a function, procedure, or trigger are not listed a second time', () => {
  const fn = "CREATE FUNCTION purge() RETURNS void AS $$\nBEGIN\n  DELETE FROM sessions WHERE expired;\nEND;\n$$ LANGUAGE plpgsql;\n";
  assert.deepEqual(sqlItems(fn).map((it) => it.name), ['purge']);
  const trig = 'CREATE TRIGGER t AFTER DELETE ON users FOR EACH ROW\nBEGIN\n  DELETE FROM sessions WHERE user_id = OLD.id;\n  UPDATE stats SET n = CASE WHEN n > 0 THEN n - 1 ELSE 0 END;\nEND;\nDELETE FROM leftovers;\n';
  assert.deepEqual(sqlItems(trig).filter((it) => /^(delete|update)/i.test(it.name)).map((it) => it.line), [6]);
});

test('what the SQL reader gave before is unchanged: tables, views, and rules read as they did', () => {
  const schema = 'CREATE TABLE users (\n  id int PRIMARY KEY,\n  age int CHECK (age >= 18)\n);\nCREATE VIEW adults AS SELECT id FROM users WHERE age >= 18;\n';
  const names = sqlItems(schema).map((it) => it.name);
  assert.deepEqual(names, ['age_check', 'adults']);
});

test('SQL: a change Thunder cannot say exactly is still listed, as its code, never left out', () => {
  const src = "WITH gone AS (SELECT id FROM users WHERE age < 18) DELETE FROM users WHERE id IN (SELECT id FROM gone);\nWITH d AS (DELETE FROM logs RETURNING id) SELECT count(*) FROM d;\nDELETE users WHERE id = 1;\nINSERT roles VALUES (1);\nWITH a AS (SELECT 1) SELECT * FROM a;\nSELECT 'DELETE FROM users';\n-- DROP TABLE users;\n";
  const items = sqlItems(src);
  assert.equal(items.length, 4, JSON.stringify(items.map((it) => it.name)));
  for (const it of items) {
    assert.equal(it.steps.length, 1);
    assert.equal(it.steps[0].kind, 'other');
    assert.equal(it.steps[0].says, it.steps[0].code);
  }
  assert.match(items[0].steps[0].code, /^WITH gone AS .* DELETE FROM users/);
  assert.match(items[1].steps[0].code, /DELETE FROM logs RETURNING id/);
  assert.equal(items[2].steps[0].code, 'DELETE users WHERE id = 1');
  assert.equal(items[3].steps[0].code, 'INSERT roles VALUES (1)');
});
