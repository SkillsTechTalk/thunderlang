# Supply planner

A working Thunder app: add supplies with stock and minimum quantities, then see suggested orders. It does not purchase anything.

```sh
thunder run main.thunder
thunder test main.thunder
```

Open the app workshop at `/playground` on thunderlang.dev or **Learn > Build an app** in OpenThunder. Both run this same source. Change the reserve, try a case, inspect its executed steps, and review before/after examples. Download the program and review to attach to a pull request.

The workshop saves app interactions in your browser, with session import/export and undo. The standalone CLI source starts with sample data; it does not contain the browser session's data. To compare committed versions in a repository:

```sh
thunder review main HEAD
```

Review results are evidence for the inputs tried; they are not a proof of all possible behavior.
