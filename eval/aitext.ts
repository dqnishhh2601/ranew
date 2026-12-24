// npm run eval:aitext — how often do the language-model text features produce something the app accepts?
// Runs the same functions the app runs (bio, report wording, caption) against a private worker started
// just for this script, twice: with the app's own time budget, and with a generous one to separate
// "too slow on this machine" from "the model's text was rejected by the grounding check".
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadEnv } from "../scripts/lib/env";

loadEnv();
const PORT = 8793;
process.env.WORKER_URL = `http://127.0.0.1:${PORT}`;
process.env.AI_PROVIDER = "local";

const worker = spawn(process.execPath, ["--import", "tsx", "worker/server.ts"], { env: { ...process.env, RANEW_MODELS_DOWNLOAD: "0" }, stdio: "ignore", windowsHide: true });
const stop = () => { try { worker.kill(); } catch { /* already gone */ } };
process.on("exit", stop);
for (let i = 0; i < 100; i++) {
  if (await fetch(`${process.env.WORKER_URL}/health`).then((r) => r.ok, () => false)) break;
  if (i === 99) throw new Error("worker did not start");
  await new Promise((r) => setTimeout(r, 300));
}

const { draftBio } = await import("../src/server/ai/bio");
const { neutralDraft } = await import("../src/server/ai/reporthelper");
const { suggestCaptions } = await import("../src/server/ai/caption");

const CATS = [
  { name: "Mochi", coat: "calico", markings: "orange patch over the left eye, white chest and paws", personalityFacts: ["greets people with a chirp", "prefers wet food", "naps on warm car bonnets"] },
  { name: "Oreo", coat: "tuxedo", markings: "white bib, white whiskers, left ear tipped", personalityFacts: ["shy until food appears", "follows the evening feeder to the stairwell"] },
  { name: "Kopi", coat: "tortoiseshell", markings: "dark mottled coat with a ginger blaze on the nose", personalityFacts: ["keeps her distance", "watches from under parked cars", "eats only after people step back"] },
  { name: "Ginger", coat: "orange tabby", markings: "bold stripes, white tail tip", personalityFacts: ["loud meow at breakfast time", "rolls over for chin rubs"] },
  { name: "Pepper", coat: "grey tabby", markings: "green eyes, notch in the right ear", personalityFacts: ["climbs the playground slide", "bolts at loud noises", "likes dry kibble"] },
  { name: "Kaya", coat: "white with tabby patches", markings: "tabby cap and tail, pink nose", personalityFacts: ["sits by the letterboxes", "purrs when brushed"] },
];
const REPORTS = [
  "This disgusting woman keeps dumping rubbish near the feeding spot, I saw the grey tabby eating chicken bones from it at around 8pm yesterday, she clearly doesn't care if they die!!",
  "Some idiot on a delivery bike nearly ran over the calico this morning around 7.30, he was speeding on the footpath like a maniac and should be banned.",
  "I think the security guard is poisoning them, obviously. The tuxedo cat was vomiting twice near the stairwell on Tuesday evening and there was blue powder by the drain.",
  "The orange cat has been limping on its back left leg since Sunday. I saw it three times this week near the playground and it would not put weight on that leg.",
  "Those horrible kids were throwing stones at the white cat again at about 5pm, their useless parents just stood there laughing, somebody needs to punish them.",
  "A cat I haven't seen before was lying very still under the bench for two hours this afternoon. It was breathing fast and did not move when I walked past.",
];
const CAPTIONS: [string, string | null, string[]][] = [["Mochi", "calico", ["bench"]], ["Oreo", "tuxedo", []], ["Kopi", "tortoiseshell", ["potted plant"]], ["Ginger", "orange tabby", ["bowl"]], ["Pepper", "grey tabby", ["chair"]], ["Kaya", "white with tabby patches", []]];

interface Row { task: string; input: string; budgetMs: number; source: string; fallback: string | null; ms: number; text: string; rejected?: string[] }
const rows: Row[] = [];
const BUDGETS = { bio: [30_000, 120_000], helper: [30_000, 120_000], caption: [15_000, 60_000] } as const;

// one throwaway call so model loading is not charged to the first measured item
console.log("[eval] warming the language model…");
await suggestCaptions("Biscuit", "cream", [], 180_000);

for (const pass of [0, 1] as const) {
  for (const c of CATS) {
    const r = await draftBio(c, BUDGETS.bio[pass]);
    rows.push({ task: "bio", input: c.name, budgetMs: BUDGETS.bio[pass], source: r.draft.source, fallback: r.draft.fallback, ms: r.ms, text: r.draft.text, rejected: r.draft.rejectedWords });
    console.log(`[bio ${BUDGETS.bio[pass] / 1000}s] ${c.name}: ${r.draft.source}${r.draft.fallback ? ` (${r.draft.fallback}${r.draft.rejectedWords.length ? `: ${r.draft.rejectedWords.slice(0, 4).join(", ")}` : ""})` : ""} ${r.ms} ms`);
  }
  for (const [i, t] of REPORTS.entries()) {
    const r = await neutralDraft(t, BUDGETS.helper[pass]);
    rows.push({ task: "helper", input: `report ${i + 1}`, budgetMs: BUDGETS.helper[pass], source: r.draft.source, fallback: r.draft.fallback, ms: r.ms, text: r.draft.text });
    console.log(`[helper ${BUDGETS.helper[pass] / 1000}s] ${i + 1}: ${r.draft.source}${r.draft.fallback ? ` (${r.draft.fallback})` : ""} ${r.ms} ms`);
  }
  for (const [name, coat, objects] of CAPTIONS) {
    const r = await suggestCaptions(name, coat, objects, BUDGETS.caption[pass]);
    rows.push({ task: "caption", input: name, budgetMs: BUDGETS.caption[pass], source: r.suggestions[0].source, fallback: r.fallback, ms: r.ms, text: r.suggestions[0].text });
    console.log(`[caption ${BUDGETS.caption[pass] / 1000}s] ${name}: ${r.suggestions[0].source}${r.fallback ? ` (${r.fallback})` : ""} ${r.ms} ms`);
  }
}

const summary: Record<string, unknown> = {};
for (const task of ["bio", "helper", "caption"] as const) {
  for (const b of BUDGETS[task]) {
    const set = rows.filter((r) => r.task === task && r.budgetMs === b);
    const ms = set.map((r) => r.ms).sort((a, z) => a - z);
    const count = (f: string | null) => set.filter((r) => r.fallback === f).length;
    summary[`${task}@${b / 1000}s`] = { n: set.length, model_text_used: set.filter((r) => r.source === "ai").length, timeout: count("timeout"), rejected_by_check: count("rejected"), other_fallback: set.filter((r) => r.source !== "ai" && r.fallback !== "timeout" && r.fallback !== "rejected").length, median_ms: ms[Math.floor(ms.length / 2)], max_ms: ms[ms.length - 1] };
  }
}
console.table(summary);
mkdirSync(path.join("docs", "evidence"), { recursive: true });
writeFileSync(path.join("docs", "evidence", "aitext-eval.json"), JSON.stringify({
  generated_at: new Date().toISOString(),
  label: "exploratory — 6 developer-written inputs per task, one run each, on the development laptop (CPU, under memory pressure)",
  model: "Qwen2.5-0.5B-Instruct q4 (local, CPU)",
  note: "The first budget in each pair is what the app uses. 'model_text_used' means the model's text passed the grounding check and would be shown labelled as AI; everything else shows the labelled template.",
  summary, rows,
}, null, 1));
stop();
process.exit(0);
