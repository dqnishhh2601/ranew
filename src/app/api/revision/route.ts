import { NextResponse } from "next/server";
import { localDateKey } from "@/lib/time";
import { withUser } from "@/server/db";
import { maybeSweep } from "@/server/housekeeping";
import { sessionToken } from "@/web/session";

export const dynamic = "force-dynamic";

/** Shared-data revision for the caller's neighbourhood. Confidential reports never change it. */
export async function GET() {
  maybeSweep();
  const token = await sessionToken();
  const row = await withUser(token, (tx) =>
    tx.one<{ revision: number; time_zone: string }>(
      "select r.revision, n.time_zone from public.neighbourhood_revisions r join public.neighbourhoods n on n.id = r.neighbourhood_id",
    ),
  );
  if (!row) return NextResponse.json({ error: "signed_out" }, { status: 401 });
  return NextResponse.json({ revision: row.revision, day: localDateKey(new Date(), row.time_zone) });
}
