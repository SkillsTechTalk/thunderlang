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
  const complete = !missed && ruleWorks && concept && (lesson.id === 'test' ? testsPassed : out.stdout.trimEnd() === lesson.expected);
  const mismatch = missed && (missed.actual === null
    ? `The program stopped with ${missed.name} at ${missed.value}.`
    : `With ${missed.name} at ${missed.value}, the program displayed ${missed.actual ? '“' + missed.actual.slice(0, 80) + '”' : 'nothing'}. The lesson expects “${missed.expected}”.`);
  return { ok: true, complete, ...(cases.length ? { cases } : {}), output: out.stdout.trimEnd(), tests: count ? { passed: testsPassed, output: checks.stdout, error: checks.stderr } : null,
    feedback: missed ? `${mismatch} ${examples[lesson.id].hint}` : complete ? lesson.explanation : count && !testsPassed ? 'The example failed: the actual answer differs from the expected answer. Check the Expect line.' : `The program ran. Now finish the change: ${lesson.task}` };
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
