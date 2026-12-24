import { AppError } from "@/lib/errors";
import { snapNames } from "@/lib/smartlog/names";
import { recordRun, transcribeWav, warmSpeech } from "@/server/ai/worker";
import { assertSameOrigin, errorResponse, json, readLimited } from "@/web/api";
import { asUser } from "@/web/session";

export const dynamic = "force-dynamic";
const MAX_WAV = 16000 * 2 * 31 + 44; // 31 s of 16 kHz mono PCM16

/** Voice note → text. Audio is held in memory for the request only: never written to disk, never logged. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    await asUser(async (tx) => {
      const ok = await tx.one<{ ok: boolean }>("select api.rate_check('transcribe', 20, 600) as ok");
      if (!ok?.ok) throw new AppError("rate_limited", "That's a lot of voice notes in a few minutes. Type it instead, or try again shortly.");
    });
    if (new URL(req.url).searchParams.get("warm") === "1") {
      // sent when recording starts: begin loading the speech model, no audio involved
      await warmSpeech();
      return json({ status: "warming" });
    }
    const wav = await readLimited(req, MAX_WAV);
    if (wav.length < 44 || wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 8, 12) !== "WAVE") throw new AppError("invalid", "That recording couldn't be read. Try again, or type instead.");
    const run = await transcribeWav(wav);
    const names = await asUser(async (tx) => {
      await recordRun(tx, "transcribe", run);
      const cats = await tx.rows<{ name: string; aliases: string[] }>("select name, aliases from public.cats where state = 'active'");
      return cats.flatMap((c) => [c.name, ...c.aliases]);
    });
    if (!run.ok) return json({ status: run.reason });
    if (run.data.silent || !run.data.text.trim()) return json({ status: "silent" });
    // the speech model does not know this neighbourhood's cat names; near-misses are snapped onto them, and reported
    const heard = run.data.text.trim().slice(0, 400);
    const snapped = snapNames(heard, names);
    return json({ status: "ok", text: snapped.text, heard, changes: snapped.changes, model: run.model, ms: run.ms });
  } catch (e) {
    return errorResponse(e);
  }
}
