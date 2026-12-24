// Caption suggestions for shared photos. Inputs are the confirmed cat's name and coat plus benign objects the
// detector saw — never people, places or text. Suggestions are only offered; the owner chooses or types their own.
import { grounded, stems } from "@/lib/grounding";
import { unsafeTextReason } from "@/lib/safety";
import { generateText, type AiFailure } from "./worker";

export interface CaptionSuggestion { text: string; source: "ai" | "template" }
const CAPTION_GLUE = new Set("spotted today hello again says hi out and about enjoying taking moment afternoon morning evening sun sunny quiet nap napping relaxing posing pose camera ready beside next keeping watch company lounging lounges lounge resting rests rest sitting sits sit".split(" "));

export function templateCaptions(name: string, objects: string[]): string[] {
  const o = objects[0];
  return [o ? `${name} beside the ${o}.` : `${name}, spotted today.`, `Hello again, ${name}.`];
}

export function validateCaption(text: string, name: string, coat: string | null, objects: string[]): boolean {
  const t = text.trim();
  if (t.length < 6 || t.length > 90) return false;
  if (unsafeTextReason(t)) return false;
  if (!new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(t)) return false;
  return grounded(t, stems(`${name} ${coat ?? ""} ${objects.join(" ")}`), CAPTION_GLUE).ok;
}

export async function suggestCaptions(name: string, coat: string | null, objects: string[], timeoutMs = 15_000): Promise<{ suggestions: CaptionSuggestion[]; fallback: AiFailure | "rejected" | null; model: string | null; ms: number }> {
  const templates: CaptionSuggestion[] = templateCaptions(name, objects).map((text) => ({ text, source: "template" as const }));
  const run = await generateText(
    [
      { role: "system", content: "Write one short, warm photo caption (under 70 characters) for a community cat. Use only the details given. No places, no people, no hashtags. Plain text only." },
      { role: "user", content: "Cat: Biscuit. Coat: cream. Also in the photo: bench." },
      { role: "assistant", content: "Biscuit keeping watch beside the bench." },
      { role: "user", content: `Cat: ${name}.${coat ? ` Coat: ${coat}.` : ""}${objects.length ? ` Also in the photo: ${objects.slice(0, 3).join(", ")}.` : ""}` },
    ],
    { maxTokens: 30, timeoutMs },
  );
  if (!run.ok) return { suggestions: templates, fallback: run.reason, model: null, ms: run.ms };
  const text = run.data.text.split("\n")[0].replace(/^["“]|["”]$/g, "").trim();
  if (!validateCaption(text, name, coat, objects)) return { suggestions: templates, fallback: "rejected", model: null, ms: run.ms };
  return { suggestions: [{ text, source: "ai" }, ...templates.slice(0, 1)], fallback: null, model: run.model, ms: run.ms };
}
