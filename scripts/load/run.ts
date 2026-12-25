// Re-runnable load run for the v3 release: scans by caretakers and guests, a mixed phase of simulated visitors,
// and the resident memory of the three service processes while it happens.
//
//   npx tsx scripts/load/run.ts                                  full run against http://localhost:3200 (about 13 minutes)
//   npx tsx scripts/load/run.ts --smoke http://localhost:3000    a few scans, then 30 s with 2 visitors: checks this script, measures nothing
//   npx tsx scripts/load/run.ts --minutes 5 --visitors 10 https://staging.example.org
//   npx tsx scripts/load/run.ts --help
//
// The target must run with DEMO_MODE=1 and DEMO_PERSONA_LOGIN=1 and hold the seeded demo: caretakers sign in
// through /demo-accounts ("Continue as Ben"…) and guests through /sign-in ("Play as guest"), both by posting the
// page's own form over plain HTTP, the way a browser without JavaScript would. Nothing is added to the app.
//
// What it does, in order:
//   a. Scans, one at a time. One unmeasured first caretaker scan (the worker may still be loading the model), then
//      --warm caretaker scans (POST /api/identify, multipart field "photo", as src/components/scan/ScanFlow.tsx
//      sends it), rotating over the caretaker accounts and six photos from assets/cats. Then a guest runs the five
//      prepared samples (POST /api/identify/example/a … e).
//   b. A mixed phase of --visitors simulated visitors (half caretakers, half guests) for --minutes: page loads
//      (/, /collection, /community, /cats), GET /api/health, GET /api/revision, and every --pair-every seconds one
//      PAIR of scans: a guest and a caretaker upload the same photo at the same moment.
//   c. Throughout, the resident memory of the Node server, the AI worker and PostgreSQL is sampled (./sampler.ts).
//
// The app's own limits shape the mix and are respected, not worked around:
//   · every account may scan 15 times per 10 minutes, so the serial scans are spread over the caretaker accounts;
//   · one guest may upload 6 photos per 10 minutes, all guests together 20 per minute, one at a time. Pairs are
//     sent one at a time, 4 a minute by default and never more than 15 a minute, so only the per-guest limit is
//     reached: with the defaults each of the 5 guests is asked for 8 scans in 10 minutes and the last 2 are
//     refused with 429 (10 of 40).
//   A refusal by one of these limits is counted as "limited", separately from failures. Because of the first
//   limit, wait 10 minutes between two runs against the same server or the second one will be limited early.
//
// Side effects on the target: sessions for the demo accounts and a few new guests; rate-limit timestamps; and, for
// each caretaker scan that finds one cat and no person, a private temporary photo that the app deletes by itself
// when it expires. Guest scans and samples store nothing. Use a demo instance, never a real neighbourhood.
//
// Output: a summary on the terminal and docs/evidence/v3/load/<UTC timestamp>.json (…-smoke.json for --smoke).
// The file holds counts, timings, byte totals, the machine's OS, CPU and RAM, and git commit ids. It never holds
// cookies, tokens, photo bytes, command lines, file paths, this machine's name or user, or anything a person typed.
// Exit status: 0 finished with no failed request · 2 finished with failed requests · 3 could not start.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { aggregateByRoute, applySetCookies, cookieHeader, findFormActionField, summarise, type LatencySummary, type Outcome, type Sample } from "../lib/loadstats";
import {
  APP_LIMITS, SAMPLE_KEYS, TARGETS, USAGE, UsageError, buildMixedSchedule, countSteps, fileStamp, findGuestActionField, judgeScan, judgeTargets,
  parseArgs, portOf, scanBudget, splitVisitors, summariseMemory,
  type LimitedReason, type LoadOptions, type MemorySeriesPoint, type ServiceDef,
} from "./lib";
import { startSampler } from "./sampler";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
class Stop extends Error {}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const log = (text: string) => console.log(`[load] ${text}`);
const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;

// ───────────────────────── HTTP ─────────────────────────

interface Session { label: string; kind: "caretaker" | "guest"; persona: string | null; jar: Map<string, string> }
interface Reply { status: number; text: string; ms: number; location: string | null; error: string | null }

class Client {
  readonly samples: Sample[] = [];
  private readonly startedMs = Date.now();
  constructor(readonly base: string, private readonly timeoutMs: number) {}

  at(): number {
    return Math.round((Date.now() - this.startedMs) / 100) / 10;
  }

  record(route: string, r: Reply, outcome: Outcome, note?: string): void {
    this.samples.push({ route, ms: Math.round(r.ms * 10) / 10, status: r.status, outcome, note, at: this.at() });
  }

  /** One request. Never throws: a failure comes back as status 0 with the reason in `error`. Cookies stay in the session's jar. */
  async send(session: Session | null, method: "GET" | "POST", pathname: string, body?: FormData): Promise<Reply> {
    const headers: Record<string, string> = { "user-agent": "ranew-load" };
    if (session?.jar.size) headers.cookie = cookieHeader(session.jar);
    if (method !== "GET") headers.origin = this.base; // the app refuses cookie-authenticated writes from other origins
    const started = performance.now();
    try {
      const res = await fetch(this.base + pathname, { method, headers, body, redirect: "manual", signal: AbortSignal.timeout(this.timeoutMs) });
      const text = await res.text();
      if (session) applySetCookies(session.jar, res.headers.getSetCookie());
      return { status: res.status, text, ms: performance.now() - started, location: res.headers.get("location"), error: null };
    } catch (e) {
      const err = e as Error & { cause?: { code?: string; message?: string } };
      const reason = err.name === "TimeoutError" || err.name === "AbortError" ? "timeout" : (err.cause?.code ?? err.cause?.message ?? err.message ?? "network_error");
      return { status: 0, text: "", ms: performance.now() - started, location: null, error: String(reason).slice(0, 60) };
    }
  }
}

/** Where a redirect points, without its query string (a query can carry what someone typed). */
const pathOnly = (location: string | null) => (location ?? "").replace(/^[a-z]+:\/\/[^/]+/i, "").split("?")[0].slice(0, 40);

// ───────────────────────── facts about this machine and this checkout ─────────────────────────

function git(args: string[]): string | null {
  try {
    return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 20_000 }).trim();
  } catch {
    return null;
  }
}

/** WORKER_URL and DATABASE_URL_APP from the environment or .env.local, reduced to their port numbers. Nothing else is kept. */
function servicePorts(o: LoadOptions): { worker: number; postgres: number; source: { worker: string; postgres: string } } {
  const fromFile: Record<string, string> = {};
  try {
    for (const line of readFileSync(path.join(ROOT, ".env.local"), "utf8").split(/\r?\n/)) {
      const m = /^\s*(WORKER_URL|DATABASE_URL_APP)\s*=\s*(\S+)/.exec(line);
      if (m) fromFile[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {
    /* no local env file: defaults or flags */
  }
  const workerEnv = portOf(process.env.WORKER_URL ?? fromFile.WORKER_URL);
  const postgresEnv = portOf(process.env.DATABASE_URL_APP ?? fromFile.DATABASE_URL_APP);
  return {
    worker: o.workerPort ?? workerEnv ?? 8791,
    postgres: o.pgPort ?? postgresEnv ?? 54329,
    source: {
      worker: o.workerPort !== null ? "--worker-port" : workerEnv !== null ? "WORKER_URL" : "default 8791",
      postgres: o.pgPort !== null ? "--pg-port" : postgresEnv !== null ? "DATABASE_URL_APP" : "default 54329",
    },
  };
}

// ───────────────────────── the run ─────────────────────────

async function run(o: LoadOptions): Promise<number> {
  const startedAt = new Date();
  const client = new Client(o.baseUrl, o.timeoutMs);
  const warnings: string[] = [];
  const target = new URL(o.baseUrl);
  const sameMachine = ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname);

  const photos = o.photos.map((file) => {
    const full = path.isAbsolute(file) ? file : path.join(ROOT, file);
    if (!existsSync(full)) throw new Stop(`photo ${file} does not exist (use --photo)`);
    return { name: path.basename(file), bytes: readFileSync(full) };
  });

  // 1. is anything there, and what is it running?
  const health = await client.send(null, "GET", "/api/health");
  if (health.status === 0) throw new Stop(`cannot reach ${o.baseUrl} (${health.error}). Nothing was run. Start the app first, or give its address: tsx scripts/load/run.ts http://localhost:3000`);
  if (health.status !== 200) throw new Stop(`${o.baseUrl}/api/health answered ${health.status}, not 200. Nothing was run.`);
  client.record("GET /api/health (setup)", health, "ok");
  let build: { commit?: unknown; uncommittedChanges?: unknown; mode?: unknown; game?: unknown; guestDemo?: unknown; recognition?: unknown; writingHelp?: unknown } = {};
  try {
    build = (JSON.parse(health.text) as { build?: typeof build }).build ?? {};
  } catch {
    /* an older build without build info */
  }
  const text = (v: unknown) => (typeof v === "string" ? v : null);
  const flag = (v: unknown) => (typeof v === "boolean" ? v : null);
  const server = {
    commit: text(build.commit), uncommittedChanges: flag(build.uncommittedChanges), mode: text(build.mode),
    game: text(build.game), gameOn: text(build.game) === null ? null : build.game === "on",
    guestDemo: flag(build.guestDemo), recognition: flag(build.recognition), writingHelp: flag(build.writingHelp),
  };
  const head = git(["rev-parse", "HEAD"]);
  const changed = head === null ? null : (git(["status", "--porcelain"]) ?? "").split("\n").filter(Boolean).length;
  const machine = {
    os: `${os.version()} (${os.type()} ${os.release()})`, platform: process.platform, arch: os.arch(), cores: os.cpus().length,
    cpuModel: os.cpus()[0]?.model.trim() ?? null, ramBytes: os.totalmem(), ramGiB: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10, node: process.version,
  };

  const notEvidence: string[] = [];
  if (o.smoke) notEvidence.push("smoke mode: a short wiring check of this script with 2 visitors, not a load run");
  if (server.mode !== "production") notEvidence.push(`the server reports mode "${server.mode ?? "unknown"}": a development server compiles pages on demand and serves unoptimised code, so its timings and memory say nothing about a production build`);
  if (!(machine.platform === "linux" && machine.arch === "arm64")) notEvidence.push(`this machine is ${machine.platform} ${machine.arch}: it is not the Oracle ARM64 host, so nothing here validates that host`);

  log(`target ${o.baseUrl} · server build ${server.commit ?? "unknown"}${server.uncommittedChanges ? " with uncommitted changes" : ""} · mode ${server.mode ?? "unknown"} · game ${server.game ?? "unknown"}`);
  log(`machine ${machine.os} · ${machine.arch} · ${machine.cores} cores · ${machine.ramGiB} GiB RAM · tool checkout ${head?.slice(0, 7) ?? "unknown"}${changed ? ` with ${changed} changed files` : ""}`);
  for (const reason of notEvidence) log(`NOT PERFORMANCE EVIDENCE: ${reason}`);
  if (server.recognition === false) warnings.push("the server reports recognition off: scans will answer \"unavailable\" and be counted as failures");

  // 2. the plan
  const durationSeconds = Math.round(o.minutes * 60 * 1000) / 1000;
  const steps = buildMixedSchedule({
    durationSeconds, visitors: o.visitors, rampSeconds: o.rampSeconds, pageEverySeconds: o.pageEverySeconds,
    pollEverySeconds: o.pollEverySeconds, healthEverySeconds: o.healthEverySeconds, pairEverySeconds: o.pairEverySeconds,
  });
  const stepCounts = countSteps(steps);
  const budget = scanBudget(o, stepCounts.pair);
  for (const note of budget.notes) log(`plan: ${note}`);
  const { caretakers: caretakerCount, guests: guestCount } = splitVisitors(o.visitors);

  // 3. memory sampling starts before the first scan so the peak includes model loading
  const ports = servicePorts(o);
  const defs: ServiceDef[] = [
    { key: "web", label: "Node server (Next.js)", port: Number(target.port || (target.protocol === "https:" ? 443 : 80)) },
    { key: "worker", label: "AI worker", port: ports.worker },
    { key: "postgres", label: "PostgreSQL", port: ports.postgres },
  ];
  const sampler = o.sampleMemory && sameMachine ? startSampler(defs, o.sampleEverySeconds, startedAt.getTime()) : null;
  // free memory of this machine, once a second: when it runs short the OS takes resident pages away from idle
  // processes, and the resident figures then understate what the services need
  let minFreeBytes = os.freemem();
  const freeTimer = setInterval(() => { minFreeBytes = Math.min(minFreeBytes, os.freemem()); }, 1000);
  freeTimer.unref();
  if (o.sampleMemory && !sameMachine) warnings.push("memory was not sampled: the target is another machine, and this tool only reads its own machine's process table. Run it on the server to measure memory.");

  try {
    // 4. sign in: caretakers through /demo-accounts, guests through /sign-in
    const demoPage = await client.send(null, "GET", "/demo-accounts");
    client.record("GET /demo-accounts (setup)", demoPage, demoPage.status === 200 ? "ok" : "error", demoPage.status === 200 ? undefined : `status_${demoPage.status || demoPage.error}`);
    if (demoPage.status !== 200) throw new Stop(`/demo-accounts answered ${demoPage.status || demoPage.error}. The target must run with DEMO_MODE=1 and DEMO_PERSONA_LOGIN=1.`);
    const signInCaretaker = async (label: string, persona: string): Promise<Session> => {
      const field = findFormActionField(demoPage.text, "persona", persona);
      if (!field) throw new Stop(`/demo-accounts has no button for "${persona}". Check --personas against the seeded demo (npm run db:seed).`);
      const session: Session = { label, kind: "caretaker", persona, jar: new Map() };
      const form = new FormData();
      form.set(field, "");
      form.set("persona", persona);
      const r = await client.send(session, "POST", "/demo-accounts", form);
      const ok = r.status >= 300 && r.status < 400 && session.jar.size > 0;
      client.record("POST sign-in (caretaker)", r, ok ? "ok" : "error", ok ? undefined : `status_${r.status || r.error}`);
      if (!ok) throw new Stop(`signing in as ${persona} answered ${r.status || r.error} and set ${session.jar.size} cookie(s); expected a redirect with a session cookie`);
      return session;
    };
    const guestPage = await client.send(null, "GET", "/sign-in");
    client.record("GET /sign-in (setup)", guestPage, guestPage.status === 200 ? "ok" : "error", guestPage.status === 200 ? undefined : `status_${guestPage.status || guestPage.error}`);
    const guestField = findGuestActionField(guestPage.text);
    if (!guestField) throw new Stop(`/sign-in (status ${guestPage.status || guestPage.error}) has no "Play as guest" form. The target must run with DEMO_MODE=1.`);
    const signInGuest = async (label: string): Promise<Session> => {
      const session: Session = { label, kind: "guest", persona: null, jar: new Map() };
      const form = new FormData();
      form.set(guestField, "");
      const r = await client.send(session, "POST", "/sign-in", form);
      const ok = r.status >= 300 && r.status < 400 && session.jar.size > 0 && !/guest=unavailable/.test(r.location ?? "");
      client.record("POST sign-in (guest)", r, ok ? "ok" : "error", ok ? undefined : /guest=unavailable/.test(r.location ?? "") ? "guest_unavailable" : `status_${r.status || r.error}`);
      if (!ok) throw new Stop(`"Play as guest" answered ${r.status || r.error} → ${pathOnly(r.location)}; expected a redirect to / with a session cookie (is the demo seeded, and is GUEST_MAX_LIVE reached?)`);
      return session;
    };
    // one session per caretaker account for the serial scans; caretaker visitor v uses account v mod P (its own session when v ≥ P)
    const accounts: Session[] = [];
    for (const persona of o.personas) accounts.push(await signInCaretaker(`caretaker account ${persona}`, persona));
    const visitors: Session[] = [];
    for (let v = 0; v < caretakerCount; v++) visitors.push(v < accounts.length ? accounts[v] : await signInCaretaker(`visitor ${v}`, o.personas[v % o.personas.length]));
    for (let g = 0; g < guestCount; g++) visitors.push(await signInGuest(`visitor ${caretakerCount + g}`));
    const sampleGuest = o.sampleRounds > 0 ? await signInGuest("sample guest") : null;
    log(`signed in over plain HTTP: ${accounts.length} caretaker account(s) (${o.personas.join(", ")}), ${guestCount} guest visitor(s)${sampleGuest ? ", 1 guest for the samples" : ""}`);

    // 5. scans
    const limited: Record<LimitedReason, number> = { guest_scan_rate: 0, guest_scan_busy: 0, guest_scan_off: 0, account_rate_limited: 0, worker_busy: 0 };
    const scanStatuses: Record<string, Record<string, number>> = {};
    const scan = async (session: Session, route: string, pathname: string, photo: { bytes: Buffer } | null): Promise<{ ms: number; outcome: Outcome; note: string }> => {
      let form: FormData | undefined;
      if (photo) {
        form = new FormData();
        form.set("photo", new File([new Uint8Array(photo.bytes)], "photo.jpg", { type: "image/jpeg" }));
      }
      const r = await client.send(session, "POST", pathname, form);
      const verdict = r.status === 0 ? { outcome: "error" as Outcome, note: r.error ?? "network_error", limited: null } : judgeScan(r.status, r.text);
      if (verdict.limited) limited[verdict.limited]++;
      (scanStatuses[route] ??= {})[verdict.note] = (scanStatuses[route]?.[verdict.note] ?? 0) + 1;
      client.record(route, r, verdict.outcome, verdict.outcome === "ok" ? undefined : verdict.note);
      return { ms: r.ms, outcome: verdict.outcome, note: verdict.note };
    };

    const FIRST = "POST /api/identify (first, caretaker)", WARM = "POST /api/identify (warm, caretaker)";
    const SAMPLE = "POST /api/identify/example/[key] (guest sample)";
    const PAIR_C = "POST /api/identify (mixed, caretaker)", PAIR_G = "POST /api/identify (mixed, guest)";
    const first = await scan(accounts[0], FIRST, "/api/identify", photos[0]);
    log(`phase a: first caretaker scan ${seconds(first.ms)} (${first.note}); not counted as warm`);
    if (first.outcome !== "ok") warnings.push(`the first caretaker scan did not run (${first.note}); the scan figures below describe a failing, limited or switched-off matcher`);
    for (let i = 1; i <= o.warmScans; i++) {
      await scan(accounts[i % accounts.length], WARM, "/api/identify", photos[i % photos.length]);
      if (i % 10 === 0) log(`phase a: ${i} of ${o.warmScans} warm scans sent`);
    }
    const warmOk = client.samples.filter((s) => s.route === WARM && s.outcome === "ok").length;
    if (warmOk < o.warmScans) warnings.push(`only ${warmOk} of ${o.warmScans} warm scans went through the matcher (see scans.statuses). If they were limited, another run used these accounts in the last 10 minutes: wait and run again.`);
    for (let round = 0; round < o.sampleRounds; round++) for (const key of SAMPLE_KEYS) await scan(sampleGuest!, SAMPLE, `/api/identify/example/${key}`, null);
    log(`phase a done: ${warmOk} warm caretaker scans, ${client.samples.filter((s) => s.route === SAMPLE && s.outcome === "ok").length} of ${o.sampleRounds * SAMPLE_KEYS.length} guest sample scans`);

    // 6. the mixed phase
    log(`phase b: ${o.visitors} visitors (${caretakerCount} caretakers, ${guestCount} guests) for ${durationSeconds} s · ${stepCounts.page} page loads, ${stepCounts.revision} revision polls, ${stepCounts.health} health checks, ${stepCounts.pair} scan pairs planned`);
    const busy = new Set<string>();
    const pending: Promise<void>[] = [];
    let skipped = 0;
    const get = async (v: number, route: string, pathname: string) => {
      const r = await client.send(visitors[v], "GET", pathname);
      const note = r.status === 200 ? undefined : r.status === 0 ? (r.error ?? "network_error") : r.status === 401 || /sign-in/.test(r.location ?? "") ? "session_lost" : r.location ? `redirect_to_${pathOnly(r.location)}` : `status_${r.status}`;
      client.record(route, r, r.status === 200 ? "ok" : "error", note);
    };
    const mixedStart = Date.now();
    let lastNote = mixedStart;
    for (const s of steps) {
      const wait = mixedStart + s.at * 1000 - Date.now();
      if (wait > 0) await sleep(wait);
      if (Date.now() - lastNote >= (o.smoke ? 10_000 : 30_000)) {
        lastNote = Date.now();
        log(`phase b: ${Math.round((Date.now() - mixedStart) / 1000)} s · ${client.samples.length} requests · ${client.samples.filter((x) => x.outcome === "error").length} failed · ${client.samples.filter((x) => x.outcome === "expected").length} limited · ${sampler?.count() ?? 0} memory samples`);
      }
      // like a browser tab, a visitor does not start a second request of the same kind while the first is still out;
      // scan pairs never overlap either, which keeps one guest scan in flight at a time
      const key = s.kind === "pair" ? "pair" : `${s.visitor}:${s.kind}`;
      if (busy.has(key)) {
        skipped++;
        continue;
      }
      busy.add(key);
      const job = s.kind === "page" ? get(s.visitor, `GET ${s.path}`, s.path)
        : s.kind === "revision" ? get(s.visitor, "GET /api/revision", "/api/revision")
        : s.kind === "health" ? get(s.visitor, "GET /api/health", "/api/health")
        : Promise.all([
          scan(visitors[s.caretaker], PAIR_C, "/api/identify", photos[s.index % photos.length]),
          s.guest >= 0 ? scan(visitors[s.guest], PAIR_G, "/api/identify", photos[s.index % photos.length]) : null,
        ]).then(() => {});
      pending.push(job.catch((e: Error) => { warnings.push(`a ${s.kind} step failed inside the tool: ${e.message.slice(0, 80)}`); }).finally(() => { busy.delete(key); }));
    }
    const remaining = mixedStart + durationSeconds * 1000 - Date.now();
    if (remaining > 0) await sleep(remaining);
    await Promise.all(pending);
    if (skipped) warnings.push(`${skipped} scheduled steps were skipped because the same visitor's previous request of that kind (or the previous scan pair) had not finished: the server was slower than the schedule`);

    // 7. memory: make sure there is at least one sample, then stop
    if (sampler) for (let i = 0; i < 40 && sampler.count() === 0; i++) await sleep(500);
    const points: MemorySeriesPoint[] = sampler ? await sampler.stop() : [];
    if (sampler) warnings.push(...sampler.warnings);
    clearInterval(freeTimer);
    const memory = summariseMemory(points, defs);
    if (sampler && minFreeBytes < 0.1 * os.totalmem()) {
      warnings.push(`this machine was short of memory during the run (as little as ${(minFreeBytes / 1024 ** 3).toFixed(2)} GiB free of ${machine.ramGiB}): the operating system trims resident pages from idle processes when that happens, so the resident figures may understate what the services need`);
    }
    const missing = memory.services.filter((s) => s.identifiedBy === "not found").map((s) => `${s.label} (port ${s.port})`);
    if (sampler && missing.length) warnings.push(`not found in the process table in at least one sample: ${missing.join(", ")}. Give --worker-port / --pg-port if the ports differ.`);
    const byCommandLine = memory.services.filter((s) => s.identifiedBy === "command line").map((s) => s.label);
    if (byCommandLine.length) warnings.push(`recognised by command line, not by port, in at least one sample: ${byCommandLine.join(", ")}. If another copy of the app runs on this machine its processes are included.`);

    // 8. the report
    const okMs = (match: (route: string) => boolean) => client.samples.filter((s) => s.outcome === "ok" && match(s.route)).map((s) => s.ms);
    const latencyMs: Record<string, LatencySummary | null> = {
      api: summarise(okMs((r) => r === "GET /api/health" || r === "GET /api/revision")),
      warmScan: summarise(okMs((r) => r === WARM)),
      pages: summarise(okMs((r) => /^GET \/(collection|community|cats)?$/.test(r))),
      guestSampleScan: summarise(okMs((r) => r === SAMPLE)),
      mixedCaretakerScan: summarise(okMs((r) => r === PAIR_C)),
      mixedGuestScan: summarise(okMs((r) => r === PAIR_G)),
    };
    const total = client.samples.length;
    const errors = client.samples.filter((s) => s.outcome === "error");
    const limitedCount = client.samples.filter((s) => s.outcome === "expected").length;
    const targets = judgeTargets({ peakServicesBytes: memory.peakTotalBytes, servicesAllFound: sampler !== null && missing.length === 0, api: latencyMs.api, warmScan: latencyMs.warmScan });
    const gib = (n: number | null) => (n === null ? null : Math.round((n / 1024 ** 3) * 1000) / 1000);
    const report = {
      tool: "scripts/load/run.ts", schema: 1, mode: o.smoke ? "smoke" : "full",
      startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString(),
      evidence: { performanceEvidence: notEvidence.length === 0, whyNot: notEvidence },
      target: { baseUrl: o.baseUrl, sameMachineAsTool: sameMachine },
      server,
      git: { commit: head, changedFiles: changed },
      machine,
      plan: {
        minutes: o.minutes, visitors: o.visitors, caretakerVisitors: caretakerCount, guestVisitors: guestCount, warmScans: o.warmScans,
        sampleRounds: o.sampleRounds, pairEverySeconds: o.pairEverySeconds, pageEverySeconds: o.pageEverySeconds, pollEverySeconds: o.pollEverySeconds,
        healthEverySeconds: o.healthEverySeconds, rampSeconds: o.rampSeconds, timeoutSeconds: o.timeoutMs / 1000, personas: o.personas,
        photos: photos.map((p) => ({ file: p.name, bytes: p.bytes.length })), mixedSteps: stepCounts, appLimits: APP_LIMITS,
        caretakerScansPerAccountMax: budget.caretakerScansPerAccountMax, guestScansPerGuestMax: budget.guestScansPerGuestMax, guestScansExpectedLimited: budget.guestScansExpectedLimited,
      },
      counts: { requests: total, ok: total - errors.length - limitedCount, limited: limitedCount, failed: errors.length, errorRate: total ? Math.round((errors.length / total) * 1e6) / 1e6 : 0, skippedSteps: skipped },
      limited,
      latencyMs,
      firstScan: { ms: Math.round(first.ms), result: first.note },
      scans: { statuses: scanStatuses },
      routes: aggregateByRoute(client.samples),
      memory: {
        sampled: sampler !== null, method: sampler?.method ?? "not sampled", everySeconds: o.sampleEverySeconds, samples: memory.samples,
        portsFrom: ports.source,
        host: { totalBytes: os.totalmem(), minFreeBytes, minFreeGiB: Math.round((minFreeBytes / 1024 ** 3) * 100) / 100 },
        services: memory.services.map((s) => ({ ...s, peakMiB: Math.round(s.peakBytes / 1048576), lastMiB: Math.round(s.lastBytes / 1048576) })),
        peakTotalBytes: memory.peakTotalBytes, peakTotalGiB: gib(memory.peakTotalBytes), peakTotalAtSeconds: memory.peakTotalAtSeconds,
        note: "Resident memory summed over each service's processes at one moment; the peak is the largest such sum. Shared pages are counted once per process, so PostgreSQL is overstated. Resident is not the same as needed: when the machine is short of free memory (host.minFreeBytes) the operating system trims idle processes and these figures fall.",
        seriesColumns: ["seconds", "web MiB", "worker MiB", "postgres MiB", "total MiB"], seriesMiB: memory.seriesMiB,
      },
      targets: targets.map(({ name, limit, actual, verdict }) => ({ name, limit, actual, verdict })),
      targetLimits: TARGETS,
      warnings,
      firstFailures: errors.slice(0, 50).map((s) => ({ at: s.at, route: s.route, status: s.status, note: s.note ?? "" })),
    };

    const outDir = path.isAbsolute(o.outDir) ? o.outDir : path.join(ROOT, o.outDir);
    mkdirSync(outDir, { recursive: true });
    const fileName = `${fileStamp(startedAt)}${o.smoke ? "-smoke" : ""}.json`;
    writeFileSync(path.join(outDir, fileName), `${JSON.stringify(report, null, 2)}\n`);

    const line = (label: string, s: LatencySummary | null) => console.log(`  ${label.padEnd(34)} ${s ? `n=${String(s.count).padStart(4)}  p50 ${s.p50} ms  p95 ${s.p95} ms  p99 ${s.p99} ms  max ${s.max} ms` : "no completed request"}`);
    console.log("");
    console.log(`Load run ${report.mode} · ${report.startedAt} → ${report.finishedAt}`);
    console.log(`  target ${o.baseUrl} · server build ${server.commit ?? "unknown"} · mode ${server.mode ?? "unknown"} · game ${server.gameOn === null ? "unknown" : server.gameOn ? "on" : "off"}`);
    console.log(`  machine ${machine.os} · ${machine.arch} · ${machine.cores} cores · ${machine.ramGiB} GiB RAM · git ${head?.slice(0, 12) ?? "unknown"}${changed ? ` + ${changed} changed files` : ""}`);
    console.log(`  requests ${total} · ok ${report.counts.ok} · limited ${limitedCount} · failed ${errors.length} · error rate ${(report.counts.errorRate * 100).toFixed(2)}%${skipped ? ` · ${skipped} steps skipped` : ""}`);
    console.log(`  limited by reason: ${Object.entries(limited).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(", ") || "none"}`);
    line("API calls (health + revision)", latencyMs.api);
    line("warm scans (caretaker, serial)", latencyMs.warmScan);
    line("guest sample scans", latencyMs.guestSampleScan);
    line("mixed-phase caretaker scans", latencyMs.mixedCaretakerScan);
    line("mixed-phase guest scans", latencyMs.mixedGuestScan);
    line("page loads", latencyMs.pages);
    console.log(`  memory: ${memory.peakTotalBytes === null ? "not sampled" : `peak total ${gib(memory.peakTotalBytes)} GiB over ${memory.samples} samples (machine: least free ${report.memory.host.minFreeGiB} GiB) · ${report.memory.services.map((s) => `${s.label} ${s.peakMiB} MiB (${s.runtime ?? "?"}, ${s.processesMax} proc, by ${s.identifiedBy})`).join(" · ")}`}`);
    console.log("");
    for (const t of targets) console.log(t.line);
    console.log("");
    for (const reason of notEvidence) console.log(`NOT PERFORMANCE EVIDENCE: ${reason}`);
    for (const w of warnings) console.log(`warning: ${w}`);
    console.log(`wrote ${path.relative(ROOT, path.join(outDir, fileName)).replace(/\\/g, "/")}`);
    return errors.length > 0 ? 2 : 0;
  } catch (e) {
    clearInterval(freeTimer);
    await sampler?.stop();
    throw e;
  }
}

try {
  process.exit(await run(parseArgs(process.argv.slice(2), process.env)));
} catch (e) {
  if (e instanceof UsageError) {
    const help = e.message === USAGE;
    (help ? console.log : console.error)(help ? USAGE : `[load] ${e.message}`);
    process.exit(help ? 0 : 3);
  }
  if (e instanceof Stop) {
    console.error(`[load] STOPPED: ${e.message}`);
    process.exit(3);
  }
  throw e;
}
