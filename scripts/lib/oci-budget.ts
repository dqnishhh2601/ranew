// Oracle Cloud "Always Free" preflight arithmetic. Pure functions: no file, network or clock access.
// The caller supplies the facts (read by a person from the tenancy console) and the evaluation time.
//
// What it answers: "if every existing and proposed allocation stays provisioned as described, does this
// tenancy stay inside the free allowances for this month and the next one?" Anything unknown, stale,
// billable, not eligible or over an allowance is a BLOCKER. A budget alert is never more than a warning:
// OCI budgets are "soft limits" that are evaluated every 24 hours and do not stop spending.
//
// All time arithmetic is in whole milliseconds and all comparisons are exact, so "exactly at the limit"
// passes and "one unit over" fails without floating-point surprises.

export const HOUR_MS = 3_600_000;
export const A1_SHAPE = "VM.Standard.A1.Flex";
export const MICRO_SHAPE = "VM.Standard.E2.1.Micro";

export interface FreeLimits {
  /** Ampere A1 OCPU-hours per month, whole tenancy. */
  a1OcpuHours: number;
  /** Ampere A1 memory GB-hours per month, whole tenancy. */
  a1MemoryGbHours: number;
  /** Boot + block volume GB, combined, home region. */
  blockStorageGb: number;
  /** Boot + block volume backups, combined. */
  volumeBackups: number;
  /** Object storage GB across all tiers in an Always-Free-only tenancy. */
  objectStorageGb: number;
  /** Per-tier object storage GB in a paid or trial tenancy. */
  objectStoragePerTierGb: number;
  objectStorageApiRequests: number;
  /** Outbound data per month in GB (10 TB, taken as 10,000 GB to stay on the low side). */
  egressGb: number;
  microInstances: number;
  /** Simultaneous A1 capacity in an Always-Free-only tenancy. */
  a1ConcurrentOcpus: number;
  a1ConcurrentMemoryGb: number;
  /** Smallest boot volume the docs mention (47 GB in one section, 50 GB in another; the lower is used as a sanity floor). */
  minBootVolumeGb: number;
  /** Balanced performance. Anything above is a paid performance tier as far as this check is concerned. */
  maxFreeVpusPerGb: number;
}

/** The ceiling this project designs against. See docs/evidence/release/infra/oracle-limits.md for the page text and date. */
export const WORKING_CEILING: Readonly<FreeLimits> = Object.freeze({
  a1OcpuHours: 1500,
  a1MemoryGbHours: 9000,
  blockStorageGb: 200,
  volumeBackups: 5,
  objectStorageGb: 20,
  objectStoragePerTierGb: 10,
  objectStorageApiRequests: 50_000,
  egressGb: 10_000,
  microInstances: 2,
  a1ConcurrentOcpus: 2,
  a1ConcurrentMemoryGb: 12,
  minBootVolumeGb: 47,
  maxFreeVpusPerGb: 10,
});

type Maybe<T> = T | null | undefined;

export type AccountType = "always-free" | "pay-as-you-go" | "free-trial";

export interface Allocation {
  name: string;
  shape: Maybe<string>;
  ocpus: Maybe<number>;
  memoryGb: Maybe<number>;
  region: Maybe<string>;
  /** As shown in the console for this shape in the home region. */
  alwaysFreeEligible: Maybe<boolean>;
  /** ISO time the instance was (or will be) created. */
  startAt: Maybe<string>;
  /** ISO time it was (or will be) TERMINATED. Leave out or null when it keeps running. A stopped instance still counts. */
  endAt?: Maybe<string>;
}

export interface Volume {
  name: string;
  kind: Maybe<"boot" | "block">;
  sizeGb: Maybe<number>;
  region: Maybe<string>;
  alwaysFreeEligible: Maybe<boolean>;
  /** Performance tier: 0 lower cost, 10 balanced. Higher tiers are treated as billable. */
  vpusPerGb: Maybe<number>;
  /** Leave out for a volume that exists now. */
  createAt?: Maybe<string>;
  /** Leave out when it is kept. */
  deleteAt?: Maybe<string>;
}

export interface PreflightInput {
  schemaVersion: 1;
  /** Billing month in UTC, "YYYY-MM". Must be the month that contains the evaluation time. */
  month: string;
  tenancy: {
    homeRegion: Maybe<string>;
    accountType: Maybe<AccountType>;
    /** When a person last compared the limits below with Oracle's page and the tenancy's Limits, Quotas and Usage screen. */
    limitsReadAt: Maybe<string>;
    /** The allowances as read. The lower of this and WORKING_CEILING is enforced. */
    limits: { a1OcpuHours: Maybe<number>; a1MemoryGbHours: Maybe<number>; blockStorageGb: Maybe<number> };
  };
  usageToDate: {
    /** When the figures were read from the console. */
    readAt: Maybe<string>;
    /** The last moment the usage report actually covers (usage data arrives late). */
    coversThrough: Maybe<string>;
    a1OcpuHours: Maybe<number>;
    a1MemoryGbHours: Maybe<number>;
    /** Month-to-date cost shown by the console, in any currency. Anything above zero is billable usage. */
    costToDate: Maybe<number>;
  };
  /** Every compute instance that existed at any time this month, including terminated ones. */
  instances: Allocation[];
  /** Instances this change would create. */
  proposed: Allocation[];
  volumes: Volume[];
  volumeBackups: { existing: Maybe<number>; proposed: Maybe<number> };
  objectStorage: { standardGb: Maybe<number>; infrequentAccessGb: Maybe<number>; archiveGb: Maybe<number>; apiRequestsPerMonth: Maybe<number> };
  egress: { usedGbToDate: Maybe<number>; expectedRemainingGb: Maybe<number> };
  /** Anything else in the tenancy: reserved IPs, load balancers, DNS zones, databases… */
  otherResources: { name: string; billable: Maybe<boolean>; alwaysFreeEligible: Maybe<boolean> }[];
  budgetAlert?: { configured: boolean; triggered?: boolean };
}

export interface PreflightOptions {
  /** Evaluation time. */
  now: Date;
  /** Usage figures older than this abort the check. Default 24 (OCI cost and budget data are evaluated daily). */
  maxUsageAgeHours?: number;
  /** A limits reading older than this aborts the check. Default 31. */
  maxLimitsAgeDays?: number;
  /** Allowed gap between reported usage and allocation history before it is treated as a discrepancy. */
  reconcileToleranceOcpuHours?: number;
  reconcileToleranceGbHours?: number;
}

export type FindingCode =
  | "INVALID_INPUT" | "UNKNOWN" | "STALE" | "BILLABLE" | "NOT_ELIGIBLE" | "OVER_ALLOWANCE" | "OVER_ALLOWANCE_NEXT_MONTH"
  | "OVER_CONCURRENT_CAPACITY" | "UNEXPLAINED_USAGE" | "USAGE_BEHIND_HISTORY" | "BUDGET_ALERT" | "LIMITS_DIFFER" | "ACCOUNT" | "NOTE";

export interface Finding {
  severity: "blocker" | "warning";
  code: FindingCode;
  subject: string;
  message: string;
}

export interface MetricTotals {
  limit: number;
  /** As reported by the console, through `coversThrough`. */
  reportedToDate: number | null;
  /** What the listed instances account for through `coversThrough`. */
  historyToCoverage: number;
  /** Provisioned hours × size from `coversThrough` to month end, existing + proposed. */
  remainingAfterCoverage: number;
  /** Whole-month total from allocation history alone, existing + proposed. */
  historyWholeMonth: number;
  /** The larger of (reported + remaining) and (history for the whole month). */
  projected: number;
  /** limit − projected. Negative when over. */
  headroom: number;
}

export interface AllocationRow {
  name: string;
  kind: "existing" | "proposed";
  shape: string;
  ocpus: number;
  memoryGb: number;
  /** Provisioned hours inside this month. */
  hoursInMonth: number;
  /** Provisioned hours from the evaluation time to month end. */
  hoursToMonthEnd: number;
  ocpuHoursInMonth: number;
  gbHoursInMonth: number;
}

export interface PreflightResult {
  ok: boolean;
  decision: "PROCEED" | "ABORT";
  evaluatedAt: string;
  month: { name: string; start: string; end: string; days: number; hours: number };
  limits: FreeLimits;
  compute: {
    ocpuHours: MetricTotals;
    memoryGbHours: MetricTotals;
    nextMonth: { name: string; hours: number; ocpuHours: number; memoryGbHours: number };
    peakConcurrent: { ocpus: number; memoryGb: number };
    microInstances: number;
  };
  allocations: AllocationRow[];
  storage: { peakBlockGb: number; volumeBackups: number | null; objectStorageGb: number | null; egressGb: number | null };
  findings: Finding[];
}

// ───────────────────────── calendar helpers ─────────────────────────

export interface MonthWindow { name: string; startMs: number; endMs: number; days: number; hours: number }

/** UTC bounds of a "YYYY-MM" month. Returns null when the text is not a real month. */
export function monthWindow(month: string): MonthWindow | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month ?? "");
  if (!m) return null;
  const year = Number(m[1]), index = Number(m[2]) - 1;
  if (index < 0 || index > 11) return null;
  const startMs = Date.UTC(year, index, 1);
  const endMs = Date.UTC(year, index + 1, 1);
  const hours = (endMs - startMs) / HOUR_MS;
  return { name: month, startMs, endMs, days: hours / 24, hours };
}

export function nextMonth(w: MonthWindow): MonthWindow {
  const d = new Date(w.endMs);
  return monthWindow(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`)!;
}

/** Length of the overlap of [aStart, aEnd) and [bStart, bEnd) in milliseconds (never negative). */
export function overlapMs(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

function parseTime(text: Maybe<string>): number | null {
  if (typeof text !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(text)) return null;
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : null;
}

const known = (n: Maybe<number>): n is number => typeof n === "number" && Number.isFinite(n);
const hoursOf = (ms: number) => ms / HOUR_MS;

interface Interval { name: string; kind: "existing" | "proposed"; shape: string; ocpus: number; memoryGb: number; startMs: number; endMs: number }

/** Largest simultaneous total of `value` over the intervals, looking only at time ≥ fromMs. */
export function peakConcurrent(items: { startMs: number; endMs: number; value: number }[], fromMs: number): number {
  const events: [number, number][] = [];
  for (const it of items) {
    const s = Math.max(it.startMs, fromMs);
    if (it.endMs <= s) continue;
    events.push([s, it.value], [it.endMs, -it.value]);
  }
  // at the same instant, releases come before new allocations: back-to-back handovers do not count as overlap
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let current = 0, peak = 0;
  for (const [, delta] of events) {
    current += delta;
    if (current > peak) peak = current;
  }
  return peak;
}

// ───────────────────────── the check ─────────────────────────

export function evaluatePreflight(input: PreflightInput, options: PreflightOptions): PreflightResult {
  const findings: Finding[] = [];
  const block = (code: FindingCode, subject: string, message: string) => findings.push({ severity: "blocker", code, subject, message });
  const warn = (code: FindingCode, subject: string, message: string) => findings.push({ severity: "warning", code, subject, message });

  const nowMs = options.now.getTime();
  const maxUsageAgeMs = (options.maxUsageAgeHours ?? 24) * HOUR_MS;
  const maxLimitsAgeMs = (options.maxLimitsAgeDays ?? 31) * 24 * HOUR_MS;
  const tolOcpuMs = (options.reconcileToleranceOcpuHours ?? 2) * HOUR_MS;
  const tolGbMs = (options.reconcileToleranceGbHours ?? 12) * HOUR_MS;

  // ── month ──
  let month = monthWindow(input?.month);
  if (!month) {
    block("INVALID_INPUT", "month", `"${String(input?.month)}" is not a month in YYYY-MM form.`);
    const d = options.now;
    month = monthWindow(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`)!;
  } else if (nowMs < month.startMs || nowMs >= month.endMs) {
    block("INVALID_INPUT", "month", `The evaluation time ${options.now.toISOString()} is not inside ${month.name} (UTC). Use this month's figures.`);
  }
  const following = nextMonth(month);

  // ── limits ──
  const limits: FreeLimits = { ...WORKING_CEILING };
  const t = input?.tenancy ?? ({} as PreflightInput["tenancy"]);
  for (const key of ["a1OcpuHours", "a1MemoryGbHours", "blockStorageGb"] as const) {
    const read = t.limits?.[key];
    if (!known(read) || read < 0) {
      block("UNKNOWN", `tenancy.limits.${key}`, "Not confirmed. Read it from Oracle's Always Free page and the tenancy's Limits, Quotas and Usage screen.");
    } else if (read < WORKING_CEILING[key]) {
      limits[key] = read;
      warn("LIMITS_DIFFER", `tenancy.limits.${key}`, `The tenancy shows ${read}, below the working ceiling of ${WORKING_CEILING[key]}. The lower figure is enforced.`);
    } else if (read > WORKING_CEILING[key]) {
      warn("LIMITS_DIFFER", `tenancy.limits.${key}`, `The tenancy shows ${read}, above the working ceiling of ${WORKING_CEILING[key]}. The working ceiling is still enforced.`);
    }
  }
  const limitsReadMs = parseTime(t.limitsReadAt);
  if (limitsReadMs === null) block("UNKNOWN", "tenancy.limitsReadAt", "No date for when the limits were last checked against Oracle's page.");
  else if (limitsReadMs > nowMs + 5 * 60_000) block("INVALID_INPUT", "tenancy.limitsReadAt", "The limits reading is dated in the future.");
  else if (nowMs - limitsReadMs > maxLimitsAgeMs) block("STALE", "tenancy.limitsReadAt", `The limits were last checked ${(hoursOf(nowMs - limitsReadMs) / 24).toFixed(1)} days ago (maximum ${options.maxLimitsAgeDays ?? 31}). Read the page again.`);

  const home = typeof t.homeRegion === "string" && t.homeRegion.trim() ? t.homeRegion.trim() : null;
  if (!home) block("UNKNOWN", "tenancy.homeRegion", "Home region not given. Always Free resources exist only in the home region.");
  const account = t.accountType ?? null;
  if (account !== "always-free" && account !== "pay-as-you-go" && account !== "free-trial") {
    block("UNKNOWN", "tenancy.accountType", "Account type not given (always-free, pay-as-you-go or free-trial).");
  } else if (account === "pay-as-you-go") {
    warn("ACCOUNT", "tenancy.accountType", "Pay-as-you-go: anything above the free allowances is charged automatically. Nothing stops it.");
  } else if (account === "free-trial") {
    warn("ACCOUNT", "tenancy.accountType", "Free trial: credits can hide usage above the free allowances until the trial ends. This check ignores credits.");
  }

  // ── usage reading ──
  const u = input?.usageToDate ?? ({} as PreflightInput["usageToDate"]);
  const readMs = parseTime(u.readAt);
  if (readMs === null) block("UNKNOWN", "usageToDate.readAt", "No time for when the usage figures were read.");
  else if (readMs > nowMs + 5 * 60_000) block("INVALID_INPUT", "usageToDate.readAt", "The usage reading is dated in the future.");
  else if (nowMs - readMs > maxUsageAgeMs) block("STALE", "usageToDate.readAt", `Usage figures are ${hoursOf(nowMs - readMs).toFixed(1)} hours old (maximum ${options.maxUsageAgeHours ?? 24}). Read them again.`);
  let coverMs = parseTime(u.coversThrough);
  if (coverMs === null) {
    block("UNKNOWN", "usageToDate.coversThrough", "The last moment covered by the usage report is not given, so late-arriving usage cannot be accounted for.");
  } else if (readMs !== null && coverMs > readMs) {
    block("INVALID_INPUT", "usageToDate.coversThrough", "The usage report cannot cover time after it was read.");
  }
  // without a usable coverage time, assume the report covers nothing: every provisioned hour is then counted from allocation history
  coverMs = Math.min(Math.max(coverMs ?? month.startMs, month.startMs), month.endMs);
  if (!known(u.a1OcpuHours) || u.a1OcpuHours < 0) block("UNKNOWN", "usageToDate.a1OcpuHours", "A1 OCPU-hours used this month are not given.");
  if (!known(u.a1MemoryGbHours) || u.a1MemoryGbHours < 0) block("UNKNOWN", "usageToDate.a1MemoryGbHours", "A1 memory GB-hours used this month are not given.");
  if (!known(u.costToDate)) block("UNKNOWN", "usageToDate.costToDate", "Month-to-date cost is not given.");
  else if (u.costToDate > 0) block("BILLABLE", "usageToDate.costToDate", `The tenancy already shows a cost of ${u.costToDate} this month. Find and remove the billable resource first.`);

  // ── compute allocations ──
  const intervals: Interval[] = [];
  let microCount = 0;
  const lists: ["existing" | "proposed", Maybe<Allocation[]>][] = [["existing", input?.instances], ["proposed", input?.proposed]];
  for (const [kind, list] of lists) {
    if (!Array.isArray(list)) {
      block("UNKNOWN", kind === "existing" ? "instances" : "proposed", "The list is missing. Give an empty list when there are none.");
      continue;
    }
    list.forEach((a, i) => {
      const subject = `${kind === "existing" ? "instances" : "proposed"}[${i}] ${a?.name ?? "(unnamed)"}`;
      const startMs = parseTime(a?.startAt);
      const hasEnd = a?.endAt !== undefined && a?.endAt !== null;
      const endParsed = hasEnd ? parseTime(a.endAt) : null;
      if (startMs === null) return block("UNKNOWN", subject, "Start time missing or not an ISO time with a zone.");
      if (hasEnd && endParsed === null) return block("UNKNOWN", subject, "End time is not an ISO time with a zone.");
      if (endParsed !== null && endParsed < startMs) return block("INVALID_INPUT", subject, "It ends before it starts.");
      const endMs = endParsed ?? Number.POSITIVE_INFINITY;
      const activeFromNow = endMs > nowMs;
      const inScope = endMs > month!.startMs; // gone before this month began: irrelevant
      if (!inScope) return;
      if (kind === "proposed" && startMs < nowMs) warn("NOTE", subject, "The proposed start is already in the past; hours are counted from the stated time.");
      if (typeof a.shape !== "string" || !a.shape) return block("UNKNOWN", subject, "Shape not given.");
      if (activeFromNow) {
        if (typeof a.region !== "string" || !a.region) block("UNKNOWN", subject, "Region not given.");
        else if (home && a.region !== home) block("NOT_ELIGIBLE", subject, `It is in ${a.region}; Always Free compute exists only in the home region ${home}.`);
        if (a.alwaysFreeEligible === false) block("NOT_ELIGIBLE", subject, "Marked as not Always-Free-eligible.");
        else if (a.alwaysFreeEligible !== true) block("UNKNOWN", subject, "Always Free eligibility not confirmed in the console.");
      }
      if (a.shape === MICRO_SHAPE) {
        if (activeFromNow) microCount++;
        return;
      }
      if (a.shape !== A1_SHAPE) {
        if (activeFromNow || startMs < month!.endMs) block("BILLABLE", subject, `Shape ${a.shape} is not an Always Free shape.`);
        return;
      }
      if (!known(a.ocpus) || a.ocpus <= 0) return block("UNKNOWN", subject, "OCPU count not given.");
      if (!known(a.memoryGb) || a.memoryGb <= 0) return block("UNKNOWN", subject, "Memory (GB) not given.");
      intervals.push({ name: a.name ?? "(unnamed)", kind, shape: a.shape, ocpus: a.ocpus, memoryGb: a.memoryGb, startMs, endMs });
    });
  }
  if (microCount > limits.microInstances) block("OVER_ALLOWANCE", "micro instances", `${microCount} ${MICRO_SHAPE} instances; the allowance is ${limits.microInstances}.`);

  const within = (iv: Interval, from: number, to: number) => overlapMs(iv.startMs, iv.endMs, from, to);
  const sum = (pick: (iv: Interval) => number, from: number, to: number, only?: "existing") =>
    intervals.reduce((acc, iv) => (only && iv.kind !== only ? acc : acc + pick(iv) * within(iv, from, to)), 0);

  const totals = (label: string, pick: (iv: Interval) => number, reported: Maybe<number>, limit: number, tolMs: number): MetricTotals => {
    const reportedMs = known(reported) && reported >= 0 ? Math.ceil(reported * HOUR_MS) : null;
    const historyToCoverage = sum(pick, month!.startMs, coverMs!, "existing");
    const remainingAfterCoverage = sum(pick, coverMs!, month!.endMs);
    const historyWholeMonth = sum(pick, month!.startMs, month!.endMs);
    const projected = Math.max(historyWholeMonth, (reportedMs ?? 0) + remainingAfterCoverage);
    if (reportedMs !== null) {
      const gap = reportedMs - historyToCoverage;
      if (gap > tolMs) {
        block("UNEXPLAINED_USAGE", label, `The console reports ${hoursOf(reportedMs).toFixed(1)} but the listed instances explain only ${hoursOf(historyToCoverage).toFixed(1)} through the covered time. Some allocation is missing from the list, so its remaining hours are unknown.`);
      } else if (gap < -tolMs) {
        warn("USAGE_BEHIND_HISTORY", label, `The console reports ${hoursOf(reportedMs).toFixed(1)} but allocation history implies ${hoursOf(historyToCoverage).toFixed(1)} through the covered time. Usage data is late or incomplete; the projection uses allocation history.`);
      }
    }
    if (projected > limit * HOUR_MS) {
      block("OVER_ALLOWANCE", label, `Projected ${hoursOf(projected).toFixed(2)} for ${month!.name}; the allowance is ${limit}. Over by ${hoursOf(projected - limit * HOUR_MS).toFixed(2)}.`);
    }
    return {
      limit, reportedToDate: reportedMs === null ? null : hoursOf(reportedMs), historyToCoverage: hoursOf(historyToCoverage),
      remainingAfterCoverage: hoursOf(remainingAfterCoverage), historyWholeMonth: hoursOf(historyWholeMonth),
      projected: hoursOf(projected), headroom: limit - hoursOf(projected),
    };
  };
  const ocpuHours = totals("A1 OCPU-hours", (iv) => iv.ocpus, u.a1OcpuHours, limits.a1OcpuHours, tolOcpuMs);
  const memoryGbHours = totals("A1 memory GB-hours", (iv) => iv.memoryGb, u.a1MemoryGbHours, limits.a1MemoryGbHours, tolGbMs);

  // What keeps running costs a full month next month: a change that only fits because it starts late is not safe.
  const nextOcpu = sum((iv) => iv.ocpus, following.startMs, following.endMs);
  const nextGb = sum((iv) => iv.memoryGb, following.startMs, following.endMs);
  if (nextOcpu > limits.a1OcpuHours * HOUR_MS) block("OVER_ALLOWANCE_NEXT_MONTH", "A1 OCPU-hours", `Left as described, ${following.name} would use ${hoursOf(nextOcpu).toFixed(2)} of ${limits.a1OcpuHours}.`);
  if (nextGb > limits.a1MemoryGbHours * HOUR_MS) block("OVER_ALLOWANCE_NEXT_MONTH", "A1 memory GB-hours", `Left as described, ${following.name} would use ${hoursOf(nextGb).toFixed(2)} of ${limits.a1MemoryGbHours}.`);

  const peakOcpus = peakConcurrent(intervals.map((iv) => ({ startMs: iv.startMs, endMs: iv.endMs, value: iv.ocpus })), nowMs);
  const peakMemory = peakConcurrent(intervals.map((iv) => ({ startMs: iv.startMs, endMs: iv.endMs, value: iv.memoryGb })), nowMs);
  if (peakOcpus > limits.a1ConcurrentOcpus || peakMemory > limits.a1ConcurrentMemoryGb) {
    const text = `Peak simultaneous A1 allocation would be ${peakOcpus} OCPU / ${peakMemory} GB; an Always-Free-only tenancy holds ${limits.a1ConcurrentOcpus} OCPU / ${limits.a1ConcurrentMemoryGb} GB at once.`;
    if (account === "always-free") block("OVER_CONCURRENT_CAPACITY", "A1 simultaneous capacity", `${text} An overlapping replacement cannot be created; terminate the old instance first.`);
    else warn("NOTE", "A1 simultaneous capacity", `${text} Only the monthly hour allowances keep this free.`);
  }

  // ── volumes ──
  const volumeIntervals: { startMs: number; endMs: number; value: number }[] = [];
  let bootVolumesNow = 0;
  if (!Array.isArray(input?.volumes)) block("UNKNOWN", "volumes", "The list is missing. Every instance has at least a boot volume.");
  else input.volumes.forEach((v, i) => {
    const subject = `volumes[${i}] ${v?.name ?? "(unnamed)"}`;
    const hasCreate = v?.createAt !== undefined && v?.createAt !== null, hasDelete = v?.deleteAt !== undefined && v?.deleteAt !== null;
    const createMs = hasCreate ? parseTime(v.createAt) : Number.NEGATIVE_INFINITY;
    const deleteMs = hasDelete ? parseTime(v.deleteAt) : Number.POSITIVE_INFINITY;
    if (createMs === null || deleteMs === null) return block("UNKNOWN", subject, "Create or delete time is not an ISO time with a zone.");
    if (deleteMs <= nowMs) return; // already gone
    if (v.kind !== "boot" && v.kind !== "block") block("UNKNOWN", subject, "Kind (boot or block) not given.");
    if (typeof v.region !== "string" || !v.region) block("UNKNOWN", subject, "Region not given.");
    else if (home && v.region !== home) block("NOT_ELIGIBLE", subject, `It is in ${v.region}; volumes outside the home region ${home} are charged.`);
    if (v.alwaysFreeEligible === false) block("NOT_ELIGIBLE", subject, "Marked as not Always-Free-eligible.");
    else if (v.alwaysFreeEligible !== true) block("UNKNOWN", subject, "Always Free eligibility not confirmed.");
    if (!known(v.vpusPerGb)) block("UNKNOWN", subject, "Performance tier (VPUs per GB) not given.");
    else if (v.vpusPerGb > limits.maxFreeVpusPerGb) block("BILLABLE", subject, `Performance tier ${v.vpusPerGb} VPUs/GB is above Balanced (${limits.maxFreeVpusPerGb}); treat it as a paid tier.`);
    if (!known(v.sizeGb) || v.sizeGb <= 0) return block("UNKNOWN", subject, "Size not given.");
    if (v.kind === "boot" && v.sizeGb < limits.minBootVolumeGb) block("INVALID_INPUT", subject, `A boot volume cannot be smaller than ${limits.minBootVolumeGb} GB; check the figure.`);
    if (v.kind === "boot" && createMs <= nowMs) bootVolumesNow++;
    volumeIntervals.push({ startMs: createMs, endMs: deleteMs, value: v.sizeGb });
  });
  const peakBlockGb = peakConcurrent(volumeIntervals, nowMs);
  if (peakBlockGb > limits.blockStorageGb) block("OVER_ALLOWANCE", "block storage", `Peak boot + block volume storage would be ${peakBlockGb} GB; the allowance is ${limits.blockStorageGb} GB.`);
  const runningNow = intervals.filter((iv) => iv.startMs <= nowMs && iv.endMs > nowMs).length + microCount;
  if (Array.isArray(input?.volumes) && bootVolumesNow < runningNow) {
    warn("NOTE", "volumes", `${runningNow} instance(s) exist now but only ${bootVolumesNow} boot volume(s) are listed. Every instance has one.`);
  }

  // ── backups, object storage, egress ──
  const vb = input?.volumeBackups;
  let backups: number | null = null;
  if (!vb || !known(vb.existing) || !known(vb.proposed)) block("UNKNOWN", "volumeBackups", "Existing and proposed volume backup counts are not both given (use 0 for none).");
  else {
    backups = vb.existing + vb.proposed;
    if (backups > limits.volumeBackups) block("OVER_ALLOWANCE", "volume backups", `${backups} volume backups; the allowance is ${limits.volumeBackups}.`);
  }
  const os = input?.objectStorage;
  let objectGb: number | null = null;
  if (!os || !known(os.standardGb) || !known(os.infrequentAccessGb) || !known(os.archiveGb) || !known(os.apiRequestsPerMonth)) {
    block("UNKNOWN", "objectStorage", "Object storage use is not fully given (use 0 for none).");
  } else {
    objectGb = os.standardGb + os.infrequentAccessGb + os.archiveGb;
    if (objectGb > limits.objectStorageGb) block("OVER_ALLOWANCE", "object storage", `${objectGb} GB of object storage; the allowance is ${limits.objectStorageGb} GB.`);
    if (account !== "always-free") {
      for (const [tier, gb] of [["Standard", os.standardGb], ["Infrequent Access", os.infrequentAccessGb], ["Archive", os.archiveGb]] as const) {
        if (gb > limits.objectStoragePerTierGb) block("OVER_ALLOWANCE", "object storage", `${gb} GB in the ${tier} tier; a paid or trial tenancy gets ${limits.objectStoragePerTierGb} GB per tier.`);
      }
    }
    if (os.apiRequestsPerMonth > limits.objectStorageApiRequests) block("OVER_ALLOWANCE", "object storage", `${os.apiRequestsPerMonth} API requests a month; the allowance is ${limits.objectStorageApiRequests}.`);
  }
  const eg = input?.egress;
  let egressGb: number | null = null;
  if (!eg || !known(eg.usedGbToDate) || !known(eg.expectedRemainingGb)) block("UNKNOWN", "egress", "Outbound data used so far and expected for the rest of the month are not both given.");
  else {
    egressGb = eg.usedGbToDate + eg.expectedRemainingGb;
    if (egressGb > limits.egressGb) block("OVER_ALLOWANCE", "egress", `${egressGb} GB of outbound data expected; the allowance is ${limits.egressGb} GB.`);
  }

  // ── everything else ──
  if (!Array.isArray(input?.otherResources)) block("UNKNOWN", "otherResources", "The list is missing. Give an empty list when the tenancy holds nothing else.");
  else input.otherResources.forEach((r, i) => {
    const subject = `otherResources[${i}] ${r?.name ?? "(unnamed)"}`;
    if (r?.billable === true) block("BILLABLE", subject, "Marked as billable.");
    else if (r?.billable !== false) block("UNKNOWN", subject, "Not known whether it is billable.");
    if (r?.alwaysFreeEligible === false) block("NOT_ELIGIBLE", subject, "Marked as not Always-Free-eligible.");
    else if (r?.alwaysFreeEligible !== true) block("UNKNOWN", subject, "Always Free eligibility not confirmed.");
  });

  // ── budget alert: information only ──
  if (!input?.budgetAlert?.configured) warn("BUDGET_ALERT", "budgetAlert", "No budget alert is configured. Set one, but do not rely on it: it is evaluated once a day and stops nothing.");
  else if (input.budgetAlert.triggered) warn("BUDGET_ALERT", "budgetAlert", "A budget alert has fired. It is a soft warning; check the cost figure and the resource list.");

  const allocations: AllocationRow[] = intervals.map((iv) => {
    const inMonth = within(iv, month!.startMs, month!.endMs);
    return {
      name: iv.name, kind: iv.kind, shape: iv.shape, ocpus: iv.ocpus, memoryGb: iv.memoryGb,
      hoursInMonth: hoursOf(inMonth), hoursToMonthEnd: hoursOf(within(iv, Math.max(nowMs, month!.startMs), month!.endMs)),
      ocpuHoursInMonth: hoursOf(inMonth * iv.ocpus), gbHoursInMonth: hoursOf(inMonth * iv.memoryGb),
    };
  });

  const ok = !findings.some((f) => f.severity === "blocker");
  return {
    ok, decision: ok ? "PROCEED" : "ABORT", evaluatedAt: options.now.toISOString(),
    month: { name: month.name, start: new Date(month.startMs).toISOString(), end: new Date(month.endMs).toISOString(), days: month.days, hours: month.hours },
    limits,
    compute: {
      ocpuHours, memoryGbHours,
      nextMonth: { name: following.name, hours: following.hours, ocpuHours: hoursOf(nextOcpu), memoryGbHours: hoursOf(nextGb) },
      peakConcurrent: { ocpus: peakOcpus, memoryGb: peakMemory }, microInstances: microCount,
    },
    allocations,
    storage: { peakBlockGb, volumeBackups: backups, objectStorageGb: objectGb, egressGb },
    findings,
  };
}

/** Process exit code for a result: 0 only when nothing blocks. */
export function exitCodeFor(result: PreflightResult): 0 | 2 {
  return result.ok ? 0 : 2;
}

const num = (n: number | null, digits = 2) => (n === null ? "unknown" : Number.isInteger(n) ? String(n) : n.toFixed(digits));

/** Plain-text report for a terminal or an evidence file. */
export function formatReport(r: PreflightResult): string {
  const lines: string[] = [];
  lines.push(`Oracle Always Free preflight — ${r.month.name} (${r.month.days} days, ${r.month.hours} hours, UTC)`);
  lines.push(`Evaluated at ${r.evaluatedAt}`);
  lines.push("");
  lines.push("Allocations (Ampere A1)");
  if (r.allocations.length === 0) lines.push("  none");
  for (const a of r.allocations) {
    lines.push(`  ${a.kind.padEnd(8)} ${a.name}: ${a.ocpus} OCPU / ${a.memoryGb} GB · ${num(a.hoursInMonth)} h this month, ${num(a.hoursToMonthEnd)} h still to run · ${num(a.ocpuHoursInMonth)} OCPU-h, ${num(a.gbHoursInMonth)} GB-h`);
  }
  lines.push("");
  const metric = (label: string, m: MetricTotals) => {
    lines.push(`${label}: projected ${num(m.projected)} of ${m.limit} (headroom ${num(m.headroom)})`);
    lines.push(`  reported to date ${num(m.reportedToDate)} · listed instances explain ${num(m.historyToCoverage)} · still to accrue ${num(m.remainingAfterCoverage)} · whole month by allocation history ${num(m.historyWholeMonth)}`);
  };
  metric("A1 OCPU-hours", r.compute.ocpuHours);
  metric("A1 memory GB-hours", r.compute.memoryGbHours);
  lines.push(`Next month (${r.compute.nextMonth.name}, ${r.compute.nextMonth.hours} h) if nothing changes: ${num(r.compute.nextMonth.ocpuHours)} OCPU-h, ${num(r.compute.nextMonth.memoryGbHours)} GB-h`);
  lines.push(`Peak simultaneous A1 allocation from now: ${r.compute.peakConcurrent.ocpus} OCPU / ${r.compute.peakConcurrent.memoryGb} GB`);
  lines.push(`Boot + block storage peak: ${num(r.storage.peakBlockGb)} of ${r.limits.blockStorageGb} GB · volume backups ${num(r.storage.volumeBackups)} of ${r.limits.volumeBackups} · object storage ${num(r.storage.objectStorageGb)} of ${r.limits.objectStorageGb} GB · outbound data ${num(r.storage.egressGb)} of ${r.limits.egressGb} GB`);
  lines.push("");
  const blockers = r.findings.filter((f) => f.severity === "blocker"), warnings = r.findings.filter((f) => f.severity === "warning");
  lines.push(`Blockers: ${blockers.length}`);
  for (const f of blockers) lines.push(`  [${f.code}] ${f.subject}: ${f.message}`);
  lines.push(`Warnings: ${warnings.length}`);
  for (const f of warnings) lines.push(`  [${f.code}] ${f.subject}: ${f.message}`);
  lines.push("");
  lines.push(r.ok
    ? "DECISION: PROCEED — inside every allowance on the figures given. This is arithmetic on what was typed in, not a guarantee from Oracle."
    : "DECISION: ABORT — do not create, resize or replace anything until every blocker above is cleared.");
  return lines.join("\n");
}

// ───────────────────────── steady-state allowance (design-time arithmetic) ─────────────────────────
//
// A smaller question than the preflight's: "if these instances are provisioned on this daily schedule for a
// whole month of N days, how much of the working ceiling do they use, and what is left?" No dates, no tenancy
// readings, no clock. It is the arithmetic behind the ledger in docs/evidence/v3/free-tier.md, and for an
// instance that exists all month it gives the same totals as evaluatePreflight (tests/unit/free-tier-allowance.test.ts).
//
// It checks the three allowances the project's brief fixes: 1,500 OCPU-hours, 9,000 GB-hours and 200 GB of boot +
// block storage. It does NOT check what the preflight also checks (eligibility, home region, billable
// resources, stale readings, the 2 OCPU / 12 GB simultaneous capacity of an Always-Free-only tenancy): a pass
// here is necessary before provisioning, not sufficient. Use evaluatePreflight with real tenancy figures for that.

export interface AlwaysOnInstance {
  name: string;
  ocpus: number;
  memoryGb: number;
  /** Hours per day the instance EXISTS (0 to 24). A stopped instance still exists; only termination ends the count. Fractions are allowed. */
  hoursPerDay: number;
}

export interface AllowancePlan {
  /** 28, 29, 30 or 31. */
  daysInMonth: number;
  /** What this project would run. */
  instances: AlwaysOnInstance[];
  /** Ampere A1 instances already in the tenancy. They draw on the same allowances. Leave out or give [] for none. */
  existing?: AlwaysOnInstance[];
  /** Boot + block volume GB this project would hold. */
  blockStorageGb: number;
  /** Boot + block volume GB already in the tenancy. Defaults to 0. */
  existingBlockStorageGb?: number;
}

export type AllowanceLimitName = "A1 OCPU-hours" | "A1 memory GB-hours" | "block storage";

export interface AllowanceLine {
  limit: number;
  /** From `instances` / `blockStorageGb`. */
  planned: number;
  /** From `existing` / `existingBlockStorageGb`. */
  existing: number;
  /** planned + existing. */
  used: number;
  /** limit − used. Zero exactly at the cap; negative when over. */
  headroom: number;
  /** used ≤ limit. Exactly at the cap is within. */
  within: boolean;
}

export interface AllowanceResult {
  daysInMonth: number;
  hoursInMonth: number;
  ocpuHours: AllowanceLine;
  memoryGbHours: AllowanceLine;
  blockStorageGb: AllowanceLine;
  /** Which allowances are exceeded, in the order above. Empty when none. */
  exceeded: AllowanceLimitName[];
  /** Inputs that could not be used (a month that is not 28 to 31 days, a negative size, more than 24 hours a day…). */
  problems: string[];
  verdict: "WITHIN_ALLOWANCE" | "OVER_ALLOWANCE" | "INVALID_INPUT";
  /** True only for WITHIN_ALLOWANCE. */
  ok: boolean;
  /** One line per exceeded allowance or unusable input, for a terminal or a document. */
  reasons: string[];
}

/**
 * Month totals for a fixed daily schedule. Time is counted in whole milliseconds per instance per month (the
 * same unit the preflight uses), so 0.1 hours a day for 30 days is exactly 3 hours, "exactly at the cap" passes
 * and anything above it fails.
 */
export function monthlyAllowance(plan: AllowancePlan): AllowanceResult {
  const problems: string[] = [];
  const days = plan?.daysInMonth;
  const daysOk = Number.isInteger(days) && days >= 28 && days <= 31;
  if (!daysOk) problems.push(`daysInMonth must be 28, 29, 30 or 31 (got ${String(days)}).`);
  const monthDays = daysOk ? days : 0;

  const add = (list: AlwaysOnInstance[] | undefined, label: "instances" | "existing", required: boolean) => {
    let ocpuMs = 0, gbMs = 0;
    if (list === undefined && !required) return { ocpuMs, gbMs };
    if (!Array.isArray(list)) {
      problems.push(`${label} must be a list (use [] for none).`);
      return { ocpuMs, gbMs };
    }
    list.forEach((it, i) => {
      const subject = `${label}[${i}] ${it?.name ?? "(unnamed)"}`;
      const bad: string[] = [];
      if (!known(it?.ocpus) || it.ocpus <= 0) bad.push("ocpus must be above 0");
      if (!known(it?.memoryGb) || it.memoryGb <= 0) bad.push("memoryGb must be above 0");
      if (!known(it?.hoursPerDay) || it.hoursPerDay < 0 || it.hoursPerDay > 24) bad.push("hoursPerDay must be between 0 and 24");
      if (bad.length) {
        problems.push(`${subject}: ${bad.join("; ")}.`);
        return;
      }
      // hours in the month first, rounded to a whole millisecond, then multiplied by the size
      const monthMs = Math.round(it.hoursPerDay * monthDays * HOUR_MS);
      ocpuMs += it.ocpus * monthMs;
      gbMs += it.memoryGb * monthMs;
    });
    return { ocpuMs, gbMs };
  };
  const planned = add(plan?.instances, "instances", true);
  const existing = add(plan?.existing, "existing", false);

  const storage = (value: number | undefined, label: string, required: boolean): number => {
    if (value === undefined && !required) return 0;
    if (!known(value) || value < 0) {
      problems.push(`${label} must be 0 or more (got ${String(value)}).`);
      return 0;
    }
    return value;
  };
  const plannedGb = storage(plan?.blockStorageGb, "blockStorageGb", true);
  const existingGb = storage(plan?.existingBlockStorageGb, "existingBlockStorageGb", false);

  const hourLine = (limit: number, plannedMs: number, existingMs: number): AllowanceLine => {
    const usedMs = plannedMs + existingMs, limitMs = limit * HOUR_MS;
    return { limit, planned: hoursOf(plannedMs), existing: hoursOf(existingMs), used: hoursOf(usedMs), headroom: hoursOf(limitMs - usedMs), within: usedMs <= limitMs };
  };
  const ocpuHours = hourLine(WORKING_CEILING.a1OcpuHours, planned.ocpuMs, existing.ocpuMs);
  const memoryGbHours = hourLine(WORKING_CEILING.a1MemoryGbHours, planned.gbMs, existing.gbMs);
  const usedGb = plannedGb + existingGb;
  const blockStorageGb: AllowanceLine = {
    limit: WORKING_CEILING.blockStorageGb, planned: plannedGb, existing: existingGb, used: usedGb,
    headroom: WORKING_CEILING.blockStorageGb - usedGb, within: usedGb <= WORKING_CEILING.blockStorageGb,
  };

  const lines: [AllowanceLimitName, AllowanceLine, string][] = [
    ["A1 OCPU-hours", ocpuHours, "OCPU-hours"], ["A1 memory GB-hours", memoryGbHours, "GB-hours"], ["block storage", blockStorageGb, "GB"],
  ];
  const exceeded = lines.filter(([, line]) => !line.within).map(([name]) => name);
  const reasons = [
    ...problems,
    ...lines.filter(([, line]) => !line.within).map(([name, line, unit]) => `${name}: ${num(line.used, 3)} ${unit} against an allowance of ${line.limit}; over by ${num(-line.headroom, 3)}.`),
  ];
  const verdict = problems.length ? "INVALID_INPUT" : exceeded.length ? "OVER_ALLOWANCE" : "WITHIN_ALLOWANCE";
  return {
    daysInMonth: monthDays, hoursInMonth: monthDays * 24, ocpuHours, memoryGbHours, blockStorageGb,
    exceeded, problems, verdict, ok: verdict === "WITHIN_ALLOWANCE", reasons,
  };
}
