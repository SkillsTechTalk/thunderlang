// Thunder Core diagnostics: stable codes, plain words, always a line number.
//
// Codes never change meaning once released. TC1xx = layout and spelling of a line, TC2xx = names,
// TC3xx = kinds of values (types), TC4xx = things Thunder Core does not support yet, TC5xx = runtime
// (reported by the generated program, listed here so the docs and the runtime agree).

export const CODES = {
  TC101: 'Tabs are not used for indentation',
  TC102: 'A line is indented but nothing opens a block above it',
  TC103: 'A line ends with ":" but has nothing indented under it',
  TC104: 'Indentation does not line up with an earlier line',
  TC105: 'A line could not be read',
  TC106: 'Text is missing its closing quote',
  TC107: 'Brackets or parentheses do not match',
  TC108: 'Something is missing from this statement',
  TC109: '"Otherwise" without a "When" or "If" before it',
  TC110: '"If this fails:" without a statement before it',
  TC111: '"Receive" is not the first line of a "To" block',
  TC112: 'Something extra at the end of a line',
  TC113: 'A line under a record or call written as a block is not "name: value"',
  TC114: 'A field or an input is given twice',
  TC115: 'A function called with names has no input of that name (or its inputs are not known)',
  TC116: 'A function called with names is missing an input it needs',
  TC117: 'Lines like "name: value" with no record or function call to give them to',
  TC118: 'A line inside a Screen is not something a screen can show',
  TC119: '"Receive" or "Remember" is not at the top of a Screen',
  TC120: 'A hole (?, ?number) in a draft: the program does not run until it is filled in',
  TC121: 'A Needs or Promise line that is not at the top of a function, or that does not read',
  TC201: 'Unknown name',
  TC202: 'A name uses a word that belongs to Thunder',
  TC203: 'A name is defined twice',
  TC204: 'A function uses a value from the main program',
  TC205: 'A kept value is changed',
  TC206: 'Unknown field',
  TC207: 'Wrong number of values given to a function',
  TC208: '"Give" outside a "To" block',
  TC209: 'Unknown record',
  TC210: 'A record is missing a field',
  TC211: 'A name is used before it is set',
  TC212: 'Unknown screen',
  TC213: 'An input of a screen is changed',
  TC214: 'A screen is given an input it does not have, or is missing one it needs',
  TC215: '"Depending on" leaves out an alternative of the data type (and has no "Otherwise")',
  TC216: 'A field only some alternatives have, read where the alternative is not known',
  TC217: 'An alternative a data type does not have, or a value built without saying which alternative it is',
  TC218: 'An HTTP status (Give … with status, Stop … and status) outside an endpoint',
  TC219: 'Inside where or sorted by, a name that is both a field of each item and a value of yours (the field wins, so your value is hidden)',
  TC220: 'An open file is used after it was closed or handed over, or closed twice; or what a library opened is closed inside its block',
  TC221: 'An open file, or what a library opened, is kept, given back, or used somewhere that could outlive its block',
  TC222: 'An open file is used in a way that was not lent: written when opened to read, or closed by a function it was only lent to',
  TC223: 'One file is open twice, or given twice to one function, while it is written',
  TC301: 'Money and a plain number are mixed',
  TC302: 'Values of different kinds are compared',
  TC303: 'A name changes kind',
  TC304: 'A condition is not yes/no',
  TC305: 'This kind of value cannot do that',
  TC306: 'Unknown kind of value',
  TC307: 'A secret where it could show or leave the program',
  TC401: 'Thunder Core does not know this action yet',
  TC402: 'Thunder Core does not support this yet',
  TC403: 'A "Never" rule names more than one changing value',
  TC404: 'A default for an input must be a fixed value, after the inputs without one',
  TC405: 'A Python module ("Use") can be used only when compiling to Python',
  TC406: 'A Screen is built only for React (--target react)',
  TC407: 'A step that cannot run when a button is pressed',
  TC408: 'An npm package ("Use … from npm") can be used only when compiling to TypeScript',
  TC409: 'A .NET library ("Use … from .NET" or "from NuGet") can be used only when compiling to C#',
  TC410: 'A stored list ("Store … as a list of …") runs on Python, TypeScript, Go, Rust, and the Thunder engine only, for now',
  TC411: 'An endpoint, a call to another service, or a secret in a program compiled to a target without them yet',
  TC412: 'A Java, Go, or Rust library can be used only when compiling to its own language',
  TC413: 'Two versions of one package in one program',
  TC414: 'A file that another one uses (`Use "rules.thunder"`) was not found, has problems, or uses that one back',
  TC501: 'Divided by zero (runtime)',
  TC502: 'Nothing used where a value was needed (runtime)',
  TC503: 'A field or entry is missing (runtime)',
  TC504: 'A Never rule was broken (runtime)',
  TC505: 'An Expect check failed (runtime)',
  TC506: 'Values of different kinds were mixed (runtime)',
  TC507: 'The program stopped with a message (runtime)',
  TC508: 'Library code used through "Use" failed (runtime)',
  TC509: 'A value could not be converted (runtime)',
  TC510: 'A call to another service failed: it could not be reached, or it answered with a problem (runtime)',
  TC511: 'A secret the program reads is not set where it runs (runtime)',
  TC512: 'A function called itself too deeply (more than 997 calls inside each other) (runtime)',
  TC601: 'A value that may be nothing is used as if it is there (thunder check --strict)',
  TC602: 'A step that can fail, with nothing said about what to do then (thunder check --strict)',
  TC603: 'A function that can stop is called, with nothing said about what to do then (thunder check --strict)',
  TC604: 'A function whose inputs name no kind is given kinds its steps can not work with (thunder check --strict)',
};

export class CoreError extends Error {
  constructor(diag) { super(formatDiagnostic(diag)); this.diagnostic = diag; }
}

/** A diagnostic: { code, line, message, hint?, severity }. `message` already reads as a sentence. */
export function diag(code, line, message, hint) {
  return { code, severity: 'error', line: line ?? 1, message, ...(hint ? { hint } : {}) };
}

export function formatDiagnostic(d, file) {
  const where = file ? `${file}, line ${d.line}` : `Line ${d.line}`;
  // Other lines that explain it, when the message doesn't already name them.
  const see = (d.related ?? []).filter((r) => r.line !== d.line && !new RegExp(`line ${r.line}\\b`).test(`${d.message} ${d.hint ?? ''}`)).map((r) => `\n  Line ${r.line}: ${r.message}.`).join('');
  return `${where}: ${d.message}${d.hint ? `\n  ${d.hint}` : ''}${see}  [${d.code}]`;
}

// Small edit distance, for "did you mean".
export function closest(word, options) {
  let best = null, bestD = Infinity;
  for (const o of options) {
    const d = lev(word, o);
    if (d < bestD) { bestD = d; best = o; }
  }
  return best && bestD <= Math.max(1, Math.floor(word.length / 3)) ? best : null;
}
function lev(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    // Two letters swapped ("sya" for "say") is one slip, not two.
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
  }
  return dp[m][n];
}
