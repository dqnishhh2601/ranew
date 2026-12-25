// Steady-state Always Free allowance arithmetic: month lengths, exactly at each cap, one unit over each cap,
// instances already in the tenancy, fractional hours, and the shape Ranew plans to run.
// Pure: no database, no network, no clock.
//   npx vitest run -c vitest.pure.config.mts tests/unit/free-tier-allowance.test.ts
//
// The allowance is the one this project's brief fixes: 1,500 OCPU-hours and 9,000 GB-hours of Ampere A1 per
// month, and 200 GB of boot + block storage. Every expected figure below is written out as arithmetic.
import { describe, expect, it } from "vitest";
import {
  A1_SHAPE, WORKING_CEILING, evaluatePreflight, monthlyAllowance,
  type AllowancePlan, type AlwaysOnInstance, type PreflightInput,
} from "../../scripts/lib/oci-budget";

/** The planned shape (docs/deploy-oracle.md section 4): one VM.Standard.A1.Flex, 2 OCPU / 12 GB, always on, one 100 GB boot volume. */
const APP: AlwaysOnInstance = { name: "ranew-app", ocpus: 2, memoryGb: 12, hoursPerDay: 24 };
const BOOT_GB = 100;

const plan = (daysInMonth: number, extra: Partial<AllowancePlan> = {}): AllowancePlan =>
  ({ daysInMonth, instances: [APP], blockStorageGb: BOOT_GB, ...extra });
const inst = (name: string, ocpus: number, memoryGb: number, hoursPerDay: number): AlwaysOnInstance => ({ name, ocpus, memoryGb, hoursPerDay });

describe("the allowance is the one the brief fixes", () => {
  it("1,500 OCPU-hours, 9,000 GB-hours, 200 GB", () => {
    expect(WORKING_CEILING.a1OcpuHours).toBe(1500);
    expect(WORKING_CEILING.a1MemoryGbHours).toBe(9000);
    expect(WORKING_CEILING.blockStorageGb).toBe(200);
    const r = monthlyAllowance(plan(31));
    expect([r.ocpuHours.limit, r.memoryGbHours.limit, r.blockStorageGb.limit]).toEqual([1500, 9000, 200]);
  });
});

describe("the planned shape in every month length", () => {
  // hours = days × 24; OCPU-h = 2 × hours; GB-h = 12 × hours; headroom = 1,500 − OCPU-h and 9,000 − GB-h
  it.each([
    [28, 672, 1344, 8064, 156, 936],
    [29, 696, 1392, 8352, 108, 648],
    [30, 720, 1440, 8640, 60, 360],
    [31, 744, 1488, 8928, 12, 72],
  ])("%i days: %i hours, %i OCPU-h, %i GB-h, headroom %i and %i", (days, hours, ocpuH, gbH, ocpuLeft, gbLeft) => {
    const r = monthlyAllowance(plan(days));
    expect(r.daysInMonth).toBe(days);
    expect(r.hoursInMonth).toBe(hours);
    expect(r.ocpuHours).toEqual({ limit: 1500, planned: ocpuH, existing: 0, used: ocpuH, headroom: ocpuLeft, within: true });
    expect(r.memoryGbHours).toEqual({ limit: 9000, planned: gbH, existing: 0, used: gbH, headroom: gbLeft, within: true });
    expect(r.blockStorageGb).toEqual({ limit: 200, planned: 100, existing: 0, used: 100, headroom: 100, within: true });
    expect(r.exceeded).toEqual([]);
    expect(r.problems).toEqual([]);
    expect(r.reasons).toEqual([]);
    expect(r.verdict).toBe("WITHIN_ALLOWANCE");
    expect(r.ok).toBe(true);
  });

  it("the 31-day month is the worst case: 12 OCPU-h and 72 GB-h to spare, which is 6 hours of a second instance of the same size", () => {
    const r = monthlyAllowance(plan(31));
    expect(r.ocpuHours.headroom / APP.ocpus).toBe(6); // 12 ÷ 2
    expect(r.memoryGbHours.headroom / APP.memoryGb).toBe(6); // 72 ÷ 12
    // …so 6 hours of overlap in the month (6/31 of an hour a day) lands exactly on both caps, and 7 hours is over
    const six = monthlyAllowance(plan(31, { instances: [APP, inst("replacement", 2, 12, 6 / 31)] }));
    expect([six.ocpuHours.used, six.memoryGbHours.used, six.ok]).toEqual([1500, 9000, true]);
    const seven = monthlyAllowance(plan(31, { instances: [APP, inst("replacement", 2, 12, 7 / 31)] }));
    expect([seven.ocpuHours.used, seven.memoryGbHours.used, seven.ok]).toEqual([1502, 9012, false]);
  });

  it("two halves (1 OCPU / 6 GB each) cost the same as one 2 OCPU / 12 GB instance", () => {
    const halves = monthlyAllowance(plan(31, { instances: [inst("a", 1, 6, 24), inst("b", 1, 6, 24)] }));
    expect([halves.ocpuHours.used, halves.memoryGbHours.used]).toEqual([1488, 8928]);
  });

  it("agrees with the dated preflight for a full 31-day month (December 2026)", () => {
    const home = "xx-example-1"; // fictional region name
    const input: PreflightInput = {
      schemaVersion: 1, month: "2026-12",
      tenancy: { homeRegion: home, accountType: "always-free", limitsReadAt: "2026-12-24T00:00:00Z", limits: { a1OcpuHours: 1500, a1MemoryGbHours: 9000, blockStorageGb: 200 } },
      usageToDate: { readAt: "2026-12-24T01:00:00Z", coversThrough: "2026-12-23T00:00:00Z", a1OcpuHours: 2 * 528, a1MemoryGbHours: 12 * 528, costToDate: 0 },
      instances: [{ name: APP.name, shape: A1_SHAPE, ocpus: APP.ocpus, memoryGb: APP.memoryGb, region: home, alwaysFreeEligible: true, startAt: "2026-11-01T00:00:00Z" }],
      proposed: [],
      volumes: [{ name: "boot", kind: "boot", sizeGb: BOOT_GB, region: home, alwaysFreeEligible: true, vpusPerGb: 10 }],
      volumeBackups: { existing: 0, proposed: 0 },
      objectStorage: { standardGb: 0, infrequentAccessGb: 0, archiveGb: 0, apiRequestsPerMonth: 0 },
      egress: { usedGbToDate: 0, expectedRemainingGb: 0 },
      otherResources: [],
      budgetAlert: { configured: true, triggered: false },
    };
    const dated = evaluatePreflight(input, { now: new Date("2026-12-24T03:00:00Z") });
    const steady = monthlyAllowance(plan(31));
    expect(dated.ok).toBe(true);
    expect(dated.month.hours).toBe(steady.hoursInMonth);
    expect(dated.compute.ocpuHours.projected).toBe(steady.ocpuHours.used);
    expect(dated.compute.ocpuHours.headroom).toBe(steady.ocpuHours.headroom);
    expect(dated.compute.memoryGbHours.projected).toBe(steady.memoryGbHours.used);
    expect(dated.compute.memoryGbHours.headroom).toBe(steady.memoryGbHours.headroom);
    expect(dated.storage.peakBlockGb).toBe(steady.blockStorageGb.used);
  });
});

describe("exactly at a cap passes", () => {
  // 30-day month: the app alone uses 2 × 720 = 1,440 OCPU-h and 12 × 720 = 8,640 GB-h, leaving 60 and 360.
  it("OCPU-hours exactly 1,500 (GB-hours below their cap)", () => {
    // + 1 OCPU / 1 GB for 2 h a day = 60 h: 60 OCPU-h, 60 GB-h
    const r = monthlyAllowance(plan(30, { instances: [APP, inst("small", 1, 1, 2)] }));
    expect(r.ocpuHours).toMatchObject({ used: 1500, headroom: 0, within: true });
    expect(r.memoryGbHours).toMatchObject({ used: 8700, headroom: 300, within: true });
    expect(r.exceeded).toEqual([]);
    expect(r.verdict).toBe("WITHIN_ALLOWANCE");
  });

  it("GB-hours exactly 9,000 (OCPU-hours below their cap)", () => {
    // + 1 OCPU / 12 GB for 1 h a day = 30 h: 30 OCPU-h, 360 GB-h
    const r = monthlyAllowance(plan(30, { instances: [APP, inst("wide", 1, 12, 1)] }));
    expect(r.ocpuHours).toMatchObject({ used: 1470, headroom: 30, within: true });
    expect(r.memoryGbHours).toMatchObject({ used: 9000, headroom: 0, within: true });
    expect(r.ok).toBe(true);
  });

  it("block storage exactly 200 GB", () => {
    const r = monthlyAllowance(plan(30, { blockStorageGb: 200 }));
    expect(r.blockStorageGb).toEqual({ limit: 200, planned: 200, existing: 0, used: 200, headroom: 0, within: true });
    expect(r.ok).toBe(true);
  });

  it("all three exactly at their caps at once, in a 31-day month", () => {
    // app 1,488 / 8,928; + 1 OCPU / 6 GB for 12 hours in the month (12/31 h a day): 12 OCPU-h, 72 GB-h; 100 + 100 GB
    const r = monthlyAllowance(plan(31, { instances: [APP, inst("extra", 1, 6, 12 / 31)], existingBlockStorageGb: 100 }));
    expect(r.ocpuHours).toMatchObject({ used: 1500, headroom: 0, within: true });
    expect(r.memoryGbHours).toMatchObject({ used: 9000, headroom: 0, within: true });
    expect(r.blockStorageGb).toMatchObject({ used: 200, headroom: 0, within: true });
    expect(r.exceeded).toEqual([]);
    expect(r.verdict).toBe("WITHIN_ALLOWANCE");
    expect(r.ok).toBe(true);
  });
});

describe("one unit over a cap fails and names the limit", () => {
  it("1,501 OCPU-hours: only OCPU-hours is named", () => {
    // 1,440 + 1 OCPU / 1 GB for 61 hours in the month (61/30 h a day): 61 OCPU-h, 61 GB-h
    const r = monthlyAllowance(plan(30, { instances: [APP, inst("small", 1, 1, 61 / 30)] }));
    expect(r.ocpuHours).toMatchObject({ used: 1501, headroom: -1, within: false });
    expect(r.memoryGbHours).toMatchObject({ used: 8701, headroom: 299, within: true });
    expect(r.exceeded).toEqual(["A1 OCPU-hours"]);
    expect(r.reasons).toEqual(["A1 OCPU-hours: 1501 OCPU-hours against an allowance of 1500; over by 1."]);
    expect(r.verdict).toBe("OVER_ALLOWANCE");
    expect(r.ok).toBe(false);
  });

  it("9,001 GB-hours: only GB-hours is named", () => {
    // 8,640 + 1 OCPU / 19 GB for 19 hours in the month (19/30 h a day): 19 OCPU-h, 361 GB-h
    const r = monthlyAllowance(plan(30, { instances: [APP, inst("wide", 1, 19, 19 / 30)] }));
    expect(r.ocpuHours).toMatchObject({ used: 1459, headroom: 41, within: true });
    expect(r.memoryGbHours).toMatchObject({ used: 9001, headroom: -1, within: false });
    expect(r.exceeded).toEqual(["A1 memory GB-hours"]);
    expect(r.reasons).toEqual(["A1 memory GB-hours: 9001 GB-hours against an allowance of 9000; over by 1."]);
    expect(r.verdict).toBe("OVER_ALLOWANCE");
  });

  it("201 GB of block storage: only block storage is named", () => {
    const r = monthlyAllowance(plan(30, { blockStorageGb: 201 }));
    expect(r.blockStorageGb).toMatchObject({ used: 201, headroom: -1, within: false });
    expect(r.ocpuHours.within).toBe(true);
    expect(r.memoryGbHours.within).toBe(true);
    expect(r.exceeded).toEqual(["block storage"]);
    expect(r.reasons).toEqual(["block storage: 201 GB against an allowance of 200; over by 1."]);
    expect(r.verdict).toBe("OVER_ALLOWANCE");
  });

  it("all three over by one are all named, in a fixed order", () => {
    // extras: 1 OCPU / 1 GB for 60 h (2 h a day) → 60 OCPU-h, 60 GB-h;  1 OCPU / 301 GB for 1 h (1/30 h a day) → 1 OCPU-h, 301 GB-h
    // 1,440 + 60 + 1 = 1,501 OCPU-h;  8,640 + 60 + 301 = 9,001 GB-h;  201 GB
    const r = monthlyAllowance(plan(30, { instances: [APP, inst("a", 1, 1, 2), inst("b", 1, 301, 1 / 30)], blockStorageGb: 201 }));
    expect([r.ocpuHours.used, r.memoryGbHours.used, r.blockStorageGb.used]).toEqual([1501, 9001, 201]);
    expect(r.exceeded).toEqual(["A1 OCPU-hours", "A1 memory GB-hours", "block storage"]);
    expect(r.reasons).toHaveLength(3);
    expect(r.ok).toBe(false);
  });

  it("the smallest step the arithmetic counts, one millisecond of one OCPU, is already over", () => {
    const oneMs = 1 / 3_600_000; // hours
    const at = monthlyAllowance(plan(30, { instances: [APP, inst("small", 1, 1, 2)] }));
    const over = monthlyAllowance(plan(30, { instances: [APP, inst("small", 1, 1, 2 + oneMs / 30)] }));
    expect(at.ocpuHours.within).toBe(true);
    expect(over.ocpuHours.within).toBe(false);
    expect(over.exceeded).toEqual(["A1 OCPU-hours"]);
  });
});

describe("an instance already in the tenancy draws on the same allowance", () => {
  it("a small existing instance that still fits: exact totals and what is left", () => {
    // existing 1 OCPU / 6 GB for a quarter of an hour a day in a 31-day month = 7.75 h: 7.75 OCPU-h, 46.5 GB-h
    const r = monthlyAllowance(plan(31, { existing: [inst("someone-elses", 1, 6, 0.25)], existingBlockStorageGb: 50 }));
    expect(r.ocpuHours).toEqual({ limit: 1500, planned: 1488, existing: 7.75, used: 1495.75, headroom: 4.25, within: true });
    expect(r.memoryGbHours).toEqual({ limit: 9000, planned: 8928, existing: 46.5, used: 8974.5, headroom: 25.5, within: true });
    expect(r.blockStorageGb).toEqual({ limit: 200, planned: 100, existing: 50, used: 150, headroom: 50, within: true });
    expect(r.ok).toBe(true);
  });

  it("an always-on 1 OCPU / 6 GB instance leaves no room for the app in any month", () => {
    // 31 days: existing 744 / 4,464 + app 1,488 / 8,928 = 2,232 / 13,392
    const r31 = monthlyAllowance(plan(31, { existing: [inst("someone-elses", 1, 6, 24)] }));
    expect(r31.ocpuHours).toEqual({ limit: 1500, planned: 1488, existing: 744, used: 2232, headroom: -732, within: false });
    expect(r31.memoryGbHours).toEqual({ limit: 9000, planned: 8928, existing: 4464, used: 13392, headroom: -4392, within: false });
    expect(r31.exceeded).toEqual(["A1 OCPU-hours", "A1 memory GB-hours"]);
    // 28 days, the most forgiving month: 672 / 4,032 + 1,344 / 8,064 = 2,016 / 12,096
    const r28 = monthlyAllowance(plan(28, { existing: [inst("someone-elses", 1, 6, 24)] }));
    expect([r28.ocpuHours.used, r28.memoryGbHours.used]).toEqual([2016, 12096]);
    expect(r28.exceeded).toEqual(["A1 OCPU-hours", "A1 memory GB-hours"]);
  });

  it("existing volumes count: 100 GB already there fits exactly, 101 GB does not", () => {
    expect(monthlyAllowance(plan(31, { existingBlockStorageGb: 100 })).blockStorageGb).toMatchObject({ existing: 100, used: 200, headroom: 0, within: true });
    const over = monthlyAllowance(plan(31, { existingBlockStorageGb: 101 }));
    expect(over.blockStorageGb).toMatchObject({ existing: 101, used: 201, headroom: -1, within: false });
    expect(over.exceeded).toEqual(["block storage"]);
  });

  it("the existing instance alone can already be over, before anything is planned", () => {
    // 3 OCPU / 18 GB always on for 31 days: 2,232 OCPU-h, 13,392 GB-h
    const r = monthlyAllowance({ daysInMonth: 31, instances: [], existing: [inst("big", 3, 18, 24)], blockStorageGb: 0, existingBlockStorageGb: 150 });
    expect(r.ocpuHours).toMatchObject({ planned: 0, existing: 2232, used: 2232, within: false });
    expect(r.memoryGbHours).toMatchObject({ planned: 0, existing: 13392, used: 13392, within: false });
    expect(r.blockStorageGb).toMatchObject({ planned: 0, existing: 150, used: 150, headroom: 50, within: true });
  });
});

describe("fractional hours", () => {
  it("7.5 hours a day", () => {
    // 31 × 7.5 = 232.5 h: 2 × 232.5 = 465 OCPU-h, 12 × 232.5 = 2,790 GB-h
    const r = monthlyAllowance({ daysInMonth: 31, instances: [inst("office-hours", 2, 12, 7.5)], blockStorageGb: 100 });
    expect(r.ocpuHours).toEqual({ limit: 1500, planned: 465, existing: 0, used: 465, headroom: 1035, within: true });
    expect(r.memoryGbHours).toEqual({ limit: 9000, planned: 2790, existing: 0, used: 2790, headroom: 6210, within: true });
  });

  it("42 minutes a day for 28 days is exactly 19.6 hours (0.7 × 28 is not 19.6 in floating point)", () => {
    expect(0.7 * 28).not.toBe(19.6); // 19.599999999999998
    expect(5 * (0.7 * 28)).not.toBe(98);
    // 5 OCPU / 10 GB for 19.6 h: 98 OCPU-h, 196 GB-h
    const r = monthlyAllowance({ daysInMonth: 28, instances: [inst("tiny", 5, 10, 0.7)], blockStorageGb: 47 });
    expect(r.ocpuHours.used).toBe(98);
    expect(r.memoryGbHours.used).toBe(196);
    expect(r.ocpuHours.headroom).toBe(1402);
    expect(r.memoryGbHours.headroom).toBe(8804);
  });

  it("twenty minutes a day for 30 days is exactly 10 hours", () => {
    const r = monthlyAllowance({ daysInMonth: 30, instances: [inst("tiny", 4, 24, 1 / 3)], blockStorageGb: 47 });
    expect([r.ocpuHours.used, r.memoryGbHours.used]).toEqual([40, 240]);
  });

  it("fractions of an hour on top of the app: 30 minutes a day in a 29-day month", () => {
    // app 1,392 / 8,352; + 2 OCPU / 12 GB for 14.5 h: 29 OCPU-h, 174 GB-h
    const r = monthlyAllowance(plan(29, { instances: [APP, inst("half-hour", 2, 12, 0.5)] }));
    expect(r.ocpuHours).toMatchObject({ used: 1421, headroom: 79, within: true });
    expect(r.memoryGbHours).toMatchObject({ used: 8526, headroom: 474, within: true });
  });

  it("a fraction that goes over: half an hour a day of a 1 OCPU / 6 GB instance beside the app in a 31-day month", () => {
    // 15.5 h: 15.5 OCPU-h and 93 GB-h on top of 1,488 / 8,928
    const r = monthlyAllowance(plan(31, { instances: [APP, inst("half-hour", 1, 6, 0.5)] }));
    expect(r.ocpuHours).toMatchObject({ used: 1503.5, headroom: -3.5, within: false });
    expect(r.memoryGbHours).toMatchObject({ used: 9021, headroom: -21, within: false });
    expect(r.reasons).toEqual([
      "A1 OCPU-hours: 1503.500 OCPU-hours against an allowance of 1500; over by 3.500.",
      "A1 memory GB-hours: 9021 GB-hours against an allowance of 9000; over by 21.",
    ]);
  });

  it("an instance that exists for zero hours uses nothing", () => {
    const r = monthlyAllowance(plan(31, { instances: [APP, inst("never", 4, 24, 0)] }));
    expect([r.ocpuHours.used, r.memoryGbHours.used, r.ok]).toEqual([1488, 8928, true]);
  });
});

describe("input that cannot be used is refused, not guessed", () => {
  it.each([27, 32, 30.5, 0, Number.NaN])("a month of %s days", (days) => {
    const r = monthlyAllowance(plan(days));
    expect(r.verdict).toBe("INVALID_INPUT");
    expect(r.ok).toBe(false);
    expect(r.problems).toHaveLength(1);
    expect(r.problems[0]).toContain("daysInMonth must be 28, 29, 30 or 31");
  });

  it("sizes and hours out of range name the instance", () => {
    const r = monthlyAllowance(plan(31, { instances: [inst("neg", -1, 12, 24), inst("day-and-a-bit", 2, 12, 24.5), inst("no-memory", 2, 0, 24)] }));
    expect(r.verdict).toBe("INVALID_INPUT");
    expect(r.problems).toEqual([
      "instances[0] neg: ocpus must be above 0.",
      "instances[1] day-and-a-bit: hoursPerDay must be between 0 and 24.",
      "instances[2] no-memory: memoryGb must be above 0.",
    ]);
  });

  it("a missing instance list, a negative volume and an unknown existing volume are problems", () => {
    const loose = { daysInMonth: 31, blockStorageGb: -1, existingBlockStorageGb: Number.NaN } as unknown as AllowancePlan;
    const r = monthlyAllowance(loose);
    expect(r.verdict).toBe("INVALID_INPUT");
    expect(r.problems).toEqual([
      "instances must be a list (use [] for none).",
      "blockStorageGb must be 0 or more (got -1).",
      "existingBlockStorageGb must be 0 or more (got NaN).",
    ]);
  });

  it("an over-allowance plan with a bad input is reported as invalid, and still lists what is over", () => {
    const r = monthlyAllowance(plan(31, { existing: [inst("bad", 1, 6, 30)], blockStorageGb: 250 }));
    expect(r.verdict).toBe("INVALID_INPUT");
    expect(r.exceeded).toEqual(["block storage"]);
    expect(r.ok).toBe(false);
  });
});
