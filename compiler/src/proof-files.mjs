// The questions behind a proof, as files anyone can check without Thunder (thunder prove … --questions <folder>).
//
//   01-keeps.smt2     the exact text Z3 was asked, with the answer it gave: run it again with any SMT-LIB solver
//   Proofs.lean       the same questions as Lean theorems. Lean's `omega` finds a proof, and Lean's small kernel checks it,
//                     so a mistake in Z3 can't pass as a proof. Nothing is assumed there (no sorry, no axiom of ours).
//
// Both check the arithmetic. Neither checks Thunder's reading of the program, which made the questions. Pure.

const MOST = 200000; // characters in one theorem

/** One yes-or-no term as a Lean proposition, or one number as a Lean Int. A yes/no input is a number here: yes is 1. */
function lean(term, names) {
  let size = 0;
  const say = (text) => { size += text.length; if (size > MOST * 4) throw new RangeError('too long'); return text; };
  const name = (t) => { if (!names.has(t.id)) names.set(t.id, `v${names.size}`); return names.get(t.id); };
  const isProp = (t) => t.op === 'bool' || ['not', 'and', 'or', '=', '<', '<='].includes(t.op) || (t.op === 'var' && t.sort === 'Bool') || (t.op === 'ite' && isProp(t.a[1]));
  const go = (t) => {
    const a = (t.a ?? []).map(go);
    switch (t.op) {
      case 'int': return say(t.v < 0n ? `(${t.v})` : `${t.v}`);
      case 'bool': return t.v ? '((0 : Int) = 0)' : '((0 : Int) = 1)'; // (omega passes over a bare True or False)
      case 'var': return say(t.sort === 'Bool' ? `(${name(t)} = 1)` : name(t));
      case 'not': return say(`¬${a[0]}`.replace(/^¬([^(].*)$/, '¬($1)'));
      case 'and': return say(`(${a.join(' ∧ ')})`);
      case 'or': return say(`(${a.join(' ∨ ')})`);
      case '=': return say(isProp(t.a[0]) ? `(${a[0]} ↔ ${a[1]})` : `(${a[0]} = ${a[1]})`);
      case '<': return say(`(${a[0]} < ${a[1]})`);
      case '<=': return say(`(${a[0]} ≤ ${a[1]})`);
      case '+': case '-': case '*': return say(`(${a.join(` ${t.op} `)})`);
      case 'div': return say(`(${a[0]} / ${a[1]})`); // (Lean's / on Int rounds down for a divisor above 0, as SMT-LIB's div does)
      case 'ite': return say(isProp(t) ? `((${a[0]} ∧ ${a[1]}) ∨ (¬${a[0]} ∧ ${a[2]}))` : `(if ${a[0]} then ${a[1]} else ${a[2]})`);
      default: throw new RangeError(`no ${t.op} in Lean`);
    }
  };
  return go(term);
}

/**
 * questions: [{ name, answer: 'no' | 'yes' | 'unknown', text, terms }] (kept by proveClaims). Gives { files: [{ name, text }],
 * theorems, left: [{ name, why }] }. Only a question Z3 answered "no" (nothing breaks it) is something to prove.
 */
export function proofFiles(questions, { about = 'a Thunder rule' } = {}) {
  const files = [], left = [], theorems = [], width = String(questions.length).length;
  const oneLine = (s) => String(s).replace(/[\r\n]+/g, ' ').replace(/-\/|\/-/g, '- /');
  questions.forEach((q, i) => {
    const no = String(i + 1).padStart(Math.max(2, width), '0'), kind = q.name.replace(/^line \d+: /, '').split(/[\s"]/)[0].toLowerCase().replace(/[^a-z0-9-]/g, '') || 'question';
    files.push({ name: `${no}-${kind}.smt2`, text: `; ${oneLine(q.name)}\n; Z3 answered: ${q.answer === 'no' ? 'unsat (no values break it)' : q.answer === 'yes' ? 'sat (some values do)' : 'unknown'}\n${q.text}` });
    if (q.answer !== 'no') { left.push({ name: q.name, why: q.answer === 'yes' ? 'some values break it, so there is nothing to prove' : 'it was not settled' }); return; }
    try {
      const names = new Map(), all = q.terms.map((t) => lean(t, names)).join(' ∧\n    ');
      if (all.length > MOST) throw new RangeError('too long');
      theorems.push(`/-- ${oneLine(q.name)} -/\ntheorem question_${no}${names.size ? ` (${[...names.values()].join(' ')} : Int)` : ''} : ¬(\n    ${all}) := by\n  omega\n`);
    } catch (e) { if (!(e instanceof RangeError)) throw e; left.push({ name: q.name, why: `it can't be written as a Lean theorem here: ${e.message}` }); }
  });
  if (theorems.length) {
    files.push({ name: 'Proofs.lean', text: `/-\n  What Z3 was asked about ${oneLine(about)}, for Lean to prove on its own. No library is needed: lean Proofs.lean\n  It says nothing, and ends with 0, when every theorem is proved. Each one says: no values break this.\n  Amounts are whole numbers at a fixed scale ($1.50 is 150). A yes/no value is a number, and 1 means yes.\n  This checks the arithmetic. It does not check how Thunder turned the program into these questions.\n-/\n\n${theorems.join('\n')}` });
  }
  return { files, theorems: theorems.length, left };
}
