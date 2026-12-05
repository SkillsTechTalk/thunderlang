// Pasted code with no file name: the language Thunder reads it as. TypeScript says boolean and string too, so it
// must not be taken for Java or C# (the home page's refund example once read as "Java code").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectLanguage } from '../src/read.mjs';

test('short pasted snippets are read as their own language', () => {
  const cases = {
    typescript: [
      'export function refund(amount: number, withinWindow: boolean): string {\n  if (amount <= 100 && withinWindow) {\n    return "Approve";\n  }\n  return "Review";\n}\n',
      'function label(name?: string, admin: boolean = false) {\n  return admin ? "Admin" : name;\n}\n',
    ],
    java: ['public static String refund(double amount, boolean withinWindow) {\n  if (amount <= 100 && withinWindow) { return "Approve"; }\n  return "Review";\n}\n'],
    csharp: ['public static string Refund(decimal amount, bool withinWindow)\n{\n  if (amount <= 100m && withinWindow) return "Approve";\n  return "Review";\n}\n'],
    javascript: ['function refund(amount, withinWindow) {\n  if (amount <= 100 && withinWindow) return "Approve";\n  return "Review";\n}\n'],
    kotlin: ['fun refund(amount: Double, withinWindow: Boolean): String {\n  return if (amount <= 100 && withinWindow) "Approve" else "Review"\n}\n'],
    python: ['def refund(amount: float, within_window: bool) -> str:\n    if amount <= 100 and within_window:\n        return "Approve"\n    return "Review"\n'],
  };
  for (const [lang, list] of Object.entries(cases)) for (const src of list) assert.equal(detectLanguage(src), lang, src);
});
