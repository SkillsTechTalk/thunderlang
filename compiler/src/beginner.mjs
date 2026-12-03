import lessons from './beginner/lessons.json' with { type: 'json' };
import { compileCore, parseCore } from './core/index.mjs';
import { runInProcess, testInProcess } from './core/engine-core.mjs';
import { friendlyProblem } from './friendly-problem.mjs';
export { CODE_MEANINGS, TOKEN_COLORS, meaningOf } from './code-meaning.mjs';
export { tokenizeLine } from './thunder-tokens.mjs';
export { friendlyProblem };
export const BEGINNER_LESSONS = lessons;
export const BEGINNER_VERSION = 1;
const file = 'lesson.thunder';
const keep = (body, name, value) => body.some(s => s.k === 'keep' && s.text === name && s.e?.k === 'num' && Number(s.e.text) === value);
const contains = (node, predicate) => !!node && typeof node === 'object' && (predicate(node) || Object.values(node).some(v => Array.isArray(v) ? v.some(n => contains(n, predicate)) : contains(v, predicate)));
function usesConcept(id, body) {
  if (id === 'keep') return keep(body, 'boxes', 5) && body.some(s => s.k === 'say' && contains(s.e, n => n.k === 'name' && n.text === 'boxes'));
  if (id === 'when') return keep(body, 'stock', 40) && body.some(s => s.k === 'if' && s.otherwise?.length && contains(s.branches, n => n.k === 'name' && n.text === 'stock'));
  if (id === 'rule' || id === 'test') return body.some(s => s.k === 'func' && s.text === 'packs needed' && s.params.length === 1 && contains(s.body, n => n.k === 'name' && n.text === 'people')) && (id === 'rule' ? body.some(s => s.k === 'say' && s.e?.k === 'call' && s.e.text === 'packs needed') : body.some(s => s.k === 'test' && contains(s, n => n.k === 'call' && n.text === 'packs needed')));
  return body.some(s => s.k === 'say' && s.e?.k === 'str');
}
export function beginnerJob({ lessonId, source }) {
  const lesson = lessons.find(l => l.id === lessonId);
  if (!lesson) return { ok: false, complete: false, problem: friendlyProblem('Choose a lesson before running code.') };
  if (typeof source !== 'string' || source.length > 4000) return { ok: false, complete: false, problem: friendlyProblem('Keep this lesson under 4,000 characters. Your code is kept.') };
  const r = compileCore(source, { file });
  if (!r.ok) return { ok: false, complete: false, problem: friendlyProblem(r.diagnostics.find(d => d.severity !== 'warning'), source) };
  const body = parseCore(source, { file }).body;
  // Intro lessons run only this small vocabulary on native devices. The app workshop supports the full language.
  // No loops, imports, endpoints, stores, huge literals, or recursive calls on the UI thread.
  const allowed = new Set(['keep','say','if','func','give','test','expect','num','str','name','bin','cmp','call','whole','paren']);
  const unsupported = contains(body, n => n.k && !allowed.has(n.k) || n.k === 'num' && Math.abs(Number(n.text)) > 100000 || n.k === 'bin' && !['+','-','*','/'].includes(n.op) || n.k === 'give' && contains(n.e, x => x.k === 'str') || n.k === 'keep' && n.e?.k !== 'num' || n.k === 'bin' && contains(n, x => x.k === 'str') || n.k === 'call' && n.text !== 'packs needed' || n.k === 'func' && (n.endpoint || n.text !== 'packs needed' || n.params.some(p => p.type?.k !== 'whole') || contains(n.body, x => x.k === 'call')));
  if (unsupported) return { ok: false, complete: false, problem: { message: 'This lesson runs small calculations, decisions, and rules.', hint: 'Keep to the lesson’s example here. Use the working app workshop for a larger program.', line: null, code: null, excerpt: '' } };
  const out = runInProcess({ entry: r, cwd: '.', steps: 1000 });
  if (out.status !== 0) return { ok: false, complete: false, output: out.stdout, problem: friendlyProblem(out.stderr || 'The program stopped.', source) };
  const checks = testInProcess({ results: [{ ...r, file, module: 'lesson', kind: 'src' }], cwd: '.', steps: 1000 });
  const count = r.info.tests.length;
  const testsPassed = count > 0 && checks.status === 0;
  const ruleWorks = !['rule', 'test'].includes(lesson.id) || [0, 2, 10].every(n => {
    const probe = runInProcess({ entry: compileCore(source + `\nSay packs needed with ${n}\n`, { file }), cwd: '.', steps: 1000 });
    return probe.status === 0 && probe.stdout.trimEnd().split('\n').at(-1) === String(n / 2);
  });
  const complete = ruleWorks && usesConcept(lesson.id, body) && (lesson.id === 'test' ? testsPassed : out.stdout.trimEnd() === lesson.expected);
  return { ok: true, complete, output: out.stdout.trimEnd(), tests: count ? { passed: testsPassed, output: checks.stdout, error: checks.stderr } : null,
    feedback: complete ? lesson.explanation : count && !testsPassed ? 'The example failed: the actual answer differs from the expected answer. Check the Expect line.' : `The program ran. Now finish the change: ${lesson.task}` };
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
