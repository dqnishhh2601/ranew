import { describe, expect, it } from "vitest";
import { snapNames } from "@/lib/smartlog/names";
import { parseAmount, parseSmartLog, parseTime, type CatRef } from "@/lib/smartlog/rules";

const CATS: CatRef[] = [
  { id: "m", name: "Mochi", aliases: ["Mo"] }, { id: "o", name: "Oreo", aliases: ["Tux"] }, { id: "k", name: "Kopi", aliases: [] },
  { id: "g", name: "Ginger", aliases: ["Uncle G"] }, { id: "p", name: "Pepper", aliases: [] }, { id: "y", name: "Kaya", aliases: [] },
];
const NOW = { y: 2026, m: 12, d: 24, h: 15, min: 0 };
const parse = (t: string) => parseSmartLog(t, CATS, NOW);
const types = (t: string) => parse(t).actions.filter((a) => a.support === "stated").map((a) => a.type).sort();

describe("smart log rules", () => {
  it("drafts the headline example", () => {
    const p = parse("Fed Mochi half a can, she's limping");
    expect(p.catId).toBe("m");
    expect(p.actions).toHaveLength(1);
    expect(p.actions[0]).toMatchObject({ type: "fed", amount: 0.5, unit: "can", support: "stated" });
    expect(p.observation).toBe("limping");
    expect(p.concern).toMatchObject({ category: "moving_oddly", phrase: "limping", hedged: false });
    expect(p.time.kind).toBe("now");
    expect(p.directlySeen).toBe(true);
  });

  it("never records a negated action", () => {
    for (const t of ["I didn't feed Mochi", "did not feed Mochi today", "Mochi was not fed", "forgot to feed Mochi", "couldn't feed Kopi, no food left"]) {
      const p = parse(t);
      expect(p.actions, t).toHaveLength(0);
      expect(p.rejected.map((r) => [r.type, r.why]), t).toContainEqual(["fed", "negated"]);
    }
  });

  it("never records a planned or possible action", () => {
    for (const t of ["Might feed her later", "I will feed Mochi tonight", "going to brush Ginger tomorrow", "need to take Pepper to the vet", "should I feed Kopi?", "can someone feed Oreo"]) {
      expect(parse(t).actions, t).toHaveLength(0);
    }
    expect(parse("Might feed her later").rejected[0]).toMatchObject({ type: "fed", why: "not_yet" });
  });

  it("does not treat someone else's account as the author's action", () => {
    const p = parse("Ben said he fed Oreo");
    expect(p.actions).toHaveLength(0);
    expect(p.rejected[0]).toMatchObject({ type: "fed", why: "hearsay" });
  });

  it("handles multiple actions and details", () => {
    expect(types("Fed Ginger and gave her water, then brushed her")).toEqual(["fed", "groomed", "water"]);
    expect(parse("gave Ginger a haircut").actions[0]).toMatchObject({ type: "groomed", detail: "haircut" });
    expect(parse("trimmed Pepper's nails").actions[0]).toMatchObject({ type: "groomed", detail: "nails" });
    expect(parse("took Kopi to the vet for sterilisation").actions[0]).toMatchObject({ type: "vet", detail: "sterilisation" });
  });

  it("keeps food left without a sighting separate from seeing the cat", () => {
    const p = parse("Left food for Oreo but didn't see him");
    expect(types("Left food for Oreo but didn't see him")).toEqual(["fed"]);
    expect(p.directlySeen).toBe(false);
    expect(parse("saw Oreo by the car park").directlySeen).toBe(true);
    expect(parse("fed Kaya").directlySeen).toBeNull();
  });

  it("flags conflicting or missing cats instead of choosing", () => {
    const both = parse("Fed Mochi, or was it Kopi");
    expect(both.catId).toBeNull();
    expect(both.cats.map((c) => c.name).sort()).toEqual(["Kopi", "Mochi"]);
    expect(parse("fed her half a can").catId).toBeNull();
    const fuzzy = parse("fed mochy one pouch");
    expect(fuzzy.catId).toBe("m");
    expect(fuzzy.cats[0].fuzzy).toBe(true);
    expect(parse("made more copies of the paper").cats).toHaveLength(0);
  });

  it("parses amounts without inventing them", () => {
    expect(parseAmount("fed half a can")).toMatchObject({ amount: 0.5, unit: "can" });
    expect(parseAmount("two pouches")).toMatchObject({ amount: 2, unit: "pouch" });
    expect(parseAmount("one and a half cans")).toMatchObject({ amount: 1.5, unit: "can" });
    expect(parseAmount("50 g of kibble")).toMatchObject({ amount: 50, unit: "g" });
    expect(parseAmount("a tin")).toMatchObject({ amount: 1, unit: "can" });
    expect(parseAmount("fed her")).toBeNull();
    const inferred = parse("Mochi half a can");
    expect(inferred.actions[0]).toMatchObject({ type: "fed", support: "inferred", amount: 0.5 });
  });

  it("only produces a time that was stated", () => {
    expect(parseTime("fed mochi", NOW).time).toEqual({ kind: "now", localTime: null, phrase: null });
    expect(parseTime("fed mochi 2 hours ago", NOW).time).toMatchObject({ kind: "stated", localTime: "2026-12-24T13:00" });
    expect(parseTime("fed mochi half an hour ago", NOW).time).toMatchObject({ kind: "stated", localTime: "2026-12-24T14:30" });
    expect(parseTime("fed mochi at 7:30 am", NOW).time).toMatchObject({ kind: "stated", localTime: "2026-12-24T07:30" });
    expect(parseTime("fed mochi at 9pm", NOW).time).toMatchObject({ kind: "stated", localTime: "2026-12-23T21:00" });
    expect(parseTime("fed mochi yesterday at 6pm", NOW).time).toMatchObject({ kind: "stated", localTime: "2026-12-23T18:00" });
    const vague = parseTime("fed mochi this morning", NOW);
    expect(vague.time).toMatchObject({ kind: "vague", localTime: null, phrase: "this morning" });
    expect(vague.notes[0]).toContain("won't guess");
  });

  it("treats health words as a possible concern, keeps hedges, and ignores good news", () => {
    expect(parse("Kopi seems a bit thin, fed him a scoop").concern).toMatchObject({ category: "observation", hedged: true });
    expect(parse("Kaya has a runny eye").concern?.category).toBe("eyes_or_skin");
    expect(parse("Pepper is not eating").concern?.category).toBe("not_eating");
    expect(parse("Pepper is not eating").actions).toHaveLength(0);
    expect(parse("Mochi is no longer limping, fed her").concern).toBeNull();
    expect(parse("is Mochi limping?").concern).toBeNull();
  });
});

describe("voice transcripts: near-miss cat names are snapped onto the neighbourhood's own names, visibly", () => {
  const NAMES = CATS.flatMap((c) => [c.name, ...c.aliases]);

  it("repairs the transcript the real speech model produced for the voice fixture", () => {
    const r = snapNames("Fedmachi half a can. She is limping.", NAMES);
    expect(r.text).toBe("Fed Mochi half a can. She is limping.");
    expect(r.changes).toEqual([{ heard: "Fedmachi", read: "Fed Mochi" }]);
    // and the repaired sentence now parses as the speaker meant
    const p = parse(r.text);
    expect(p.catId).toBe("m");
    expect(p.actions.filter((a) => a.support === "stated").map((a) => a.type)).toEqual(["fed"]);
    expect(p.concern?.phrase).toMatch(/limping/);
  });

  it("fixes a one-letter slip and leaves correct names and ordinary words alone", () => {
    expect(snapNames("saw mocha by the bench", NAMES)).toEqual({ text: "saw Mochi by the bench", changes: [{ heard: "mocha", read: "Mochi" }] });
    expect(snapNames("Fed Mochi and Oreo, then left food for Pepper", NAMES).changes).toEqual([]);
    expect(snapNames("The leftover kibble was fed to the gingery one near the finger post", NAMES).changes).toEqual([]);
    expect(snapNames("Peppers and a peppery smell by the bins, a kayak on the grass", NAMES).changes).toEqual([]);
  });

  it("does nothing when two cats fit equally well, and never uses very short names", () => {
    expect(snapNames("fed moshi", ["Mochi", "Moshe"]).changes).toEqual([]); // ambiguous: the person decides
    expect(snapNames("mop the floor", ["Mo"]).changes).toEqual([]);
    expect(snapNames("", NAMES)).toEqual({ text: "", changes: [] });
  });
});
