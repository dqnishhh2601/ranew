import { NextResponse } from "next/server";
import { withAuth } from "@/server/db";

export const dynamic = "force-dynamic";

/** Liveness and database reachability. Reveals nothing about data. */
export async function GET() {
  try {
    await withAuth((tx) => tx.one("select 1 as ok"));
    return NextResponse.json({ status: "ok", database: "ok" });
  } catch {
    return NextResponse.json({ status: "degraded", database: "unreachable" }, { status: 503 });
  }
}
