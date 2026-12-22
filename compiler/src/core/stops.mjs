// Why a run ended, as data. Browser-safe.
//
// A run of Thunder Core that does not finish says why in a sentence ("main.thunder, line 4 (reached from line 9):
// You divided by zero.  [TC501]"). A sentence is for a person. A grader, a harness or an editor needs to tell apart
// a program that refused its input on purpose from one that broke, from one that never compiled, from one that ran
// out of its allowance, from a harness that failed: the same shape for each, with words that do not change.
//
//   {
//     category:  'refusal' | 'runtime-error' | 'compile-error' | 'limit' | 'runner-error'
//     kind:      the named kind inside the category ('Stop', 'RuleBroken', 'DividedByZero', 'StepLimit', …)
//     code:      the Thunder code ('TC507'), or null when there is none (a limit, a runner failure)
//     operation: what the program was doing ('stop with', 'divide', 'item at', …), or null when it is not known
//     message:   the sentence, without the place and the code
//     file, line: where it stopped (null when it did not stop on a line)
//     reachedFrom: the lines of the calls that led there, nearest first (a line that calls itself three times or
//                  more in a row is listed once, as the sentence says it)
//   }
//
//   refusal        the program's own words stopped it: Stop with "…" (kind Stop), a Never rule (RuleBroken), an
//                  Expect in a test (ExpectationFailed). This is how Thunder refuses an input on purpose.
//   runtime-error  the engine stopped a step that cannot be done: a division by zero, a missing item, nothing used
//                  as a value, kinds mixed, a failed conversion, a service that did not answer.
//   compile-error  nothing ran: the program has problems (diagnostics lists them), or it uses what cannot run here.
//   limit          it was cut short: the step allowance (StepLimit), calls nested too deeply (CallDepth), or a stack
//                  the calling thread does not have (StackDepth). Its answer is unknown, not wrong.
//   runner-error   the harness or the engine itself failed. Never evidence about the program.
//
// The same shape is read back from the sentence every target prints (stopFromText), so a program compiled to
// Python, TypeScript, C#, Java, Go or Rust is judged the same way as one run on the engine.
// The words in `category`, `kind` and `operation` are a contract: they are added to, never renamed.

export const STOP_SCHEMA = 'thunder-stop-v1';
export const STOP_CATEGORIES = ['refusal', 'runtime-error', 'compile-error', 'limit', 'runner-error'];

/** code -> [category, kind, operation when the code alone tells it]. */
const BY_CODE = {
  TC507: ['refusal', 'Stop', 'stop with'],
  TC504: ['refusal', 'RuleBroken', 'never rule'],
  TC505: ['refusal', 'ExpectationFailed', 'expect'],
  TC501: ['runtime-error', 'DividedByZero', 'divide'],
  TC502: ['runtime-error', 'NothingUsed', 'use nothing'],
  TC503: ['runtime-error', 'MissingValue', null],
  TC506: ['runtime-error', 'KindMismatch', 'mix kinds'],
  TC508: ['runtime-error', 'LibraryFailed', 'library call'],
  TC509: ['runtime-error', 'ConversionFailed', 'convert'],
  TC510: ['runtime-error', 'CallFailed', 'call service'],
  TC511: ['runtime-error', 'SecretMissing', 'read secret'],
  TC512: ['limit', 'CallDepth', 'call'],
};
/** What was being done, for the codes that cover several steps: read from the engine's own sentence. */
const OPERATIONS = [
  [/^There is no item -?\d+: /, 'item at'],
  [/^There is no entry for .* to take\.$/, 'take entry'],
  [/^There is no entry for /, 'entry at'],
  [/^This value is nothing, so it has no /, 'use nothing'],
  [/^There is no field |has no field "/, 'field of'],
  [/has no value here: the line that sets it has not run\.$/, 'read name'],
  [/^An empty list has no (?:first|last|smallest|largest) item\.$/, 'item of empty list'],
  [/^The list is empty, so there is no \w+ item to take\.$|^The (?:list|set|map) is empty/, 'take from empty list'],
  [/ is not in the list, so it can't be removed\.$/, 'remove'],
  [/ is not in (?:the text|the list), so it has no position\.$/, 'position of'],
  [/^Nothing can be inserted at /, 'insert at'],
  [/^\d+ names need a list of \d+ items/, 'take apart'],
  [/^There is no file |can't be opened here/, 'open file'],
];
const operationOf = (code, message) => BY_CODE[code]?.[2] ?? OPERATIONS.find(([re]) => re.test(message))?.[1] ?? null;

const shape = (o) => ({ schema: STOP_SCHEMA, category: o.category, kind: o.kind ?? null, code: o.code ?? null, operation: o.operation ?? null, message: o.message ?? '', file: o.file ?? null, line: o.line ?? null, reachedFrom: o.reachedFrom ?? [], ...(o.diagnostics ? { diagnostics: o.diagnostics } : {}) });

/** From a code, a sentence and a place. An unknown code is a runtime error of no named kind, never a refusal. */
export function stopFromCode(code, message, { file = null, line = null, reachedFrom = [] } = {}) {
  // (A code below TC500 is a problem found before anything ran.)
  const [category, kind] = BY_CODE[code] ?? (/^TC[1-4]\d\d$|^TC6\d\d$/.test(String(code)) ? ['compile-error', 'Problems'] : ['runtime-error', null]);
  return shape({ category, kind, code, operation: operationOf(code, message), message, file, line, reachedFrom });
}

/** The step allowance ran out (runInProcess({ steps })): the program may never finish. */
export const stepLimitStop = () => shape({ category: 'limit', kind: 'StepLimit', operation: null, message: 'Stopped after reaching the execution limit. Check for a rule or loop that does not finish.' });
/** The calling thread's stack is too small for this many nested calls ({ needsDeeperStack: true }). */
export const stackLimitStop = () => shape({ category: 'limit', kind: 'StackDepth', operation: 'call', message: 'The run needs a deeper call stack than this thread has.' });
/** Nothing ran: the program has problems. diagnostics: [{ file, code, line, message }]. */
export const compileStop = (diagnostics, message = 'Nothing was run: fix the problems first.') => { const d = diagnostics?.[0]; return shape({ category: 'compile-error', kind: 'Problems', code: d?.code ?? null, operation: 'compile', message: d?.message ?? message, file: d?.file ?? null, line: d?.line ?? null, diagnostics: diagnostics ?? [] }); };
/** Nothing ran: the program uses something that cannot run here (a Python module on the engine). */
export const refusedStop = (message) => shape({ category: 'compile-error', kind: 'CannotRunHere', operation: 'compile', message });
/** The harness or the engine failed. `e`: what was thrown, or a sentence. */
export const runnerStop = (e) => shape({ category: 'runner-error', kind: 'RunnerFailed', operation: null, message: String(e?.message ?? e ?? 'The runner failed.') });

const PLACE = /^(?:(.+?), line (\d+)(?: \(reached from ([^)]*)\))?|In the program): ([\s\S]*?) {2}\[(TC\d{3})\]\s*$/;
/** "line 9, then line 3, 998 times over, then line 5" as the lines, nearest first (a repeated line is listed once). */
const chain = (text) => (text ? [...text.matchAll(/line (\d+)/g)].map((m) => Number(m[1])) : []);

/**
 * The stop a run's error text tells of, or null when the text tells of none. Reads the sentence the engine and every
 * compiled target print (the last line of that form), and the engine's own sentences for a limit or a program that
 * was not run. Text that is none of these is not a stop this can name: the caller decides (a runner failure).
 */
export function stopFromText(text) {
  const lines = String(text ?? '').split('\n').map((l) => l.trimEnd()).filter(Boolean);
  if (lines.some((l) => /^Nothing was run: fix the problems first\.$/.test(l))) {
    const diagnostics = lines.map((l) => /^(.+?), line (\d+|\?): ([\s\S]*?) {2}\[(TC\d{3})\]$/.exec(l)).filter(Boolean).map((m) => ({ file: m[1], code: m[4], line: m[2] === '?' ? null : Number(m[2]), message: m[3] }));
    return compileStop(diagnostics);
  }
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = PLACE.exec(lines[i]);
    if (m) return stopFromCode(m[5], m[4], { file: m[1] ?? null, line: m[2] ? Number(m[2]) : null, reachedFrom: chain(m[3]) });
  }
  if (lines.some((l) => /^Stopped after reaching the execution limit\./.test(l))) return stepLimitStop();
  return null;
}

/**
 * The stop an error thrown inside the engine stands for. `explain` and `codeOf` are the engine's (engine-values.mjs):
 * the sentence and the code it would print. `where`: the frames, outermost first, as the engine records them.
 */
export function stopOfError(e, { explain, codeOf }) {
  const where = e.where ?? [], inner = where[where.length - 1];
  let message = explain(e); const code = codeOf(e);
  if (code === 'TC508' && !e.thunder) message = `Python code used by this line failed: ${message}`;
  // (As the sentence says it: a line that calls itself three times or more in a row is listed once.)
  const lines = where.slice(0, -1).map((f) => f.line).reverse(), reachedFrom = [];
  for (let i = 0; i < lines.length;) { let j = i; while (j < lines.length && lines[j] === lines[i]) j++; if (j - i >= 3) reachedFrom.push(lines[i]); else for (let k = i; k < j; k++) reachedFrom.push(lines[k]); i = j; }
  return stopFromCode(code, message, { file: inner?.file ?? null, line: inner?.line ?? null, reachedFrom });
}

/** Does this stop stand for the program refusing on purpose with its own Stop (not a rule, not an Expect)? */
export const isOwnStop = (stop) => stop?.category === 'refusal' && stop.kind === 'Stop';
