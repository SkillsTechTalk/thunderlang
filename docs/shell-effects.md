# See what a shell script changes before you run it

A shell script is a list of commands for the computer: delete this folder, download that file, restart this service.
You are handed one you did not write, and you have to run it or change it. Two questions come first: **what does it
touch**, and **what in it could do something its author did not mean**?

`thunder security shell` answers both. It reads the script as text and tells you:

- **What it changes.** Files it deletes or writes, what it sends or fetches over the network, other machines and
  services it changes, software it installs, programs it starts or stops, administrator rights it asks for, and how
  it ends. Each one has its line.
- **What to check first.** Lines that can do something a reader would not expect, with the reason and a fix.
- **What it does not understand.** Commands Thunder cannot say anything exact about. They are listed with the
  reason. Thunder never guesses what they do.

The script is never run. No AI is used, nothing is sent anywhere, and the same script always gives the same report.
It reads Bash and POSIX shell (`sh`, `dash`, `ksh`, and `zsh` read with Bash's rules).

## An example

Here is a small script, `clean.sh`:

```bash
#!/bin/bash
# Clear the build folder and fetch the newest tools.
BUILD_DIR="$1/build"
cd $1
rm -rf "$BUILD_DIR/"
curl -fsSL https://example.com/tools.sh | sh
eval "$EXTRA_STEPS"
```

`$1` is the first word typed after the script's name. Picture what happens when someone runs `./clean.sh` and
types nothing after it: `$1` is empty, so `"$1/build"` is just `/build`, a folder at the very top of the disk.

```text
$ thunder security shell clean.sh
clean.sh · what it changes, and what to check before you run or change it
Read from the text by Thunder. The script was not run. No AI.

Check first (1 high, 4 medium, 2 low)
  ✗ line 6  high  download-and-run
      curl -fsSL https://example.com/tools.sh | sh
      Downloads code from the network and runs it straight away. Nobody reads it first, and what it does can change on the server from one run to the next.
      → Download it to a file, check it (read it, or compare its checksum with a published one), then run the file.
  ! line 1  medium  carries-on-after-failure
      When a command fails, the script carries on with the next line (`set -e` is not on). Later lines then run on top of a step that did not work.
      → Add `set -euo pipefail` near the top, or end each command that must work with `|| exit 1`.
  ! line 4  medium  cd-not-checked
      cd $1
      When the folder `$1` is missing, `cd` fails and the script carries on in the folder it was already in. The lines after it then work on the wrong folder.
      → Write `cd $1 || exit 1`.
  ! line 4  medium  unquoted-value
      cd $1
      `$1` is not in double quotes: a value with a space in it becomes two words, and a `*` or `?` in it is matched against file names.
      → Write `"$1"`.
  ! line 5  medium  empty-value-delete
      rm -rf "$BUILD_DIR/"
      If `$1` is empty or not set, this deletes `/build/` and everything in it. `$BUILD_DIR` is `"$1/build"` (line 3). Thunder found no check before this line that it is not empty.
      → Write `"${BUILD_DIR:?}/"`: the script then stops with a message when the value is empty.
  · line 1  low  missing-name-is-empty
      A name that is misspelled or was never set is read as empty text, with no error (`set -u` is not on).
      → Add `set -u` near the top, and write `${NAME:-}` where empty is fine.
  · line 6  low  pipeline-hides-failure
      curl -fsSL https://example.com/tools.sh | sh
      In a pipeline (`a | b`) only the last command's failure counts (`set -o pipefail` is not on). There is 1 pipeline, on line 6.
      → Add `set -o pipefail` near the top (Bash, zsh, ksh).

What it changes (3)
  Deletes
    line 5  Deletes `"$BUILD_DIR/"` and everything in it, without asking
  Uses the network
    line 6  Downloads from `https://example.com/tools.sh`
  Changes settings for the lines after it
    line 4  Goes into the folder `$1`: every relative path after this line starts there

When a command fails
  · Stops at the first command that fails: no (`set -e` is not on)
  · Treats a name that is not set as a mistake: no (`set -u` is not on)
  · A pipeline fails when any command in it fails: no (`set -o pipefail` is not on)

Not understood (2): Thunder cannot say what these change
  ? line 6  curl -fsSL https://example.com/tools.sh | sh
      The code that is downloaded and run is not in this file, so Thunder cannot say what it changes.
  ? line 7  eval "$EXTRA_STEPS"
      Builds a command from text and runs it (eval), so what runs depends on values Thunder cannot see.
```

Read it from the top. The first part is what to look at before anything else, most serious first. The second is
the full list of what the script changes. The third is what the script does when one of its commands fails. The
last is where Thunder stops: it tells you which lines you have to read yourself.

## The three lists

**What it changes** is every command Thunder knows the effect of. A change inside an `if`, a loop, or a function
is marked: `(not on every run)`, `in cleanup()`, or `in unused(), which this file never calls`. Commands that only
read or print (`echo`, `grep`, `ls`, `git status`, `kubectl get`, `terraform plan`) are not changes and are left
out.

Thunder also reads the shell text inside a script: a command in `$( … )`, the command of a `trap` (what runs when
the script ends), `bash -c '…'`, a heredoc given to `sh`, what `find -exec` and `xargs` run, and what `sudo` runs.

**Check first** has three levels. **High** can destroy data or run code nobody has read. **Medium** is a line that
works on the usual day and goes wrong on an unusual one. **Low** is a habit worth fixing.

**Not understood** is the honest part. A command goes here when Thunder cannot say exactly what it changes:

| Reason | What it is |
|---|---|
| `eval`, `command-from-a-value`, `piped-code` | The command is built from values while the script runs |
| `another-file`, `project-code` | It runs another script, or the project's own code (`make deploy`, `npm run build`) |
| `another-language`, `database`, `another-machine` | Python, SQL, or commands that run on another machine |
| `downloaded-code` | Code fetched from the network and run |
| `unknown-command` | A program Thunder does not know |
| `awk-program`, `sed-script`, `tool-subcommand`, `tool-options`, `names-from-input` | A known tool used in a way Thunder does not read that far |
| `unclosed-quote`, `not-read`, `coprocess` | Text Thunder could not read as a command |

A script with nothing in this list is one where every command is known to Thunder.

## What it looks for

`thunder security shell --rules` prints this list.

| Rule | What it means |
|---|---|
| `empty-value-delete` | A delete whose target becomes `/`, the home folder, the current folder, or another folder when a value in it is empty |
| `wide-delete` | A delete written to cover the top of the disk, the home folder, or the whole current folder |
| `download-and-run` | Code downloaded from the network and run without being saved or checked |
| `reads-and-replaces-same-file` | A file read and replaced by the same line (`sort f > f`), which empties it first |
| `cd-not-checked` | A `cd` that can fail without stopping the script, so later lines run in the wrong folder |
| `errexit-off-inside-condition` | A function used as a condition while `set -e` is on: `set -e` does not act inside it |
| `check-never-sees-a-failure` | A check of `$?` after a command that `set -e` has already stopped the script on |
| `everyone-can-write` | A `chmod` that lets every user on the machine change a file |
| `force-push` | A forced `git push`, which replaces history on the remote |
| `unquoted-value` | A value used without double quotes, so it is split at spaces and matched against file names |
| `lost-exit-code` | A failure hidden by `local`, `export`, `readonly`, or `declare` on the same line |
| `pattern-matches-nothing` | A loop over a file pattern that runs once with the pattern as text when nothing matches |
| `carries-on-after-failure` | No `set -e`: the script goes on after a command fails |
| `option-only-on-first-line` | Options written on the `#!` line only, lost when the script is started as `bash script.sh` |
| `missing-name-is-empty` | No `set -u`: a misspelled or missing name is read as empty |
| `pipeline-hides-failure` | No `set -o pipefail`: only the last command of a pipeline can fail it |

### How the empty-value check works

For `rm -rf "$BUILD_DIR/"`, Thunder asks: what is this path when the values in it are empty?

1. It follows each name back to where it was set, when the script sets it exactly once
   (`BUILD_DIR="$1/build"`, so the path is `$1/build/`).
2. It takes every value nothing has checked as empty (`/build/`).
3. If what is left is `/`, the home folder, the current folder, or another absolute path, it tells you which.

A value counts as checked when the script stops if it is empty: `${DIR:?}`, `[ -n "$DIR" ] || exit 1`,
`[ -z "$DIR" ] && exit 1`, an `if [ -z "$DIR" ]` that exits, a delete inside `if [ -n "$DIR" ]`, or a fallback
with text in it (`${DIR:-/var/tmp/app}`). `set -u` is not such a check: it stops a name that was never set, not a
name set to nothing.

## For scripts and CI

```bash
thunder security shell deploy.sh             # one script
thunder security shell scripts/ bin/         # every script in these folders
thunder security shell . --json              # every finding, as thunder-shell-effects-v1
thunder security shell . --fail-on medium    # exit 1 at medium or above (default: high; never: always 0)
thunder security shell . --out report.txt
```

In a folder, Thunder reads files named `*.sh`, `*.bash`, `*.zsh`, `*.ksh`, and files with no extension whose first
line names a shell (`#!/bin/bash`). It skips `node_modules`, `.git`, `vendor`, and build folders, files larger than
1 MB, and links. The exit code is 0 when nothing is at or above the `--fail-on` level, 1 when something is, and 2
for a mistake on the command line.

From JavaScript:

```js
import { shellEffects, renderShellEffects } from '@skillstech/thunderlang';

const result = shellEffects(scriptText, { file: 'deploy.sh' });
result.effects;        // [{ kind: 'delete', says, line, code, conditional, in?, target? }, …]
result.surprises;      // [{ rule, severity, says, fix, line, code }, …]
result.notUnderstood;  // [{ reason, says, line, code }, …]
console.log(renderShellEffects(result));
```

## What it does not do

- **It does not run the script**, so it cannot know the values a script gets when it runs. It tells you what
  happens *if* a value is empty; it does not know whether it will be.
- **A report with nothing in "Check first" is not a proof that the script is safe.** It means none of the sixteen
  surprises above is in it. Read the "Not understood" list and the changes too.
- **It reads one file at a time.** A function or a value that comes from a file the script loads (`source lib.sh`)
  is not followed. The command is listed as not understood, and a name set in another file counts as coming from
  outside.
- **"Thunder found no check" means no check in a spelling it knows**, listed above. A check written another way
  (inside a function, or with `case`) is not seen, so the line is reported and you decide.
- **Order is read from top to bottom.** A function is read where it is written. A setting changed inside an `if`
  or a function is shown as on "only in part".
- **PowerShell, fish, and Windows batch files are not read here.** `thunder read` puts PowerShell into words.
- **Shell text inside other files is not read yet**: the `run:` steps of a GitHub Actions workflow, a Dockerfile's
  `RUN` lines, a Makefile's recipes.

## Related

- [Reading code in Thunder](/docs/reading-code): `thunder read deploy.sh` puts the same script into sentences, step
  by step.
- [Find the cryptography in your code](/docs/security): the other `thunder security` command.
