// Pure helpers for scripts/load/run.ts: options, the mixed-phase schedule, how a scan response is judged, which
// processes belong to which service, and the pass/fail lines. No I/O and no clock here, so every function is
// unit-tested (tests/unit/load-run.test.ts). Latency statistics and cookie handling are reused from
// scripts/lib/loadstats.ts rather than written again.
import { labelProcess, type LatencySummary, type Outcome } from "../lib/loadstats";

// ───────────────────────── options ─────────────────────────

export const DEFAULT_BASE_URL = "http://localhost:3200";

/** Held-out photos of cats that are in the demo gallery, plus one cat nobody has added. None shows a person, a sign or a tag (assets/cats/roles.json). */
export const DEFAULT_PHOTOS = [
  "assets/cats/known/mochi/mochi_04.jpg",
  "assets/cats/known/mochi/mochi_06.jpg",
  "assets/cats/known/pepper/pepper_05.jpg",
  "assets/cats/known/pepper/pepper_07.jpg",
  "assets/cats/known/kaya/kaya_03.jpg",
  "assets/cats/unknown/unknown_02.jpg",
] as const;

export const SAMPLE_KEYS = ["a", "b", "c", "d", "e"] as const;

/** Scan pairs are never sent faster than this: 15 guest scans a minute, under the app's shared guest limit of 20. */
export const MIN_PAIR_EVERY_SECONDS = 4;

/** The app's own limits that shape this mix (src/server/ai/identify.ts, src/server/game/guestScan.ts, .env.example defaults). */
export const APP_LIMITS = Object.freeze({
  /** api.rate_check('identify', 15, 600): every account, guests included, uploads and samples together. */
  identifyPerAccountPer10Min: 15,
  guestScanPerGuestPer10Min: 6,
  guestScanSharedPerMinute: 20,
  guestScanConcurrency: 1,
});

export interface LoadOptions {
  baseUrl: string;
  smoke: boolean;
  /** Length of the mixed phase. */
  minutes: number;
  /** Simulated visitors in the mixed phase: the first half (rounded up) are caretakers, the rest guests. */
  visitors: number;
  /** Serial caretaker scans measured as "warm", after one unmeasured first scan. */
  warmScans: number;
  /** How many times the guest sample scans a..e are run, one at a time. */
  sampleRounds: number;
  pairEverySeconds: number;
  pageEverySeconds: number;
  pollEverySeconds: number;
  healthEverySeconds: number;
  rampSeconds: number;
  personas: string[];
  photos: string[];
  timeoutMs: number;
  sampleEverySeconds: number;
  sampleMemory: boolean;
  workerPort: number | null;
  pgPort: number | null;
  outDir: string;
}

export const USAGE = `usage: tsx scripts/load/run.ts [base-url] [options]

  base-url                 the running app [${DEFAULT_BASE_URL}]; also --base-url <url> or LOAD_BASE_URL
  --smoke                  about 30 seconds of mixed load with 2 visitors and 3 warm scans, to check this script itself
  --minutes <n>            length of the mixed phase [10; 0.5 with --smoke]
  --visitors <n>           simulated visitors, half caretakers and half guests [10; 2 with --smoke]
  --warm <n>               serial caretaker scans measured as warm [30; 3 with --smoke]
  --sample-rounds <n>      rounds of the five guest sample scans a..e [2; 1 with --smoke]
  --pair-every <seconds>   one guest + caretaker scan pair this often in the mixed phase [15; 4 with --smoke; at least 4]
  --page-every <seconds>   one page load per visitor this often [8]
  --poll-every <seconds>   GET /api/revision per visitor this often [3, the app's own interval]
  --health-every <seconds> GET /api/health per visitor this often [10]
  --personas <a,b,…>       demo caretakers, from /demo-accounts [ben,aisha,mei,chitra,devi]
  --photo <file>           upload this one photo instead of rotating through six from assets/cats
  --timeout <seconds>      per request [60]
  --sample-every <seconds> memory sampling interval [5; 3 with --smoke]; --no-memory turns sampling off
  --worker-port <n>        port of the AI worker [from WORKER_URL in .env.local, else 8791]
  --pg-port <n>            port of PostgreSQL [from DATABASE_URL_APP in .env.local, else 54329]
  --out <folder>           where the JSON is written [docs/evidence/v3/load]

exit status: 0 finished with no failed request · 2 finished with failed requests · 3 could not start`;

export class UsageError extends Error {}

export function parseArgs(argv: readonly string[], env: Record<string, string | undefined> = {}): LoadOptions {
  const o: LoadOptions = {
    baseUrl: env.LOAD_BASE_URL || DEFAULT_BASE_URL, smoke: false, minutes: 10, visitors: 10, warmScans: 30, sampleRounds: 2,
    pairEverySeconds: 15, pageEverySeconds: 8, pollEverySeconds: 3, healthEverySeconds: 10, rampSeconds: 10,
    personas: ["ben", "aisha", "mei", "chitra", "devi"], photos: [...DEFAULT_PHOTOS], timeoutMs: 60_000,
    sampleEverySeconds: 5, sampleMemory: true, workerPort: null, pgPort: null, outDir: "docs/evidence/v3/load",
  };
  const explicit = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const text = () => {
      const v = argv[++i];
      if (v === undefined) throw new UsageError(`${a} needs a value`);
      return v;
    };
    const number = (min: number, whole = false) => {
      const n = Number(text());
      if (!Number.isFinite(n) || n < min || (whole && !Number.isInteger(n))) throw new UsageError(`${a} must be a${whole ? " whole" : ""} number of at least ${min}`);
      explicit.add(a);
      return n;
    };
    if (a === "--help" || a === "-h") throw new UsageError(USAGE);
    else if (a === "--smoke") o.smoke = true;
    else if (a === "--base-url") o.baseUrl = text();
    else if (a === "--minutes") o.minutes = number(0.05);
    else if (a === "--visitors") o.visitors = number(1, true);
    else if (a === "--warm") o.warmScans = number(0, true);
    else if (a === "--sample-rounds") o.sampleRounds = number(0, true);
    else if (a === "--pair-every") o.pairEverySeconds = number(MIN_PAIR_EVERY_SECONDS);
    else if (a === "--page-every") o.pageEverySeconds = number(0.5);
    else if (a === "--poll-every") o.pollEverySeconds = number(0.5);
    else if (a === "--health-every") o.healthEverySeconds = number(0.5);
    else if (a === "--personas") o.personas = text().split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    else if (a === "--photo") o.photos = [text()];
    else if (a === "--timeout") o.timeoutMs = number(1) * 1000;
    else if (a === "--sample-every") o.sampleEverySeconds = number(1);
    else if (a === "--no-memory") o.sampleMemory = false;
    else if (a === "--worker-port") o.workerPort = number(1, true);
    else if (a === "--pg-port") o.pgPort = number(1, true);
    else if (a === "--out") o.outDir = text();
    else if (a.startsWith("-")) throw new UsageError(`unknown option ${a}\n\n${USAGE}`);
    else o.baseUrl = a;
  }
  if (o.smoke) {
    if (!explicit.has("--minutes")) o.minutes = 0.5;
    if (!explicit.has("--visitors")) o.visitors = 2;
    if (!explicit.has("--warm")) o.warmScans = 3;
    if (!explicit.has("--sample-rounds")) o.sampleRounds = 1;
    if (!explicit.has("--pair-every")) o.pairEverySeconds = 4;
    if (!explicit.has("--sample-every")) o.sampleEverySeconds = 3;
    o.rampSeconds = 2;
  }
  let url: URL;
  try {
    url = new URL(o.baseUrl);
  } catch {
    throw new UsageError(`"${o.baseUrl}" is not a URL`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new UsageError("the base URL must be http or https");
  o.baseUrl = url.origin;
  if (o.personas.length === 0) throw new UsageError("--personas needs at least one demo account");
  return o;
}

/** Caretakers get the first half of the visitors, rounded up; guests the rest. */
export function splitVisitors(visitors: number): { caretakers: number; guests: number } {
  const caretakers = Math.ceil(visitors / 2);
  return { caretakers, guests: visitors - caretakers };
}

/** "2026-12-25T04-07-09Z": a timestamp that is a valid file name on Windows. */
export function fileStamp(at: Date): string {
  return `${at.toISOString().slice(0, 19).replace(/:/g, "-")}Z`;
}

// ───────────────────────── the mixed phase ─────────────────────────

export const MIX_PAGES = ["/", "/collection", "/community", "/cats"] as const;

export type MixedStep =
  | { at: number; kind: "page"; visitor: number; path: (typeof MIX_PAGES)[number] }
  | { at: number; kind: "revision"; visitor: number }
  | { at: number; kind: "health"; visitor: number }
  /** One caretaker and one guest upload the same photo at the same moment. `guest` is -1 when there are no guest visitors. */
  | { at: number; kind: "pair"; index: number; caretaker: number; guest: number };

export interface MixConfig {
  durationSeconds: number;
  visitors: number;
  rampSeconds: number;
  pageEverySeconds: number;
  pollEverySeconds: number;
  healthEverySeconds: number;
  pairEverySeconds: number;
}

/**
 * Every action of the mixed phase in time order (seconds from its start). The same configuration always gives
 * the same list, so two runs differ only in how the server answered.
 *   · each visitor loads a page on a timer, rotating / → /collection → /community → /cats (offset per visitor)
 *   · each visitor polls /api/revision and /api/health on their own timers
 *   · scan pairs are global, not per visitor: pair k uses caretaker k mod C and guest k mod G, so one guest scan is
 *     in flight at a time (the app allows one) and the rate stays far under the shared guest limit
 */
export function buildMixedSchedule(c: MixConfig): MixedStep[] {
  for (const [name, n] of Object.entries(c)) if (!(typeof n === "number" && Number.isFinite(n) && n > 0)) throw new Error(`${name} must be a positive number`);
  const { caretakers, guests } = splitVisitors(c.visitors);
  const steps: MixedStep[] = [];
  const every = (start: number, interval: number, fn: (at: number, n: number) => void) => {
    for (let n = 0, at = start; at < c.durationSeconds; n++, at = start + n * interval) fn(Math.round(at * 1000) / 1000, n);
  };
  for (let v = 0; v < c.visitors; v++) {
    const start = c.visitors > 1 ? (v * Math.min(c.rampSeconds, c.durationSeconds / 2)) / c.visitors : 0;
    every(start, c.pageEverySeconds, (at, n) => steps.push({ at, kind: "page", visitor: v, path: MIX_PAGES[(n + v) % MIX_PAGES.length] }));
    every(start + c.pollEverySeconds, c.pollEverySeconds, (at) => steps.push({ at, kind: "revision", visitor: v }));
    every(start + c.healthEverySeconds / 2, c.healthEverySeconds, (at) => steps.push({ at, kind: "health", visitor: v }));
  }
  every(c.pairEverySeconds / 2, c.pairEverySeconds, (at, n) =>
    steps.push({ at, kind: "pair", index: n, caretaker: n % caretakers, guest: guests > 0 ? caretakers + (n % guests) : -1 }));
  const order = { pair: 0, page: 1, health: 2, revision: 3 } as const;
  return steps.sort((a, b) => a.at - b.at || order[a.kind] - order[b.kind] || ("visitor" in a ? a.visitor : -1) - ("visitor" in b ? b.visitor : -1));
}

export function countSteps(steps: readonly MixedStep[]): Record<MixedStep["kind"], number> {
  const out: Record<MixedStep["kind"], number> = { page: 0, revision: 0, health: 0, pair: 0 };
  for (const s of steps) out[s.kind]++;
  return out;
}

/**
 * What the plan asks of the app's own limits, so a reader can tell a designed refusal from a surprise.
 * Scan i of the serial phase (the unmeasured first scan is i = 0) uses persona i mod P; caretaker visitor v signs in
 * as persona v mod P; pair k uses caretaker visitor k mod C and guest k mod G. Counts ignore the sliding window
 * (a scan stops counting 10 minutes after it was made), so they are upper bounds for runs longer than that.
 */
export function scanBudget(o: Pick<LoadOptions, "warmScans" | "personas" | "visitors">, pairs: number): {
  caretakerScansPerAccountMax: number; guestScansPerGuestMax: number; guestScansExpectedLimited: number; notes: string[];
} {
  const { caretakers, guests } = splitVisitors(o.visitors);
  const P = o.personas.length;
  const perAccount = new Array<number>(P).fill(0);
  for (let i = 0; i <= o.warmScans; i++) perAccount[i % P]++;
  const perGuest = new Array<number>(guests).fill(0);
  for (let k = 0; k < pairs; k++) {
    perAccount[(k % caretakers) % P]++;
    if (guests > 0) perGuest[k % guests]++;
  }
  const caretakerMax = Math.max(...perAccount);
  const limited = perGuest.reduce((sum, n) => sum + Math.max(0, n - APP_LIMITS.guestScanPerGuestPer10Min), 0);
  const notes: string[] = [];
  if (caretakerMax > APP_LIMITS.identifyPerAccountPer10Min) {
    notes.push(`up to ${caretakerMax} scans for one caretaker account; the app allows ${APP_LIMITS.identifyPerAccountPer10Min} per account per 10 minutes, so some caretaker scans may be refused (counted as limited). Use more --personas, fewer --warm, or a larger --pair-every.`);
  }
  if (limited > 0) notes.push(`${limited} guest scans are expected to be refused by the per-guest limit of ${APP_LIMITS.guestScanPerGuestPer10Min} per 10 minutes when the mixed phase is 10 minutes or shorter (counted as limited, not as failures).`);
  return { caretakerScansPerAccountMax: caretakerMax, guestScansPerGuestMax: perGuest.length ? Math.max(...perGuest) : 0, guestScansExpectedLimited: limited, notes };
}

// ───────────────────────── talking to the app ─────────────────────────

/**
 * The hidden field of the guest button's form on /sign-in:
 *   <form …><input type="hidden" name="$ACTION_ID_<id>"/><button … data-testid="play-as-guest">Play as guest</button>…</form>
 * The form carries no other field, so it is found by its button. Returns the field name or null.
 */
export function findGuestActionField(html: string): string | null {
  for (const form of html.matchAll(/<form\b[^>]*>([\s\S]*?)<\/form>/g)) {
    const body = form[1];
    if (!/data-testid="play-as-guest"/.test(body) && !/>\s*(Play|Continue) as guest\s*</.test(body)) continue;
    const m = /<input\b[^>]*\bname="(\$ACTION_ID_[0-9a-f]+)"/.exec(body);
    if (m) return m[1];
  }
  return null;
}

export type LimitedReason = "guest_scan_rate" | "guest_scan_busy" | "guest_scan_off" | "account_rate_limited" | "worker_busy";

export interface ScanVerdict {
  /** ok: the photo went through the matcher. expected: a designed refusal ("limited"). error: anything else. */
  outcome: Outcome;
  /** The scan's own status (candidates, no_match, no_cat, multiple_cats, no_references) when ok; the reason otherwise. */
  note: string;
  limited: LimitedReason | null;
}

const RAN = new Set(["candidates", "no_match", "no_cat", "multiple_cats", "no_references"]);

/**
 * Judge one answer of POST /api/identify or POST /api/identify/example/<key>.
 *   429 with reason guest_scan_rate            → limited (the per-guest limit)
 *   429 with error.code rate_limited           → limited (15 scans per account per 10 minutes)
 *   503 with reason guest_scan_busy            → limited (guest slots or the shared guest limit)
 *   403 with reason guest_scan_off             → limited (GUEST_SCAN=0 on the server)
 *   200 with status unavailable, reason busy   → limited (the worker's queue is full)
 *   200 with a scan status                     → ok
 * Everything else is a failure, including 200 with status unavailable for any other reason.
 */
export function judgeScan(httpStatus: number, body: string): ScanVerdict {
  type Answer = { status?: unknown; reason?: unknown; error?: { code?: unknown } | null };
  let j: Answer | null = null;
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === "object") j = parsed as Answer;
  } catch {
    /* not JSON */
  }
  const reason = typeof j?.reason === "string" ? j.reason : null;
  const code = typeof j?.error?.code === "string" ? j.error.code : null;
  const limited = (r: LimitedReason): ScanVerdict => ({ outcome: "expected", note: r, limited: r });
  const failed = (note: string): ScanVerdict => ({ outcome: "error", note: note.slice(0, 60), limited: null });
  if (httpStatus === 429) return reason === "guest_scan_rate" ? limited("guest_scan_rate") : code === "rate_limited" ? limited("account_rate_limited") : failed("status_429");
  if (httpStatus === 503 && reason === "guest_scan_busy") return limited("guest_scan_busy");
  if (httpStatus === 403 && reason === "guest_scan_off") return limited("guest_scan_off");
  if (httpStatus !== 200) return failed(code ? `status_${httpStatus}_${code}` : `status_${httpStatus}`);
  if (!j) return failed("not_json");
  const status = typeof j.status === "string" ? j.status : null;
  if (status === "unavailable") return reason === "busy" ? limited("worker_busy") : failed(`unavailable_${reason ?? "unknown"}`);
  return status && RAN.has(status) ? { outcome: "ok", note: status, limited: null } : failed(`unexpected_status_${status ?? "missing"}`);
}

// ───────────────────────── which process is which service ─────────────────────────

export interface Proc {
  pid: number;
  ppid: number;
  /** Executable name, e.g. node.exe, postgres, python3. */
  name: string;
  rssBytes: number;
  /** Used to label the process and then dropped. It holds machine paths, so it is never written anywhere. */
  commandLine: string;
}

export type ServiceKey = "web" | "worker" | "postgres";
export interface ServiceDef { key: ServiceKey; label: string; port: number | null }

export interface ServiceSample {
  key: ServiceKey;
  /** port: the process listening on the service's port, its children, and its launcher. command line: no listener was found, so processes were matched by how they were started. */
  identifiedBy: "port" | "command line" | "not found";
  /** node, python, postgres…: the executable of the listening process, without extension or version. */
  runtime: string | null;
  processes: number;
  rssBytes: number;
}

const runtimeOf = (name: string) => name.toLowerCase().replace(/\.exe$/, "").replace(/[\d.]+$/, "") || name.toLowerCase();

/** Does this process look like the service from its command line alone? */
function looksLike(key: ServiceKey, p: Proc): boolean {
  const label = labelProcess(p.name, p.commandLine);
  if (key === "web") return label === "node: next server";
  if (key === "postgres") return label === "postgres";
  // the worker is `tsx worker/server.ts` today; a Python worker would be something like `python worker/server.py` or `uvicorn worker…`
  if (label === "node: inference worker") return true;
  const c = p.commandLine.replace(/\\/g, "/").toLowerCase();
  return /^python/.test(runtimeOf(p.name)) && /(^|[\s/"])worker\/[\w.-]+\.py\b|\buvicorn\s+worker\b/.test(c);
}

/**
 * Sum resident memory per service for one sample.
 *   1. The process listening on the service's port is the service. Its descendants belong to it (PostgreSQL
 *      backends, Next.js worker children), and so do its ancestors for as long as they are launchers of that same
 *      service (`next dev`, `tsx worker/server.ts`), but not a shared launcher such as `npm run dev`.
 *   2. With no listener (the port is not open, or the owner cannot be seen), fall back to command lines.
 * A process is counted once, for the first service that claims it. Unrelated node or python processes on the
 * machine (builds, evaluation jobs, this tool) are never counted.
 */
export function groupServices(procs: readonly Proc[], listeners: ReadonlyMap<number, readonly number[]>, defs: readonly ServiceDef[]): ServiceSample[] {
  const byPid = new Map(procs.map((p) => [p.pid, p]));
  const children = new Map<number, number[]>();
  for (const p of procs) {
    if (p.ppid === p.pid) continue;
    const list = children.get(p.ppid);
    if (list) list.push(p.pid);
    else children.set(p.ppid, [p.pid]);
  }
  const claimed = new Set<number>();
  return defs.map((def): ServiceSample => {
    const roots = (def.port === null ? [] : listeners.get(def.port) ?? []).filter((pid) => byPid.has(pid));
    const members = new Set<number>();
    let identifiedBy: ServiceSample["identifiedBy"] = "not found";
    let runtime: string | null = null;
    if (roots.length) {
      identifiedBy = "port";
      runtime = runtimeOf(byPid.get(roots[0])!.name);
      const queue = [...roots];
      while (queue.length) {
        const pid = queue.pop()!;
        if (members.has(pid)) continue;
        members.add(pid);
        queue.push(...(children.get(pid) ?? []));
      }
      for (const root of roots) {
        let up = byPid.get(byPid.get(root)!.ppid);
        for (let guard = 0; up && guard < 8 && !members.has(up.pid) && looksLike(def.key, up); guard++) {
          members.add(up.pid);
          up = byPid.get(up.ppid);
        }
      }
    } else {
      for (const p of procs) if (looksLike(def.key, p)) members.add(p.pid);
      if (members.size) {
        identifiedBy = "command line";
        runtime = runtimeOf(byPid.get([...members][0])!.name);
      }
    }
    let rssBytes = 0, processes = 0;
    for (const pid of members) {
      if (claimed.has(pid)) continue;
      claimed.add(pid);
      rssBytes += byPid.get(pid)!.rssBytes;
      processes++;
    }
    return { key: def.key, identifiedBy, runtime, processes, rssBytes };
  });
}

/**
 * Listening TCP ports → owning process ids, from Windows `netstat -ano` lines such as
 *   TCP    127.0.0.1:3000         0.0.0.0:0              LISTENING       28012
 *   TCP    [::1]:5432             [::]:0                 LISTENING       4100
 */
export function parseNetstatListeners(lines: readonly string[]): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (const line of lines) {
    const m = /^\s*TCP\s+\S*:(\d+)\s+\S+\s+LISTENING\s+(\d+)\s*$/i.exec(line);
    if (!m) continue;
    const port = Number(m[1]), pid = Number(m[2]);
    const list = out.get(port) ?? [];
    if (!list.includes(pid)) list.push(pid);
    out.set(port, list);
  }
  return out;
}

/**
 * The same from Linux `ss -H -ltnp` lines such as
 *   LISTEN 0 511 127.0.0.1:3000 0.0.0.0:* users:(("next-server",pid=1234,fd=21))
 * Lines without a users:(…) part (another user's socket, read without privileges) are skipped.
 */
export function parseSsListeners(text: string): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (const line of text.split("\n")) {
    const cols = line.trim().split(/\s+/);
    if (cols[0] !== "LISTEN" || cols.length < 5) continue;
    const port = Number(/:(\d+)$/.exec(cols[3])?.[1]);
    if (!Number.isInteger(port)) continue;
    for (const m of line.matchAll(/\bpid=(\d+)/g)) {
      const list = out.get(port) ?? [];
      if (!list.includes(Number(m[1]))) list.push(Number(m[1]));
      out.set(port, list);
    }
  }
  return out;
}

/** The port of a URL written in an env file, e.g. postgres://user:secret@127.0.0.1:54329/db → 54329. Never returns any other part. */
export function portOf(url: string | undefined): number | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.port) return Number(u.port);
    return u.protocol === "https:" ? 443 : u.protocol === "http:" ? 80 : /^postgres(ql)?:$/.test(u.protocol) ? 5432 : null;
  } catch {
    return null;
  }
}

export interface MemorySeriesPoint { at: number; services: ServiceSample[] }

export interface MemorySummary {
  samples: number;
  services: { key: ServiceKey; label: string; port: number | null; identifiedBy: ServiceSample["identifiedBy"]; runtime: string | null; processesMax: number; peakBytes: number; lastBytes: number }[];
  /** Largest sum of the three services at one moment. Null when nothing was sampled. */
  peakTotalBytes: number | null;
  peakTotalAtSeconds: number | null;
  /** MiB per sample, for the record: [seconds, web, worker, postgres, total]. */
  seriesMiB: [number, number, number, number, number][];
}

const WORST = { "not found": 0, "command line": 1, port: 2 } as const;

export function summariseMemory(points: readonly MemorySeriesPoint[], defs: readonly ServiceDef[]): MemorySummary {
  const mib = (n: number) => Math.round(n / 1048576);
  const services = defs.map((d) => ({ key: d.key, label: d.label, port: d.port, identifiedBy: "port" as ServiceSample["identifiedBy"], runtime: null as string | null, processesMax: 0, peakBytes: 0, lastBytes: 0 }));
  let peakTotalBytes: number | null = null, peakTotalAtSeconds: number | null = null;
  const seriesMiB: MemorySummary["seriesMiB"] = [];
  for (const point of points) {
    let total = 0;
    const row: number[] = [];
    for (const s of services) {
      const sample = point.services.find((x) => x.key === s.key);
      const bytes = sample?.rssBytes ?? 0;
      total += bytes;
      row.push(mib(bytes));
      s.processesMax = Math.max(s.processesMax, sample?.processes ?? 0);
      s.peakBytes = Math.max(s.peakBytes, bytes);
      s.lastBytes = bytes;
      // report the weakest identification seen during the run, so one lucky sample cannot hide a missing service
      const how = sample?.identifiedBy ?? "not found";
      if (WORST[how] < WORST[s.identifiedBy]) s.identifiedBy = how;
      s.runtime = sample?.runtime ?? s.runtime;
    }
    if (peakTotalBytes === null || total > peakTotalBytes) {
      peakTotalBytes = total;
      peakTotalAtSeconds = point.at;
    }
    seriesMiB.push([point.at, row[0] ?? 0, row[1] ?? 0, row[2] ?? 0, mib(total)]);
  }
  if (points.length === 0) for (const s of services) s.identifiedBy = "not found";
  return { samples: points.length, services, peakTotalBytes, peakTotalAtSeconds, seriesMiB };
}

// ───────────────────────── targets ─────────────────────────

export const TARGETS = Object.freeze({ servicesBytes: 8 * 1024 ** 3, apiP95Ms: 500, warmScanP95Ms: 3000 });

export interface TargetLine { name: string; limit: string; actual: string; verdict: "pass" | "fail" | "no data"; line: string }

/** The three lines the brief asks for. "Under" is strict: a value equal to the limit fails. */
export function judgeTargets(m: { peakServicesBytes: number | null; servicesAllFound: boolean; api: LatencySummary | null; warmScan: LatencySummary | null }): TargetLine[] {
  const make = (name: string, limit: string, actual: string | null, pass: boolean | null): TargetLine => {
    const verdict = pass === null ? "no data" : pass ? "pass" : "fail";
    const tag = verdict === "pass" ? "PASS   " : verdict === "fail" ? "FAIL   " : "NO DATA";
    return { name, limit, actual: actual ?? "not measured", verdict, line: `${tag} ${name}: ${actual ?? "not measured"} (target: ${limit})` };
  };
  const gib = (n: number) => `${(n / 1024 ** 3).toFixed(2)} GiB`;
  // a total that misses a service proves nothing, so it is "no data" unless it already fails
  const memory = m.peakServicesBytes === null ? null : m.peakServicesBytes >= TARGETS.servicesBytes ? false : m.servicesAllFound ? true : null;
  return [
    make("services peak resident memory", "under 8 GiB", m.peakServicesBytes === null ? null : `${gib(m.peakServicesBytes)}${m.servicesAllFound ? "" : " (a service was not found, so this is incomplete)"}`, memory),
    make("API p95 (GET /api/health and GET /api/revision)", "under 500 ms", m.api ? `${m.api.p95} ms over ${m.api.count} calls` : null, m.api ? m.api.p95 < TARGETS.apiP95Ms : null),
    make("warm single-photo scan p95 (caretaker, one at a time)", "under 3 s", m.warmScan ? `${(m.warmScan.p95 / 1000).toFixed(2)} s over ${m.warmScan.count} scans` : null, m.warmScan ? m.warmScan.p95 < TARGETS.warmScanP95Ms : null),
  ];
}
