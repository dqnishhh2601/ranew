// Fieldbook rules and wording as plain functions (no database). The database derives the real thing;
// tests/db/fieldbook.test.ts proves that. These pin the mirror used for wording, the guest sample and the forms,
// and check the things a reviewer would otherwise have to read every screen to confirm.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  baseMark, celebrates, CHAPTER, chapterName, contributionReason, dateLabel, effectiveDates, FRIEND_DAYS, historyLine, newThisWeekLine,
  occurrenceProblem, stageFor, stampDate, storyFor, taskActions, TASK_KINDS, TASK_KIND_HELP, TASK_KIND_LABEL, TASK_REMOTE, TASK_STATUS_LABEL,
  togetherLine, togetherState, weekWindow, type HistoryEntry, type HistoryKind,
} from "@/lib/fieldbook";
import { unsafeTextReason } from "@/lib/safety";
import { zonedToUtc } from "@/lib/time";

const SG = "Asia/Singapore";
const sg = (y: number, m: number, d: number, h: number, min = 0) => zonedToUtc(y, m, d, h, min, SG);

describe("stages", () => {
  it("browse until something real happens; a sighting alone is the first hello", () => {
    expect(stageFor({ met: false, days: 0 })).toBe("browse");
    expect(stageFor({ met: true, days: 0 })).toBe("met");
  });
  it("one or two confirmed days are a helping hand; three complete the card", () => {
    expect(stageFor({ met: true, days: 1 })).toBe("helping");
    expect(stageFor({ met: true, days: 2 })).toBe("helping");
    expect(stageFor({ met: true, days: FRIEND_DAYS })).toBe("friend");
    expect(stageFor({ met: true, days: 40 })).toBe("friend");                      // there is nothing beyond a completed card
    expect(FRIEND_DAYS).toBe(3);
  });
  it("someone who never sees the cat can still complete the card, and it says Introduced, never Met", () => {
    expect(stageFor({ met: false, days: 3 })).toBe("friend");
    expect(baseMark({ met: false, days: 3 })).toBe("introduced");
    expect(baseMark({ met: false, days: 0 })).toBeNull();
    expect(baseMark({ met: true, days: 0 })).toBe("met");
    expect(baseMark({ met: true, days: 3 })).toBe("met");                          // a sighting always wins over Introduced
  });
  it("names the chapters exactly", () => {
    expect(CHAPTER).toEqual({ met: "Met", helping: "Helping Hand", friend: "Neighbourhood Friend" });
    expect(chapterName("browse", null)).toBeNull();
    expect(chapterName("met", "met")).toBe("Met");
    expect(chapterName("helping", "met")).toBe("Helping Hand");
    expect(chapterName("helping", "introduced")).toBe("Helping Hand · Introduced");
    expect(chapterName("friend", "introduced")).toBe("Neighbourhood Friend · Introduced");
  });
  it("keeps hidden and merged profiles quiet", () => {
    expect(celebrates({ catState: "active", mapHidden: false, stage: "met" })).toBe(true);
    expect(celebrates({ catState: "active", mapHidden: true, stage: "friend" })).toBe(false);
    expect(celebrates({ catState: "merged", mapHidden: false, stage: "helping" })).toBe(false);
    expect(celebrates({ catState: "active", mapHidden: false, stage: "browse" })).toBe(false);
  });
});

describe("one effective contribution per local day", () => {
  it("counts distinct Singapore dates, however many approvals fall on one", () => {
    expect(effectiveDates([sg(2026, 12, 21, 9), sg(2026, 12, 21, 13), sg(2026, 12, 21, 22)], SG)).toEqual(["2026-12-21"]);
    expect(effectiveDates([sg(2026, 12, 23, 9), sg(2026, 12, 21, 9), sg(2026, 12, 22, 9)], SG)).toEqual(["2026-12-21", "2026-12-22", "2026-12-23"]);
    expect(effectiveDates([], SG)).toEqual([]);
  });
  it("midnight in Singapore is the boundary, not midnight UTC", () => {
    // 23:59 and 00:01 local are two days even though they are two minutes apart
    expect(effectiveDates([sg(2026, 12, 21, 23, 59), sg(2026, 12, 22, 0, 1)], SG)).toEqual(["2026-12-21", "2026-12-22"]);
    // 07:59 and 08:01 local straddle midnight UTC and are still one local day
    expect(effectiveDates(["2026-12-21T23:59:00Z", "2026-12-22T00:01:00Z"], SG)).toEqual(["2026-12-22"]);
  });
  it("uses the neighbourhood's zone, including one with daylight saving", () => {
    expect(effectiveDates(["2026-03-08T04:30:00Z", "2026-03-08T05:30:00Z"], "America/New_York")).toEqual(["2026-03-07", "2026-03-08"]);
  });
});

describe("no backdating", () => {
  const claimed = sg(2026, 12, 21, 10), now = sg(2026, 12, 23, 10);
  it("accepts any time between picking the request up and now", () => {
    expect(occurrenceProblem(claimed, claimed, now)).toBeNull();
    expect(occurrenceProblem(sg(2026, 12, 22, 8), claimed, now)).toBeNull();
    expect(occurrenceProblem(now, claimed, now)).toBeNull();
  });
  it("refuses a time before the request was picked up, and a time in the future", () => {
    expect(occurrenceProblem(sg(2026, 12, 21, 9, 59), claimed, now)).toBe("before_claim");
    expect(occurrenceProblem(sg(2026, 12, 14, 10), claimed, now)).toBe("before_claim");
    expect(occurrenceProblem(sg(2026, 12, 23, 10, 5), claimed, now)).toBe("future");
  });
});

describe("the weekly list", () => {
  it("starts at Monday 00:00 in Singapore", () => {
    // Thursday 24 Dec 2026
    expect(weekWindow(sg(2026, 12, 24, 15), SG)).toEqual({ weekStart: "2026-12-21", cutoff: new Date("2026-12-20T16:00:00.000Z") });
    // the first and last minute of the same week
    expect(weekWindow(sg(2026, 12, 21, 0, 0), SG).weekStart).toBe("2026-12-21");
    expect(weekWindow(sg(2026, 12, 27, 23, 59), SG).weekStart).toBe("2026-12-21");
    // one minute earlier or later is another week
    expect(weekWindow(sg(2026, 12, 20, 23, 59), SG).weekStart).toBe("2026-12-14");
    expect(weekWindow(sg(2026, 12, 28, 0, 0), SG).weekStart).toBe("2026-12-28");
  });
  it("crosses a month and a year without slipping", () => {
    expect(weekWindow(sg(2027, 1, 1, 12), SG).weekStart).toBe("2026-12-28");
    expect(weekWindow(sg(2026, 3, 1, 12), SG).weekStart).toBe("2026-02-23");
  });
  it("uses local Monday in a zone with daylight saving", () => {
    const w = weekWindow(new Date("2026-03-09T03:30:00Z"), "America/New_York");   // still Sunday 8 March there
    expect(w.weekStart).toBe("2026-03-02");
    expect(w.cutoff.toISOString()).toBe("2026-03-02T05:00:00.000Z");
  });
  it("an empty list is a calm sentence: no bar, no division, no postcard", () => {
    expect(togetherState({ total: 0, done: 0 })).toBe("none");
    expect(togetherState({ total: 0, done: 5 })).toBe("none");                     // never complete with nothing on the list
    const line = togetherLine({ total: 0, done: 0 }, "Yishun");
    expect(line).toBe("No requests were open when this week began. Nothing is waiting on Yishun right now.");
    expect(line).not.toMatch(/NaN|Infinity|%|0 of 0/);
  });
  it("says how many are done and checked, in words", () => {
    expect(togetherLine({ total: 4, done: 0 }, "Yishun")).toBe("0 of 4 requests on this week's list are done and checked.");
    expect(togetherLine({ total: 4, done: 1 }, "Yishun")).toBe("1 of 4 requests on this week's list is done and checked.");
    expect(togetherLine({ total: 1, done: 0 }, "Yishun")).toBe("0 of 1 request on this week's list are done and checked.");
    expect(togetherState({ total: 4, done: 3 })).toBe("underway");
    expect(togetherState({ total: 4, done: 4 })).toBe("complete");
    expect(togetherLine({ total: 4, done: 4 }, "Yishun")).toBe("All 4 requests on this week's list are done and checked.");
    expect(togetherLine({ total: 1, done: 1 }, "Yishun")).toBe("The one request on this week's list is done and checked.");
  });
  it("mentions requests posted since Monday separately, and stays silent when there are none", () => {
    expect(newThisWeekLine(0)).toBeNull();
    expect(newThisWeekLine(1)).toBe("1 new request since Monday.");
    expect(newThisWeekLine(3)).toBe("3 new requests since Monday.");
  });
});

describe("wording", () => {
  const entry = (kind: HistoryKind, over: Partial<HistoryEntry> = {}): HistoryEntry =>
    ({ kind, at: "2026-12-21T02:00:00.000Z", localDate: "2026-12-21", taskKind: "profile_detail", taskTitle: "Check one detail", reason: null, counted: false, ...over });
  const KINDS: HistoryKind[] = ["stamp_valid", "stamp_origin_voided", "stamp_removed", "stamp_invalidated", "task_approved", "task_pending", "task_rejected", "task_invalidated", "task_withdrawn"];

  it("gives the human reason a card changed", () => {
    expect(contributionReason("profile_detail", "Ginger")).toBe("A neighbour confirmed your help with Ginger's profile.");
    expect(contributionReason("profile_detail", "Socks")).toBe("A neighbour confirmed your help with Socks' profile.");
    expect(contributionReason("care_check", "Ginger")).toBe("A neighbour confirmed your care check for Ginger.");
    expect(contributionReason("duplicate_review", "Ginger")).toBe("A moderator confirmed your duplicate review for Ginger.");
    expect(historyLine(entry("task_approved", { counted: true }), "Ginger")).toEqual({ text: "A neighbour confirmed your help with Ginger's profile.", tone: "counted" });
    expect(historyLine(entry("stamp_valid", { counted: true }), "Ginger")).toEqual({ text: "You saved your first sighting of Ginger.", tone: "counted" });
  });
  it("explains a second approval on the same day without calling it lost", () => {
    const line = historyLine(entry("task_approved", { counted: false }), "Ginger");
    expect(line.tone).toBe("note");
    expect(line.text).toMatch(/One change a day/);
  });
  it("has a plain line for waiting, sent back, withdrawn and corrected records", () => {
    expect(historyLine(entry("task_pending"), "Ginger").tone).toBe("waiting");
    for (const k of ["task_rejected", "task_invalidated", "task_withdrawn", "stamp_origin_voided", "stamp_removed", "stamp_invalidated"] as const) {
      expect(historyLine(entry(k), "Ginger").tone, k).toBe("changed");
    }
  });
  it("never says anything about how the animal feels, and never scolds or hurries the person", () => {
    const all = [
      ...KINDS.flatMap((k) => [true, false].map((counted) => historyLine(entry(k, { counted }), "Ginger").text)),
      ...TASK_KINDS.map((k) => contributionReason(k, "Ginger")), ...Object.values(TASK_KIND_HELP), ...Object.values(TASK_KIND_LABEL),
      ...Object.values(TASK_STATUS_LABEL), ...Object.values(CHAPTER),
      togetherLine({ total: 0, done: 0 }, "Yishun"), togetherLine({ total: 3, done: 1 }, "Yishun"), togetherLine({ total: 3, done: 3 }, "Yishun"),
      newThisWeekLine(2)!,
    ].join("\n");
    expect(all).not.toMatch(/\b(trusts?|loves?|happy|happier|grateful|feels?|bond(ed)?|misses|lonely|needs you|hungry|starving)\b/i);
    expect(all).not.toMatch(/\b(streaks?|points?|rarity|rare|leaderboard|rank|level up|hurry|last chance|days? left|don't miss|failed|lost|(falling|you are|you're) behind)\b/i);
    expect(all).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(unsafeTextReason(all)).toBeNull();
  });
  it("only in-person checks need someone nearby", () => {
    expect(TASK_REMOTE).toEqual({ profile_detail: true, care_check: false, duplicate_review: true });
  });
  it("a completed card tells the approved bio, or only what is recorded", () => {
    const base = { name: "Kaya", coat: "Calico", markings: "Orange patch over one eye", fact: "Curious about bags" };
    expect(storyFor({ ...base, story: "  Kaya is a calico who is curious about bags.  " })).toEqual({ text: "Kaya is a calico who is curious about bags.", approvedBio: true });
    expect(storyFor({ ...base, story: null })).toEqual({ text: "Kaya: calico. Orange patch over one eye. Curious about bags.", approvedBio: false });
    expect(storyFor({ ...base, story: "   ", markings: null })).toEqual({ text: "Kaya: calico. Curious about bags.", approvedBio: false });
    expect(storyFor({ name: "Kaya", story: null, coat: null, markings: null, fact: null }))
      .toEqual({ text: "Kaya is one of this neighbourhood's cats. The profile has no description yet.", approvedBio: false });
  });
  it("writes calendar dates without shifting them", () => {
    expect(dateLabel("2026-12-21")).toBe("21 Dec 2026");
    expect(dateLabel("2026-01-05")).toBe("5 Jan 2026");
    expect(dateLabel(null)).toBe("");
    expect(stampDate("2026-12-21")).toBe("21 DEC");
    expect(stampDate(null)).toBe("");
  });
});

describe("what a viewer may do with a request", () => {
  const task = { status: "open" as const, createdBy: "mod", assignedTo: null as string | null, claimedBy: null as string | null, catActive: true };
  const member = { id: "ann", isModerator: false }, mod = { id: "mod", isModerator: true }, mod2 = { id: "mod2", isModerator: true };
  it("the person who asked can never pick it up", () => {
    expect(taskActions(task, mod)).toMatchObject({ claim: false, blocked: "You asked for this, so a different neighbour needs to do it." });
    expect(taskActions(task, member)).toMatchObject({ claim: true, blocked: null, submit: false, close: false });
    expect(taskActions(task, mod2)).toMatchObject({ claim: true, close: true });
  });
  it("a request asked of one neighbour is theirs alone", () => {
    expect(taskActions({ ...task, assignedTo: "ann" }, member).claim).toBe(true);
    expect(taskActions({ ...task, assignedTo: "bo" }, member)).toMatchObject({ claim: false, blocked: "This was asked of one particular neighbour." });
  });
  it("only the holder can answer; the holder or a moderator can hand it back", () => {
    const held = { ...task, status: "claimed" as const, claimedBy: "ann" };
    expect(taskActions(held, member)).toMatchObject({ submit: true, release: true, claim: false });
    expect(taskActions(held, { id: "bo", isModerator: false })).toMatchObject({ submit: false, release: false, claim: false });
    expect(taskActions(held, mod)).toMatchObject({ submit: false, release: true, close: true });
  });
  it("finished requests can be reopened by a moderator only, and never for a merged profile", () => {
    const done = { ...task, status: "done" as const, claimedBy: "ann" };
    expect(taskActions(done, mod)).toMatchObject({ reopen: true, close: false });
    expect(taskActions(done, member)).toMatchObject({ reopen: false });
    expect(taskActions({ ...done, catActive: false }, mod).reopen).toBe(false);
    expect(taskActions({ ...task, catActive: false }, member).claim).toBe(false);
  });
});

describe("the screens themselves", () => {
  const ROOT = path.resolve(import.meta.dirname, "..", "..");
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|sql)$/.test(f) ? [p] : [];
  });
  const ui = [
    ...walk(path.join(ROOT, "src", "components", "fieldbook")),
    ...walk(path.join(ROOT, "src", "components", "collect")),
    ...walk(path.join(ROOT, "src", "app", "(app)", "collection")),
    ...walk(path.join(ROOT, "src", "app", "(app)", "me", "fieldbook")),
    ...walk(path.join(ROOT, "src", "app", "(app)", "tasks")),
  ];
  const read = (p: string) => readFileSync(p, "utf8");
  const rel = (p: string) => path.relative(ROOT, p).replaceAll("\\", "/");
  /** Source with comments removed, so the checks look at what is rendered, not at notes explaining what is avoided. */
  const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

  it("finds the screens", () => {
    expect(ui.length).toBeGreaterThanOrEqual(14);
  });
  it("uses no game vocabulary, no pressure and no emoji", () => {
    for (const p of ui) {
      const s = code(p);
      expect(s, rel(p)).not.toMatch(/\b(streaks?|rarity|leaderboards?|level up|xp|days? left|hurry|last chance|unspotted|collect (them|all)|high score|badges?|trophy|unlock(ed|s)? \d)\b/i);
      expect(s, rel(p)).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(s, rel(p)).not.toMatch(/\b(trusts you|loves you|is happy|feels safe|misses you|bonded)\b/i);
    }
  });
  it("never uses the needs-help red, and nothing is set smaller than 14px", () => {
    for (const p of ui) {
      const s = code(p);
      expect(s, rel(p)).not.toMatch(/(text|bg|border|ring|fill|stroke)-(urgent|alert)|#b42318|tone="(danger|error)"/i);
      expect(s, rel(p)).not.toMatch(/\btext-xs\b|text-\[(0?\.[0-7]\d*rem|1[0-3]px)\]/);
    }
  });
  it("the stamp toast says exactly what was agreed, politely, and can always be dismissed", () => {
    const s = read(path.join(ROOT, "src", "components", "fieldbook", "StampToast.tsx"));
    expect(s).toContain("You met {name}!");
    expect(s).toContain(">View card<");
    expect(s).toMatch(/role="status"[^>]*aria-live="polite"/);
    expect(s).toMatch(/aria-label="Dismiss"/);
    expect(s).not.toMatch(/role="(dialog|alertdialog)"|aria-modal|<dialog/);
  });
  it("the reveal is 250 to 450 ms and switches off for reduced motion", () => {
    // the stamp toast's artwork and the collectible card's reveal follow the same rule
    for (const [file, prefix] of [["fieldbook/art.tsx", "fb"], ["collect/CollectCard.tsx", "cc"]] as const) {
      const s = read(path.join(ROOT, "src", "components", ...file.split("/")));
      const durations = [...s.matchAll(new RegExp(`animation:\\s*${prefix}-[a-z]+\\s+(\\d+)ms`, "g"))].map((m) => Number(m[1]));
      expect(durations.length, file).toBeGreaterThanOrEqual(3);
      for (const d of durations) expect(d >= 250 && d <= 450, `${file} ${d}ms`).toBe(true);
      expect(s, file).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*animation: none !important/);
      // the finished state is the resting state: the animations only use `both`/forwards fills from a keyframed start
      expect(s, file).not.toMatch(/animation-iteration-count|infinite/);
    }
  });
  it("the scripted first encounter is labelled, and a guest's progress is never kept in the browser", () => {
    // The old browser-only sample was replaced by a real guest game kept on the server. What must still hold:
    // the scripted encounter says it is scripted, it never reports a recognition status, and no game screen
    // stores progress, stages or answers in browser storage.
    const scan = code(path.join(ROOT, "src", "components", "scan", "ScanFlow.tsx"));
    expect(scan).toContain("Scripted sample · not a recognition result");
    expect(scan).toMatch(/data-status=\{scripted \? "scripted" :/);
    expect(scan).toMatch(/confirmIdentity\(scripted \? null : res/);
    for (const p of [...walk(path.join(ROOT, "src", "components", "collect")), path.join(ROOT, "src", "components", "scan", "ScanFlow.tsx")]) {
      expect(code(p), rel(p)).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/);
    }
    const task = code(path.join(ROOT, "src", "components", "collect", "GuestTask.tsx"));
    expect(task).toContain("Simulated review");
  });
  it("the game never appears in the report or concern screens", () => {
    const report = [
      ...walk(path.join(ROOT, "src", "app", "(app)", "report")),
      ...walk(path.join(ROOT, "src", "app", "(app)", "me", "reports")),
      path.join(ROOT, "src", "components", "ReportForm.tsx"), path.join(ROOT, "src", "components", "ReportBits.tsx"),
    ];
    for (const p of report) expect(read(p), rel(p)).not.toMatch(/fieldbook|StampToast|YishunTogether|helper_task/i);
  });
  it("no screen takes a stage, a count or a reviewer from the browser", () => {
    const actions = code(path.join(ROOT, "src", "app", "actions", "fieldbook.ts"));
    expect(actions).not.toMatch(/\b(stage|score|points|reviewerId|reviewer_id|contributions|memberId|member_id)\b/);
    expect(actions).toMatch(/^"use server";/);
  });
});
