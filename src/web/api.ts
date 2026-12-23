// Shared plumbing for JSON route handlers: same-origin check, typed errors, no caching.
import { NextResponse } from "next/server";
import { AppError, fail } from "@/lib/errors";

const STATUS: Record<string, number> = { auth: 401, forbidden: 403, not_found: 404, conflict: 409, invalid: 422, rate_limited: 429, unavailable: 503 };

export function json(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

export function errorResponse(e: unknown): NextResponse {
  const f = fail(e);
  return json({ error: { code: f.code, message: f.message } }, STATUS[f.code] ?? 500);
}

/** Cookie-authenticated POSTs must come from our own pages. */
export function assertSameOrigin(req: Request): void {
  const origin = req.headers.get("origin");
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") throw new AppError("forbidden", "Cross-site requests aren't allowed.");
  if (origin) {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    if (new URL(origin).host !== host) throw new AppError("forbidden", "Cross-site requests aren't allowed.");
  }
}

export async function readLimited(req: Request, maxBytes: number): Promise<Buffer> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new AppError("invalid", "That upload is too large.");
  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length > maxBytes) throw new AppError("invalid", "That upload is too large.");
  return buf;
}
