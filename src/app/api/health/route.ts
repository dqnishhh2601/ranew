import { NextResponse } from "next/server";
import { withAuth } from "@/server/db";
import { buildInfo } from "@/server/build";

export const dynamic = "force-dynamic";

/** Liveness, database reachability, and which build and public switches are running. Reveals nothing about data. */
export async function GET() {
  try {
    await withAuth((tx) => tx.one("select 1 as ok"));
    return NextResponse.json({ status: "ok", database: "ok", build: buildInfo() });
  } catch {
    return NextResponse.json({ status: "degraded", database: "unreachable" }, { status: 503 });
  }
}
