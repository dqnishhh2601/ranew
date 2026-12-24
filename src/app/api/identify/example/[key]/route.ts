import { NextResponse } from "next/server";
import { AppError } from "@/lib/errors";
import { readExample } from "@/server/ai/examples";
import { identify } from "@/server/ai/identify";
import { withUser } from "@/server/db";
import { sanitiseImage } from "@/server/images";
import { assertSameOrigin, errorResponse, json } from "@/web/api";
import { sessionToken } from "@/web/session";

export const dynamic = "force-dynamic";

async function signedIn(): Promise<string> {
  const token = await sessionToken();
  const ok = token ? await withUser(token, (tx) => tx.one<{ n: string | null }>("select app.nid() as n")) : null;
  if (!token || !ok?.n) throw new AppError("auth", "Your session has ended. Start again from the welcome screen.");
  return token;
}

/** The prepared photo itself (re-encoded, metadata stripped), for anyone signed in, guests included. */
export async function GET(_req: Request, { params }: { params: Promise<{ key: string }> }) {
  try {
    await signedIn();
    const file = await readExample((await params).key);
    if (!file) return new NextResponse(null, { status: 404 });
    const img = await sanitiseImage(file, { maxEdge: 720 });
    return new NextResponse(new Uint8Array(img.full), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Run the real Identify pipeline on a prepared photo. Nothing is stored and nothing can be linked from the result. */
export async function POST(req: Request, { params }: { params: Promise<{ key: string }> }) {
  try {
    assertSameOrigin(req);
    const token = await signedIn();
    const file = await readExample((await params).key);
    if (!file) throw new AppError("not_found", "That example isn't available.");
    const started = Date.now();
    const result = await identify(token, file, null, false, { keep: false });
    return json({ ...result, photoId: null, ms: Date.now() - started });
  } catch (e) {
    return errorResponse(e);
  }
}
