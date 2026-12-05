// Preserve the compiler's diagnosis. Add recovery guidance only for known errors.
const hints = {
  TC101: 'Use spaces to indent. Put two spaces before a line inside a block.',
  TC102: 'Move this line left, or add a colon to the line that opens its block.',
  TC103: 'Add a line under the colon, indented by two spaces.',
  TC104: 'Line up this line with the other lines in the same block.',
  TC106: 'Add a closing double quote at the end of the text.',
  TC107: 'Check that each opening bracket or parenthesis has a matching closing one.',
  TC201: 'If these are words to display, put them in double quotes. If this is a value, define it first and check its spelling.',
  TC205: 'Keep makes a fixed value. Use Set for a value you want to change later.',
  TC501: 'Check the divisor before dividing. It must not be zero.',
};
export function friendlyProblem(problem, source = '') {
  const raw = typeof problem === 'string' ? problem.trim() : problem?.message ?? 'The program could not run.';
  const code = problem?.code ?? raw.match(/\[(TC\d+)\]/)?.[1] ?? null;
  const line = problem?.line ?? (Number(raw.match(/(?:, |^)line (\d+)/i)?.[1]) || null);
  const message = raw.replace(/^[^\n]*?\.thunder, line \d+(?: \(reached from line \d+\))?: /, '').replace(/\s*\[TC\d+\]/g, '').trim();
  return { line, code, message, hint: hints[code] ?? problem?.hint ?? 'Check this line and the line above it, then run again. Your code is kept.', excerpt: line ? source.split('\n')[line - 1] ?? '' : '', technical: raw };
}
