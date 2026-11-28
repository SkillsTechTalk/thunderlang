export const TEMPLATE_SCHEMA: 'thunder-template-v1';
export interface ThunderTemplateField {
  /** The field's name in the data definition. */
  name: string;
  /** Its kind in words: "money", "list of Tree". */
  kind: string;
  /** The value the template takes it out into ("left", or "tree left" when the field's own name is taken). */
  local: string;
  /** How it leads back to the same data type: the function calls itself for it. */
  recursion: 'self' | 'list of self' | null;
}
export interface ThunderTemplate {
  schema: 'thunder-template-v1';
  ok: true;
  type: { name: string; text: string; form: 'atomic' | 'compound' | 'alternatives'; recursive: boolean };
  function: { name: string; input: string; gives: string | null };
  /** One per alternative (alternatives), or one with alternative null (compound and atomic). */
  cases: Array<{ alternative: string | null; fields: ThunderTemplateField[] }>;
  /** Other data types its fields use; each has a template of its own. */
  related: string[];
  /** The function, in Thunder, ending in a newline. */
  text: string;
  /** Added to the file, is it a draft whose only problems are holes? Lines are the template's own (1 = "To …:"). */
  check: { draft: boolean; holes: number; problems: Array<{ line: number; code: string; message: string }> };
}
export interface ThunderTemplateMissing { schema: 'thunder-template-v1'; ok: false; problem: string; known: string[] }
/**
 * The Design Recipe's template step: the shape of a function that takes `type` (a data type in `source`, or number,
 * whole number, text, money, yes/no, date), with holes for the answers. Deterministic.
 */
export function templateOf(source: string, type: string, options?: { name?: string | null; gives?: string | null; file?: string }): ThunderTemplate | ThunderTemplateMissing;
