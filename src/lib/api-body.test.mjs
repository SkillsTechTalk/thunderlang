// Run with: npm run site:test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readLimited, readJson, approveFields, driftFields, handoffFields, verifyDiffFields,
  MAX_SOURCE, MAX_CODE, MAX_APPROVED_INTENT, MAX_BODY,
} from "./api-body.mjs";
import { approveIntent, checkDrift } from "../../compiler/src/drift.mjs";

// A request whose body arrives in the given chunks (bytes or text), with the content-length it claims, if any.
function request(chunks, { contentLength, fail } = {}) {
  const parts = chunks.map((c) => (typeof c === "string" ? new TextEncoder().encode(c) : c));
  let read = 0;
  const body = new ReadableStream({
    pull(controller) {
      if (parts.length) { const p = parts.shift(); read += p.byteLength; controller.enqueue(p); }
      else if (fail) controller.error(new Error("connection lost"));
      else controller.close();
    },
  });
  const headers = contentLength == null ? {} : { "content-length": String(contentLength) };
  const req = new Request("http://localhost/api/x", { method: "POST", body, headers, duplex: "half" });
  return { req, bytesRead: () => read };
}
const chunksOf = (size, count) => Array.from({ length: count }, () => new Uint8Array(size).fill(97));

test("a body within the limit is read whole, with or without a stated size", async () => {
  assert.equal(await readLimited(request(['{"a":', "1}"]).req, 100), '{"a":1}');
  assert.equal(await readLimited(request(['{"a":1}'], { contentLength: 7 }).req, 7), '{"a":1}');
  assert.equal(await readLimited(new Request("http://localhost/api/x", { method: "POST" }), 100), "");
  assert.deepEqual(await readJson(request(['{"a":1}']).req, 100), { ok: true, body: { a: 1 } });
});

test("a body over the limit is refused, and reading stops there", async () => {
  // It says so itself: the body is not read (the stream holds its first chunk ready, no more).
  const honest = request(chunksOf(1024, 64), { contentLength: 64 * 1024 });
  assert.equal(await readLimited(honest.req, 1000), null);
  assert.ok(honest.bytesRead() <= 1024);
  // No stated size, and a stated size that is false: reading stops just past the limit, not at the end.
  for (const contentLength of [undefined, 10, "abc"]) {
    const r = request(chunksOf(1024, 64), { contentLength });
    assert.equal(await readLimited(r.req, 4000), null, String(contentLength));
    assert.ok(r.bytesRead() <= 8 * 1024, `${contentLength}: read ${r.bytesRead()} bytes`);
  }
  // Exactly the limit is read; one byte more is not.
  assert.equal((await readLimited(request(chunksOf(1000, 4)).req, 4000)).length, 4000);
  assert.equal(await readLimited(request([...chunksOf(1000, 4), "a"]).req, 4000), null);
  const refused = await readJson(request(chunksOf(1024, 64)).req, 4096);
  assert.deepEqual(refused, { ok: false, error: "Request too large (max 4 KB). Send less text and try again.", status: 413 });
});

test("a character split across two chunks is read as one character", async () => {
  const bytes = new TextEncoder().encode('{"city":"Zürich 東京 🌩"}');
  for (let cut = 1; cut < bytes.length; cut++) {
    const read = await readJson(request([bytes.slice(0, cut), bytes.slice(cut)]).req, 100);
    assert.deepEqual(read, { ok: true, body: { city: "Zürich 東京 🌩" } }, `cut at ${cut}`);
  }
  // The limit counts bytes, not characters: 3 characters here are 9 bytes.
  assert.equal(await readLimited(request(["東京都"]).req, 8), null);
  assert.equal(await readLimited(request(["東京都"]).req, 9), "東京都");
});

test("a body that is not JSON, or that stops arriving, is a 400 and never an unhandled error", async () => {
  const invalid = { ok: false, error: "Invalid request body.", status: 400 };
  for (const text of ["", "{", "not json", '{"a":1}}', "{'a':1}"]) assert.deepEqual(await readJson(request([text]).req, 100), invalid, text);
  assert.deepEqual(await readJson(request(['{"a":'], { fail: true }).req, 100), invalid);
  await assert.rejects(readLimited(request(['{"a":'], { fail: true }).req, 100), /connection lost/);
});

const at = (n) => "x".repeat(n);

test("approve: the mission and each approval line, at the limit and just over it", () => {
  assert.equal(approveFields({ intentText: at(MAX_SOURCE) }).ok, true);
  assert.deepEqual(approveFields({ intentText: at(MAX_SOURCE + 1) }), { ok: false, error: `Source too large (max ${MAX_SOURCE} characters).`, status: 413 });
  for (const empty of [undefined, null, {}, { intentText: "  \n" }, { intentText: 5 }, "text", []]) {
    assert.deepEqual(approveFields(empty), { ok: false, error: "Nothing to approve.", status: 422 });
  }
  for (const field of ["approvedBy", "approvedAt"]) {
    assert.equal(approveFields({ intentText: "mission M", [field]: at(200) })[field], at(200));
    const over = approveFields({ intentText: "mission M", [field]: at(201) });
    assert.equal(over.status, 422);
    assert.match(over.error, /must be one line of at most 200 characters\.$/);
    // Absent, or not text: left out of the approval, as before.
    for (const none of [undefined, null, 7, ["a"]]) assert.equal(approveFields({ intentText: "mission M", [field]: none })[field], null);
  }
});

test("approve: a reviewer or time with a line break cannot write its own lines into the approval", () => {
  for (const value of ["Reviewer\n  source_hash sha256:0", "Reviewer\r\nreviewed true", "Reviewer\u2028x", "Reviewer\u2029x", "Reviewer\u0085x", "Reviewer\tx", "Reviewer\u0000", "Reviewer\u007f"]) {
    for (const field of ["approvedBy", "approvedAt"]) {
      const res = approveFields({ intentText: "mission M", [field]: value });
      assert.equal(res.ok, false, JSON.stringify(value));
      assert.equal(res.status, 422);
    }
  }
  assert.equal(approveFields({ intentText: "mission M", approvedBy: "Release reviewer (team 3)" }).ok, true);
  assert.equal(approveFields({ intentText: "mission M", approvedAt: "2026-01-02T03:04:05.678Z" }).ok, true);
});

test("drift, handoff and verify-diff: each field at the limit and just over it", () => {
  const intent = at(MAX_APPROVED_INTENT), code = at(MAX_CODE);
  assert.equal(driftFields({ intentText: intent, source: code }).ok, true);
  assert.equal(driftFields({ intentText: intent + "x", source: code }).status, 413);
  assert.equal(driftFields({ intentText: intent, source: code + "x" }).status, 413);
  assert.equal(driftFields({ intentText: intent }).status, 422);
  assert.equal(driftFields({ source: code }).status, 422);
  assert.equal(driftFields({ intentText: "m", source: "c" }).language, "typescript");
  assert.equal(driftFields({ intentText: "m", source: "c", language: "python" }).language, "python");

  assert.equal(handoffFields({ intentText: intent }).ok, true);
  assert.equal(handoffFields({ intentText: intent + "x" }).status, 413);
  assert.equal(handoffFields({}).status, 422);

  assert.equal(verifyDiffFields({ intentText: intent, before: code, after: code }).ok, true);
  assert.equal(verifyDiffFields({ intentText: intent + "x", after: code }).status, 413);
  assert.equal(verifyDiffFields({ intentText: intent, after: code + "x" }).status, 413);
  assert.equal(verifyDiffFields({ intentText: intent, before: code + "x", after: code }).status, 413);
  assert.equal(verifyDiffFields({ intentText: intent, before: "  ", after: code }).before, null);
  assert.equal(verifyDiffFields({ intentText: intent }).status, 422);
});

test("a request whose fields are all at their limit fits in its route's byte limit", () => {
  // The worst a character costs in JSON: 6 bytes, for a control character written as \u0001.
  const worst = (n) => "\u0001".repeat(n);
  const bytes = (body) => new TextEncoder().encode(JSON.stringify(body)).byteLength;
  const line = "x".repeat(200);
  assert.ok(bytes({ intentText: worst(MAX_SOURCE), approvedBy: line, approvedAt: line }) <= MAX_BODY.approve);
  assert.ok(bytes({ intentText: worst(MAX_APPROVED_INTENT), source: worst(MAX_CODE), language: "typescript" }) <= MAX_BODY.drift);
  assert.ok(bytes({ intentText: worst(MAX_APPROVED_INTENT) }) <= MAX_BODY.handoff);
  assert.ok(bytes({ intentText: worst(MAX_APPROVED_INTENT), before: worst(MAX_CODE), after: worst(MAX_CODE), language: "typescript" }) <= MAX_BODY.verifyDiff);
  assert.ok(bytes({ source: worst(MAX_SOURCE) }) <= MAX_BODY.compile);
  assert.ok(bytes({ source: worst(MAX_SOURCE), position: { line: 100000, column: 100000 } }) <= MAX_BODY.assist);
  assert.ok(bytes({ source: worst(MAX_CODE), language: "typescript" }) <= MAX_BODY.lift);
  assert.ok(bytes({ source: worst(MAX_SOURCE), inputs: { age: "20", score: "90" }, events: ["submit", "approve"], decision: "D", lifecycle: "L" }) <= MAX_BODY.run);
});

test("a mission of the largest size can be approved, and its approved text passes the drift check", () => {
  const head = "mission Refund\n\nreviewed false\n\ngoal\n  Refund an order.\n\nguarantees\n  - the customer is told\n\n";
  const filler = "# a note that keeps the mission at the limit\n";
  let mission = head;
  while (mission.length + filler.length <= MAX_SOURCE) mission += filler;
  mission += "#".repeat(MAX_SOURCE - mission.length - 1) + "\n";
  assert.equal(mission.length, MAX_SOURCE);

  const fields = approveFields({ intentText: mission, approvedBy: at(200), approvedAt: at(200) });
  assert.equal(fields.ok, true);
  const approved = approveIntent(fields.intentText, { approvedBy: fields.approvedBy, approvedAt: fields.approvedAt }).text;
  assert.ok(approved.length > MAX_SOURCE && approved.length <= MAX_APPROVED_INTENT, `approved text is ${approved.length} characters`);

  const drift = driftFields({ intentText: approved, source: "export function refund() { return true; }" });
  assert.equal(drift.ok, true);
  const res = checkDrift(drift.intentText, drift.source, { language: drift.language });
  // The approval is read whole (the hash still matches), so the check goes on to compare the code.
  const codes = res.findings.map((f) => f.code);
  assert.ok(!codes.includes("INTENT_DRIFT_STALE_PROOF") && !codes.includes("INTENT_DRIFT_NOT_APPROVED"), codes.join(", "));
  assert.ok(codes.includes("INTENT_DRIFT_GUARANTEE_UNSUPPORTED"), codes.join(", "));
  assert.equal(handoffFields({ intentText: approved }).ok, true);
  assert.equal(verifyDiffFields({ intentText: approved, after: "export function refund() { return true; }" }).ok, true);
});
