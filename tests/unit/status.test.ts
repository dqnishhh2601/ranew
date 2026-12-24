import { describe, expect, it } from "vitest";
import { computeStatus, headline, needsHelpLine, reasonText, summarise, type CatFacts } from "@/lib/status";
import { fromLocalInput, localDateKey, startOfLocalDay, toLocalInput, zonedToUtc, formatWhen } from "@/lib/time";

const SG = { timeZone: "Asia/Singapore", notSeenHours: 72 };
const sg = (y: number, m: number, d: number, h: number, min = 0) => zonedToUtc(y, m, d, h, min, "Asia/Singapore");
const facts = (f: Partial<CatFacts>): CatFacts => ({ lastFedAt: null, lastSeenAt: null, openFollowUps: 0, ...f });

describe("time", () => {
  it("finds local midnight in a fixed-offset zone", () => {
    expect(startOfLocalDay(new Date("2026-12-24T03:00:00Z"), "Asia/Singapore").toISOString()).toBe("2026-12-23T16:00:00.000Z");
    expect(startOfLocalDay(new Date("2026-12-23T15:59:59Z"), "Asia/Singapore").toISOString()).toBe("2026-12-22T16:00:00.000Z");
  });
  it("handles daylight-saving zones on both sides of a change", () => {
    // US spring forward 8 March 2026: midnight is still EST (UTC-5); the next day's midnight is EDT (UTC-4).
    expect(startOfLocalDay(new Date("2026-03-08T15:00:00Z"), "America/New_York").toISOString()).toBe("2026-03-08T05:00:00.000Z");
    expect(startOfLocalDay(new Date("2026-03-09T15:00:00Z"), "America/New_York").toISOString()).toBe("2026-03-09T04:00:00.000Z");
    expect(startOfLocalDay(new Date("2026-11-01T15:00:00Z"), "America/New_York").toISOString()).toBe("2026-11-01T04:00:00.000Z");
  });
  it("round-trips the datetime-local value in the neighbourhood zone", () => {
    const t = new Date("2026-12-24T01:30:00Z");
    expect(toLocalInput(t, "Asia/Singapore")).toBe("2026-12-24T09:30");
    expect(fromLocalInput("2026-12-24T09:30", "Asia/Singapore")!.toISOString()).toBe(t.toISOString());
    expect(fromLocalInput("nonsense", "Asia/Singapore")).toBeNull();
    expect(localDateKey(t, "Asia/Singapore")).toBe("2026-12-24");
  });
  it("labels today and yesterday by local day, not by 24 hours", () => {
    const now = sg(2026, 12, 24, 0, 30);
    expect(formatWhen(sg(2026, 12, 23, 23, 50), now, "Asia/Singapore")).toBe("Yesterday 11:50 pm");
    expect(formatWhen(sg(2026, 12, 24, 0, 5), now, "Asia/Singapore")).toBe("Today 12:05 am");
  });
});

describe("status engine", () => {
  const now = sg(2026, 12, 24, 14, 0);

  it("is OK when fed today, seen recently and nothing is open", () => {
    const s = computeStatus(facts({ lastFedAt: sg(2026, 12, 24, 8), lastSeenAt: sg(2026, 12, 24, 8) }), now, SG);
    expect(s).toMatchObject({ status: "ok", reasons: [], fedToday: true, daysSinceSeen: 0 });
  });

  it("flags a missing feeding record using the local day boundary", () => {
    const s = computeStatus(facts({ lastFedAt: sg(2026, 12, 23, 23, 59), lastSeenAt: sg(2026, 12, 24, 9) }), now, SG);
    expect(s.status).toBe("needs_care");
    expect(s.reasons).toEqual(["no_feed_today"]);
    expect(reasonText("no_feed_today", s, 72)).toBe("No feed logged today");
    expect(s.needsHelp).toBe(true);
  });

  it("recomputes at midnight: a 23:59 feed stops counting one minute into the next day", () => {
    const fed = sg(2026, 12, 24, 23, 59);
    expect(computeStatus(facts({ lastFedAt: fed, lastSeenAt: fed }), sg(2026, 12, 24, 23, 59), SG).fedToday).toBe(true);
    const next = computeStatus(facts({ lastFedAt: fed, lastSeenAt: fed }), sg(2026, 12, 25, 0, 1), SG);
    expect(next.fedToday).toBe(false);
    // one minute into the new day it is a fact, not yet a prompt
    expect(next).toMatchObject({ reasons: [], notes: ["no_feed_today"], needsHelp: false });
    expect(computeStatus(facts({ lastFedAt: fed, lastSeenAt: fed }), sg(2026, 12, 25, 12, 0), SG).reasons).toEqual(["no_feed_today"]);
  });

  it("shows Not seen after the configured window, and says so honestly when there is no history", () => {
    const overdue = computeStatus(facts({ lastFedAt: sg(2026, 12, 24, 9), lastSeenAt: sg(2026, 12, 20, 12) }), now, SG);
    expect(overdue.status).toBe("not_seen");
    expect(reasonText("not_seen", overdue, 72)).toBe("Last seen 4 days ago");
    const never = computeStatus(facts({ lastFedAt: sg(2026, 12, 24, 9) }), now, SG);
    expect(never.status).toBe("not_seen");
    expect(never.daysSinceSeen).toBeNull();
    expect(reasonText("not_seen", never, 72)).toBe("No sighting yet");
    const within = computeStatus(facts({ lastFedAt: sg(2026, 12, 24, 9), lastSeenAt: sg(2026, 12, 21, 15) }), now, SG);
    expect(within.status).toBe("ok");
  });

  it("keeps a missing feed record informational until the configured local check hour", () => {
    const f = facts({ lastFedAt: sg(2026, 12, 23, 18), lastSeenAt: sg(2026, 12, 24, 8) });
    const morning = computeStatus(f, sg(2026, 12, 24, 11, 59), SG);
    expect(morning).toMatchObject({ needsHelp: false, reasons: [], notes: ["no_feed_today"], status: "ok" });
    expect(headline(morning)).toBe("No feed logged today");
    const noon = computeStatus(f, sg(2026, 12, 24, 12, 0), SG);
    expect(noon).toMatchObject({ needsHelp: true, reasons: ["no_feed_today"], notes: [] });
    // the hour is configuration, read in the neighbourhood's own zone
    expect(computeStatus(f, sg(2026, 12, 24, 9, 0), { ...SG, feedCheckHour: 8 }).needsHelp).toBe(true);
    expect(computeStatus(f, sg(2026, 12, 24, 15, 0), { ...SG, feedCheckHour: 18 }).needsHelp).toBe(false);
    // an overdue sighting or an open check is a prompt at any hour
    expect(computeStatus(facts({ lastFedAt: sg(2026, 12, 24, 7), lastSeenAt: sg(2026, 12, 20, 7) }), sg(2026, 12, 24, 8), SG).reasons).toEqual(["not_seen"]);
    expect(computeStatus({ ...f, openFollowUps: 1 }, sg(2026, 12, 24, 8), SG)).toMatchObject({ reasons: ["follow_up_open"], notes: ["no_feed_today"] });
  });

  it("writes the collapsed line from the real count", () => {
    expect(needsHelpLine(0)).toBe("No cats need a check right now");
    expect(needsHelpLine(1)).toBe("1 cat needs a check");
    expect(needsHelpLine(2)).toBe("2 cats need a check");
  });

  it("respects a different configured window", () => {
    const s = computeStatus(facts({ lastFedAt: sg(2026, 12, 24, 9), lastSeenAt: sg(2026, 12, 23, 10) }), now, { ...SG, notSeenHours: 24 });
    expect(s.status).toBe("not_seen");
  });

  it("orders reasons: follow-up, then sighting, then feeding", () => {
    const s = computeStatus(facts({ openFollowUps: 1 }), now, SG);
    expect(s.reasons).toEqual(["follow_up_open", "not_seen", "no_feed_today"]);
    expect(s.status).toBe("needs_care");
    const t = computeStatus(facts({ lastSeenAt: sg(2026, 12, 1, 9) }), now, SG);
    expect(t.reasons).toEqual(["not_seen", "no_feed_today"]);
    expect(t.status).toBe("not_seen");
  });

  it("ignores events dated in the future", () => {
    const s = computeStatus(facts({ lastFedAt: sg(2026, 12, 24, 18), lastSeenAt: sg(2026, 12, 24, 18) }), now, SG);
    expect(s.reasons).toEqual(["not_seen", "no_feed_today"]);
  });

  it("counts distinct cats, never the sum of overlapping reasons", () => {
    const all = [
      computeStatus(facts({ openFollowUps: 1 }), now, SG), // three reasons, one cat
      computeStatus(facts({ lastFedAt: sg(2026, 12, 24, 9), lastSeenAt: sg(2026, 12, 24, 9) }), now, SG),
      computeStatus(facts({ lastSeenAt: sg(2026, 12, 24, 9) }), now, SG),
    ];
    const sum = summarise(all);
    expect(sum).toMatchObject({ totalCats: 3, attention: 2, ok: 1 });
    expect(sum.byReason).toEqual({ follow_up_open: 1, not_seen: 1, no_feed_today: 2 });
    expect(sum.byReason.follow_up_open + sum.byReason.not_seen + sum.byReason.no_feed_today).toBeGreaterThan(sum.attention);
  });
});
