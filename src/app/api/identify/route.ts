import { z } from "zod";
import { AppError } from "@/lib/errors";
import { identify, type Box } from "@/server/ai/identify";
import { GUEST_SCAN_REFUSAL, admitGuestScan, guestScanEnabled, tryAcquireGuestScan, type GuestScanRefusal } from "@/server/game/guestScan";
import { MAX_UPLOAD_BYTES } from "@/server/images";
import { assertSameOrigin, errorResponse, json } from "@/web/api";
import { asReader, sessionToken } from "@/web/session";

export const dynamic = "force-dynamic";
const box = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().min(0.02).max(1), h: z.number().min(0.02).max(1) });
const TOO_LARGE = "That photo is larger than 8 MB. Try a smaller one.";

function refuse(reason: GuestScanRefusal) {
  const r = GUEST_SCAN_REFUSAL[reason];
  return json({ reason, error: { code: r.code, message: r.message } }, r.status);
}

function readPick(raw: FormDataEntryValue | null | undefined): Box | null {
  if (typeof raw !== "string" || !raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new AppError("invalid", "That selection isn't valid.");
  }
  const p = box.safeParse(value);
  if (!p.success) throw new AppError("invalid", "That selection isn't valid.");
  return p.data;
}

/**
 * Photo → up to three possible matches from the caller's own neighbourhood. Never links anything by itself.
 *
 * A caretaker's photo is handled as before. A guest's photo ("Scan a photo") is compared with the fictional demo
 * gallery only and is not kept: the guest is admitted (switch, per-guest limit, shared guest capacity) before
 * any of the upload is read, the response carries `scope: "demo"` and no photo id, and the bytes held here are
 * overwritten when the request ends, whether it succeeded, failed or was cancelled. A refused guest gets
 * `{ reason: "guest_scan_off" | "guest_scan_rate" | "guest_scan_busy", error }` and can still use a sample or the list.
 */
export async function POST(req: Request) {
  let release: (() => void) | null = null;
  let bytes: Buffer | null = null;
  let guest = false;
  try {
    assertSameOrigin(req);
    const declared = Number(req.headers.get("content-length") ?? 0);
    if (declared > MAX_UPLOAD_BYTES + 4096) throw new AppError("invalid", TOO_LARGE);

    // Who is asking, settled before the body is read. Anyone without a session or a neighbourhood stops here.
    const who = await asReader(async (tx, viewer): Promise<"member" | "guest" | GuestScanRefusal> => {
      if (!viewer.isGuest) return "member";
      if (!guestScanEnabled()) return "guest_scan_off";
      release = tryAcquireGuestScan();
      if (!release) return "guest_scan_busy";
      const admitted = await admitGuestScan(tx);
      return admitted === "ok" ? "guest" : admitted;
    });
    if (who !== "member" && who !== "guest") return refuse(who);
    guest = who === "guest";
    // A guest must say how large the upload is, so the size check above always applies before it is buffered.
    if (guest && !(declared > 0)) throw new AppError("invalid", "Choose a photo first.");

    const form = await req.formData().catch(() => null);
    const file = form?.get("photo");
    if (!(file instanceof File)) throw new AppError("invalid", "Choose a photo first.");
    if (file.size > MAX_UPLOAD_BYTES) throw new AppError("invalid", TOO_LARGE);
    const pick = readPick(form?.get("pick"));
    const force = form?.get("force") === "1";
    bytes = Buffer.from(await file.arrayBuffer());

    if (!guest) return json(await identify(await sessionToken(), bytes, pick, force));

    if (req.signal.aborted) return json({ reason: "cancelled" }, 499);
    const started = Date.now();
    const result = await identify(await sessionToken(), bytes, pick, force, { keep: false, signal: req.signal });
    return json({ ...result, photoId: null, canSave: false, scope: "demo", ms: Date.now() - started });
  } catch (e) {
    if (guest && req.signal.aborted) return json({ reason: "cancelled" }, 499);
    return errorResponse(e);
  } finally {
    if (guest) bytes?.fill(0);
    (release as (() => void) | null)?.();
  }
}
