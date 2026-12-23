// Report evidence proxy. Access is re-checked in the database on every request: the uploader (while it is
// a draft), then the reporter and same-neighbourhood moderators. Everyone else gets the same 404.
import { NextResponse, type NextRequest } from "next/server";
import { withUser } from "@/server/db";
import { deleteObject, getObject } from "@/server/storage";
import { assertSameOrigin, errorResponse } from "@/web/api";
import { sessionToken } from "@/web/session";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const none = (status = 404) => new NextResponse(null, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return none();
  const token = await sessionToken();
  if (!token) return none(401);
  const row = await withUser(token, (tx) => tx.one<{ object_key: string }>("select object_key from public.report_evidence where id = $1", [id]));
  const data = row ? await getObject(row.object_key) : null;
  if (!data) return none();
  return new NextResponse(new Uint8Array(data), { status: 200, headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" } });
}

/** Remove an attachment from a draft (before the report is sent). */
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const { id } = await ctx.params;
    if (!UUID.test(id)) return none();
    const row = await withUser(await sessionToken(), (tx) => tx.one<{ object_key: string }>("delete from public.report_evidence where id = $1 and uploader_id = app.uid() and report_id is null returning object_key", [id]));
    if (!row) return none();
    await deleteObject(row.object_key);
    return none(204);
  } catch (e) {
    return errorResponse(e);
  }
}
