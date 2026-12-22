# Pilots: compare a rule an app has with the same rule in Thunder

`pilot.mjs` runs beside an app and changes nothing in it. It asks the app's own code and the Thunder rule the same questions, puts a
defect into a copy to see that it is caught, makes a harmless change to see that it is not, and runs the written cases in six languages.

```sh
node tools/pilot/pilot.mjs examples/adoption/move-a-rule
```

Needs Node 22.15 or newer. A pilot is a folder with a rule and a `pilot.mjs`; the top of `pilot.mjs` here says what it exports. Keep an
app's pilot in the app's own repository.

| Status | What it means |
| --- | --- |
| ready for review | everything below passed. A person still decides |
| a person must decide | the app and the written rule give different answers. Thunder follows the written rule, and nobody has said which is right |
| incomplete | a language is not installed, or could not be checked |
| not ready | a wrong answer, a missed defect, or a harmless change that was flagged |

When you know why the two differ and the choice is not yours, export `undecided = { why, when(input) }`. Those inputs are counted and
shown, the rest are compared as before, and the status stays "a person must decide".

Expected answers come from the written rule, never from running the old code. Made-up inputs only show that the two agree, not that
either is right.
