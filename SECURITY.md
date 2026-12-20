# Security Policy

## Reporting a vulnerability

Please report security vulnerabilities privately. Do **not** open a public issue.

Email **support@johav.com** with:

- a description of the issue and its impact,
- steps to reproduce (a minimal `.thunder` file or command if relevant),
- the ThunderLang version (`thunder --version` or the `@skillstech/thunderlang`
  package version), and
- any suggested remediation.

We will acknowledge receipt, investigate, and keep you informed of progress. We
ask that you give us reasonable time to release a fix before public disclosure.

## Scope

In scope: the `@skillstech/thunderlang` package (compiler, CLI, language
server, MCP server), the ThunderLang extension for VS Code
(`openthunder.thunderlang`), and the thunderlang.dev website.

Note the deterministic core runs offline and requires no AI and no account. The
compiler executes intent (decisions, lifecycles) deterministically; report any
case where it reads or writes outside its inputs, or where untrusted `.thunder`
input can cause unexpected code execution.

## Supported versions

| Version | Security fixes |
|---|---|
| 2.x, latest release | Yes |
| 2.x, earlier releases | No. Upgrade to the latest 2.x release |
| 1.x and earlier | No |

Security fixes are released in a new 2.x version, never added to an old one.
Upgrading inside 2.x is the supported way to get a fix: a valid 2.0 program stays
valid and means the same in every 2.x release
([the compatibility promise](./docs/spec-2.md#7-the-compatibility-promise)).
The latest release is the `latest` tag of `@skillstech/thunderlang` on npm.

## What the tests check today

These are limits and boundaries the project keeps under test with made-up inputs.
They are tests of this code, not an audit, and they say nothing about a deployed
service. `compiler/test/security-policy.test.mjs` fails if a test file named here
is missing.

| Area | What is checked | Where |
|---|---|---|
| Limits on size and time | The browser workshop refuses a program over 100,000 characters, a session over 500 interactions, and a saved session it cannot validate. Each run has its own worker, which is ended when its time limit passes. Beginner lessons refuse code over 4,000 characters, loops, imports, and rules that call themselves, and stop after a fixed number of steps. | `compiler/test/workshop.test.mjs`, `compiler/test/workshop-worker.test.mjs`, `compiler/test/beginner.test.mjs`, `compiler/test/security-policy.test.mjs` |
| Reading does not run code | `thunder read` and the reader behind it parse the code they are given. They do not run it. | `compiler/test/security-policy.test.mjs` |
| What the hosted MCP endpoint offers | The remote handler lists only tools that work on what the caller sends. Tools that read a local folder or git, and the check that runs code, are offered by the local server only. | `compiler/test/mcp-read.test.mjs`, `compiler/test/mcp-remote.test.mjs` |
| Reports that leave out source | `thunder security crypto` reports the file and line of a key or certificate, never its contents. `thunder graph --safe` removes owner and source details and redacts text marked sensitive. | `compiler/test/security-crypto.test.mjs`, `compiler/test/cli-safe.test.mjs` |
| Dependencies and releases | The published compiler package has no runtime dependencies. The release workflow installs from the lockfile, uses actions pinned to a full commit, and gives the publishing identity only to the jobs that publish. | `compiler/test/security-policy.test.mjs` |

Not covered by these tests: commands that run code when you ask for them
(`thunder run`, `thunder test`, `thunder write --behavior`, `thunder prove --replay`)
are not sandboxed. `--replay` has a time limit ([claims](./docs/claims.md)). Use
them only on code you trust.
