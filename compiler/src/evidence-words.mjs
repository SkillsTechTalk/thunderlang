// The five evidence words (roadmap 4.5). Everywhere Thunder tells a person how strongly something is checked, it
// uses one of these words, with this meaning, and says what the evidence was. Browser-safe, no dependencies.
//
//   Proven             holds for every possible input: checked exhaustively, or proved by a solver
//   Tested             passed on the cases that ran, and only on those
//   Partially checked  some parts are checked and passed; others are not checked yet (each is named)
//   Unverified         nothing checks it yet
//   Violated           a check failed: there is a case where it does not hold (the case is shown)
//
// The words are about evidence, not about how sure anyone feels. "Tested" never becomes "Proven" because there were
// many tests. Machine fields keep their own values (an obligation's status is still "verified" in JSON, for the
// tools that read it); each also carries `evidence`, one of the keys below, and people see the word.

export const EVIDENCE_LEVELS = ['proven', 'tested', 'partial', 'unverified', 'violated'];

export const EVIDENCE_WORDS = { __proto__: null,
  proven: { word: 'Proven', means: 'holds for every possible input: checked exhaustively, or proved by a solver' },
  tested: { word: 'Tested', means: 'passed on the cases that ran, and only on those' },
  partial: { word: 'Partially checked', means: 'some parts are checked and passed; others are not checked yet' },
  unverified: { word: 'Unverified', means: 'nothing checks it yet' },
  violated: { word: 'Violated', means: 'a check failed: there is a case where it does not hold' },
};

/** The word for a level ("Tested"), or null for a level that isn't one of the five. */
export function evidenceWord(level) {
  return EVIDENCE_WORDS[level]?.word ?? null;
}

/** "Tested: passed on the cases that ran, and only on those". */
export function evidenceMeaning(level) {
  const w = EVIDENCE_WORDS[level];
  return w ? `${w.word}: ${w.means}` : null;
}

/**
 * The level of something made of parts: a failed part makes it Violated; every part Proven makes it Proven; every
 * part checked makes it Tested; some checked and some not makes it Partially checked; nothing checked, Unverified.
 */
export function combineEvidence(levels) {
  const ls = [...levels].filter((l) => EVIDENCE_LEVELS.includes(l));
  if (!ls.length) return 'unverified';
  if (ls.includes('violated')) return 'violated';
  if (ls.every((l) => l === 'proven')) return 'proven';
  if (ls.every((l) => l === 'proven' || l === 'tested')) return 'tested';
  if (ls.every((l) => l === 'unverified')) return 'unverified';
  return 'partial';
}
