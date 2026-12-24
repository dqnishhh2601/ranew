// Pure helpers for scripts/loadtest.ts: latency statistics, per-route aggregation, reconciliation of what was
// submitted against what was saved, the visitor schedule, and the small amount of parsing needed to call the
// app the way a browser does. No I/O and no clock in this file, so every function is unit-tested.

// ───────────────────────── statistics ─────────────────────────

/**
 * Nearest-rank percentile: the smallest sample such that at least p% of samples are ≤ it.
 * p50 of [1,2,3,4] is 2; p95 of 1..100 is 95. Returns null for an empty list.
 */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  if (!(p >= 0 && p <= 100)) throw new Error(`percentile ${p} is outside 0–100`);
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1];
}

export interface LatencySummary { count: number; min: number; p50: number; p95: number; p99: number; max: number; mean: number }

export function summarise(values: readonly number[]): LatencySummary | null {
  if (values.length === 0) return null;
  const round = (n: number) => Math.round(n * 10) / 10;
  return {
    count: values.length,
    min: round(Math.min(...values)),
    p50: round(percentile(values, 50)!),
    p95: round(percentile(values, 95)!),
    p99: round(percentile(values, 99)!),
    max: round(Math.max(...values)),
    mean: round(values.reduce((a, b) => a + b, 0) / values.length),
  };
}

/**
 * ok        — the request did what it was meant to.
 * expected  — a designed refusal under load (rate limit, saturated worker, losing side of a concurrent review).
 * error     — anything else: wrong status, timeout, connection failure, lost session.
 */
export type Outcome = "ok" | "expected" | "error";

export interface Sample {
  route: string;
  /** Milliseconds from sending the request to reading the whole response. */
  ms: number;
  /** HTTP status, or 0 when no response arrived. */
  status: number;
  outcome: Outcome;
  /** Short machine-readable reason for anything that is not plainly ok, e.g. "busy", "rate_limited", "timeout". */
  note?: string;
  /** Seconds since the start of the run. */
  at: number;
}

export interface RouteStats {
  route: string;
  count: number;
  ok: number;
  expected: number;
  errors: number;
  errorRate: number;
  statuses: Record<string, number>;
  notes: Record<string, number>;
  /** Latency of every completed request (ok and expected); failures without a response are left out. */
  latency: LatencySummary | null;
}

export function aggregateByRoute(samples: readonly Sample[]): RouteStats[] {
  const groups = new Map<string, Sample[]>();
  for (const s of samples) {
    const list = groups.get(s.route);
    if (list) list.push(s);
    else groups.set(s.route, [s]);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([route, list]) => {
    const statuses: Record<string, number> = {}, notes: Record<string, number> = {};
    let ok = 0, expected = 0, errors = 0;
    for (const s of list) {
      statuses[String(s.status)] = (statuses[String(s.status)] ?? 0) + 1;
      if (s.note) notes[s.note] = (notes[s.note] ?? 0) + 1;
      if (s.outcome === "ok") ok++;
      else if (s.outcome === "expected") expected++;
      else errors++;
    }
    return {
      route, count: list.length, ok, expected, errors, errorRate: list.length ? errors / list.length : 0, statuses, notes,
      latency: summarise(list.filter((s) => s.status !== 0).map((s) => s.ms)),
    };
  });
}

/** A route misses its target when its p95 is above the limit. Routes with no completed request are "no data". */
export function checkTargets(stats: readonly RouteStats[], targets: readonly { match: RegExp; p95Ms: number; label: string }[]): { route: string; label: string; p95: number | null; limit: number; verdict: "met" | "missed" | "no data" }[] {
  const out: { route: string; label: string; p95: number | null; limit: number; verdict: "met" | "missed" | "no data" }[] = [];
  for (const s of stats) {
    const t = targets.find((x) => x.match.test(s.route));
    if (!t) continue;
    const p95 = s.latency?.p95 ?? null;
    out.push({ route: s.route, label: t.label, p95, limit: t.p95Ms, verdict: p95 === null ? "no data" : p95 <= t.p95Ms ? "met" : "missed" });
  }
  return out;
}

/**
 * Burst queue wait cannot be read from the app (the identify response does not carry it), so it is estimated
 * from the client side: how much longer each burst request took than a typical warm request sent on its own.
 */
export function estimateQueueWait(burstMs: readonly number[], serialWarmMs: readonly number[]): { baselineMs: number | null; wait: LatencySummary | null } {
  const baseline = percentile(serialWarmMs, 50);
  if (baseline === null || burstMs.length === 0) return { baselineMs: baseline, wait: null };
  return { baselineMs: baseline, wait: summarise(burstMs.map((ms) => Math.max(0, ms - baseline))) };
}

// ───────────────────────── reconciliation ─────────────────────────

export interface Submission {
  /** The unique client request id sent with the save. */
  requestId: string;
  /** True when the server answered with success. */
  acknowledged: boolean;
  /** Row ids the server returned for this request. */
  ids: string[];
}

export interface Reconciliation {
  submitted: number;
  acknowledged: number;
  /** Acknowledged and every returned id was found afterwards. */
  confirmed: number;
  /** Acknowledged by the server but one or more ids could not be found afterwards: a lost write. */
  lost: { requestId: string; missingIds: string[] }[];
  /** Not acknowledged (error or timeout) and nothing was saved. Safe to retry. */
  notSaved: string[];
  /** Not acknowledged, yet found saved afterwards: the reply was lost, not the write. */
  savedWithoutAcknowledgement: string[];
  /** Not acknowledged, and there was no way to look (no database check): saved or not is unknown. */
  unverified: string[];
  /** Request ids submitted more than once by the tool itself (a bug in the mix, not in the app). */
  duplicateRequestIds: string[];
  /** Row ids returned for more than one request id: the server reused a row across different requests. */
  idsSharedAcrossRequests: string[];
  /** True when nothing acknowledged was lost and nothing was duplicated. Unverified requests are listed, not judged. */
  consistent: boolean;
}

/**
 * @param submissions       everything the tool sent
 * @param foundIds          row ids confirmed to exist after the run
 * @param savedRequestIds   request ids confirmed to have rows after the run (a database check by client request
 *                          id); null when that check was not possible. Replaying a request cannot stand in for
 *                          it: a replay of an unsaved request saves it.
 */
export function reconcile(submissions: readonly Submission[], foundIds: ReadonlySet<string>, savedRequestIds: ReadonlySet<string> | null = null): Reconciliation {
  const seen = new Set<string>(), duplicates = new Set<string>();
  const owner = new Map<string, string>(), shared = new Set<string>();
  const lost: Reconciliation["lost"] = [], notSaved: string[] = [], savedWithoutAcknowledgement: string[] = [], unverified: string[] = [];
  let acknowledged = 0, confirmed = 0;
  for (const s of submissions) {
    if (seen.has(s.requestId)) duplicates.add(s.requestId);
    seen.add(s.requestId);
    for (const id of s.ids) {
      const first = owner.get(id);
      if (first !== undefined && first !== s.requestId) shared.add(id);
      owner.set(id, first ?? s.requestId);
    }
    if (s.acknowledged) {
      acknowledged++;
      const missing = s.ids.filter((id) => !foundIds.has(id));
      if (s.ids.length === 0) lost.push({ requestId: s.requestId, missingIds: [] }); // success with nothing to show for it
      else if (missing.length) lost.push({ requestId: s.requestId, missingIds: missing });
      else confirmed++;
    } else if (savedRequestIds === null) unverified.push(s.requestId);
    else if (savedRequestIds.has(s.requestId)) savedWithoutAcknowledgement.push(s.requestId);
    else notSaved.push(s.requestId);
  }
  return {
    submitted: submissions.length, acknowledged, confirmed, lost, notSaved, savedWithoutAcknowledgement, unverified,
    duplicateRequestIds: [...duplicates], idsSharedAcrossRequests: [...shared],
    consistent: lost.length === 0 && duplicates.size === 0 && shared.size === 0,
  };
}

// ───────────────────────── host memory ─────────────────────────

export interface ProcessGroupSample { label: string; processes: number; rssBytes: number }
export interface HostSample {
  /** Seconds since the start of the run. */
  at: number;
  totalBytes: number | null;
  /** Memory the OS could hand out without swapping (MemAvailable on Linux, free physical memory on Windows). */
  availableBytes: number | null;
  swapUsedBytes: number | null;
  /** 0–100 across all CPUs, or null when not measured. */
  cpuBusyPercent: number | null;
  groups: ProcessGroupSample[];
  /** Linux control-group figures per service, when readable. */
  cgroups?: { unit: string; currentBytes: number | null; peakBytes: number | null; oomKills: number | null }[];
}

export interface HostSummary {
  samples: number;
  totalBytes: number | null;
  minAvailableBytes: number | null;
  maxSwapUsedBytes: number | null;
  cpuBusy: { mean: number; max: number } | null;
  groups: { label: string; maxProcesses: number; peakRssBytes: number; lastRssBytes: number }[];
  /** Largest sum of the sampled groups at one moment. Shared pages are counted once per process, so this overstates PostgreSQL. */
  peakCombinedRssBytes: number | null;
  cgroups: { unit: string; peakBytes: number | null; oomKills: number | null }[];
}

export function summariseHost(samples: readonly HostSample[]): HostSummary {
  const groups = new Map<string, { label: string; maxProcesses: number; peakRssBytes: number; lastRssBytes: number }>();
  const cgroups = new Map<string, { unit: string; peakBytes: number | null; oomKills: number | null }>();
  const maxOf = (a: number | null, b: number | null | undefined) => (b === null || b === undefined ? a : a === null ? b : Math.max(a, b));
  let minAvailable: number | null = null, maxSwap: number | null = null, total: number | null = null, peakCombined: number | null = null;
  const cpu: number[] = [];
  for (const s of samples) {
    if (s.availableBytes !== null) minAvailable = minAvailable === null ? s.availableBytes : Math.min(minAvailable, s.availableBytes);
    maxSwap = maxOf(maxSwap, s.swapUsedBytes);
    total = s.totalBytes ?? total;
    if (s.cpuBusyPercent !== null) cpu.push(s.cpuBusyPercent);
    let combined = 0;
    for (const g of s.groups) {
      combined += g.rssBytes;
      const e = groups.get(g.label) ?? { label: g.label, maxProcesses: 0, peakRssBytes: 0, lastRssBytes: 0 };
      e.maxProcesses = Math.max(e.maxProcesses, g.processes);
      e.peakRssBytes = Math.max(e.peakRssBytes, g.rssBytes);
      e.lastRssBytes = g.rssBytes;
      groups.set(g.label, e);
    }
    if (s.groups.length) peakCombined = maxOf(peakCombined, combined);
    for (const c of s.cgroups ?? []) {
      const e = cgroups.get(c.unit) ?? { unit: c.unit, peakBytes: null, oomKills: null };
      e.peakBytes = maxOf(maxOf(e.peakBytes, c.peakBytes), c.currentBytes);
      e.oomKills = maxOf(e.oomKills, c.oomKills);
      cgroups.set(c.unit, e);
    }
  }
  return {
    samples: samples.length, totalBytes: total, minAvailableBytes: minAvailable, maxSwapUsedBytes: maxSwap,
    cpuBusy: cpu.length ? { mean: Math.round((cpu.reduce((a, b) => a + b, 0) / cpu.length) * 10) / 10, max: Math.round(Math.max(...cpu) * 10) / 10 } : null,
    groups: [...groups.values()].sort((a, b) => a.label.localeCompare(b.label)),
    peakCombinedRssBytes: peakCombined,
    cgroups: [...cgroups.values()].sort((a, b) => a.unit.localeCompare(b.unit)),
  };
}

/** Which process a command line belongs to, without keeping the command line (it holds machine paths). */
export function labelProcess(name: string, commandLine: string): string | null {
  const n = name.toLowerCase().replace(/\.exe$/, "");
  const c = commandLine.replace(/\\/g, "/").toLowerCase();
  if (n === "postgres" || /(^|\/)postgres(\s|$)/.test(c) || c.startsWith("postgres:")) return "postgres";
  if (n === "caddy" || /(^|\/)caddy(\s|$)/.test(c)) return "caddy";
  if (c.startsWith("next-server") || /next\/dist\/(bin\/next|server\/lib\/start-server)/.test(c)) return "node: next server";
  if (/worker\/server\.ts/.test(c)) return "node: inference worker";
  if (/scripts\/loadtest\.ts/.test(c)) return null; // this tool
  if (n === "node" || n === "mainthread" || /(^|\/)node(\.exe)?["\s]|^node(\s|$)/.test(c)) return "node: other";
  return null;
}

/** Parse /proc/meminfo text into bytes. */
export function parseMeminfo(text: string): { totalBytes: number | null; availableBytes: number | null; swapUsedBytes: number | null } {
  const kb = (key: string) => {
    const m = new RegExp(`^${key}:\\s+(\\d+)\\s+kB`, "m").exec(text);
    return m ? Number(m[1]) * 1024 : null;
  };
  const swapTotal = kb("SwapTotal"), swapFree = kb("SwapFree");
  return { totalBytes: kb("MemTotal"), availableBytes: kb("MemAvailable"), swapUsedBytes: swapTotal !== null && swapFree !== null ? swapTotal - swapFree : null };
}

/** Busy share between two readings of the first line of /proc/stat. */
export function cpuBusyBetween(before: string, after: string): number | null {
  const read = (line: string) => {
    const parts = line.trim().split(/\s+/);
    if (parts[0] !== "cpu" || parts.length < 5) return null;
    const n = parts.slice(1).map(Number);
    const idle = n[3] + (n[4] ?? 0);
    return { idle, total: n.reduce((a, b) => a + b, 0) };
  };
  const a = read(before), b = read(after);
  if (!a || !b || b.total <= a.total) return null;
  return Math.round((1 - (b.idle - a.idle) / (b.total - a.total)) * 1000) / 10;
}

// ───────────────────────── the visitor schedule ─────────────────────────

export interface MixConfig {
  visitors: number;
  durationSeconds: number;
  /** Visitors start one after another across this many seconds. */
  rampSeconds: number;
  /** One page load per visitor this often. Pages rotate: Home, cat list, one cat profile. */
  pageEverySeconds: number;
  /** /api/revision poll interval. The app's own client polls every 3 seconds (src/components/LiveRefresh.tsx). */
  pollEverySeconds: number;
  /** One care save per visitor this often, each with a fresh client request id. */
  saveEverySeconds: number;
  /** When the upload burst fires, as a fraction of the duration. */
  burstAtFraction: number;
  /** Simultaneous identify uploads per visitor in the burst. */
  burstPerVisitor: number;
  /** How many times two moderators decide the same request at the same moment. */
  reviewRounds: number;
}

export const DEFAULT_MIX: Readonly<MixConfig> = Object.freeze({
  visitors: 10, durationSeconds: 600, rampSeconds: 10, pageEverySeconds: 8, pollEverySeconds: 3, saveEverySeconds: 45,
  burstAtFraction: 1 / 3, burstPerVisitor: 2, reviewRounds: 4,
});

export type Step =
  | { at: number; visitor: number; kind: "page"; page: "home" | "cats" | "cat"; index: number }
  | { at: number; visitor: number; kind: "poll" }
  | { at: number; visitor: number; kind: "save"; index: number }
  | { at: number; visitor: number; kind: "upload"; index: number }
  | { at: number; visitor: -1; kind: "review"; round: number };

/**
 * Every action of the timed phase, in time order. The same configuration always gives the same list, so two
 * runs differ only in how the server responded. Times are seconds from the start of the timed phase.
 */
export function buildSchedule(mix: MixConfig): Step[] {
  for (const name of Object.keys(DEFAULT_MIX) as (keyof MixConfig)[]) {
    const n = mix[name];
    if (!(typeof n === "number" && Number.isFinite(n) && n >= 0)) throw new Error(`mix.${name} must be a non-negative number`);
  }
  if (mix.visitors < 1 || mix.durationSeconds <= 0) throw new Error("the mix needs at least one visitor and a positive duration");
  const steps: Step[] = [];
  const pages = ["home", "cats", "cat"] as const;
  const every = (start: number, interval: number, fn: (at: number, n: number) => void) => {
    if (interval <= 0) return;
    for (let n = 0, at = start; at < mix.durationSeconds; n++, at = start + n * interval) fn(Math.round(at * 1000) / 1000, n);
  };
  for (let v = 0; v < mix.visitors; v++) {
    const start = mix.visitors > 1 ? (v * Math.min(mix.rampSeconds, mix.durationSeconds / 2)) / mix.visitors : 0;
    every(start, mix.pageEverySeconds, (at, n) => steps.push({ at, visitor: v, kind: "page", page: pages[(n + v) % pages.length], index: n + v }));
    every(start + mix.pollEverySeconds, mix.pollEverySeconds, (at) => steps.push({ at, visitor: v, kind: "poll" }));
    // saves are offset by half an interval so they never line up with the first page load
    every(start + mix.saveEverySeconds / 2, mix.saveEverySeconds, (at, n) => steps.push({ at, visitor: v, kind: "save", index: n }));
    const burstAt = Math.round(mix.durationSeconds * mix.burstAtFraction * 1000) / 1000;
    if (burstAt < mix.durationSeconds) for (let k = 0; k < mix.burstPerVisitor; k++) steps.push({ at: burstAt, visitor: v, kind: "upload", index: k });
  }
  for (let r = 0; r < mix.reviewRounds; r++) {
    steps.push({ at: Math.round(((r + 1) * mix.durationSeconds) / (mix.reviewRounds + 1) * 1000) / 1000, visitor: -1, kind: "review", round: r });
  }
  const order = { review: 0, upload: 1, save: 2, page: 3, poll: 4 } as const;
  return steps.sort((a, b) => a.at - b.at || a.visitor - b.visitor || order[a.kind] - order[b.kind]);
}

/** Counts per kind, used in the report so a reader can see what "the mix" was without reading code. */
export function describeSchedule(steps: readonly Step[]): Record<Step["kind"], number> {
  const out: Record<Step["kind"], number> = { page: 0, poll: 0, save: 0, upload: 0, review: 0 };
  for (const s of steps) out[s.kind]++;
  return out;
}

// ───────────────────────── talking to the app like a browser ─────────────────────────

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** Distinct cat ids linked from a page (`/cats/<uuid>`), in page order. */
export function extractCatIds(html: string): string[] {
  const ids = new Set<string>();
  for (const m of html.matchAll(new RegExp(`/cats/(${UUID})`, "g"))) ids.add(m[1]);
  return [...ids];
}

/** Distinct values of a uuid-valued property in the page's embedded data, e.g. requestId on the moderation page. */
export function extractPropIds(html: string, prop: string): string[] {
  const ids = new Set<string>();
  // the property appears as "prop":"<uuid>" in plain JSON and as \"prop\":\"<uuid>\" inside an inline script
  for (const m of html.matchAll(new RegExp(`\\\\?"${prop}\\\\?":\\\\?"(${UUID})\\\\?"`, "g"))) ids.add(m[1]);
  return [...ids];
}

/** `<script src>` URLs of the page's JavaScript chunks. */
export function extractScriptUrls(html: string): string[] {
  const urls = new Set<string>();
  for (const m of html.matchAll(/<script[^>]+src="([^"]+\.js[^"]*)"/g)) urls.add(m[1].replace(/&amp;/g, "&"));
  return [...urls];
}

/**
 * Server action ids in a client chunk. The build writes each one as
 *   createServerReference("<id>", callServer, void 0, findSourceMapURL, "<exportedName>")
 * Returns exported name → id.
 */
export function parseServerReferences(js: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of js.matchAll(/createServerReference\)?\(\s*"([0-9a-f]{20,})"\s*,[^()]*?,\s*"([A-Za-z_$][\w$]*)"\s*\)/g)) out[m[2]] = m[1];
  return out;
}

/** The same mapping read from `.next/server/server-reference-manifest.json` when the build folder is at hand. */
export function parseServerReferenceManifest(json: string): Record<string, string> {
  const out: Record<string, string> = {};
  const manifest = JSON.parse(json) as { node?: Record<string, { exportedName?: string }> };
  for (const [id, entry] of Object.entries(manifest.node ?? {})) if (entry?.exportedName) out[entry.exportedName] = id;
  return out;
}

/**
 * The hidden field React renders so a form posting to a server action works without JavaScript:
 *   <form …><input type="hidden" name="$ACTION_ID_<id>"/><input type="hidden" name="persona" value="aisha"/>…</form>
 * Returns the field name for the form that carries the given hidden value, or null.
 */
export function findFormActionField(html: string, fieldName: string, fieldValue: string): string | null {
  for (const form of html.matchAll(/<form\b[^>]*>([\s\S]*?)<\/form>/g)) {
    const inputs = [...form[1].matchAll(/<input\b[^>]*>/g)].map((m) => m[0]);
    const attr = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
    if (!inputs.some((tag) => attr(tag, "name") === fieldName && attr(tag, "value") === fieldValue)) continue;
    for (const tag of inputs) {
      const name = attr(tag, "name");
      if (name?.startsWith("$ACTION_ID_")) return name;
    }
  }
  return null;
}

export type ActionReply = { kind: "result"; value: unknown } | { kind: "threw"; detail: string } | { kind: "unreadable" };

/**
 * Read the return value of a server action from its response body. The body is React's line-based "flight"
 * format: row 0 is {"a":"$@<row>", …} and that row holds the value as JSON, e.g.
 *   0:{"a":"$@1","q":"","i":false,"b":"<build>"}
 *   1:{"ok":true,"data":{"logIds":["…"],"followUpId":null}}
 * Strings beginning with "$$" are escaped "$"; "$undefined" is undefined. An "E" row means the action threw.
 */
export function parseActionReply(body: string): ActionReply {
  const rows = new Map<string, string>();
  const errors = new Map<string, string>();
  for (const line of body.split("\n")) {
    const m = /^([0-9a-f]+):(.*)$/.exec(line);
    if (!m) continue;
    const [, id, rest] = m;
    if (rest.startsWith("E")) errors.set(id, rest.slice(1));
    else if (/^[[{"\-0-9tfn]/.test(rest)) rows.set(id, rest); // untagged rows are plain JSON; tagged rows start with a capital letter
  }
  const revive = (_key: string, value: unknown): unknown =>
    typeof value !== "string" || value[0] !== "$" ? value : value === "$undefined" ? undefined : value.startsWith("$$") ? value.slice(1) : value;
  const parse = (text: string | undefined): { ok: true; value: unknown } | { ok: false } => {
    if (text === undefined) return { ok: false };
    try {
      return { ok: true, value: JSON.parse(text, revive) };
    } catch {
      return { ok: false };
    }
  };
  const root = parse(rows.get("0"));
  if (!root.ok || typeof root.value !== "object" || root.value === null || !("a" in root.value)) return { kind: "unreadable" };
  const a = (root.value as { a: unknown }).a;
  const ref = typeof a === "string" ? /^\$@?([0-9a-f]+)$/.exec(a) : null;
  if (!ref) return { kind: "result", value: a }; // the value was small enough to be written inline
  if (errors.has(ref[1])) return { kind: "threw", detail: errors.get(ref[1])!.slice(0, 200) };
  const value = parse(rows.get(ref[1]));
  return value.ok ? { kind: "result", value: value.value } : { kind: "unreadable" };
}

/** Narrow an action's return value to the app's `{ ok: true, data } | { ok: false, code, message }` shape. */
export function asActionResult(value: unknown): { ok: true; data: unknown } | { ok: false; code: string; message: string } | null {
  if (typeof value !== "object" || value === null || typeof (value as { ok?: unknown }).ok !== "boolean") return null;
  const v = value as { ok: boolean; data?: unknown; code?: unknown; message?: unknown };
  return v.ok ? { ok: true, data: v.data } : { ok: false, code: String(v.code ?? "unknown"), message: String(v.message ?? "") };
}

/** Merge `Set-Cookie` headers into a name → value jar. A cookie set to empty or with Max-Age=0 is removed. */
export function applySetCookies(jar: Map<string, string>, setCookies: readonly string[]): void {
  for (const line of setCookies) {
    const [pair, ...attributes] = line.split(";");
    const eq = pair.indexOf("=");
    if (eq < 1) continue;
    const name = pair.slice(0, eq).trim(), value = pair.slice(eq + 1).trim();
    const expired = attributes.some((a) => /^\s*max-age=0\s*$/i.test(a) || /^\s*expires=thu, 01 jan 1970/i.test(a));
    if (value === "" || expired) jar.delete(name);
    else jar.set(name, value);
  }
}

export const cookieHeader = (jar: ReadonlyMap<string, string>): string => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");

// ───────────────────────── report ─────────────────────────

export interface LoadReport {
  tool: string;
  startedAt: string;
  finishedAt: string;
  target: string;
  /** Where the host figures were taken: on the machine that ran this tool. They describe the server only when both are the same machine. */
  sampledOn: string;
  mix: MixConfig & { serialUploads: number; personas: string[]; photo: string; photoBytes: number };
  schedule: Record<string, number>;
  setup: { step: string; ok: boolean; detail: string }[];
  routes: RouteStats[];
  targets: ReturnType<typeof checkTargets>;
  identify: {
    first: { ms: number; status: string } | null;
    serialWarm: LatencySummary | null;
    burst: LatencySummary | null;
    burstOutcomes: Record<string, number>;
    queueWait: ReturnType<typeof estimateQueueWait>;
  };
  reviews: { rounds: number; decided: number; lostRaceAsDesigned: number; skipped: number; errors: number };
  reconciliation: (Reconciliation & { verifiedBy: string }) | null;
  host: HostSummary | null;
  warnings: string[];
  errors: { route: string; status: number; note: string; at: number }[];
}

const mb = (bytes: number | null) => (bytes === null ? "—" : `${(bytes / 1048576).toFixed(0)} MiB`);
const ms = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${n} ms`);

export function renderMarkdown(r: LoadReport): string {
  const out: string[] = [];
  out.push(`# Load run — ${r.startedAt}`, "");
  out.push(`Target \`${r.target}\` · ${r.mix.visitors} simulated visitors for ${r.mix.durationSeconds} s · finished ${r.finishedAt}`, "");
  out.push("A short run on one machine. It shows how this build behaved under this mix; it is not a service-level guarantee.", "");
  out.push("## Mix", "");
  out.push(`- Page loads: one per visitor every ${r.mix.pageEverySeconds} s, rotating Home → cat list → a cat profile (${r.schedule.page} in total)`);
  out.push(`- \`/api/revision\` polls: every ${r.mix.pollEverySeconds} s per visitor (${r.schedule.poll})`);
  out.push(`- Signed-in care saves with a fresh client request id: every ${r.mix.saveEverySeconds} s per visitor (${r.schedule.save})`);
  out.push(`- Photo uploads to \`/api/identify\`: ${r.mix.serialUploads} one at a time before the timed phase, then a burst of ${r.schedule.upload} at once (${r.mix.photo}, ${r.mix.photoBytes} bytes)`);
  out.push(`- Concurrent moderator reviews: ${r.schedule.review} rounds, two moderators deciding the same request at the same moment`);
  out.push(`- Signed in as: ${r.mix.personas.join(", ")}`, "");
  out.push("## Setup", "", "| Step | Result | Detail |", "|---|---|---|");
  for (const s of r.setup) out.push(`| ${s.step} | ${s.ok ? "ok" : "FAILED"} | ${s.detail} |`);
  out.push("", "## Per route", "", "| Route | Requests | p50 | p95 | Max | Errors | Refused as designed | Statuses |", "|---|---:|---:|---:|---:|---:|---:|---|");
  for (const s of r.routes) {
    out.push(`| ${s.route} | ${s.count} | ${ms(s.latency?.p50)} | ${ms(s.latency?.p95)} | ${ms(s.latency?.max)} | ${s.errors} | ${s.expected} | ${Object.entries(s.statuses).map(([k, v]) => `${k}×${v}`).join(" ")} |`);
  }
  out.push("", "## Targets", "", "| Route | Target | p95 | Verdict |", "|---|---|---:|---|");
  for (const t of r.targets) out.push(`| ${t.route} | ${t.label} | ${ms(t.p95)} | ${t.verdict} |`);
  out.push("", "## Photo identification", "");
  out.push(`- First request of the run (reported separately; cold only if the worker had just started): ${r.identify.first ? `${r.identify.first.ms} ms, ${r.identify.first.status}` : "—"}`);
  out.push(`- Serial warm requests: ${r.identify.serialWarm ? `${r.identify.serialWarm.count} requests, p50 ${r.identify.serialWarm.p50} ms, p95 ${r.identify.serialWarm.p95} ms, max ${r.identify.serialWarm.max} ms` : "none completed"}`);
  out.push(`- Burst: ${r.identify.burst ? `${r.identify.burst.count} completed, p50 ${r.identify.burst.p50} ms, p95 ${r.identify.burst.p95} ms, max ${r.identify.burst.max} ms` : "none completed"} · outcomes ${Object.entries(r.identify.burstOutcomes).map(([k, v]) => `${k}×${v}`).join(", ") || "—"}`);
  out.push(`- Estimated queue wait in the burst (burst time minus the serial warm p50 of ${ms(r.identify.queueWait.baselineMs)}): ${r.identify.queueWait.wait ? `p50 ${r.identify.queueWait.wait.p50} ms, p95 ${r.identify.queueWait.wait.p95} ms, max ${r.identify.queueWait.wait.max} ms` : "—"}`);
  out.push("", "## Concurrent reviews", "");
  out.push(`${r.reviews.rounds} rounds · ${r.reviews.decided} decisions recorded · ${r.reviews.lostRaceAsDesigned} refused because the other moderator got there first (the designed outcome) · ${r.reviews.skipped} rounds skipped · ${r.reviews.errors} errors`);
  out.push("", "## Saved actions against submitted ids", "");
  if (!r.reconciliation) out.push("Not checked.");
  else {
    const c = r.reconciliation;
    out.push(`Checked by: ${c.verifiedBy}`, "");
    out.push(`- Submitted ${c.submitted}, acknowledged ${c.acknowledged}, confirmed saved ${c.confirmed}`);
    out.push(`- Acknowledged but not found afterwards (lost writes): ${c.lost.length}`);
    out.push(`- Not acknowledged and not saved: ${c.notSaved.length} · not acknowledged but saved: ${c.savedWithoutAcknowledgement.length} · not acknowledged, could not be checked: ${c.unverified.length}`);
    out.push(`- Duplicate request ids sent by the tool: ${c.duplicateRequestIds.length} · row ids shared across requests: ${c.idsSharedAcrossRequests.length}`);
    out.push(`- Verdict: ${c.consistent ? "consistent" : "INCONSISTENT"}`);
  }
  out.push("", "## Memory and CPU", "");
  if (!r.host) out.push("Not sampled.");
  else {
    out.push(`Sampled on ${r.sampledOn} (${r.host.samples} samples).`, "");
    out.push(`- Whole host: ${mb(r.host.totalBytes)} total, lowest available ${mb(r.host.minAvailableBytes)}, highest swap in use ${mb(r.host.maxSwapUsedBytes)}`);
    out.push(`- CPU busy: ${r.host.cpuBusy ? `mean ${r.host.cpuBusy.mean}%, max ${r.host.cpuBusy.max}%` : "—"}`);
    out.push(`- Peak combined resident memory of the sampled processes: ${mb(r.host.peakCombinedRssBytes)} (PostgreSQL's shared memory is counted once per process, so this is an upper bound)`, "");
    out.push("| Process group | Most processes | Peak resident | At the end |", "|---|---:|---:|---:|");
    for (const g of r.host.groups) out.push(`| ${g.label} | ${g.maxProcesses} | ${mb(g.peakRssBytes)} | ${mb(g.lastRssBytes)} |`);
    if (r.host.cgroups.length) {
      out.push("", "| Service (control group) | Peak memory | Out-of-memory kills |", "|---|---:|---:|");
      for (const c of r.host.cgroups) out.push(`| ${c.unit} | ${mb(c.peakBytes)} | ${c.oomKills ?? "—"} |`);
    }
  }
  if (r.warnings.length) {
    out.push("", "## Warnings", "");
    for (const w of r.warnings) out.push(`- ${w}`);
  }
  if (r.errors.length) {
    out.push("", "## First errors", "", "| At | Route | Status | Note |", "|---:|---|---:|---|");
    for (const e of r.errors) out.push(`| ${e.at.toFixed(1)} s | ${e.route} | ${e.status} | ${e.note} |`);
  }
  out.push("");
  return out.join("\n");
}
