// Gate 2: what happens when the model is off, slow, broken or wrong.
// These tests use a STUB worker (a local HTTP server returning canned responses) to drive failure paths
// deterministically. They prove the guards and fallbacks, not model quality — that is measured separately
// by the evaluation scripts against the real local models (see docs/evidence/model-evaluation.md).
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { grounded, stems } from "@/lib/grounding";
import { IDENTIFY, REFERENCES_PER_CAT, rankCandidates, similarLooking } from "@/lib/identify";
import { parseSmartLog } from "@/lib/smartlog/rules";
import type { CatStatus } from "@/lib/status";
import { bioFacts, draftBio, neutralisePronouns, templateBio, validateBio } from "@/server/ai/bio";
import { suggestCaptions, templateCaptions, validateCaption } from "@/server/ai/caption";
import { flaggedWords, neutralDraft, templateNeutral, validateNeutral } from "@/server/ai/reporthelper";
import { assist, crossCheck } from "@/server/ai/smartlog";
import { applyModelOrder, clearSummaryCache, dailySummary, templateSummary } from "@/server/ai/summary";
import { analyseImage, generateText, transcribeWav } from "@/server/ai/worker";
import type { CatWithStatus } from "@/server/domain/today";

type Mode = { kind: "text"; text: string } | { kind: "raw"; status: number; body: string } | { kind: "hang" } | { kind: "timedOut" };
let mode: Mode = { kind: "text", text: "" };
let calls = 0;
let lastAuth = "";
let server: Server;
const saved = { url: process.env.WORKER_URL, secret: process.env.WORKER_SECRET, provider: process.env.AI_PROVIDER, writing: process.env.AI_WRITING };

beforeAll(async () => {
  server = createServer((req, res) => {
    calls++;
    lastAuth = req.headers.authorization ?? "";
    req.resume();
    req.on("end", () => {
      if (mode.kind === "hang") return; // never answers
      if (mode.kind === "raw") return void res.writeHead(mode.status, { "Content-Type": "application/json" }).end(mode.body);
      res.writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify({ model: "stub-model", text: mode.kind === "text" ? mode.text : "", ms: 5, timedOut: mode.kind === "timedOut" }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.WORKER_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.WORKER_SECRET = "stub-secret";
  process.env.AI_PROVIDER = "local";
  // Writing help is off unless a server sets AI_WRITING=1. These tests are about its guards, so they switch it on;
  // the test below checks that with the switch off no request is ever made.
  process.env.AI_WRITING = "1";
});
afterEach(() => {
  process.env.AI_PROVIDER = "local";
  process.env.AI_WRITING = "1";
  calls = 0;
  clearSummaryCache();
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  process.env.WORKER_URL = saved.url;
  process.env.WORKER_SECRET = saved.secret;
  process.env.AI_PROVIDER = saved.provider;
  if (saved.writing === undefined) delete process.env.AI_WRITING; else process.env.AI_WRITING = saved.writing;
});

const CATS = [{ id: "c1", name: "Mochi", aliases: [] as string[] }, { id: "c2", name: "Oreo", aliases: [] }];
const NOW = { y: 2026, m: 12, d: 20, h: 12, min: 0 };
const rules = (text: string) => parseSmartLog(text, CATS, NOW);
const status = (over: Partial<CatStatus>): CatStatus => ({ status: "needs_care", needsHelp: true, reasons: ["no_feed_today"], notes: [], daysSinceSeen: 0, fedToday: false, ...over });
const cat = (id: string, name: string, s: Partial<CatStatus>) => ({ id, name, status: status(s) }) as unknown as CatWithStatus;
const TODAY_CATS = [cat("a", "Mochi", {}), cat("b", "Oreo", { status: "not_seen", reasons: ["not_seen"], daysSinceSeen: 4 }), cat("c", "Kopi", { reasons: ["follow_up_open"] })];
const today = { cats: TODAY_CATS, attention: [TODAY_CATS[2], TODAY_CATS[1], TODAY_CATS[0]], revision: 7 };
const KOPI = { name: "Kopi", coat: "brown tabby", markings: "white chin", personalityFacts: ["waits by the bike rack in the evening", "shy with strangers"] };

describe("worker client failure modes", () => {
  it("providers disabled: no network call is made", async () => {
    process.env.AI_PROVIDER = "off";
    expect(await generateText([{ role: "user", content: "hi" }], { maxTokens: 5, timeoutMs: 500 })).toMatchObject({ ok: false, reason: "disabled" });
    expect(await analyseImage(Buffer.from("x"))).toMatchObject({ ok: false, reason: "disabled" });
    expect(await transcribeWav(Buffer.from("x"))).toMatchObject({ ok: false, reason: "disabled" });
    expect(calls).toBe(0);
  });

  it("writing help switched off (the default): the language model is never called, while photos and voice still are", async () => {
    delete process.env.AI_WRITING;
    expect(await generateText([{ role: "user", content: "hi" }], { maxTokens: 5, timeoutMs: 500 })).toMatchObject({ ok: false, reason: "disabled" });
    expect(calls).toBe(0);
    mode = { kind: "raw", status: 200, body: JSON.stringify({ model: "stub-asr", text: "fed mochi" }) };
    await transcribeWav(Buffer.from("x"));
    expect(calls).toBeGreaterThan(0); // speech-to-text does not depend on the writing switch
  });

  it("sends the shared secret and accepts a well-formed reply", async () => {
    mode = { kind: "text", text: "hello" };
    const r = await generateText([{ role: "user", content: "hi" }], { maxTokens: 5, timeoutMs: 2000 });
    expect(r).toMatchObject({ ok: true, data: { text: "hello" }, model: "stub-model" });
    expect(lastAuth).toBe("Bearer stub-secret");
  });

  it("timeout: a worker that never answers is abandoned at the deadline", async () => {
    mode = { kind: "hang" };
    const started = Date.now();
    const r = await generateText([{ role: "user", content: "hi" }], { maxTokens: 5, timeoutMs: 300 });
    expect(r).toMatchObject({ ok: false, reason: "timeout" });
    expect(Date.now() - started).toBeLessThan(4000);
  });

  it("the model's own deadline overrun is reported as a timeout, not as text", async () => {
    mode = { kind: "timedOut" };
    expect(await generateText([{ role: "user", content: "hi" }], { maxTokens: 5, timeoutMs: 1000 })).toMatchObject({ ok: false, reason: "timeout" });
  });

  it("malformed output: wrong shape, wrong type and non-JSON are all rejected", async () => {
    for (const body of ['{"nope":1}', '{"model":"m","text":42,"ms":1,"timedOut":false}', "<html>oops</html>"]) {
      mode = { kind: "raw", status: 200, body };
      const r = await generateText([{ role: "user", content: "hi" }], { maxTokens: 5, timeoutMs: 1500 });
      expect(r.ok, body).toBe(false);
    }
    mode = { kind: "raw", status: 200, body: JSON.stringify({ cats: 1, people: 0, objects: [], usedCrop: true, embedding: { model: "m", vector: ["a", "b"] } }) };
    expect(await analyseImage(Buffer.from("x"))).toMatchObject({ ok: false, reason: "invalid_output" });
  });

  it("server errors, overload and an unreachable worker become distinct, non-throwing failures", async () => {
    mode = { kind: "raw", status: 500, body: "{}" };
    expect(await generateText([{ role: "user", content: "hi" }], { maxTokens: 5, timeoutMs: 1000 })).toMatchObject({ ok: false, reason: "unavailable" });
    mode = { kind: "raw", status: 429, body: "{}" };
    expect(await generateText([{ role: "user", content: "hi" }], { maxTokens: 5, timeoutMs: 1000 })).toMatchObject({ ok: false, reason: "busy" });
    const url = process.env.WORKER_URL;
    process.env.WORKER_URL = "http://127.0.0.1:9"; // nothing listens here
    try {
      expect(await generateText([{ role: "user", content: "hi" }], { maxTokens: 5, timeoutMs: 1500 })).toMatchObject({ ok: false });
    } finally {
      process.env.WORKER_URL = url;
    }
  });
});

describe("smart log: the model can only add unticked suggestions that the words support", () => {
  it("unusable output yields no suggestions and the rule-based parse stands", async () => {
    const r = rules("Fed Mochi half a can, she's limping");
    expect(r.actions.map((a) => a.type)).toEqual(["fed"]);
    for (const raw of ["", "I think the cat was fed.", '{"done":"fed"}', '{"done":[1,2]}']) expect(crossCheck(raw, "Fed Mochi half a can", r), raw).toBeNull();
    mode = { kind: "text", text: "not json at all" };
    expect((await assist("Fed Mochi half a can, she's limping", CATS, r, 1000)).assist).toBeNull();
    mode = { kind: "hang" };
    const slow = await assist("Fed Mochi half a can, she's limping", CATS, r, 300);
    expect(slow.assist).toBeNull();
    expect(slow.run).toMatchObject({ ok: false, reason: "timeout" });
  });

  it("a model that contradicts a negation is overruled", () => {
    const text = "Didn't feed Mochi today, bowl was still full";
    const r = rules(text);
    expect(r.actions.map((a) => a.type)).not.toContain("fed");
    const a = crossCheck('{"cat":"Mochi","done":["fed"],"not_done":[],"concern":null}', text, r);
    expect(a).toMatchObject({ suggestions: [], dropped: 1 });
  });

  it("plans and hearsay are not logged even when the model says they happened", () => {
    for (const text of ["I'll feed Oreo after work", "Should I give Mochi her medicine?", "Neighbour said someone fed Oreo already"]) {
      const r = rules(text);
      const a = crossCheck('{"cat":"Oreo","done":["fed","medication"],"not_done":[],"concern":null}', text, r);
      expect(r.actions, text).toEqual([]);
      expect(a?.suggestions, text).toEqual([]);
    }
  });

  it("an action with no supporting words is dropped; an invented action type is dropped", () => {
    const text = "Saw Mochi by the bins";
    const a = crossCheck('{"cat":"Mochi","done":["vet","teleported","fed"],"not_done":[],"concern":null}', text, rules(text));
    expect(a?.suggestions).toEqual([]);
    expect(a?.dropped).toBe(3);
  });

  it("a concern must be the writer's own words", () => {
    const text = "Fed Oreo a scoop of kibble";
    const a = crossCheck('{"cat":"Oreo","done":["fed"],"not_done":[],"concern":"bleeding from the ear"}', text, rules(text));
    expect(a).toMatchObject({ concern: null, dropped: 1 });
  });

  it("suggestions are never pre-selected facts: they are marked inferred", () => {
    const text = "Oreo had her dinner by the planter";
    const r = rules(text);
    const a = crossCheck('{"cat":"Oreo","done":["fed"],"not_done":[],"concern":null}', text, r);
    for (const s of [...r.actions, ...(a?.suggestions ?? [])].filter((x) => x.type === "fed")) expect(s.support).toBe("inferred");
  });
});

describe("daily summary: the model only orders engine facts", () => {
  it("falls back to the template when the model is off, slow or malformed — and says which", async () => {
    process.env.AI_PROVIDER = "off";
    const off = await dailySummary("n1", "2026-12-20", today);
    expect(off).toMatchObject({ source: "template", fallback: "disabled", model: null });
    expect(off.lines.map((l) => l.name)).toEqual(["Kopi", "Oreo", "Mochi"]);
    process.env.AI_PROVIDER = "local";
    clearSummaryCache();
    mode = { kind: "text", text: "Sure! Here is your summary: all cats are great." };
    expect(await dailySummary("n1", "2026-12-20", today)).toMatchObject({ source: "template", fallback: expect.stringMatching(/invalid_output|rejected/) });
  });

  it("uses a valid order, binds each line to a cat id and reason codes, and caches per revision", async () => {
    mode = { kind: "text", text: '{"order":["A","C","B"],"lead":"Kopi first: a neighbour asked for a check."}' };
    const s = await dailySummary("n1", "2026-12-20", today);
    expect(s.source).toBe("ai");
    expect(s.leadSource).toBe("ai"); // the model's own sentence, accepted by the grounding check
    // keys follow the engine's attention order (A = Kopi, B = Oreo, C = Mochi); the model asked for Kopi, Mochi, Oreo
    expect(s.lines.map((l) => [l.catId, l.reasons])).toEqual([["c", ["follow_up_open"]], ["a", ["no_feed_today"]], ["b", ["not_seen"]]]);
    const before = calls;
    await dailySummary("n1", "2026-12-20", today);
    expect(calls).toBe(before); // cached
    mode = { kind: "text", text: '{"order":["A"],"lead":""}' };
    const noLead = await dailySummary("n1", "2026-12-20", { ...today, revision: 8 });
    expect(calls).toBe(before + 1); // new revision → regenerated
    expect([noLead.source, noLead.leadSource]).toEqual(["ai", "template"]); // order accepted, no lead: the screen must not repeat the headline as if the model wrote it
    await dailySummary("n2", "2026-12-20", today);
    expect(calls).toBe(before + 2); // another neighbourhood never shares a cache entry
  });

  it("rejects output that refers to anything outside the facts", () => {
    expect(applyModelOrder('{"order":["Z"]}', TODAY_CATS)).toBeNull();
    expect(applyModelOrder('{"order":["Ginger"]}', TODAY_CATS)).toBeNull();
    expect(applyModelOrder('{"order":[]}', TODAY_CATS)).toBeNull();
    expect(applyModelOrder("order: A, B", TODAY_CATS)).toBeNull();
  });

  it("an open follow-up is never buried, whatever order the model gives", () => {
    const r = applyModelOrder('{"order":["A","B","C"]}', TODAY_CATS);
    expect(r?.ordered.map((c) => c.name)).toEqual(["Kopi", "Mochi", "Oreo"]);
  });

  it("drops a lead line that invents a claim, a number or another cat", () => {
    for (const lead of ["Kopi is seriously injured and needs a vet", "Kopi has been missing for 9 days", "Kopi and Oreo are fighting", "Check the bins at Block 12"]) {
      const r = applyModelOrder(JSON.stringify({ order: ["C"], lead }), TODAY_CATS);
      expect(r?.lead, lead).toBeNull();
    }
  });

  it("template wording comes from the status engine", () => {
    const t = templateSummary(today, "2026-12-20");
    expect(t.lead).toBe("3 of 3 cats could use a neighbour's attention.");
    expect(t.lines[1].text).toMatch(/4 days/);
  });
});

describe("character bio: approved facts only", () => {
  const facts = bioFacts(KOPI);
  it("accepts a draft that only restates the facts and traces each sentence to them", () => {
    const v = validateBio("Kopi is a brown tabby with a white chin. Kopi waits by the bike rack in the evening and is shy with strangers.", "Kopi", facts);
    expect(v).toMatchObject({ ok: true });
    expect(v.refs.sort()).toEqual(["coat", "fact:0", "fact:1", "markings"]);
  });

  it("rejects invented traits, an assumed sex, unsafe text and sentences with no source", () => {
    expect(validateBio("Kopi is a brown tabby who loves tuna and chin scratches from children.", "Kopi", facts)).toMatchObject({ ok: false, reasons: expect.arrayContaining(["unsupported_words"]) });
    expect(validateBio("Kopi is a brown tabby. She is shy with strangers.", "Kopi", facts).reasons).toContain("assumed_sex");
    expect(validateBio("Kopi is a brown tabby. Kopi is Kopi.", "Kopi", facts).reasons).toContain("untraceable_sentence");
    expect(validateBio("A brown tabby with a white chin, shy with strangers.", "Kopi", facts).reasons).toContain("name_missing");
  });

  it("a model draft with invented traits is discarded for the template, and the reason is reported", async () => {
    mode = { kind: "text", text: "Kopi is a playful brown tabby who adores salmon and naps on the piano." };
    const { draft } = await draftBio(KOPI, 1000);
    expect(draft).toMatchObject({ source: "template", fallback: "rejected", model: null });
    expect(draft.rejectedWords.length).toBeGreaterThan(0);
    expect(validateBio(draft.text, "Kopi", facts).ok).toBe(true);
  });

  it("gendered pronouns the model adds are replaced by the name, never kept, and the draft is still checked", async () => {
    expect(neutralisePronouns("She is shy. People greet her. Her tail is white, and he keeps his distance.", "Kopi"))
      .toBe("Kopi is shy. People greet Kopi. Their tail is white, and Kopi keeps their distance.");
    mode = { kind: "text", text: "Kopi is a brown tabby with a white chin. She is shy with strangers." };
    const ok = await draftBio(KOPI, 1000);
    expect(ok.draft.source).toBe("ai");
    expect(ok.draft.text).toBe("Kopi is a brown tabby with a white chin. Kopi is shy with strangers.");
    expect(ok.draft.text).not.toMatch(/\b(she|her|he|his|him)\b/i);
    // the swap does not rescue an invented trait
    mode = { kind: "text", text: "Kopi is a brown tabby. She adores salmon." };
    expect((await draftBio(KOPI, 1000)).draft).toMatchObject({ source: "template", fallback: "rejected" });
    // when a neighbour's note already says "her", the model may say "she" — and may not switch to "he"
    const noted = bioFacts({ ...KOPI, personalityFacts: ["keeps her distance", "shy with strangers"] });
    expect(validateBio("Kopi is a brown tabby with a white chin. She keeps her distance and is shy with strangers.", "Kopi", noted).ok).toBe(true);
    expect(validateBio("Kopi is a brown tabby with a white chin. He keeps his distance.", "Kopi", noted).ok).toBe(false);
    // field names such as "coat" add no claim
    expect(validateBio("Kopi has a brown tabby coat with a white chin. Kopi is shy with strangers.", "Kopi", facts).ok).toBe(true);
  });

  it("model off or timing out: template draft, labelled", async () => {
    process.env.AI_PROVIDER = "off";
    expect((await draftBio(KOPI, 500)).draft).toMatchObject({ source: "template", fallback: "disabled" });
    process.env.AI_PROVIDER = "local";
    mode = { kind: "hang" };
    expect((await draftBio(KOPI, 300)).draft).toMatchObject({ source: "template", fallback: "timeout" });
  });

  it("with no approved facts there is nothing to draft from", async () => {
    const { draft } = await draftBio({ name: "Kopi", coat: null, markings: null, personalityFacts: [] }, 500);
    expect(draft.fallback).toBe("no_facts");
    expect(calls).toBe(0);
    expect(templateBio("Kopi", facts)).toMatch(/Kopi/);
  });
});

describe("captions and the report helper", () => {
  it("captions: grounded in the cat's name, coat and benign objects; nothing about people or places", () => {
    expect(validateCaption("Mochi beside the bench.", "Mochi", "calico", ["bench"])).toBe(true);
    expect(validateCaption("Mochi with the nice auntie from Block 12.", "Mochi", "calico", ["bench"])).toBe(false);
    expect(validateCaption("A cat beside the bench.", "Mochi", "calico", ["bench"])).toBe(false);
    for (const c of templateCaptions("Mochi", ["bench"])) expect(validateCaption(c, "Mochi", "calico", ["bench"]), c).toBe(true);
  });

  it("captions: rejected or unavailable model output falls back to template captions", async () => {
    mode = { kind: "text", text: '{"captions":["Mochi plotting world domination at 12 Elm Street","Call 91234567 about Mochi"]}' };
    const bad = await suggestCaptions("Mochi", "calico", ["bench"], 1000);
    expect(bad.suggestions.every((s) => s.source === "template")).toBe(true);
    expect(bad.fallback).not.toBeNull();
    process.env.AI_PROVIDER = "off";
    expect((await suggestCaptions("Mochi", "calico", [], 500)).fallback).toBe("disabled");
  });

  const original = "That horrible man from block four obviously hates cats. I saw him throw a stone at the grey cat near the bins at about 8pm on Tuesday. He should be arrested!!";
  it("report helper: flags judgement words and the fallback adds nothing new", () => {
    expect(flaggedWords(original)).toEqual(expect.arrayContaining(["horrible", "obviously"]));
    const t = templateNeutral(original);
    expect(t).not.toMatch(/horrible|obviously/i);
    expect(grounded(t, stems(original)).ok).toBe(true);
    expect(t).toMatch(/throw a stone at the grey cat near the bins at about 8pm on Tuesday/);
  });

  it("report helper: a model rewrite that adds or changes facts is rejected", async () => {
    expect(validateNeutral("At about 8pm on Tuesday I saw a man throw a stone at the grey cat near the bins.", original).ok).toBe(true);
    expect(validateNeutral("At about 9pm on Tuesday I saw a man throw a brick at the grey cat and it was bleeding.", original).ok).toBe(false);
    mode = { kind: "text", text: "At about 9pm on Tuesday a drunk man threw a brick at the grey cat and broke its leg." };
    const { draft } = await neutralDraft(original, 1000);
    expect(draft).toMatchObject({ source: "template", fallback: "rejected" });
    expect(draft.text).toBe(templateNeutral(original));
    mode = { kind: "text", text: "At about 8pm on Tuesday I saw a man throw a stone at the grey cat near the bins." };
    expect((await neutralDraft(original, 1000)).draft).toMatchObject({ source: "ai", fallback: null });
    process.env.AI_PROVIDER = "off";
    expect((await neutralDraft(original, 500)).draft).toMatchObject({ source: "template", fallback: "disabled" });
  });
});

describe("identify ranking: candidates, never a forced match", () => {
  const m = (catId: string, similarity: number, photoId = `${catId}-${similarity}`) => ({ catId, photoId, similarity });
  it("returns nothing when every score is under the floor", () => {
    expect(rankCandidates([m("a", IDENTIFY.floor - 0.01), m("b", 0.2)])).toEqual([]);
    expect(rankCandidates([])).toEqual([]);
  });

  it("returns at most three cats, best reference per cat, highest first", () => {
    const r = rankCandidates([m("a", 0.86), m("a", 0.95, "a-best"), m("b", 0.9), m("c", 0.88), m("d", 0.87), m("e", 0.83)]);
    expect(r.map((x) => x.catId)).toEqual(["a", "b", "c"]);
    expect(r[0]).toMatchObject({ bestPhotoId: "a-best", refs: 2 });
  });

  it("uses the thresholds that were tested on unseen cats, with three references per cat", () => {
    // docs/evidence/reid/frozen.json, secondary configuration. Changing these means re-running the evaluation.
    expect(IDENTIFY).toEqual({ floor: 0.815, strong: 0.85, margin: 0.05, maxCandidates: 3 });
    expect(REFERENCES_PER_CAT).toBe(3);
    // the earlier floor let almost every unknown cat through; a score between the two is no longer a match
    expect(rankCandidates([m("a", 0.7)])).toEqual([]);
  });

  it("the internal 'closer' band needs a strong score AND a clear lead (the app shows every match as 'possible')", () => {
    expect(rankCandidates([m("a", 0.95), m("b", 0.83)])[0].band).toBe("closer");
    expect(rankCandidates([m("a", 0.95), m("b", 0.93)]).map((x) => x.band)).toEqual(["possible", "possible"]);
    expect(rankCandidates([m("a", IDENTIFY.strong - 0.02)])[0].band).toBe("possible");
  });

  it("when nothing reaches the floor, lists the nearest three cats as similar-looking, and only then", () => {
    const below = [m("a", 0.5), m("a", 0.7, "a-best"), m("b", 0.8), m("c", 0.3), m("d", 0.1)];
    expect(rankCandidates(below)).toEqual([]);
    const near = similarLooking(below);
    expect(near.map((x) => x.catId)).toEqual(["b", "a", "c"]);
    expect(near[1].bestPhotoId).toBe("a-best");
    expect(near.every((x) => x.band === "possible")).toBe(true); // never promoted to anything stronger
    // as soon as one cat is a possible match, the similar-looking list is empty: the two are never mixed
    expect(similarLooking([...below, m("e", 0.9)])).toEqual([]);
    expect(similarLooking([])).toEqual([]);
    expect(similarLooking([m("a", Number.NaN)])).toEqual([]);
  });
});
