// Authenticated media proxy. The object key is looked up through RLS on every request, so access
// follows the caller's current membership, role and the photo's current visibility.
import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/server/db";
import { getObject } from "@/server/storage";
import { sessionToken } from "@/web/session";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const notFound = () => new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!UUID.test(id)) return notFound();
  const token = await sessionToken();
  if (!token) return new NextResponse(null, { status: 401, headers: { "Cache-Control": "no-store" } });
  const size = req.nextUrl.searchParams.get("s");
  const row = await withUser(token, (tx) =>
    tx.one<{ object_key: string; thumb_key: string; medium_key: string | null }>(
      "select object_key, thumb_key, medium_key from public.photos where id = $1 and visibility <> 'removed'", [id]),
  );
  if (!row) return notFound(); // not yours to see, or not there: indistinguishable on purpose
  const data = await getObject(size === "thumb" ? row.thumb_key : size === "medium" ? row.medium_key ?? row.object_key : row.object_key);
  if (!data) return notFound();
  const etag = `"${createHash("sha1").update(data).digest("base64url")}"`;
  const headers = {
    "Content-Type": "image/jpeg",
    // The browser may keep a private copy but must re-ask (and be re-authorised) every time.
    "Cache-Control": "private, no-cache",
    ETag: etag,
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "inline",
  };
  if (req.headers.get("if-none-match") === etag) return new NextResponse(null, { status: 304, headers });
  return new NextResponse(new Uint8Array(data), { status: 200, headers });
}
