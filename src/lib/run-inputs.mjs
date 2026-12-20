// One decision run on values a person typed (the mission lab). A number or money input is read by the site's one
// amount reader first: what it cannot read gets no answer, only the reason, and what it can read ("1,000", "$250")
// reaches the rules as that number.
import { evaluateDecision } from "../../compiler/src/runtime.mjs";
import { inferInputTypes } from "../../compiler/src/target-types.mjs";
import { readAmount } from "./amount.mjs";

/** @returns {{ run: object } | { decision: string, notRead: { input: string, typed: string, why: string }[] }} */
export function runDecision(dec, inputs, ast) {
  const values = { ...inputs };
  const notRead = [];
  for (const [name, type] of Object.entries(inferInputTypes(ast || {}, dec))) {
    if ((type !== "number" && type !== "money") || typeof values[name] !== "string") continue;
    const read = readAmount(values[name], { money: type === "money" });
    if (read.ok) values[name] = read.value;
    else notRead.push({ input: name, typed: values[name], why: read.why });
  }
  return notRead.length ? { decision: dec.name, notRead } : { run: evaluateDecision(dec, values, { ast }) };
}
