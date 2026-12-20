// Bounded request bodies for the API routes. Anyone can call these routes, so each one stops reading at a
// limit, before anything is parsed or compiled. The limits are checked on the fields too, because a request
// can state a smaller size than it sends.
// Pure (no Node or Next imports): the routes build their own responses.

// The same limits as the compile and lift routes.
export const MAX_SOURCE = 20000;
export const MAX_CODE = 40000;
// An approved intent ends with an approval block (reviewer, time, source hash, compiler version: under 800
// characters). A mission at the limit can be approved, so a route that reads an approved intent leaves room for it.
export const APPROVAL_HEADROOM = 1024;
export const MAX_APPROVED_INTENT = MAX_SOURCE + APPROVAL_HEADROOM;
// An approval names its reviewer and the time: each is one short line.
const MAX_APPROVAL_LINE = 200;

// The most bytes a request within these limits can take, so a request whose fields fit is never refused for
// its size: a character is at most 6 bytes in JSON (an escaped control character), plus the small remaining
// fields (reviewer, time, language, position) and JSON's own punctuation.
const CHARS = 6;
const SMALL = 4096;
export const MAX_BODY = {
  approve: CHARS * MAX_SOURCE + SMALL,
  drift: CHARS * (MAX_APPROVED_INTENT + MAX_CODE) + SMALL,
  handoff: CHARS * MAX_APPROVED_INTENT + SMALL,
  verifyDiff: CHARS * (MAX_APPROVED_INTENT + 2 * MAX_CODE) + SMALL,
  compile: CHARS * MAX_SOURCE + SMALL,
  assist: CHARS * MAX_SOURCE + SMALL,
  lift: CHARS * MAX_CODE + SMALL,
  // A mission, and the values and events to run it with (64 KB of them: far more than a form sends).
  run: CHARS * MAX_SOURCE + 64 * 1024,
  // An email address and a few short answers, or a confirmation token.
  form: 16 * 1024,
};

/** Stops reading at the limit, whatever the stated size claims: the body text, or null when it is larger. */
export async function readLimited(request, maxBytes) {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) return null;
  const reader = request.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "", size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel().catch(() => undefined); return null; }
    text += decoder.decode(value, { stream: true });
  }
}

/**
 * The parsed JSON body, up to `maxBytes`. `{ ok: true, body }`, or `{ ok: false, error, status }` when the
 * request is larger (413), or cannot be read or is not JSON (400).
 * @param {Request} request
 * @param {number} maxBytes
 * @returns {Promise<{ ok: true, body: any } | Refused>}
 */
export async function readJson(request, maxBytes) {
  try {
    const raw = await readLimited(request, maxBytes);
    if (raw === null) return { ok: false, error: `Request too large (max ${Math.floor(maxBytes / 1024)} KB). Send less text and try again.`, status: 413 };
    return { ok: true, body: JSON.parse(raw) };
  } catch {
    // Not JSON, or the connection broke before the whole body arrived.
    return { ok: false, error: "Invalid request body.", status: 400 };
  }
}

/** What a route answers when a request is refused, with the reason to show. */
/** @typedef {{ ok: false, error: string, status: number }} Refused */
/** @type {(error: string, status: number) => Refused} */
const fail = (error, status) => ({ ok: false, error, status });
const text = (v) => (typeof v === "string" ? v : "");

// A reviewer or a time that is absent, or one line of a reasonable length. Anything else is refused: both are
// written into the approved intent, one line each.
/** @returns {{ ok: true, value: string | null } | Refused} */
function approvalLine(value, label) {
  if (value == null || typeof value !== "string") return { ok: true, value: null };
  if (value.length > MAX_APPROVAL_LINE || /[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(value)) {
    return fail(`${label} must be one line of at most ${MAX_APPROVAL_LINE} characters.`, 422);
  }
  return { ok: true, value };
}

/**
 * The fields of a request to approve an intent, or the error to answer with.
 * @returns {{ ok: true, intentText: string, approvedBy: string | null, approvedAt: string | null } | Refused}
 */
export function approveFields(body) {
  const intentText = text(body?.intentText);
  if (!intentText.trim()) return fail("Nothing to approve.", 422);
  if (intentText.length > MAX_SOURCE) return fail(`Source too large (max ${MAX_SOURCE} characters).`, 413);
  const approvedBy = approvalLine(body?.approvedBy, "Reviewer name (approvedBy)");
  if (!approvedBy.ok) return fail(approvedBy.error, approvedBy.status);
  const approvedAt = approvalLine(body?.approvedAt, "Approval time (approvedAt)");
  if (!approvedAt.ok) return fail(approvedAt.error, approvedAt.status);
  return { ok: true, intentText, approvedBy: approvedBy.value, approvedAt: approvedAt.value };
}

/**
 * The fields of a drift check (an approved intent and the code written from it), or the error to answer with.
 * @returns {{ ok: true, intentText: string, source: string, language: string } | Refused}
 */
export function driftFields(body) {
  const intentText = text(body?.intentText);
  const source = text(body?.source);
  const language = typeof body?.language === "string" ? body.language : "typescript";
  if (!intentText.trim() || !source.trim()) return fail("Need an approved intent and source code.", 422);
  if (intentText.length > MAX_APPROVED_INTENT || source.length > MAX_CODE) {
    return fail(`Source too large (max ${MAX_APPROVED_INTENT} characters of intent, ${MAX_CODE} of code).`, 413);
  }
  return { ok: true, intentText, source, language };
}

/**
 * The fields of a handoff (an approved intent), or the error to answer with.
 * @returns {{ ok: true, intentText: string } | Refused}
 */
export function handoffFields(body) {
  const intentText = text(body?.intentText);
  if (!intentText.trim()) return fail("Nothing to hand off.", 422);
  if (intentText.length > MAX_APPROVED_INTENT) return fail(`Source too large (max ${MAX_APPROVED_INTENT} characters).`, 413);
  return { ok: true, intentText };
}

/**
 * The fields of a verify-diff check (an approved intent, the code before and after), or the error to answer with.
 * @returns {{ ok: true, intentText: string, before: string | null, after: string, language: string } | Refused}
 */
export function verifyDiffFields(body) {
  const intentText = text(body?.intentText);
  const before = typeof body?.before === "string" && body.before.trim() ? body.before : null;
  const after = text(body?.after);
  const language = typeof body?.language === "string" ? body.language : "typescript";
  if (!intentText.trim() || !after.trim()) return fail("Need an intent and the proposed (after) code.", 422);
  if (intentText.length > MAX_APPROVED_INTENT || after.length > MAX_CODE || (before?.length ?? 0) > MAX_CODE) {
    return fail(`Source too large (max ${MAX_APPROVED_INTENT} characters of intent, ${MAX_CODE} of code).`, 413);
  }
  return { ok: true, intentText, before, after, language };
}
