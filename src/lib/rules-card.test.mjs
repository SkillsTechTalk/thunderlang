// Run with: npm run site:test
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardFromReading, buildCardUrl, parseCardFragment } from "./rules-card.mjs";
import { encodeCode } from "./share-link.mjs";
import { readCode } from "../../compiler/src/read.mjs";

const CODE = 'def shipping_fee(total, is_member):\n    # SECRET_COMMENT\n    if is_member:\n        return 0\n    if total >= 50:\n        return 0\n    return 5\n';

test("a card holds the rule words, never the code", async () => {
  const card = cardFromReading(readCode(CODE, { language: "python" }));
  assert.equal(card.language, "python");
  assert.deepEqual(card.decisions[0].rules.map((r) => r.result), ["0", "0"]);
  assert.equal(card.decisions[0].otherwise, "5");
  const link = await buildCardUrl("https://thunderlang.dev", card);
  assert.ok(link.ok && link.url.startsWith("https://thunderlang.dev/rules#c="));
  assert.ok(!JSON.stringify(card).includes("SECRET_COMMENT") && !JSON.stringify(card).includes("def "));
  const back = await parseCardFragment(new URL(link.url).hash);
  assert.deepEqual(back, { ok: true, card });
});

test("code that decides nothing has no card", () => {
  assert.equal(cardFromReading(readCode("x = 1\n", { language: "python" })), null);
});

test("a crafted or damaged link is refused, and long words are cut", async () => {
  assert.equal(await parseCardFragment("#nothing=1"), null);
  assert.equal((await parseCardFragment("#c=1@@@")).ok, false);
  const craft = async (o) => parseCardFragment(`#c=${await encodeCode(JSON.stringify(o))}`);
  assert.equal((await craft({ v: 2, language: "python", decisions: [] })).ok, false);
  assert.equal((await craft({ v: 1, language: "python", decisions: [{ name: 1, rules: [], otherwise: null }] })).ok, false);
  assert.equal((await craft({ v: 1, language: "python", decisions: [{ name: "a", rules: [{ when: {}, result: "x" }], otherwise: null }] })).ok, false);
  const long = await craft({ v: 1, language: "<script>", decisions: [{ name: "a".repeat(5000), rules: [], otherwise: "b" }] });
  assert.equal(long.ok, true);
  assert.equal(long.card.language, "other");
  assert.equal(long.card.decisions[0].name.length, 200);
});
