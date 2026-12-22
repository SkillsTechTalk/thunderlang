// The page and executable checks use this same catalog. Inputs are Thunder values, not guessed placeholders.
/** @type {Array<{id: string; label: string; file: string; calls: Record<string, string[]>; expected?: string}>} */
export const PLAYGROUND_EXAMPLES = [
  { id: 'invoice', label: 'An invoice with exact money', file: 'examples/core/invoice.thunder', calls: { 'total invoice': ['[$100, $150]', '7%'] }, expected: '$240.75' },
  { id: 'hello', label: 'Hello, world', file: 'examples/core/hello.thunder', calls: {} },
  { id: 'refund', label: 'A refund rule', file: 'thunderbench/programs/refund.thunder', calls: { 'decide refund': ['100', '12', 'no'] }, expected: 'approve' },
  { id: 'shipping', label: 'Shipping cost', file: 'thunderbench/programs/shipping.thunder', calls: { 'calculate shipping': ['6', 'no'] }, expected: '10' },
  { id: 'discount', label: 'A discount, records, and tests', file: 'examples/core/discount.thunder', calls: { 'calculate discount': ['150', 'yes'] }, expected: '30' },
  { id: 'grades', label: 'Grades from a list of scores', file: 'thunderbench/programs/grades.thunder', calls: { grade: ['[85, 90, -1]'] }, expected: 'B' },
  { id: 'copies', label: 'Copies, the same list, and at index', file: 'examples/core/copies.thunder', calls: { 'first changed': ['[[1, 2], [3, 4]]'] }, expected: '9 1' },
  { id: 'journal', label: 'A trading journal with tests', file: 'examples/core/trading-journal.thunder', calls: { 'calculate profit': ['a Trade with symbol "ACME" and quantity 10 and buy price $20 and sell price $40'] }, expected: '$200.00' },
];
