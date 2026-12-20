import lessons from './beginner/lessons.mjs';
import { compileCore, parseCore } from './core/index.mjs';
import { runInProcess, testInProcess } from './core/engine-core.mjs';
import { friendlyProblem } from './friendly-problem.mjs';
export { CODE_MEANINGS, TOKEN_COLORS, meaningOf } from './code-meaning.mjs';
export { tokenizeLine } from './thunder-tokens.mjs';
export { friendlyProblem };
export const BEGINNER_LESSONS = lessons;
export const BEGINNER_VERSION = 1;
// Words both lesson hosts (React web and React Native) show, so the two surfaces say the same thing.
export const BEGINNER_COPY = {
  eyebrow: 'Start here · No coding experience needed',
  title: 'Small steps. Real code.',
  intro: 'Read it. Change one thing. Run it. See why.',
  count: `${lessons.length} short lessons`,
  lessonOf: n => `Lesson ${n} of ${lessons.length}`,
  recipe: 'Design recipe: purpose → input and answer → example → rule → test. Next, you will check the example.',
  finished: 'You have checked the last lesson. Try these ideas in the working supply planner: change a rule, use the app, and review the result.',
  openApp: 'Open the working app',
  footer: 'Examples run on this device. Colors describe a word’s job; the checks tell you whether the change works. They cover the lesson, not programming mastery.',
  stopped: 'The program could not run.',
  stoppedHint: 'Your code is kept. Try a smaller change and run again.',
};
const file = 'lesson.thunder';
const unwrap = e => e?.k === 'paren' ? unwrap(e.e) : e;
const keep = (body, name, value) => body.some(s => s.k === 'keep' && s.text === name && unwrap(s.e)?.k === 'num' && Number(unwrap(s.e).text) === value);
const contains = (node, predicate) => !!node && typeof node === 'object' && (predicate(node) || Object.values(node).some(v => Array.isArray(v) ? v.some(n => contains(n, predicate)) : contains(v, predicate)));
function usesConcept(id, body) {
  if (id === 'keep') return keep(body, 'boxes', 5) && body.some(s => s.k === 'say' && contains(s.e, n => n.k === 'name' && n.text === 'boxes'));
  if (id === 'when') return keep(body, 'stock', 40) && body.some(s => s.k === 'if' && s.otherwise?.length && contains(s.branches, n => n.k === 'name' && n.text === 'stock'));
  if (id === 'rule' || id === 'test') return body.some(s => s.k === 'func' && s.text === 'packs needed' && s.params.length === 1 && contains(s.body, n => n.k === 'name' && n.text === 'people')) && (id === 'rule' ? body.some(s => s.k === 'say' && unwrap(s.e)?.k === 'call' && unwrap(s.e).text === 'packs needed') : body.some(s => s.k === 'test' && contains(s, n => n.k === 'call' && n.text === 'packs needed')));
  return body.some(s => s.k === 'say' && unwrap(s.e)?.k === 'str');
}
// Intro lessons run only this small vocabulary on native devices. The app workshop supports the full language.
// No loops, imports, endpoints, stores, huge literals, or recursive calls on the UI thread.
// (hole: the answer in "Expect … to be 1"; neg: a minus sign before a number; not/and/or: conditions.)
const ALLOWED = new Set(['keep','say','if','func','give','test','expect','num','str','name','bin','cmp','call','whole','paren','hole','neg','not','bool']);
const OPS = new Set(['+', '-', '*', '/', 'and', 'or']);
/** The first part of a lesson program outside the lesson vocabulary: { line, word, reason }, or null. */
function outsideLesson(body, source) {
  const lines = source.split('\n');
  const firstWord = line => (lines[line - 1] ?? '').trim().split(/\s+/)[0] || 'this line';
  let found = null;
  const check = (n, line, statement) => {
    // A statement is named by its first word (Repeat, Use, Set); a part of an expression by its own text.
    if (n.k && !ALLOWED.has(n.k)) return { word: !statement && typeof n.text === 'string' && n.text && n.k !== 'str' ? n.text : firstWord(line), reason: 'is not part of these lessons.' };
    if (n.k === 'num' && Math.abs(Number(n.text)) > 100000) return { word: n.text, reason: 'is too large here: lesson numbers stay between -100,000 and 100,000.' };
    if (n.k === 'bin' && !OPS.has(n.op)) return { word: n.op, reason: 'is not part of these lessons. Use +, -, *, /, and, or or.' };
    if (n.k === 'bin' && contains(n, x => x.k === 'str')) return { word: n.op, reason: 'cannot combine text here. Display text on its own line with Say.' };
    if (n.k === 'give' && contains(n.e, x => x.k === 'str')) return { word: 'Give back', reason: 'gives back a number in these lessons, not text.' };
    if (n.k === 'keep' && !(unwrap(n.e)?.k === 'num' || unwrap(n.e)?.k === 'neg' && unwrap(unwrap(n.e).e)?.k === 'num')) return { word: 'Keep', reason: 'holds one number in these lessons, such as Keep boxes at 5.' };
    if (n.k === 'call' && n.text !== 'packs needed') return { word: n.text, reason: 'is not a rule in these lessons. Only packs needed can be called.' };
    if (n.k === 'func') {
      if (n.endpoint || n.text !== 'packs needed') return { word: n.text, reason: 'is not a rule in these lessons. Name the rule packs needed.' };
      const param = n.params.find(p => p.type?.k !== 'whole');
      if (param) return { word: param.text, reason: 'must be a whole number in these lessons.' };
      if (contains(n.body, x => x.k === 'call')) return { word: n.text, reason: 'cannot call a rule from inside a rule in these lessons.' };
    }
    return null;
  };
  const visit = (n, line, statement = false) => {
    if (found || !n || typeof n !== 'object') return;
    if (Array.isArray(n)) { for (const x of n) visit(x, line, statement); return; }
    const here = n.line ?? line;
    const hit = n.k ? check(n, here, statement) : null;
    if (hit) { found = { line: here ?? null, ...hit }; return; }
    for (const [key, v] of Object.entries(n)) if (key !== 'ref' && v && typeof v === 'object') visit(v, here, key === 'body' || key === 'otherwise');
  };
  visit(body, null, true);
  return found;
}
// An answer can look right at a single input even when the rule is wrong.
// Run the compiled lesson with other values of the same constant. Nothing
// in the learner's source, draft or original compiled program is changed.
const examples = {
  keep: { name: 'boxes', cases: [[1, '4'], [3, '12'], [5, '20']], hint: 'Each box adds four items. Use boxes in the calculation on the Say line.' },
  when: { name: 'stock', cases: [[29, 'Order'], [30, 'Enough'], [40, 'Enough']], hint: 'Order only when stock is below 30. At exactly 30, the Otherwise path should display Enough.' },
};
function checkExamples(lessonId, entry) {
  const example = examples[lessonId];
  if (!example) return [];
  const { name, cases } = example;
  return cases.map(([value, expected]) => {
    const consts = entry.info.consts.map(c => c.text === name
      ? { ...c, e: { ...unwrap(c.e), text: String(value) } }
      : c);
    const result = runInProcess({ entry: { ...entry, info: { ...entry.info, consts } }, cwd: '.', steps: 1000 });
    const actual = result.status === 0 ? result.stdout.trimEnd() : null;
    return { name, value, expected, actual, passed: actual === expected };
  });
}

// What the learner's tests check, read from the code they ran. An example is one Expect line, directly inside a
// Test, that compares packs needed at a known number of people with a known answer: "is" or "to be", either way
// round, with brackets, sums, or a Keep name standing for a number. A note (#) is not code, so it is never here.
const ASKED = { people: 2, packs: 1 };
function numberOf(e, kept) {
  const n = unwrap(e);
  if (n?.k === 'num') return Number(n.text);
  if (n?.k === 'neg') { const v = numberOf(n.e, kept); return v === null ? null : -v; }
  if (n?.k === 'name') return kept.has(n.text) ? kept.get(n.text) : null;
  if (n?.k !== 'bin' || !['+', '-', '*', '/'].includes(n.op)) return null;
  const l = numberOf(n.l, kept), r = numberOf(n.r, kept);
  if (l === null || r === null || n.op === '/' && r === 0) return null;
  return n.op === '+' ? l + r : n.op === '-' ? l - r : n.op === '*' ? l * r : l / r;
}
function checkedBy(body) {
  const kept = new Map(body.filter(s => s.k === 'keep').map(s => [s.text, numberOf(s.e, new Map())]).filter(([, v]) => v !== null));
  const people = e => { const c = unwrap(e); return c?.k === 'call' && c.text === 'packs needed' && c.args?.length === 1 ? numberOf(c.args[0], kept) : null; };
  const examples = [];
  let expects = 0, calls = 0;
  for (const t of body.filter(s => s.k === 'test')) for (const x of t.body ?? []) {
    if (x.k !== 'expect') continue;
    expects++;
    if (contains(x, n => n.k === 'call' && n.text === 'packs needed')) calls++;
    const cmp = x.mode === 'be' ? x.check : x.e;
    if (cmp?.k !== 'cmp' || cmp.op !== '==') continue;
    const [l, r] = x.mode === 'be' ? [x.e, cmp.r] : [cmp.l, cmp.r];
    for (const [call, answer] of [[l, r], [r, l]]) {
      const n = people(call), packs = numberOf(answer, kept);
      if (n !== null && packs !== null) { examples.push({ people: n, packs, line: x.line, test: t.title }); break; }
    }
  }
  return { examples, expects, calls };
}
const peopleWords = n => `${n} ${n === 1 ? 'person' : 'people'}`;
// The first failing test, in the learner's terms: its name, its line, and (for an example) the answer the rule gave.
function firstFailure(output, checked, source) {
  const m = /^FAIL {2}(.*) \([^()]*, line \d+\)\n\s+[^\n]*?, line (\d+): ([^\n]*)/m.exec(output);
  if (!m) return 'A test failed: the actual answer differs from the expected answer. Check the Expect line.';
  const line = Number(m[2]), example = checked.examples.find(x => x.line === line);
  let why = m[3].replace(/\s*\[TC\d+\]\s*$/, '');
  if (example && Number.isInteger(example.people) && Math.abs(example.people) <= 100000) {
    const probe = runInProcess({ entry: compileCore(source + `\nSay packs needed with (${example.people})\n`, { file }), cwd: '.', steps: 1000 });
    if (probe.status === 0) why = `packs needed with ${example.people} gives ${probe.stdout.trimEnd().split('\n').at(-1)}, and the test expects ${example.packs}.`;
  }
  return `The test “${m[1]}” failed on line ${line}. ${why} Correct the rule or the expected answer, then run it again.`;
}
// The lesson's explanation describes the lesson's own answer line by line. Code that passes the checks another way
// is complete too, but the explanation is then about the lesson's version, and says so.
const codeLines = text => text.split('\n').map(l => l.trimEnd()).filter(l => l.trim() && !l.trim().startsWith('#')).join('\n');
// A line that starts with another word Thunder takes ("print" for Say): [what was written, the lesson's word].
function otherWord(lesson, source) {
  const first = text => codeLines(text).split('\n').map(l => /^\s*([A-Za-z]+)/.exec(l)?.[1] ?? '');
  const mine = first(source), theirs = first(lesson.solution);
  const at = mine.length === theirs.length ? mine.findIndex((w, i) => w && theirs[i] && w !== theirs[i]) : -1;
  return at < 0 ? null : [mine[at], theirs[at]];
}
const explained = (lesson, source) => {
  if (codeLines(source) === codeLines(lesson.solution)) return lesson.explanation;
  const word = otherWord(lesson, source);
  return `${word ? `You wrote “${word[0]}” where the lesson writes “${word[1]}”. Thunder takes both, and they do the same thing.` : `Your code passes this lesson's checks in its own way.`} In the lesson's version: ${lesson.explanation}`;
};
// What separates the displayed result from the one the task asks for. It names the kind of difference (capital
// letters, punctuation, spaces, the number of lines) and never spells out the result that is wanted.
const startingOutput = new Map();
function outputGap(lesson, actual) {
  if (!startingOutput.has(lesson.id)) startingOutput.set(lesson.id, runInProcess({ entry: compileCore(lesson.source, { file }), cwd: '.', steps: 1000 }).stdout.trimEnd());
  const want = lesson.expected, shown = `“${actual.slice(0, 80)}”`;
  if (!actual) return 'The program displayed nothing.';
  if (actual === startingOutput.get(lesson.id)) return `The program still displays ${shown}, as it did before the change.`;
  const lines = t => t.split('\n').length;
  if (lines(actual) !== lines(want)) return `The program displayed ${lines(actual)} lines, and the task asks for ${lines(want)}.`;
  const only = what => `The program displayed ${shown}, which differs from what the task asks for only in ${what}`;
  if (actual.toLowerCase() === want.toLowerCase()) return only('capital letters: a capital letter and a small letter are different characters.');
  const bare = t => t.replace(/[^\p{L}\p{N}\s]/gu, '');
  if (bare(actual) === bare(want)) return only('punctuation: a mark is added or missing.');
  if (actual.replace(/\s/g, '') === want.replace(/\s/g, '')) return only('spaces: a space is added or missing.');
  return `The program displayed ${shown}, which is not what the task asks for.`;
}
// Tests that pass without the example the lesson asks for: say what they did check.
function notTheExample(checked) {
  const ask = `This lesson asks for ${peopleWords(ASKED.people)}: write the Expect line for packs needed with ${ASKED.people}, with the answer you expect.`;
  const [x] = checked.examples;
  if (x) return `Your test passes: it checks ${peopleWords(x.people)} and expects ${x.packs}. ${ask}`;
  if (!checked.calls) return `Your test passes, but it does not run packs needed, so the rule was not checked. ${ask}`;
  return `Your test passes, but it does not state the exact answer for ${peopleWords(ASKED.people)}. ${ask}`;
}

export function beginnerJob({ lessonId, source }) {
  const lesson = lessons.find(l => l.id === lessonId);
  if (!lesson) return { ok: false, complete: false, problem: friendlyProblem('Choose a lesson before running code.') };
  if (typeof source !== 'string' || source.length > 4000) return { ok: false, complete: false, problem: friendlyProblem('Keep this lesson under 4,000 characters. Your code is kept.') };
  const r = compileCore(source, { file });
  if (!r.ok) return { ok: false, complete: false, problem: friendlyProblem(r.diagnostics.find(d => d.severity !== 'warning'), source) };
  const body = parseCore(source, { file }).body;
  const outside = outsideLesson(body, source);
  if (outside) return { ok: false, complete: false, problem: { message: `${outside.line ? `Line ${outside.line}: ` : ''}“${outside.word}” ${outside.reason}`, hint: 'These lessons run a small part of Thunder on this device. Use the working app workshop for a larger program. Your code is kept.', line: outside.line, code: null, excerpt: outside.line ? source.split('\n')[outside.line - 1] ?? '' : '' } };
  const out = runInProcess({ entry: r, cwd: '.', steps: 1000 });
  if (out.status !== 0) return { ok: false, complete: false, output: out.stdout, problem: friendlyProblem(out.stderr || 'The program stopped.', source) };
  const checks = testInProcess({ results: [{ ...r, file, module: 'lesson', kind: 'src' }], cwd: '.', steps: 1000 });
  const count = r.info.tests.length;
  const testsPassed = count > 0 && checks.status === 0;
  const ruleWorks = !['rule', 'test'].includes(lesson.id) || [0, 2, 10].every(n => {
    const probe = runInProcess({ entry: compileCore(source + `\nSay packs needed with ${n}\n`, { file }), cwd: '.', steps: 1000 });
    return probe.status === 0 && probe.stdout.trimEnd().split('\n').at(-1) === String(n / 2);
  });
  const concept = usesConcept(lesson.id, body);
  const cases = concept ? checkExamples(lesson.id, r) : [];
  const missed = cases.find(c => !c.passed);
  // A lesson is complete only when nothing the learner ran disagrees with it: a failing test of their own withholds
  // completion in every lesson, and the test lesson also needs the example it asks for among the passing ones.
  const testsFailed = count > 0 && !testsPassed;
  const checked = checkedBy(body);
  const asked = lesson.id !== 'test' || testsPassed && checked.examples.some(x => x.people === ASKED.people && x.packs === ASKED.packs);
  const complete = !missed && !testsFailed && ruleWorks && concept && asked && (lesson.id === 'test' || out.stdout.trimEnd() === lesson.expected);
  const mismatch = missed && (missed.actual === null
    ? `The program stopped with ${missed.name} at ${missed.value}.`
    : `With ${missed.name} at ${missed.value}, the program displayed ${missed.actual ? '“' + missed.actual.slice(0, 80) + '”' : 'nothing'}. The lesson expects “${missed.expected}”.`);
  const feedback = testsFailed ? firstFailure(checks.stdout, checked, source)
    : missed ? `${mismatch} ${examples[lesson.id].hint}`
    : complete ? explained(lesson, source)
    : lesson.id === 'test' && !count ? `There is no Test in this code, so nothing was checked. Write a Test with an Expect line, or use Start this lesson again to get the starting code back.`
    : lesson.id === 'test' && testsPassed && ruleWorks && !asked ? notTheExample(checked)
    : concept && !ruleWorks ? 'packs needed no longer gives half the people: 10 people should need 5 packs. Put the rule back to people / 2, then run it again.'
    : lesson.id === 'test' ? `The program ran. Now finish the change: ${lesson.task}`
    : out.stdout.trimEnd() === lesson.expected ? `The program displays what the task asks for, but not in the way this lesson teaches. ${lesson.hint}`
    : `${outputGap(lesson, out.stdout.trimEnd())} ${lesson.task}`;
  return { ok: true, complete, ...(cases.length ? { cases } : {}), output: out.stdout.trimEnd(), tests: count ? { passed: testsPassed, output: checks.stdout, error: checks.stderr } : null, feedback };
}
export function restoreBeginner(raw) {
  try {
    if (!raw || raw.length > 32000) return null;
    const data = JSON.parse(raw);
    if (data.version !== BEGINNER_VERSION || !data.drafts || typeof data.drafts !== 'object') return null;
    const drafts = Object.fromEntries(lessons.filter(l => typeof data.drafts[l.id] === 'string' && data.drafts[l.id].length <= 4000).map(l => [l.id, data.drafts[l.id]]));
    return { version: BEGINNER_VERSION, lessonId: lessons.some(l => l.id === data.lessonId) ? data.lessonId : lessons[0].id, drafts };
  } catch { return null; }
}
