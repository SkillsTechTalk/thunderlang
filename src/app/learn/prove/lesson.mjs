// "Break a rule": the first five minutes. Read a small rule, say what it answers, change one word, and see the input
// that shows the difference. This file is what the page says; check.mjs runs it. compiler/test/learn-prove.test.mjs
// runs every step, so nothing here can promise something that does not happen.
const claimsFile = (rule, file, claims) => ({ schema: 'thunder-claims-v1', rule: { file, name: rule }, claims });

export const RULES = [
  {
    id: 'refund', title: 'A refund', file: 'Refund.thunder',
    story: 'A shop approves small refunds by itself. Anything else goes to a person.',
    source: `To refund with amount as money and days as whole number:
  Give "approve" when amount is between $0 and $100 and days is between 0 and 30
  Give "review"
`,
    claims: claimsFile('refund', 'Refund.thunder', [
      { id: 'REFUND-1', says: 'Only eligible requests are approved', when: 'answer is "approve"', then: 'amount is between $0 and $100 and days is between 0 and 30' },
      { id: 'REFUND-2', says: 'Every eligible request is approved', when: 'amount is between $0 and $100 and days is between 0 and 30', then: 'answer is "approve"' },
    ]),
    ask: { question: 'Someone asks for exactly $100, on day 10. What does the rule give?', values: { amount: '100', days: '10' }, choices: ['approve', 'review'], right: 'approve', why: '“Between $0 and $100” includes $100 itself.' },
    changes: [
      { id: 'limit', label: 'Leave out $100 itself', find: 'amount is between $0 and $100', replace: 'amount is at least $0 and amount is less than $100', breaks: ['REFUND-2'], means: 'Nothing wrong is approved, so the first promise still holds. But someone asking for exactly $100 is now turned away.' },
      { id: 'days', label: 'Change “and” to “or”', find: '$100 and days', replace: '$100 or days', breaks: ['REFUND-1'], means: 'One right answer is now enough, so a late request or a large one is approved.' },
    ],
  },
  {
    id: 'export', title: 'Exporting data', file: 'Export.thunder',
    story: 'An administrator may export their own organization’s data, and nobody else’s.',
    source: `To export data with admin as yes or no and same org as yes or no:
  Give "allow" when admin and same org
  Give "deny"
`,
    claims: claimsFile('export data', 'Export.thunder', [
      { id: 'EXPORT-1', says: 'Nobody exports another organization’s data', never: 'answer is "allow" and not same org' },
      { id: 'EXPORT-2', says: 'Only administrators export', when: 'answer is "allow"', then: 'admin' },
      { id: 'EXPORT-3', says: 'An administrator can export their own', when: 'admin and same org', then: 'answer is "allow"' },
    ]),
    ask: { question: 'An administrator of another organization asks. What does the rule give?', values: { admin: true, 'same org': false }, choices: ['allow', 'deny'], right: 'deny', why: 'Both have to be true: an administrator, and the same organization.' },
    changes: [
      { id: 'or', label: 'Change “and” to “or”', find: 'when admin and same org', replace: 'when admin or same org', breaks: ['EXPORT-1', 'EXPORT-2'], means: 'An administrator of another organization is now let in, and so is anyone from the same one.' },
      { id: 'drop', label: 'Forget the organization', find: 'when admin and same org', replace: 'when admin', breaks: ['EXPORT-1'], means: 'Every administrator is let in, whichever organization they are from.' },
    ],
  },
];

/** The rule with one change made (or as it was, for null). */
export const changed = (rule, change) => (change ? rule.source.replace(change.find, change.replace) : rule.source);

// ── The second lesson: a new outcome ────────────────────────────────────────────────────────────────────────────────
export const PAYMENT = {
  source: `A Payment is one of:
  Successful with amount as money
  Declined with reason as text

To describe with payment as Payment:
  Depending on payment:
    Successful:
      Give "Paid {payment's amount}"
    Declined:
      Give "Not paid: {payment's reason}"
`,
  outcome: { find: '  Declined with reason as text\n', replace: '  Declined with reason as text\n  Pending\n' },
  answer: { find: '      Give "Not paid: {payment\'s reason}"\n', replace: '      Give "Not paid: {payment\'s reason}"\n    Pending:\n      Give "Waiting for the bank"\n' },
};
