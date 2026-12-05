// Readings (Thunder Text) in the terminal, colored like an editor. Every word's role comes from thunderTokens, the same
// roles OpenThunder and the site use; here each role is one of the terminal's own 16 colors, so it follows the person's
// theme (light or dark). Roles that mean passed and failed never appear in a reading, so green here is only an author's
// or program's own quoted words, as it already is for text in Thunder Core. Off whenever term.mjs turns color off.
import { useColor, paint } from './term.mjs';
import { thunderTokens } from './visual.mjs';

const CODE = { __proto__: null, structure: '1;35', question: '1;34', fact: '33', comparison: '95', amount: '93', outcome: '1;36', name: '32', failure: '1;33', unread: '2' };
const ansi = (code, s) => `\x1b[${code}m${s}\x1b[0m`;
const tokens = (line) => thunderTokens(line).map((t) => (t.role && t.text.trim() ? ansi(CODE[t.role] ?? '0', t.text) : t.text)).join('');
/** The colored tokens of `lead + text`, without the lead: exactly the words of `text`, however the line was understood. */
const after = (lead, text) => {
  let skip = lead.length;
  return thunderTokens(lead + text).map((t) => { const cut = Math.min(skip, t.text.length); skip -= cut; const rest = t.text.slice(cut); return rest && t.role && rest.trim() ? ansi(CODE[t.role] ?? '0', rest) : rest; }).join('');
};
const MARKS = { __proto__: null, '◆': '1;33', '■': '1;36', '▶': '1;36', '·': '2', '↻': '1;35', '→': '2' };

/** A paragraph of reading ("If …, the answer is A. Otherwise, the answer is B."), one sentence at a time. */
export const paintSentences = (text, on = useColor()) => (on
  ? String(text).split(/(?<=[.;])( +)(?=[A-Z])/).map((s) => (s.trim() ? after('  - ', s) : s)).join('')
  : String(text));

/** One line of a reading. */
export function paintReadingLine(line, on = useColor()) {
  if (!on || !line.trim()) return line;
  let m;
  // Titles ("Flow · Late fee"), the level's own question, and commands to type keep the terminal's usual look.
  if (/^[A-Z][^·]* · /.test(line) || /^(?:Next:|\s*thunder )/.test(line)) return paint(line, on);
  if ((m = line.match(/^(\s*)(yes|no)( →)$/))) return `${m[1]}${ansi(CODE.structure, m[2])}${ansi('2', m[3])}`;
  if ((m = line.match(/^(\s*)([◆■▶·↻→])( +)(.*)$/))) return `${m[1]}${ansi(MARKS[m[2]], m[2])}${m[3]}${m[2] === '■' && !/ when | otherwise/.test(m[4]) ? answer(m[4]) : m[2] === '◆' ? question(m[4]) : tokens(`  ${m[4]}`).slice(2)}`;
  if ((m = line.match(/^(\s*)(\d+\. )(If .+?)(, choose )([^.]+)(\.)$/))) return `${m[1]}${ansi('2', m[2])}${paintSentences(m[3], on)}${ansi(CODE.structure, m[4])}${ansi(CODE.outcome, m[5])}${m[6]}`;
  // What was tried: the mark keeps its meaning (✓ true, ✗ not true); the condition is colored as a condition.
  if ((m = line.match(/^(\s*)([✓✗])( )(.*?)(\s{2}\(.*\).*|, so not .*)?$/))) return `${m[1]}${ansi(m[2] === '✓' ? '32' : '31', m[2])}${m[3]}${after('  - If ', m[4])}${m[5] ? ansi(CODE.unread, m[5]) : ''}`;
  if ((m = line.match(/^(Answer:)( )(.*)$/))) return `${ansi(CODE.structure, m[1])}${m[2]}${ansi(CODE.outcome, m[3])}`;
  if ((m = line.match(/^(Otherwise choose)( )([^.]+)(\.)$/))) return `${ansi(CODE.structure, m[1])}${m[2]}${ansi(CODE.outcome, m[3])}${m[4]}`;
  if ((m = line.match(/^(Decision:|Inputs:|Purpose:)(\s+)(.*)$/))) return `${ansi(CODE.structure, m[1])}${m[2]}${m[1] === 'Decision:' ? ansi(CODE.question, m[3]) : m[1] === 'Inputs:' ? after('  Takes ', m[3]) : m[3]}`;
  // A sentence about the reading itself, not part of it: left plain.
  if (/^[A-Z].*\.$/.test(line) && !/^Otherwise,/.test(line)) return paint(line, on);
  if ((m = line.match(/^(\s*)([A-Z][A-Za-z' ]{1,18}:)(\s*)$/))) return `${m[1]}${ansi(CODE.structure, m[2])}${m[3]}`;
  return tokens(line);
}
const answer = (s) => { const m = s.match(/^(.*?)(\s+\(line \d+\))?$/); return `${ansi(CODE.outcome, m[1])}${m[2] ? ansi(CODE.unread, m[2]) : ''}`; };
const question = (s) => after('  - Ask: ', s);

/** A whole reading. */
export const paintReading = (text, on = useColor()) => (on ? String(text).split('\n').map((l) => paintReadingLine(l, on)).join('\n') : String(text));

/** The line that names one thing that was read: "[decision] shipping_tier  (line 26)". */
export const paintItemHead = (kind, name, where, on = useColor()) => (on ? `${ansi('2', `[${kind}]`)} ${ansi(CODE.question, name)}${ansi('2', where)}` : `[${kind}] ${name}${where}`);
/** Text that Thunder did not read, kept quiet. */
export const quiet = (s, on = useColor()) => (on ? ansi('2', s) : s);
