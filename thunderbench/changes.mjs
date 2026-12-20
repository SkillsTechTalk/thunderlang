// Changes to small rules, each with what is true of it: does the program answer differently for some input, or not?
// The truth comes from running both versions on `tries` (run.mjs checks that first), never from what Thunder says.
//
// version: raise it when a case is added or changed, so results are compared like with like.
// held: cases not looked at while the review was being worked on. Their first result is in results/first-held-out.json.

export const CHANGES_VERSION = 1;
const py = (body, sig = 'amount: int, member: bool') => `def rule(${sig}):\n${body.split('\n').map((l) => `    ${l}`).join('\n')}\n`;
const grid = (...lists) => lists.reduce((all, l) => all.flatMap((a) => l.map((x) => [...a, x])), [[]]);
const AM = grid([-1, 0, 1, 49, 50, 51, 99, 100, 101], [true, false]);
const A = grid([-1, 0, 1, 49, 50, 51, 99, 100, 101]);

export const CHANGES = [
  // ── answers differently ──
  { id: 'limit-strict', family: 'limits', before: py('if amount <= 100 and member:\n    return "free"\nreturn "paid"'), after: py('if amount < 100 and member:\n    return "free"\nreturn "paid"'), tries: AM },
  { id: 'limit-moved', family: 'limits', before: py('if amount >= 50:\n    return 10\nreturn 0'), after: py('if amount >= 51:\n    return 10\nreturn 0'), tries: AM },
  { id: 'and-to-or', family: 'permissions', before: py('if admin and same_org:\n    return "allow"\nreturn "deny"', 'admin: bool, same_org: bool'), after: py('if admin or same_org:\n    return "allow"\nreturn "deny"', 'admin: bool, same_org: bool'), tries: grid([true, false], [true, false]) },
  { id: 'check-dropped', family: 'permissions', before: py('if not active:\n    return "deny"\nif role == "admin":\n    return "allow"\nreturn "deny"', 'role: str, active: bool'), after: py('if role == "admin":\n    return "allow"\nreturn "deny"', 'role: str, active: bool'), tries: grid(['admin', 'user', ''], [true, false]) },
  { id: 'order-of-rules', family: 'order', before: py('if amount > 50:\n    return "large"\nif member:\n    return "member"\nreturn "small"'), after: py('if member:\n    return "member"\nif amount > 50:\n    return "large"\nreturn "small"'), tries: AM },
  { id: 'constant-changed', family: 'constants', before: `LIMIT = 100\n\n${py('if amount > LIMIT:\n    return "review"\nreturn "ok"', 'amount: int')}`, after: `LIMIT = 99\n\n${py('if amount > LIMIT:\n    return "review"\nreturn "ok"', 'amount: int')}`, tries: A },
  { id: 'fee-changed', family: 'money', before: py('if amount > 100:\n    return amount + 5\nreturn amount', 'amount: int'), after: py('if amount > 100:\n    return amount + 6\nreturn amount', 'amount: int'), tries: A },
  { id: 'credit-short', family: 'money', before: py('if amount <= 0 or amount > sender:\n    return recipient\nreturn recipient + amount', 'amount: int, sender: int, recipient: int'), after: py('if amount <= 0 or amount > sender:\n    return recipient\nreturn recipient + amount - 1', 'amount: int, sender: int, recipient: int'), tries: grid([-1, 0, 1, 10], [0, 10], [0, 5]) },
  { id: 'negation-lost', family: 'permissions', held: true, before: py('if not locked and amount <= 100:\n    return "pay"\nreturn "hold"', 'amount: int, locked: bool'), after: py('if locked and amount <= 100:\n    return "pay"\nreturn "hold"', 'amount: int, locked: bool'), tries: AM },
  { id: 'state-skipped', family: 'states', held: true, before: py('if state == "paid":\n    return "ship"\nif state == "new":\n    return "wait"\nreturn "stop"', 'state: str'), after: py('if state == "paid" or state == "new":\n    return "ship"\nreturn "stop"', 'state: str'), tries: grid(['paid', 'new', 'shipped', '']) },
  { id: 'else-answer', family: 'states', held: true, before: py('if amount > 100:\n    return "review"\nelse:\n    return "approve"', 'amount: int'), after: py('if amount > 100:\n    return "review"\nelse:\n    return "hold"', 'amount: int'), tries: A },
  { id: 'range-opened', family: 'limits', held: true, before: py('if 0 <= amount <= 100:\n    return "ok"\nreturn "no"', 'amount: int'), after: py('if amount <= 100:\n    return "ok"\nreturn "no"', 'amount: int'), tries: A },
  { id: 'caller-sees-it', family: 'other files', held: true, path: 'fees.py', before: 'def fee(amount):\n    if amount >= 50:\n        return 0\n    return 5\n', after: 'def fee(amount):\n    if amount >= 50:\n        return 1\n    return 5\n', also: [{ path: 'rule.py', source: 'from fees import fee\n\ndef rule(amount):\n    return amount + fee(amount)\n' }], run: 'rule', tries: A },
  // ── answers the same ──
  { id: 'local-renamed', family: 'names', same: true, before: py('total = amount + 5\nreturn total', 'amount: int'), after: py('with_fee = amount + 5\nreturn with_fee', 'amount: int'), tries: A },
  { id: 'comment-added', family: 'layout', same: true, before: py('if amount > 100:\n    return "review"\nreturn "ok"', 'amount: int'), after: py('# large amounts are looked at by a person\nif amount > 100:\n    return "review"\n\nreturn "ok"', 'amount: int'), tries: A },
  { id: 'and-turned-around', family: 'same condition', same: true, before: py('if amount > 100 and member:\n    return "a"\nreturn "b"'), after: py('if member and amount > 100:\n    return "a"\nreturn "b"'), tries: AM },
  { id: 'comparison-flipped', family: 'same condition', same: true, before: py('if amount > 100:\n    return "a"\nreturn "b"', 'amount: int'), after: py('if 100 < amount:\n    return "a"\nreturn "b"', 'amount: int'), tries: A },
  { id: 'constant-named', family: 'constants', same: true, before: py('if amount > 100:\n    return "review"\nreturn "ok"', 'amount: int'), after: `LIMIT = 100\n\n${py('if amount > LIMIT:\n    return "review"\nreturn "ok"', 'amount: int')}`, tries: A },
  { id: 'whole-number-limit', family: 'same condition', same: true, before: py('if amount > 100:\n    return "a"\nreturn "b"', 'amount: int'), after: py('if amount >= 101:\n    return "a"\nreturn "b"', 'amount: int'), tries: A },
  { id: 'else-removed', family: 'layout', same: true, held: true, before: py('if amount > 100:\n    return "a"\nelse:\n    return "b"', 'amount: int'), after: py('if amount > 100:\n    return "a"\nreturn "b"', 'amount: int'), tries: A },
  { id: 'not-moved-in', family: 'same condition', same: true, held: true, before: py('if not (amount > 100 and member):\n    return "a"\nreturn "b"'), after: py('if amount <= 100 or not member:\n    return "a"\nreturn "b"'), tries: AM },
  { id: 'branches-swapped', family: 'order', same: true, held: true, before: py('if amount > 100:\n    return "a"\nreturn "b"', 'amount: int'), after: py('if amount <= 100:\n    return "b"\nreturn "a"', 'amount: int'), tries: A },
  { id: 'two-ifs-joined', family: 'order', same: true, held: true, before: py('if amount > 100:\n    return "a"\nif member:\n    return "a"\nreturn "b"'), after: py('if amount > 100 or member:\n    return "a"\nreturn "b"'), tries: AM },
  { id: 'helper-added', family: 'other files', same: true, held: true, before: py('if amount > 100:\n    return "a"\nreturn "b"', 'amount: int'), after: `def is_large(amount: int) -> bool:\n    return amount > 100\n\n${py('if is_large(amount):\n    return "a"\nreturn "b"', 'amount: int')}`, tries: A },
];

/** Claims about rules, each with what is true. `level`: what Z3 may say; never Proven for one that is not true. */
const claim = (rule, when, then, more = {}) => ({ schema: 'thunder-claims-v1', rule: { file: 'rule.thunder', name: rule }, ...more, claims: [{ id: 'C', says: 'the claim', ...(when ? { when } : {}), then }] });
const REFUND = 'To refund with amount as money and days as whole number:\n  Give "approve" when amount is between $0 and $100 and days is between 0 and 30\n  Give "review"\n';
export const CLAIMS = [
  { id: 'true-both-ways', kind: 'valid', source: REFUND, set: claim('refund', 'amount is between $0 and $100 and days is between 0 and 30', 'answer is "approve"'), want: 'proven' },
  { id: 'true-one-way', kind: 'valid', source: REFUND, set: claim('refund', 'answer is "approve"', 'amount is at most $100'), want: 'proven' },
  { id: 'off-by-a-cent', kind: 'invalid', source: REFUND.replace('between $0 and $100', 'between $0 and $99.99'), set: claim('refund', 'amount is between $0 and $100 and days is between 0 and 30', 'answer is "approve"'), want: 'violated' },
  { id: 'only-far-away', kind: 'invalid', source: 'To fee with n1 as whole number:\n  Give 1 when n1 is 918273645\n  Give 0\n', set: claim('fee', null, 'answer is 0'), want: 'violated' },
  { id: 'given-contradicts', kind: 'contradictory', source: REFUND, set: claim('refund', null, 'answer is "approve"', { given: ['amount is more than $5', 'amount is less than $5'] }), want: 'unverified' },
  { id: 'never-reached', kind: 'contradictory', source: REFUND, set: claim('refund', 'answer is "reject"', 'amount is $0'), want: 'unverified' },
  { id: 'true-of-anything', kind: 'contradictory', source: REFUND, set: claim('refund', 'amount is $5', 'amount is $5'), want: 'unverified' },
  { id: 'a-loop', kind: 'unsupported', source: 'To total with n1 as whole number:\n  Set t1 to 0\n  Repeat 3 times:\n    Increase t1 by n1\n  Give t1\n', set: claim('total', 'n1 is 1', 'answer is 3'), want: 'unverified' },
  { id: 'two-inputs-multiplied', kind: 'unsupported', source: 'To area with n1 as whole number and n2 as whole number:\n  Give n1 * n2\n', set: claim('area', 'n1 is 0', 'answer is 0'), want: 'unverified' },
  { id: 'too-slow', kind: 'timed out', source: REFUND, set: claim('refund', 'answer is "approve"', 'amount is at most $100'), slow: true, want: 'unverified' },
];

/** Wrong rewrites for the simplify step: each must be refused; the real ones must be accepted. `on`: a node of the rule's tree. */
export const FAULTS = [
  { id: 'at most becomes less than', rule: (e) => (e.k === 'cmp' && e.op === '<=' ? { ...e, op: '<' } : null) },
  { id: 'and becomes or', rule: (e) => (e.k === 'bin' && e.op === 'and' && !e.done ? { ...e, op: 'or', done: true } : null) },
  { id: 'a limit moves by one', rule: (e) => (e.k === 'num' && e.text === '10' ? { ...e, text: '11' } : null) },
  { id: 'not is dropped', rule: (e) => (e.k === 'not' ? e.e : null) },
];
export const SIMPLIFY = 'To refund with amount as money and days as whole number:\n  Give "approve" when not (amount is more than $100) and days is at most 10 * 3\n  Give "review"\n\nTo size with n1 as whole number:\n  Give "large" when not (not (n1 is at least 2 + 3)) or no\n  Give "small"\n';
