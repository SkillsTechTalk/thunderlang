import { NextResponse } from "next/server";
// The hosted ThunderLang MCP endpoint (Streamable HTTP, stateless JSON responses), so ChatGPT and
// other remote MCP clients can use the compiler. It serves only tools that are pure functions of
// their arguments: nothing here reads the server's files, git, or environment.
import { createMcpHandler, REMOTE_SAFE_TOOLS } from "../../../../compiler/src/mcp.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 256 * 1024;
const handle = createMcpHandler({ tools: REMOTE_SAFE_TOOLS });

// Assistants get less than people do. Every message counts, so a batch of 20 uses 20. These counts live in this server
// instance's memory: they stop a runaway assistant, and a platform firewall rule is the place for a limit across all of them.
const PER_MINUTE = 20; // one address
const ALL_PER_MINUTE = 120; // everyone this instance is serving
const buckets = new Map<string, { tokens: number; at: number }>();
function take(key: string, perMinute: number, n: number, now: number): number {
  const b = buckets.get(key) ?? { tokens: perMinute, at: now };
  b.tokens = Math.min(perMinute, b.tokens + ((now - b.at) / 60_000) * perMinute);
  b.at = now;
  buckets.delete(key); buckets.set(key, b);
  if (buckets.size > 10_000) buckets.delete(buckets.keys().next().value as string); // bounded memory under a flood of addresses
  if (b.tokens < n) return Math.max(1, Math.ceil(((n - b.tokens) / perMinute) * 60));
  b.tokens -= n;
  return 0;
}
/** Seconds to wait, or 0 when there is room. */
const allow = (ip: string, messages: number, now = Date.now()) => take(`ip ${ip}`, PER_MINUTE, messages, now) || take("everyone", ALL_PER_MINUTE, messages, now);
const tooMany = (wait: number) =>
  NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: `Too many requests. Try again in ${wait} seconds.` } }, { status: 429, headers: { "Retry-After": String(wait) } });

/** Stops reading at the limit, whatever the stated size claims. */
async function readLimited(request: Request): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return null;
  const reader = request.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "", size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BODY) { await reader.cancel().catch(() => undefined); return null; }
    text += decoder.decode(value, { stream: true });
  }
}

const clientIp = (request: Request) =>
  request.headers.get("x-real-ip") || request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: unknown };

export async function POST(request: Request) {
  const ip = clientIp(request);
  const wait = allow(ip, 1);
  if (wait) return tooMany(wait);
  const raw = await readLimited(request);
  if (raw === null) {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request is larger than 256 KB. Send one file or module at a time." } }, { status: 413 });
  }
  let body: Rpc | Rpc[];
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "The request body is not valid JSON." } }, { status: 400 });
  }
  const messages = Array.isArray(body) ? body : [body];
  if (messages.length > 20) {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Send at most 20 messages per request." } }, { status: 400 });
  }
  const more = messages.length > 1 ? allow(ip, messages.length - 1) : 0; // the first one is already counted
  if (more) return tooMany(more);
  const replies = messages.map((m) => handle(m)).filter(Boolean);
  // Notifications alone get 202 Accepted with no body, per the Streamable HTTP transport.
  if (!replies.length) return new NextResponse(null, { status: 202 });
  return NextResponse.json(Array.isArray(body) ? replies : replies[0], { headers: { "Cache-Control": "no-store" } });
}

// This endpoint does not open server-sent event streams; clients fall back to plain POST.
export function GET() {
  return new NextResponse("Use POST with JSON-RPC. This MCP endpoint does not stream.", { status: 405, headers: { Allow: "POST" } });
}
