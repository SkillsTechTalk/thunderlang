# ThunderLang Tutorial

> By the end you will have written a complete mission for a secure password reset, run a
> decision from it with no code, and tested it, all with the deterministic `intent`
> compiler (no AI required).

## 1. What is ThunderLang?

ThunderLang is the intent language for AI-era software. You describe what software should
do, why it matters, what must never happen, and how it will be verified, before
implementation begins. A deterministic compiler turns that into diagnostics, docs,
graphs, a test plan, and a proof artifact, and, for decisions and lifecycles, it *runs*
the intent directly.

## 2. Prompt vs intent

A prompt is a throwaway conversation ("build a password reset flow"). ThunderLang makes it
durable by turning it into a reviewed, versioned `.thunder` file:

    prompt → intent → review → plan → implementation → verification → proof

The AI never jumps straight from prompt to code. And as you will see, some intent does not
need code generated at all, it executes as written.

## 3. Your first mission

Start with the smallest complete mission: a name and a goal. Save this as
`ResetPassword.thunder`.

```thunder
Mission: Reset password

Goal: Let a user securely reset their password
```

## 4. Add typed input and output

`Receive` says what comes in and `Give` what comes out, the same words a Thunder program uses. Name each with
plain words and say its kind, so tools reason about meaning, not just shape.

```thunder
Receive an Email, a ResetToken, and new password as a Secret
Give a PasswordResetResult
```

`an Email` alone is an input called `email` of kind `Email`; `new password as a Secret` names it yourself.

## 5. Add guarantees

A `Guarantee` is a promise that must always hold: a contract, not a test bolted on later.

```thunder
Guarantee the token expires after 15 minutes
Guarantee the token can only be used once
Guarantee the password is never logged
```

## 6. Add never rules

`Never` names forbidden behavior. This is where security intent lives.

```thunder
Never log the new password
Never return the token to the client
```

## 7. Add rationale

Rationale captures judgment and makes review and generation better. Under a promise, `because` says why and
`Checked by` says what checks it:

```thunder
Guarantee the token can only be used once
  because a reusable reset token is an account-takeover risk
  Checked by test one time use
```

## 8. Check it

Now run the compiler. This is real, not conceptual:

```
thunder check ResetPassword.thunder
```

At this point only "the token can only be used once" says how it is checked, so the compiler
warns that the other guarantees and both `never` rules are unverified
(`guarantee-without-verification`, `never-without-verification`), because an unproven
guarantee is exactly where drift hides. Add a `Checked by` line to each, as in step 7, and the warnings clear. `thunder check` exits non-zero on errors, so it
drops straight into CI. (The finished mission in
[examples/ResetPassword.thunder](/examples/resetpassword) verifies every guarantee and
`never`, and checks clean.)

## 9. Make part of the intent executable

Security rules like "the token expires and can only be tried a few times" are a
**decision**, and a decision is not a wish, it runs. It is written like any Thunder function: `To`, what it
receives, and the answer it gives in each case. Add this to the file:

```thunder
To can reset:
  Receive token age minutes and attempts
  Give Denied when token age minutes is more than 15 (expired)
  Give Denied when attempts is at least 5 (tooManyAttempts)
  Give Allowed when attempts is less than 5 (allowed)
  Give Denied
```

Each `Give … when …` is a rule, tried in order; the name in brackets is how a trace names it. The last `Give` is the
answer when no rule fits.

Now execute it, with no AI and no generated code:

```
thunder run ResetPassword.thunder --inputs '{"tokenAgeMinutes":3,"attempts":1}'
  decision CanReset: Allowed  [rule: allowed]
      expired: when tokenAgeMinutes > 15
      tooManyAttempts: when attempts >= 5
    > allowed: when attempts < 5  (matched)
```

The `>` marks every rule whose condition was true; the first one wins (FIRST-hit).

```
thunder run ResetPassword.thunder --inputs '{"tokenAgeMinutes":20,"attempts":1}'
  decision CanReset: Denied  [rule: expired]
    > expired: when tokenAgeMinutes > 15  (matched)
      tooManyAttempts: when attempts >= 5
    > allowed: when attempts < 5  (matched)
```

The trace shows every rule that was tried and why the winner won. For the stale token,
both `expired` and `allowed` have true conditions, but `expired` comes first, so it wins
and the token is denied. Too many attempts is denied; a fresh token within the attempt
limit is allowed. That is the security policy, running as written.

## 10. Test it, in the same file

Because the decision executes, you can assert its behavior right next to it. Add:

```thunder
Test "fresh token":
  Expect can reset with token age minutes 3 and attempts 1 to be Allowed

Test "expired token":
  Expect can reset with token age minutes 20 and attempts 1 to be Denied

Test "locked out":
  Expect can reset with token age minutes 3 and attempts 5 to be Denied
```

```
thunder test ResetPassword.thunder
  thunder test ResetPassword.thunder: 3/3 passed
    PASS  CanReset / fresh token
    PASS  CanReset / expired token
    PASS  CanReset / locked out
```

The `.thunder` file is now **self-verifying**: no code, no test framework, no AI. Run
`thunder test` in CI next to `thunder check`, and the intent proves itself on every commit.

## 11. Build the artifacts

When you want the full output:

```
thunder build ResetPassword.thunder
```

produces the generated docs, a contract graph, a test plan, and `.thunder-proof.json`, a
hash of the source with the status of every guarantee and `never` rule. Proof is how
trust is earned. `thunder graph` emits the Intent Graph; `thunder source` regenerates
`.thunder` back from a graph.

## 12. How the ecosystem uses your intent

- **OpenThunder** compares your `.thunder` files to the real repo and flags intent drift:
  guarantees without tests, violated `never` rules, undeclared events.
- **SkillsTech Studio** provides visual authoring over the same Intent Graph.

## Where to go next

- [The Thunder language](/docs/language): programs and missions, one language.
- The [Thunder 2 specification, §3.7](/docs/spec-2) for every mission sentence. Older missions, written in lowercase
  blocks, keep working; `thunder upgrade` rewrites them in sentences
  ([syntax overview](/docs/syntax-overview) for that form).
- The [Intent Runtime](/docs/intent-runtime) and [first-class tests](/docs/intent-tests)
  for executable intent in depth.
- The [examples](/examples) directory for complete missions.
