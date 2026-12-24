// Oracle Always Free preflight arithmetic. Pure: no database, no network, no clock.
//   npx vitest run -c vitest.pure.config.mts tests/unit/oci-preflight.test.ts
import { describe, expect, it } from "vitest";
import {
  A1_SHAPE, MICRO_SHAPE, WORKING_CEILING, evaluatePreflight, exitCodeFor, formatReport, monthWindow, overlapMs, peakConcurrent,
  type Allocation, type PreflightInput, type PreflightResult, type Volume,
} from "../../scripts/lib/oci-budget";

const HOME = "xx-example-1"; // fictional region name
const NOW = new Date("2026-12-24T03:00:00Z");

const a1 = (name: string, ocpus: number, memoryGb: number, startAt: string, endAt?: string | null): Allocation =>
  ({ name, shape: A1_SHAPE, ocpus, memoryGb, region: HOME, alwaysFreeEligible: true, startAt, endAt });
const boot = (name: string, sizeGb: number, extra: Partial<Volume> = {}): Volume =>
  ({ name, kind: "boot", sizeGb, region: HOME, alwaysFreeEligible: true, vpusPerGb: 10, ...extra });

/** One 2 OCPU / 12 GB instance running since before December; usage report covers 22 full days (528 h). */
function base(change: (input: PreflightInput) => void = () => {}): PreflightInput {
  const input: PreflightInput = {
    schemaVersion: 1,
    month: "2026-12",
    tenancy: { homeRegion: HOME, accountType: "always-free", limitsReadAt: "2026-12-24T00:00:00Z", limits: { a1OcpuHours: 1500, a1MemoryGbHours: 9000, blockStorageGb: 200 } },
    usageToDate: { readAt: "2026-12-24T01:00:00Z", coversThrough: "2026-12-23T00:00:00Z", a1OcpuHours: 1056, a1MemoryGbHours: 6336, costToDate: 0 },
    instances: [a1("app", 2, 12, "2026-11-01T00:00:00Z")],
    proposed: [],
    volumes: [boot("app-boot", 100)],
    volumeBackups: { existing: 0, proposed: 0 },
    objectStorage: { standardGb: 0, infrequentAccessGb: 0, archiveGb: 0, apiRequestsPerMonth: 0 },
    egress: { usedGbToDate: 3, expectedRemainingGb: 2 },
    otherResources: [],
    budgetAlert: { configured: true, triggered: false },
  };
  change(input);
  return input;
}
const run = (input: PreflightInput, now = NOW, options = {}) => evaluatePreflight(input, { now, ...options });
const blockers = (r: PreflightResult) => r.findings.filter((f) => f.severity === "blocker").map((f) => `${f.code}:${f.subject}`);
const codes = (r: PreflightResult) => r.findings.filter((f) => f.severity === "blocker").map((f) => f.code);

describe("month lengths", () => {
  it("counts hours in 28-, 29-, 30- and 31-day months in UTC", () => {
    expect(monthWindow("2027-02")).toMatchObject({ days: 28, hours: 672 });
    expect(monthWindow("2028-02")).toMatchObject({ days: 29, hours: 696 });
    expect(monthWindow("2026-11")).toMatchObject({ days: 30, hours: 720 });
    expect(monthWindow("2026-12")).toMatchObject({ days: 31, hours: 744 });
    expect(monthWindow("2026-13")).toBeNull();
    expect(monthWindow("December")).toBeNull();
  });

  it("a 2 OCPU / 12 GB instance for a 31-day month uses 1,488 OCPU-h and 8,928 GB-h, leaving 12 and 72", () => {
    const r = run(base());
    expect(r.ok).toBe(true);
    expect(r.month).toMatchObject({ days: 31, hours: 744 });
    expect(r.compute.ocpuHours).toMatchObject({ projected: 1488, headroom: 12, limit: 1500 });
    expect(r.compute.memoryGbHours).toMatchObject({ projected: 8928, headroom: 72, limit: 9000 });
    expect(r.allocations[0]).toMatchObject({ hoursInMonth: 744, hoursToMonthEnd: 189, ocpuHoursInMonth: 1488, gbHoursInMonth: 8928 });
    expect(exitCodeFor(r)).toBe(0);
  });

  it.each([
    ["2026-11", "2026-11-24T03:00:00Z", 720, 1440, 8640, 60, 360],
    ["2027-02", "2027-02-24T03:00:00Z", 672, 1344, 8064, 156, 936],
    ["2028-02", "2028-02-24T03:00:00Z", 696, 1392, 8352, 108, 648],
  ])("the same instance in %s", (month, now, hours, ocpu, gb, ocpuLeft, gbLeft) => {
    const day23 = `${month}-23T00:00:00Z`;
    const r = run(base((i) => {
      i.month = month;
      i.tenancy.limitsReadAt = `${month}-24T00:00:00Z`;
      i.usageToDate = { readAt: `${month}-24T01:00:00Z`, coversThrough: day23, a1OcpuHours: 2 * 528, a1MemoryGbHours: 12 * 528, costToDate: 0 };
      i.instances = [a1("app", 2, 12, "2026-01-01T00:00:00Z")];
    }), new Date(now));
    expect(r.ok).toBe(true);
    expect(r.month.hours).toBe(hours);
    expect(r.compute.ocpuHours).toMatchObject({ projected: ocpu, headroom: ocpuLeft });
    expect(r.compute.memoryGbHours).toMatchObject({ projected: gb, headroom: gbLeft });
  });

  it("refuses figures for a month that does not contain the evaluation time", () => {
    expect(codes(run(base(), new Date("2027-01-02T00:00:00Z")))).toContain("INVALID_INPUT");
    expect(codes(run(base((i) => { i.month = "2026-13"; })))).toContain("INVALID_INPUT");
  });
});

describe("at the limit and one unit over", () => {
  // a paid tenancy is used here because an Always-Free-only tenancy cannot hold more than 2 OCPU at once
  const extra = (ocpus: number, memoryGb: number, endAt: string) => base((i) => {
    i.tenancy.accountType = "pay-as-you-go";
    i.proposed = [a1("extra", ocpus, memoryGb, "2026-12-24T12:00:00Z", endAt)];
    i.volumes.push(boot("extra-boot", 50, { createAt: "2026-12-24T12:00:00Z", deleteAt: endAt }));
  });

  it("exactly 1,500 OCPU-h and 9,000 GB-h passes", () => {
    const r = run(extra(1, 6, "2026-12-25T00:00:00Z")); // 12 h × 1 OCPU, 12 h × 6 GB
    expect(r.compute.ocpuHours).toMatchObject({ projected: 1500, headroom: 0 });
    expect(r.compute.memoryGbHours).toMatchObject({ projected: 9000, headroom: 0 });
    expect(blockers(r)).toEqual([]);
    expect(r.decision).toBe("PROCEED");
  });

  it("one more hour fails on both allowances", () => {
    const r = run(extra(1, 6, "2026-12-25T01:00:00Z"));
    expect(r.compute.ocpuHours.projected).toBe(1501);
    expect(r.compute.memoryGbHours.projected).toBe(9006);
    expect(blockers(r)).toEqual(["OVER_ALLOWANCE:A1 OCPU-hours", "OVER_ALLOWANCE:A1 memory GB-hours"]);
    expect(exitCodeFor(r)).toBe(2);
  });

  it("one millisecond over fails", () => {
    const r = run(extra(1, 6, "2026-12-25T00:00:00.001Z"));
    expect(r.ok).toBe(false);
    expect(codes(r)).toEqual(["OVER_ALLOWANCE", "OVER_ALLOWANCE"]);
  });

  it("checks memory separately: OCPU-hours exactly at the limit, GB-hours over", () => {
    const r = run(extra(1, 7, "2026-12-25T00:00:00Z"));
    expect(r.compute.ocpuHours.projected).toBe(1500);
    expect(r.compute.memoryGbHours.projected).toBe(9012);
    expect(blockers(r)).toEqual(["OVER_ALLOWANCE:A1 memory GB-hours"]);
  });

  it("checks OCPU separately: GB-hours inside the limit, OCPU-hours over", () => {
    const r = run(extra(2, 6, "2026-12-24T19:00:00Z")); // 7 h × 2 OCPU = 14 OCPU-h, 42 GB-h
    expect(r.compute.ocpuHours.projected).toBe(1502);
    expect(r.compute.memoryGbHours.projected).toBe(8970);
    expect(blockers(r)).toEqual(["OVER_ALLOWANCE:A1 OCPU-hours"]);
  });
});

describe("overlapping rollouts", () => {
  /** Replace the running instance with a new one of the same size, both alive for `overlapHours`. */
  const replacement = (overlapHours: number, account: "always-free" | "pay-as-you-go") => base((i) => {
    const start = Date.parse("2026-12-24T12:00:00Z");
    const oldEnds = new Date(start + overlapHours * 3_600_000).toISOString();
    i.tenancy.accountType = account;
    i.instances[0].endAt = oldEnds;
    i.proposed = [a1("app-new", 2, 12, "2026-12-24T12:00:00Z")];
    i.volumes = [boot("app-boot", 100, { deleteAt: oldEnds }), boot("app-new-boot", 100, { createAt: "2026-12-24T12:00:00Z" })];
  });

  it("a 6-hour overlap uses the whole 12 OCPU-h / 72 GB-h of slack in a 31-day month", () => {
    const r = run(replacement(6, "pay-as-you-go"));
    expect(r.compute.ocpuHours.projected).toBe(1500);
    expect(r.compute.memoryGbHours.projected).toBe(9000);
    expect(r.compute.peakConcurrent).toEqual({ ocpus: 4, memoryGb: 24 });
    expect(r.storage.peakBlockGb).toBe(200);
    expect(r.ok).toBe(true);
    expect(r.compute.nextMonth).toMatchObject({ name: "2027-01", ocpuHours: 1488, memoryGbHours: 8928 });
  });

  it("a 7-hour overlap is over", () => {
    const r = run(replacement(7, "pay-as-you-go"));
    expect(r.compute.ocpuHours.projected).toBe(1502);
    expect(codes(r)).toEqual(["OVER_ALLOWANCE", "OVER_ALLOWANCE"]);
  });

  it("an Always-Free-only tenancy cannot overlap at all", () => {
    const r = run(replacement(6, "always-free"));
    expect(blockers(r)).toEqual(["OVER_CONCURRENT_CAPACITY:A1 simultaneous capacity"]);
  });

  it("terminate-then-create at the same instant is not an overlap", () => {
    const r = run(replacement(0, "always-free"));
    expect(r.compute.peakConcurrent).toEqual({ ocpus: 2, memoryGb: 12 });
    expect(r.compute.ocpuHours.projected).toBe(1488);
    expect(r.storage.peakBlockGb).toBe(100);
    expect(r.ok).toBe(true);
  });

  it("a shorter month leaves more room: 78 hours fit in February, 79 do not", () => {
    const feb = (overlapHours: number) => base((i) => {
      const start = Date.parse("2027-02-10T00:00:00Z");
      const oldEnds = new Date(start + overlapHours * 3_600_000).toISOString();
      i.month = "2027-02";
      i.tenancy = { ...i.tenancy, accountType: "pay-as-you-go", limitsReadAt: "2027-02-09T00:00:00Z" };
      i.usageToDate = { readAt: "2027-02-09T23:00:00Z", coversThrough: "2027-02-09T00:00:00Z", a1OcpuHours: 2 * 192, a1MemoryGbHours: 12 * 192, costToDate: 0 };
      i.instances = [a1("app", 2, 12, "2026-11-01T00:00:00Z", oldEnds)];
      i.proposed = [a1("app-new", 2, 12, "2027-02-10T00:00:00Z")];
      i.volumes = [boot("app-boot", 100, { deleteAt: oldEnds }), boot("app-new-boot", 100, { createAt: "2027-02-10T00:00:00Z" })];
    });
    const now = new Date("2027-02-09T23:30:00Z");
    const fits = run(feb(78), now);
    expect(fits.compute.ocpuHours.projected).toBe(1500);
    expect(fits.ok).toBe(true);
    expect(run(feb(79), now).ok).toBe(false);
  });
});

describe("existing allocations elsewhere in the tenancy", () => {
  it("counts a second running instance against the same allowances", () => {
    const r = run(base((i) => {
      i.tenancy.accountType = "pay-as-you-go";
      i.instances.push(a1("someone-elses", 1, 6, "2026-10-01T00:00:00Z"));
      i.volumes.push(boot("someone-elses-boot", 50));
      i.usageToDate.a1OcpuHours = 3 * 528;
      i.usageToDate.a1MemoryGbHours = 18 * 528;
    }));
    expect(r.compute.ocpuHours.projected).toBe(2232);
    expect(codes(r)).toEqual(expect.arrayContaining(["OVER_ALLOWANCE", "OVER_ALLOWANCE_NEXT_MONTH"]));
  });

  it("a late start that fits this month is still refused when it cannot fit a full month", () => {
    const r = run(base((i) => {
      i.tenancy.accountType = "pay-as-you-go";
      i.instances = [a1("small", 1, 6, "2026-10-01T00:00:00Z")];
      i.usageToDate.a1OcpuHours = 528;
      i.usageToDate.a1MemoryGbHours = 6 * 528;
      i.proposed = [a1("app", 2, 12, "2026-12-24T03:00:00Z")];
      i.volumes = [boot("small-boot", 50), boot("app-boot", 100, { createAt: "2026-12-24T03:00:00Z" })];
    }));
    expect(r.compute.ocpuHours.projected).toBe(744 + 2 * 189); // inside 1,500 for December
    expect(r.compute.nextMonth.ocpuHours).toBe(3 * 744);
    expect(blockers(r)).toEqual(["OVER_ALLOWANCE_NEXT_MONTH:A1 OCPU-hours", "OVER_ALLOWANCE_NEXT_MONTH:A1 memory GB-hours"]);
  });

  it("ignores an instance terminated before the month began", () => {
    const r = run(base((i) => { i.instances.push(a1("old", 4, 24, "2026-09-01T00:00:00Z", "2026-11-30T23:00:00Z")); }));
    expect(r.ok).toBe(true);
    expect(r.allocations).toHaveLength(1);
  });

  it("allows two micro instances and refuses a third", () => {
    const micro = (n: number): Allocation => ({ name: `micro-${n}`, shape: MICRO_SHAPE, ocpus: null, memoryGb: null, region: HOME, alwaysFreeEligible: true, startAt: "2026-10-01T00:00:00Z" });
    const two = run(base((i) => { i.instances.push(micro(1), micro(2)); i.volumes.push(boot("m1", 50), boot("m2", 50)); }));
    expect(two.ok).toBe(true);
    expect(two.compute.microInstances).toBe(2);
    const three = run(base((i) => { i.instances.push(micro(1), micro(2)); i.proposed.push({ ...micro(3), startAt: "2026-12-25T00:00:00Z" }); i.volumes = [boot("a", 50), boot("m1", 50), boot("m2", 50), boot("m3", 50, { createAt: "2026-12-25T00:00:00Z" })]; }));
    expect(blockers(three)).toEqual(["OVER_ALLOWANCE:micro instances"]);
  });
});

describe("unknown, stale, billable and ineligible values abort", () => {
  it.each([
    ["OCPU-hours used", (i: PreflightInput) => { i.usageToDate.a1OcpuHours = null; }, "UNKNOWN:usageToDate.a1OcpuHours"],
    ["GB-hours used", (i: PreflightInput) => { i.usageToDate.a1MemoryGbHours = undefined; }, "UNKNOWN:usageToDate.a1MemoryGbHours"],
    ["time of the reading", (i: PreflightInput) => { i.usageToDate.readAt = null; }, "UNKNOWN:usageToDate.readAt"],
    ["coverage of the reading", (i: PreflightInput) => { i.usageToDate.coversThrough = null; }, "UNKNOWN:usageToDate.coversThrough"],
    ["cost to date", (i: PreflightInput) => { i.usageToDate.costToDate = null; }, "UNKNOWN:usageToDate.costToDate"],
    ["home region", (i: PreflightInput) => { i.tenancy.homeRegion = null; }, "UNKNOWN:tenancy.homeRegion"],
    ["account type", (i: PreflightInput) => { i.tenancy.accountType = null; }, "UNKNOWN:tenancy.accountType"],
    ["confirmed OCPU allowance", (i: PreflightInput) => { i.tenancy.limits.a1OcpuHours = null; }, "UNKNOWN:tenancy.limits.a1OcpuHours"],
    ["date the limits were read", (i: PreflightInput) => { i.tenancy.limitsReadAt = null; }, "UNKNOWN:tenancy.limitsReadAt"],
    ["volume backup count", (i: PreflightInput) => { i.volumeBackups.existing = null; }, "UNKNOWN:volumeBackups"],
    ["object storage", (i: PreflightInput) => { i.objectStorage.archiveGb = null; }, "UNKNOWN:objectStorage"],
    ["egress", (i: PreflightInput) => { i.egress.expectedRemainingGb = null; }, "UNKNOWN:egress"],
    ["volume tier", (i: PreflightInput) => { i.volumes[0].vpusPerGb = null; }, "UNKNOWN:volumes[0] app-boot"],
    ["instance size", (i: PreflightInput) => { i.instances[0].memoryGb = null; }, "UNKNOWN:instances[0] app"],
    ["instance start", (i: PreflightInput) => { i.instances[0].startAt = "yesterday"; }, "UNKNOWN:instances[0] app"],
  ])("unknown %s", (_label, change, expected) => {
    const r = run(base(change));
    expect(r.ok).toBe(false);
    expect(blockers(r)).toContain(expected);
    expect(exitCodeFor(r)).toBe(2);
  });

  it("missing lists are unknown, not empty", () => {
    const r = run(base((i) => {
      const loose = i as unknown as Record<string, unknown>;
      delete loose.instances;
      delete loose.volumes;
      delete loose.otherResources;
    }));
    expect(blockers(r)).toEqual(expect.arrayContaining(["UNKNOWN:instances", "UNKNOWN:volumes", "UNKNOWN:otherResources"]));
  });

  it("usage read exactly 24 hours ago is accepted; a minute older is stale", () => {
    expect(run(base((i) => { i.usageToDate.readAt = "2026-12-23T03:00:00Z"; })).ok).toBe(true);
    const r = run(base((i) => { i.usageToDate.readAt = "2026-12-23T02:59:00Z"; }));
    expect(blockers(r)).toEqual(["STALE:usageToDate.readAt"]);
  });

  it("the allowed age is a stated option", () => {
    const sixHoursOld = base((i) => { i.usageToDate.readAt = "2026-12-23T21:00:00Z"; i.usageToDate.coversThrough = "2026-12-23T00:00:00Z"; });
    expect(run(sixHoursOld, NOW, { maxUsageAgeHours: 6 }).ok).toBe(true);
    expect(codes(run(sixHoursOld, NOW, { maxUsageAgeHours: 5 }))).toEqual(["STALE"]);
  });

  it("a limits reading older than 31 days is stale", () => {
    expect(blockers(run(base((i) => { i.tenancy.limitsReadAt = "2026-11-20T00:00:00Z"; })))).toEqual(["STALE:tenancy.limitsReadAt"]);
  });

  it("readings dated in the future are rejected", () => {
    expect(codes(run(base((i) => { i.usageToDate.readAt = "2026-12-24T09:00:00Z"; })))).toContain("INVALID_INPUT");
    expect(codes(run(base((i) => { i.usageToDate.coversThrough = "2026-12-24T02:00:00Z"; })))).toContain("INVALID_INPUT");
  });

  it("any cost above zero is billable", () => {
    expect(blockers(run(base((i) => { i.usageToDate.costToDate = 0.01; })))).toEqual(["BILLABLE:usageToDate.costToDate"]);
  });

  it("a shape outside Always Free is billable", () => {
    const r = run(base((i) => { i.proposed = [{ ...a1("x86", 1, 16, "2026-12-25T00:00:00Z"), shape: "VM.Standard.E4.Flex" }]; }));
    expect(blockers(r)).toEqual(["BILLABLE:proposed[0] x86"]);
  });

  it("eligibility must be confirmed, and must be in the home region", () => {
    const start = "2026-12-24T12:00:00Z";
    const swap = (change: (p: Allocation) => void) => base((i) => {
      i.instances[0].endAt = start;
      const p = a1("app-new", 2, 12, start);
      change(p);
      i.proposed = [p];
      i.volumes = [boot("app-boot", 100, { deleteAt: start }), boot("app-new-boot", 100, { createAt: start })];
    });
    expect(run(swap(() => {})).ok).toBe(true);
    expect(blockers(run(swap((p) => { p.alwaysFreeEligible = null; })))).toEqual(["UNKNOWN:proposed[0] app-new"]);
    expect(blockers(run(swap((p) => { p.alwaysFreeEligible = false; })))).toEqual(["NOT_ELIGIBLE:proposed[0] app-new"]);
    expect(blockers(run(swap((p) => { p.region = "yy-other-1"; })))).toEqual(["NOT_ELIGIBLE:proposed[0] app-new"]);
  });

  it("other resources must be known to be free", () => {
    const withOther = (billable: boolean | null, eligible: boolean | null) => run(base((i) => { i.otherResources = [{ name: "reserved public IP", billable, alwaysFreeEligible: eligible }]; }));
    expect(withOther(false, true).ok).toBe(true);
    expect(codes(withOther(true, true))).toEqual(["BILLABLE"]);
    expect(codes(withOther(null, true))).toEqual(["UNKNOWN"]);
    expect(codes(withOther(false, null))).toEqual(["UNKNOWN"]);
    expect(codes(withOther(false, false))).toEqual(["NOT_ELIGIBLE"]);
  });

  it("uses the lower figure when the tenancy shows less than the working ceiling, and never more", () => {
    const lower = run(base((i) => { i.tenancy.limits.a1OcpuHours = 1400; }));
    expect(lower.limits.a1OcpuHours).toBe(1400);
    expect(blockers(lower)).toEqual(["OVER_ALLOWANCE:A1 OCPU-hours", "OVER_ALLOWANCE_NEXT_MONTH:A1 OCPU-hours"]); // 1,488 > 1,400 in January too
    const higher = run(base((i) => { i.tenancy.limits = { a1OcpuHours: 3000, a1MemoryGbHours: 18000, blockStorageGb: 200 }; }));
    expect(higher.limits.a1OcpuHours).toBe(WORKING_CEILING.a1OcpuHours);
    expect(higher.limits.a1MemoryGbHours).toBe(WORKING_CEILING.a1MemoryGbHours);
    expect(higher.ok).toBe(true);
    expect(higher.findings.filter((f) => f.code === "LIMITS_DIFFER")).toHaveLength(2);
  });
});

describe("delayed usage data is reconciled against allocation history", () => {
  it("a report that is behind history produces a warning and the projection uses history", () => {
    // covers 19 days (456 h): history says 912 OCPU-h, the console still shows 900
    const r = run(base((i) => { i.usageToDate = { ...i.usageToDate, coversThrough: "2026-12-20T00:00:00Z", a1OcpuHours: 900, a1MemoryGbHours: 5400 }; }));
    expect(r.compute.ocpuHours).toMatchObject({ reportedToDate: 900, historyToCoverage: 912, remainingAfterCoverage: 576, projected: 1488 });
    expect(r.findings.filter((f) => f.code === "USAGE_BEHIND_HISTORY").map((f) => f.subject)).toEqual(["A1 OCPU-hours", "A1 memory GB-hours"]);
    expect(r.ok).toBe(true);
  });

  it("history catches an overrun that the late report would hide", () => {
    // a second instance ran for 48 hours early in the month and was terminated; the console has not caught up
    const r = run(base((i) => {
      i.tenancy.accountType = "pay-as-you-go";
      i.instances.push(a1("experiment", 1, 6, "2026-12-01T00:00:00Z", "2026-12-03T00:00:00Z"));
    }));
    expect(r.compute.ocpuHours.reportedToDate! + r.compute.ocpuHours.remainingAfterCoverage).toBe(1488); // the report alone would pass
    expect(r.compute.ocpuHours.projected).toBe(1536);
    expect(blockers(r)).toEqual(["OVER_ALLOWANCE:A1 OCPU-hours", "OVER_ALLOWANCE:A1 memory GB-hours"]);
  });

  it("usage the listed instances cannot explain is treated as unknown", () => {
    const r = run(base((i) => { i.usageToDate.a1OcpuHours = 1200; i.usageToDate.a1MemoryGbHours = 7200; }));
    expect(blockers(r)).toEqual(expect.arrayContaining(["UNEXPLAINED_USAGE:A1 OCPU-hours", "UNEXPLAINED_USAGE:A1 memory GB-hours"]));
    expect(r.ok).toBe(false);
  });

  it("inside the tolerance the higher of the two figures is used", () => {
    const r = run(base((i) => { i.usageToDate.a1OcpuHours = 1057.5; }));
    expect(r.compute.ocpuHours.projected).toBe(1489.5);
    expect(r.ok).toBe(true);
    expect(r.findings.filter((f) => f.code === "UNEXPLAINED_USAGE")).toHaveLength(0);
  });

  it("with no coverage time, nothing is assumed to be covered", () => {
    const r = run(base((i) => { i.usageToDate.coversThrough = null; }));
    // the reported 1,056 is added to the whole month of provisioned hours rather than netted against it
    expect(r.compute.ocpuHours.projected).toBe(1056 + 1488);
    expect(r.ok).toBe(false);
  });
});

describe("storage, backups and egress", () => {
  it("200 GB of boot + block storage passes, 201 GB fails", () => {
    expect(run(base((i) => { i.volumes = [boot("a", 150), { ...boot("data", 50), kind: "block" }]; })).ok).toBe(true);
    expect(blockers(run(base((i) => { i.volumes = [boot("a", 150), { ...boot("data", 51), kind: "block" }]; })))).toEqual(["OVER_ALLOWANCE:block storage"]);
  });

  it("two boot volumes alive at once are added together", () => {
    const at = "2026-12-24T12:00:00Z";
    const swap = (oldGoesAt: string) => run(base((i) => {
      i.instances[0].endAt = at;
      i.proposed = [a1("app-new", 2, 12, at)];
      i.volumes = [boot("old", 150, { deleteAt: oldGoesAt }), boot("new", 100, { createAt: at })];
    }));
    expect(swap(at).storage.peakBlockGb).toBe(150);
    expect(swap(at).ok).toBe(true);
    const kept = swap("2026-12-26T00:00:00Z");
    expect(kept.storage.peakBlockGb).toBe(250);
    expect(blockers(kept)).toEqual(["OVER_ALLOWANCE:block storage"]);
  });

  it("a higher performance tier or a volume outside the home region is refused", () => {
    expect(blockers(run(base((i) => { i.volumes[0].vpusPerGb = 20; })))).toEqual(["BILLABLE:volumes[0] app-boot"]);
    expect(blockers(run(base((i) => { i.volumes[0].region = "yy-other-1"; })))).toEqual(["NOT_ELIGIBLE:volumes[0] app-boot"]);
  });

  it("five volume backups pass, six fail", () => {
    expect(run(base((i) => { i.volumeBackups = { existing: 3, proposed: 2 }; })).ok).toBe(true);
    expect(blockers(run(base((i) => { i.volumeBackups = { existing: 3, proposed: 3 }; })))).toEqual(["OVER_ALLOWANCE:volume backups"]);
  });

  it("object storage: 20 GB in total, and 10 GB a tier outside an Always-Free-only tenancy", () => {
    const os = (standardGb: number, archiveGb: number, account: "always-free" | "pay-as-you-go") =>
      run(base((i) => { i.tenancy.accountType = account; i.objectStorage = { standardGb, infrequentAccessGb: 0, archiveGb, apiRequestsPerMonth: 50_000 }; }));
    expect(os(20, 0, "always-free").ok).toBe(true);
    expect(codes(os(20, 1, "always-free"))).toEqual(["OVER_ALLOWANCE"]);
    expect(codes(os(11, 0, "pay-as-you-go"))).toEqual(["OVER_ALLOWANCE"]);
    expect(os(10, 10, "pay-as-you-go").ok).toBe(true);
    expect(codes(run(base((i) => { i.objectStorage.apiRequestsPerMonth = 50_001; })))).toEqual(["OVER_ALLOWANCE"]);
  });

  it("outbound data: 10,000 GB passes, one more fails", () => {
    expect(run(base((i) => { i.egress = { usedGbToDate: 4000, expectedRemainingGb: 6000 }; })).ok).toBe(true);
    expect(blockers(run(base((i) => { i.egress = { usedGbToDate: 4000, expectedRemainingGb: 6001 }; })))).toEqual(["OVER_ALLOWANCE:egress"]);
  });
});

describe("a budget alert is only a soft warning", () => {
  it("a fired alert does not abort by itself", () => {
    const r = run(base((i) => { i.budgetAlert = { configured: true, triggered: true }; }));
    expect(r.ok).toBe(true);
    expect(r.findings).toEqual([expect.objectContaining({ severity: "warning", code: "BUDGET_ALERT" })]);
  });

  it("a missing alert is a warning", () => {
    const r = run(base((i) => { delete i.budgetAlert; }));
    expect(r.ok).toBe(true);
    expect(r.findings.map((f) => f.code)).toEqual(["BUDGET_ALERT"]);
  });

  it("a quiet alert does not rescue an overrun", () => {
    const r = run(base((i) => { i.instances.push(a1("second", 2, 12, "2026-12-20T00:00:00Z")); i.usageToDate.a1OcpuHours = 1056 + 2 * 72; i.usageToDate.a1MemoryGbHours = 6336 + 12 * 72; }));
    expect(r.ok).toBe(false);
    expect(r.findings.some((f) => f.code === "BUDGET_ALERT")).toBe(false);
    expect(exitCodeFor(r)).toBe(2);
  });
});

describe("helpers and report", () => {
  it("overlapMs never goes negative", () => {
    expect(overlapMs(0, 10, 5, 20)).toBe(5);
    expect(overlapMs(0, 10, 10, 20)).toBe(0);
    expect(overlapMs(0, 10, 30, 40)).toBe(0);
    expect(overlapMs(0, Number.POSITIVE_INFINITY, 5, 20)).toBe(15);
  });

  it("peakConcurrent looks only at the future and treats a handover at one instant as sequential", () => {
    const items = [{ startMs: 0, endMs: 100, value: 2 }, { startMs: 100, endMs: Number.POSITIVE_INFINITY, value: 2 }, { startMs: 50, endMs: 60, value: 1 }];
    expect(peakConcurrent(items, 0)).toBe(3);
    expect(peakConcurrent(items, 70)).toBe(2);
    expect(peakConcurrent([], 0)).toBe(0);
  });

  it("the report states the decision and lists every blocker", () => {
    const pass = formatReport(run(base()));
    expect(pass).toContain("DECISION: PROCEED");
    expect(pass).toContain("A1 OCPU-hours: projected 1488 of 1500 (headroom 12)");
    expect(pass).toContain("A1 memory GB-hours: projected 8928 of 9000 (headroom 72)");
    const fail = formatReport(run(base((i) => { i.usageToDate.a1OcpuHours = null; })));
    expect(fail).toContain("DECISION: ABORT");
    expect(fail).toContain("[UNKNOWN] usageToDate.a1OcpuHours");
  });
});
