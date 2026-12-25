// The guest game's rules and wording, with no database: what a player is shown, what the server's key decides,
// and that neither leaks into the other. The stage and credit rules themselves live in the database and are
// exercised in tests/db/guest-game.test.ts.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  GUEST_LIFETIME_HOURS, GUEST_OPTION_IDS, GUEST_REVIEWER, GUEST_SAMPLES, GUEST_SCAN_NOTICE, GUEST_TASK_KIND, GUEST_TASK_UNAVAILABLE_LINE,
  buildGuestTask, guestTaskKey, guestTaskVariant, guestTogether, nextDayLine, parseGuestTaskKey, storyDayLabel,
  type GuestTaskCat, type GuestTaskSeq, type GuestTaskView,
} from "@/lib/guestGame";
import * as lib from "@/lib/guestGame";
import { GUEST_TTL_HOURS, guestTtlHours } from "@/server/auth";
import { IDENTIFY_EXAMPLES, exampleInfo, readExample } from "@/server/ai/examples";
import { checkGuestTask, simulatedReview } from "@/server/game/guestTasks";

const ROOT = process.cwd();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// The six demo cats exactly as scripts/lib/seed-demo.ts seeds them. "the seed still says this" below fails
// if the seed changes, so the authored tasks cannot quietly drift away from the profiles they quote.
const DEMO: GuestTaskCat[] = [
  { id: id(1), name: "Mochi", markings: "Dark ears and tail, pale blue eyes" },
  { id: id(2), name: "Oreo", markings: "Dark mask over both eyes, white muzzle and chest" },
  { id: id(3), name: "Kopi", markings: "Dark stripes along the back, short tail" },
  { id: id(4), name: "Ginger", markings: "Pale freckles on the forehead, faint rings on the tail" },
  { id: id(5), name: "Pepper", markings: "White paws" },
  { id: id(6), name: "Kaya", markings: "Orange patch over one eye" },
];
const OTHER: GuestTaskCat[] = [
  { id: id(7), name: "Newcomer", markings: "Grey tabby, long whiskers" },
  { id: id(8), name: "Biscuit", markings: null },
];
const ALL = [...DEMO, ...OTHER];
const SEQS: GuestTaskSeq[] = [1, 2, 3];
const everyTask = () => ALL.flatMap((cat) => SEQS.map((seq) => ({ cat, seq, view: buildGuestTask(cat, seq, seq) })));
const verdicts = (cat: GuestTaskCat, seq: GuestTaskSeq, view: GuestTaskView) => view.options.map((o) => ({ ...o, ...checkGuestTask(cat, seq, o.id) }));
const rightOne = (cat: GuestTaskCat, seq: GuestTaskSeq, view: GuestTaskView) => verdicts(cat, seq, view).find((v) => v.correct)!;

describe("task 1 is written from each demo cat's own profile", () => {
  it("the seed still says this", () => {
    const seed = readFileSync(path.join(ROOT, "scripts", "lib", "seed-demo.ts"), "utf8");
    for (const c of DEMO) expect(seed, c.name).toContain(`name: "${c.name}"`);
    for (const c of DEMO) expect(seed, c.name).toContain(`markings: "${c.markings}"`);
  });

  it("every demo cat has its own case, and any other demo cat gets one built around its markings", () => {
    expect(DEMO.map((c) => guestTaskVariant(c, 1))).toEqual(["mochi", "oreo", "kopi", "ginger", "pepper", "kaya"]);
    for (const c of OTHER) expect(guestTaskVariant(c, 1)).toBe("generic");
    for (const c of ALL) {
      const v = buildGuestTask(c, 1, 1);
      expect(v.kind).toBe("profile_correction");
      expect(v.evidence).toHaveLength(4);
      expect(v.evidence[0].text).toBe(c.markings ? `Markings: ${c.markings}` : "No markings recorded yet.");
      // a requested change, then two observations supplied separately by two different fictional neighbours
      expect(v.evidence[1].label).toBe("Requested correction");
      expect(v.evidence[2].who).toMatch(/noted independently/);
      expect(v.evidence[3].who).toMatch(/noted independently/);
      expect(v.evidence[2].who).not.toBe(v.evidence[3].who);
      expect(v.options).toHaveLength(3);
      expect(v.options.filter((o) => /observations disagree/.test(o.label))).toHaveLength(1);
    }
  });

  it("exactly one option is supported, and every option has its own reasoned feedback", () => {
    for (const c of ALL) {
      const view = buildGuestTask(c, 1, 1);
      const vs = verdicts(c, 1, view);
      expect(vs.filter((v) => v.correct), c.name).toHaveLength(1);
      for (const v of vs) expect(v.feedback.length, `${c.name} ${v.id}`).toBeGreaterThan(60);
      expect(new Set(vs.map((v) => v.feedback)).size).toBe(3);
      const right = vs.find((v) => v.correct)!;
      // the supported statement is never "they disagree", and it is the narrower of the two changes on offer
      expect(right.label).not.toMatch(/disagree/);
      const other = vs.find((v) => !v.correct && !/disagree/.test(v.label))!;
      expect(other.label).toMatch(/both|with a/i);
      expect(right.feedback).toMatch(/^Yes\./);
      for (const v of vs.filter((x) => !x.correct)) expect(v.feedback).toMatch(/^Not quite\./);
      // the feedback names the fictional observers shown in the evidence, so it reasons from what was on the page
      const observers = [view.evidence[2].who, view.evidence[3].who].map((w) => w.split(" (")[0]);
      for (const o of observers) expect(right.feedback, c.name).toContain(o);
    }
  });

  it("never invents a health condition or a place", () => {
    for (const c of ALL) {
      const text = JSON.stringify(buildGuestTask(c, 1, 1)) + " " + GUEST_OPTION_IDS.map((o) => checkGuestTask(c, 1, o).feedback).join(" ");
      expect(text).not.toMatch(/\b(sick|ill|injured|injury|wound|wounded|limp|limping|thin|skinny|disease|infection|pregnant|vet|blind|deaf|mange|fleas?|scar|hurt|hungry)\b/i);
      expect(text).not.toMatch(/\b(block|blk|unit|#\d|street|avenue|void deck|bin centre)\b/i);
    }
  });
});

describe("tasks 2 and 3", () => {
  it("task 2: two fictional neighbours plan to feed, the log shows a feed 40 minutes ago, and the supported reply is to say so and skip", () => {
    for (const c of ALL) {
      const view = buildGuestTask(c, 2, 2);
      expect(view.kind).toBe("coordination");
      expect(view.evidence[0].text).toMatch(/fed 40 minutes ago/);
      expect(view.evidence).toHaveLength(3);
      const vs = verdicts(c, 2, view);
      expect(vs.filter((v) => v.correct)).toHaveLength(1);
      const right = vs.find((v) => v.correct)!;
      expect(right.label).toMatch(/skip/i);
      expect(right.label).toMatch(/in the request/);
      for (const v of vs) {
        if (/go ahead|second dinner|say nothing/i.test(v.label)) expect(v.feedback).toMatch(/double feeding/);
        if (/look for|to find|go out/i.test(v.label)) expect(v.feedback).toMatch(/never part of a Ranew task/);
        expect(v.feedback.length).toBeGreaterThan(60);
      }
      expect(vs.filter((v) => /never part of a Ranew task/.test(v.feedback))).toHaveLength(1);
      expect(vs.filter((v) => /double feeding/.test(v.feedback))).toHaveLength(1);
    }
  });

  it("task 3: the note that must not be shared is the one naming an exact spot, and the feedback explains broad areas and private reports", () => {
    for (const c of ALL) {
      const view = buildGuestTask(c, 3, 3);
      expect(view.kind).toBe("safe_record");
      expect(view.evidence).toHaveLength(3);
      const vs = verdicts(c, 3, view);
      expect(vs.filter((v) => v.correct)).toHaveLength(1);
      const exact = /\b(Block \d+|unit #\d+|bin centre|under the stairs)\b/;
      view.evidence.forEach((e, i) => expect(exact.test(e.text), `${c.name} note ${i + 1}`).toBe(vs[i].correct));
      const right = vs.find((v) => v.correct)!;
      expect(right.feedback).toMatch(/broad area/);
      expect(right.feedback).toMatch(/private report/);
      for (const v of vs.filter((x) => !x.correct)) expect(v.feedback).toMatch(/fine as written/);
    }
  });

  it("one kind per task, in order", () => {
    expect(GUEST_TASK_KIND).toEqual({ 1: "profile_correction", 2: "coordination", 3: "safe_record" });
  });
});

describe("the view never carries the answer", () => {
  it("has exactly the agreed fields, and option ids are positions that say nothing about which is right", () => {
    for (const { cat, seq, view } of everyTask()) {
      expect(Object.keys(view).sort()).toEqual(["evidence", "intro", "key", "kind", "options", "question", "seq", "storyDay", "title"]);
      expect(view.options.map((o) => o.id)).toEqual(["a", "b", "c"]);
      for (const o of view.options) expect(Object.keys(o).sort()).toEqual(["id", "label"]);
      for (const e of view.evidence) expect(Object.keys(e).sort()).toEqual(["label", "text", "who"]);
      expect(view.key).toBe(guestTaskKey(cat.id, seq));
      expect(JSON.stringify(view)).not.toMatch(/"correct"|isCorrect|feedback|"role"|"answer"|"supported"/i);
      // none of the feedback, right or wrong, is in what the player is sent
      for (const o of GUEST_OPTION_IDS) expect(JSON.stringify(view)).not.toContain(checkGuestTask(cat, seq, o).feedback.slice(0, 40));
    }
  });

  it("the right position differs from cat to cat, so an id cannot be learned", () => {
    for (const seq of SEQS) {
      const positions = new Set(DEMO.map((c) => rightOne(c, seq, buildGuestTask(c, seq, 1)).id));
      expect(positions.size, `task ${seq}`).toBeGreaterThanOrEqual(2);
    }
    expect(new Set(DEMO.map((c) => rightOne(c, 1, buildGuestTask(c, 1, 1)).id)).size).toBe(3);
  });

  it("the browser-safe module exports no checker, and no browser file imports the server's key", () => {
    expect(Object.keys(lib).filter((k) => /check|answer|feedback|review$/i.test(k))).toEqual([]);
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = path.join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(name)) {
          const src = readFileSync(p, "utf8");
          const client = /^\s*["']use client["']/.test(src) || p.includes(`${path.sep}components${path.sep}`) || p.includes(`${path.sep}lib${path.sep}`);
          if (client && /(from|import)\s*\(?\s*["'][^"']*server\/game\/guestTasks["']/.test(src)) offenders.push(path.relative(ROOT, p));
        }
      }
    };
    walk(path.join(ROOT, "src"));
    expect(offenders).toEqual([]);
  });

  it("an option that is not on the page is refused, and the task key round-trips", () => {
    expect(() => checkGuestTask(DEMO[0], 1, "d")).toThrow();
    expect(() => checkGuestTask(DEMO[0], 1, "")).toThrow();
    expect(parseGuestTaskKey(guestTaskKey(id(3), 2))).toEqual({ catId: id(3), seq: 2 });
    expect(parseGuestTaskKey(`gt:${id(3)}:4`)).toBeNull();
    expect(parseGuestTaskKey("gt:not-a-cat:1")).toBeNull();
  });
});

describe("everything about review and time says it is simulated or fictional", () => {
  it("story days, the review, the weekly goal and every task introduction", () => {
    expect(storyDayLabel(2)).toBe("Story day 2 · simulated");
    for (const d of [1, 7, 30]) expect(storyDayLabel(d)).toMatch(/simulated/);
    expect(nextDayLine({ day: 1, canAdvance: true, maxDay: 30 })).toMatch(/Simulated/);
    expect(nextDayLine({ day: 1, canAdvance: false, maxDay: 30 })).toMatch(/simulated/);
    expect(nextDayLine({ day: 30, canAdvance: false, maxDay: 30 })).toMatch(/simulated/);
    expect(GUEST_REVIEWER).toBe("Mei, demo moderator (simulated)");
    for (const c of ALL) for (const seq of SEQS) {
      const r = simulatedReview(c, seq);
      expect(r.simulated).toBe(true);
      expect(r.by).toMatch(/\(simulated\)$/);
      expect(r.note).toMatch(/^Simulated review:/);
      expect(r.note).toMatch(/demo/);
    }
    for (const { view } of everyTask()) {
      expect(view.intro).toMatch(/^Fictional demo\./);
      for (const e of view.evidence) expect(e.who).toMatch(/fictional/);
    }
    expect(GUEST_SCAN_NOTICE).toMatch(/^Demo cats only\./);
    expect(GUEST_LIFETIME_HOURS).toBe(168);
    for (const line of Object.values(GUEST_TASK_UNAVAILABLE_LINE)) expect(line.length).toBeGreaterThan(20);
  });

  it("the weekly goal: two of five by fictional neighbours, the guest's tasks add to it, capped at five", () => {
    expect(guestTogether(0)).toMatchObject({ goal: 5, done: 2, simulated: true });
    expect(guestTogether(1).done).toBe(3);
    expect(guestTogether(2).done).toBe(4);
    expect(guestTogether(3).done).toBe(5);
    expect(guestTogether(18).done).toBe(5);
    expect(guestTogether(-4).done).toBe(2);
    expect(guestTogether(Number.NaN).done).toBe(2);
    for (const n of [0, 1, 2, 3, 9]) {
      expect(guestTogether(n).line).toMatch(/^Simulated week:/);
      expect(guestTogether(n).line).toMatch(/fictional neighbours/);
    }
  });
});

describe("no task asks anyone to do anything with a real cat", () => {
  // An instruction to go somewhere or to find, approach, touch, feed or photograph a cat.
  const ACT = /\b(go|head|walk|pop) (out|over|down|to|and)\b|\b(look for|search for|track down|approach|touch|stroke|pick (it|him|her|them) up|photograph|take a (photo|picture))\b|\bfind\b/i;
  const ASK_TO_FEED = /\b(you|please)\b[^.]*\bfeed\b|\b(go|should|must|need to) feed\b/i;

  it("titles, introductions, questions, evidence labels and every piece of feedback are free of such instructions", () => {
    for (const { cat, seq, view } of everyTask()) {
      const asked = [view.title, view.intro, view.question, ...view.evidence.map((e) => e.label), ...GUEST_OPTION_IDS.map((o) => checkGuestTask(cat, seq, o).feedback), simulatedReview(cat, seq).note];
      for (const s of asked) {
        expect(ACT.test(s), s).toBe(false);
        expect(ASK_TO_FEED.test(s), s).toBe(false);
      }
      expect(view.intro).toMatch(/nobody needs to go anywhere/);
    }
  });

  it("an option that would send someone after a cat, or add a feed, exists only as a wrong answer with an explanation", () => {
    let seen = 0;
    for (const { cat, seq, view } of everyTask()) {
      for (const v of verdicts(cat, seq, view)) {
        if (ACT.test(v.label) || /go ahead|second dinner|both feeds|say nothing/i.test(v.label)) {
          seen++;
          expect(v.correct, v.label).toBe(false);
          expect(v.feedback).toMatch(/never part of a Ranew task|double feeding/);
        }
      }
      expect(ACT.test(rightOne(cat, seq, view).label)).toBe(false);
    }
    expect(seen).toBeGreaterThanOrEqual(ALL.length * 2);
  });
});

describe("try a sample: five honest labels over real files that were never references", () => {
  const manifest = JSON.parse(readFileSync(path.join(ROOT, "assets", "cats", "manifest.json"), "utf8")) as { file: string; group: string; demo_name?: string | null; role?: string; cat_key?: string | null }[];
  const roles = JSON.parse(readFileSync(path.join(ROOT, "assets", "cats", "roles.json"), "utf8")) as { query: string[]; not_seeded: Record<string, string> };
  const teamPath = path.join(ROOT, "assets", "team", "manifest.json");
  const team = new Set<string>(existsSync(teamPath)
    ? (JSON.parse(readFileSync(teamPath, "utf8")) as { items: { demo_cat?: string }[] }).items.flatMap((i) => (i.demo_cat ? [i.demo_cat.toLowerCase()] : []))
    : []);
  const entry = (file: string) => manifest.find((m) => m.file === file);
  // the same rule scripts/lib/seed-demo.ts uses to decide what becomes a reference photo
  const seededAsReference = (file: string) => {
    const m = entry(file);
    return !!m && m.group === "known" && !!m.demo_name && !roles.query.includes(file) && (m.role ?? "reference") === "reference" && !team.has(m.demo_name.toLowerCase());
  };

  it("two held-out photos of gallery cats, one lookalike, one unknown cat and one photo with no cat", async () => {
    expect(IDENTIFY_EXAMPLES.map((e) => e.key)).toEqual(["a", "b", "c", "d", "e"]);
    expect(IDENTIFY_EXAMPLES.map((e) => e.kind).sort()).toEqual(["known", "known", "lookalike", "no_cat", "unknown"]);
    expect(GUEST_SAMPLES).toHaveLength(5);
    for (const s of GUEST_SAMPLES) {
      expect(s.kindLabel.length).toBeGreaterThan(3);
      expect(s.about.length).toBeGreaterThan(20);
      expect(s.about).not.toMatch(/\n/);
      expect(Object.keys(s)).not.toContain("file"); // the browser-safe list names no file
      expect(exampleInfo(s.key)).toEqual(s);
      expect((await readExample(s.key))!.length).toBeGreaterThan(1000);
    }
    expect(await readExample("zz")).toBeNull();
    expect(exampleInfo("zz")).toBeNull();
  });

  it("none is a reference photo, and each label is true of its file", () => {
    for (const e of IDENTIFY_EXAMPLES) {
      const m = entry(e.file);
      expect(m, e.file).toBeTruthy();
      expect(seededAsReference(e.file), e.file).toBe(false);
      expect(Object.keys(roles.not_seeded)).not.toContain(e.file); // none of the photos held back for people, signs or tags
      if (e.kind === "known") {
        // held out from a cat whose licensed series really is the enrolled one
        expect(roles.query).toContain(e.file);
        expect(m!.group).toBe("known");
        expect(team.has(m!.demo_name!.toLowerCase())).toBe(false);
        expect(manifest.some((o) => o.demo_name === m!.demo_name && seededAsReference(o.file))).toBe(true);
      } else if (e.kind === "lookalike") {
        expect(m!.group).toBe("lookalike");
        expect(m!.demo_name ?? null).toBeNull();
      } else if (e.kind === "unknown") {
        expect(m!.group).toBe("unknown");
      } else {
        expect(m!.group).toBe("negative");
        expect(m!.cat_key ?? null).toBeNull(); // "No cat in frame"
      }
    }
  });
});

describe("a guest lives for seven days at most", () => {
  it("defaults to 168 hours and cannot be configured past it", () => {
    const before = process.env.GUEST_TTL_HOURS;
    try {
      delete process.env.GUEST_TTL_HOURS;
      expect(GUEST_TTL_HOURS).toBe(168);
      expect(guestTtlHours()).toBe(168);
      process.env.GUEST_TTL_HOURS = "9999";
      expect(guestTtlHours()).toBe(168);
      process.env.GUEST_TTL_HOURS = "6";
      expect(guestTtlHours()).toBe(6);
      process.env.GUEST_TTL_HOURS = "nonsense";
      expect(guestTtlHours()).toBe(168);
    } finally {
      if (before === undefined) delete process.env.GUEST_TTL_HOURS;
      else process.env.GUEST_TTL_HOURS = before;
    }
  });
});
